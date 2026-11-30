#!/usr/bin/env python3
"""Importer: obecne deklaratywne YAML → dokument aplikacji `myhouse.document/1` (JSON).

Faza 1 planu (docs/PROJECT_PLAN.md): aplikacja czyta dokument wygenerowany z YAML;
od fazy 2 dokument w YAML staje się źródłem prawdy. Importer niczego nie zgaduje:
wartości bez wymiaru dostają parametr z `04_house_3d` i status `derived` z opisem.

    python scripts/export_document.py --output app/public/data/house.document.json
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import project_config  # noqa: E402

SCHEMA = 'myhouse.document/1'
STATUS = {  # słownik statusów źródła → statusy dokumentu
    'measured': 'measured', 'explicit': 'project', 'computed_from_dimensions': 'project',
    'extracted_from_vector': 'project', 'reconstructed_from_vector': 'project',
    'unresolved': 'assumed', 'assumed': 'assumed', 'ordered': 'ordered',
}


AS_BUILT_SOURCE = {}  # wypełniane w build_document z rekordów as_built


def provenance(item, fallback='project', note=None):
    raw = item.get('as_built_status') or item.get('geometry_status') or item.get('status') or fallback
    record = {'status': STATUS.get(raw, 'assumed'), 'source_status': raw}
    source = item.get('source')
    if isinstance(source, dict):
        record['source'] = {k: v for k, v in source.items() if isinstance(v, (str, int, float))}
    if item.get('as_built_source_id'):
        record['source_id'] = item['as_built_source_id']
    elif item.get('as_built_status') and AS_BUILT_SOURCE.get(item['as_built_status']):
        record['source_id'] = AS_BUILT_SOURCE[item['as_built_status']]
    text = note or item.get('note')
    if text:
        record['note'] = text.strip()
    return record


def rect(bbox):
    x0, y0, x1, y1 = bbox
    return [[min(x0, x1), min(y0, y1)], [max(x0, x1), max(y0, y1)]]


def build_document():
    house = project_config.load_house_2d_model()
    params = project_config.load_house_3d_params()
    source = house['source_data']
    for record in (house.get('as_built') or {}).get('records', []):
        AS_BUILT_SOURCE.setdefault(record.get('type'), record.get('source_id'))
    level = {'id': 'L0', 'name': 'Parter', 'elevation_mm': params['finished_floor_level_mm'],
             'ceiling_mm': params['finished_ceiling_height_mm'], 'wall_top_mm': params['wall_top_mm'],
             'slab_thickness_mm': params['slab_thickness_mm']}
    walls = [{
        'id': wall['id'], 'type': 'wall', 'kind': wall['kind'], 'level': 'L0',
        'footprint_mm': [list(map(float, p)) for p in wall['polygon_mm']],
        'z_bottom_mm': wall.get('z_bottom_mm') if wall.get('z_bottom_mm') is not None else 0.0,
        'z_top_mm': wall.get('z_top_mm') if wall.get('z_top_mm') is not None else float(params['wall_top_mm']),
        'provenance': provenance(wall),
        **({'project_footprint_mm': (wall.get('project_values') or {}).get('polygon_mm')}
           if (wall.get('project_values') or {}).get('polygon_mm') else {}),
    } for wall in source['wall_cut_profiles']]

    openings = []
    for window in source['windows']:
        explicit_sill = window.get('sill_mm') is not None
        sill = float(window['sill_mm']) if explicit_sill else float(params['undimensioned_window_sill_mm'])
        top = (sill + float(window['nominal_height_mm'])) if explicit_sill else float(params['window_top_level_mm'])
        openings.append({
            'id': window['id'], 'type': 'window', 'level': 'L0', 'rect_mm': rect(window['core_opening_bbox_mm']),
            'sill_mm': sill, 'top_mm': top, 'nominal_width_mm': window.get('nominal_width_mm'),
            'nominal_height_mm': window.get('nominal_height_mm'), 'rooms': [window.get('room_number')],
            'label': window.get('source_tag'),
            'height_status': 'project' if explicit_sill else 'derived',
            'provenance': provenance(window)})
    for door in source['doors']:
        height = door.get('structural_opening_height_mm') or params['door_opening_height_mm']
        if door.get('nominal_height_mm') and door['nominal_width_mm'] >= 3000:
            height = door['nominal_height_mm']  # brama garażowa: wysokość z symbolu
        openings.append({
            'id': door['id'], 'type': 'door', 'level': 'L0', 'rect_mm': rect(door['core_opening_bbox_mm']),
            'sill_mm': 0.0, 'top_mm': float(height), 'nominal_width_mm': door.get('nominal_width_mm'),
            'nominal_height_mm': door.get('nominal_height_mm'), 'rooms': door.get('adjacent_room_numbers', []),
            'label': door.get('location') or door.get('source_tag'),
            'height_status': 'derived', 'provenance': provenance(door),
            **({'project_rect_mm': rect(door['project_values']['core_opening_bbox_mm'])}
               if (door.get('project_values') or {}).get('core_opening_bbox_mm') else {})})
    for passage in source.get('unlabelled_passages', []):
        openings.append({
            'id': passage['id'], 'type': 'passage', 'level': 'L0', 'rect_mm': rect(passage['core_opening_bbox_mm']),
            'sill_mm': 0.0, 'top_mm': float(passage.get('height_mm') or params['unlabelled_passage_height_mm']),
            'rooms': passage.get('adjacent_room_numbers', []), 'label': 'Przejście',
            'height_status': 'derived', 'provenance': provenance(passage)})

    rooms = [{
        'id': room['id'], 'type': 'room', 'number': room['number'], 'name': room['name'], 'level': 'L0',
        'polygon_mm': [list(map(float, p)) for p in room['floor_reference_polygon_mm']],
        'reported_area_m2': room.get('reported_area_m2'),
        'clear_height_mm': room.get('clear_height_reference_mm'),
        'provenance': provenance(room, note=room.get('geometry_note')),
        **({'project_polygon_mm': (room.get('project_values') or {}).get('floor_reference_polygon_mm')}
           if (room.get('project_values') or {}).get('floor_reference_polygon_mm') else {}),
    } for room in source['rooms']]

    issues = [{'id': i['id'], 'topic': i['topic'], 'priority': i.get('priority'),
               'observation': i.get('observation'), 'handling': i.get('handling')}
              for i in source.get('issues_and_missing_data', [])]
    return {
        'schema': SCHEMA,
        'project': {'id': 'dom-gruszowa', 'name': 'Dom – Gruszowa 60', 'units': 'mm',
                    'coordinate_note': source['coordinate_system'].get('description_pl')},
        'generated_from': {'importer': 'scripts/export_document.py',
                           'sources': ['modules/03_house_2d', 'modules/04_house_3d']},
        'levels': [level], 'walls': walls, 'openings': openings, 'rooms': rooms, 'issues': issues,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--output', type=Path, default=ROOT / 'app/public/data/house.document.json')
    args = parser.parse_args()
    document = build_document()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(document, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f"Dokument: {args.output} – ścian {len(document['walls'])}, otworów {len(document['openings'])}, "
          f"pomieszczeń {len(document['rooms'])}")


if __name__ == '__main__':
    main()
