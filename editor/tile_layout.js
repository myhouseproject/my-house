/* Układ płytek – port 1:1 silnika `tile_layout.py` dla edytora w portalu.
 * Zgodność liczona testem tests/test_tile_layout.py (Python ↔ Node): całe/docinane/m² per ściana.
 * Bez stałych geometrycznych: wszystko z YAML (tile_layout, tile_format_presets, tile_design, surfaces).
 * Działa w przeglądarce (window.TileLayout) i w Node (module.exports).
 */
(function (root) {
  'use strict';
  const PATTERNS = ['stack', 'offset_1_2', 'offset_1_3', 'herringbone', 'diagonal'];
  const ORIENTATIONS = ['horizontal', 'vertical'];
  const FULL_TILE_RATIO = 0.995;
  const CUT_ROUND_MM = 5;
  const ROW_PATTERNS = { stack: 0, offset_1_2: 0.5, offset_1_3: 1 / 3 };

  function variantNames(cfg) { return Object.keys((cfg.tile_design || {}).variants || {}); }
  function activeVariant(cfg) { return (cfg.tile_design || {}).active_variant; }

  function resolveTiling(cfg, surface, variant) {
    const design = cfg.tile_design || {};
    variant = variant || design.active_variant;
    const variants = design.variants || {};
    if (variant != null && !(variant in variants)) throw new Error('Nieznany wariant płytek: ' + variant);
    const spec = variant ? variants[variant] || {} : {};
    const roleOverride = (spec.roles || {})[surface.role] || {};
    const surfaceOverride = (spec.surfaces || {})[surface.id] || {};
    const base = Object.assign({}, cfg.tile_layout);
    const presets = cfg.tile_format_presets || {};
    const formatKey = base.force_format || surfaceOverride.tile_format || roleOverride.tile_format ||
      surface.tile_format || base.active_format;
    const tiling = Object.assign({}, base);
    if (formatKey) {
      if (!(formatKey in presets)) throw new Error('Nieznany format płytek: ' + formatKey);
      Object.assign(tiling, presets[formatKey]);
    }
    for (const layer of [surface, roleOverride, surfaceOverride]) {
      for (const key of ['pattern', 'orientation', 'grid_origin_uv_mm', 'material', 'grout_material', 'product_id']) {
        if (key in layer) tiling[key] = layer[key];
      }
    }
    tiling.tile_format = formatKey;
    tiling.variant = variant;
    if (!tiling.pattern) tiling.pattern = 'stack';
    if (!tiling.orientation) tiling.orientation = 'horizontal';
    if (!PATTERNS.includes(tiling.pattern)) throw new Error('Nieznany wzór płytek: ' + tiling.pattern);
    if (!ORIENTATIONS.includes(tiling.orientation)) throw new Error('Nieznana orientacja płytek: ' + tiling.orientation);
    tiling.waste_pct = (design.waste_allowance_pct || {})[tiling.pattern] || 0;
    return tiling;
  }

  // ---- geometria płaska (uv, mm) -------------------------------------------------
  function polyArea(p) {
    let a = 0;
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
    return Math.abs(a) / 2;
  }
  function rectPoly(r) { return [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]; }
  function bounds(points) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of points) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
    return [a, b, c, d];
  }
  /** Sutherland–Hodgman: wielokąt wypukły ∩ prostokąt osiowy. */
  function clipRect(poly, r) {
    let out = poly;
    const edges = [[0, r[0], 1], [0, r[2], -1], [1, r[1], 1], [1, r[3], -1]];
    for (const [axis, value, sign] of edges) {
      const input = out; out = [];
      if (!input.length) break;
      for (let i = 0; i < input.length; i++) {
        const a = input[i], b = input[(i + 1) % input.length];
        const ina = sign * (a[axis] - value) >= -1e-9, inb = sign * (b[axis] - value) >= -1e-9;
        if (ina) out.push(a);
        if (ina !== inb) {
          const t = (value - a[axis]) / (b[axis] - a[axis]);
          out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        }
      }
    }
    return out.length >= 3 ? out : [];
  }
  /** Odsunięcie wielokąta wypukłego (CCW lub CW) do środka o d. */
  function inset(poly, d) {
    if (!d) return poly;
    let signed = 0;
    for (let i = 0; i < poly.length; i++) { const q = poly[(i + 1) % poly.length]; signed += poly[i][0] * q[1] - q[0] * poly[i][1]; }
    const s = signed > 0 ? 1 : -1, n = poly.length, lines = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len * s, ny = dx / len * s;
      lines.push([[a[0] + nx * d, a[1] + ny * d], [dx, dy]]);
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const [p1, d1] = lines[(i + n - 1) % n], [p2, d2] = lines[i];
      const den = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(den) < 1e-12) { out.push(p2); continue; }
      const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
      out.push([p1[0] + d1[0] * t, p1[1] + d1[1] * t]);
    }
    return out;
  }
  function rotate(points, deg, origin) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return points.map(([x, y]) => [origin[0] + (x - origin[0]) * c - (y - origin[1]) * s,
      origin[1] + (x - origin[0]) * s + (y - origin[1]) * c]);
  }

  // ---- obszar powierzchni ---------------------------------------------------------
  function surfaceBox(surface) {
    const [lo, hi] = surface.bbox_mm, [u, v] = surface.uv_axes;
    return [lo[u], lo[v], hi[u], hi[v]];
  }
  /** Obszar powierzchni minus otwory jako rozłączne prostokąty. */
  function surfaceRects(surface) {
    const box = surfaceBox(surface);
    const holes = (surface.openings_uv_mm || []).map(o => [o.rect_uv_mm[0][0], o.rect_uv_mm[0][1], o.rect_uv_mm[1][0], o.rect_uv_mm[1][1]]);
    const xs = new Set([box[0], box[2]]), ys = new Set([box[1], box[3]]);
    for (const h of holes) {
      for (const x of [h[0], h[2]]) if (x > box[0] && x < box[2]) xs.add(x);
      for (const y of [h[1], h[3]]) if (y > box[1] && y < box[3]) ys.add(y);
    }
    const X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b), rects = [];
    for (let i = 0; i + 1 < X.length; i++) for (let j = 0; j + 1 < Y.length; j++) {
      const cx = (X[i] + X[i + 1]) / 2, cy = (Y[j] + Y[j + 1]) / 2;
      if (!holes.some(h => cx > h[0] && cx < h[2] && cy > h[1] && cy < h[3])) rects.push([X[i], Y[j], X[i + 1], Y[j + 1]]);
    }
    return rects;
  }

  // ---- komórki wzoru --------------------------------------------------------------
  function cells(b, tiling) {
    let [length, width] = tiling.size_uv_mm.map(Number);
    const pattern = tiling.pattern, out = [];
    let rotated = false;
    if (tiling.orientation === 'vertical' && pattern in ROW_PATTERNS) { [length, width] = [width, length]; rotated = true; }
    const [ou, ov] = tiling.grid_origin_uv_mm.map(Number);
    const [minu, minv, maxu, maxv] = b;
    if (pattern in ROW_PATTERNS) {
      const shift = ROW_PATTERNS[pattern];
      for (let j = Math.floor((minv - ov) / width); j < Math.ceil((maxv - ov) / width); j++) {
        const frac = ((j * shift) % 1 + 1) % 1, rowU = ou + frac * length;
        for (let i = Math.floor((minu - rowU) / length) - 1; i < Math.ceil((maxu - rowU) / length) + 1; i++) {
          const u0 = rowU + i * length, v0 = ov + j * width;
          out.push({ poly: rectPoly([u0, v0, u0 + length, v0 + width]), rotated });
        }
      }
      return out;
    }
    if (pattern === 'herringbone') {
      // Okres (W, W) i (L, −L); w komórce płytka pozioma [0,L]×[0,W] i pionowa [0,W]×[W,W+L].
      const ms = [], ns = [];
      for (const [x, y] of [[minu, minv], [maxu, minv], [maxu, maxv], [minu, maxv]]) {
        const du = x - ou, dv = y - ov;
        ms.push((du + dv) / (2 * width)); ns.push((du - dv) / (2 * length));
      }
      const pad = Math.ceil((length + width) / width) + 1;
      for (let m = Math.floor(Math.min(...ms)) - pad; m <= Math.ceil(Math.max(...ms)) + pad; m++) {
        for (let n = Math.floor(Math.min(...ns)) - 2; n <= Math.ceil(Math.max(...ns)) + 2; n++) {
          const u0 = ou + m * width + n * length, v0 = ov + m * width - n * length;
          for (const [r, rot] of [[[u0, v0, u0 + length, v0 + width], false], [[u0, v0 + width, u0 + width, v0 + width + length], true]]) {
            if (r[2] >= minu && r[0] <= maxu && r[3] >= minv && r[1] <= maxv) out.push({ poly: rectPoly(r), rotated: rot });
          }
        }
      }
      return out;
    }
    if (pattern === 'diagonal') {
      const local = rotate([[minu, minv], [maxu, minv], [maxu, maxv], [minu, maxv]], -45, [ou, ov]);
      const lb = bounds(local);
      for (let j = Math.floor((lb[1] - width - ov) / width); j < Math.ceil((lb[3] + width - ov) / width); j++) {
        for (let i = Math.floor((lb[0] - length - ou) / length); i < Math.ceil((lb[2] + length - ou) / length); i++) {
          const r = [ou + i * length, ov + j * width, ou + (i + 1) * length, ov + (j + 1) * width];
          out.push({ poly: rotate(rectPoly(r), 45, [ou, ov]), rotated: false });
        }
      }
      return out;
    }
    throw new Error('Nieobsługiwany wzór: ' + pattern);
  }

  function cutSize(cell, parts, tiling, rotated) {
    let pts = parts.flat();
    if (tiling.pattern === 'diagonal') {
      const c = cell.reduce((s, p) => [s[0] + p[0] / cell.length, s[1] + p[1] / cell.length], [0, 0]);
      pts = rotate(pts, -45, c);
    }
    const b = bounds(pts);
    let a = b[2] - b[0], h = b[3] - b[1];
    if (rotated) [a, h] = [h, a];
    return [Math.round(a * 10) / 10, Math.round(h * 10) / 10];
  }

  /** Układ na zbiorze prostokątów obszaru. Zwraca kawałki z wielokątami wypukłymi. */
  function layoutRects(rects, tiling, id) {
    const area = rects.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
    const result = { id, rects, tiling, area, pieces: [] };
    if (!rects.length) return result;
    const all = [Math.min(...rects.map(r => r[0])), Math.min(...rects.map(r => r[1])),
      Math.max(...rects.map(r => r[2])), Math.max(...rects.map(r => r[3]))];
    const gap = Number(tiling.grout_width_mm) / 2;
    for (const { poly, rotated } of cells(all, tiling)) {
      const cb = bounds(poly);
      const parts = [];
      let pieceArea = 0;
      for (const r of rects) {
        if (cb[2] <= r[0] || cb[0] >= r[2] || cb[3] <= r[1] || cb[1] >= r[3]) continue;
        const c = clipRect(poly, r);
        if (c.length) { const a = polyArea(c); if (a > 1e-6) { parts.push(c); pieceArea += a; } }
      }
      if (!parts.length || pieceArea < 1) continue;
      const cellArea = polyArea(poly), isCut = pieceArea < cellArea * FULL_TILE_RATIO;
      const shrunk = inset(poly, gap), visible = [];
      for (const r of rects) { const c = clipRect(shrunk, r); if (c.length && polyArea(c) > 1e-6) visible.push(c); }
      result.pieces.push({ cell: poly, parts, visible, area: pieceArea, isCut, rotated,
        cutSize: isCut ? cutSize(poly, parts, tiling, rotated) : null });
    }
    return result;
  }

  function layoutSurface(surface, tiling) { return layoutRects(surfaceRects(surface), tiling, surface.id); }

  function orderQuantity(layout) {
    const [l, w] = layout.tiling.size_uv_mm.map(Number), tileM2 = l * w / 1e6;
    const waste = Number(layout.tiling.waste_pct || 0) / 100, areaM2 = layout.area / 1e6;
    const full = layout.pieces.filter(p => !p.isCut).length, cut = layout.pieces.length - full;
    return { area_m2: Math.round(areaM2 * 100) / 100, full, cut,
      order_min: areaM2 ? Math.ceil(areaM2 * (1 + waste) / tileM2 - 1e-9) : 0, order_max: full + cut,
      waste_pct: layout.tiling.waste_pct || 0, tile_m2: Math.round(tileM2 * 1000) / 1000 };
  }

  function cutList(layout) {
    const groups = new Map();
    for (const p of layout.pieces) if (p.isCut) {
      const key = p.cutSize.map(v => Math.round(v / CUT_ROUND_MM) * CUT_ROUND_MM).join('×');
      groups.set(key, (groups.get(key) || 0) + 1);
    }
    return [...groups.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  }

  const TILING_KEYS = ['tile_format', 'size_uv_mm', 'grout_width_mm', 'pattern', 'orientation', 'grid_origin_uv_mm', 'material'];
  function planeKey(s) {
    const [lo, hi] = s.bbox_mm, [u, v] = s.uv_axes, normal = [0, 1, 2].find(a => a !== u && a !== v);
    const face = s.face_side === 'max' ? hi[normal] : lo[normal];
    return [u, v, normal, Math.round(face * 1000) / 1000, s.face_side].join('|');
  }

  /** Jak `tile_layout.group_layouts`: {plan_group: [{surfaces, layout}]} – ściana liczona w całości. */
  function groupLayouts(cfg, variant) {
    const groups = new Map();
    for (const s of cfg.surfaces) {
      if (s.finish !== 'tile') continue;
      const tiling = resolveTiling(cfg, s, variant), key = s.plan_group || s.id;
      const tk = planeKey(s) + '#' + TILING_KEYS.map(k => JSON.stringify(tiling[k])).join('|');
      if (!groups.has(key)) groups.set(key, new Map());
      const bucket = groups.get(key);
      if (!bucket.has(tk)) bucket.set(tk, { surfaces: [], tiling });
      bucket.get(tk).surfaces.push(s);
    }
    const out = {};
    for (const [key, bucket] of groups) {
      out[key] = [...bucket.values()].map(({ surfaces, tiling }) => ({
        surfaces, layout: layoutRects(surfaces.flatMap(surfaceRects), tiling, surfaces.map(s => s.id).join('+')) }));
    }
    return out;
  }

  const api = { PATTERNS, ORIENTATIONS, variantNames, activeVariant, resolveTiling, surfaceRects, surfaceBox,
    layoutSurface, layoutRects, orderQuantity, cutList, groupLayouts, polyArea };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TileLayout = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
