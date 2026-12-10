// AI photo-real image of a render (room planner feature 10). The render's own picture is sent to an image model with
// edge control (the model finds the edges itself and keeps them), so walls, openings and furniture stay where the
// design has them; only light and materials change. The prompt comes from the chosen style (its palette and
// materials) and the person's own words. Provider: fal.ai FLUX.1 [pro] Canny over HTTPS with the OWNER'S OWN key,
// kept only in this browser (localStorage) – never in the project, a bundle or a share link. Without a key the editor
// offers the prompt and an outline picture to use in any image tool by hand. Editor-only (lazy).
import { STYLES, styleById } from '../../kernel/interiors/styles';

const KEY = 'myhouse.ai.falKey';
export const AI_PROVIDER = 'fal.ai flux-pro/v1/canny';
const ENDPOINT = 'https://fal.run/fal-ai/flux-pro/v1/canny';
export const falKey = (): string => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
export const setFalKey = (k: string) => { try { if (k.trim()) localStorage.setItem(KEY, k.trim()); else localStorage.removeItem(KEY); } catch { /* storage off */ } };
export const AI_STYLES = STYLES.map(s => ({ id: s.id, name: s.name }));

/** The prompt: a photo-real interior in the style, with its materials, keeping the layout. */
export function aiPrompt(styleId: string, extra: string): string {
  const st = styleById(styleId);
  const parts = [
    `Photo-real interior photograph, ${st ? st.name.en : 'contemporary'} style`,
    st ? `${st.lead.en.toLowerCase()}` : '',
    'natural daylight, soft shadows, realistic materials and textures, architectural photography, 24 mm lens',
    'keep every wall, window, door and piece of furniture exactly where it is',
    extra.trim(),
  ];
  return parts.filter(Boolean).join('; ').slice(0, 1800);
}

/** Size sent to the provider: the picture's aspect, about one megapixel, multiples of 16 (price is per megapixel). */
export function aiSize(w: number, h: number): { width: number; height: number } {
  const k = Math.sqrt(1_000_000 / (w * h)), r = (v: number) => Math.max(256, Math.round((v * k) / 16) * 16);
  return { width: r(w), height: r(h) };
}

const toDataUrl = (b: Blob) => new Promise<string>((ok, bad) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => bad(f.error); f.readAsDataURL(b); });

/** Picture → AI image (PNG blob). Throws a readable message. */
export async function aiRender(picture: Blob, o: { prompt: string; width: number; height: number; key?: string; signal?: AbortSignal }): Promise<{ blob: Blob; width: number; height: number }> {
  const key = o.key ?? falKey();
  if (!key) throw new Error('aiNoKey');
  const size = aiSize(o.width, o.height);
  const res = await fetch(ENDPOINT, {
    method: 'POST', signal: o.signal,
    headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: o.prompt, control_image_url: await toDataUrl(picture), image_size: size, num_images: 1, output_format: 'png', sync_mode: true, safety_tolerance: '2' }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}${res.status === 401 || res.status === 403 ? ' (key not accepted)' : ''}`);
  const j = await res.json() as { images?: { url?: string; width?: number; height?: number }[] };
  const url = j.images?.[0]?.url;
  if (!url) throw new Error('no image in the answer');
  const blob = await (await fetch(url)).blob();
  return { blob, width: j.images![0].width ?? size.width, height: j.images![0].height ?? size.height };
}

/** An outline picture (edges of the render, black on white) for using the picture in another tool by hand. */
export async function outlineOf(picture: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(picture);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0);
  const src = g.getImageData(0, 0, c.width, c.height), out = g.createImageData(c.width, c.height);
  const W = c.width, H = c.height, lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = 0.299 * src.data[i * 4] + 0.587 * src.data[i * 4 + 1] + 0.114 * src.data[i * 4 + 2];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, L = (dx: number, dy: number) => lum[Math.min(H - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))];
    const gx = L(1, -1) + 2 * L(1, 0) + L(1, 1) - L(-1, -1) - 2 * L(-1, 0) - L(-1, 1);
    const gy = L(-1, 1) + 2 * L(0, 1) + L(1, 1) - L(-1, -1) - 2 * L(0, -1) - L(1, -1);
    const v = Math.hypot(gx, gy) > 80 ? 0 : 255;
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255;
  }
  g.putImageData(out, 0, 0); bmp.close();
  return new Promise((ok, bad) => c.toBlob(b => (b ? ok(b) : bad(new Error('outline failed'))), 'image/png'));
}
