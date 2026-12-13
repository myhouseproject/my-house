// Render commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body, withPart } from '../../sdk';
import { NOTES, type Shot as ShotT } from './model';
import { bodies, keepIfDropped, part, put } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'render.putShot': body<P<'putShot'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), old = m.shots.find(s => s.id === p.id);
    // a different camera, size or option invalidates the old image
    const same = old && old.camera === p.camera && old.width === p.width && old.height === p.height && JSON.stringify(old.options) === JSON.stringify(p.options ?? {}) && old.tier === (p.tier ?? 'desktop');
    const shot: ShotT = { id: p.id, name: p.name, camera: p.camera, width: p.width, height: p.height, options: p.options ?? {}, tier: p.tier ?? 'desktop', ...(same && old?.image ? { image: old.image } : {}), ...(same && old?.ai ? { ai: old.ai } : {}) };
    const shots = old ? m.shots.map(s => (s.id === p.id ? shot : s)) : [...m.shots, shot];
    return put(parts, { ...m, shots, kept: keepIfDropped(m, old, !!shot.image) });
  } }),
  'render.removeShot': body<P<'removeShot'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.shots.some(s => s.id === p.id)) throw new Error(`render.removeShot: no shot ${p.id}`);
    const old = m.shots.find(s => s.id === p.id);
    return put(parts, { shots: m.shots.filter(s => s.id !== p.id), published: m.published === p.id ? null : m.published, kept: keepIfDropped(m, old, false) });
  } }),
  'render.setImage': body<P<'setImage'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.shots.some(s => s.id === p.shot)) throw new Error(`render.setImage: no shot ${p.shot}`);
    return put(parts, { shots: m.shots.map(s => (s.id === p.shot ? { ...s, image: p.image } : s)), published: p.publish ? p.shot : m.published, kept: p.publish ? null : m.kept });
  } }),
  'render.setAiImage': body<P<'setAiImage'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.shots.some(s => s.id === p.shot)) throw new Error(`render.setAiImage: no shot ${p.shot}`);
    return put(parts, { ...m, shots: m.shots.map(s => { if (s.id !== p.shot) return s; const { ai: _old, ...rest } = s; return p.ai ? { ...rest, ai: p.ai } : rest; }) });
  } }),
  'render.publish': body<P<'publish'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    if (p.shot !== null && !m.shots.find(s => s.id === p.shot)?.image) throw new Error(`render.publish: shot ${p.shot} has no image`);
    return put(parts, { ...m, published: p.shot, kept: p.shot ? null : m.kept });
  } }),
  'render.setNotes': body<P<'setNotes'>>({ update: (_ctx, parts, p) => withPart(parts, NOTES, { notes: p.notes }) }),
};
bodies.install(impl);
