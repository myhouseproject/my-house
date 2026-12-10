// Source 2 – open libraries. Only providers whose content is CC0 / public domain and whose API answers browsers:
//   Poly Haven   CC0 textures (wood, tiles, stone, fabric, plaster…) with real-world size, and CC0 3D models (glTF).
//                API terms: free for any use; show "Powered by Poly Haven" where the live API is used.
//   Art Institute of Chicago  public-domain paintings (CC0 images through IIIF; metadata CC0); 60 requests/min.
// Search runs only when the user searches (no bulk harvesting); a picked item is downloaded once into the project –
// allowed, because the licence is CC0.
import type { Product } from '../model';
import { slug, uniqueId } from '../model';
import { LICENCES } from './licence';
import { guessKind } from './pageparse';

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
const get = async <T,>(f: FetchLike, url: string): Promise<T> => {
  let res: Response;
  try { res = await f(url, { mode: 'cors', credentials: 'omit' }); } catch { throw new Error('The open library did not answer (no network, or the browser blocked it).'); }
  if (!res.ok) throw new Error(`The open library answered ${res.status}.`);
  return res.json() as Promise<T>;
};

export type OpenKind = 'texture' | 'model' | 'painting';
export interface OpenHit {
  provider: 'polyhaven' | 'aic'; kind: OpenKind; id: string; name: string; thumb?: string;
  /** texture: real size of one repeat (mm); painting: w × h (mm) when the museum gives it */
  size_mm?: [number, number];
  credit: string; page: string; tags: string[];
}

// ---------- Poly Haven ----------
export const POLYHAVEN = 'https://api.polyhaven.com';
interface PhAsset { name: string; type: number; categories?: string[]; tags?: string[]; dimensions?: [number, number]; thumbnail_url?: string; authors?: Record<string, string> }

