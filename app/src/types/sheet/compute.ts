// Sheet set outputs: `pdf` (PdfDocument@1 – the issued revision, or the draft) with the review extras (sheet list,
// staleness against the issued revision, pre-flight list of assumed values), and `index` (Table@1.1 sheet list).
import type { CheckDef, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import { problemFix, readPart, weakest } from '../../sdk';
import { bbox, digestOf, numberCuts, type Drawing } from '../../sdk/drawing';
import { SCALE_PRESETS, SHEETS, SheetSetSchema, isStandardScale, sheetNo, stageOf, watermarkOf, type Revision, type SheetOutput, type SheetSetPart, type SourceSummary, type TableIn, type ViewFit } from './model';
import { planSheets, sourcesOf, surfaceLabel, tilerOption, type Locale } from './pages';
import { chooseScale, sheetArea, viewSize, viewportFits, viewportFrame } from './layout';

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Compact per-connector summaries of what the sheets show (recorded at issue, compared on every compute). */
export function summarizeSources(inputs: ResolvedInputs): Record<string, SourceSummary> {
  const out: Record<string, SourceSummary> = {};
  for (const [port, list] of Object.entries(inputs)) for (const x of list) {
    if (x.payload === undefined || x.payload === null) continue;
    const records: SourceSummary['records'] = {};
    if (port === 'finishes') {
      for (const f of (x.payload as { finishes?: import('../../contracts/r2').SurfaceFinish[] }).finishes ?? []) {
        const b = bbox(f.outline as [number, number][]);
        const cuts = numberCuts(f);
        records[`${f.surface}|${f.option ?? 'A'}`] = { digest: digestOf(f), w: r1(b[2] - b[0]), h: r1(b[3] - b[1]), pieces: f.pieces.length, cuts: cuts.length, cutSig: cuts.map(c => `${r1(c.w)}x${r1(c.h)}`).sort().join(',') };
      }
    }
    out[x.connectorId] = { digest: digestOf(x.payload), records };
  }
  return out;
}

/** Number of cut pieces that differ between two signatures (multiset difference, larger side). */
function cutDelta(a = '', b = ''): number {
  const ca = new Map<string, number>(), cb = new Map<string, number>();
  for (const k of a ? a.split(',') : []) ca.set(k, (ca.get(k) ?? 0) + 1);
  for (const k of b ? b.split(',') : []) cb.set(k, (cb.get(k) ?? 0) + 1);
  let onlyA = 0, onlyB = 0;
  for (const [k, n] of ca) onlyA += Math.max(0, n - (cb.get(k) ?? 0));
  for (const [k, n] of cb) onlyB += Math.max(0, n - (ca.get(k) ?? 0));
  return Math.max(onlyA, onlyB);
}

/** What changed upstream since the issued revision, per connector (human-readable, Polish/English). */
export function staleness(rev: Revision | undefined, now: Record<string, SourceSummary>, l: Locale = 'en'): SheetOutput['stale'] {
  if (!rev) return [];
  const out: SheetOutput['stale'] = [];
  const ids = new Set([...Object.keys(rev.sources), ...Object.keys(now)]);
  for (const id of [...ids].sort()) {
    const a = rev.sources[id], b = now[id];
    if (a && b && a.digest === b.digest) continue;
    const changes: string[] = [];
    let cuts = 0;
    if (!b) changes.push(l === 'en' ? 'source disconnected' : 'źródło odłączone');
    else if (!a) changes.push(l === 'en' ? 'new source' : 'nowe źródło');
    else {
      const keys = new Set([...Object.keys(a.records), ...Object.keys(b.records)]);
      const multi = new Set([...keys].map(k => k.split('|')[1])).size > 1;
      for (const k of [...keys].sort()) {
        const ra = a.records[k], rb = b.records[k], label = `${surfaceLabel(k.split('|')[0])}${multi ? ` [${k.split('|')[1]}]` : ''}`;
        if (ra && rb && ra.digest === rb.digest) continue;
        if (!rb) { changes.push(l === 'en' ? `${label} removed` : `${label} usunięta`); continue; }
        if (!ra) { changes.push(l === 'en' ? `${label} added` : `${label} dodana`); cuts += rb.cuts ?? 0; continue; }
        const parts: string[] = [];
        if (ra.w !== undefined && rb.w !== undefined && Math.abs(ra.w - rb.w) >= 0.1) parts.push(`${l === 'en' ? 'width' : 'szerokość'} ${ra.w} → ${rb.w} mm`);
        if (ra.h !== undefined && rb.h !== undefined && Math.abs(ra.h - rb.h) >= 0.1) parts.push(`${l === 'en' ? 'height' : 'wysokość'} ${ra.h} → ${rb.h} mm`);
        const dc = cutDelta(ra.cutSig, rb.cutSig);
        if (dc) parts.push(l === 'en' ? `${dc} cut${dc > 1 ? 's' : ''} changed` : `${dc} ${dc === 1 ? 'docinka zmieniona' : dc < 5 ? 'docinki zmienione' : 'docinek zmienionych'}`);
        cuts += dc;
        changes.push(`${label}: ${parts.length ? parts.join(', ') : l === 'en' ? 'changed' : 'zmiana'}`);
      }
      if (!changes.length) changes.push(l === 'en' ? 'changed' : 'zmiana danych');
    }
    out.push({ connector: id, changes, cuts });
  }
  return out;
}

/** Assumed / unverified values that end up on the sheets (E28-F01-S06). */
export function preflight(part: SheetSetPart, inputs: ResolvedInputs, l: Locale = 'en'): SheetOutput['preflight'] {
  const s = sourcesOf(inputs);
  const out: SheetOutput['preflight'] = [];
  const weak = (st?: string) => st === 'assumed' || st === 'to_verify';
  const planned = planSheets(part, s, l);
  const usedViews = new Map<string, string>();
  for (const sh of part.sheets) for (const v of sh.viewports) if (!usedViews.has(v.connector)) usedViews.set(v.connector, sh.id);
  for (const [c, sheet] of usedViews) {
    const d = s.views.get(c) as Drawing | undefined;
    if (!d) continue;
    for (const a of d.assumed ?? []) out.push({ urn: a.urn, label: a.label, status: a.status, sheet });
    if (weak(d.status) && !(d.assumed ?? []).length) out.push({ urn: c, label: `${d.title ?? c}: ${l === 'en' ? 'drawing contains assumed values' : 'rysunek zawiera wartości założone'}`, status: d.status!, sheet });
  }
  for (const sh of part.sheets) for (const tp of sh.tables) {
    const t = s.tables.get(tp.connector) as TableIn | undefined;
    for (const r of t?.rows ?? []) if (weak(r.status)) out.push({ urn: `${tp.connector}#${r.id}`, label: `${l === 'en' ? 'table row' : 'wiersz tabeli'} ${r.id}`, status: r.status!, sheet: sh.id });
  }
  if (part.tiler.enabled) {
    const option = tilerOption(part, s);
    for (const { f } of s.finishes) {
      if ((f.option ?? 'A') !== option) continue;
      const sheet = planned.find(p => p.surface === f.surface)?.id;
      if (!sheet) continue;
      if (weak(f.status)) out.push({ urn: f.surface, label: `${surfaceLabel(f.surface)}: ${l === 'en' ? 'surface geometry or finish decision' : 'geometria powierzchni lub decyzja o wykończeniu'}`, status: f.status, sheet });
      const ss = s.surfaces.get(f.surface);
      if (ss && weak(ss.status) && !weak(f.status)) out.push({ urn: f.surface, label: `${surfaceLabel(f.surface)}: ${l === 'en' ? 'surface dimensions' : 'wymiary powierzchni'}`, status: ss.status, sheet });
    }
  }
  const seen = new Set<string>();
  return out.filter(x => { const k = `${x.urn}|${x.label}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Every placed view: does it fit its sheet at its scale, is the scale standard, and the standard scale to use instead
 *  (the "Check before print" remarks and their one-click fixes). */
export function viewFits(part: SheetSetPart, inputs: ResolvedInputs): ViewFit[] {
  const s = sourcesOf(inputs), out: ViewFit[] = [];
  for (const sh of part.sheets) {
    const area = sheetArea(part, sh);
    for (const v of sh.viewports) {
      const d = s.views.get(v.connector);
      if (!d) continue;
      const fits = viewportFits(v, d, area), standard = isStandardScale(v.scale);
      const f: ViewFit = { sheet: sh.id, id: v.id, title: v.title ?? d.title ?? v.id, scale: v.scale, fits, standard };
      if (!fits || !standard) {
        const sc = chooseScale(d, area, standard ? v.scale : ([...SCALE_PRESETS].reverse().find(x => x <= v.scale) ?? 100));
        const z = viewSize(d, sc), fr = viewportFrame({ ...v, ...z, scale: sc }, d);
        // keep the view inside the usable area at the new scale
        const x = Math.round(Math.min(Math.max(v.x, area.x0 + fr.w / 2), area.x1 - fr.w / 2)), y = Math.round(Math.min(Math.max(v.y, area.y0 + fr.h / 2), area.y1 - 8 - fr.h / 2));
        // offered only when it really fits there (round 8: "does not fit at 1:100 … at 1:100 it fits")
        if ((sc !== v.scale || !fits) && viewportFits({ ...v, ...(v.crop ? {} : z), scale: sc, x, y }, d, area)) f.fix = { scale: sc, ...(v.crop ? {} : z), x, y };
      }
      out.push(f);
    }
  }
  return out;
}

/** Placed sources whose payload changed since they were placed or last reviewed (part.seen): the sheets that show
 *  them are "To review" (ux-v2 §7). Sources placed before `seen` existed have no baseline and are never flagged. */
export function toReview(part: SheetSetPart, inputs: ResolvedInputs): { connector: string; sheets: string[]; digest: string }[] {
  const now = new Map<string, string>();
  for (const port of ['view', 'table'] as const) for (const x of inputs[port] ?? []) if (x.payload !== undefined && x.payload !== null) now.set(x.connectorId, digestOf(x.payload));
  const out: { connector: string; sheets: string[]; digest: string }[] = [];
  for (const [c, was] of Object.entries(part.seen)) {
    const cur = now.get(c);
    if (!cur || cur === was) continue;
    const sheets = part.sheets.filter(sh => sh.viewports.some(v => v.connector === c) || sh.tables.some(t => t.connector === c)).map(sh => sh.id);
    if (sheets.length) out.push({ connector: c, sheets, digest: cur });
  }
  return out;
}

export function sheetOutput(raw: SheetSetPart, inputs: ResolvedInputs, componentId = 'sheet'): SheetOutput {
  const part = SheetSetSchema.parse(raw);
  const s = sourcesOf(inputs);
  const planned = planSheets(part, s, 'en');
  const issued = part.revisions[part.revisions.length - 1];
  const stale = staleness(issued, summarizeSources(inputs));
  const pre = preflight(part, inputs);
  const status = weakest([...inputs.view ?? [], ...inputs.table ?? [], ...inputs.finishes ?? []].map(x => (x.payload as { status?: string } | undefined)?.status as never));
  return {
    blob: issued?.pdf?.blob ?? `draft/${componentId}.pdf`,
    pages: Math.max(1, issued?.pdf?.pages ?? planned.length),
    title: part.title,
    revision: issued ? issued.id : 'draft',
    ...(status ? { status } : {}),
    sheets: planned.map(p => ({ id: p.id, title: p.title, kind: p.kind, size: `${p.size} ${p.orientation}` })),
    stale, preflight: pre,
    stage: stageOf(part), watermark: watermarkOf(part, pre).stamp,
    views: viewFits(part, inputs),
    review: toReview(part, inputs),
  };
}

const PRINT = { kind: 'print' as const, label: 'Check before print' };
const PRACTICE = { kind: 'practice' as const, label: 'Good practice, not a regulation' };
/** "Check before print" (Sheets.dc.html Check pane): views that do not fit their sheet, non-standard scales, sheets
 *  that changed together with their drawings, and sources that changed since the issued revision. */
export function sheetProblems(workspace: string, component: string, out: SheetOutput | undefined): Problem[] {
  if (!out) return [];
  const p: Problem[] = [];
  const urn = (sheet: string, id?: string) => `${workspace}/${component}#${sheet}${id ? `.${id}` : ''}` as Problem['urn'];
  for (const v of out.views ?? []) {
    const no = sheetNo(v.sheet);
    const moveOnly = !!v.fix && v.fix.scale === v.scale;
    const fix = v.fix ? problemFix(moveOnly ? `Move it onto ${no}` : `Change ${no} to 1:${v.fix.scale}`, workspace, component, 'sheet.updateViewport', { sheet: v.sheet, id: v.id, patch: v.fix }) : undefined;
    if (!v.fits) {
      // the Check pane puts the element's name in front ("Elevations on A-01: …")
      const text = moveOnly ? `Partly off the sheet\nPart of the drawing lies outside the printable area. At 1:${v.scale} it fits once moved onto the sheet.`
        : `Does not fit on the sheet at 1:${v.scale}\nPart of the drawing would be cut off when printed.${v.fix ? ` At 1:${v.fix.scale} it fits.` : ' Choose a larger sheet or a smaller scale.'}`;
      p.push({ id: `fit-${v.sheet}-${v.id}`, severity: 'warning', component, urn: urn(v.sheet, v.id), message: `${no}: ${v.title} – ${text.replace('\n', ' ')}`, text, basis: PRINT, ...(fix ? { fix } : {}) });
    } else if (!v.standard) {
      const text = `1:${v.scale} is not a standard drawing scale\nBuilders measure from drawings at 1:50, 1:100 or 1:200.`;
      p.push({ id: `scale-${v.sheet}-${v.id}`, severity: 'info', component, urn: urn(v.sheet, v.id), message: `${no}: ${v.title} – ${text.replace('\n', ' ')}`, text, basis: PRACTICE, ...(fix ? { fix } : {}) });
    }
  }
  for (const r of out.review ?? []) {
    const names = r.sheets.map(sheetNo).join(', '), many = r.sheets.length > 1;
    const text = `Changed together with its drawing\nThe drawing changed after it was placed${many ? ` (it is also on ${r.sheets.slice(1).map(sheetNo).join(', ')})` : ''}. Check the labels before printing, then mark the sheets as reviewed.`;
    p.push({ id: `review-${r.connector}`, severity: 'info', component, urn: urn(r.sheets[0]), message: `${names}: ${text.replace('\n', ' ')}`, text, basis: PRINT });
  }
  if (out.revision && out.revision !== 'draft' && out.stale.length) {
    const text = `Changed since revision ${out.revision} was issued\n${out.stale.map(s => s.changes.join(', ')).join('; ')}. Issue the next revision when the sheets are checked.`;
    p.push({ id: 'stale-issue', severity: 'info', component, message: text.replace('\n', ' – '), text, basis: PRACTICE });
  }
  return p;
}

export const checks: CheckDef[] = [{ id: 'sheet.print', run: (ctx, _parts, outs) => sheetProblems(ctx.workspace, ctx.componentId, outs?.pdf as SheetOutput | undefined) }];

export function sheetIndex(raw: SheetSetPart, inputs: ResolvedInputs) {
  const part = SheetSetSchema.parse(raw);
  const planned = planSheets(part, sourcesOf(inputs), 'en');
  return {
    title: { pl: `${part.title} – spis arkuszy`, en: `${part.title} – sheet index` },
    columns: [
      { id: 'no', label: { pl: 'Nr', en: 'No' }, type: 'number' as const, digits: 0 }, { id: 'id', label: { pl: 'Oznaczenie', en: 'Id' }, type: 'string' as const },
      { id: 'title', label: { pl: 'Tytuł', en: 'Title' }, type: 'string' as const }, { id: 'size', label: { pl: 'Format', en: 'Size' }, type: 'string' as const },
    ],
    rows: planned.map((p, i) => ({ id: p.id, cells: { no: i + 1, id: p.id, title: p.title, size: p.size } })),
  };
}

export const outputs: Record<string, OutputDef> = {
  pdf: { dependsOn: { parts: [SHEETS], inputs: ['view', 'table', 'image', 'finishes', 'products', 'surfaces', 'quantities'] }, compute: (ctx, parts: Parts, inputs) => sheetOutput(readPart<SheetSetPart>(parts, SHEETS), inputs, ctx.componentId) },
  index: { dependsOn: { parts: [SHEETS], inputs: ['finishes', 'surfaces'] }, compute: (_ctx, parts: Parts, inputs) => sheetIndex(readPart<SheetSetPart>(parts, SHEETS), inputs) },
};
