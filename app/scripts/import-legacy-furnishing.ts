// E20-F01-S06 – re-create the legacy furnished rooms (Python generators bathroom_geometry.py,
// bedroom_geometry.py, small_bathroom_geometry.py and the interior blocks of modules/06_interior/model.yaml) as
// Furniture & fixtures type instances, so the Python interior generators can be archived (one engine remains).
//
//   npx vite-node scripts/import-legacy-furnishing.ts -- <legacy-root> --out <file.json> [--flip-y] [--offset x,y]
//                                                         [--rooms <RoomSet.json>] [--component <id>]
//
// Reads (never writes) the PRIVATE legacy tree and writes ONE file OUTSIDE the repository: a JSON object
// { "furnishing.yaml": <FurnishingPart>, "report": {...} } – the part can be loaded into a Furniture component
// (furnishing.importItems with its items + products). The script refuses an --out path inside the repo.
// Nothing from the legacy tree is ever committed; the repository holds code only (AGENTS.md rule 1).
//
// Mapping
//   • modules/06_interior/model.yaml  project.layers.blocks[]  {id, room, bbox_mm, role}  (project frame)
//   • extracts/bathroom.yaml          blocks[] / fixtures{} with bbox_mm  in its local `frame`
//   • extracts/small-bathroom.yaml, extracts/bedroom.yaml  elements[] with boxes_mm / bounds_mm in `frame`;
//     finish elements (finish: true, roles wall/floor/ceiling…) are skipped – they belong to Cladding.
//   Each object → one free-standing item (centre, rotation 0, mounting height = bbox bottom, size = bbox) with a
//   project product `legacy:<slug>` (category from role keywords). Wall-mounted when the depth is below 150 mm, or the
//   bottom is above 300 mm with a depth up to 800 mm. Room id = `R<nn>` from the legacy room number (or --rooms mapping by number).
//   generator_recipe.<x>_parts (e.g. the ART-wall picture) replace their block; finish parts are skipped.
//   config/decisions.yaml affected_ids (and parts' decision_id) are reported per item, so D-CEILING / D-ART-* can be compared with the
//   new checks (which detect them without a hand-written register entry).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { type CatalogItem, type Category, FurnishingPart, type Item } from '../src/types/furnishing/model';

type V3 = [number, number, number];
type Box = [V3, V3];
interface Frame { origin_mm: number[]; x_axis: number[]; y_axis: number[]; z_axis: number[] }
interface Found { id: string; room: number; role: string; box: Box; source: string }

const args = process.argv.slice(2).filter(a => a !== '--');
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const VALUED = new Set(['--out', '--offset', '--rooms', '--component']);
const root = args.find((a, i) => !a.startsWith('--') && !VALUED.has(args[i - 1] ?? ''));
const out = opt('--out');
if (!root || !out) { console.error('usage: import-legacy-furnishing.ts <legacy-root> --out <file.json> [--flip-y] [--offset x,y] [--rooms RoomSet.json]'); process.exit(2); }
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outAbs = resolve(out);
if (!relative(repo, outAbs).startsWith('..') && !relative(repo, outAbs).startsWith(sep)) { console.error(`refusing to write inside the repository (${outAbs}) – house data stays outside`); process.exit(2); }
const flipY = args.includes('--flip-y');
const offset = (opt('--offset') ?? '0,0').split(',').map(Number) as [number, number];
const roomMap = new Map<number, string>();
if (opt('--rooms')) for (const r of (JSON.parse(readFileSync(resolve(opt('--rooms')!), 'utf8')) as { rooms: { number: number; id?: string; urn: string }[] }).rooms) roomMap.set(r.number, r.id ?? r.urn.split('#').pop()!);

