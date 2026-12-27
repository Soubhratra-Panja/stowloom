const test = require('node:test'),
  assert = require('node:assert/strict');
const { solve, verify, rotations, clean, product } = require('./engine');
const Plans = require('./plans');
const cube = (qty = 1, more = {}) => ({
  name: 'Box',
  dims: [10, 10, 10],
  mode: 'any',
  kg: 1,
  qty,
  top: false,
  ...more,
});
const plan = (dims, items, limit = 0, goal = 'count') => ({
  name: 'Load',
  space: { name: 'Crate', dims, limit },
  items,
  goal,
});
test('sample move packs 20 pieces at 125 kg', () => {
  const r = solve(Plans.examples[0]);
  assert.equal(r.weight, 125000);
  assert.equal(r.boxes.length, 20);
  assert.equal(r.left.length, 0);
  assert.equal(((100 * r.volume) / r.capacity).toFixed(1), '64.2');
});
test('a 2 × 2 × 2 stack fills a cube', () => {
  const p = plan([20, 20, 20], [cube(9)]),
    r = solve(p);
  assert.equal(r.boxes.length, 8);
  assert.equal(r.volume, r.capacity);
  assert.equal(r.left.length, 1);
  assert.match(r.left[0].reason, /supported/);
});
test('non-integer centimetres and kilograms use exact millimetres and grams', () => {
  const p = plan([0.3, 0.1, 0.1], [cube(3, { dims: [0.1, 0.1, 0.1], kg: 0.001 })], 0.003);
  assert.equal(solve(p).volume, 3);
  assert.equal(solve(p).weight, 3);
});
test('no placement above a blocked surface', () => {
  const p = plan([10, 10, 30], [cube(3, { top: true })]);
  assert.equal(solve(p, true).boxes.length, 1);
});
test('turning on the floor and tipping are distinct permissions', () => {
  const d = [5, 8, 10];
  for (const [mode, n, flat, tip] of [
    ['any', 6, 1, 1],
    ['upright', 2, 1, 0],
    ['fixed', 1, 0, 0],
  ]) {
    const items = [cube(1, { dims: d, mode })];
    assert.equal(rotations(d, mode).length, n);
    assert.equal(solve(plan([8, 5, 10], items)).boxes.length, flat);
    assert.equal(solve(plan([5, 10, 8], items)).boxes.length, tip);
  }
  assert.equal(rotations([3, 3, 3], 'any').length, 1);
});
test('weight, size and unsolved placements are reported', () => {
  const r = solve(plan([10, 10, 30], [cube(2, { kg: 1.001 })], 2));
  assert.equal(r.boxes.length, 1);
  assert.equal(r.left[0].reason, 'Weight limit');
  assert.match(solve(plan([2, 2, 2], [cube()])).left[0].reason, /Too large/);
});
test('volume and piece priority can produce different outcomes', () => {
  const p = plan([10, 10, 10], [cube(), cube(2, { dims: [4, 4, 4] })]);
  assert.equal(solve(p).boxes.length, 2);
  assert.equal(solve({ ...p, goal: 'volume' }).volume, 100 ** 3);
});
test('validator accepts spanning two level supports and rejects a one mm gap', () => {
  const p = plan([21, 10, 11], [cube(2), cube(1, { dims: [20, 10, 1], mode: 'fixed', top: true })]);
  const r = solve(p);
  assert.equal(r.boxes.length, 3);
  assert.equal(r.boxes.at(-1).z, 100);
  r.boxes[1].x++;
  r.boxes[1].r++;
  assert.throws(() => verify(p, r), /support/);
});
test('validator rejects overlaps, miscounts, blocked insertion, floating boxes, and forged masses', () => {
  const p = plan([10, 10, 40], [cube(3)]);
  for (const alter of [
    (r) => (r.boxes[1].z = 0),
    (r) => r.boxes.reverse(),
    (r) => r.boxes.pop(),
    (r) => r.boxes[2].z++,
    (r) => r.weight++,
    (r) => r.boxes[0].h++,
    (r) => (r.boxes[0].x = -1),
    (r) => (r.boxes[1].copy = 1),
  ]) {
    const r = solve(p);
    alter(r);
    assert.throws(() => verify(p, r));
  }
});
test('empty plans and 80 piece loads', () => {
  for (const q of [0, 80]) {
    const p = plan([100, 100, 10], q ? [cube(q)] : []);
    assert.equal(solve(p, true).boxes.length, q);
  }
});
test('unsafe or invalid data fails validation', () => {
  const p = plan([5, 5, 5], [cube()]);
  for (const change of [
    { qty: 81 },
    { qty: 0 },
    { kg: -1 },
    { name: ' ' },
    { name: 'x\n=2' },
    { mode: 'yes' },
    { dims: [4, 5] },
    { dims: [0.01, 1, 2] },
    { kg: Infinity },
    { dims: [2, 0, 1] },
    { top: 'true' },
  ])
    assert.throws(() => clean({ ...p, items: [cube(1, change)] }));
  assert.throws(() => clean({ ...p, items: Array(25).fill(cube()) }));
});
test('Unicode and comma-quoted CSV and share links round-trip', () => {
  const p = plan([2.2, 6, 8], [cube(1, { name: '"संगीत", tea 🎁' }), cube(2, { name: '=4+5' })]);
  const csv = Plans.csv(p);
  assert.match(csv, /"'=4/);
  assert.deepEqual(Plans.parseCSV(csv), p.items);
  assert.deepEqual(Plans.decode(Plans.encode(p, true)), { plan: p, deep: true });
  for (const demo of Plans.examples) {
    assert.deepEqual(Plans.decode(Plans.encode(demo, false)).plan, demo);
    assert.deepEqual(Plans.parseCSV(Plans.csv(demo)), demo.items);
  }
});
test('invalid files and links fail cleanly', () => {
  for (const str of ['', '#load=YmFk', '#load=????', '#load=' + 'x'.repeat(20001)])
    assert.throws(() => Plans.decode(str));
  for (const str of [
    '',
    'qty,name\n-1,box',
    Plans.csv(Plans.examples[0]).replace('false', 'maybe'),
    '"',
  ])
    assert.throws(() => Plans.parseCSV(str));
});
test('fixed seed packing audit across 70 mixed inventories', () => {
  let seed = 9842;
  const rand = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 70; i++) {
    const sizes = (max) => Array.from({ length: 3 }, () => 1 + rand(max));
    const items = Array.from({ length: 2 + rand(6) }, () =>
      cube(1 + rand(4), {
        dims: sizes(20),
        top: rand(4) === 0,
        kg: rand(100) / 10,
        mode: ['any', 'upright', 'fixed'][rand(3)],
      }),
    );
    const p = plan(sizes(60), items, i % 2 ? 0 : rand(40) + 1, i % 3 ? 'volume' : 'count');
    const a = solve(p),
      b = solve(p, true);
    assert.deepEqual(a, solve(p));
    assert.ok(verify(p, b));
    assert.ok(b.volume <= product(b.dims));
    assert.ok(p.goal === 'volume' ? b.volume >= a.volume : b.boxes.length >= a.boxes.length);
    for (let j = 0; j < b.boxes.length; j++) {
      const t = b.boxes[j];
      for (const u of b.boxes.slice(j + 1))
        assert.ok(
          t.x + t.l <= u.x ||
            u.x + u.l <= t.x ||
            t.y + t.w <= u.y ||
            u.y + u.w <= t.y ||
            t.z + t.h <= u.z ||
            u.z + u.h <= t.z,
        );
    }
  }
});
test('trips preserve original piece IDs and validate every position', () => {
  const { trips } = require('./engine');
  for (const sample of Plans.examples) {
    for (const space of Plans.presets) {
      const p = { ...sample, space };
      const { loads, excluded, lowerBound } = trips(p);
      const pieces = loads.flatMap((l) => l.boxes).concat(excluded);
      assert.ok(loads.length >= lowerBound);
      assert.equal(
        pieces.length,
        p.items.reduce((sum, t) => sum + t.qty, 0),
      );
      assert.equal(new Set(pieces.map((u) => u.id)).size, pieces.length);
      for (const load of loads) {
        assert.ok(load.boxes.length);
        const ids = new Set(load.boxes.map((b) => b.id));
        assert.ok(verify(p, { ...load, left: pieces.filter((b) => !ids.has(b.id)) }));
      }
    }
  }
});
test('trip planner separates unschedulable items and respects mass bounds', () => {
  const { trips } = require('./engine');
  const p = plan([50, 50, 50], [cube(7), cube(1, { dims: [60, 10, 10] }), cube(1, { kg: 4 })], 3);
  const answer = trips(p, true);
  assert.deepEqual(
    answer.loads.map((l) => l.boxes.length),
    [3, 3, 1],
  );
  assert.equal(answer.lowerBound, 3);
  assert.deepEqual(answer.excluded.map((b) => b.reason).sort(), ['Over weight limit', 'Too large']);
  const csv = Plans.manifest(p, answer).split('\r\n');
  assert.equal(csv.length, 10);
  assert.ok(csv.every((row) => row.split(',').length === 14));
  assert.match(csv[7], /^3,1,"Box",7,/);
});
test('trip planner terminates for empty, impossible and one-piece-per-load plans', () => {
  const { trips } = require('./engine');
  assert.deepEqual(trips(plan([1, 1, 1], [])), { loads: [], excluded: [], lowerBound: 0 });
  const impossible = trips(plan([1, 1, 1], [cube(2)]));
  assert.equal(impossible.loads.length, 0);
  assert.equal(impossible.excluded.length, 2);
  const exact = trips(plan([10, 10, 10], [cube(8)]));
  assert.equal(exact.loads.length, 8);
  assert.equal(exact.lowerBound, 8);
});
