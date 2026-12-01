// Render outputs: `image` (Image@1) = the published shot's image (or the newest rendered one). No image yet → the
// port reports a clear error (nothing to publish), never a placeholder picture.
import type { OutputDef, Parts } from '../../sdk';
import { readPart } from '../../sdk';
import { RENDER, RenderPart } from './model';

export function imageOf(parts: Parts) {
  const r = RenderPart.safeParse(readPart<RenderPart>(parts, RENDER) ?? {});
  const m = r.success ? r.data : { shots: [], published: null };
  const shot = m.shots.find(s => s.id === m.published && s.image) ?? [...m.shots].filter(s => s.image).sort((a, b) => (a.image!.at < b.image!.at ? 1 : -1))[0];
  if (!shot?.image) throw new Error('Brak obrazu: wyrenderuj ujęcie w edytorze Wizualizacji.');
  const im = shot.image;
  return { blob: im.blob, mime: 'image/png', width_px: im.width_px, height_px: im.height_px, ...(im.sha256 ? { sha256: im.sha256 } : {}), caption: `${shot.name}${im.camera && im.camera !== shot.name ? ` (${im.camera})` : ''}`, status: 'project' as const };
}

export const outputs: Record<string, OutputDef> = {
  image: { dependsOn: { parts: [RENDER] }, compute: (_c, parts) => imageOf(parts) },
};