/** Search Poly Haven textures (type 1) or models (type 2) by words in the name, tags or categories. */
export async function searchPolyHaven(q: string, kind: 'texture' | 'model', f: FetchLike = (u, i) => fetch(u, i), limit = 24): Promise<OpenHit[]> {
  const all = await get<Record<string, PhAsset>>(f, `${POLYHAVEN}/assets?type=${kind === 'texture' ? 'textures' : 'models'}`);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: OpenHit[] = [];
  for (const [id, a] of Object.entries(all)) {
    const hay = [id, a.name, ...(a.tags ?? []), ...(a.categories ?? [])].join(' ').toLowerCase();
    if (words.length && !words.every(w => hay.includes(w))) continue;
    hits.push({
      provider: 'polyhaven', kind, id, name: a.name, thumb: a.thumbnail_url ?? `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?height=160`,
      ...(a.dimensions?.[0] && a.dimensions[1] ? { size_mm: [a.dimensions[0], a.dimensions[1]] as [number, number] } : {}),
      credit: `${a.name} by ${Object.keys(a.authors ?? {}).join(', ') || 'Poly Haven'} (Poly Haven, CC0)`,
      page: `https://polyhaven.com/a/${id}`, tags: [...(a.categories ?? []), ...(a.tags ?? [])].slice(0, 8),
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

interface PhFile { url: string; size?: number; include?: Record<string, { url: string }> }
type PhFiles = Record<string, Record<string, Record<string, PhFile>>>;
/** The download for a picked Poly Haven asset: texture = the 1k colour map (JPG); model = the 1k glTF and its files. */
export async function polyHavenFiles(id: string, kind: 'texture' | 'model', f: FetchLike = (u, i) => fetch(u, i)): Promise<{ url: string; include: Record<string, string> }> {
  const files = await get<PhFiles>(f, `${POLYHAVEN}/files/${encodeURIComponent(id)}`);
  const pickRes = (m: Record<string, Record<string, PhFile>> | undefined) => m?.['1k'] ?? m?.['2k'] ?? (m ? Object.values(m)[0] : undefined);
  if (kind === 'texture') {
    const key = Object.keys(files).find(k => /^diff/i.test(k) || /^col/i.test(k) || /albedo/i.test(k)) ?? Object.keys(files).find(k => !['blend', 'gltf', 'mtlx', 'fbx', 'usd'].includes(k));
    const r = pickRes(key ? files[key] : undefined);
    const file = r?.jpg ?? r?.png ?? (r ? Object.values(r)[0] : undefined);
    if (!file) throw new Error('This texture has no colour map to download.');
    return { url: file.url, include: {} };
  }
  const r = pickRes(files.gltf), file = r?.gltf;
  if (!file) throw new Error('This model has no glTF download.');
  return { url: file.url, include: Object.fromEntries(Object.entries(file.include ?? {}).map(([k, v]) => [k, v.url])) };
}

// ---------- Art Institute of Chicago ----------
export const AIC = 'https://api.artic.edu/api/v1';
export const AIC_IIIF = 'https://www.artic.edu/iiif/2';
interface AicArt { id: number; title: string; artist_title?: string | null; image_id?: string | null; date_display?: string; dimensions?: string; dimensions_detail?: { width?: number | null; height?: number | null; depth?: number | null }[] }

/** Public-domain paintings matching the words (one request per search). */
export async function searchPaintings(q: string, f: FetchLike = (u, i) => fetch(u, i), limit = 24): Promise<OpenHit[]> {
  const url = `${AIC}/artworks/search?q=${encodeURIComponent(q || 'landscape')}&query[term][is_public_domain]=true&limit=${limit}&fields=id,title,artist_title,image_id,date_display,dimensions,dimensions_detail`;
  const r = await get<{ data: AicArt[]; config?: { iiif_url?: string } }>(f, url);
  const iiif = r.config?.iiif_url ?? AIC_IIIF;
  return (r.data ?? []).filter(a => a.image_id).map(a => {
    const d = a.dimensions_detail?.find(x => x.width && x.height);
    const size = d?.width && d.height ? [Math.round(d.width * 10), Math.round(d.height * 10)] as [number, number] : paintingSize(a.dimensions);
    return {
      provider: 'aic' as const, kind: 'painting' as const, id: String(a.id), name: a.title, thumb: `${iiif}/${a.image_id}/full/200,/0/default.jpg`,
      ...(size ? { size_mm: size } : {}),
      credit: `${a.title}${a.artist_title ? `, ${a.artist_title}` : ''}${a.date_display ? ` (${a.date_display})` : ''}. Art Institute of Chicago, CC0`,
      page: `https://www.artic.edu/artworks/${a.id}`, tags: [a.artist_title ?? ''].filter(Boolean),
      image: `${iiif}/${a.image_id}/full/843,/0/default.jpg`,
    } as OpenHit & { image: string };
  });
}
/** "76.2 × 101.6 cm (30 × 40 in.)" → [w, h] mm (museums give height × width). */
export function paintingSize(dim: string | undefined): [number, number] | undefined {
  const m = /(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*cm/i.exec(dim ?? '');
  return m ? [Math.round(Number(m[2]) * 10), Math.round(Number(m[1]) * 10)] : undefined;
}

// ---------- hit → product ----------
/** A picked open-library item as a Library product (files are attached after download: `blob`). */
export function openProduct(h: OpenHit, taken: Iterable<string>, files: { image?: string; geometry?: Product['geometry'] }): Product {
  const lic = { ...LICENCES.cc0, attribution: h.credit.slice(0, 500), ...(h.provider === 'polyhaven' ? { name: 'CC0 1.0 – Powered by Poly Haven' } : {}) };
  const base = {
    id: uniqueId(slug(h.name), taken), name: h.name.slice(0, 200), prices: [], tags: h.tags.map(t => t.slice(0, 40)).slice(0, 8), status: 'project', url: h.page,
    source: { kind: 'external', provider: h.provider === 'polyhaven' ? 'Poly Haven' : 'Art Institute of Chicago', ref: h.id, url: h.page, fetchedAt: new Date().toISOString().slice(0, 10), channel: 'open', licence: lic },
  };
  if (h.kind === 'texture') {
    const cat = guessKind(`${h.name} ${h.tags.join(' ')}`).category;
    const category: Product['category'] = cat === 'tile' || cat === 'board' || cat === 'wallpaper' ? cat : /stone|marble|rock|granite/i.test(h.tags.join(' ')) ? 'stone' : 'material';
    return { ...base, category, assets: [], ...(files.image ? { texture: { blob: files.image, size_mm: h.size_mm ?? [1000, 1000] } } : {}) } as Product;
  }
  if (h.kind === 'painting') {
    const [w, hh] = h.size_mm ?? [700, 500];
    return { ...base, category: 'decor', shape: { kind: 'art', options: {} }, size_mm: { w, d: 30, h: hh }, assets: files.image ? [{ kind: 'image', blob: files.image, name: `${slug(h.name)}.jpg` }] : [] } as Product;
  }
  const g = guessKind(`${h.name} ${h.tags.join(' ')}`);
  const bb = files.geometry?.bbox_m;
  const size = bb ? { w: Math.max(1, Math.round((bb.max[0] - bb.min[0]) * 1000)), d: Math.max(1, Math.round((bb.max[2] - bb.min[2]) * 1000)), h: Math.max(1, Math.round((bb.max[1] - bb.min[1]) * 1000)) } : undefined;
  return { ...base, category: g.category ?? 'decor', ...(g.shape ? { shape: g.shape } : {}), ...(size ? { size_mm: size } : {}), assets: [], ...(files.geometry ? { geometry: files.geometry } : {}) } as Product;
}
