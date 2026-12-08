// Building rules (E40 first set) on synthetic level data: the architect's findings – a WC door from the 70 cm preset,
// a garage without a gate, sanitary rooms without ventilation, window/floor below 1:8 – must all be reported.
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { checkBuilding, citation, classifyRoom, daylight, factsFromLevel, needsVerify, RULES, ROOM_USE_SYSTEM, type LevelLike } from '../kernel/rules';
import { DEFAULT_OPENING_TYPES } from '../kernel';

type Room = LevelLike['rooms'][number]; type Op = LevelLike['openings'][number];
const room = (n: number, name: string, area_m2: number, extra: Partial<Room> = {}): Room => ({ urn: `ws/plan#R${n}`, id: `R${n}`, number: n, name, area_m2, clearHeight_mm: 2700, ...extra });
const door = (id: string, rooms: number[], width_mm: number, host = 'P1', extra: Partial<Op> = {}): Op => ({ urn: `ws/plan#${id}`, id, type: 'door', host, width_mm, sill_mm: 0, head_mm: 2050, rooms, ...extra });
const win = (id: string, n: number, width_mm: number, height_mm = 1500, host = 'E1'): Op => ({ urn: `ws/plan#${id}`, id, type: 'window', host, width_mm, sill_mm: 900, head_mm: 900 + height_mm, rooms: [n] });
const walls = [{ id: 'E1', kind: 'wall_core' }, { id: 'P1', kind: 'partition' }];

/** A small house: hall (entrance), living room, bedroom, WC, bathroom, kitchen, garage. */
function house(over: { rooms?: Room[]; openings?: Op[] } = {}): LevelLike {
  const rooms = over.rooms ?? [room(1, 'Hol', 8), room(2, 'Salon', 30), room(3, 'Sypialnia', 14), room(4, 'WC', 2.4), room(5, 'Łazienka', 6), room(6, 'Kuchnia', 10), room(7, 'Garaż', 20)];
  const openings = over.openings ?? [
    door('D1', [1], 1100, 'E1'), door('D2', [1, 2], 900), door('D3', [1, 3], 900), door('D4', [1, 4], 900), door('D5', [1, 5], 900), door('D6', [1, 6], 900),
    door('D7', [7], 2600, 'E1', { head_mm: 2100 }), door('D8', [7, 1], 900),
    win('O1', 2, 2400, 1500), win('O2', 2, 1200, 1500), win('O3', 3, 1500, 1500), win('O4', 4, 600, 600), win('O5', 5, 900, 1200), win('O6', 6, 1200, 1500),
  ];
  return { rooms, openings, walls };
}
const run = (g: LevelLike, o = {}) => checkBuilding(factsFromLevel(g), o);
const rules = (g: LevelLike, o = {}) => run(g, o).filter(f => f.severity !== 'info').map(f => f.key);

describe('room classification', () => {
  it('reads uses from Polish and English names; an authored use wins', () => {
    expect(classifyRoom('Salon z aneksem kuchennym').uses).toEqual(['habitable', 'kitchen']);
    expect(classifyRoom('Pokój gospodarczy').uses).toEqual(['technical']);
    expect(classifyRoom('R12 · WC').uses).toEqual(['wc']);
    expect(classifyRoom('Łaz. 2').uses).toEqual(['bathroom']);
    expect(classifyRoom('Garaż dwustanowiskowy').uses).toEqual(['garage']);
    expect(classifyRoom('Bedroom').uses).toEqual(['habitable']);
    expect(classifyRoom('R05')).toEqual({ uses: [], source: 'none' });
    expect(classifyRoom('Hobby', [{ system: ROOM_USE_SYSTEM, code: 'habitable' }])).toEqual({ uses: ['habitable'], source: 'classification' });
  });
});

