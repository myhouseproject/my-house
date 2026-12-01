// Render outputs: `image` (Image@1) = the published shot's image, else the image kept from an earlier publication,
// else the newest rendered one. Nothing rendered yet → no payload (undefined: "nothing published", never a
// placeholder picture; engine-side handling requested from F – INTERFACE_REQUESTS R2 – E-R9).
import type { OutputDef, Parts } from '../../sdk';
import { readPart } from '../../sdk';
import { RENDER, RenderPart, type Shot } from './model';

/** The shot whose image is the output (published, else – when nothing is kept – the newest rendered). */
export function outputShot(m: RenderPart): Shot | undefined {
  const pub = m.shots.find(s => s.id === m.published && s.image);
  if (pub || m.kept) return pub;
  return [...m.shots].filter(s => s.image).sort((a, b) => (a.image!.at < b.image!.at ? 1 : a.image!.at > b.image!.at ? -1 : a.id.localeCompare(b.id)))[0];
}

export function imageOf(parts: Parts) {
  const r = RenderPart.safeParse(readPart<RenderPart>(parts, RENDER) ?? {});
  const m: RenderPart = r.success ? r.data : { shots: [], published: null, kept: null };
  const out = outputShot(m);
  const shot = out ?? (m.kept ? { name: m.kept.name, image: m.kept.image } : undefined);
  if (!shot?.image) return undefined;
  const im = shot.image;
  return { blob: im.blob, mime: 'image/png', width_px: im.width_px, height_px: im.height_px, ...(im.sha256 ? { sha256: im.sha256 } : {}), caption: `${shot.name}${im.camera && im.camera !== shot.name ? ` (${im.camera})` : ''}`, status: 'project' as const };
}

export const outputs: Record<string, OutputDef> = {
  image: { dependsOn: { parts: [RENDER] }, compute: (_c, parts) => imageOf(parts) },
};
