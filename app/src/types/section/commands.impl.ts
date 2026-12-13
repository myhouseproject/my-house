// Section commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { SectionPart, applyLegacyView } from './model';
import { bodies, read, write } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'section.setCut': body<P<'setCut'>>({ update: (_c, parts, p) => write(parts, { ...read(parts), cut: p.a && p.b ? { a: p.a, b: p.b } : null }) }),
  'section.setProps': body<P<'setProps'>>({ update: (_c, parts, p0) => {
    // part v2 (acceptance-5 B): "mode: elevation" (older histories) never replaces the section – it adds the elevation
    const cur = read(parts);
    // part v2: `mode` / `direction` of older histories replay through the same rule as the v1 → v2 migration
    const legacy = p0.mode !== undefined || (p0.direction !== undefined && p0.viewAs === undefined) ? applyLegacyView(cur, p0) : {};
    const { mode: _m, ...p } = p0;
    const set = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));
    return write(parts, SectionPart.parse({ ...cur, ...set, ...legacy, mode: 'section', elevations: [...new Set(p.elevations ?? cur.elevations)], foundation: { ...cur.foundation, ...(p.foundation ?? {}) }, roofLayers: { ...cur.roofLayers, ...(p.roofLayers ?? {}) } }));
  } }),
  'section.addNote': body<P<'addNote'>>({ update: (_c, parts, p) => { const s = read(parts); let i = s.notes.length + 1; while (s.notes.some(n => n.id === `n${i}`)) i++; return write(parts, { ...s, notes: [...s.notes, { id: `n${i}`, at: p.at, text: p.text }] }); } }),
  'section.removeNote': body<P<'removeNote'>>({ update: (_c, parts, p) => { const s = read(parts); if (!s.notes.some(n => n.id === p.id)) throw new Error(`Brak opisu ${p.id}`); return write(parts, { ...s, notes: s.notes.filter(n => n.id !== p.id) }); } }),
};
bodies.install(impl);