describe('building checks (WT 2026)', () => {
  it('a compliant house reports nothing', () => {
    expect(rules(house())).toEqual([]);
  });

  it('WC door from the "Drzwi wewnętrzne 70" preset (wall opening 800 mm) → law error with the pack value, citation and a width fix', () => {
    const g = house(); g.openings.find(o => o.id === 'D4')!.width_mm = 800;
    const f = run(g).find(x => x.key === 'wt26.openings.door-sanitary:D4')!;
    expect(f.severity).toBe('error');
    expect(f.message.pl).toContain('0,70');
    expect(f.message.pl).toContain('0,80');
    expect(f.source.pl).toBe('WT 2026 §74 ust. 1–2 (dawniej WT 2002 §79 ust. 1–2) · wt26.openings.door-sanitary');
    expect(f.source.en).toBe('WT 2026 §74 ust. 1–2 (formerly WT 2002 §79 ust. 1–2) · wt26.openings.door-sanitary');
    expect(f.source.verify).toBe(false);
    expect(f.fix?.intent).toEqual({ kind: 'opening-width', opening: 'D4', value_mm: 900 });
    expect(f.elementUrn).toBe('ws/plan#D4');
  });

  it('doors to rooms and the main entrance', () => {
    const g = house(); g.openings.find(o => o.id === 'D3')!.width_mm = 800; g.openings.find(o => o.id === 'D1')!.width_mm = 900;
    expect(rules(g)).toEqual(['wt26.openings.door-entrance:D1', 'wt26.openings.door-habitable:D3']);
    const low = house(); low.openings.find(o => o.id === 'D2')!.head_mm = 1900;
    expect(run(low).find(f => f.key === 'wt26.openings.door-habitable:D2')!.fix).toBeUndefined();   // too low, not too narrow
  });

  it('garage gate (WT 2026 §100 pkt 2, ≥ 2,60 × 2,00 m): none → error; a narrow gate → error with a widen fix; the library presets pass', () => {
    const noGate = house(); noGate.openings = noGate.openings.filter(o => o.id !== 'D7');
    const f = run(noGate).find(x => x.key === 'wt26.openings.garage-door:R7:no-gate')!;
    expect(f.severity).toBe('error');
    expect(f.message.pl).toContain('brak bramy');
    expect(f.message.pl).toContain('2,60 × 2,00 m');
    expect(f.message.pl).not.toContain('2,30');
    expect(f.hint.pl).toContain('Brama garażowa 260 × 212');
    expect(f.source.pl).toBe('WT 2026 §100 pkt 2 (dawniej WT 2002 §102 pkt 2) · wymaganie potwierdzone przez inwestora · wt26.openings.garage-door');
    expect(f.source.en).toBe('WT 2026 §100 pkt 2 (formerly WT 2002 §102 pkt 2) · owner-confirmed requirement · wt26.openings.garage-door');   // owner decision, acceptance-5
    expect(f.source.verify).toBe(false);
    const narrow = house(); narrow.openings.find(o => o.id === 'D7')!.width_mm = 2400;
    const n = run(narrow).find(x => x.key === 'wt26.openings.garage-door:D7')!;
    expect(n.severity).toBe('error'); expect(n.message.pl).toContain('2,40 × 2,10 m');
    expect(n.fix?.intent).toEqual({ kind: 'opening-width', opening: 'D7', value_mm: 2600 });
    const low = house(); low.openings.find(o => o.id === 'D7')!.head_mm = 1950;
    expect(run(low).find(x => x.key === 'wt26.openings.garage-door:D7')!.fix).toBeUndefined();
    // every garage-door preset of the opening library is a compliant gate
    const gates = DEFAULT_OPENING_TYPES.filter(o => /^BRAMA-/.test(o.id));
    expect(gates.map(o => o.name)).toEqual(['Brama garażowa 260 × 212', 'Brama garażowa 300 × 212']);
    for (const o of gates) {
      const g = house(); Object.assign(g.openings.find(x => x.id === 'D7')!, { width_mm: o.structural.width_mm, head_mm: o.structural.height_mm });
      expect(rules(g), o.name).toEqual([]);
    }
    // a labelled gate narrower than the vehicle-door threshold is still the gate (and too narrow)
    const lab = house(); Object.assign(lab.openings.find(x => x.id === 'D7')!, { width_mm: 2000, label: 'Brama' });
    expect(rules(lab)).toEqual(['wt26.openings.garage-door:D7']);
    const toBed = house(); toBed.openings.push(door('D9', [7, 3], 900));
    expect(rules(toBed)).toEqual(['wt26.fire.fire-garage-separation:D9:to-habitable']);
    expect(run(toBed).map(x => x.key)).toContain('prac.fire.garage-door-ei30:D9');
    expect(run(toBed, { practice: false }).map(x => x.key)).not.toContain('prac.fire.garage-door-ei30:D9');
  });

  it('sanitary rooms and kitchens without window or ventilation marker → "brak wentylacji" warning with a hint', () => {
    const g = house(); g.openings = g.openings.filter(o => !['O4', 'O5'].includes(o.id));
    const keys = rules(g);
    expect(keys).toEqual(['wt26.ventilation.vent-wet-rooms:R4', 'wt26.ventilation.vent-wet-rooms:R5']);
    const f = run(g).find(x => x.element === 'R4')!;
    expect(f.severity).toBe('warning'); expect(f.message.pl).toContain('brak wentylacji'); expect(f.hint.pl).toContain('Wentylacja');
    // markers: room name, opening label, authored use code, whole-house mechanical ventilation
    g.rooms.find(r => r.id === 'R4')!.name = 'WC (wentylacja)';
    g.rooms.find(r => r.id === 'R5')!.classification = [{ system: ROOM_USE_SYSTEM, code: 'bathroom,vent' }];
    expect(rules(g)).toEqual([]);
    const h = house(); h.openings = h.openings.filter(o => o.id !== 'O4');
    expect(rules(h, { mechanicalVentilation: true })).toEqual([]);
  });

  it('room ventilation property (Geometry.Level@1.4): gravity/mechanical clears it, "none" is reported even with a window, the name stays a fallback', () => {
    const g = house(); g.openings = g.openings.filter(o => !['O4', 'O5'].includes(o.id));
    g.rooms.find(r => r.id === 'R4')!.ventilation = 'gravity';
    g.rooms.find(r => r.id === 'R5')!.ventilation = 'mechanical';
    expect(rules(g)).toEqual([]);
    const f = run(house({ rooms: house().rooms.map(r => (r.id === 'R6' ? { ...r, ventilation: 'none' as const } : r)) })).find(x => x.element === 'R6')!;
    expect(f.key).toBe('wt26.ventilation.vent-wet-rooms:R6:none');
    expect(f.message.pl).toContain('„brak”'); expect(f.hint.pl).toContain('Wentylacja');
    expect(f.source.pl).toBe('WT 2026 §146 ust. 2; §149 ust. 2 (dawniej WT 2002 §147 ust. 2; §150 ust. 2) · wt26.ventilation.vent-wet-rooms');
    // an explicit "none" beats a name marker; no property → the name marker still counts
    const n = house(); n.openings = n.openings.filter(o => o.id !== 'O4');
    const wc = n.rooms.find(r => r.id === 'R4')!; wc.name = 'WC (wentylacja)';
    expect(rules(n)).toEqual([]);
    wc.ventilation = 'none';
    expect(rules(n)).toEqual(['wt26.ventilation.vent-wet-rooms:R4:none']);
    // the hint points at the room property, not at typing "wentylacja" into the name
    const m = house(); m.openings = m.openings.filter(o => o.id !== 'O4');
    expect(run(m).find(x => x.element === 'R4')!.hint.pl).toContain('ustaw „Wentylacja”');
  });

  it('an open-plan kitchen split off by a separator is lit together with the living room (rebuild bug 6)', () => {
    const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const plan = (gap: number): LevelLike => ({
      rooms: [room(1, 'Salon', 30, { polygon: rect(0, 0, 6000, 5000) }), room(2, 'Kuchnia + jadalnia', 20, { polygon: rect(6000 + gap, 0, 10000 + gap, 5000) })],
      openings: [win('O1', 1, 3000, 2000), win('O2', 1, 2000, 2000), win('O3', 2, 1000, 2000)], walls,
    });
    // 10 + 2 m² of windows for 50 m² together (1:4.2): fine, though the kitchen alone has 2 m² for 20 m² (1:10)
    expect(rules(plan(0)).filter(k => k.includes('daylight'))).toEqual([]);
    expect(factsFromLevel(plan(0)).rooms.find(r => r.id === 'R2')!.openTo).toEqual(['R1']);
    // a wall between them (300 mm apart): the kitchen is checked on its own
    expect(rules(plan(300)).filter(k => k.includes('daylight'))).toEqual(['wt26.spaces.daylight-ratio:R2']);
    // the open space as a whole too small: reported with the rooms it is lit with
    const dark = plan(0); dark.openings = [win('O3', 2, 1000, 2000)];
    const f = run(dark).find(x => x.key === 'wt26.spaces.daylight-ratio:R1')!;
    expect(f.message.en).toContain('together with R2'); expect(f.message.en).toContain('50.00 m²');
  });

  it('window-to-floor ratio below 1:8 for rooms for people (and kitchens), not for a hall', () => {
    const g = house(); g.openings = g.openings.filter(o => o.id !== 'O2');          // living room 3.6 m² < 30/8 = 3.75 m²
    const f = run(g).find(x => x.key === 'wt26.spaces.daylight-ratio:R2')!;
    expect(f.severity).toBe('error'); expect(f.message.pl).toContain('3,60 m²'); expect(f.message.pl).toContain('3,75 m²');
    const noWin = house(); noWin.openings = noWin.openings.filter(o => o.id !== 'O3');
    expect(run(noWin).find(x => x.key === 'wt26.spaces.daylight-ratio:R3')!.message.pl).toContain('brak okna');
    // a kitchen is not flagged by 1:8 (habitable rooms only); without any window it gets daylight-direct + ventilation
    const small = house(); small.openings.find(o => o.id === 'O6')!.width_mm = 300;
    expect(rules(small)).toEqual([]);
    const kNo = house(); kNo.openings = kNo.openings.filter(o => o.id !== 'O6');
    expect(rules(kNo)).toEqual(['wt26.spaces.daylight-direct:R6', 'wt26.ventilation.vent-wet-rooms:R6']);
    expect(daylight(3.75, 30).ok).toBe(true);
    expect(daylight(3.74, 30).ok).toBe(false);
  });

  it('clear height of rooms for people ≥ 2.50 m (hall and WC exempt from this rule)', () => {
    const g = house(); g.rooms.forEach(r => { r.clearHeight_mm = 2400; });
    const keys = rules(g).filter(k => k.startsWith('wt26.spaces.h-'));
    expect(keys).toEqual(['wt26.spaces.h-habitable:R2', 'wt26.spaces.h-habitable:R3']);
    expect(run(g).find(x => x.key === 'wt26.spaces.h-habitable:R2')!.fix?.intent).toEqual({ kind: 'room-height', room: 'R2', value_mm: 2500 });
  });

  it('rooms without a recognisable use are reported once as info', () => {
    const g = house(); g.rooms.push(room(8, 'R08', 7));
    expect(run(g).filter(f => f.severity === 'info').map(f => f.key)).toEqual(['rules.unclassified:R8']);
  });
});

