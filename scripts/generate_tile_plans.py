#!/usr/bin/env python3
"""Rzuty 2D płytek łazienki R07: podłoga, ściany S1–S4 (widok z wnętrza) i sufit.

Wszystkie dane z `modules/06_interior/extracts/bathroom-finishes.yaml` przez
`tile_layout` – ten sam układ, z którego powstaje model 3D. Wynik: jeden
samodzielny plik HTML (SVG inline, bez sieci), z zakładkami wariantów A/B/C.

    python scripts/generate_tile_plans.py --output plytki_R07.html
"""
from __future__ import annotations

import argparse
from html import escape
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402

from project_config import load_interior_model  # noqa: E402
import tile_layout as tl  # noqa: E402

PLAN_ORDER = ('FLOOR', 'S1', 'S2', 'S3', 'S4', 'CEILING')
SVG_WIDTH = 760
MARGIN = 70


def _view_transform(surfaces):
    """Funkcja (u, v) → (x, y) rysunku w mm, oraz nazwy osi.

    Ściany: widok z wnętrza pomieszczenia – oś pozioma w prawo patrząc na ścianę,
    oś pionowa = wysokość. Podłoga i sufit: rzut z góry w układzie łazienki
    (S4 po lewej, S2 po prawej, S1 na dole).
    """
    surface = surfaces[0]
    u, v = surface['uv_axes']
    if surface['role'] in ('floor', 'ceiling'):
        return (lambda pu, pv: (pu, pv)), False
    normal = next(axis for axis in range(3) if axis not in (u, v))
    view_dir = np.zeros(3)
    view_dir[normal] = 1.0 if surface['face_side'] == 'min' else -1.0
    right = np.cross(view_dir, [0, 0, 1])
    flip = right[u] < 0
    return (lambda pu, pv: (-pu if flip else pu, pv)), flip


class Svg:
    def __init__(self, bounds_mm):
        minx, miny, maxx, maxy = bounds_mm
        self.minx, self.maxy = minx, maxy
        self.scale = (SVG_WIDTH - 2 * MARGIN) / max(maxx - minx, 1)
        self.width = SVG_WIDTH
        self.height = (maxy - miny) * self.scale + 2 * MARGIN
        self.items = []

    def pt(self, x, y):
        return (MARGIN + (x - self.minx) * self.scale, MARGIN + (self.maxy - y) * self.scale)

    def polygon(self, coords, cls, title=None):
        pts = ' '.join(f'{px:.1f},{py:.1f}' for px, py in (self.pt(x, y) for x, y in coords))
        tip = f'<title>{escape(title)}</title>' if title else ''
        self.items.append(f'<polygon class="{cls}" points="{pts}">{tip}</polygon>')

    def text(self, x, y, label, cls='lbl', anchor='middle', dy=0, raw=False):
        px, py = (x, y) if raw else self.pt(x, y)
        self.items.append(f'<text class="{cls}" x="{px:.1f}" y="{py + dy:.1f}" '
                          f'text-anchor="{anchor}">{escape(label)}</text>')

    def line(self, x1, y1, x2, y2, cls='dim'):
        a, b = self.pt(x1, y1), self.pt(x2, y2)
        self.items.append(f'<line class="{cls}" x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}"/>')

    def render(self, label):
        return (f'<svg viewBox="0 0 {self.width:.0f} {self.height:.0f}" role="img" '
                f'aria-label="{escape(label)}">' + ''.join(self.items) + '</svg>')


