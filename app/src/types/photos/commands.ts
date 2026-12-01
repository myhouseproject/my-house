import { z } from 'zod';
import { defineCommand, readPart, withPart, type Parts } from '../../sdk';
import { Annotation, PHOTOS, Photo, PhotosPart, nextAnnotationId, nextPhotoId } from './model';

const part = (parts: Readonly<Parts>): PhotosPart => PhotosPart.parse(readPart<PhotosPart>(parts, PHOTOS));
const put = (parts: Readonly<Parts>, p: PhotosPart) => withPart(parts, PHOTOS, p);
const edit = (parts: Readonly<Parts>, id: string, fn: (p: Photo) => Photo) => {
  const ps = part(parts);
  if (!ps.photos.some(p => p.id === id)) throw new Error(`Brak zdjęcia ${id}`);
  return put(parts, { photos: ps.photos.map(p => (p.id === id ? Photo.parse(fn(p)) : p)) });
};
const drop = <T extends object>(o: T, ...keys: (keyof T)[]): T => { const c = { ...o }; for (const k of keys) delete c[k]; return c; };
const first = (parts: Readonly<Parts>) => part(parts).photos.slice(0, 1);
const Pt = z.tuple([z.number().finite(), z.number().finite()]);
const NewPhoto = Photo.omit({ id: true }).extend({ id: Photo.shape.id.optional() });

export const addPhotos = defineCommand<{ photos: z.input<typeof NewPhoto>[] }>({
  type: 'photos.add',
  schema: z.object({ photos: z.array(NewPhoto).min(1).max(200) }) as never,
  update: (ctx, parts, p) => {
    let cur = part(parts);
    for (const raw of p.photos) {
      if (cur.photos.some(x => x.sha256 === raw.sha256)) continue;            // same bytes already in the gallery
      const id = raw.id && !cur.photos.some(x => x.id === raw.id) ? raw.id : nextPhotoId(cur);
      cur = { photos: [...cur.photos, Photo.parse({ ...raw, id, takenAt: raw.takenAt ?? ctx.at.slice(0, 19) })] };
    }
    return put(parts, cur);
  },
  describe: (p, l) => (l === 'pl' ? `Dodaj zdjęcia (${p.photos.length})` : `Add photos (${p.photos.length})`),
  examples: () => [{ photos: [{ path: 'blobs/demo/zdjecie-3.jpg', name: 'zdjecie-3.jpg', mime: 'image/jpeg', size: 1000, sha256: 'a'.repeat(64), takenAt: '2026-02-10T12:00:00' }] }],
  fuzz: (_parts, rng) => { const n = rng.int(1, 9999); const h = n.toString(16).padStart(4, '0').repeat(16); return [{ photos: [{ path: `blobs/fuzz/${n}.jpg`, name: `IMG_${n}.jpg`, mime: 'image/jpeg', size: n, sha256: h }] }]; },
});

export const removePhoto = defineCommand<{ id: string }>({
  type: 'photos.remove',
  schema: z.object({ id: z.string() }),
  update: (_ctx, parts, { id }) => { const ps = part(parts); if (!ps.photos.some(p => p.id === id)) throw new Error(`Brak zdjęcia ${id}`); return put(parts, { photos: ps.photos.filter(p => p.id !== id) }); },
  describe: (p, l) => (l === 'pl' ? `Usuń zdjęcie ${p.id}` : `Remove photo ${p.id}`),
  examples: parts => part(parts).photos.slice(-1).map(p => ({ id: p.id })),
});

export const setCaption = defineCommand<{ id: string; caption: string; tags?: string[]; kind?: 'photo' | 'scan' }>({
  type: 'photos.describe',
  schema: z.object({ id: z.string(), caption: z.string().max(1000), tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(), kind: z.enum(['photo', 'scan']).optional() }),
  update: (_ctx, parts, p) => edit(parts, p.id, x => ({ ...(p.caption.trim() ? { ...x, caption: p.caption.trim() } : drop(x, 'caption')), ...(p.tags ? { tags: [...new Set(p.tags)] } : {}), ...(p.kind ? { kind: p.kind } : {}) })),
  describe: (p, l) => (l === 'pl' ? `Opis zdjęcia ${p.id}` : `Photo caption ${p.id}`),
  examples: parts => first(parts).map(p => ({ id: p.id, caption: 'Ściana S2 przed tynkowaniem', tags: ['R07'] })),
});