describe('citations', () => {
  it('verified law rules cite WT 2026 first; unverified ones keep the verify label; practice rules never carry it', () => {
    expect(citation(RULES.hHabitable)).toBe('WT 2026 §67 ust. 1 (dawniej WT 2002 §72 ust. 1) · wt26.spaces.h-habitable');
    expect(citation(RULES.garageSeparation)).toBe('WT 2026 §287 ust. 5 · wt26.fire.fire-garage-separation');
    const draft = { ...RULES.doorHabitable, verified: false };
    expect(citation(draft)).toBe('WT 2002 §75 ust. 1 (WT 2026 §70 ust. 1) – do weryfikacji w WT 2026 · wt26.openings.door-habitable');
    expect(needsVerify(draft)).toBe(true);
    expect(Object.values(RULES).filter(needsVerify)).toEqual([]);
    expect(needsVerify(RULES.garageDoorPractice)).toBe(false);
  });
});

describe('rule table follows the rule packs', () => {
  const load = (pack: string) => (yaml.load(readFileSync(new URL(`../../../docs/design/standards/rules/${pack}.yaml`, import.meta.url), 'utf8')) as { rules: Record<string, unknown>[] }).rules;
  const packs: Record<string, Record<string, unknown>[]> = {};
  it.each(Object.values(RULES).map(r => [r.id, r] as const))('%s', (_id, r) => {
    const rows = (packs[r.pack] ??= load(r.pack));
    const y = rows.find(x => x.id === r.id) as { kind: string; severity: string; confidence: string; params: Record<string, number>; legal_basis: { ref: string }; equivalent?: string; verified?: string } | undefined;
    expect(y, `${r.id} in ${r.pack}.yaml`).toBeDefined();
    if (r.ref02 || y!.equivalent) {
      const w02 = (packs['pl-wt2002t'] ??= load('pl-wt2002t')).find(x => x.id === y!.equivalent) as { legal_basis: { ref: string } } | undefined;
      expect(r.ref02, `${r.id}: WT 2002 paragraph of ${y!.equivalent}`).toBe(w02?.legal_basis.ref);
    }
    expect({ kind: r.kind, severity: r.severity, confidence: r.confidence, ref: r.ref, params: r.params, verified: !!r.verified }).toEqual({ kind: y!.kind, severity: y!.severity, confidence: y!.confidence, ref: y!.legal_basis.ref, params: y!.params ?? {}, verified: !!y!.verified });
  });
});

