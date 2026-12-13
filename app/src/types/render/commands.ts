// Render commands: shots (camera, resolution, options), the rendered image of a shot, the published shot.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, lazyCommandBodies, readPart, withPart } from '../../sdk';
import { outputShot } from './compute';
import { AiImage, ImageRef, RENDER, RenderPart, Shot, type AiImage as AiImageT, type ImageRef as ImageRefT, type Shot as ShotT } from './model';

// Boot budget: the bodies (update) are a lazy chunk, commands.impl.ts; the editor imports it statically.
export const bodies = lazyCommandBodies('Render commands', () => import('./commands.impl'));

export const part = (parts: Readonly<Parts>): RenderPart => RenderPart.parse(readPart<RenderPart>(parts, RENDER) ?? {});
export const put = (parts: Readonly<Parts>, p: RenderPart): Parts => withPart(parts, RENDER, p);
export const Id = z.string().min(1).max(64).regex(/^[\p{L}\p{N}_.-]+$/u);

/** The published image is about to disappear (shot removed or its image invalidated): keep it published. */
export function keepIfDropped(m: RenderPart, old: ShotT | undefined, stillHasImage: boolean): RenderPart['kept'] {
  if (!old?.image || stillHasImage) return m.kept;
  const current = outputShot(m);
  return current?.id === old.id ? { name: old.name, image: old.image } : m.kept;
}

type ShotIn = Omit<ShotT, 'image' | 'ai' | 'options' | 'tier'> & { options?: Record<string, string>; tier?: 'desktop' | 'phone' };
export const putShot = defineCommand<ShotIn>({
  type: 'render.putShot',
  schema: Shot.omit({ image: true, ai: true }).extend({ options: z.record(z.string()).optional(), tier: z.enum(['desktop', 'phone']).optional() }) as unknown as z.ZodType<ShotIn>,
  apply: bodies.apply('render.putShot'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Ujęcie „${p.name}”: ${p.width}×${p.height}` : `Shot “${p.name}”: ${p.width}×${p.height}`),
  examples: () => [{ id: 'S1', name: 'Łazienka od drzwi', camera: 'V1', width: 1920, height: 1080, options: { 'c-tiles': 'B' } }, { id: 'S2', name: 'Pion', camera: 'V1', width: 1080, height: 1920 }],
});

export const removeShot = defineCommand<{ id: string }>({
  type: 'render.removeShot',
  schema: z.object({ id: Id }),
  apply: bodies.apply('render.removeShot'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń ujęcie ${p.id}` : `Remove shot ${p.id}`),
  examples: parts => { const r = RenderPart.safeParse(parts[RENDER]); return r.success ? r.data.shots.slice(0, 2).map(s => ({ id: s.id })) : []; },
});

export const setImage = defineCommand<{ shot: string; image: ImageRefT; publish?: boolean }>({
  type: 'render.setImage',
  schema: z.object({ shot: Id, image: ImageRef, publish: z.boolean().optional() }),
  apply: bodies.apply('render.setImage'),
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
  apply: bodies.apply('render.setAiImage'),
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
  apply: bodies.apply('render.publish'),
  describe: (p, l) => (p.shot ? (l === 'pl' ? `Opublikuj obraz ujęcia ${p.shot}` : `Publish the image of shot ${p.shot}`) : l === 'pl' ? 'Bez publikowanego obrazu' : 'No published image'),
  examples: parts => { const r = RenderPart.safeParse(parts[RENDER]); return r.success ? [...r.data.shots.filter(s => s.image).slice(0, 1).map(s => ({ shot: s.id })), { shot: null }] : [{ shot: null }]; },
});

export const setNotes = defineCommand<{ notes: string }>({
  type: 'render.setNotes',
  schema: z.object({ notes: z.string().max(20000) }),
  apply: bodies.apply('render.setNotes'),
  describe: { pl: 'Notatki', en: 'Notes' },
  examples: () => [{ notes: 'Ujęcia dla tablicy decyzji.' }],
});

export const commands = [putShot, removeShot, setImage, setAiImage, publish, setNotes];
