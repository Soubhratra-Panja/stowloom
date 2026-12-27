const Plans = (() => {
  'use strict';
  const model = typeof module !== 'undefined' ? require('./engine.js') : Stow;
  const presets = [
    ['Parcel', [42, 32, 25], 15],
    ['Large carton', [65, 50, 45], 25],
    ['Trunk', [105, 76, 55], 90],
    ['Cargo bay', [160, 100, 95], 160],
    ['Compact van', [220, 130, 125], 440],
    ['Storage unit', [240, 180, 220], 0],
  ].map(([name, dims, limit]) => ({ name, dims, limit }));
  function make(name, i, rows) {
    return {
      name,
      space: presets[i],
      goal: 'count',
      items: rows.map(([name, qty, dims, kg, mode = 'any', top = false]) => ({
        name,
        qty,
        dims,
        kg,
        mode,
        top,
      })),
    };
  }
  const examples = [
    make('Studio move', 3, [
      ['Book crates', 6, [40, 30, 25], 9, 'upright'],
      ['Clothes', 4, [60, 40, 38], 6],
      ['Kitchenware', 3, [50, 40, 35], 8, 'upright'],
      ['Shoe boxes', 4, [35, 25, 18], 1.5],
      ['Speakers', 2, [34, 34, 50], 7, 'upright'],
      ['Desk lamp', 1, [58, 30, 24], 3, 'upright', true],
    ]),
    make('Weekend market', 2, [
      ['Display frames', 2, [75, 48, 10], 8, 'fixed'],
      ['Prints', 4, [35, 25, 15], 3],
      ['Table linen', 2, [35, 28, 22], 2],
      ['Ceramics', 4, [32, 26, 24], 4, 'upright', true],
    ]),
    make('Workshop orders', 0, [
      ['Notebooks', 5, [21, 15, 3], 0.36, 'upright'],
      ['Pen sets', 6, [16, 5, 4], 0.12],
      ['Gift tins', 3, [12, 12, 8], 0.25, 'upright'],
      ['Postcards', 4, [16, 12, 1], 0.08, 'upright', true],
    ]),
    make('Festival gear', 4, [
      ['Stage risers', 4, [110, 60, 15], 24, 'fixed'],
      ['Audio racks', 3, [55, 50, 70], 26, 'upright'],
      ['Cable trunks', 6, [60, 40, 30], 11, 'upright'],
      ['Light cases', 8, [52, 42, 28], 9, 'upright', true],
      ['Signage', 2, [110, 35, 25], 6],
    ]),
  ];
  const headings = [
    'name',
    'length_cm',
    'width_cm',
    'height_cm',
    'kg',
    'qty',
    'orientation',
    'nothing_on_top',
  ];
  const quote = (v) => '"' + String(v).replaceAll('"', '""') + '"';
  function csv(plan) {
    return [
      headings.join(','),
      ...model.clean(plan).items.map((t) => {
        const name = /^[=+\-@]/.test(t.name) ? "'" + t.name : t.name;
        return [quote(name), ...t.dims, t.kg, t.qty, t.mode, t.top].join(',');
      }),
    ].join('\r\n');
  }
  function parseCSV(raw) {
    if (typeof raw !== 'string' || raw.length > 48000) throw Error('Choose a smaller CSV.');
    const rows = [];
    let row = [],
      field = '',
      quoted = false;
    const s = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
    for (let k = 0; k < s.length; k++) {
      const c = s[k];
      if (c === '"') {
        if (quoted && s[k + 1] === '"') {
          field += '"';
          k++;
        } else quoted = !quoted;
      } else if (!quoted && (c === ',' || c === '\n')) {
        row.push(field.trim());
        field = '';
        if (c === '\n') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else field += c;
    }
    if (quoted || !rows.length || rows.shift().join(',').toLowerCase() !== headings.join(','))
      throw Error('Use the columns in the sample CSV, in order.');
    if (!rows.length) throw Error('The CSV has no items.');
    const items = rows.map((cells, i) => {
      if (cells.length !== 8 || cells.some((x) => !x) || !/^(true|false)$/i.test(cells[7]))
        throw Error('Check CSV row ' + (i + 2) + '.');
      return {
        name: cells[0].replace(/^'(?=[=+\-@])/, ''),
        dims: cells.slice(1, 4).map(Number),
        kg: Number(cells[4]),
        qty: Number(cells[5]),
        mode: cells[6].toLowerCase(),
        top: cells[7].toLowerCase() === 'true',
      };
    });
    return model.clean({ ...examples[0], items }).items;
  }
  function encode(plan, deep) {
    const p = model.clean(plan);
    const data = [
      1,
      p.name,
      p.goal,
      [p.space.name, ...p.space.dims, p.space.limit],
      p.items.map((i) => [i.name, ...i.dims, i.kg, i.qty, i.mode, +i.top]),
      +!!deep,
    ];
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    return (
      '#load=' +
      btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '')
    );
  }
  function decode(fragment) {
    if (fragment.length > 20000 || !/^#load=[A-Za-z0-9_-]+$/.test(fragment))
      throw Error('Invalid plan link.');
    const bin = atob(fragment.slice(6).replaceAll('-', '+').replaceAll('_', '/'));
    const [version, name, goal, space, items, depth] = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))),
    );
    if (
      version !== 1 ||
      ![0, 1].includes(depth) ||
      !Array.isArray(items) ||
      items.length > 24 ||
      !Array.isArray(space)
    )
      throw Error('Unsupported plan version.');
    return {
      plan: model.clean({
        name,
        goal,
        space: { name: space[0], dims: space.slice(1, 4), limit: space[4] },
        items: items.map(([name, a, b, c, kg, qty, mode, top]) => ({
          name,
          dims: [a, b, c],
          kg,
          qty,
          mode,
          top: top === 1,
        })),
      }),
      deep: !!depth,
    };
  }
  function manifest(plan, { loads, excluded }) {
    const rows = [
      'trip,step,item,copy,length_cm,width_cm,height_cm,x_cm,y_cm,z_cm,kg,orientation,nothing_on_top,status',
    ];
    function append(b, trip, step) {
      const item = plan.items[b.type];
      const name = quote(/^[=+\-@]/.test(item.name) ? "'" + item.name : item.name);
      const size = trip ? [b.l / 10, b.w / 10, b.h / 10] : item.dims;
      const pos = trip ? [b.x / 10, b.y / 10, b.z / 10] : ['', '', ''];
      rows.push(
        [
          trip,
          step,
          name,
          b.copy,
          ...size,
          ...pos,
          item.kg,
          item.mode,
          item.top,
          b.reason || 'Packed',
        ].join(','),
      );
    }
    loads.forEach((s, i) => s.boxes.forEach((b, j) => append(b, i + 1, j + 1)));
    excluded.forEach((b) => append(b, '', ''));
    return rows.join('\r\n');
  }
  return { presets, examples, csv, parseCSV, encode, decode, manifest };
})();
if (typeof module !== 'undefined') module.exports = Plans;
