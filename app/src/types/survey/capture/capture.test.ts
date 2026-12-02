import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import type { ProjectRuntime, RuntimeSnapshot } from '../../../core/runtime';
import { batchLabel, batchPayload, delta, evaluate, loadDrafts, makeDraft, pressKey, roomSlots, saveDrafts, slotId, suggestNext, type Key } from './logic';
import { roomsOf, type PlanLevelLike } from '../plan';
import CaptureFlow from './index';

const type = (keys: string) => [...keys].reduce((e, k) => pressKey(e, (k === '<' ? 'back' : k) as Key), '');

// Synthetic level: bathroom R01 2510 × 3980 mm, door D1 on S2 (P2), as a floor plan publishes it (Geometry.Level@1.1)
const LEVEL: PlanLevelLike = {
  walls: [
    { urn: 'w/p#Z1', id: 'Z1', axis: 'x', rect: [-150, -150, 5150, 150], thickness_mm: 300 },
    { urn: 'w/p#Z3', id: 'Z3', axis: 'x', rect: [-150, 4130, 5150, 4430], thickness_mm: 300 },
    { urn: 'w/p#Z2', id: 'Z2', axis: 'y', rect: [-150, 150, 150, 4130], thickness_mm: 300 },
    { urn: 'w/p#P2', id: 'P2', axis: 'y', rect: [2660, 150, 2760, 4130], thickness_mm: 100 },
  ],
  openings: [{ urn: 'w/p#D1', id: 'D1', type: 'door', host: 'P2', rect: [2660, 800, 2760, 1600], width_mm: 800 }],
  rooms: [{ urn: 'w/p#R01', id: 'R01', name: 'Łazienka', polygon: [[150, 150], [2660, 150], [2660, 4130], [150, 4130]], clearHeight_mm: 2600, area_m2: 9.99 }],
};

describe('keypad expression grammar (75+100+90)', () => {
  it('types sums with a unit chip and evaluates to mm', () => {
    expect(type('75+100+90')).toBe('75+100+90');
    expect(evaluate('75+100+90', 'cm')).toEqual({ value: 2650, expression: '75+100+90cm' });
    expect(evaluate('422', 'cm')!.value).toBe(4220);
    expect(evaluate('750', 'mm')!.value).toBe(750);
    expect(evaluate('2,65', 'm')).toEqual({ value: 2650, expression: '2,65m' });
  });
  it('ignores impossible keys: leading sign, double operators, second comma, leading zeros', () => {
    expect(type('+5')).toBe('5');
    expect(type('5+-3')).toBe('5-3');
    expect(type('1,2,3')).toBe('1,23');
    expect(type('007')).toBe('7');
    expect(type(',5')).toBe('0,5');
    expect(type('12<')).toBe('1');
    expect(evaluate('5+', 'cm')!.value).toBe(50);              // trailing operator is ignored
    expect(evaluate('5-9', 'cm')).toBeNull();                  // a length must be positive
  });
});

describe('room slots and suggestions', () => {
  const room = roomsOf(LEVEL)[0];
  const slots = roomSlots(room, w => LEVEL.walls.find(x => x.id === w)?.thickness_mm);
  it('lists sides clockwise, height, diagonals, openings from corners and walls', () => {
    expect(slots.map(s => s.id)).toEqual([
      'R01.S1|length||', 'R01.S2|length||', 'R01.S3|length||', 'R01.S4|length||', 'R01|height||',
      'R01|diagonal|R01.N1|R01.N3', 'R01|diagonal|R01.N2|R01.N4', 'D1|width||', 'D1|offset|R01.N1|', 'P2|thickness||', 'Z3|thickness||', 'Z2|thickness||', 'Z1|thickness||',
    ]);
    expect(slots.find(s => s.id === 'D1|offset|R01.N1|')!.plan).toBe(650);
    expect(room.corners[0].at).toEqual([2660, 150]);              // S1 = the side with the entrance door
  });
  it('suggests the next unmeasured slot after the last one (clockwise)', () => {
    const done = new Set(['R01.S1|length||', 'R01.S2|length||']);
    expect(suggestNext(slots, done, 'R01.S2|length||')!.id).toBe('R01.S3|length||');
    expect(suggestNext(slots, new Set(slots.map(s => s.id)))).toBeUndefined();
  });
  it('Δ is amber only beyond the tolerance', () => {
    expect(delta(2480, 2510, 5)).toEqual({ d: -30, over: true });
    expect(delta(2512, 2510, 5)).toEqual({ d: 2, over: false });
    expect(delta(1, undefined, 5)).toBeNull();
  });
});

