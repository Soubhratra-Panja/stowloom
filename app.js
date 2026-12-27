(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const el = (tag, txt, cls) => {
    const n = document.createElement(tag);
    if (txt != null) n.textContent = txt;
    if (cls) n.className = cls;
    return n;
  };
  const line = (node, txt) => node.appendChild(el('small', txt));
  const button = (txt, fn, cls = '') => {
    const b = el('button', txt, cls);
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const color = (i) => Scene.colors[i % Scene.colors.length];
  function cube(i) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const icon = document.createElementNS(n.namespaceURI, 'use');
    icon.setAttribute('href', '#cube');
    n.style.color = color(i);
    n.setAttribute('aria-hidden', 'true');
    n.append(icon);
    return n;
  }
  const dims = (d) => d.join(' × ') + ' cm';
  const fmt = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const pos = (b) => [b.x / 10, b.y / 10, b.z / 10].join(' / ') + ' cm';
  const size = (b) => dims([b.l / 10, b.w / 10, b.h / 10]);
  const pct = (s) => ((100 * s.volume) / s.capacity).toFixed(1) + '%';
  const count = (p) => p.items.reduce((n, t) => n + t.qty, 0);
  const rules = (t) =>
    [t.mode === 'fixed' ? 'Fixed' : t.mode === 'upright' ? 'Upright' : '', t.top ? 'Nothing on top' : '']
      .filter(Boolean)
      .join(' · ');
  const initial = () => ({
    az: 0.58,
    el: 0.5,
    spread: 0,
    labels: true,
    step: 0,
    selected: null,
    spot: null,
    lift: 0,
  });
  const view = initial(),
    canvas = $('scene'),
    ctx = canvas.getContext('2d');
  const KEY = 'stowloom-v1',
    live = 'https://soubhratra-panja.github.io/stowloom/';
  const undo = [],
    redo = [];
  let state = { plan: Stow.clean(Plans.examples[0]), deep: false },
    result = null,
    hit = () => null,
    worker = null;
  let page = 'compare',
    playing = false,
    speed = 1,
    frame = 0,
    last = 0,
    cache = new Map(),
    status = 'Example plan';
  const p = () => state.plan;
  function notice(msg = '') {
    $('notice').textContent = msg;
    $('notice').hidden = !msg;
  }
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) {
      state = Plans.decode(saved);
      status = 'Saved on this device';
    }
  } catch {
    notice('Local save unavailable. Export a plan from File to keep a copy.');
  }
  function shared() {
    if (!location.hash) return;
    try {
      state = Plans.decode(location.hash);
      status = 'Shared plan · edit to save';
    } catch {
      notice('This link could not be opened. Showing the last available plan.');
    }
  }
  shared();
  window.addEventListener('hashchange', () => {
    if (!location.hash) return;
    shared();
    undo.length = redo.length = 0;
    refresh();
  });
  function persist() {
    if (location.hash) {
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch {}
    }
    try {
      localStorage.setItem(KEY, Plans.encode(p(), state.deep));
      status = 'Saved on this device';
    } catch {
      status = 'Unsaved · download via File';
    }
  }
  function change(next, deep = false) {
    const plan = Stow.clean(next);
    undo.push(state);
    if (undo.length > 60) undo.shift();
    redo.length = 0;
    state = { plan, deep };
    notice();
    persist();
    refresh();
  }
  function travel(from, to) {
    if (from.length) {
      to.push(state);
      state = from.pop();
      notice();
      persist();
      refresh();
    }
  }
  $('undo').onclick = () => travel(undo, redo);
  $('redo').onclick = () => travel(redo, undo);
  document.addEventListener('keydown', (e) => {
    if ($('modal').open || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
    e.preventDefault();
    $(e.shiftKey ? 'redo' : 'undo').click();
  });
  $('goal').onchange = (e) => change({ ...p(), goal: e.target.value });
  $('deep').onclick = () => change(p(), !state.deep);
  function inventory() {
    const { name, space, goal, items } = p(),
      total = count(p());
    $('project').textContent = name;
    $('saved').textContent = status;
    $('space-name').textContent = space.name;
    $('dimensions').textContent = dims(space.dims);
    $('weight-limit').textContent = space.limit ? fmt(space.limit) + ' kg limit' : 'No weight limit set';
    $('goal').value = goal;
    $('total').textContent = total;
    $('undo').disabled = !undo.length;
    $('redo').disabled = !redo.length;
    $('add').disabled = total >= 80 || items.length >= 24;
    const rows = items.map((t, i) => {
      const row = el('div', null, 'item'),
        edit = button('', () => itemForm(i), 'edit'),
        label = el('span', t.name);
      edit.title = 'Edit ' + t.name;
      edit.append(cube(i), label);
      line(label, dims(t.dims) + ' · ' + fmt(t.kg) + ' kg');
      if (rules(t)) line(label, rules(t));
      function adjust(delta) {
        const b = button(delta > 0 ? '＋' : '−', () =>
          change({ ...p(), items: items.map((v, k) => (k === i ? { ...v, qty: v.qty + delta } : v)) }),
        );
        b.disabled = delta > 0 ? total >= 80 : t.qty === 1;
        b.setAttribute('aria-label', (delta > 0 ? 'Add one ' : 'Remove one ') + t.name);
        return b;
      }
      const qty = el('div', null, 'quantity');
      qty.append(adjust(-1), el('span', t.qty), adjust(1));
      row.append(edit, qty);
      row.onmouseenter = () => {
        if (!playing && !view.selected) {
          view.spot = i;
          draw();
        }
      };
      row.onmouseleave = () => {
        view.spot = null;
        draw();
      };
      return row;
    });
    $('items').replaceChildren(...rows);
    if (!rows.length) $('items').append(el('p', 'Add the first item to your space.', 'caption'));
  }
  function refresh() {
    stop();
    $('multi').hidden = true;
    if (worker) worker.terminate();
    worker = null;
    inventory();
    cache.clear();
    result = null;
    view.selected = null;
    view.spot = null;
    view.step = 0;
    $('report').replaceChildren();
    $('meter').replaceChildren();
    $('detail').hidden = true;
    for (const id of ['fit', 'volume', 'weight', 'mass', 'step-count']) $(id).textContent = '—';
    $('score').textContent = 'Calculating…';
    $('deep').textContent = state.deep ? '✧  Deep search on' : '✧  Deep optimize';
    $('deep').setAttribute('aria-pressed', state.deep);
    $('deep').title = state.deep ? 'Return to quick search' : 'Search more combinations';
    for (const id of ['play', 'prev', 'next', 'steps']) $(id).disabled = true;
    draw();
    const request = state;
    function complete({ solution, error }) {
      if (request !== state) return;
      if (worker) worker.terminate();
      worker = null;
      if (error) {
        notice(error);
        $('score').textContent = 'Check plan';
        return;
      }
      result = solution;
      view.step = result.boxes.length;
      stats();
      stepUI();
      report();
      draw();
    }
    function local() {
      if (request !== state) return;
      let solution;
      try {
        solution = Stow.solve(p(), state.deep);
      } catch (e) {
        complete({ error: e.message });
        return;
      }
      complete({ solution });
    }
    if (location.protocol.startsWith('http') && !document.documentElement.hasAttribute('data-offline')) {
      try {
        worker = new Worker('worker.js?v=2');
        worker.onmessage = (e) => complete(e.data);
        worker.onerror = local;
        worker.postMessage(request);
        return;
      } catch {}
    }
    setTimeout(local, 0);
  }
  function stats() {
    const n = result.boxes.length,
      total = count(p()),
      diff = total - n,
      limit = p().space.limit;
    $('fit').textContent = n + ' / ' + total;
    $('score').textContent = !total ? 'Empty space' : diff ? diff + ' left out' : '✓ All items fit';
    $('score').classList.toggle('warn', diff > 0);
    $('multi').hidden = !diff;
    $('trip-message').textContent = n
      ? diff + ' pieces left after this load.'
      : 'Check which pieces need a larger space.';
    if (diff === 1 && n) $('trip-message').textContent = '1 piece left after this load.';
    $('volume').textContent = pct(result);
    $('weight').textContent = fmt(result.weight / 1000) + ' kg';
    $('mass').textContent = limit
      ? fmt((Math.round(limit * 1000) - result.weight) / 1000) + ' kg spare'
      : 'Limit not set';
    $('loss').textContent = diff;
    $('meter').replaceChildren(
      ...p().items.map((t, i) => {
        const bar = el('i');
        bar.style.background = color(i);
        bar.title = t.name;
        bar.style.width =
          (result.boxes.filter((b) => b.type === i).length * Stow.product(t.dims) * 100000) /
            result.capacity +
          '%';
        return bar;
      }),
    );
    $('steps').max = n;
    $('steps').disabled = $('play').disabled = n === 0;
  }
  function draw() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      d = Math.min(window.devicePixelRatio || 1, 3);
    if (w < 70 || h < 90) return;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    if (!result) {
      ctx.clearRect(0, 0, w, h);
      hit = () => null;
      return;
    }
    hit = Scene.draw(ctx, w, h, result, view);
  }
  new ResizeObserver(draw).observe(canvas);
  function camera(key) {
    const { az, el } = initial();
    view.az = key === 'iso' ? az : 0;
    view.el = key === 'top' ? Math.PI / 2 : key === 'front' ? 0 : el;
    for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === key);
    draw();
  }
  for (const b of $('views').children) b.onclick = () => camera(b.dataset.view);
  function toggle(key, id) {
    view[key] = key === 'spread' ? 1 - view[key] : !view[key];
    $(id).setAttribute('aria-pressed', !!view[key]);
    stepUI();
    draw();
  }
  $('labels').onclick = () => toggle('labels', 'labels');
  $('spread').onclick = () => toggle('spread', 'spread');
  $('reset-view').onclick = () => {
    if (view.spread) toggle('spread', 'spread');
    if (!view.labels) toggle('labels', 'labels');
    camera('iso');
    select(null);
  };
  let pointer;
  function orbit(a, b) {
    view.az = a;
    view.el = Math.max(0, Math.min(Math.PI / 2, b));
    for (const btn of $('views').children) btn.setAttribute('aria-pressed', 'false');
    draw();
  }
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, a: view.az, b: view.el, moved: false };
  };
  canvas.onpointermove = (e) => {
    if (!pointer || pointer.id !== e.pointerId) return;
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y;
    if (Math.hypot(dx, dy) > 4 || pointer.moved) {
      pointer.moved = true;
      orbit(pointer.a + dx * 0.009, pointer.b + dy * 0.008);
    }
  };
  canvas.onpointerup = (e) => {
    if (!pointer || pointer.id !== e.pointerId) return;
    if (!pointer.moved) {
      const rect = canvas.getBoundingClientRect(),
        id = hit([e.clientX - rect.left, e.clientY - rect.top]);
      select(id === view.selected ? null : id);
    }
    pointer = null;
  };
  canvas.onpointercancel = () => (pointer = null);
  canvas.onkeydown = (e) => {
    const k = e.key;
    if (k === 'Escape') {
      select(null);
      return;
    }
    if (!k.startsWith('Arrow')) return;
    e.preventDefault();
    orbit(
      view.az + 0.15 * ((k === 'ArrowRight') - (k === 'ArrowLeft')),
      view.el + 0.12 * ((k === 'ArrowUp') - (k === 'ArrowDown')),
    );
  };
  function select(id) {
    stop();
    view.selected = id;
    view.spot = null;
    stepUI();
    draw();
  }
  function stepUI() {
    if (!result) return;
    const n = result.boxes.length,
      k = view.step;
    $('steps').value = k;
    $('step-count').textContent = k + ' / ' + n;
    $('prev').disabled = k === 0;
    $('next').disabled = k === n;
    const b = view.selected
      ? result.boxes.find((b) => b.id === view.selected)
      : k < n || playing
        ? result.boxes[k - 1]
        : null;
    const detail = $('detail');
    detail.hidden = !b;
    if (b) {
      const t = p().items[b.type],
        no = result.boxes.indexOf(b) + 1;
      const title = el('b', no + '. ' + t.name + ' · ' + b.copy + ' of ' + t.qty);
      detail.replaceChildren(title);
      line(detail, [size(b), fmt(t.kg) + ' kg', rules(t)].filter(Boolean).join(' · '));
      line(detail, 'From back-left floor (X / Y / Z) · ' + pos(b));
    }
    $('view-tip').textContent = view.selected
      ? 'Select empty space to clear the highlight'
      : view.spread
        ? 'Separated for inspection · Gaps are illustrative'
        : 'Drag to rotate · Select a box to inspect';
  }
  function move(k, withLift = false) {
    if (!result) return;
    view.step = Math.min(result.boxes.length, Math.max(0, k));
    view.selected = null;
    view.spot = null;
    view.lift = withLift ? 0.6 : 0;
    stepUI();
    draw();
  }
  function stop() {
    playing = false;
    cancelAnimationFrame(frame);
    view.lift = 0;
    $('play').textContent = '▶';
    $('play').setAttribute('aria-label', 'Play packing order');
    $('play').title = 'Play packing order';
  }
  function manual(k) {
    stop();
    move(k);
  }
  $('steps').oninput = (e) => manual(+e.target.value);
  $('next').onclick = () => manual(view.step + 1);
  $('prev').onclick = () => manual(view.step - 1);
  $('speed').onclick = () => {
    speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
    $('speed').textContent = speed + '×';
  };
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function tick(time) {
    if (!playing) return;
    const fraction = ((time - last) * speed) / 1100;
    if (fraction >= 1) {
      if (view.step === result.boxes.length) {
        stop();
        stepUI();
        draw();
        return;
      }
      last = time;
      move(view.step + 1, !reduceMotion.matches);
    } else if (view.lift) {
      view.lift = 0.6 * Math.max(0, 1 - fraction * 2.5) ** 2;
      draw();
    }
    frame = requestAnimationFrame(tick);
  }
  $('play').onclick = () => {
    if (playing) {
      stop();
      stepUI();
      draw();
      return;
    }
    playing = true;
    $('play').textContent = 'Ⅱ';
    $('play').title = 'Pause';
    $('play').setAttribute('aria-label', 'Pause');
    move(view.step >= result.boxes.length ? 0 : view.step);
    last = performance.now() - 850 / speed;
    frame = requestAnimationFrame(tick);
  };

  const tabs = ['compare', 'sequence', 'outside'];
  for (const id of tabs)
    $(id).onclick = () => {
      page = id;
      report();
    };
  function option(primary, secondary, fn) {
    const btn = button('', fn, 'option'),
      label = el('span', primary, 'report-name');
    line(label, secondary);
    btn.append(label);
    return btn;
  }
  function report() {
    const out = $('report');
    for (const id of tabs) $(id).setAttribute('aria-pressed', id === page);
    out.replaceChildren();
    out.scrollTop = 0;
    if (!result) return;
    const tip = (txt) => out.append(el('p', txt, 'caption'));
    if (page === 'compare') {
      tip('Select a space to use it. Presets use quick search and illustrative dimensions.');
      const current = p().space;
      const all = [
        current,
        ...Plans.presets.filter((s) => s.limit !== current.limit || dims(s.dims) !== dims(current.dims)),
      ];
      const entries = all.map((s, i) => {
        const btn = option(
          s.name + (i ? '' : ' · Current'),
          dims(s.dims) + ' · ' + (s.limit ? fmt(s.limit) + ' kg limit' : 'No limit set'),
          () => {
            change({ ...p(), space: s });
            if (innerWidth <= 800) $('stage').scrollIntoView({ block: 'center' });
          },
        );
        if (!i) {
          btn.classList.add('active');
          btn.disabled = true;
        }
        const badge = el('span', '…', 'badge');
        btn.append(badge);
        out.append(btn);
        return { s, btn, badge, i };
      });
      function fill(n) {
        if (!entries[n] || !entries[n].btn.isConnected) return;
        const { btn, badge, s, i } = entries[n];
        if (i && !cache.has(s)) cache.set(s, Stow.solve({ ...p(), space: s }));
        const sol = i ? cache.get(s) : result;
        badge.textContent = sol.boxes.length + ' / ' + count(p()) + ' fit';
        badge.classList.toggle('warn', !!sol.left.length);
        btn.append(el('span', pct(sol), 'caption'));
        if (i) btn.append(el('span', '›'));
        setTimeout(() => fill(n + 1), 0);
      }
      fill(0);
    } else if (page === 'sequence') {
      tip(
        'Measure X to the right, Y toward you and Z up from the back-left floor corner in the front view. Select a step to replay up to it.',
      );
      if (!result.boxes.length) tip('No pieces packed.');
      result.boxes.forEach((b, i) => {
        const t = p().items[b.type];
        const btn = option(
          i + 1 + '. ' + t.name + ' (' + b.copy + '/' + t.qty + ') · ' + size(b),
          ['X / Y / Z · ' + pos(b), fmt(t.kg) + ' kg', rules(t)].filter(Boolean).join(' · '),
          () => {
            manual(i + 1);
            select(b.id);
            $('stage').scrollIntoView({ block: 'center' });
          },
        );
        btn.prepend(cube(b.type));
        out.append(btn);
      });
    } else {
      if (!result.left.length) tip(count(p()) ? 'Every piece has a place.' : 'No items yet.');
      else
        tip(
          'Edit an item below, change the space or try deep search. A missed placement may still be possible.',
        );
      p().items.forEach((t, i) => {
        const left = result.left.filter((b) => b.type === i);
        if (!left.length) return;
        const btn = option(
          left.length + ' × ' + t.name,
          [...new Set(left.map((b) => b.reason))].join(' · '),
          () => itemForm(i),
        );
        btn.prepend(cube(i));
        btn.append(el('span', 'Edit'));
        out.append(btn);
      });
    }
  }
  const modal = $('modal'),
    form = $('editor'),
    fields = $('fields'),
    actions = $('actions');
  function close() {
    modal.close();
  }
  $('close').onclick = close;
  function openForm(title, html = '', fn, save = 'Save') {
    modal.classList.remove('journeys');
    stop();
    stepUI();
    draw();
    $('heading').textContent = title;
    fields.innerHTML = html;
    actions.replaceChildren();
    $('error').textContent = '';
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!fn) return;
      try {
        fn();
        close();
      } catch (err) {
        $('error').textContent = err.message;
      }
    };
    if (fn) {
      actions.append(button('Cancel', close), el('button', save, 'primary'));
    }
    if (!modal.open) modal.showModal();
    modal.scrollTop = 0;
  }
  const nameInput =
    '<label>Name<input required id="new-name" maxlength="54" autocomplete="off"></label>';
  const dimensions =
    '<div class="set">' +
    ['Length', 'Width', 'Height']
      .map(
        (name, i) =>
          `<label>${name} (cm)<input type="number" required id="d${i}" min=".1" max="2000" step=".1"></label>`,
      )
      .join('') +
    '</div>';
  const massInput = '<input required type="number" id="kg" min="0" max="100000" step=".001">';
  function loadFields(s) {
    $('new-name').value = s.name;
    s.dims.forEach((n, i) => ($('d' + i).value = n));
    $('kg').value = s.kg ?? s.limit;
  }
  const readFields = () => ({
    name: $('new-name').value,
    dims: [0, 1, 2].map((i) => +$('d' + i).value),
  });
  $('rename').onclick = () => {
    openForm('Rename plan', nameInput, () => change({ ...p(), name: $('new-name').value }, state.deep));
    $('new-name').value = p().name;
    $('new-name').select();
  };
  $('space-edit').onclick = () => {
    openForm(
      'Edit space',
      '<label>Start from a preset<select id="preset"><option value="">Current space</option></select></label>' +
        nameInput +
        dimensions +
        '<label>Weight limit (kg)' +
        massInput +
        '</label><p>Use interior measurements. Allow room for padding. A limit of 0 skips the weight check.</p>',
      () => change({ ...p(), space: { ...readFields(), limit: +$('kg').value } }),
      'Use space',
    );
    Plans.presets.forEach((s, i) => $('preset').add(new Option(s.name + ' · ' + dims(s.dims), i)));
    $('preset').onchange = (e) => loadFields(Plans.presets[e.target.value] || p().space);
    loadFields(p().space);
  };
  function itemForm(i) {
    const items = p().items.slice(),
      t = items[i],
      mode = t ? 'Edit item' : 'Add item';
    openForm(
      mode,
      nameInput +
        dimensions +
        '<div class="set"><label>Each (kg)' +
        massInput +
        `</label><label>Quantity<input type="number" required min="1" max="80" step="1" id="qty"></label></div>
 <label>Orientation<select id="mode"><option value="any">Any rotation</option><option value="upright">Keep upright · turn on base</option><option value="fixed">Fixed · no rotation</option></select></label>
 <label class="check"><input type="checkbox" id="top">Nothing on top</label>`,
      () => {
        items[i] = {
          ...readFields(),
          kg: +$('kg').value,
          qty: +$('qty').value,
          mode: $('mode').value,
          top: $('top').checked,
        };
        change({ ...p(), items });
      },
      t ? 'Save item' : 'Add to plan',
    );
    if (t) {
      actions.prepend(
        button(
          'Delete',
          () => {
            items.splice(i, 1);
            change({ ...p(), items });
            close();
          },
          'danger',
        ),
      );
      loadFields(t);
      $('mode').value = t.mode;
      $('top').checked = t.top;
    } else loadFields({ name: '', dims: [30, 20, 15], kg: 1 });
    $('qty').value = t?.qty ?? 1;
    $('new-name').select();
  }
  $('add').onclick = () => itemForm(p().items.length);
  $('examples').onclick = () => {
    openForm('Choose a plan', '<p>These replace the open plan. Use Undo to go back.</p>');
    for (const demo of Plans.examples)
      fields.append(
        option(demo.name, demo.space.name + ' · ' + count(demo) + ' pieces', () => {
          change(demo);
          close();
        }),
      );
    fields.append(
      button(
        '＋ Start with empty inventory',
        () => {
          change({ ...p(), name: 'New plan', items: [] });
          close();
        },
        'dashed',
      ),
    );
  };
  $('help').onclick = $('read-more').onclick = () => {
    openForm(
      'Plan a load',
      `<p><b>1. Measure inside.</b> Edit the space, then select an item to adjust its dimensions, quantity, weight and handling rules. Use up to 24 item types and 80 pieces per load.</p>
 <p><b>2. Explore the layout.</b> Drag to orbit, tap a box for coordinates or choose Separate to see gaps. Numbers are packing steps. Press Play to build the stack in order. Totals describe the finished plan.</p>
 <p><b>3. Test alternatives.</b> Compare spaces or choose a priority. Quick search tries 10 arrangements. Deep search runs 36 passes, keeping extra alternatives for up to 40 pieces. It may miss a better arrangement.</p>
 <p><b>4. Take it along.</b> Open File to print, export or import a plan. Changes save on this device when browser storage is available. Shared links contain your inventory.</p>
 <p><b>Assumptions.</b> Boxes enter from above and require full base support. Check access, padding, weight distribution, material strength and restraints separately. Numbers are estimates.</p>`,
    );
  };
  function download(blob, ext) {
    const a = el('a');
    a.download = 'stowloom.' + ext;
    a.href = URL.createObjectURL(blob);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function upload(csv) {
    const u = $('upload');
    u.value = '';
    u.accept = csv ? '.csv' : '.json';
    u.onchange = async () => {
      const f = u.files[0];
      if (!f) return;
      try {
        if (f.size > 48000) throw Error('File is larger than 48 KB.');
        const raw = await f.text();
        if (csv) change({ ...p(), items: Plans.parseCSV(raw) });
        else {
          const data = JSON.parse(raw);
          change(data.plan ?? data, data.deep === true);
        }
        close();
      } catch (e) {
        $('error').textContent = e instanceof SyntaxError ? 'Invalid JSON file.' : e.message;
      }
    };
    u.click();
  }
  function importCSV() {
    openForm(
      'Import inventory',
      '<p>Use the template columns, including orientation (any, upright or fixed) and nothing_on_top (true or false). Import replaces the item list. You can undo it.</p>',
    );
    fields.append(
      button('Download example CSV', () =>
        download(new Blob([Plans.csv(Plans.examples[0])], { type: 'text/csv' }), 'csv'),
      ),
      button('Choose CSV file', () => upload(true), 'primary'),
    );
  }
  $('import').onclick = importCSV;
  function png() {
    const image = el('canvas');
    image.width = 1800;
    image.height = 1440;
    const c = image.getContext('2d');
    c.scale(2, 2);
    c.fillStyle = 'white';
    c.fillRect(0, 0, 900, 720);
    c.fillStyle = '#13253d';
    c.font = 'bold 25px Arial';
    c.fillText(p().name, 32, 45, 645);
    c.fillStyle = '#344fe7';
    c.fillText('Stowloom', 740, 45);
    c.font = '15px Arial';
    c.fillStyle = '#405574';
    c.fillText(
      p().space.name +
        ' · ' +
        dims(p().space.dims) +
        '   /   ' +
        result.boxes.length +
        ' of ' +
        count(p()) +
        ' fit   /   ' +
        pct(result) +
        ' used   /   ' +
        fmt(result.weight / 1000) +
        ' kg',
      32,
      74,
      830,
    );
    c.save();
    c.translate(0, 90);
    Scene.draw(c, 900, 480, result, { ...view, lift: 0, spot: null, selected: null });
    c.restore();
    c.save();
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = '#f2f6fb';
    c.fillRect(0, 90, 900, 480);
    c.restore();
    c.font = 'bold 14px Arial';
    c.fillStyle = '#13253d';
    c.fillText(
      'Step ' + view.step + ' of ' + result.boxes.length + (view.spread ? ' · Separated view' : ''),
      32,
      596,
    );
    const types = p().items;
    const cols = Math.max(3, Math.ceil(types.length / 4)),
      width = 840 / cols;
    c.font = '13px Arial';
    types.forEach((t, i) => {
      const x = 30 + (i % cols) * width,
        y = 623 + Math.floor(i / cols) * 24;
      c.fillStyle = color(i);
      c.fillRect(x, y - 11, 12, 12);
      c.fillStyle = '#24364b';
      c.fillText(t.qty + ' × ' + t.name, x + 18, y, width - 28);
    });
    image.toBlob((blob) => {
      if (blob) download(blob, 'png');
      else notice('Image export failed. Try printing instead.');
    });
  }
  function loadPlanner() {
    const snapshot = state,
      plan = p();
    let task = null,
      observer = null,
      closed = false;
    openForm('Plan all trips', '<p>Checking the remaining inventory…</p>');
    modal.classList.add('journeys');
    modal.addEventListener(
      'close',
      () => {
        closed = true;
        task?.terminate();
        observer?.disconnect();
      },
      { once: true },
    );
    function populate({ solution, error }) {
      task?.terminate();
      if (closed || !modal.open || snapshot !== state) return;
      if (error) {
        fields.replaceChildren(el('p', error));
        return;
      }
      const { loads, lowerBound, excluded } = solution;
      const packed = count(plan) - excluded.length;
      const n = loads.length;
      const main =
        n + ' trip' + (n === 1 ? '' : 's') + ' · ' + packed + ' of ' + count(plan) + ' pieces';
      $('heading').textContent = main;
      const bound =
        n === lowerBound
          ? 'This reaches the volume and weight lower bound.'
          : 'Volume and weight require at least ' +
            lowerBound +
            ' trips. A tighter layout may be possible.';
      fields.replaceChildren(
        el('p', plan.space.name + ' · ' + dims(plan.space.dims) + (n ? ' · ' + bound : '')),
      );
      if (excluded.length) {
        const note = el('div', null, 'warn');
        note.append(el('b', 'Cannot fit even in an empty space'));
        plan.items.forEach((t, type) => {
          const items = excluded.filter((b) => b.type === type);
          if (items.length) line(note, items.length + ' × ' + t.name + ' · ' + items[0].reason);
        });
        fields.append(note);
      }
      actions.append(
        button('Close', close),
        button(
          'Download trip CSV',
          () => {
            download(new Blob([Plans.manifest(plan, solution)], { type: 'text/csv' }), 'trips.csv');
          },
          'primary',
        ),
      );
      if (!n) return;
      const row = el('div', null, 'row'),
        picker = el('select'),
        label = el('div', null, 'load-select');
      picker.setAttribute('aria-label', 'Choose trip');
      loads.forEach((load, i) =>
        picker.add(
          new Option(
            'Trip ' + (i + 1) + ' · ' + load.boxes.length + ' pcs · ' + fmt(load.weight / 1000) + ' kg',
            i,
          ),
        ),
      );
      const prev = button('‹', () => show(+picker.value - 1)),
        next = button('›', () => show(+picker.value + 1));
      prev.setAttribute('aria-label', 'Previous trip');
      next.setAttribute('aria-label', 'Next trip');
      label.append(picker);
      row.append(prev, label, next);
      const graphic = el('canvas', null, 'trip-view'),
        list = el('div', null, 'trip-list');
      graphic.setAttribute('role', 'img');
      graphic.setAttribute('aria-label', 'Layout for the selected trip');
      fields.append(
        row,
        graphic,
        el('p', 'Select a step to see the stack so far. Select it again to see the full trip.'),
        list,
      );
      let chosen = null;
      function render() {
        const load = loads[+picker.value],
          w = graphic.clientWidth,
          h = graphic.clientHeight;
        if (w < 80 || h < 90) return;
        graphic.width = 2 * w;
        graphic.height = 2 * h;
        const context = graphic.getContext('2d');
        context.scale(2, 2);
        Scene.draw(context, w, h, load, {
          ...initial(),
          step: chosen == null ? load.boxes.length : chosen + 1,
          selected: load.boxes[chosen]?.id,
        });
      }
      function show(i) {
        picker.value = i;
        prev.disabled = i === 0;
        next.disabled = i === n - 1;
        chosen = null;
        list.replaceChildren();
        list.scrollTop = 0;
        loads[i].boxes.forEach((box, j) => {
          const t = plan.items[box.type];
          const btn = option(
            j + 1 + '. ' + t.name + ' (' + box.copy + '/' + t.qty + ') · ' + size(box),
            ['X / Y / Z · ' + pos(box), fmt(t.kg) + ' kg', rules(t)].filter(Boolean).join(' · '),
            () => {
              chosen = chosen === j ? null : j;
              [...list.children].forEach((node, k) => node.classList.toggle('active', chosen === k));
              render();
            },
          );
          btn.prepend(cube(box.type));
          list.append(btn);
        });
        render();
      }
      picker.onchange = () => show(+picker.value);
      observer = new ResizeObserver(render);
      observer.observe(graphic);
      show(0);
    }
    function local() {
      if (closed) return;
      let solution;
      try {
        solution = Stow.trips(plan, state.deep);
      } catch (e) {
        populate({ error: e.message });
        return;
      }
      populate({ solution });
    }
    if (location.protocol.startsWith('http') && !document.documentElement.hasAttribute('data-offline')) {
      try {
        task = new Worker('worker.js?v=2');
        task.onmessage = (e) => populate(e.data);
        task.onerror = local;
        task.postMessage({ ...state, multiple: true });
        return;
      } catch {}
    }
    setTimeout(local, 0);
  }
  $('trips').onclick = loadPlanner;
  function printPlan() {
    close();
    const prev = { ...view },
      tab = page;
    Object.assign(view, initial(), { step: result.boxes.length });
    page = 'sequence';
    stepUI();
    report();
    draw();
    const restore = () => {
      Object.assign(view, prev);
      page = tab;
      stepUI();
      report();
      draw();
    };
    window.addEventListener('afterprint', restore, { once: true });
    window.print();
  }
  $('files').onclick = () => {
    openForm(
      'Plan files',
      '<p>Download a copy before switching devices. Opening a file replaces this plan and can be undone.</p>',
    );
    fields.append(
      option('Save plan', 'JSON · space, items, rules and search mode', () =>
        download(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), 'json'),
      ),
      option('Open saved plan', 'Read a local JSON file', () => upload(false)),
      option('Export inventory', 'CSV · spreadsheet of items and dimensions', () =>
        download(new Blob([Plans.csv(p())], { type: 'text/csv' }), 'csv'),
      ),
      button('Import inventory', importCSV, 'option'),
    );
    if (result)
      fields.append(
        option('Save image', 'PNG · current view, totals and color key', png),
        option('Print packing order', 'Full layout and step-by-step coordinates', printPlan),
      );
  };
  $('share').onclick = () => {
    openForm(
      'Share a copy',
      '<p>Anyone with this link can read the plan, including item names. Edits stay separate. Avoid including personal information.</p><label>Plan link<textarea rows="4" id="link" readonly></textarea></label>',
    );
    const url = live + Plans.encode(p(), state.deep);
    $('link').value = url;
    if (url.length > 2000)
      fields.append(el('p', 'Some apps shorten long links. Send the saved JSON instead if needed.'));
    const copy = button(
      'Copy link',
      async () => {
        try {
          await navigator.clipboard.writeText(url);
          copy.textContent = '✓ Copied';
        } catch {
          $('link').select();
          $('error').textContent = 'Select Copy from the browser menu or press Ctrl/Cmd + C.';
        }
      },
      'primary',
    );
    actions.append(button('Close', close), copy);
  };
  refresh();
})();
