// Interior finishes beyond tiles (owner priority, R2 addendum): one catalogue of band kinds → hatch, legend label and
// group; per-band areas; the finishes schedule (zestawienie wykończeń: floor / walls / ceiling per room with product,
// colour code, build-up and quantities). FinishLayout@1 band kinds are tiles/boards/paint/plaster/panel/none; the
// kinds of FinishLayout 1.1 (wallpaper, slats, carpet, stone, ceiling systems, skirting, cornices, coves…) are read as
// plain strings so new kinds render with a sensible default before this table knows them.
import type { SurfaceFinish } from '../../contracts/r2';
import { bbox, polygonArea } from './build';
import type { HatchId, P } from './types';

export interface FinishKind { hatch: HatchId; label: { pl: string; en: string }; linear?: boolean }
export const FINISH_KINDS: Record<string, FinishKind> = {
  tiles: { hatch: 'f-tiles', label: { pl: 'płytki', en: 'tiles' } },
  paint: { hatch: 'f-paint', label: { pl: 'malowanie', en: 'paint' } },
  plaster: { hatch: 'f-plaster', label: { pl: 'tynk dekoracyjny', en: 'decorative plaster' } },
  wallpaper: { hatch: 'f-wallpaper', label: { pl: 'tapeta', en: 'wallpaper' } },
  panel: { hatch: 'f-panel', label: { pl: 'panele', en: 'panels' } },
  panels: { hatch: 'f-panel', label: { pl: 'panele', en: 'panels' } },
  slats: { hatch: 'f-slats', label: { pl: 'lamele', en: 'slats' } },
  boards: { hatch: 'f-boards', label: { pl: 'deski / panele podłogowe', en: 'boards' } },
  laminate: { hatch: 'f-boards', label: { pl: 'panele podłogowe', en: 'laminate' } },
  carpet: { hatch: 'f-carpet', label: { pl: 'wykładzina', en: 'carpet' } },
  stone: { hatch: 'f-stone', label: { pl: 'kamień', en: 'stone' } },
  ceiling: { hatch: 'f-ceiling', label: { pl: 'sufit podwieszany', en: 'suspended ceiling' } },
  'ceiling-system': { hatch: 'f-ceiling', label: { pl: 'sufit systemowy', en: 'ceiling system' } },
  gypsum: { hatch: 'f-paint', label: { pl: 'płyta g-k malowana', en: 'plasterboard, painted' } },
  cove: { hatch: 'f-cove', label: { pl: 'fasada / koryto LED', en: 'cove' } },
  cornice: { hatch: 'f-cove', label: { pl: 'gzyms / listwa sufitowa', en: 'cornice' }, linear: true },
  skirting: { hatch: 'f-cove', label: { pl: 'listwa przypodłogowa', en: 'skirting' }, linear: true },
  none: { hatch: 'none', label: { pl: 'bez wykończenia', en: 'no finish' } },
};
export const finishKind = (k: string | undefined): FinishKind => FINISH_KINDS[k ?? 'none'] ?? { hatch: 'f-other', label: { pl: k ?? '—', en: k ?? '—' } };

type Band = Omit<SurfaceFinish['bands'][number], 'kind'> & { kind: string; colour?: string; color?: string; buildUp?: string | string[]; outline?: P[]; height_mm?: number; direction?: 'u' | 'v'; label?: string };
export type FinishBand = Band;

/** Group of a surface by its URN fragment (S1 → walls, F → floor, C → ceiling, reveals → walls). */
export function surfaceGroup(urn: string): 'floor' | 'walls' | 'ceiling' {
  const f = (urn.split('#').pop() ?? urn).split('.').slice(1).join('.');
  if (f === 'F' || /^F\d*$/.test(f)) return 'floor';
  if (f === 'C' || /^C\d*$/.test(f)) return 'ceiling';
  return 'walls';
}

