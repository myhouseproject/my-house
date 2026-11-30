"""Układ płytek: pełne pokrycie bez nakładania, warianty z YAML, zgodność 3D z rzutami."""
import copy
import json
from pathlib import Path
import shutil
import subprocess
import unittest

from shapely.geometry import box

import tile_layout as tl
from bathroom_geometry import build_bathroom
from project_config import load_interior_model


def _surface(width=2680, height=2865):
    return {'id': 'T', 'role': 'wall', 'finish': 'tile', 'uv_axes': [0, 2], 'face_side': 'max',
            'bbox_mm': [[0, 0, 0], [width, 15, height]],
            'openings_uv_mm': [{'id': 'O', 'rect_uv_mm': [[700, 0], [1700, 2100]]}]}


class TileLayoutTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        interior = load_interior_model()
        cls.interior = interior
        cls.cfg = interior['bathroom_finishes']

    def assert_exact_cover(self, layout):
        total, union, area = tl.coverage_check(layout)
        self.assertAlmostEqual(total, area, delta=1.0)
        self.assertAlmostEqual(union, area, delta=1.0)

    def test_every_pattern_covers_surface_exactly_for_several_formats(self):
        for size in ([1200, 600], [900, 300], [600, 600], [1200, 200]):
            for pattern in tl.PATTERNS:
                for orientation in tl.ORIENTATIONS:
                    with self.subTest(size=size, pattern=pattern, orientation=orientation):
                        tiling = {'size_uv_mm': size, 'grout_width_mm': 2, 'pattern': pattern,
                                  'orientation': orientation, 'grid_origin_uv_mm': [137, 23]}
                        layout = tl.layout_surface(_surface(), tiling)
                        self.assertTrue(layout.pieces)
                        self.assert_exact_cover(layout)

    def test_offset_rows_shift_by_declared_fraction(self):
        tiling = {'size_uv_mm': [1200, 600], 'grout_width_mm': 2, 'pattern': 'offset_1_2',
                  'orientation': 'horizontal', 'grid_origin_uv_mm': [0, 0]}
        layout = tl.layout_surface({**_surface(), 'openings_uv_mm': []}, tiling)
        starts = {round(p.cell.bounds[1]): round(p.cell.bounds[0]) % 1200 for p in layout.pieces}
        self.assertEqual(starts[0], 0)
        self.assertEqual(starts[600], 600)

    def test_visible_tiles_keep_grout_gap(self):
        tiling = {'size_uv_mm': [600, 600], 'grout_width_mm': 4, 'pattern': 'stack',
                  'orientation': 'horizontal', 'grid_origin_uv_mm': [0, 0]}
        layout = tl.layout_surface({**_surface(1200, 1200), 'openings_uv_mm': []}, tiling)
        full = [p for p in layout.pieces if not p.is_cut]
        self.assertEqual(len(full), 4)
        self.assertAlmostEqual(tl.visible_tile(full[0], tiling).area, 596 * 596, delta=1)

    def test_variants_resolve_from_yaml_and_active_is_declared(self):
        names = tl.variant_names(self.cfg)
        self.assertIn(tl.active_variant(self.cfg), names)
        floor = next(s for s in self.cfg['surfaces'] if s['id'] == 'FLOOR')
        for name in names:
            tiling = tl.resolve_tiling(self.cfg, floor, name)
            self.assertIn(tiling['pattern'], tl.PATTERNS)
            self.assertIn(tiling['tile_format'], self.cfg['tile_format_presets'])
            self.assertIn(tiling['pattern'], self.cfg['tile_design']['waste_allowance_pct'])

    def test_unknown_variant_or_pattern_is_rejected(self):
        surface = self.cfg['surfaces'][0]
        with self.assertRaises(ValueError):
            tl.resolve_tiling(self.cfg, surface, 'ZZZ')
        bad = copy.deepcopy(self.cfg)
        bad['tile_design']['variants']['A']['roles']['floor']['pattern'] = 'spiral'
        floor = next(s for s in bad['surfaces'] if s['id'] == 'FLOOR')
        with self.assertRaises(ValueError):
            tl.resolve_tiling(bad, floor, 'A')

    def test_force_format_overrides_variant_format(self):
        cfg = copy.deepcopy(self.cfg)
        cfg['tile_layout']['force_format'] = '120x280'
        floor = next(s for s in cfg['surfaces'] if s['id'] == 'FLOOR')
        self.assertEqual(tl.resolve_tiling(cfg, floor, 'B')['tile_format'], '120x280')

    def test_wall_groups_merge_split_surfaces_without_double_counting(self):
        groups = tl.group_layouts(self.cfg, 'A')
        self.assertEqual(set(groups), {'FLOOR', 'S1', 'S2', 'S3', 'S4'})
        for key, items in groups.items():
            for surfaces, layout in items:
                with self.subTest(group=key):
                    self.assert_exact_cover(layout)
                    expected = sum(tl.surface_area(s).area for s in surfaces)
                    self.assertAlmostEqual(layout.area.area, expected, delta=1.0)
        s4 = groups['S4']
        self.assertEqual(len(s4), 1)
        self.assertEqual(len(s4[0][0]), 3)

    def test_order_range_is_consistent(self):
        for name in tl.variant_names(self.cfg):
            for items in tl.group_layouts(self.cfg, name).values():
                for _, layout in items:
                    q = tl.order_quantity(layout)
                    self.assertGreater(q['area_m2'], 0)
                    self.assertEqual(q['order_max'], q['full'] + q['cut'])
                    self.assertGreaterEqual(q['order_min'] * q['tile_m2'], q['area_m2'])

    def test_each_variant_builds_closed_3d_tiles_matching_layout(self):
        for name in tl.variant_names(self.cfg):
            with self.subTest(variant=name):
                cfg = copy.deepcopy(self.cfg)
                cfg['tile_design']['active_variant'] = name
                parts = []

                def collect(part_name, category, material, mesh, source, assumed, note, source_id, extras):
                    parts.append({'name': part_name, 'mesh': mesh, **extras})
                build_bathroom(self.interior['bathroom'], collect, finishes=cfg)
                floor = next(p for p in parts if p['name'] == 'FIN_BATH_FLOOR_tiles')
                self.assertTrue(floor['mesh'].is_watertight)
                surface = next(s for s in cfg['surfaces'] if s['id'] == 'FLOOR')
                tiling = tl.resolve_tiling(cfg, surface)
                self.assertEqual(floor['finish_tile_pattern'], tiling['pattern'])
                self.assertEqual(floor['finish_tile_variant'], name)
                layout = tl.layout_surface(surface, tiling)
                visible = sum(tl.visible_tile(p, tiling).area for p in layout.pieces)
                depth = tiling['facing_depth_mm']
                self.assertAlmostEqual(floor['mesh'].volume * 1e9, visible * depth, delta=visible * depth * 1e-3)

    @unittest.skipUnless(shutil.which('node'), 'node niedostępny')
    def test_browser_engine_matches_python_for_every_variant_and_wall(self):
        """Edytor w portalu liczy układ w JS – musi dawać te same liczby co model 3D."""
        root = Path(__file__).resolve().parents[1]
        script = ("const T=require(process.argv[1]);const cfg=JSON.parse(require('fs').readFileSync(0,'utf8'));"
                  "const out={};for(const v of T.variantNames(cfg)){out[v]={};"
                  "for(const [k,items] of Object.entries(T.groupLayouts(cfg,v)))"
                  "out[v][k]=items.map(i=>{const q=T.orderQuantity(i.layout);"
                  "return [q.full,q.cut,q.area_m2,q.order_min,T.cutList(i.layout)]});}"
                  "process.stdout.write(JSON.stringify(out));")
        result = subprocess.run(['node', '-e', script, str(root / 'editor/tile_layout.js')],
                                input=json.dumps(self.cfg), capture_output=True, text=True, check=True)
        js = json.loads(result.stdout)
        for name in tl.variant_names(self.cfg):
            for key, items in tl.group_layouts(self.cfg, name).items():
                with self.subTest(variant=name, group=key):
                    expected = []
                    for _, layout in items:
                        q = tl.order_quantity(layout)
                        cuts = [['×'.join(map(str, size)), n] for size, n in layout.cut_list()]
                        expected.append([q['full'], q['cut'], q['area_m2'], q['order_min'], sorted(cuts)])
                    got = [[f, c, a, o, sorted(cl)] for f, c, a, o, cl in js[name][key]]
                    self.assertEqual(got, expected)

    @unittest.skipUnless(shutil.which('node'), 'node niedostępny')
    def test_editor_yaml_roundtrips_into_python_unchanged(self):
        """Zapis z edytora (js-yaml) musi wczytać się w Pythonie bez zmian – inaczej PR zepsułby dane."""
        import yaml
        root = Path(__file__).resolve().parents[1]
        script = ("const Y=require(process.argv[1]);"
                  "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));"
                  "process.stdout.write(Y.dump(d,{lineWidth:110,noRefs:true,flowLevel:3}));")
        design = self.cfg['tile_design']
        result = subprocess.run(['node', '-e', script, str(root / 'assets/vendor/js-yaml.min.js')],
                                input=json.dumps(design), capture_output=True, text=True, check=True)
        self.assertEqual(yaml.safe_load(result.stdout), design)


if __name__ == '__main__':
    unittest.main()