/** Where the photo was taken (pin on the plan, project mm) and the camera direction; `pin: null` removes it. */
export const setPin = defineCommand<{ id: string; pin: [number, number] | null; level?: string; heading_deg?: number | null }>({
  type: 'photos.setPin',
  schema: z.object({ id: z.string(), pin: Pt.nullable(), level: z.string().optional(), heading_deg: z.number().finite().nullable().optional() }),
  update: (_ctx, parts, p) => edit(parts, p.id, x => {
    if (!p.pin) return drop(x, 'pin', 'heading_deg', 'level');
    const h = p.heading_deg === null ? undefined : p.heading_deg ?? x.heading_deg;
    const base = drop(x, 'heading_deg');
    return { ...base, pin: [Math.round(p.pin[0]), Math.round(p.pin[1])] as [number, number], ...(p.level ? { level: p.level } : {}), ...(h !== undefined ? { heading_deg: ((Math.round(h) % 360) + 360) % 360 } : {}) };
  }),
  describe: (p, l) => (p.pin ? (l === 'pl' ? `Pinezka zdjęcia ${p.id} na rzucie` : `Pin photo ${p.id} on the plan`) : l === 'pl' ? `Usuń pinezkę ${p.id}` : `Unpin ${p.id}`),
  examples: parts => first(parts).map(p => ({ id: p.id, pin: [2500, 1800] as [number, number], level: 'L0', heading_deg: 90 })),
});

/** Link (or unlink) elements the photo shows. */
export const linkElements = defineCommand<{ id: string; add?: string[]; remove?: string[] }>({
  type: 'photos.link',
  schema: z.object({ id: z.string(), add: z.array(z.string().min(1)).optional(), remove: z.array(z.string().min(1)).optional() }),
  update: (_ctx, parts, p) => edit(parts, p.id, x => ({ ...x, elements: [...new Set([...x.elements.filter(e => !p.remove?.includes(e)), ...(p.add ?? [])])].sort() })),
  touches: p => [...(p.add ?? []), ...(p.remove ?? [])],
  describe: (p, l) => (l === 'pl' ? `Powiąż zdjęcie ${p.id}: +${p.add?.length ?? 0} −${p.remove?.length ?? 0}` : `Link photo ${p.id}: +${p.add?.length ?? 0} −${p.remove?.length ?? 0}`),
  examples: parts => first(parts).map(p => ({ id: p.id, add: ['demo/plan-l0#R01'] })),
});

export const addAnnotation = defineCommand<{ id: string; annotation: Omit<z.input<typeof Annotation>, 'id'> }>({
  type: 'photos.annotate',
  schema: z.object({ id: z.string(), annotation: Annotation.omit({ id: true }) }) as never,
  update: (_ctx, parts, p) => edit(parts, p.id, x => {
    const a = Annotation.parse({ ...p.annotation, id: nextAnnotationId(x) });
    if ((a.kind === 'arrow' || a.kind === 'measure' || a.kind === 'circle') && !a.b) throw new Error('Ta adnotacja potrzebuje dwóch punktów');
    if (a.kind === 'text' && !a.text?.trim()) throw new Error('Pusty tekst');
    return { ...x, annotations: [...x.annotations, a] };
  }),
  describe: (p, l) => (l === 'pl' ? `Adnotacja na zdjęciu ${p.id}` : `Annotation on photo ${p.id}`),
  examples: parts => first(parts).map(p => ({ id: p.id, annotation: { kind: 'measure' as const, a: [0.2, 0.5] as [number, number], b: [0.8, 0.5] as [number, number], value_mm: 2650, status: 'measured' as const } })),
});

export const removeAnnotation = defineCommand<{ id: string; annotation: string }>({
  type: 'photos.removeAnnotation',
  schema: z.object({ id: z.string(), annotation: z.string() }),
  update: (_ctx, parts, p) => edit(parts, p.id, x => { if (!x.annotations.some(a => a.id === p.annotation)) throw new Error(`Brak adnotacji ${p.annotation}`); return { ...x, annotations: x.annotations.filter(a => a.id !== p.annotation) }; }),
  describe: (p, l) => (l === 'pl' ? `Usuń adnotację ${p.annotation}` : `Remove annotation ${p.annotation}`),
  examples: parts => part(parts).photos.filter(p => p.annotations.length).slice(0, 1).map(p => ({ id: p.id, annotation: p.annotations[0].id })),
});

export const commands = [addPhotos, removePhoto, setCaption, setPin, linkElements, addAnnotation, removeAnnotation];
