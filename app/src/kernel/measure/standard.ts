// Standard measures v1 (E11-F05-S03, system-design §2.8). Every measure is an expression of the measure language
// over the semantic tables; PL/EN labels, unit and grain. Areas in m² (3 decimals in the tables).
import type { MeasureDef } from '../api';

const M = (id: string, en: string, pl: string, unit: MeasureDef['unit'], expr: string, grain: MeasureDef['grain'], den?: string, dpl?: string): MeasureDef =>
  ({ id, label: { en, pl }, unit, expr, grain, ...(den ? { description: { en: den, pl: dpl ?? den } } : {}) });

export const STANDARD_MEASURES: MeasureDef[] = [
  M('room.area', 'Net floor area (PN-ISO 9836)', 'Powierzchnia użytkowa (PN-ISO 9836)', 'm2', 'sum(Rooms.area_m2)', ['house', 'level', 'room'],
    'Floor area inside the finished faces of the walls, every room counted fully.', 'Pole podłogi w świetle wykończonych ścian, każde pomieszczenie w całości.'),
  M('room.areaAttic', 'Usable area with the attic height rule', 'Powierzchnia użytkowa z regułą wysokości (poddasze)', 'm2', 'sum(Rooms.area_h220_m2) + 0.5 * sum(Rooms.area_h140_220_m2)', ['house', 'level', 'room'],
    'Clear height ≥ 2.20 m counts 100 %, 1.40–2.20 m counts 50 %, below 1.40 m is not counted.', 'Wysokość w świetle ≥ 2,20 m liczona w 100 %, 1,40–2,20 m w 50 %, poniżej 1,40 m nie wliczana.'),
  M('room.areaBelow140', 'Floor area below 1.40 m clear height', 'Powierzchnia o wysokości poniżej 1,40 m', 'm2', 'sum(Rooms.area_h0_140_m2)', ['house', 'level', 'room']),
  M('room.perimeter', 'Room perimeter', 'Obwód pomieszczenia', 'm', 'sum(Rooms.perimeter_m)', ['house', 'level', 'room']),
  M('room.skirting', 'Skirting length (perimeter minus door widths)', 'Długość listew (obwód minus szerokość drzwi)', 'm',
    "sum(Rooms.perimeter_m) - sum(Rooms.Openings.width_mm where kind in ('door', 'passage')) / 1000", ['house', 'level', 'room']),
  M('room.netWallArea', 'Net wall area', 'Powierzchnia ścian netto', 'm2', "sum(Surfaces.netArea_m2 where kind = 'wall')", ['house', 'level', 'room', 'surface'],
    'Wall surfaces of the rooms (finished faces) minus openings.', 'Powierzchnie ścian pomieszczeń (lica wykończone) minus otwory.'),
  M('room.grossWallArea', 'Gross wall area', 'Powierzchnia ścian brutto', 'm2', "sum(Surfaces.grossArea_m2 where kind = 'wall')", ['house', 'level', 'room', 'surface']),
  M('wall.netAreaBySide', 'Net wall area per wall side', 'Powierzchnia ścian netto wg strony ściany', 'm2', "sum(Surfaces.netArea_m2 where kind = 'wall' by wall, side)", ['house', 'level', 'room']),
  M('surface.netArea', 'Net area per surface', 'Powierzchnia netto wg powierzchni', 'm2', 'sum(Surfaces.netArea_m2 by urn)', ['house', 'level', 'room', 'surface']),
  M('room.ceilingArea', 'Ceiling area', 'Powierzchnia sufitów', 'm2', "sum(Surfaces.netArea_m2 where kind = 'ceiling')", ['house', 'level', 'room']),
  M('room.floorFinishArea', 'Floor finish area', 'Powierzchnia posadzek', 'm2', "sum(Surfaces.netArea_m2 where kind = 'floor')", ['house', 'level', 'room']),
  M('room.volume', 'Room volume', 'Kubatura pomieszczeń', 'm3', 'sum(Rooms.volume_m3)', ['house', 'level', 'room']),
  M('room.windowToFloor', 'Window-to-floor ratio (daylight)', 'Stosunek okien do podłogi (doświetlenie)', '%',
    "sum(Rooms.Openings.area_m2 where kind = 'window') / sum(Rooms.area_m2) * 100", ['house', 'level', 'room'],
    'Window area (structural opening) per floor area; WT 2026 §53 ust. 2 asks for at least 1:8 (12.5 %) in rooms for people.', 'Powierzchnia okien (otwór w murze) do powierzchni podłogi; WT 2026 §53 ust. 2 wymaga co najmniej 1:8 (12,5 %) w pokojach.'),
  M('openings.count', 'Openings by kind', 'Otwory wg rodzaju', 'pcs', 'count(Openings by kind)', ['house', 'level', 'room']),
  M('openings.area', 'Openings area', 'Powierzchnia otworów', 'm2', 'sum(Openings.area_m2)', ['house', 'level', 'room', 'opening']),
  M('openings.windowArea', 'Window area', 'Powierzchnia okien', 'm2', "sum(Openings.area_m2 where kind = 'window')", ['house', 'level', 'room']),
  M('wall.netArea', 'Wall area (one side, net of openings)', 'Powierzchnia ścian (jedna strona, netto)', 'm2', 'sum(Walls.netArea_m2)', ['house', 'level']),
  M('wall.layerVolume', 'Wall volume per layer material', 'Objętość ścian wg materiału warstwy', 'm3', 'sum(WallLayers.volume_m3 by material)', ['house', 'level']),
  M('wall.coreVolume', 'Masonry (core) volume', 'Objętość muru (rdzeń)', 'm3', "sum(WallLayers.volume_m3 where fn = 'core')", ['house', 'level']),
  M('slab.area', 'Slab area', 'Powierzchnia stropów', 'm2', 'sum(Slabs.area_m2)', ['house', 'level']),
  M('slab.volume', 'Slab volume', 'Objętość stropów', 'm3', 'sum(Slabs.volume_m3)', ['house', 'level']),
  M('roof.slopeArea', 'Roof slope area', 'Powierzchnia połaci dachu', 'm2', 'sum(Roofs.slopeArea_m2)', ['house', 'level']),
  M('roof.planArea', 'Roof plan area (incl. overhang)', 'Powierzchnia rzutu dachu (z okapem)', 'm2', 'sum(Roofs.area_m2)', ['house', 'level']),
  M('roof.pitch', 'Roof pitch', 'Kąt nachylenia dachu', 'pcs', 'max(Roofs.pitchDeg)', ['house', 'level'], 'Degrees.', 'Stopnie.'),
  M('stairs.risers', 'Stair risers', 'Liczba stopni', 'pcs', 'sum(Stairs.risers)', ['house', 'level']),
];
