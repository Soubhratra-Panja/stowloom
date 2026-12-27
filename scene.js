/* Orthographic renderer with world-space surfaces, occlusion ordering,
   an exploded view and screen-space picking. Vertices are expressed in mm. */
const Scene = (() => {
  'use strict';
  const colors = [
    '#668bff',
    '#40c7aa',
    '#ffa364',
    '#b398f7',
    '#f5cd51',
    '#fc8089',
    '#60c3e2',
    '#a5c967',
  ];
  const mix = (hex, amount) => {
    const n = parseInt(hex.slice(1), 16);
    return (
      'rgb(' +
      [16, 8, 0]
        .map((k) => {
          const c = (n >> k) & 255;
          return Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount));
        })
        .join(',') +
      ')'
    );
  };
  function inside([x, y], poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i],
        b = poly[j];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }
  function order(boxes, s, c) {
    const before = boxes.map(() => new Set());
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i],
          b = boxes[j];
        const sides = [
          (a.r <= b.x ? 1 : b.r <= a.x ? -1 : 0) * Math.sign(s),
          (a.s <= b.y ? 1 : b.s <= a.y ? -1 : 0) * Math.sign(c),
          a.z + a.h <= b.z ? 1 : b.z + b.h <= a.z ? -1 : 0,
        ];
        const pos = sides.includes(1),
          neg = sides.includes(-1);
        if (pos !== neg) before[pos ? j : i].add(pos ? i : j);
      }
    // A cycle can only concern mutually separated projections in parts of the scene.
    const remaining = new Set(boxes.keys()),
      out = [];
    while (remaining.size) {
      let next;
      for (const i of remaining) if (next === undefined || before[i].size < before[next].size) next = i;
      out.push(boxes[next]);
      remaining.delete(next);
      for (const i of remaining) before[i].delete(next);
    }
    return out;
  }
  function draw(ctx, width, height, result, view) {
    const {
      dims: [L, W, H],
    } = result;
    const angle = view.az,
      tilt = view.el;
    const s = Math.sin(angle),
      c = Math.cos(angle),
      u = Math.sin(tilt),
      v = Math.cos(tilt);
    const flat = Math.abs(v) < 0.001,
      front = Math.abs(u) < 0.001;
    const spread = view.spread || 0;
    const normal = 1 + spread * 0.09,
      vertical = 1 + spread * 0.36;
    const tx = L * normal,
      ty = W * normal,
      tz = H * vertical;
    const halo = width < 480 ? 29 : 52;
    const scale = Math.min(
      (width - halo * 2) / (Math.abs(c) * tx + Math.abs(s) * ty),
      (height - (width < 480 ? 68 : 82)) / ((Math.abs(s) * tx + Math.abs(c) * ty) * u + v * tz),
    );
    const pr = (x, y, z) => [
      width / 2 + ((x - tx / 2) * c - (y - ty / 2) * s) * scale,
      height / 2 - 4 + (((x - tx / 2) * s + (y - ty / 2) * c) * u - (z - tz / 2) * v) * scale,
    ];
    ctx.clearRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const hits = [];
    const trace = (pts, fill, stroke, weight = 1) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (pts.length > 2) ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = weight;
        ctx.stroke();
      }
    };
    const line = (p, q, color, width) => trace([p, q], null, color, width);
    const corners = (z) => [pr(0, 0, z), pr(tx, 0, z), pr(tx, ty, z), pr(0, ty, z)];
    const floor = corners(0);
    if (!front) {
      ctx.save();
      ctx.shadowBlur = 18;
      ctx.shadowColor = 'rgba(23,44,78,.22)';
      ctx.shadowOffsetY = 13;
      trace(floor, '#e1e8ef', '#a8b6c1');
      ctx.restore();
      for (let i = 1; i < 10; i++) {
        line(pr((i * tx) / 10, 0, 0), pr((i * tx) / 10, ty, 0), '#bfcfda', 0.75);
        line(pr(0, (i * ty) / 10, 0), pr(tx, (i * ty) / 10, 0), '#bfcfda', 0.75);
      }
    }
    const posts = [
      [0, 0],
      [tx, 0],
      [tx, ty],
      [0, ty],
    ];
    const near = s > 0 ? tx : 0,
      side = c > 0 ? ty : 0;
    const edge = (x, y) => line(pr(x, y, 0), pr(x, y, tz), '#7390a5', 1);
    ctx.setLineDash([4, 5]);
    if (!flat) for (const [x, y] of posts) if (x !== near || y !== side) edge(x, y);
    ctx.setLineDash([]);
    // Draw markings in the two-dimensional local coordinates of each face.
    function surface(points, b, shade, kind, number) {
      const color = colors[b.type % colors.length];
      const selected = view.selected === b.id || view.spot === b.type;
      const dimmed = (view.spot != null || view.selected != null) && !selected;
      const ink = mix(color, shade);
      trace(points, dimmed ? '#cfdae4' : ink, dimmed ? '#a8b6c1' : mix(color, -0.42), 0.85);
      hits.push({ id: b.id, points });
      let [a, p, , q] = points;
      if (p[0] < a[0]) {
        a = points[1];
        p = points[0];
        q = points[2];
      }
      const w = Math.hypot(p[0] - a[0], p[1] - a[1]),
        h = Math.hypot(q[0] - a[0], q[1] - a[1]);
      if (w < 3 || h < 3) return;
      ctx.save();
      ctx.clip();
      ctx.transform((p[0] - a[0]) / w, (p[1] - a[1]) / w, (q[0] - a[0]) / h, (q[1] - a[1]) / h, ...a);
      const wash = ctx.createLinearGradient(0, 0, w, h);
      wash.addColorStop(0, 'rgba(255,255,255,.14)');
      wash.addColorStop(1, 'rgba(14,30,57,.055)');
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, h);
      if (!dimmed) {
        if (kind === 'top' || kind === 'front') {
          ctx.fillStyle = 'rgba(255,255,255,.24)';
          ctx.fillRect(0.422 * w, 0, w * 0.156, kind === 'top' ? h : Math.min(h * 0.28, 14));
          if (kind === 'top') line([w / 2, 0], [w / 2, h], 'rgba(16,36,72,.27)', 0.7);
        }
        if (kind === 'end' && w > 24 && h > 19) {
          ctx.fillStyle = 'rgba(34,42,64,.5)';
          for (const frac of [0.12, 0.155, 0.178, 0.19, 0.22, 0.244, 0.27, 0.3, 0.31])
            ctx.fillRect(w * frac, h * 0.74, Math.max(0.6, w * 0.014), h * 0.14);
        }
        if (view.labels && kind !== 'end' && w > 29 && h > 19) {
          const f = Math.max(7, Math.min(13, w * 0.14, h * 0.33));
          const x = w * 0.095,
            y = kind === 'top' ? h * 0.13 : h * 0.52;
          ctx.fillStyle = 'rgba(255,255,255,.92)';
          ctx.fillRect(x, y, f * 2.08, f * 1.38);
          ctx.font = 'bold ' + f + 'px Arial';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#162037';
          ctx.fillText(String(number).padStart(2, '0'), x + f * 1.04, y + f * 0.74);
        }
        if (kind === 'front' && b.top && w > 31 && h > 18) {
          ctx.fillStyle = '#642624';
          ctx.font = 'bold ' + Math.min(w * 0.2, h * 0.36, 16) + 'px Arial';
          ctx.fillText('×', w * 0.86, h * 0.68);
        }
      }
      ctx.restore();
      if (selected) trace(points, null, '#122439', 2);
    }
    const count = Math.min(view.step ?? result.boxes.length, result.boxes.length);
    const visible = result.boxes.slice(0, count);
    for (const b of order(visible, s, c)) {
      const number = visible.indexOf(b) + 1;
      const x = b.x * normal + (b.l * (normal - 1)) / 2,
        y = b.y * normal + (b.w * (normal - 1)) / 2;
      const z = b.z * vertical + (view.lift && number === count ? view.lift * H * 0.32 : 0);
      const r = x + b.l,
        d = y + b.w,
        t = z + b.h;
      const fx = s > 0 ? r : x,
        fy = c > 0 ? d : y;
      if (!flat && Math.abs(s) > 0.0001)
        surface(
          [pr(fx, y, t), pr(fx, d, t), pr(fx, d, z), pr(fx, y, z)],
          b,
          -0.22,
          Math.abs(c) < 0.0001 ? 'front' : 'end',
          number,
        );
      if (!flat && Math.abs(c) > 0.0001)
        surface([pr(x, fy, t), pr(r, fy, t), pr(r, fy, z), pr(x, fy, z)], b, -0.07, 'front', number);
      if (!front) surface([pr(x, y, t), pr(r, y, t), pr(r, d, t), pr(x, d, t)], b, 0.22, 'top', number);
    }
    ctx.setLineDash([4, 5]);
    trace(corners(tz), null, 'rgba(60,90,118,.58)', 1);
    if (!flat) edge(near, side);
    ctx.setLineDash([]);
    function ruler(a, b, value, offset) {
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const length = Math.hypot(b[1] - a[1], b[0] - a[0]);
      const color = '#506278';
      if (length < 51) return;
      ctx.save();
      ctx.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      ctx.rotate(angle);
      ctx.translate(0, offset);
      if (Math.abs(angle) > Math.PI / 2) ctx.rotate(Math.PI);
      ctx.font = '600 ' + (width < 480 ? 10 : 12) + 'px "Segoe UI",Arial';
      const str = value / 10 + ' cm',
        pad = ctx.measureText(str).width / 2 + 6;
      for (const side of [-1, 1]) {
        const x = (side * length) / 2;
        if (length / 2 > pad) line([x, 0], [side * pad, 0], '#8ca0b3', 0.8);
        line([x, -3], [x, 3], '#8ca0b3', 1);
      }
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(str, 0, 0);
      ctx.restore();
    }
    if (!front || Math.abs(c) > 0.5) ruler(pr(0, side, 0), pr(tx, side, 0), L, c >= 0 ? 17 : -17);
    if (!front) ruler(pr(near, 0, 0), pr(near, ty, 0), W, s > 0 ? -17 : 17);
    if (!flat) {
      const [x, y] = posts.slice().sort(([x, y], [a, b]) => pr(x, y, 0)[0] - pr(a, b, 0)[0])[0];
      ruler(pr(x, y, tz), pr(x, y, 0), H, 17);
    }
    return (point) => {
      for (let i = hits.length - 1; i >= 0; i--) if (inside(point, hits[i].points)) return hits[i].id;
      return null;
    };
  }
  return { draw, colors, order };
})();
if (typeof module !== 'undefined') module.exports = Scene;
