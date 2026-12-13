// Room commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { type RoomPart } from './model';
import { bodies, read, write } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'room.selectRoom': body<P<'selectRoom'>>({ update: (_ctx, parts, p) => write(parts, { ...read(parts), room: p.room }) }),
  'room.setMeta': body<P<'setMeta'>>({ update: (_c, parts, p) => {
    const cur: RoomPart = { ...read(parts) };
    if (p.function !== undefined) { if (p.function) cur.function = p.function; else delete cur.function; }
    if (p.notes !== undefined) { if (p.notes) cur.notes = p.notes; else delete cur.notes; }
    if (p.requiredFinishes !== undefined) { if (p.requiredFinishes.length) cur.requiredFinishes = p.requiredFinishes; else delete cur.requiredFinishes; }
    return write(parts, cur);
  } }),
  'room.addCheck': body<P<'addCheck'>>({ update: (_c, parts, p) => {
    const cur = read(parts), list = cur.checklist ?? [];
    let i = list.length + 1;
    while (list.some(x => x.id === `k${i}`)) i++;
    return write(parts, { ...cur, checklist: [...list, { id: `k${i}`, text: p.text, done: false }] });
  } }),
  'room.toggleCheck': body<P<'toggleCheck'>>({ update: (_c, parts, p) => {
    const cur = read(parts);
    if (!(cur.checklist ?? []).some(x => x.id === p.id)) throw new Error(`Brak pozycji ${p.id}`);
    return write(parts, { ...cur, checklist: cur.checklist!.map(x => (x.id === p.id ? { ...x, done: p.done } : x)) });
  } }),
  'room.removeCheck': body<P<'removeCheck'>>({ update: (_c, parts, p) => {
    const cur = read(parts);
    if (!(cur.checklist ?? []).some(x => x.id === p.id)) throw new Error(`Brak pozycji ${p.id}`);
    const list = cur.checklist!.filter(x => x.id !== p.id);
    const n: RoomPart = { ...cur, checklist: list };
    if (!list.length) delete n.checklist;
    return write(parts, n);
  } }),
  'room.setUnfolding': body<P<'setUnfolding'>>({ update: (_c, parts, p) => {
    const cur = read(parts), u = cur.unfolding ?? { layout: 'cross' as const, start: 0, direction: 'cw' as const };
    return write(parts, { ...cur, unfolding: { layout: p.layout ?? u.layout, start: p.start ?? u.start, direction: p.direction ?? u.direction } });
  } }),
  'room.setUnits': body<P<'setUnits'>>({ update: (_c, parts, p) => write(parts, { ...read(parts), units: p.units }) }),
};
bodies.install(impl);
