// "Describe your room" (feature 5): the offline brief parser (Polish and English) and the draft built through the
// REAL runtime: one changeset, styled, not locked, everything on a wall of its own room, no clashes.
import { describe, expect, it } from 'vitest';
import { createEngine } from '../../engine';
import { MemoryDraftStore } from '../../commands/drafts';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryStore } from '../../store/versioned';
import { createRuntime } from '../../runtime/runtime';
import { roomKind, type RoomKindId } from './kinds';
import { inspirationCommands } from './inspirations';
import { lockedTo, planNewRoom, roomSettingsOf } from './plan';
import { DraftSchema, draftLines, draftRoom, parseBrief } from './brief';
import { BUILTIN } from '../../types/furnishing/model';

const sizes = Object.fromEntries(BUILTIN.map(c => [c.key, c.size]));

describe('brief parser', () => {
  it('Polish bedroom brief', () => {
    const d = parseBrief('Sypialnia 4x3,5 skandynawska z szafą wnękową i szafkami nocnymi', 'bedroom');
    expect([d.width, d.length, d.style]).toEqual([4000, 3500, 'scandinavian']);
    expect(d.items.map(x => x.item).sort()).toEqual(['bed-160', 'bedside', 'bedside', 'builtin-wardrobe']);
  });
  it('English kitchen brief: L layout, modern, centimetres', () => {
    const d = parseBrief('kitchen 360 x 300 cm L-shaped modern, ceiling 2.7 m', 'kitchen');
    expect([d.width, d.length, d.ceiling, d.kitchen, d.shape, d.style]).toEqual([3600, 3000, 2700, 'L', 'rect', 'modern']);
  });
  it('no items named: the room type default set; no size: a note', () => {
    const d = parseBrief('salon w stylu japandi', 'living');
    expect(d.items.map(x => x.item)).toEqual(['sofa', 'tv', 'picture']);
    expect(d.style).toBe('japandi');
    expect(d.notes).toContain('room.brief.noSize');
  });
  it('half-typed or odd numbers never throw; units belong to their own number', () => {
    for (const b of ['pokój 400 x 35', 'sypialnia 4x3 wysokość 25', 'pokój 3 x 0', 'x', '4 x']) expect(() => parseBrief(b, 'bedroom'), b).not.toThrow();
    expect(parseBrief('pokój 400 x 35', 'bedroom').notes).toContain('room.brief.badSize');
    const d = parseBrief('pokój 4 x 350 cm', 'bedroom');
    expect([d.width, d.length]).toEqual([4000, 3500]);
  });
  it('a bed size is not the room size; a bedside or coffee table is not a dining table', () => {
    const d = parseBrief('Sypialnia z łóżkiem 160x200, pokój 4 x 3,5 m', 'bedroom');
    expect([d.width, d.length]).toEqual([4000, 3500]);
    expect(parseBrief('bed with a bedside table, 4 x 3.5 m', 'bedroom').items.map(x => x.item)).not.toContain('table');
    expect(parseBrief('living room 5 x 4 m, sofa and a coffee table', 'living').items.map(x => x.item)).not.toContain('table');
    expect(parseBrief('jadalnia ze stołem', 'dining').items.map(x => x.item)).toContain('table');
  });
  it('the schema refuses unknown items and sizes out of range (the AI writes the same draft)', () => {
    expect(DraftSchema.safeParse({ items: [{ item: 'piano' }] }).success).toBe(false);
    expect(DraftSchema.safeParse({ width: 50 }).success).toBe(false);
    expect(DraftSchema.parse({}).items).toEqual([]);
  });
});

async function setup() {
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
  await rt.ready;
  for (const t of ['myhouse.floorplan', 'myhouse.furnishing', 'myhouse.kitchen']) await registry.get(t)!.loadCommands?.();
  const ws = await rt.createWorkspace({ name: 'T' });
  return { rt, registry, ws };
}

const cases: [RoomKindId, string, string[]?][] = [
  ['bedroom', 'sypialnia 4 x 3,5 skandynawska, szafa wnękowa, łóżko i szafki nocne'],
  ['living', 'living room 5.5 x 4.5 m japandi with a sofa, a TV wall and a picture'],
  ['office', 'gabinet 3,5x3 industrialny z biurkiem i regałem'],
  ['dining', 'jadalnia 4x3,5 stół i obraz'],
  ['kitchen', 'kuchnia 3,6 x 3 nowoczesna na dwóch ścianach'],
  ['kitchen', 'kitchen 3.6 x 3 L-shaped classic'],
  ['kitchen', 'kuchnia 3 x 2,4 jednorzędowa'],
  ['kitchen', 'kuchnia 3 x 3 narożna'],
  ['bedroom', 'Sypialnia 4,5 x 4 m, łóżko z szafkami nocnymi, szafa i biurko'],
  ['living', 'living 5 x 4, sofa, tv, picture, desk'],
  ['bedroom', 'Sypialnia 4 x 3,5 m, łóżko z szafkami nocnymi, szafa i biurko', ['desk']],   // too tight: left out, said so
];
describe('brief → room through the runtime', () => {
  for (const [kindId, text, left = []] of cases) it(`${kindId}: "${text}"`, async () => {
    const { rt, registry, ws } = await setup();
    const kind = roomKind(kindId)!;
    const p = planNewRoom(rt.getSnapshot().current!, registry, kind, { room: kindId, walls: '{room} · walls', label: 'New {room}' });
    rt.transact(p.label, p.commands as never);
    const lc = rt.getSnapshot().current!.components[p.tool];
    const draft = parseBrief(text, kindId);
    const { room, spec, skipped } = draftRoom(draft, { name: kindId, kind: kindId, size: kind.size, sizes });
    expect(skipped, 'everything placed').toEqual(left);
    expect(draftLines(room, spec).length).toBeGreaterThan(1);
    rt.transact('Brief', inspirationCommands(room, { ws, plan: p.plan, tool: p.tool, toolType: kind.tool, name: kindId, settings: roomSettingsOf(lc.component.settings)!, sizes, lock: false }) as never);
    await rt.idle();
    const snap = rt.getSnapshot();
    const tool = snap.current!.components[p.tool];
    expect(lockedTo(tool.component.settings)).toBeUndefined();
    const probs = snap.problems.filter(q => q.component === p.tool && (q.severity === 'error' || q.severity === 'warning'));
    expect(probs.map(q => JSON.stringify(q.message))).toEqual([]);
    if (kind.tool === 'myhouse.furnishing') {
      const part = tool.parts['furnishing.yaml'] as { items: unknown[]; settings: { style?: string } };
      expect(part.items.length).toBe(room.items!.length);
      expect(part.settings.style).toBe(draft.style);
    } else {
      const part = tool.parts['kitchen.yaml'] as { runs: unknown[] };
      expect(part.runs.length).toBe(draft.kitchen === 'one-wall' ? 1 : 2);
    }
  });
});