def _polys(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == 'Polygon':
        return [geometry]
    return [g for g in getattr(geometry, 'geoms', []) if g.geom_type == 'Polygon']


def _mapped(poly, fn):
    return [fn(x, y) for x, y in poly.exterior.coords]


def _sliver_mm(design):
    return float(design.get('sliver_warning_mm', 100))


def draw_tiled(group_key, items, design):
    surfaces = [s for ss, _ in items for s in ss]
    fn, _flip = _view_transform(surfaces)
    all_area = [fn(x, y) for _, layout in items for p in _polys(layout.area) for x, y in p.exterior.coords]
    xs, ys = [p[0] for p in all_area], [p[1] for p in all_area]
    bounds = (min(xs), min(ys), max(xs), max(ys))
    svg = Svg(bounds)
    sliver = _sliver_mm(design)
    narrow = 0
    for _, layout in items:
        tiling = layout.tiling
        for poly in _polys(layout.area):
            svg.polygon(_mapped(poly, fn), 'grout')
        for piece in layout.pieces:
            tile = tl.visible_tile(piece, tiling)
            small = piece.is_cut and min(piece.cut_size_mm) < sliver
            narrow += small
            cls = 'tile sliver' if small else ('tile cut' if piece.is_cut else 'tile')
            title = ('docinka {:.0f}×{:.0f} mm'.format(*piece.cut_size_mm) if piece.is_cut
                     else 'płytka cała')
            for poly in _polys(tile):
                svg.polygon(_mapped(poly, fn), cls, title)
        origin = tiling['grid_origin_uv_mm']
        ox, oy = fn(*origin)
        if bounds[0] - 1 <= ox <= bounds[2] + 1 and bounds[1] - 1 <= oy <= bounds[3] + 1:
            px, py = svg.pt(ox, oy)
            svg.items.append(f'<circle class="origin" cx="{px:.1f}" cy="{py:.1f}" r="5">'
                             f'<title>Punkt startu układu {origin[0]:.0f}, {origin[1]:.0f} mm</title></circle>')
    for surface in surfaces:
        for opening in surface.get('openings_uv_mm', []):
            (u0, v0), (u1, v1) = opening['rect_uv_mm']
            corners = [fn(u0, v0), fn(u1, v0), fn(u1, v1), fn(u0, v1)]
            svg.polygon(corners, 'opening')
            cx = sum(c[0] for c in corners) / 4
            cy = sum(c[1] for c in corners) / 4
            svg.text(cx, cy, opening['id'], 'olbl')
    _dimensions(svg, bounds, group_key)
    return svg, narrow


def _dimensions(svg, bounds, group_key):
    minx, miny, maxx, maxy = bounds
    svg.line(minx, miny, maxx, miny, 'dim')
    svg.text((minx + maxx) / 2, miny, f'{maxx - minx:.0f} mm', 'dimlbl', dy=30)
    svg.line(minx, miny, minx, maxy, 'dim')
    px, py = svg.pt(minx, (miny + maxy) / 2)
    svg.items.append(f'<text class="dimlbl" transform="translate({px - 20:.1f},{py:.1f}) rotate(-90)" '
                     f'text-anchor="middle">{maxy - miny:.0f} mm</text>')
    if group_key in ('FLOOR', 'CEILING'):
        w, h = svg.width, svg.height
        svg.text(w / 2, MARGIN - 30, 'S3 – okna (W05)', 'edge', raw=True)
        svg.text(w / 2, h - 10, 'S1 – drzwi (DR12)', 'edge', raw=True)
        svg.items.append(f'<text class="edge" transform="translate({MARGIN - 46},{h / 2:.0f}) rotate(-90)" '
                         f'text-anchor="middle">S4 – umywalki (W06)</text>')
        svg.items.append(f'<text class="edge" transform="translate({w - MARGIN + 46},{h / 2:.0f}) rotate(90)" '
                         f'text-anchor="middle">S2 – WC, prysznic</text>')
    else:
        svg.text(MARGIN, MARGIN - 20, '◀ lewo', 'edge', anchor='start', raw=True)
        svg.text(svg.width - MARGIN, MARGIN - 20, 'prawo ▶', 'edge', anchor='end', raw=True)


def draw_ceiling(cfg):
    surface = next(s for s in cfg['surfaces'] if s.get('plan_group') == 'CEILING')
    area = tl.surface_area(surface)
    svg = Svg(area.bounds)
    for poly in _polys(area):
        svg.polygon(list(poly.exterior.coords), 'paint')
    lighting = cfg.get('lighting', {})
    for (x0, y0, _), (x1, y1, _) in lighting.get('cove', {}).get('boxes_mm', []):
        svg.polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], 'cove')
    lights = lighting.get('downlights', {})
    for zone in lights.get('zones', []):
        for x, y in zone['centers_xy_mm']:
            px, py = svg.pt(x, y)
            svg.items.append(f'<circle class="light" cx="{px:.1f}" cy="{py:.1f}" '
                             f'r="{max(lights.get("trim_radius_mm", 40) * svg.scale, 3):.1f}">'
                             f'<title>{escape(zone["id"])}: {x:.0f}, {y:.0f} mm</title></circle>')
    _dimensions(svg, area.bounds, 'CEILING')
    level = cfg['room_reference']['ceiling_level_mm']
    note = (f"Sufit podwieszany malowany, {level:.0f} mm nad gotową posadzką. "
            'Kółka – oczka (2 strefy × 2 rzędy × 3), obwód – listwa LED.')
    return svg, note


def _fmt(n):
    return f'{n:.2f}'.replace('.', ',')


