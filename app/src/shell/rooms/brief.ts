// "Describe your room" (room planner feature 5): a short brief becomes a DESIGN DRAFT – plain facts in our own schema
// (shape, sizes, style, items by wall, a kitchen layout), never a picture. The draft is checked with zod, shown as a
// list, and built by the same commands as an inspiration room (one changeset, one undo, not locked).
// Two writers fill the same draft: the offline parser below (Polish and English keywords, always available) and the
// AI brief (assistantAi.ts, the owner's own key). Pure: no runtime, no React.
import { z } from 'zod';
import { STYLES } from '../../kernel/interiors/styles';
import type { RoomKindId } from './kinds';
import type { Inspiration, ItemDef, RunDef, Sizes, UnitT } from './inspirations';
import { defaultSpec, validateSpec, wallsOf, type RoomSpec } from './shapes';

/** Catalogue items a draft may name (the generic Furniture catalogue). */
export const DRAFT_ITEMS = ['bed-160', 'bed-90', 'bedside', 'wardrobe', 'builtin-wardrobe', 'sofa', 'table', 'desk', 'tv', 'builtin-tv-wall',
  'builtin-bookcase', 'shelf', 'picture', 'builtin-pantry', 'builtin-hall', 'slat-panel', 'tall-unit'] as const;
const FIT = new Set(['builtin-wardrobe', 'builtin-tv-wall', 'builtin-bookcase', 'builtin-pantry', 'builtin-hall', 'slat-panel']);
const STYLE_IDS = STYLES.map(s => s.id) as [string, ...string[]];

export const DraftSchema = z.object({
  shape: z.enum(['rect', 'L', 'U', 'T', 'cut']).default('rect'),
  /** Interior size in mm. */
  width: z.number().int().min(800).max(20000).optional(),
  length: z.number().int().min(800).max(20000).optional(),
  ceiling: z.number().int().min(1800).max(8000).optional(),
  style: z.enum(STYLE_IDS).optional(),
  /** Furniture by catalogue key; wall = 0 for wall A, clockwise. Left out: placed on a free wall. */
  items: z.array(z.object({ item: z.enum(DRAFT_ITEMS), wall: z.number().int().min(0).max(11).optional() })).max(24).default([]),
  /** Kitchens: how many walls the units run along. */
  kitchen: z.enum(['one-wall', 'two-wall', 'L']).optional(),
  /** Words that were not understood, shown to the person. */
  notes: z.array(z.string().max(200)).max(20).default([]),
});
export type Draft = z.infer<typeof DraftSchema>;

// ---------- offline parser ----------
const has = (s: string, ...re: RegExp[]) => re.some(r => r.test(s));
const num = (v: string) => Number(v.replace(',', '.'));
/** A number in a brief → mm: up to 20 is metres, up to 2000 is centimetres, more is millimetres. */
const toMm = (v: number, unit?: string) => Math.round(unit === 'mm' ? v : unit === 'cm' ? v * 10 : unit === 'm' ? v * 1000 : v <= 20 ? v * 1000 : v <= 2000 ? v * 10 : v);

const STYLE_WORDS: [string, RegExp][] = [
  ['scandinavian', /skandynaw|scandi|nordic|nordyck/], ['japandi', /japandi/], ['industrial', /industrial|loft/],
  ['classic', /klasycz|classic|tradycyj|traditional/], ['boho', /boho|bohem/], ['modern', /nowoczes|modern|minimal/],
];
const ITEM_WORDS: [Draft['items'][number]['item'], RegExp, number?][] = [
  ['builtin-wardrobe', /szaf\S* wn[eę]k|zabudow\S* szaf|szaf\S* w zabudow|built-?in wardrobe|fitted wardrobe/],
  ['wardrobe', /szaf(a|ę|y|ą)?\b(?! ?wn)|wardrobe/],
  ['bed-90', /(łóżk|lozk)\S* (pojedyncz|90)|single bed|bed 90/],
  ['bed-160', /(łóżk|lozk|bed\b|double bed|łoże)/],
  ['bedside', /szafk\S* nocn|stolik\S* nocn|bedside|nightstand/, 2],
  ['sofa', /sof|kanap|couch/], ['table', /\bst[oó]ł\b|\bsto(łem|łu|lem|lu)\b|dining table|(?<!(bedside|night|coffee|dressing|side|tv|kitchen) )\btable\b/],
  ['desk', /biurk|desk/], ['builtin-tv-wall', /ścian\S* (tv|telewiz)|scian\S* tv|tv wall|media wall/],
  ['tv', /\btv\b|telewiz/], ['builtin-bookcase', /rega[lł]|bookcase|bookshel/], ['shelf', /p[oó][lł]k|shelf|shelves/],
  ['picture', /obraz|plakat|picture|poster|artwork/], ['builtin-pantry', /spi[zż]ar|pantry/], ['slat-panel', /lamel|slat/],
];

