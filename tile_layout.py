"""Deklaratywny układ płytek: wzory, docinki i ilości dla jednej powierzchni.

Moduł nie zawiera stałych geometrycznych ani materiałowych: format, fuga, wzór,
punkt startu i zapas pochodzą z `bathroom-finishes.yaml` (sekcje `tile_layout`,
`tile_format_presets`, `tile_design`). Ten sam wynik zasila model 3D
(`bathroom_geometry._build_finishes`) i edytor w portalu (port JS: `editor/tile_layout.js`, testowany na zgodność),
więc liczby w tabeli i geometria w scenie nie mogą się rozjechać.

Konwencja: `size_uv_mm` to rozstaw siatki (płytka + fuga). Widoczna płytka jest
pomniejszona o połowę fugi z każdej strony – tak jak w dotychczasowym generatorze.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math

from shapely import affinity
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

PATTERNS = ('stack', 'offset_1_2', 'offset_1_3', 'herringbone', 'diagonal')
ORIENTATIONS = ('horizontal', 'vertical')
FULL_TILE_RATIO = 0.995
CUT_ROUND_MM = 5


@dataclass
class TilePiece:
    cell: Polygon          # pełna komórka siatki (płytka + fuga), układ uv powierzchni
    piece: Polygon         # część komórki w obrysie powierzchni
    is_cut: bool
    cut_size_mm: tuple     # wymiary docinki w układzie płytki (długość, szerokość)
    rotated: bool          # płytka obrócona o 90° względem formatu


@dataclass
class SurfaceLayout:
    surface_id: str
    area: object
    tiling: dict
    pieces: list = field(default_factory=list)

    @property
    def full_count(self):
        return sum(1 for p in self.pieces if not p.is_cut)

    @property
    def cut_count(self):
        return sum(1 for p in self.pieces if p.is_cut)

    @property
    def area_m2(self):
        return self.area.area / 1e6

    def cut_list(self):
        """Docinki pogrupowane po wymiarach (zaokrąglenie do CUT_ROUND_MM)."""
        groups = {}
        for piece in self.pieces:
            if piece.is_cut:
                key = tuple(int(round(v / CUT_ROUND_MM) * CUT_ROUND_MM) for v in piece.cut_size_mm)
                groups[key] = groups.get(key, 0) + 1
        return sorted(groups.items(), key=lambda item: (-item[1], item[0]))


def _require(mapping, key, context):
    if key not in mapping:
        raise ValueError(f'Brak `{key}` w {context}')
    return mapping[key]


def variant_names(cfg):
    design = cfg.get('tile_design') or {}
    return list((design.get('variants') or {}).keys())


def active_variant(cfg):
    design = cfg.get('tile_design') or {}
    return design.get('active_variant')


def resolve_tiling(cfg, surface, variant=None):
    """Złożenie parametrów: tile_layout < preset formatu < powierzchnia < wariant (rola, id).

    `tile_layout.force_format` (np. z `build.py --tile-format`) ma najwyższy priorytet
    dla formatu, ale nie zmienia wzoru.
    """
    design = cfg.get('tile_design') or {}
    variant = variant or design.get('active_variant')
    variants = design.get('variants') or {}
    if variant is not None and variant not in variants:
        raise ValueError(f'Nieznany wariant płytek: {variant}')
    spec = variants.get(variant, {}) if variant else {}
    role_override = (spec.get('roles') or {}).get(surface['role'], {})
    surface_override = (spec.get('surfaces') or {}).get(surface['id'], {})

    base = dict(cfg['tile_layout'])
    presets = cfg.get('tile_format_presets', {})
    format_key = (base.get('force_format') or surface_override.get('tile_format')
                  or role_override.get('tile_format') or surface.get('tile_format')
                  or base.get('active_format'))
    tiling = dict(base)
    if format_key:
        if format_key not in presets:
            raise ValueError(f'Nieznany format płytek: {format_key}')
        tiling.update(presets[format_key])
    for layer in (surface, role_override, surface_override):
        for key in ('pattern', 'orientation', 'grid_origin_uv_mm', 'material',
                    'grout_material', 'product_id'):
            if key in layer:
                tiling[key] = layer[key]
    tiling['tile_format'] = format_key
    tiling['variant'] = variant
    tiling.setdefault('pattern', 'stack')
    tiling.setdefault('orientation', 'horizontal')
    if tiling['pattern'] not in PATTERNS:
        raise ValueError(f"Nieznany wzór płytek: {tiling['pattern']}")
    if tiling['orientation'] not in ORIENTATIONS:
        raise ValueError(f"Nieznana orientacja płytek: {tiling['orientation']}")
    waste = (design.get('waste_allowance_pct') or {})
    tiling['waste_pct'] = waste.get(tiling['pattern'], 0)
    return tiling


def surface_area(surface):
    lo, hi = surface['bbox_mm']
    u, v = surface['uv_axes']
    area = box(lo[u], lo[v], hi[u], hi[v])
    for opening in surface.get('openings_uv_mm', []):
        opening_lo, opening_hi = opening['rect_uv_mm']
        area = area.difference(box(*opening_lo, *opening_hi))
    return area


def _cells(bounds, tiling):
    """Komórki wzoru pokrywające `bounds` (minu, minv, maxu, maxv) w układzie uv."""
    length, width = (float(v) for v in tiling['size_uv_mm'])
    pattern = tiling['pattern']
    if tiling['orientation'] == 'vertical' and pattern in ('stack', 'offset_1_2', 'offset_1_3'):
        length, width = width, length
        rotated = True
    else:
        rotated = False
    ou, ov = (float(v) for v in _require(tiling, 'grid_origin_uv_mm', 'ustawieniach płytek'))
    minu, minv, maxu, maxv = bounds

    if pattern in ('stack', 'offset_1_2', 'offset_1_3'):
        shift = {'stack': 0.0, 'offset_1_2': 0.5, 'offset_1_3': 1 / 3}[pattern]
        j0 = math.floor((minv - ov) / width)
        j1 = math.ceil((maxv - ov) / width)
        for j in range(j0, j1):
            row_u = ou + ((j * shift) % 1.0) * length
            i0 = math.floor((minu - row_u) / length) - 1
            i1 = math.ceil((maxu - row_u) / length) + 1
            for i in range(i0, i1):
                u0, v0 = row_u + i * length, ov + j * width
                yield box(u0, v0, u0 + length, v0 + width), rotated
        return

    if pattern == 'herringbone':
        # Siatka okresowa: wektory (W, W) i (L, −L); w każdej komórce płytka pozioma
        # [0,L]×[0,W] i pionowa [0,W]×[W,W+L]. Pokrycie bez szczelin – test w tests/.
        reach = (maxu - minu) + (maxv - minv) + 2 * (length + width)
        span = int(math.ceil(reach / width)) + 2
        cu, cv = (minu + maxu) / 2 - ou, (minv + maxv) / 2 - ov
        # parametry (m, n) środka obszaru: cu = mW + nL, cv = mW − nL
        m_c = (cu + cv) / (2 * width)
        n_c = (cu - cv) / (2 * length)
        n_span = int(math.ceil(reach / length)) + 2
        for m in range(int(m_c) - span, int(m_c) + span + 1):
            for n in range(int(n_c) - n_span, int(n_c) + n_span + 1):
                u0 = ou + m * width + n * length
                v0 = ov + m * width - n * length
                horizontal = box(u0, v0, u0 + length, v0 + width)
                vertical = box(u0, v0 + width, u0 + width, v0 + width + length)
                for cell, rot in ((horizontal, False), (vertical, True)):
                    if cell.bounds[2] >= minu and cell.bounds[0] <= maxu \
                            and cell.bounds[3] >= minv and cell.bounds[1] <= maxv:
                        yield cell, rot
        return

    if pattern == 'diagonal':
        # Karo: siatka prosta obrócona o 45° wokół punktu startu.
        c = s = math.sqrt(0.5)
        corners = [(minu, minv), (maxu, minv), (maxu, maxv), (minu, maxv)]
        # obrót o −45° do układu płytki
        local = [(ou + (x - ou) * c + (y - ov) * s, ov - (x - ou) * s + (y - ov) * c) for x, y in corners]
        lu = min(p[0] for p in local) - length
        hu = max(p[0] for p in local) + length
        lv = min(p[1] for p in local) - width
        hv = max(p[1] for p in local) + width
        for j in range(math.floor((lv - ov) / width), math.ceil((hv - ov) / width)):
            for i in range(math.floor((lu - ou) / length), math.ceil((hu - ou) / length)):
                cell = box(ou + i * length, ov + j * width, ou + (i + 1) * length, ov + (j + 1) * width)
                yield affinity.rotate(cell, 45, origin=(ou, ov)), False
        return

    raise ValueError(f'Nieobsługiwany wzór: {pattern}')


def _cut_size(cell, piece, tiling, rotated):
    """Wymiary docinki w układzie płytki (długość wzdłuż dłuższego boku formatu)."""
    pattern = tiling['pattern']
    if pattern == 'diagonal':
        cx, cy = cell.centroid.coords[0]
        minx, miny, maxx, maxy = affinity.rotate(piece, -45, origin=(cx, cy)).bounds
    else:
        minx, miny, maxx, maxy = piece.bounds
    a, b = maxx - minx, maxy - miny
    if rotated:
        a, b = b, a
    return (round(a, 1), round(b, 1))


def _polygonal(geometry):
    """Tylko części powierzchniowe – styk z krawędzią otworu daje zdegenerowane linie,
    które zawyżałyby wymiary docinki."""
    if geometry.geom_type in ('Polygon', 'MultiPolygon'):
        return geometry
    parts = [g for g in getattr(geometry, 'geoms', []) if g.geom_type in ('Polygon', 'MultiPolygon') and g.area > 0]
    return unary_union(parts) if parts else Polygon()


def layout_surface(surface, tiling, area=None):
    area = surface_area(surface) if area is None else area
    layout = SurfaceLayout(surface['id'], area, tiling)
    if area.is_empty:
        return layout
    for cell, rotated in _cells(area.bounds, tiling):
        if not cell.intersects(area):
            continue
        piece = _polygonal(cell.intersection(area))
        if piece.is_empty or piece.area < 1.0:
            continue
        is_cut = piece.area < cell.area * FULL_TILE_RATIO
        layout.pieces.append(TilePiece(cell, piece, is_cut,
                                       _cut_size(cell, piece, tiling, rotated) if is_cut else None,
                                       rotated))
    return layout


def visible_tile(piece, tiling):
    """Widoczna płytka: komórka pomniejszona o połowę fugi, przycięta do obrysu."""
    gap = float(tiling['grout_width_mm']) / 2
    shrunk = piece.cell.buffer(-gap, join_style=2)
    return shrunk.intersection(piece.piece)


def coverage_check(layout):
    """Kontrola: suma kawałków = pole powierzchni, brak nakładania (do testów)."""
    total = sum(p.piece.area for p in layout.pieces)
    union = unary_union([p.piece for p in layout.pieces]).area if layout.pieces else 0.0
    return total, union, layout.area.area


def order_quantity(layout):
    """Ilości: płytki w układzie (całe + docinane, bez odzysku) i zamówienie wg m² z zapasem."""
    length, width = (float(v) for v in layout.tiling['size_uv_mm'])
    tile_m2 = length * width / 1e6
    waste = float(layout.tiling.get('waste_pct', 0)) / 100
    by_area = math.ceil(layout.area_m2 * (1 + waste) / tile_m2 - 1e-9) if layout.area_m2 else 0
    return {
        'area_m2': round(layout.area_m2, 2),
        'full': layout.full_count,
        'cut': layout.cut_count,
        # dolna granica: m² + zapas; górna: każda docinka z nowej płytki
        'order_min': by_area,
        'order_max': layout.full_count + layout.cut_count,
        'waste_pct': layout.tiling.get('waste_pct', 0),
        'tile_m2': round(tile_m2, 3),
    }


def variant_layouts(cfg, variant=None):
    """Układy wszystkich powierzchni z płytkami dla wariantu."""
    result = []
    for surface in cfg['surfaces']:
        if surface.get('finish') != 'tile':
            continue
        tiling = resolve_tiling(cfg, surface, variant)
        result.append((surface, layout_surface(surface, tiling)))
    return result


_TILING_KEYS = ('tile_format', 'size_uv_mm', 'grout_width_mm', 'pattern', 'orientation',
                'grid_origin_uv_mm', 'material')


def _plane_key(surface):
    lo, hi = surface['bbox_mm']
    u, v = surface['uv_axes']
    normal = next(axis for axis in range(3) if axis not in (u, v))
    face = hi[normal] if surface['face_side'] == 'max' else lo[normal]
    return (tuple(surface['uv_axes']), normal, round(float(face), 3), surface['face_side'])


def group_layouts(cfg, variant=None):
    """Układy dla rzutów 2D: powierzchnie jednej grupy (np. S4) w tej samej płaszczyźnie
    i z tym samym układem liczone razem, żeby płytka na styku nie liczyła się dwa razy.

    Zwraca {plan_group: [(lista powierzchni, SurfaceLayout), ...]}.
    """
    groups = {}
    for surface, layout in variant_layouts(cfg, variant):
        key = surface.get('plan_group', surface['id'])
        tiling_key = tuple(str(layout.tiling.get(k)) for k in _TILING_KEYS)
        bucket = groups.setdefault(key, {})
        bucket.setdefault((_plane_key(surface), tiling_key), []).append((surface, layout))
    result = {}
    for key, buckets in groups.items():
        merged = []
        for members in buckets.values():
            surfaces = [m[0] for m in members]
            if len(members) == 1:
                merged.append((surfaces, members[0][1]))
                continue
            area = unary_union([m[1].area for m in members])
            layout = layout_surface({**surfaces[0], 'id': '+'.join(s['id'] for s in surfaces)},
                                    members[0][1].tiling, area=area)
            merged.append((surfaces, layout))
        result[key] = merged
    return result
