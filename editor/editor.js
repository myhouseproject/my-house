/* Edytor projektu w portalu – v1.
 * Źródłem prawdy pozostaje YAML: edytor zmienia moduł płytek (bathroom-tile-design.yaml),
 * pokazuje go na żywo w 3D i 2D, a zapisuje jako Pull Request do repozytorium.
 * Moduły: Właściwości (dowolny element) · Płytki · YAML · Zapis.
 * Wymaga: EDITOR_DATA (aktualizuj_podglad.py), TileLayout (editor/tile_layout.js), jsyaml.
 */
(function () {
  'use strict';
  if (typeof EDITOR_DATA === 'undefined' || !EDITOR_DATA || !window.TileLayout) return;
  const T = window.TileLayout, D = EDITOR_DATA, YAML = window.jsyaml;
  const TILE_FILE = D.tile_design_path, FINISH_FILE = D.finishes_path;
  const original = JSON.stringify(D.finishes.tile_design);
  const state = {
    cfg: JSON.parse(JSON.stringify(D.finishes)),
    variant: D.finishes.tile_design.active_variant,
    group: 'FLOOR', scope: 'group', selected: null, tab: 'props', open: false,
  };
  const $e = (sel, root) => (root || document).querySelector(sel);
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const fmt = (n, d = 2) => Number(n).toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
  const design = () => state.cfg.tile_design;
  const surfaces = () => state.cfg.surfaces;
  const groupSurfaces = g => surfaces().filter(s => (s.plan_group || s.id) === g && s.finish === 'tile');
  const groupLabel = g => ((design().plan_groups || {})[g] || {}).label || g;
  const dirty = () => JSON.stringify(design()) !== original;

  // ---------------------------------------------------------------- style + szkielet
  document.head.append(el('style', {}, `
#editorPanel{position:absolute;top:0;right:0;bottom:0;width:min(460px,100vw);background:#fbfcfc;border-left:1px solid #cbd7d9;box-shadow:-6px 0 24px #0002;z-index:60;display:none;flex-direction:column;font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#203943}
#editorPanel.open{display:flex}
#editorPanel header{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e1e8ea}
#editorPanel header strong{flex:1;font-size:14px}#editorPanel .dirty{color:#b3261e;font-size:11px}
#editorPanel nav{display:flex;border-bottom:1px solid #e1e8ea}#editorPanel nav button{flex:1;padding:8px 4px;border:0;background:none;cursor:pointer;font:inherit;color:#53656e;border-bottom:2px solid transparent}
#editorPanel nav button.on{color:#176477;border-bottom-color:#176477;font-weight:600}
#editorPanel .body{flex:1;overflow:auto;padding:12px}
#editorPanel h4{margin:12px 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#53656e}
#editorPanel .grid{display:grid;grid-template-columns:auto 1fr;gap:6px 10px;align-items:center}
#editorPanel label{color:#53656e}#editorPanel select,#editorPanel input[type=number],#editorPanel input[type=password],#editorPanel input[type=text]{width:100%;padding:5px 6px;border:1px solid #cbd7d9;border-radius:6px;font:inherit;background:#fff}
#editorPanel .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
#editorPanel button.act{padding:6px 10px;border:1px solid #176477;background:#176477;color:#fff;border-radius:6px;cursor:pointer;font:inherit}
#editorPanel button.sec{padding:6px 10px;border:1px solid #cbd7d9;background:#fff;color:#203943;border-radius:6px;cursor:pointer;font:inherit}
#editorPanel pre,#editorPanel textarea{width:100%;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f3f6f7;border:1px solid #e1e8ea;border-radius:6px;padding:8px;white-space:pre;overflow:auto;box-sizing:border-box}
#editorPanel textarea{min-height:52vh;resize:vertical}
#editorPanel table{width:100%;border-collapse:collapse;font-size:12px}#editorPanel td,#editorPanel th{padding:4px 6px;border-bottom:1px solid #e9eef0;text-align:left}
#editorPanel th{color:#53656e;font-weight:600}#editorPanel .warn{color:#b3261e;font-weight:600}#editorPanel .muted{color:#7a8a90;font-size:12px}
#editorPanel .chips{display:flex;flex-wrap:wrap;gap:4px}#editorPanel .chips button{padding:4px 8px;border:1px solid #cbd7d9;border-radius:14px;background:#fff;cursor:pointer;font:inherit;font-size:12px}
#editorPanel .chips button.on{background:#203943;color:#fff;border-color:#203943}
#editorPanel svg{width:100%;height:auto;background:#fff;border:1px solid #e1e8ea;border-radius:6px;margin-top:8px}
#editorPanel .msg{margin-top:8px;font-size:12px}#editorPanel .err{color:#b3261e}
#btnEditor[aria-pressed=true]{background:#176477;color:#fff}
@media (max-width:640px){#editorPanel{top:auto;height:62vh;width:100vw;border-left:0;border-top:1px solid #cbd7d9;border-radius:12px 12px 0 0}}
`));
  const panel = el('aside', { id: 'editorPanel', 'aria-label': 'Edytor' });
  const title = el('strong', {}, 'Edytor');
  const dirtyBadge = el('span', { class: 'dirty' });
  const tabs = { props: 'Właściwości', tiles: 'Płytki', yaml: 'YAML', save: 'Zapis' };
  const nav = el('nav', {}, Object.entries(tabs).map(([k, v]) => el('button', { 'data-tab': k, onclick: () => showTab(k) }, v)));
  const body = el('div', { class: 'body' });
  panel.append(el('header', {}, title, dirtyBadge, el('button', { class: 'sec', onclick: () => toggle(false), 'aria-label': 'Zamknij edytor' }, '✕')), nav, body);
  (document.querySelector('main') || document.body).append(panel);
  const button = document.getElementById('btnEditor');
  if (button) button.addEventListener('click', () => toggle(!state.open));

  function toggle(open) {
    state.open = open; panel.classList.toggle('open', open);
    if (button) button.setAttribute('aria-pressed', String(open));
    if (open) render();
  }
  function showTab(tab) { state.tab = tab; render(); }

  // ---------------------------------------------------------------- 3D: siatka płytek
  function frameMap() {
    const f = D.frame, o = f.origin_mm, X = f.x_axis, Y = f.y_axis, Z = f.z_axis;
    return p => [0, 1, 2].map(i => (o[i] + p[0] * X[i] + p[1] * Y[i] + p[2] * Z[i]) / 1000);
  }
  function surfaceMesh(surface, layout) {
    const [lo, hi] = surface.bbox_mm, [u, v] = surface.uv_axes, n = [0, 1, 2].find(a => a !== u && a !== v);
    const depth = Math.min(Number(layout.tiling.facing_depth_mm), hi[n] - lo[n]);
    const [a, b] = surface.face_side === 'max' ? [hi[n] - depth, hi[n]] : [lo[n], lo[n] + depth];
    const toWorld = frameMap(), positions = [], faces = [];
    const point = (pu, pv, pn) => { const p = [0, 0, 0]; p[u] = pu; p[v] = pv; p[n] = pn; return toWorld(p); };
    for (const piece of layout.pieces) for (const poly of piece.visible) {
      const k = poly.length, base = positions.length;
      for (const [pu, pv] of poly) positions.push(point(pu, pv, a));
      for (const [pu, pv] of poly) positions.push(point(pu, pv, b));
      for (let i = 1; i + 1 < k; i++) { faces.push([base, base + i + 1, base + i]); faces.push([base + k, base + k + i, base + k + i + 1]); }
      for (let i = 0; i < k; i++) { const j = (i + 1) % k; faces.push([base + i, base + j, base + k + j]); faces.push([base + i, base + k + j, base + k + i]); }
    }
    return { positions, faces };
  }
  function apply3D() {
    if (!window.__editorReplaceGeometry) return;
    for (const s of surfaces()) {
      if (s.finish !== 'tile') continue;
      const tiling = T.resolveTiling(state.cfg, s, state.variant);
      const mesh = surfaceMesh(s, T.layoutSurface(s, tiling));
      window.__editorReplaceGeometry('FIN_BATH_' + s.id + '_tiles', mesh.positions, mesh.faces);
    }
  }

  // ---------------------------------------------------------------- 2D: widok ściany / rzut
  function viewMap(group) {
    const s = groupSurfaces(group)[0];
    if (!s || s.role === 'floor' || s.role === 'ceiling') return (pu, pv) => [pu, pv];
    const [u, v] = s.uv_axes, n = [0, 1, 2].find(a => a !== u && a !== v);
    const view = [0, 0, 0]; view[n] = s.face_side === 'min' ? 1 : -1;
    const right = [view[1] * 1 - view[2] * 0, view[2] * 0 - view[0] * 1, 0]; // view × z
    const flip = right[u] < 0;
    return (pu, pv) => [flip ? -pu : pu, pv];
  }
  function drawGroup(group, layouts) {
    const map = viewMap(group), pts = [];
    for (const { layout } of layouts) for (const r of layout.rects) pts.push(map(r[0], r[1]), map(r[2], r[3]));
    if (!pts.length) return el('div', { class: 'muted' }, 'Brak powierzchni z płytkami.');
    const minx = Math.min(...pts.map(p => p[0])), maxx = Math.max(...pts.map(p => p[0]));
    const miny = Math.min(...pts.map(p => p[1])), maxy = Math.max(...pts.map(p => p[1]));
    const W = 420, M = 26, sc = (W - 2 * M) / (maxx - minx), H = (maxy - miny) * sc + 2 * M;
    const P = (x, y) => { const [a, b] = map(x, y); return [(M + (a - minx) * sc).toFixed(1), (M + (maxy - b) * sc).toFixed(1)]; };
    const poly = (points, fill, tip) => `<polygon points="${points.map(([x, y]) => P(x, y).join(',')).join(' ')}" fill="${fill}">${tip ? `<title>${tip}</title>` : ''}</polygon>`;
    const sliver = Number(design().sliver_warning_mm || 0);
    let svg = '';
    for (const { surfaces: ss, layout } of layouts) {
      for (const r of layout.rects) svg += poly([[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], '#9aa3a6');
      for (const p of layout.pieces) {
        const narrow = p.isCut && Math.min(...p.cutSize) < sliver;
        const fill = narrow ? '#e66a5c' : p.isCut ? '#f3d9a8' : '#ece7dc';
        const tip = p.isCut ? `docinka ${fmt(p.cutSize[0], 0)}×${fmt(p.cutSize[1], 0)} mm` : 'płytka cała';
        for (const v of p.visible) svg += poly(v, fill, tip);
      }
      for (const s of ss) for (const o of s.openings_uv_mm || []) {
        const [[u0, v0], [u1, v1]] = o.rect_uv_mm, c = P((u0 + u1) / 2, (v0 + v1) / 2);
        svg += poly([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], '#fff') + `<text x="${c[0]}" y="${c[1]}" font-size="13" font-weight="700" text-anchor="middle">${o.id}</text>`;
      }
      const og = layout.tiling.grid_origin_uv_mm, oc = P(og[0], og[1]);
      svg += `<circle cx="${oc[0]}" cy="${oc[1]}" r="5" fill="#2a7de1" stroke="#fff" stroke-width="2"><title>punkt startu ${og[0]}, ${og[1]} mm</title></circle>`;
    }
    svg += `<text x="${W / 2}" y="${H - 6}" font-size="11" fill="#53656e" text-anchor="middle">${fmt(maxx - minx, 0)} mm</text>`;
    const wrap = el('div');
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H.toFixed(0)}" role="img" aria-label="${groupLabel(group)}">${svg}</svg>`;
    return wrap.firstChild;
  }

  // ---------------------------------------------------------------- edycja modułu płytek
  function variantSpec() { return design().variants[state.variant]; }
  function currentTiling() { const s = groupSurfaces(state.group)[0]; return s ? T.resolveTiling(state.cfg, s, state.variant) : null; }
  function setParam(key, value) {
    const spec = variantSpec(), ss = groupSurfaces(state.group);
    if (!ss.length) return;
    if (state.scope === 'role') {
      spec.roles = spec.roles || {}; const role = ss[0].role;
      spec.roles[role] = Object.assign({}, spec.roles[role], { [key]: value });
    } else {
      spec.surfaces = spec.surfaces || {};
      for (const s of ss) spec.surfaces[s.id] = Object.assign({}, spec.surfaces[s.id], { [key]: value });
    }
    changed();
  }
  function centerOrigin() {
    // Symetryczny układ: oś płytki w środku powierzchni (dla wzorów rzędowych).
    const t = currentTiling(), ss = groupSurfaces(state.group);
    if (!t) return;
    const rects = ss.flatMap(T.surfaceRects), minu = Math.min(...rects.map(r => r[0])), maxu = Math.max(...rects.map(r => r[2]));
    const minv = Math.min(...rects.map(r => r[1]));
    let [l, w] = t.size_uv_mm; if (t.orientation === 'vertical') [l, w] = [w, l];
    const cu = (minu + maxu) / 2, span = maxu - minu, n = Math.round(span / l);
    const u0 = cu - (n % 2 ? l / 2 : 0), v0 = ss[0].role === 'wall' ? minv : (minv + Math.max(...rects.map(r => r[3]))) / 2 - w / 2;
    setParam('grid_origin_uv_mm', [Math.round(u0 * 10) / 10, Math.round(v0 * 10) / 10]);
  }
  function changed() {
    try { for (const s of surfaces()) if (s.finish === 'tile') T.resolveTiling(state.cfg, s, state.variant); }
    catch (e) { showMsg(e.message, true); return; }
    apply3D(); render();
  }

  // ---------------------------------------------------------------- zakładki
  function renderProps() {
    const o = state.selected;
    if (!o) return [el('p', { class: 'muted' }, 'Kliknij element w modelu. Zobaczysz jego dane, źródło i YAML, z którego powstał.')];
    const out = [el('h4', {}, 'Element'), el('div', { class: 'grid' },
      el('label', {}, 'Nazwa'), el('span', {}, o.name),
      el('label', {}, 'Kategoria'), el('span', {}, o.category || '—'),
      el('label', {}, 'Materiał'), el('span', {}, o.material || '—'),
      el('label', {}, 'Pomieszczenie'), el('span', {}, o.room_name || (o.room_number ? 'R' + String(o.room_number).padStart(2, '0') : '—')),
      el('label', {}, 'Status'), el('span', {}, (o.provenance && o.provenance.type) || (o.assumed ? 'assumed' : '—')),
      el('label', {}, 'Źródło'), el('span', {}, o.source || '—'))];
    const sid = o.finish_surface, surface = sid && surfaces().find(s => s.id === sid);
    if (surface) {
      out.push(el('h4', {}, 'YAML źródłowy'), el('div', { class: 'muted' }, FINISH_FILE + ' › surfaces › ' + sid), el('pre', {}, D.surface_yaml[sid] || YAML.dump(surface)));
      if (surface.finish === 'tile') {
        const t = T.resolveTiling(state.cfg, surface, state.variant);
        out.push(el('h4', {}, 'Płytki (wariant ' + state.variant + ')'), el('pre', {}, YAML.dump({ tile_format: t.tile_format, pattern: t.pattern, orientation: t.orientation, grid_origin_uv_mm: t.grid_origin_uv_mm, grout_width_mm: t.grout_width_mm })),
          el('div', { class: 'row' }, el('button', { class: 'act', onclick: () => { state.group = surface.plan_group || surface.id; showTab('tiles'); } }, 'Edytuj płytki tej powierzchni')));
      }
    } else {
      const meta = {};
      for (const [k, v] of Object.entries(o)) {
        if (['positions_m', 'faces', 'verts', 'tri', 'p', 'n', 'uv', 'edge', 'texture_uv', 'center'].includes(k) || k.startsWith('__')) continue;
        if (Array.isArray(v) && v.length > 24) continue;
        meta[k] = v;
      }
      out.push(el('h4', {}, 'Metadane (generowane, tylko odczyt)'), el('pre', {}, YAML.dump(meta, { lineWidth: 100, skipInvalid: true })),
        el('p', { class: 'muted' }, 'Edycja tego typu elementu w kolejnych modułach edytora (ściany, otwory, meble).'));
    }
    return out;
  }

  function renderTiles() {
    const d = design(), out = [];
    out.push(el('h4', {}, 'Wariant'), el('div', { class: 'chips' },
      T.variantNames(state.cfg).map(v => el('button', { class: v === state.variant ? 'on' : '', title: d.variants[v].note || '', onclick: () => { state.variant = v; apply3D(); render(); } },
        v + (v === d.active_variant ? ' ★' : ''))),
      el('button', { onclick: newVariant, title: 'Kopia bieżącego wariantu' }, '+ nowy')));
    out.push(el('div', { class: 'muted' }, (d.variants[state.variant].label || '') + (state.variant === d.active_variant ? '' : ' · ')),
      state.variant === d.active_variant ? null : el('div', { class: 'row' }, el('button', { class: 'sec', onclick: () => { d.active_variant = state.variant; changed(); } }, 'Ustaw jako wariant domu (★)')));
    const groups = Object.keys(d.plan_groups || {}).filter(g => groupSurfaces(g).length);
    out.push(el('h4', {}, 'Powierzchnia'), el('div', { class: 'chips' }, groups.map(g => el('button', { class: g === state.group ? 'on' : '', onclick: () => { state.group = g; render(); } }, g === 'FLOOR' ? 'Podłoga' : g))));
    const t = currentTiling();
    if (!t) return out;
    const opt = (values, current) => values.map(([v, l]) => el('option', { value: v, selected: String(v) === String(current) }, l));
    const presets = Object.entries(state.cfg.tile_format_presets).map(([k, p]) => [k, p.label || k]);
    const pats = T.PATTERNS.map(p => [p, (d.patterns || {})[p] || p]);
    const num = (i) => el('input', { type: 'number', step: '5', value: t.grid_origin_uv_mm[i], onchange: e => { const o = [...t.grid_origin_uv_mm]; o[i] = Number(e.target.value); setParam('grid_origin_uv_mm', o); } });
    out.push(el('div', { class: 'muted' }, groupLabel(state.group)), el('div', { class: 'grid' },
      el('label', {}, 'Zakres zmian'), el('select', { onchange: e => { state.scope = e.target.value; } }, opt([['group', 'tylko ta powierzchnia'], ['role', groupSurfaces(state.group)[0].role === 'floor' ? 'podłoga (rola)' : 'wszystkie ściany']], state.scope)),
      el('label', {}, 'Format'), el('select', { onchange: e => setParam('tile_format', e.target.value) }, opt(presets, t.tile_format)),
      el('label', {}, 'Wzór'), el('select', { onchange: e => setParam('pattern', e.target.value) }, opt(pats, t.pattern)),
      el('label', {}, 'Orientacja'), el('select', { onchange: e => setParam('orientation', e.target.value) }, opt([['horizontal', 'pozioma'], ['vertical', 'pionowa']], t.orientation)),
      el('label', {}, 'Start u [mm]'), num(0), el('label', {}, 'Start v [mm]'), num(1)),
      el('div', { class: 'row' }, el('button', { class: 'sec', onclick: centerOrigin }, 'Wyśrodkuj układ')));
    const items = T.groupLayouts(state.cfg, state.variant)[state.group] || [];
    out.push(drawGroup(state.group, items));
    const sliver = Number(d.sliver_warning_mm || 0);
    for (const { layout } of items) {
      const q = T.orderQuantity(layout), narrow = layout.pieces.filter(p => p.isCut && Math.min(...p.cutSize) < sliver).length;
      out.push(el('table', {}, el('tr', {}, ['m²', 'całe', 'docinane', 'zamówienie', 'wąskie'].map(h => el('th', {}, h))),
        el('tr', {}, el('td', {}, fmt(q.area_m2)), el('td', {}, q.full), el('td', {}, q.cut), el('td', {}, q.order_min + '–' + q.order_max), el('td', { class: narrow ? 'warn' : '' }, narrow))),
        el('div', { class: 'muted' }, 'Docinki: ' + (T.cutList(layout).slice(0, 6).map(([k, n]) => `${k} ×${n}`).join(', ') || 'brak')));
    }
    // podsumowanie wariantu
    const totals = {};
    for (const its of Object.values(T.groupLayouts(state.cfg, state.variant))) for (const { layout } of its) {
      const q = T.orderQuantity(layout), k = layout.tiling.tile_format, t2 = totals[k] = totals[k] || { a: 0, mn: 0, mx: 0 };
      t2.a += q.area_m2; t2.mn += q.order_min; t2.mx += q.order_max;
    }
    out.push(el('h4', {}, 'Cały wariant ' + state.variant), el('table', {}, el('tr', {}, ['format', 'm²', 'zamówienie (szt.)'].map(h => el('th', {}, h))),
      Object.entries(totals).map(([k, v]) => el('tr', {}, el('td', {}, k), el('td', {}, fmt(v.a)), el('td', {}, v.mn + '–' + v.mx)))),
    el('p', { class: 'muted' }, 'Zamówienie: od „m² + zapas” do „każda docinka z nowej płytki”. Kolory: beż – cała, piaskowy – docinka, czerwony – wąska docinka.'));
    return out;
  }
  function newVariant() {
    const names = T.variantNames(state.cfg), next = String.fromCharCode(Math.max(...names.map(n => n.charCodeAt(0))) + 1);
    design().variants[next] = JSON.parse(JSON.stringify(variantSpec()));
    design().variants[next].label = 'Pomysł ' + next + ' – kopia ' + state.variant;
    state.variant = next; changed();
  }

  function tileYaml() {
    return '# Moduł płytek łazienki R07 – warianty układu (zapisywany także przez edytor w portalu).\n' +
      '# Geometria powierzchni: bathroom-finishes.yaml (surfaces). Formaty: tile_format_presets.\n' +
      YAML.dump(design(), { lineWidth: 110, noRefs: true, flowLevel: 3 });
  }
  function renderYaml() {
    const area = el('textarea', { spellcheck: 'false', 'aria-label': 'YAML modułu płytek' });
    area.value = tileYaml();
    const msg = el('div', { class: 'msg' });
    return [el('div', { class: 'muted' }, TILE_FILE), area, el('div', { class: 'row' },
      el('button', { class: 'act', onclick: () => {
        try {
          const data = YAML.load(area.value);
          if (!data || typeof data !== 'object' || !data.variants) throw new Error('Brak sekcji variants.');
          const backup = design(); state.cfg.tile_design = data;
          try { for (const s of surfaces()) if (s.finish === 'tile') T.resolveTiling(state.cfg, s, data.variants[state.variant] ? state.variant : data.active_variant); }
          catch (e) { state.cfg.tile_design = backup; throw e; }
          if (!data.variants[state.variant]) state.variant = data.active_variant;
          apply3D(); render(); showMsg('Zastosowano – model 3D zaktualizowany.');
        } catch (e) { msg.textContent = 'Błąd YAML: ' + e.message; msg.className = 'msg err'; }
      } }, 'Zastosuj'),
      el('button', { class: 'sec', onclick: () => { state.cfg.tile_design = JSON.parse(original); state.variant = state.cfg.tile_design.active_variant; apply3D(); render(); } }, 'Cofnij wszystkie zmiany')), msg];
  }

  function renderSave() {
    const repo = D.repository, token = localStorage.getItem('myhouse.gh_token') || '';
    const tokenInput = el('input', { type: 'password', value: token, placeholder: 'github_pat_…', autocomplete: 'off' });
    const msg = el('div', { class: 'msg' });
    const out = [el('p', {}, dirty() ? 'Masz niezapisane zmiany w module płytek.' : 'Brak zmian do zapisania.'),
      el('h4', {}, 'Zapis jako Pull Request'),
      el('p', { class: 'muted' }, `Zmiana trafia na nową gałąź w ${repo.owner}/${repo.name} i PR do ${repo.base_branch}. Po zmergowaniu GitHub Actions przebuduje model i opublikuje portal.`),
      el('div', { class: 'grid' }, el('label', {}, 'Token GitHub'), tokenInput),
      el('p', { class: 'muted' }, 'Fine-grained token: repozytorium my-house, uprawnienia Contents i Pull requests – zapis. Przechowywany tylko w tej przeglądarce.'),
      el('div', { class: 'row' },
        el('button', { class: 'act', disabled: !dirty(), onclick: () => savePR(tokenInput.value.trim(), msg) }, 'Utwórz PR'),
        el('button', { class: 'sec', onclick: () => download(tileYaml(), TILE_FILE.split('/').pop()) }, 'Pobierz YAML')), msg];
    return out;
  }
  function download(text, name) {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/yaml' })), download: name });
    document.body.append(a); a.click(); a.remove();
  }
  async function savePR(token, msg) {
    const repo = D.repository, api = `https://api.github.com/repos/${repo.owner}/${repo.name}`;
    const say = (t, err) => { msg.textContent = t; msg.className = 'msg' + (err ? ' err' : ''); };
    if (!token) return say('Wpisz token.', true);
    localStorage.setItem('myhouse.gh_token', token);
    const gh = async (path, opts = {}) => {
      const r = await fetch(api + path, Object.assign({}, opts, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' } }));
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${r.status} ${data.message || ''} (${path})`);
      return data;
    };
    try {
      say('Tworzę gałąź…');
      const base = await gh(`/git/ref/heads/${repo.base_branch}`);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      const branch = `editor/plytki-${state.variant}-${stamp}`;
      await gh('/git/refs', { method: 'POST', body: JSON.stringify({ ref: 'refs/heads/' + branch, sha: base.object.sha }) });
      const current = await gh(`/contents/${TILE_FILE}?ref=${encodeURIComponent(branch)}`).catch(() => null);
      const content = btoa(unescape(encodeURIComponent(tileYaml())));
      say('Zapisuję plik…');
      await gh(`/contents/${TILE_FILE}`, { method: 'PUT', body: JSON.stringify({ message: `edytor: płytki R07 – wariant ${state.variant}`, content, branch, sha: current && current.sha }) });
      const pr = await gh('/pulls', { method: 'POST', body: JSON.stringify({ title: `Edytor: płytki R07 (wariant ${state.variant})`, head: branch, base: repo.base_branch,
        body: 'Zmiana modułu płytek z edytora w portalu. CI zbuduje i zwaliduje model; po merge portal zostanie opublikowany.' }) });
      msg.textContent = ''; msg.className = 'msg';
      msg.append('Gotowe: ', el('a', { href: pr.html_url, target: '_blank', rel: 'noopener' }, 'PR #' + pr.number));
    } catch (e) { say('Nie udało się: ' + e.message, true); }
  }

  function showMsg(text, err) {
    const m = el('div', { class: 'msg' + (err ? ' err' : '') }, text);
    body.prepend(m); setTimeout(() => m.remove(), 4000);
  }

  function render() {
    dirtyBadge.textContent = dirty() ? '● niezapisane' : '';
    for (const b of nav.querySelectorAll('button')) b.classList.toggle('on', b.dataset.tab === state.tab);
    if (!state.open) return;
    const content = { props: renderProps, tiles: renderTiles, yaml: renderYaml, save: renderSave }[state.tab]();
    body.replaceChildren(...content.filter(Boolean));
  }

  window.editorSelect = function (o) {
    state.selected = o || null;
    if (o && o.finish_surface && state.open) {
      const s = surfaces().find(x => x.id === o.finish_surface);
      if (s && s.finish === 'tile') state.group = s.plan_group || s.id;
    }
    if (state.open && (state.tab === 'props' || state.tab === 'tiles')) render();
  };
  window.__editor = { state, apply3D, tileYaml, render };
})();