describe('engine: rules run on every published Geometry.Level (the real floor plan)', () => {
  it('reports WT findings with source and hint, and the width quick fix is a floor-plan command that clears it', async () => {
    const { createBuiltinRegistry } = await import('../sdk/catalog');
    const { applyCommand } = await import('../sdk');
    const { demoComponent } = await import('../types/floorplan/fixtures');
    const { createEngine } = await import('./engine');
    const { project } = await import('./testkit');
    const registry = createBuiltinRegistry(), fp = registry.get('myhouse.floorplan')!;
    let c = demoComponent(fp);
    c = { ...c, parts: applyCommand(fp, c, 'floorplan.setOpeningParam', { opening: 'D1', param: 'width', value: 800 }) };   // 'Drzwi wewnętrzne 70'
    const engine = createEngine({ purityCheck: true });
    const res = await engine.evaluate(project(c), registry);
    const rule = res.problems.filter(p => p.source);
    expect(rule.map(p => p.source!.rule).sort()).toEqual(['wt26.openings.door-habitable', 'wt26.spaces.daylight-ratio', 'wt26.spaces.daylight-ratio']);
    const d = rule.find(p => p.source!.rule === 'wt26.openings.door-habitable')!;
    expect(d).toMatchObject({ severity: 'error', component: 'plan-l0', urn: expect.stringContaining('#D1'), source: { label: 'WT 2026 §70 ust. 1 (dawniej WT 2002 §75 ust. 1) · wt26.openings.door-habitable', verify: false } });
    expect(d.hint).toContain('80');
    // ux-v2 S3: English remark (title + explanation) and a regulation basis that keeps the WT 2026 citation
    expect(d.basis).toEqual({ kind: 'regulation', label: 'WT 2026 §70 ust. 1 (formerly WT 2002 §75 ust. 1)' });
    const en = typeof d.text === 'object' ? d.text.en : '';
    expect(en.split('\n')).toHaveLength(2);
    expect(en).toMatch(/^Door to R01 .*D1: clear opening 0.70 × 2.05 m/);
    expect(d.fix!.label).toMatch(/^Change to a 80 door \(opening 90 cm\)$/);
    expect(d.fix!.command).toMatchObject({ type: 'floorplan.setOpeningParam', payload: { opening: 'D1', param: 'width', value: 900 } });
    const fixed = { ...c, parts: applyCommand(fp, c, d.fix!.command.type, d.fix!.command.payload) };
    const res2 = await engine.evaluate(project(fixed), registry);
    expect(res2.problems.some(p => p.source?.rule === 'wt26.openings.door-habitable')).toBe(false);
    expect(res.statuses['plan-l0'].problems).toBeGreaterThanOrEqual(3);
  });
});