def variant_section(cfg, variant, design):
    spec = design['variants'][variant]
    groups = tl.group_layouts(cfg, variant)
    patterns = design.get('patterns', {})
    rows, plans, totals = [], [], {}
    for key in PLAN_ORDER:
        meta = design.get('plan_groups', {}).get(key, {'label': key})
        if key == 'CEILING' and key not in groups:
            svg, note = draw_ceiling(cfg)
            plans.append((meta['label'], svg.render(meta['label']), note))
            continue
        items = groups.get(key)
        if not items:
            continue
        svg, narrow = draw_tiled(key, items, design)
        notes = []
        for surfaces, layout in items:
            q = tl.order_quantity(layout)
            t = layout.tiling
            size = '×'.join(str(int(v / 10)) for v in t['size_uv_mm'])
            if t['orientation'] == 'vertical' and t['pattern'] in ('stack', 'offset_1_2', 'offset_1_3'):
                size = '×'.join(reversed(size.split('×')))
            narrow_here = sum(1 for p in layout.pieces if p.is_cut and min(p.cut_size_mm) < _sliver_mm(design))
            rows.append((meta['label'], f'{size} cm', patterns.get(t['pattern'], t['pattern']), q, narrow_here))
            tot = totals.setdefault(t['tile_format'], {'area': 0, 'min': 0, 'max': 0})
            tot['area'] += q['area_m2']
            tot['min'] += q['order_min']
            tot['max'] += q['order_max']
            cuts = ', '.join(f'{a}×{b} mm ×{n}' for (a, b), n in layout.cut_list()[:6])
            notes.append(f'{size} cm, {patterns.get(t["pattern"], t["pattern"])}. Docinki: {cuts or "brak"}.')
        if narrow:
            notes.append(f'⚠ {narrow} wąskich docinek (< {_sliver_mm(design):.0f} mm) – rozważ przesunięcie punktu startu.')
        plans.append((meta['label'], svg.render(meta['label']), ' '.join(notes)))

    body = [f'<p class="vnote">{escape(spec.get("note", ""))}</p>',
            '<div class="tw"><table><thead><tr><th>Powierzchnia</th><th>Format</th><th>Wzór</th>'
            '<th>m²</th><th>Całe</th><th>Docinane</th><th>Zamówienie*</th><th>Wąskie</th></tr></thead><tbody>']
    for label, size, pattern, q, narrow in rows:
        warn = f'<span class="warn">{narrow}</span>' if narrow else '0'
        body.append(f'<tr><td>{escape(label)}</td><td>{size}</td><td>{escape(pattern)}</td>'
                    f'<td>{_fmt(q["area_m2"])}</td><td>{q["full"]}</td><td>{q["cut"]}</td>'
                    f'<td>{q["order_min"]}–{q["order_max"]}</td><td>{warn}</td></tr>')
    for fmt, tot in totals.items():
        body.append(f'<tr class="sum"><td>Razem {escape(str(fmt))}</td><td colspan="2"></td>'
                    f'<td>{_fmt(tot["area"])}</td><td colspan="2"></td>'
                    f'<td>{tot["min"]}–{tot["max"]}</td><td></td></tr>')
    body.append('</tbody></table></div>')
    body.append('<div class="plans">')
    for label, svg, note in plans:
        body.append(f'<figure><figcaption>{escape(label)}</figcaption>{svg}'
                    f'<p class="pnote">{escape(note)}</p></figure>')
    body.append('</div>')
    return '\n'.join(body)


