// Render commands: shots (camera, resolution, options), the rendered image of a shot, the published shot.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import { outputShot } from './compute';
import { AiImage, ImageRef, NOTES, RENDER, RenderPart, Shot, type AiImage as AiImageT, type ImageRef as ImageRefT, type Shot as ShotT } from './model';

const part = (parts: Readonly<Parts>): RenderPart => RenderPart.parse(readPart<RenderPart>(parts, RENDER) ?? {});
const put = (parts: Readonly<Parts>, p: RenderPart): Parts => withPart(parts, RENDER, p);
const Id = z.string().min(1).max(64).regex(/^[\p{L}\p{N}_.-]+$/u);

/** The published image is about to disappear (shot removed or its image invalidated): keep it published. */
function keepIfDropped(m: RenderPart, old: ShotT | undefined, stillHasImage: boolean): RenderPart['kept'] {
  if (!old?.image || stillHasImage) return m.kept;
  const current = outputShot(m);
  return current?.id === old.id ? { name: old.name, image: old.image } : m.kept;
}

type ShotIn = Omit<ShotT, 'image' | 'ai' | 'options' | 'tier'> & { options?: Record<string, string>; tier?: 'desktop' | 'phone' };
export const putShot = defineCommand<ShotIn>({
  type: 'render.putShot',
  schema: Shot.omit({ image: true, ai: true }).extend({ options: z.record(z.string()).optional(), tier: z.enum(['desktop', 'phone']).optional() }) as unknown as z.ZodType<ShotIn>,
  update: (_ctx, parts, p) => {
    const m = part(parts), old = m.shots.find(s => s.id === p.id);
    // a different camera, size or option invalidates the old image
    const same = old && old.camera === p.camera && old.width === p.width && old.height === p.height && JSON.stringify(old.options) === JSON.stringify(p.options ?? {}) && old.tier === (p.tier ?? 'desktop');
    const shot: ShotT = { id: p.id, name: p.name, camera: p.camera, width: p.width, height: p.height, options: p.options ?? {}, tier: p.tier ?? 'desktop', ...(same && old?.image ? { image: old.image } : {}), ...(same && old?.ai ? { ai: old.ai } : {}) };
    const shots = old ? m.shots.map(s => (s.id === p.id ? shot : s)) : [...m.shots, shot];
    return put(parts, { ...m, shots, kept: keepIfDropped(m, old, !!shot.image) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Ujęcie „${p.name}”: ${p.width}×${p.height}` : `Shot “${p.name}”: ${p.width}×${p.height}`),
  examples: () => [{ id: 'S1', name: 'Łazienka od drzwi', camera: 'V1', width: 1920, height: 1080, options: { 'c-tiles': 'B' } }, { id: 'S2', name: 'Pion', camera: 'V1', width: 1080, height: 1920 }],
});

export const removeShot = defineCommand<{ id: string }>({
  type: 'render.removeShot',
  schema: z.object({ id: Id }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.shots.some(s => s.id === p.id)) throw new Error(`render.removeShot: no shot ${p.id}`);
    const old = m.shots.find(s => s.id === p.id);
    return put(parts, { shots: m.shots.filter(s => s.id !== p.id), published: m.published === p.id ? null : m.published, kept: keepIfDropped(m, old, false) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń ujęcie ${p.id}` : `Remove shot ${p.id}`),
  examples: parts => { const r = RenderPart.safeParse(parts[RENDER]); return r.success ? r.data.shots.slice(0, 2).map(s => ({ id: s.id })) : []; },
});

export const setImage = defineCommand<{ shot: string; image: ImageRefT; publish?: boolean }>({
  type: 'render.setImage',
  schema: z.object({ shot: Id, image: ImageRef, publish: z.boolean().optional() }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.shots.some(s => s.id === p.shot)) throw new Error(`render.setImage: no shot ${p.shot}`);
    return put(parts, { shots: m.shots.map(s => (s.id === p.shot ? { ...s, image: p.image } : s)), published: p.publish ? p.shot : m.published, kept: p.publish ? null : m.kept });
  },
  touches: p => [p.shot],
  describe: (p, l) => (l === 'pl' ? `Obraz ujęcia ${p.shot} (${p.image.width_px}×${p.image.height_px})` : `Image of shot ${p.shot} (${p.image.width_px}×${p.image.height_px})`),
  examples: parts => {
    const r = RenderPart.safeParse(parts[RENDER]);
    return r.success ? r.data.shots.slice(0, 1).map(s => ({ shot: s.id, image: { blob: `blobs/demo/render-${s.id}.png`, sha256: 'a'.repeat(64), width_px: s.width, height_px: s.height, at: '2026-12-01T10:00:00Z', camera: s.name }, publish: true })) : [];
  },
});

export const setAiImage = defineCommand<{ shot: string; ai: AiImageT | null }>({
  type: 'render.setAiImage',
  schema: z.object({ shot: Id, ai: AiImage.nullable() }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.shots.some(s => s.id === p.shot)) throw new Error(`render.setAiImage: no shot ${p.shot}`);
    return put(parts, { ...m, shots: m.shots.map(s => { if (s.id !== p.shot) return s; const { ai: _old, ...rest } = s; return p.ai ? { ...rest, ai: p.ai } : rest; }) });
  },
  touches: p => [p.shot],
  describe: (p, l) => (p.ai ? (l === 'pl' ? `Obraz AI ujęcia ${p.shot}` : `AI image of shot ${p.shot}`) : l === 'pl' ? `Usuń obraz AI ujęcia ${p.shot}` : `Remove the AI image of shot ${p.shot}`),
  examples: parts => {
    const r = RenderPart.safeParse(parts[RENDER]);
    return r.success ? r.data.shots.slice(0, 1).map(s => ({ shot: s.id, ai: { blob: `blobs/demo/ai-${s.id}.png`, width_px: s.width, height_px: s.height, at: '2026-12-10T10:00:00Z', provider: 'fal.ai flux-pro/v1/canny', style: 'scandinavian', prompt: 'Photo-real Scandinavian room' } })) : [];
  },
});

export const publish = defineCommand<{ shot: string | null }>({
  type: 'render.publish',
  schema: z.object({ shot: Id.nullable() }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (p.shot !== null && !m.shots.find(s => s.id === p.shot)?.image) throw new Error(`render.publish: shot ${p.shot} has no image`);
    return put(parts, { ...m, published: p.shot, kept: p.shot ? null : m.kept });
  },
  describe: (p, l) => (p.shot ? (l === 'pl' ? `Opublikuj obraz ujęcia ${p.shot}` : `Publish the image of shot ${p.shot}`) : l === 'pl' ? 'Bez publikowanego obrazu' : 'No published image'),
  examples: parts => { const r = RenderPart.safeParse(parts[RENDER]); return r.success ? [...r.data.shots.filter(s => s.image).slice(0, 1).map(s => ({ shot: s.id })), { shot: null }] : [{ shot: null }]; },
});

export const setNotes = defineCommand<{ notes: string }>({
  type: 'render.setNotes',
  schema: z.object({ notes: z.string().max(20000) }),
  update: (_ctx, parts, p) => withPart(parts, NOTES, { notes: p.notes }),
  describe: { pl: 'Notatki', en: 'Notes' },
  examples: () => [{ notes: 'Ujęcia dla tablicy decyzji.' }],
});

export const commands = [putShot, removeShot, setImage, setAiImage, publish, setNotes];