/** Offline brief → draft. `kind` = the room type being designed (decides defaults when the brief names no items). */
export function parseBrief(text: string, kind?: RoomKindId): Draft {
  const s = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `;
  const d: Draft = { shape: 'rect', items: [], notes: [] };
  // the room size: the first "A x B" that is not a bed or mattress size (160x200 is how beds are written)
  const BED = /^(80|90|100|120|140|160|180|200)$/;
  const m = [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\s*(?:x|×|\*|na|by)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?/g)]
    .find(x => !(BED.test(x[1]) && /^(190|200|210)$/.test(x[3]) && x[4] !== 'm'));
  // a unit belongs to its own number; a unit only after the second number counts for the first too ("4 x 3,5 m")
  if (m) { d.width = toMm(num(m[1]), m[2] ?? (m[4] === 'm' ? 'm' : undefined)); d.length = toMm(num(m[3]), m[4] ?? m[2]); }
  const h = s.match(/(?:wysoko\S*|sufit\S*|height|ceiling)\D{0,12}(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?/);
  if (h) d.ceiling = toMm(num(h[1]), h[2]);
  if (has(s, /\bl[- ]?(shape|kształt)|kształcie l\b|w kształcie litery l|\bna l\b|\bl-?shaped/)) { d.shape = 'L'; if (kind === 'kitchen') d.kitchen = 'L'; }
  else if (has(s, /\bu[- ]?(shape|kształt)|kształcie u\b|\bu-?shaped/)) d.shape = 'U';
  if (kind === 'kitchen' && !d.kitchen) d.kitchen = has(s, /dwóch ścian|dwie ściany|dwurz|two[- ]wall|galley|naprzeciw/) ? 'two-wall' : has(s, /narożn|corner|\bl\b/) ? 'L' : 'one-wall';
  if (kind === 'kitchen' && d.kitchen === 'L') d.shape = 'rect';   // an L kitchen is a run layout, the room stays a rectangle
  d.style = STYLE_WORDS.find(([, re]) => re.test(s))?.[0];
  for (const [item, re, n = 1] of ITEM_WORDS) {
    if (!re.test(s)) continue;
    if (item === 'wardrobe' && d.items.some(x => x.item === 'builtin-wardrobe')) continue;
    if (item === 'bed-160' && d.items.some(x => x.item === 'bed-90')) continue;
    if (item === 'tv' && d.items.some(x => x.item === 'builtin-tv-wall')) continue;
    for (let i = 0; i < n; i++) d.items.push({ item });
  }
  if (d.items.some(x => x.item === 'bedside') && !d.items.some(x => x.item.startsWith('bed-'))) d.items.unshift({ item: 'bed-160' });
  if (!d.items.length && kind !== 'kitchen') d.items = (DEFAULT_SET[kind ?? ''] ?? []).map(item => ({ item }));
  if (!m) d.notes.push('room.brief.noSize');
  // numbers out of range (often half-typed, "400 x 35") are dropped with a note, never thrown while typing
  for (const f of ['width', 'length', 'ceiling'] as const) {
    if (d[f] !== undefined && !DraftSchema.shape[f].safeParse(d[f]).success) { delete d[f]; if (!d.notes.includes('room.brief.badSize')) d.notes.push('room.brief.badSize'); }
  }
  const ok = DraftSchema.safeParse(d);
  return ok.success ? ok.data : { shape: 'rect', items: [], notes: ['room.brief.badSize'] };
}
const DEFAULT_SET: Record<string, Draft['items'][number]['item'][]> = {
  bedroom: ['bed-160', 'bedside', 'bedside', 'wardrobe'], guest: ['bed-160', 'bedside', 'wardrobe'], living: ['sofa', 'tv', 'picture'],
  dining: ['table', 'picture'], kids: ['bed-90', 'desk', 'shelf'], office: ['desk', 'builtin-bookcase'], wardrobe: ['builtin-wardrobe'],
};

// ---------- draft → buildable room (the same shape as an inspiration, not locked) ----------
/** Kitchen units by priority (the first ones matter most); laid out in ORDER along a run. */
const KITCHEN_BASE: [UnitT, number][] = [['fridge', 600], ['sink', 800], ['hob', 600], ['dishwasher', 600], ['drawers', 600], ['oven', 600], ['base', 600], ['drawers', 600]];
const REQUIRED = new Set<UnitT>(['fridge', 'sink', 'hob']);
const ORDER: UnitT[] = ['fridge', 'oven', 'base', 'sink', 'dishwasher', 'drawers', 'hob'];

/** Where the draft's items and runs go. Free walls (no door, no window) first, longest first; a bed's bedside tables
 *  stand either side of it; built-ins fill a free wall; tables stand in the middle. Items that fit no wall are left
 *  out and named in `skipped`. */
export function draftRoom(draft: Draft, o: { name: string; kind?: RoomKindId; size: [number, number]; sizes: Sizes }): { room: Inspiration; spec: RoomSpec; skipped: string[] } {
  const size: [number, number] = [draft.width ?? o.size[0], draft.length ?? o.size[1]];
  let spec = defaultSpec(o.name, draft.shape, size, draft.ceiling ?? 2600);
  if (Object.keys(validateSpec(spec)).length) spec = defaultSpec(o.name, 'rect', size, draft.ceiling ?? 2600);
  const walls = wallsOf(spec).map((w, i) => ({ i, len: w.length, door: spec.door?.wall === i, win: spec.window?.wall === i }));
  const order = [...walls.filter(w => !w.door && !w.win).sort((a, b) => b.len - a.len), ...walls.filter(w => w.win && !w.door), ...walls.filter(w => w.door)];
  const free = new Map(walls.map(w => [w.i, w.len - 200]));       // room left on each wall (corners kept clear)
  const skipped: string[] = [];
  const w = (k: string) => o.sizes[`generic:${k}`]?.w ?? 600;
  const take = (need: number, pref?: number, whole = false) => {
    const tries = pref !== undefined ? [walls[pref], ...order] : order;
    for (const x of tries) { if (!x) continue; const left = free.get(x.i)!; if (whole ? left === x.len - 200 && !x.door && !x.win : left >= need) { free.set(x.i, whole ? 0 : left - need); return x.i; } }
    return undefined;
  };
  const items: ItemDef[] = [];
  const runs: RunDef[] = [];
  if (o.kind === 'kitchen') {
    const n = draft.kitchen === 'one-wall' ? 1 : 2, n0 = walls.length;
    const used: number[] = [];
    for (let r = 0; r < n; r++) {
      const near = (i: number) => (i - used[0] + n0) % n0;
      const ok = (c: typeof walls[number]) => !used.includes(c.i) && !c.door && (!used.length || (draft.kitchen === 'L' ? near(c.i) === 1 || near(c.i) === n0 - 1 : near(c.i) === Math.floor(n0 / 2)));
      const x = order.find(c => ok(c) && !c.win) ?? order.find(ok) ?? order.find(c => !used.includes(c.i) && !c.door && !c.win); if (!x) break;
      used.push(x.i);
    }
    // units by priority into the runs (alternating while both have room), then each run in working order
    // in an L the corner square stays free (650 on each leg): a unit there would sit blind behind the other leg
    // (usability round 4: the corner check flags its door)
    const room = used.map(i => walls[i].len - 100 - (draft.kitchen === 'L' && used.length > 1 ? 650 : 0));
    const picked: [UnitT, number][][] = used.map(() => []);
    let k = 0;
    for (const u of KITCHEN_BASE) {
      const tries = used.map((_, j) => (k + j) % used.length);
      const j = tries.find(j => picked[j].reduce((s, [, w]) => s + w, 0) + u[1] <= room[j]);
      if (j === undefined) { if (REQUIRED.has(u[0])) skipped.push(u[0]); continue; }
      picked[j].push(u); k = j + 1;
    }
    used.forEach((wall, j) => {
      const base = picked[j].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
      if (!base.length) return;
      const total = base.reduce((s, [, w]) => s + w, 0), len = walls[wall].len;
      // an L: the two runs meet in the corner they share; the second starts clear of the first one's depth
      let start: number | undefined;
      if (draft.kitchen === 'L' && used.length > 1) {
        const other = used[1 - j], next = (wall + 1) % n0 === other;
        start = next ? Math.max(0, len - total - 650) : 650;
      }
      // no wall units on a window wall (the window stays clear; base units run under it)
      const upper: [UnitT, number][] = walls[wall].win ? [] : base.map(([t, wd]) => [t === 'hob' ? 'hood' : t === 'fridge' || t === 'oven' ? 'filler' : 'wall', wd] as [UnitT, number]);
      runs.push({ wall, base, upper, ...(start !== undefined ? { start } : {}) });
    });
  } else {
    const list = draft.items.slice();
    const bed = list.find(x => x.item.startsWith('bed-'));
    // built-ins first (they want a whole free wall), then the bed, then the rest
    list.sort((a, b) => Number(FIT.has(b.item)) - Number(FIT.has(a.item)) || Number(b === bed) - Number(a === bed));
    // each wall gets a row of blocks (the bed with its bedside tables is one block), centred on the wall with a gap
    const rows = new Map<number, { key: string; width: number; bed?: boolean }[]>();
    let bedWall: number | undefined, bedsides = 0;
    const reserve = new Map<number, { start: number; end: number }>();
    /** Whatever stands on a wall reaches into the room by its depth (a bed by its length): the two neighbouring walls
     *  keep that much clear at the shared corner, so nothing there blocks or is blocked. Conservative on purpose. */
    const keepCorners = (wall: number, key: string) => {
      const D = (o.sizes[key]?.d ?? 600) + GAP, n0 = walls.length;
      for (const [a, end] of [[(wall + 1) % n0, false], [(wall + n0 - 1) % n0, true]] as const) {
        const r = reserve.get(a) ?? { start: 0, end: 0 }, was = end ? r.end : r.start;
        if (D <= was) continue;
        reserve.set(a, end ? { ...r, end: D } : { ...r, start: D });
        free.set(a, Math.max(0, free.get(a)! - (D - was)));
      }
    };
    const GAP = 100;
    for (const it of list) {
      const key = `generic:${it.item}`;
      if (!o.sizes[key]) { skipped.push(it.item); continue; }
      if (it.item === 'table') { items.push({ key, centre: true }); continue; }
      if (it.item === 'bedside') { if (bedWall === undefined || bedsides > 1) skipped.push(it.item); else bedsides++; continue; }
      if (FIT.has(it.item)) { const wall = take(0, it.wall, true); if (wall === undefined) skipped.push(it.item); else { items.push({ key, wall, fit: true }); keepCorners(wall, key); } continue; }
      const width = w(it.item) + (it === bed ? 2 * w('bedside') + 50 : 0);
      const wall = take(width + GAP, it.wall);
      if (wall === undefined) { skipped.push(it.item); continue; }
      if (it === bed) bedWall = wall;
      keepCorners(wall, key);
      rows.set(wall, [...(rows.get(wall) ?? []), { key, width, bed: it === bed }]);
    }
    for (const [wall, row] of rows) {
      const total = row.reduce((t, b) => t + b.width, 0) + GAP * (row.length - 1);
      const r = reserve.get(wall) ?? { start: 0, end: 0 }, len = walls[wall].len;
      let at = (r.start + len - r.end) / 2 - len / 2 - total / 2;   // centred on the part of the wall that is left
      for (const b of row) {
        const off = Math.round(at + b.width / 2);
        items.push({ key: b.key, wall, ...(off ? { off } : {}) });
        if (b.bed) for (let i = 0; i < bedsides; i++) items.push({ key: 'generic:bedside', wall, off: off + (i ? 1 : -1) * Math.round(w(bed!.item) / 2 + w('bedside') / 2 + 25) });
        at += b.width + GAP;
      }
    }
  }
  const room: Inspiration = { id: 'brief', kind: o.kind ?? 'bedroom', name: { pl: o.name, en: o.name }, lead: { pl: '', en: '' }, style: draft.style,
    shape: spec.shape, size, ceiling: spec.ceiling, door: spec.door ?? undefined, window: spec.window ?? undefined, ...(o.kind === 'kitchen' ? { runs } : { items }) };
  return { room, spec, skipped };
}

/** The draft as lines for the preview ("A 4.0 × 3.5 m room, Scandinavian; bed 160 on wall A …"). Keys + values for i18n. */
export function draftLines(room: Inspiration, spec: RoomSpec): { key: string; vars: Record<string, string | number> }[] {
  const L = (i: number) => String.fromCharCode(65 + i);
  const m = (v: number) => (v / 1000).toFixed(2).replace(/0$/, '');
  const out: { key: string; vars: Record<string, string | number> }[] = [{ key: 'room.brief.lineRoom', vars: { w: m(spec.width), l: m(spec.length), h: m(spec.ceiling), shape: spec.shape } }];
  if (room.style) out.push({ key: 'room.brief.lineStyle', vars: { style: room.style } });
  for (const it of room.items ?? []) out.push({ key: it.centre ? 'room.brief.lineCentre' : it.fit ? 'room.brief.lineFit' : 'room.brief.lineItem', vars: { item: it.key, wall: L(it.wall ?? 0) } });
  for (const r of room.runs ?? []) out.push({ key: 'room.brief.lineRun', vars: { wall: L(r.wall), n: r.base.length, m: m(r.base.reduce((s, [, w]) => s + w, 0)) } });
  return out;
}