const load = (p: string) => (existsSync(p) ? yaml.load(readFileSync(p, 'utf8')) as Record<string, unknown> : undefined);
const isBox = (b: unknown): b is Box => Array.isArray(b) && b.length === 2 && b.every(v => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number'));
const union = (bs: Box[]): Box => [[0, 1, 2].map(i => Math.min(...bs.map(b => Math.min(b[0][i], b[1][i])))) as V3, [0, 1, 2].map(i => Math.max(...bs.map(b => Math.max(b[0][i], b[1][i])))) as V3];
function toWorld(b: Box, f?: Frame): Box {
  if (!f) return b;
  const p = (v: V3): V3 => [0, 1, 2].map(i => f.origin_mm[i] + v[0] * f.x_axis[i] + v[1] * f.y_axis[i] + v[2] * f.z_axis[i]) as V3;
  const corners: V3[] = [];
  for (const x of [b[0][0], b[1][0]]) for (const y of [b[0][1], b[1][1]]) for (const z of [b[0][2], b[1][2]]) corners.push(p([x, y, z]));
  return union(corners.map(c => [c, c] as Box));
}
const FINISH_ROLE = /ceiling|floor|wall|sufit|posadz|ścian|okładz|finish|trim|lamel|panel ścienny|grout/i;

const found: Found[] = [];
const model = load(join(root, 'modules/06_interior/model.yaml'));
const blocks = ((model?.project as { layers?: { blocks?: { id: string; room: number; bbox_mm: Box; role?: string }[] } } | undefined)?.layers?.blocks) ?? [];
for (const b of blocks) if (isBox(b.bbox_mm)) found.push({ id: b.id, room: b.room, role: b.role ?? '', box: b.bbox_mm, source: 'model.yaml#project.layers.blocks' });

// generator_recipe.<x>_parts: the parts the legacy generator builds a block from (e.g. the picture of the ART wall,
// which carries decision_id D-ART-DR11). Finish parts (concrete, slats…) belong to Cladding and are skipped; a block
// whose footprint holds imported parts is replaced by them.
const FINISH_PART = /beton|concrete|lamel|slat|okładz|tynk|farb|paint|panel ścienny/i;
const decisionOf = new Map<string, string>();
const recipe = (model?.generator_recipe as Record<string, unknown> | undefined) ?? {};
const inXY = (p: [number, number], b: Box, pad = 100) => p[0] >= Math.min(b[0][0], b[1][0]) - pad && p[0] <= Math.max(b[0][0], b[1][0]) + pad && p[1] >= Math.min(b[0][1], b[1][1]) - pad && p[1] <= Math.max(b[0][1], b[1][1]) + pad;
const superseded = new Set<string>();
for (const [key, list] of Object.entries(recipe)) {
  if (!key.endsWith('_parts') || !Array.isArray(list)) continue;
  type Part = { name?: string; bbox_mm?: unknown; role?: string; decision_id?: string };
  const units = (list as Part[]).filter((x): x is Part & { name: string; bbox_mm: Box } => !!x?.name && isBox(x.bbox_mm) && !FINISH_PART.test(`${x.role ?? ''} ${x.name}`));
  // parts that overlap each other are pieces of ONE object (armchair seat/back/arms): keep the block then, and import
  // only parts carrying a decision id
  const ov = (a: Box, b: Box) => [0, 1, 2].every(i => Math.min(Math.max(a[0][i], a[1][i]), Math.max(b[0][i], b[1][i])) - Math.max(Math.min(a[0][i], a[1][i]), Math.min(b[0][i], b[1][i])) > 10);
  const composite = units.some((a, i) => units.some((b, j) => j > i && ov(a.bbox_mm, b.bbox_mm)));
  for (const part of units) {
    if (composite && !part.decision_id) continue;
    const c: [number, number] = [(part.bbox_mm[0][0] + part.bbox_mm[1][0]) / 2, (part.bbox_mm[0][1] + part.bbox_mm[1][1]) / 2];
    const host = found.find(f => f.source.startsWith('model.yaml') && inXY(c, f.box));
    if (!host) continue;
    if (!composite) superseded.add(host.id);
    if (part.decision_id) decisionOf.set(part.name, part.decision_id);
    found.push({ id: part.name, room: host.room, role: part.role ?? part.name, box: part.bbox_mm, source: `model.yaml#generator_recipe.${key}` });
  }
}
for (let i = found.length - 1; i >= 0; i--) if (superseded.has(found[i].id)) found.splice(i, 1);

const extracts = (model?.includes as Record<string, string> | undefined) ?? {};
for (const key of ['bathroom', 'small_bathroom', 'bedroom']) {
  const rel = extracts[key]; if (!rel) continue;
  const d = load(join(root, 'modules/06_interior', rel)); if (!d) continue;
  const frame = d.frame as Frame | undefined;
  const roomOf = (o: Record<string, unknown>) => Number(o.room_number ?? d.room_number ?? (d.room_numbers as number[] | undefined)?.[0] ?? 0);
  const objs: Record<string, unknown>[] = [
    ...((d.blocks as Record<string, unknown>[] | undefined) ?? []),
    ...Object.values((d.fixtures as Record<string, Record<string, unknown>> | undefined) ?? {}),
    ...((d.elements as Record<string, unknown>[] | undefined) ?? []),
  ];
  const seen = new Set(found.map(f => f.id));
  for (const o of objs) {
    const id = String(o.id ?? ''); if (!id || seen.has(id)) continue;
    if (o.finish === true || FINISH_ROLE.test(String(o.role ?? ''))) continue;
    const boxes = [o.bbox_mm, o.bounds_mm, ...((o.boxes_mm as unknown[] | undefined) ?? [])].filter(isBox);
    if (!boxes.length) continue;
    seen.add(id);
    found.push({ id, room: roomOf(o), role: String(o.role ?? o.note ?? key), box: toWorld(union(boxes), frame), source: `${rel}#${id}` });
  }
}

const decisions = ((load(join(root, 'config/decisions.yaml'))?.decisions as { id: string; affected_ids?: string[] }[] | undefined) ?? []);
const CAT: [RegExp, Category][] = [[/wc|umywal|wann|prysznic|brodzik|vanity|basin|tub|shower|toilet|bidet|bath/i, 'sanitary'], [/kuch|blat|zlew|wysp|kitchen|sink|worktop|island/i, 'kitchen'], [/szaf|zabudow|regał|półk|wardrobe|tall|tower|pantry|console|konsol/i, 'storage'], [/łóż|bed/i, 'bed'], [/sofa|szezlong|fotel|pufa|krzes|stool|chair|armchair/i, 'seating'], [/stół|stolik|biurk|table|desk/i, 'table'], [/lodów|pralk|tv|fridge|washer/i, 'appliance'], [/obraz|lustr|dywan|art|mirror|picture|rug/i, 'decor']];
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'item';
const q = (v: number) => Math.round(v * 10) / 10;
const safeId = (s: string) => { const x = s.replace(/[^A-Za-z0-9_.-]+/g, '_'); return /^[A-Za-z]/.test(x) ? x : `L_${x}`; };

const items: Item[] = [], products: CatalogItem[] = [];
for (const f of found) {
  const [a, b] = f.box, w = q(Math.abs(b[0] - a[0])), dd = q(Math.abs(b[1] - a[1])), h = q(Math.abs(b[2] - a[2]));
  if (w <= 0 || dd <= 0 || h <= 0) continue;
  const cx = (a[0] + b[0]) / 2 + offset[0], cy = (flipY ? -(a[1] + b[1]) / 2 : (a[1] + b[1]) / 2) + offset[1];
  const category = CAT.find(([r]) => r.test(`${f.id} ${f.role}`))?.[1] ?? 'other';
  const z0 = q(Math.min(a[2], b[2]));
  const key = `legacy:${slug(f.id)}`;
  products.push({ key, name: { pl: f.role || f.id, en: f.role || f.id }, category, supplier: 'projekt wnętrza (legacy)', size: { w, d: dd, h }, mount: dd < 150 || (z0 > 300 && dd <= 800) ? 'wall' : 'floor', z: z0, clearance: { front: category === 'sanitary' ? 600 : 0, side: 0 }, services: [], symbol: category === 'sanitary' ? 'basin' : category === 'storage' || category === 'kitchen' ? 'cabinet' : category === 'decor' ? 'art' : 'box' });
  items.push({ id: safeId(f.id), product: key, label: f.role ? f.role.slice(0, 80) : f.id, room: roomMap.get(f.room) ?? `R${String(f.room).padStart(2, '0')}`, at: [q(cx), q(cy)], rot: 0, z: z0, status: 'project', source: `legacy:${f.source}` });
}
// selected interior items (layers.selected) are based on blocks: map decision ids through them
const basedOn = new Map<string, string[]>((((model?.project as { layers?: { selected?: { id: string; based_on?: string[] }[] } } | undefined)?.layers?.selected) ?? []).map(x => [x.id, x.based_on ?? []]));
const part = FurnishingPart.parse({ items, products, settings: { doorZone_mm: 200, swingChecks: true } });
const report = {
  legacyRoot: '(private, not recorded)', generatedBy: 'scripts/import-legacy-furnishing.ts', flipY, offset,
  counts: { found: found.length, items: part.items.length, rooms: [...new Set(part.items.map(i => i.room))].sort() },
  bySource: Object.fromEntries([...new Set(found.map(f => f.source.split('#')[0]))].map(s => [s, found.filter(f => f.source.startsWith(s)).length])),
  decisions: decisions.map(d => ({ id: d.id, items: [...new Set([...(d.affected_ids ?? []).flatMap(x => [x, ...(basedOn.get(x) ?? [])]), ...[...decisionOf].filter(([, id]) => id === d.id).map(([n]) => n)].filter(x => part.items.some(i => i.id === safeId(x))).map(safeId))] })).filter(d => d.items.length),
  next: 'Load into a Furniture & fixtures component: furnishing.importItems { items, products }. Compare the plan/3D with the legacy renders, then archive the Python generators (outside this repository) with a note.',
};
writeFileSync(outAbs, JSON.stringify({ 'furnishing.yaml': part, report }, null, 2));
console.log(`wrote ${part.items.length} items (${report.counts.rooms.join(', ')}) → ${outAbs}`);
for (const [s, n] of Object.entries(report.bySource)) console.log(`  ${n.toString().padStart(3)}  ${s}`);
if (report.decisions.length) console.log(`  decisions touching imported items: ${report.decisions.map(d => d.id).join(', ')}`);
