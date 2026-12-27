/* Public dimensions in cm, weights in kg. The geometry kernel uses integer mm
   and the mass budget uses grams. No DOM access, random seeds or network. */
const Stow = (() => {
  'use strict';
  const product = ([a, b, c]) => a * b * c;
  const mm = (n) => Math.round(n * 10);
  const grams = (n) => Math.round(n * 1000);
  function requireValid(test, msg) {
    if (!test) throw new Error(msg);
  }
  function label(v) {
    requireValid(
      typeof v === 'string' && v.trim().length > 0 && v.length <= 54 && !/[\x00-\x1f]/.test(v),
      'Names must have 1–54 visible characters.',
    );
    return v.trim();
  }
  function measure(v, low, high, factor = 10) {
    requireValid(
      Number.isFinite(v) &&
        v >= low &&
        v <= high &&
        Math.abs(Math.round(v * factor) - v * factor) < 1e-7,
      factor === 10
        ? 'Dimensions must be 0.1–2,000 cm, in millimetre increments.'
        : 'Weights must be 0–100,000 kg, in gram increments.',
    );
    return v;
  }
  function dimensions(v) {
    requireValid(Array.isArray(v) && v.length === 3, 'Each space and item needs three dimensions.');
    return v.map((n) => measure(n, 0.1, 2000));
  }
  function cleanSpace(v) {
    requireValid(v && typeof v === 'object', 'Add a space first.');
    return { name: label(v.name), dims: dimensions(v.dims), limit: measure(v.limit, 0, 100000, 1000) };
  }
  function clean(p) {
    requireValid(p && Array.isArray(p.items) && p.items.length <= 24, 'Use up to 24 item types.');
    requireValid(['count', 'volume'].includes(p.goal), 'Choose an optimization target.');
    let n = 0;
    const items = p.items.map((it) => {
      requireValid(
        it && Number.isInteger(it.qty) && it.qty >= 1 && it.qty <= 80,
        'Quantity must be a whole number from 1 to 80.',
      );
      n += it.qty;
      requireValid(
        ['any', 'upright', 'fixed'].includes(it.mode) && typeof it.top === 'boolean',
        'Invalid handling rules.',
      );
      return {
        name: label(it.name),
        dims: dimensions(it.dims),
        kg: measure(it.kg, 0, 100000, 1000),
        qty: it.qty,
        mode: it.mode,
        top: it.top,
      };
    });
    requireValid(n <= 80, 'This studio handles up to 80 pieces per plan.');
    return { name: label(p.name), goal: p.goal, space: cleanSpace(p.space), items };
  }
  function rotations(d, mode) {
    const [x, y, z] = d;
    const all = [d, [y, x, z], [z, y, x], [y, z, x], [x, z, y], [z, x, y]];
    return all
      .slice(0, mode === 'fixed' ? 1 : mode === 'upright' ? 2 : 6)
      .filter((v, i, a) => a.findIndex((t) => t.every((n, k) => n === v[k])) === i);
  }
  function expand(p) {
    return p.items.flatMap((t, type) => {
      const d = t.dims.map(mm);
      const v = product(d);
      const options = rotations(d, t.mode);
      const mass = grams(t.kg);
      return Array.from({ length: t.qty }, (_, i) => ({
        type,
        id: type + '.' + i,
        copy: i + 1,
        v,
        mass,
        top: t.top,
        options,
        d,
      }));
    });
  }
  // The tiles form a partition of the floor. At each point they store the
  // highest occupied z and whether another box may rest there.
  function cover(tiles, b) {
    const out = [];
    function tile(x, y, r, s, t) {
      if (x < r && y < s) out.push({ x, y, r, s, z: t.z, blocked: t.blocked });
    }
    for (const t of tiles) {
      if (t.x >= b.r || b.x >= t.r || t.y >= b.s || b.y >= t.s) {
        out.push(t);
        continue;
      }
      const l = Math.max(t.x, b.x),
        r = Math.min(b.r, t.r);
      tile(t.x, t.y, l, t.s, t);
      tile(r, t.y, t.r, t.s, t);
      tile(l, t.y, r, Math.min(t.s, b.y), t);
      tile(l, Math.max(t.y, b.s), r, t.s, t);
    }
    out.push({ x: b.x, y: b.y, r: b.r, s: b.s, z: b.z + b.h, blocked: b.top });
    return out;
  }
  function candidates(tiles, item, [L, W, H], style = 0, count = 1) {
    const best = [];
    let possible = false;
    for (const [l, w, h] of item.options) {
      if (l > L || w > W || h > H) continue;
      possible = true;
      const seen = new Set();
      function consider(x, y) {
        if (x < 0 || y < 0 || x + l > L || y + w > W) return;
        const key = x * (W + 1) + y;
        if (seen.has(key)) return;
        seen.add(key);
        let z = -1;
        const r = x + l,
          s = y + w;
        for (const t of tiles) {
          if (t.x >= r || t.r <= x || t.y >= s || t.s <= y) continue;
          if (t.blocked || t.z + h > H || (z >= 0 && z !== t.z)) return;
          z = t.z;
        }
        if (z < 0) return;
        const edges = Number(x === 0) + Number(y === 0) + Number(r === L) + Number(s === W);
        const score =
          [
            ((z + h) / H) * 8 + x / L + (y / W) * 0.7,
            (x / L) * 3 + (y / W) * 1.5 + (z + h) / H,
            (y / W) * 4 + x / L + (z + h) / H,
            (z / H) * 3 + (x + l) / L + (y + w) / W + (h / H) * 0.1,
            (z + h) / H + (r / L + s / W) * 1.5,
            (z / H) * 4 + x / L + y / W - (h / H) * 0.3,
          ][style] -
          0.075 * edges;
        if (best.length === count && score >= best[best.length - 1].score) return;
        best.push({
          score,
          x,
          y,
          z,
          l,
          w,
          h,
          r,
          s,
          top: item.top,
          id: item.id,
          type: item.type,
          copy: item.copy,
        });
        best.sort((a, b) => a.score - b.score);
        if (best.length > count) best.pop();
      }
      for (const t of tiles) {
        if (t.blocked || t.z + h > H) continue;
        consider(t.x, t.y);
        consider(t.r - l, t.y);
        consider(t.x, t.s - w);
        consider(t.r - l, t.s - w);
      }
    }
    return { best, possible };
  }
  const scores = (state, goal) =>
    goal === 'count'
      ? [state.boxes.length, state.volume, -state.height, -state.penalty]
      : [state.volume, state.boxes.length, -state.height, -state.penalty];
  function rank(a, b, goal) {
    const u = scores(a, goal),
      v = scores(b, goal);
    for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return v[i] - u[i];
    return 0;
  }
  function initial([L, W]) {
    return {
      tiles: [{ x: 0, y: 0, r: L, s: W, z: 0, blocked: false }],
      boxes: [],
      volume: 0,
      weight: 0,
      height: 0,
      penalty: 0,
      left: [],
    };
  }
  function extend(state, b, it) {
    return {
      tiles: cover(state.tiles, b),
      boxes: state.boxes.concat(b),
      volume: state.volume + it.v,
      weight: state.weight + it.mass,
      height: Math.max(state.height, b.z + b.h),
      penalty: state.penalty + b.score,
      left: state.left,
    };
  }
  function trial(order, dims, cap, style, width, goal) {
    let beam = [initial(dims)];
    for (const it of order) {
      const next = [];
      for (const state of beam) {
        const heavy = cap > 0 && state.weight + it.mass > cap;
        const { best, possible } = heavy
          ? { best: [], possible: true }
          : candidates(state.tiles, it, dims, style, width);
        if (!best.length) {
          next.push({
            ...state,
            left: state.left.concat({
              id: it.id,
              type: it.type,
              copy: it.copy,
              reason: heavy
                ? 'Weight limit'
                : possible
                  ? 'No supported position found'
                  : 'Too large in every allowed orientation',
            }),
          });
        } else for (const b of best) next.push(extend(state, b, it));
      }
      beam = next.sort((a, b) => rank(a, b, goal)).slice(0, width);
    }
    return beam[0];
  }
  // Different priority orders avoid a single greedy decision deciding the load.
  // Bounded beams retain alternative orientations and positions on smaller plans.
  function solve(plan, deep = false) {
    const p = clean(plan),
      dims = p.space.dims.map(mm),
      cap = grams(p.space.limit),
      units = expand(p);
    const keys = [
      (i) => -i.v,
      (i) => -Math.max(...i.d),
      (i) => i.v,
      (i) => i.mass,
      (i) => i.options.length,
      (i) => -i.d[0] * i.d[1],
      (i) => -i.mass,
      (i) => i.mass / (i.v || 1),
      (i) => i.type,
      (i) => -i.d[2],
    ];
    let result = initial(dims),
      attempts = 0;
    const rounds = deep ? 36 : 10;
    for (let k = 0; k < rounds; k++) {
      const key = keys[k % keys.length];
      const order = units
        .slice()
        .sort(
          (a, b) =>
            (k % 7 === 6 ? 0 : Number(a.top) - Number(b.top)) ||
            key(a) - key(b) ||
            b.v - a.v ||
            a.type - b.type,
        );
      const width = deep && units.length <= 40 && k >= 10 && k < 22 ? 5 : 1;
      const state = trial(order, dims, cap, (k + Math.floor(k / 10)) % 6, width, p.goal);
      if (!attempts || rank(state, result, p.goal) < 0) result = state;
      attempts++;
    }
    const { boxes, weight, volume, height, left } = result;
    const solution = { boxes, left, dims, weight, volume, height, capacity: product(dims), attempts };
    verify(p, solution);
    return solution;
  }
  // Verify independently by intersecting the footprints of every supporting
  // face. At a single elevation those faces are disjoint for a valid packing.
  function verify(plan, result) {
    const p = clean(plan),
      [L, W, H] = p.space.dims.map(mm);
    const pending = new Map(expand(p).map((it) => [it.id, it]));
    let mass = 0,
      volume = 0;
    const seen = [];
    for (const b of result.boxes) {
      const u = pending.get(b.id);
      requireValid(
        u && u.type === b.type && u.copy === b.copy && b.top === u.top,
        'Duplicate or unknown piece',
      );
      requireValid(
        u.options.some(([l, w, h]) => l === b.l && w === b.w && h === b.h),
        'Forbidden rotation',
      );
      requireValid(
        [b.x, b.y, b.z].every((n) => Number.isInteger(n) && n >= 0) &&
          b.r === b.x + b.l &&
          b.s === b.y + b.w &&
          b.r <= L &&
          b.s <= W &&
          b.z + b.h <= H,
        'Outside space',
      );
      let area = 0;
      for (const a of seen) {
        const dx = Math.min(a.r, b.r) - Math.max(a.x, b.x),
          dy = Math.min(a.s, b.s) - Math.max(a.y, b.y);
        if (dx <= 0 || dy <= 0) continue;
        requireValid(a.z + a.h <= b.z, 'Intersection or blocked insertion');
        if (a.z + a.h === b.z && !a.top) area += dx * dy;
      }
      requireValid(!b.z || area === b.l * b.w, 'Incomplete support');
      seen.push(b);
      pending.delete(b.id);
      mass += u.mass;
      volume += u.v;
    }
    for (const b of result.left) {
      const u = pending.get(b.id);
      requireValid(u && u.type === b.type && u.copy === b.copy, 'Invalid remainder');
      pending.delete(b.id);
    }
    requireValid(
      !pending.size &&
        mass === result.weight &&
        volume === result.volume &&
        (!p.space.limit || mass <= grams(p.space.limit)),
      'Quantity or weight mismatch',
    );
    return true;
  }
  // Each trip starts with a fresh space. Solve only the remaining pieces,
  // then map their local copy numbers back to the original inventory.
  function trips(plan, deep = false) {
    const p = clean(plan),
      dims = p.space.dims.map(mm),
      cap = grams(p.space.limit);
    const loads = [],
      excluded = [];
    let pending = expand(p),
      volume = 0,
      mass = 0;
    while (pending.length) {
      const rows = p.items
        .map((t, type) => ({
          t,
          type,
          units: pending.filter((u) => u.type === type).sort((a, b) => a.copy - b.copy),
        }))
        .filter((r) => r.units.length);
      const remaining = { ...p, items: rows.map(({ t, units }) => ({ ...t, qty: units.length })) };
      const result = solve(remaining, deep);
      if (!result.boxes.length) {
        for (const unit of pending) {
          const heavy = cap > 0 && unit.mass > cap;
          const large = !unit.options.some((d) => d.every((v, i) => v <= dims[i]));
          requireValid(heavy || large, 'No progress packing a feasible item');
          excluded.push({
            type: unit.type,
            copy: unit.copy,
            id: unit.id,
            reason: large ? 'Too large' : 'Over weight limit',
          });
        }
        break;
      }
      const loaded = new Set();
      const boxes = result.boxes.map((b) => {
        const { id, type, copy } = rows[b.type].units[b.copy - 1];
        loaded.add(id);
        return { ...b, id, type, copy };
      });
      pending = pending.filter((u) => !loaded.has(u.id));
      const load = { ...result, boxes, left: pending.map(({ id, type, copy }) => ({ id, type, copy })) };
      // Verify the original IDs, support and mass again after remapping.
      const ids = new Set(boxes.map((b) => b.id));
      verify(p, { ...load, left: expand(p).filter((u) => !ids.has(u.id)) });
      loads.push(load);
      volume += result.volume;
      mass += result.weight;
    }
    const lowerBound = Math.max(Math.ceil(volume / product(dims)), cap ? Math.ceil(mass / cap) : 0);
    return { loads, excluded, lowerBound };
  }
  return { solve, verify, clean, cleanSpace, rotations, product, trips };
})();
if (typeof module !== 'undefined') module.exports = Stow;
