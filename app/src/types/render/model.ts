// Render (E30-F01-S02 + R2 Render component): still images of the 3D scene from saved cameras. render.yaml keeps
// the shots (camera id, resolution, option per group) and the last rendered image of each (blob path, size, hash);
// one shot is published on the `image` output (Image@1). Rendering happens in the editor (WebGL, desktop tier).
import { z } from 'zod';

export const RENDER = 'render.yaml';
export const NOTES = 'notes.yaml';
export const ICON = 'M3 7h4l2-3h6l2 3h4v12H3zM12 10l1.5 3 3 .5-2.2 2 .6 3-2.9-1.5-2.9 1.5.6-3-2.2-2 3-.5z';

const Id = z.string().min(1).max(64).regex(/^[\p{L}\p{N}_.-]+$/u, 'id: letters, digits, _ . -');
export const ImageRef = z.object({
  blob: z.string().min(1).max(500), sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  width_px: z.number().int().min(16).max(8192), height_px: z.number().int().min(16).max(8192),
  at: z.string().min(1).max(40),                         // ISO time the image was rendered
  camera: z.string().max(80).optional(),                  // camera name at render time (caption)
});
export type ImageRef = z.infer<typeof ImageRef>;
/** An AI image made from the shot's picture (room planner feature 10): the provider redraws the render photo-like
 *  in a style, keeping its edges. Kept beside the render, never published as the design: it is not to scale. */
export const AiImage = z.object({
  blob: z.string().min(1).max(500),
  width_px: z.number().int().min(16).max(8192), height_px: z.number().int().min(16).max(8192),
  at: z.string().min(1).max(40),
  provider: z.string().min(1).max(80),                    // e.g. fal.ai flux-pro/v1/canny
  style: z.string().max(40).optional(),
  prompt: z.string().max(2000),
});
export type AiImage = z.infer<typeof AiImage>;
export const Shot = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  camera: z.string().min(1).max(64),                      // SceneCamera id (a saved view of the building model)
  width: z.number().int().min(16).max(8192),
  height: z.number().int().min(16).max(8192),
  options: z.record(z.string()).default({}),              // option group → option (default: the camera's / active)
  tier: z.enum(['desktop', 'phone']).default('desktop'),
  image: ImageRef.optional(),
  ai: AiImage.optional(),
});
export type Shot = z.infer<typeof Shot>;
export const RenderPart = z.object({
  shots: z.array(Shot).max(200).default([]),
  published: Id.nullable().default(null),                 // shot whose image is the `image` output (null = newest)
  // what is published stays published: when the published image is dropped (shot removed, camera/size changed) it
  // is kept here until another image is published
  kept: z.object({ name: z.string().min(1).max(80), image: ImageRef }).nullable().default(null),
});
export type RenderPart = z.infer<typeof RenderPart>;
export const emptyRender = (): RenderPart => ({ shots: [], published: null, kept: null });

