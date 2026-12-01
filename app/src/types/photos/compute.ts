// Photos outputs: FileSet@1 (the image files, for consumers that take files) and PhotoSet@1 (pins, direction,
// annotations, element links – the room sheet lists the photos linked to its room and surfaces).
import type { OutputDef, Parts } from '../../sdk';
import { readPart } from '../../sdk';
import { PHOTOS, PhotosPart } from './model';
import type { PhotoSet } from '../../contracts/r2b';

const part = (parts: Readonly<Parts>) => PhotosPart.parse(readPart<PhotosPart>(parts, PHOTOS));

export function photoSet(p: PhotosPart, ws: string, comp: string): PhotoSet {
  return {
    photos: p.photos.map(x => ({
      id: x.id, urn: `${ws}/${comp}#${x.id}`, blob: x.path, name: x.name, mime: x.mime, sha256: x.sha256,
      ...(x.takenAt ? { takenAt: x.takenAt } : {}), ...(x.caption ? { caption: x.caption } : {}), ...(x.level ? { level: x.level } : {}),
      ...(x.pin ? { pin: [...x.pin] as [number, number] } : {}), ...(x.heading_deg !== undefined ? { heading_deg: x.heading_deg } : {}),
      elements: [...x.elements], annotations: x.annotations.length, tags: [...x.tags],
      ...(x.annotations.some(a => a.status === 'measured') ? { status: 'measured' as const } : x.status ? { status: x.status } : {}),
    })),
  };
}

export const outputs: Record<string, OutputDef> = {
  photos: { dependsOn: { parts: [PHOTOS] }, compute: (_ctx, parts) => ({ files: part(parts).photos.map(x => ({ blob: x.path, name: x.name, mime: x.mime, size: x.size, sha256: x.sha256 })) }) },
  pins: { dependsOn: { parts: [PHOTOS] }, compute: (ctx, parts) => photoSet(part(parts), ctx.workspace, ctx.componentId) },
};

/** Room (URN) whose polygon contains a plan point – used to auto-link a pinned photo to its room. */
export function roomAt(rooms: { urn: string; polygon: [number, number][] }[], p: [number, number]): string | undefined {
  for (const r of rooms) {
    let inside = false;
    const poly = r.polygon;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return r.urn;
  }
  return undefined;
}
