// Photos commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { Annotation, Photo, nextAnnotationId, nextPhotoId } from './model';
import { bodies, drop, edit, part, put } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'photos.add': body<P<'addPhotos'>>({ update: (ctx, parts, p) => {
    let cur = part(parts);
    for (const raw of p.photos) {
      if (cur.photos.some(x => x.sha256 === raw.sha256)) continue;            // same bytes already in the gallery
      const id = raw.id && !cur.photos.some(x => x.id === raw.id) ? raw.id : nextPhotoId(cur);
      cur = { photos: [...cur.photos, Photo.parse({ ...raw, id, takenAt: raw.takenAt ?? ctx.at.slice(0, 19) })] };
    }
    return put(parts, cur);
  } }),
  'photos.remove': body<P<'removePhoto'>>({ update: (_ctx, parts, { id }) => { const ps = part(parts); if (!ps.photos.some(p => p.id === id)) throw new Error(`Brak zdjęcia ${id}`); return put(parts, { photos: ps.photos.filter(p => p.id !== id) }); } }),
  'photos.describe': body<P<'setCaption'>>({ update: (_ctx, parts, p) => edit(parts, p.id, x => ({ ...(p.caption.trim() ? { ...x, caption: p.caption.trim() } : drop(x, 'caption')), ...(p.tags ? { tags: [...new Set(p.tags)] } : {}), ...(p.kind ? { kind: p.kind } : {}) })) }),
  'photos.setPin': body<P<'setPin'>>({ update: (_ctx, parts, p) => edit(parts, p.id, x => {
    if (!p.pin) return drop(x, 'pin', 'heading_deg', 'level');
    const h = p.heading_deg === null ? undefined : p.heading_deg ?? x.heading_deg;
    const base = drop(x, 'heading_deg');
    return { ...base, pin: [Math.round(p.pin[0]), Math.round(p.pin[1])] as [number, number], ...(p.level ? { level: p.level } : {}), ...(h !== undefined ? { heading_deg: ((Math.round(h) % 360) + 360) % 360 } : {}) };
  }) }),
  'photos.link': body<P<'linkElements'>>({ update: (_ctx, parts, p) => edit(parts, p.id, x => ({ ...x, elements: [...new Set([...x.elements.filter(e => !p.remove?.includes(e)), ...(p.add ?? [])])].sort() })) }),
  'photos.annotate': body<P<'addAnnotation'>>({ update: (_ctx, parts, p) => edit(parts, p.id, x => {
    const a = Annotation.parse({ ...p.annotation, id: nextAnnotationId(x) });
    if ((a.kind === 'arrow' || a.kind === 'measure' || a.kind === 'circle') && !a.b) throw new Error('Ta adnotacja potrzebuje dwóch punktów');
    if (a.kind === 'text' && !a.text?.trim()) throw new Error('Pusty tekst');
    return { ...x, annotations: [...x.annotations, a] };
  }) }),
  'photos.removeAnnotation': body<P<'removeAnnotation'>>({ update: (_ctx, parts, p) => edit(parts, p.id, x => { if (!x.annotations.some(a => a.id === p.annotation)) throw new Error(`Brak adnotacji ${p.annotation}`); return { ...x, annotations: x.annotations.filter(a => a.id !== p.annotation) }; }) }),
};
bodies.install(impl);
