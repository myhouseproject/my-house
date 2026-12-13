import { z } from 'zod';
import { defineCommand, lazyCommandBodies, readPart, withPart, type Parts } from '../../sdk';
import { Annotation, PHOTOS, Photo, PhotosPart } from './model';

// Boot budget: the bodies (update) are a lazy chunk, commands.impl.ts; the editor imports it statically.
export const bodies = lazyCommandBodies('Photos commands', () => import('./commands.impl'));

export const part = (parts: Readonly<Parts>): PhotosPart => PhotosPart.parse(readPart<PhotosPart>(parts, PHOTOS));
export const put = (parts: Readonly<Parts>, p: PhotosPart) => withPart(parts, PHOTOS, p);
export const edit = (parts: Readonly<Parts>, id: string, fn: (p: Photo) => Photo) => {
  const ps = part(parts);
  if (!ps.photos.some(p => p.id === id)) throw new Error(`Brak zdjęcia ${id}`);
  return put(parts, { photos: ps.photos.map(p => (p.id === id ? Photo.parse(fn(p)) : p)) });
};
export const drop = <T extends object>(o: T, ...keys: (keyof T)[]): T => { const c = { ...o }; for (const k of keys) delete c[k]; return c; };
export const first = (parts: Readonly<Parts>) => part(parts).photos.slice(0, 1);
export const Pt = z.tuple([z.number().finite(), z.number().finite()]);
export const NewPhoto = Photo.omit({ id: true }).extend({ id: Photo.shape.id.optional() });

export const addPhotos = defineCommand<{ photos: z.input<typeof NewPhoto>[] }>({
  type: 'photos.add',
  schema: z.object({ photos: z.array(NewPhoto).min(1).max(200) }) as never,
  apply: bodies.apply('photos.add'),
  describe: (p, l) => (l === 'pl' ? `Dodaj zdjęcia (${p.photos.length})` : `Add photos (${p.photos.length})`),
  examples: () => [{ photos: [{ path: 'blobs/demo/zdjecie-3.jpg', name: 'zdjecie-3.jpg', mime: 'image/jpeg', size: 1000, sha256: 'a'.repeat(64), takenAt: '2026-02-10T12:00:00' }] }],
  fuzz: (_parts, rng) => { const n = rng.int(1, 9999); const h = n.toString(16).padStart(4, '0').repeat(16); return [{ photos: [{ path: `blobs/fuzz/${n}.jpg`, name: `IMG_${n}.jpg`, mime: 'image/jpeg', size: n, sha256: h }] }]; },
});

export const removePhoto = defineCommand<{ id: string }>({
  type: 'photos.remove',
  schema: z.object({ id: z.string() }),
  apply: bodies.apply('photos.remove'),
  describe: (p, l) => (l === 'pl' ? `Usuń zdjęcie ${p.id}` : `Remove photo ${p.id}`),
  examples: parts => part(parts).photos.slice(-1).map(p => ({ id: p.id })),
});

export const setCaption = defineCommand<{ id: string; caption: string; tags?: string[]; kind?: 'photo' | 'scan' }>({
  type: 'photos.describe',
  schema: z.object({ id: z.string(), caption: z.string().max(1000), tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(), kind: z.enum(['photo', 'scan']).optional() }),
  apply: bodies.apply('photos.describe'),
  describe: (p, l) => (l === 'pl' ? `Opis zdjęcia ${p.id}` : `Photo caption ${p.id}`),
  examples: parts => first(parts).map(p => ({ id: p.id, caption: 'Ściana S2 przed tynkowaniem', tags: ['R07'] })),
});

/** Where the photo was taken (pin on the plan, project mm) and the camera direction; `pin: null` removes it. */
export const setPin = defineCommand<{ id: string; pin: [number, number] | null; level?: string; heading_deg?: number | null }>({
  type: 'photos.setPin',
  schema: z.object({ id: z.string(), pin: Pt.nullable(), level: z.string().optional(), heading_deg: z.number().finite().nullable().optional() }),
  apply: bodies.apply('photos.setPin'),
  describe: (p, l) => (p.pin ? (l === 'pl' ? `Pinezka zdjęcia ${p.id} na rzucie` : `Pin photo ${p.id} on the plan`) : l === 'pl' ? `Usuń pinezkę ${p.id}` : `Unpin ${p.id}`),
  examples: parts => first(parts).map(p => ({ id: p.id, pin: [2500, 1800] as [number, number], level: 'L0', heading_deg: 90 })),
});

/** Link (or unlink) elements the photo shows. */
export const linkElements = defineCommand<{ id: string; add?: string[]; remove?: string[] }>({
  type: 'photos.link',
  schema: z.object({ id: z.string(), add: z.array(z.string().min(1)).optional(), remove: z.array(z.string().min(1)).optional() }),
  apply: bodies.apply('photos.link'),
  touches: p => [...(p.add ?? []), ...(p.remove ?? [])],
  describe: (p, l) => (l === 'pl' ? `Powiąż zdjęcie ${p.id}: +${p.add?.length ?? 0} −${p.remove?.length ?? 0}` : `Link photo ${p.id}: +${p.add?.length ?? 0} −${p.remove?.length ?? 0}`),
  examples: parts => first(parts).map(p => ({ id: p.id, add: ['demo/plan-l0#R01'] })),
});

export const addAnnotation = defineCommand<{ id: string; annotation: Omit<z.input<typeof Annotation>, 'id'> }>({
  type: 'photos.annotate',
  schema: z.object({ id: z.string(), annotation: Annotation.omit({ id: true }) }) as never,
  apply: bodies.apply('photos.annotate'),
  describe: (p, l) => (l === 'pl' ? `Adnotacja na zdjęciu ${p.id}` : `Annotation on photo ${p.id}`),
  examples: parts => first(parts).map(p => ({ id: p.id, annotation: { kind: 'measure' as const, a: [0.2, 0.5] as [number, number], b: [0.8, 0.5] as [number, number], value_mm: 2650, status: 'measured' as const } })),
});

export const removeAnnotation = defineCommand<{ id: string; annotation: string }>({
  type: 'photos.removeAnnotation',
  schema: z.object({ id: z.string(), annotation: z.string() }),
  apply: bodies.apply('photos.removeAnnotation'),
  describe: (p, l) => (l === 'pl' ? `Usuń adnotację ${p.annotation}` : `Remove annotation ${p.annotation}`),
  examples: parts => part(parts).photos.filter(p => p.annotations.length).slice(0, 1).map(p => ({ id: p.id, annotation: p.annotations[0].id })),
});

export const commands = [addPhotos, removePhoto, setCaption, setPin, linkElements, addAnnotation, removeAnnotation];