describe('offline drafts → one captureBatch', () => {
  it('survive a reload (storage) and become one payload with a readable label', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const slot = roomSlots(roomsOf(LEVEL)[0])[0];
    const d = makeDraft({ slot, label: slot.label.pl, value: 2480, expression: '70+100+78cm', status: 'measured', datum: 'finished', method: 'laser', room: 'R01', by: 'owner', at: '2026-02-01T10:00:00Z', seq: 1 });
    saveDrafts(store, 'ws', 'spec', [d]);
    expect(loadDrafts(store, 'ws', 'spec')).toEqual([d]);
    const p = batchPayload([d], batchLabel([d], 'pl'));
    expect(p).toEqual({ label: 'Pomiar R01: 1 odczyt', readings: [{ label: 'R01 S1 na gotowo', value_mm: 2480, expression: '70+100+78cm', status: 'measured', datum: 'finished', method: 'laser', by: 'owner', at: '2026-02-01T10:00:00Z', room: 'R01', target: { element: 'R01.S1', quantity: 'length' } }] });
    expect(batchLabel([d, d, d], 'pl')).toBe('Pomiar R01: 3 odczyty');
    expect(batchLabel(Array(5).fill(d), 'pl')).toBe('Pomiar R01: 5 odczytów');
    saveDrafts(store, 'ws', 'spec', []);
    expect(mem.size).toBe(0);
    expect(slotId(slot.target)).toBe('R01.S1|length||');
  });
});