CSS = """
:root{--bg:#f6f4ef;--ink:#1f2a2e;--muted:#5d6b70;--tile:#ece7dc;--cut:#f3d9a8;--sliver:#e66a5c;--grout:#9aa3a6}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
header{padding:16px 18px 6px}h1{font-size:20px;margin:0 0 4px}.sub{color:var(--muted);font-size:13px;margin:0}
.tabs{display:flex;flex-wrap:wrap;gap:6px;padding:8px 18px}.tabs input{display:none}
.tabs label{padding:7px 12px;border:1px solid #c9c3b6;border-radius:18px;background:#fff;cursor:pointer;font-size:14px}
.tabs input:checked+label{background:var(--ink);color:#fff;border-color:var(--ink)}
.variant{display:none;padding:0 18px 24px}.variant.on{display:block}
.vnote{margin:6px 0 10px;color:var(--muted)}.tw{overflow-x:auto}
table{border-collapse:collapse;width:100%;background:#fff;font-size:13px}th,td{padding:6px 8px;border-bottom:1px solid #e3ded3;text-align:left;white-space:nowrap}
th{background:#ebe7de}tr.sum td{font-weight:600;background:#f2efe8}.warn{color:#b3261e;font-weight:700}
.plans{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:14px;margin-top:14px}
figure{margin:0;background:#fff;border:1px solid #e3ded3;border-radius:8px;padding:10px}figcaption{font-weight:600;margin-bottom:6px}
svg{width:100%;height:auto;display:block}.pnote{font-size:12px;color:var(--muted);margin:6px 0 0}
.grout{fill:var(--grout)}.tile{fill:var(--tile);stroke:none}.tile.cut{fill:var(--cut)}.tile.sliver{fill:var(--sliver)}
.opening{fill:#fff;stroke:#1f2a2e;stroke-dasharray:6 4;stroke-width:1.2}.olbl{font-size:22px;font-weight:700;fill:#1f2a2e}
.paint{fill:#fbfaf7;stroke:#9aa3a6}.cove{fill:#ffe9a8}.light{fill:#fff4c2;stroke:#c9a227;stroke-width:1.5}
.origin{fill:#2a7de1;stroke:#fff;stroke-width:2}.dim{stroke:#5d6b70;stroke-width:1}.dimlbl{font-size:19px;fill:#5d6b70}
.edge{font-size:19px;fill:#1f2a2e;font-weight:600}.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--muted);padding:0 18px}
.legend i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:4px;vertical-align:-2px}
footer{padding:0 18px 24px;font-size:12px;color:var(--muted)}
"""


def build_page(cfg):
    design = cfg.get('tile_design') or {}
    variants = tl.variant_names(cfg)
    if not variants:
        raise ValueError('Brak `tile_design.variants` w bathroom-finishes.yaml')
    active = tl.active_variant(cfg) or variants[0]
    tabs, sections = [], []
    for name in variants:
        label = design['variants'][name].get('label', name)
        star = ' ★' if name == active else ''
        checked = ' checked' if name == active else ''
        tabs.append(f'<input type="radio" name="v" id="v{name}" value="{name}"{checked}>'
                    f'<label for="v{name}">{escape(label)}{star}</label>')
        on = ' on' if name == active else ''
        sections.append(f'<section class="variant{on}" id="sec{name}">{variant_section(cfg, name, design)}</section>')
    ref = cfg['room_reference']
    return f"""<!DOCTYPE html>
<html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Płytki – łazienka R07</title><style>{CSS}</style></head><body>
<header><h1>Płytki – łazienka R07</h1>
<p class="sub">Rdzeń {ref['width_mm']:.0f} × {ref['depth_mm']:.0f} mm, sufit {ref['ceiling_level_mm']:.0f} mm. Ściany: widok z wnętrza łazienki. ★ = wariant w modelu 3D (<code>tile_design.active_variant</code>).</p></header>
<nav class="tabs">{''.join(tabs)}</nav>
<div class="legend"><span><i style="background:var(--tile)"></i>płytka cała</span><span><i style="background:var(--cut)"></i>docinka</span>
<span><i style="background:var(--sliver)"></i>wąska docinka</span><span><i style="background:#2a7de1;border-radius:50%"></i>punkt startu</span>
<span><i style="background:#fff;border:1px dashed #1f2a2e"></i>otwór</span></div>
{''.join(sections)}
<footer>* Zamówienie: od „m² + zapas” do „każda docinka z nowej płytki”. Zapas wg wzoru z <code>tile_design.waste_allowance_pct</code>.
Wnęki okienne W05/W06 (ościeża 250 mm) i hydroizolacja nie są jeszcze w modelu. Koncepcja, nie projekt wykonawczy – do weryfikacji z glazurnikiem.</footer>
<script>
function show(v){{var r=document.getElementById('v'+v);if(!r)return;r.checked=true;
document.querySelectorAll('.variant').forEach(function(s){{s.classList.toggle('on',s.id==='sec'+v)}});}}
document.querySelectorAll('.tabs input').forEach(function(r){{r.addEventListener('change',function(){{show(r.value);history.replaceState(null,'','#'+r.value);}});}});
if(location.hash)show(location.hash.slice(1));
</script></body></html>"""


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--output', type=Path, default=Path('plytki_R07.html'))
    args = parser.parse_args()
    cfg = load_interior_model()['bathroom_finishes']
    html = build_page(cfg)
    output = args.output if args.output.is_absolute() else Path.cwd() / args.output
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(html, encoding='utf-8')
    print(f'Rzuty płytek: {output}')


if __name__ == '__main__':
    main()