/** Net area (m²) of a band on a surface: the outline ∩ band height range (walls) or the band outline / whole surface. */
export function bandArea(f: SurfaceFinish, band: Band): number {
  const ob = bbox(f.outline as P[]);
  const hole = (f.holes ?? []).map(h => bbox(h as P[]));
  if (band.outline && band.outline.length >= 3) return Math.abs(polygonArea(band.outline)) / 1e6;
  const group = surfaceGroup(f.surface);
  if (group !== 'walls') {
    const net = Math.abs(polygonArea(f.outline as P[])) - (f.holes ?? []).reduce((a, h) => a + Math.abs(polygonArea(h as P[])), 0);
    return Math.max(0, net) / 1e6;
  }
  const lo = Math.max(ob[1], band.from_mm), hi = Math.min(ob[3], band.to_mm);
  if (hi <= lo) return 0;
  let a = (ob[2] - ob[0]) * (hi - lo);
  for (const h of hole) a -= Math.max(0, h[2] - h[0]) * Math.max(0, Math.min(hi, h[3]) - Math.max(lo, h[1]));
  return Math.max(0, a) / 1e6;
}

export interface ProductInfo { name: string; sku?: string; colour?: string; finish?: string; thickness_mm?: number; nominal?: string }
export interface FinishRow { room: string; group: 'floor' | 'walls' | 'ceiling'; kind: string; product: string; productName: string; colour: string; buildUp: string; area_m2: number; length_m?: number; surfaces: string[]; status: string }

/** Finishes schedule rows: per room × group × (kind, product), areas summed over the surfaces. `roomOf` names the room
 *  (a room URN → "R07 Bathroom"); without it the room is the id in the URN. */
export function finishSchedule(finishes: SurfaceFinish[], product: (id: string) => ProductInfo | undefined, option?: string, roomOf?: (urn: string) => string): FinishRow[] {
  const rows = new Map<string, FinishRow>();
  const order = { floor: 0, walls: 1, ceiling: 2 } as const;
  for (const f of finishes) {
    if (option && (f.option ?? 'A') !== option) continue;
    const group = surfaceGroup(f.surface), room = roomOf ? roomOf(f.room) : (f.room.split('#').pop() ?? f.room);
    for (const b of f.bands as Band[]) {
      if (b.kind === 'none') continue;
      const pid = b.product ?? '';
      const key = `${room}|${group}|${b.kind}|${pid}`;
      const p = pid ? product(pid) : undefined;
      const r = rows.get(key) ?? { room, group, kind: b.kind, product: pid, productName: p?.name ?? (pid || '—'), colour: b.colour ?? b.color ?? p?.colour ?? p?.finish ?? '—',
        buildUp: Array.isArray(b.buildUp) ? b.buildUp.join(' + ') : b.buildUp ?? (p?.thickness_mm ? `${p.thickness_mm} mm` : '—'), area_m2: 0, surfaces: [], status: f.status };
      if (finishKind(b.kind).linear) r.length_m = (r.length_m ?? 0) + (bbox(f.outline as P[])[2] - bbox(f.outline as P[])[0]) / 1000;
      else r.area_m2 += bandArea(f, b);
      const s = f.surface.split('.').pop()!;
      if (!r.surfaces.includes(s)) r.surfaces.push(s);
      if (f.status === 'assumed' || f.status === 'to_verify') r.status = f.status;
      rows.set(key, r);
    }
  }
  return [...rows.values()].sort((a, b) => a.room.localeCompare(b.room) || order[a.group] - order[b.group] || a.kind.localeCompare(b.kind)).map(r => ({ ...r, area_m2: Math.round(r.area_m2 * 100) / 100, ...(r.length_m ? { length_m: Math.round(r.length_m * 100) / 100 } : {}) }));
}

/** Legend entries for the band kinds present. */
export function finishLegend(kinds: Iterable<string>, l: 'pl' | 'en' = 'pl'): { hatch: HatchId; label: string }[] {
  const seen = new Set<string>();
  const out: { hatch: HatchId; label: string }[] = [];
  for (const k of kinds) { const fk = finishKind(k); if (k === 'none' || seen.has(fk.hatch + fk.label.pl)) continue; seen.add(fk.hatch + fk.label.pl); out.push({ hatch: fk.hatch, label: fk.label[l] }); }
  return out;
}