describe('CaptureFlow renders on the server (smoke)', () => {
  const snapshot = (over: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot => ({
    workspaces: [{ id: 'demo', name: 'Dom testowy', kind: 'house', components: 2, attention: 0 }], current: null, statuses: {}, outputs: {}, problems: [], undo: [], redo: [], dirty: false, loading: false, error: null, ...over,
  });
  const fake = (s: RuntimeSnapshot) => ({ subscribe: () => () => undefined, getSnapshot: () => s } as unknown as ProjectRuntime);
  it('workspace step and room measuring step', () => {
    expect(renderToString(createElement(CaptureFlow, { runtime: fake(snapshot()), locale: 'pl' }))).toContain('Dom testowy');
    const current = {
      workspace: { schema: 'myhouse.workspace/1' as const, id: 'demo', name: 'Dom testowy', kind: 'house' as const, units: { length: 'mm' as const, area: 'm2' as const, currency: 'PLN' as const }, stage: 'as_built' as const, folders: [], settings: {}, roles: [] },
      components: {
        spec: { component: { schema: 'myhouse.component/1' as const, id: 'spec', workspace: 'demo', type: { id: 'myhouse.survey', version: '1.1.0' }, name: 'Pomiary R01', parts: [], settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' }, modified: { at: 'x', by: 'owner' } } }, parts: { 'readings.yaml': { readings: [] } } },
        plan: { component: { schema: 'myhouse.component/1' as const, id: 'plan', workspace: 'demo', type: { id: 'myhouse.floorplan', version: '1.0.0' }, name: 'Rzut', parts: [], settings: {}, connectors: [{ id: 'c-m', target: { port: 'measurements' }, source: { component: 'spec', port: 'measurements' }, policy: 'review' as const }], lifecycle: { created: { at: 'x', by: 'owner' }, modified: { at: 'x', by: 'owner' } } }, parts: {} },
      },
    };
    const html = renderToString(createElement(CaptureFlow, { runtime: fake(snapshot({ current, outputs: { plan: { level: LEVEL } } })), locale: 'en', initial: { ws: 'demo', survey: 'spec', room: 'R01' } }));
    expect(html.replace(/<!-- -->/g, '')).toContain('Measuring: Łazienka');
    expect(html).toContain('Wall 1 of 4.');
    expect(html).toContain('Length of wall 1');
    expect(html).toContain('Save and go to wall 2');
  });
});

describe('sketch view lines over the plan (E13-F01-S05)', () => {
  it('draws a line per mapped reading, coloured by status', async () => {
    const { planLines } = await import('../editor');
    const { R01 } = await import('../fixtures');
    const readings = R01.readings.map(r => (r.key === 'm4' ? { ...r, target: { element: 'D1', quantity: 'offset' as const, from: 'R01.N1' } } : r));
    const lines = planLines(readings, LEVEL);
    expect(lines.map(l => l.key)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
    const s1 = lines[0];
    expect(s1.a[0]).toBe(2410);                      // S1 (x = 2660, door side) drawn 250 mm inside the room
    const b = lines.find(l => l.key === 'm4')!.b;
    expect(Math.hypot(b[0] - 2660, b[1] - 800)).toBeCloseTo(120, 3);   // to the start of D1, 120 mm inside the room
    expect(lines.every(l => l.status === 'measured')).toBe(true);
  });
});

describe('guided wall-by-wall measuring (ux-v2 S6p)', async () => {
  const { plausibility, wallSlots, oppositeIndex, upsertDraft } = await import('./logic');
  const room = roomsOf(LEVEL)[0];
  const walls = wallSlots(roomSlots(room));
  it('walks the four sides; the opposite wall of a rectangle is two sides on', () => {
    expect(walls.map(w => w.id)).toEqual(['R01.S1|length||', 'R01.S2|length||', 'R01.S3|length||', 'R01.S4|length||']);
    expect(oppositeIndex(2, 4)).toBe(0);
    expect(oppositeIndex(1, 5)).toBeUndefined();
  });
  it('compares with the measured opposite wall, else with the plan, and states the tolerance', () => {
    const values = new Map([[walls[0].id, 2510]]);
    expect(plausibility(2513, 2, walls, values, 5)).toEqual({ ref: 'opposite', refValue: 2510, diff: 3, ok: true });
    expect(plausibility(2560, 2, walls, values, 5)!.ok).toBe(false);
    const p = plausibility(3990, 1, walls, values, 5)!;
    expect(p.ref).toBe('plan');
    expect(p.ok).toBe(false);
  });
  it('re-measuring a wall replaces its reading in the phone outbox', () => {
    const mk = (v: number, seq: number) => makeDraft({ slot: walls[0], label: 'S1', value: v, expression: `${v}mm`, status: 'measured', by: 'owner', at: 'x', seq });
    const out = upsertDraft(upsertDraft([], mk(2500, 1)), mk(2510, 2));
    expect(out.map(d => d.value_mm)).toEqual([2510]);
    expect(makeDraft({ slot: walls[0], label: 'S1', value: 1, expression: '1mm', status: 'measured', by: 'o', at: 'x', seq: 3, note: 'Photo: p.jpg' }).note).toBe('Photo: p.jpg');
  });
});

describe('phone outbox per survey (review fix: switching surveys never mixes readings)', async () => {
  const { openOutbox, outboxDrafts, putOutbox, outboxTarget, loadDrafts: load, saveDrafts: save } = await import('./logic');
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const slot = roomSlots(roomsOf(LEVEL)[0])[0];
  const d = (v: number, seq: number) => makeDraft({ slot, label: 'S1', value: v, expression: `${v}mm`, status: 'measured', by: 'owner', at: 't', seq });
  it('offline readings of survey A stay with A; survey B keeps its own queue', () => {
    save(store, 'ws', 'B', [d(1111, 1)]);                        // B already has a queued reading
    let box = openOutbox(store, 'ws', 'A');
    box = putOutbox(store, box, 'ws', 'A', [d(2222, 2)])!;          // measured offline in A
    // the user switches to B: until B's outbox is loaded, A's drafts are neither shown, written nor sent for B
    expect(outboxDrafts(box, 'ws', 'B')).toEqual([]);
    expect(putOutbox(store, box, 'ws', 'B', [])).toBeNull();
    expect(outboxTarget(box, 'ws', 'B')).toBeNull();
    expect(load(store, 'ws', 'B').map(x => x.value_mm)).toEqual([1111]);
    expect(load(store, 'ws', 'A').map(x => x.value_mm)).toEqual([2222]);
    // B loaded in the same handler as the switch: its own queue, sent to B only
    const b = openOutbox(store, 'ws', 'B');
    expect(outboxDrafts(b, 'ws', 'B').map(x => x.value_mm)).toEqual([1111]);
    expect(outboxTarget(b, 'ws', 'B')).toBe('ws/B');
    expect(outboxTarget(box, 'ws', 'A')).toBe('ws/A');
  });
});

describe('Measure strings are keyed (AGENTS.md rule 6)', async () => {
  const { CAP, ct } = await import('./strings');
  it('every key has English text; placeholders resolve', () => {
    for (const [k, v] of Object.entries(CAP)) expect((typeof v === 'string' ? v : v.en).trim().length, k).toBeGreaterThan(0);
    expect(ct('en', 'g.wallOf', { n: 3, m: 4 })).toBe('Wall 3 of 4.');
    expect(ct('pl', 'f.whichSurvey')).toBe('Do której inwentaryzacji?');
    expect(ct('pl', 'g.skip')).toBe('Skip this wall');            // English until the translation phase
  });
});
