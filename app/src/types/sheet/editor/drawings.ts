// Every drawing and schedule of the project, ready to place on a sheet (architect finding N2: "Sheets for print" must
// show the project's plans, sections, elevations and schedules without the Dependencies tab – like an ArchiCAD
// layout book or Revit sheets). Pure: the editor passes the project, its own component, its inputs and `outputOf`.
//
// Types never import each other, so the producers are listed here by type id and output port (the same strings the
// manifest's `suggestedSources` uses). A drawing that is not connected yet is connected in the same changeset that
// places it (`core.connect` + `sheet.placeView` through `props.transact` – one undo step, no Inputs dialog).
import type { EditorProps, Json, LoadedComponent, ResolvedInputs } from '../../../sdk';
import { digestOf, type Drawing } from '../../../sdk/drawing';
import type { TableIn } from '../model';

export type SourceKind = 'view' | 'table';
interface SourceDef { type: string; port: string; kind: SourceKind; label: string; primary?: boolean; order: number; /** preferred print scale (1:n) – room drawings 1:20 / 1:25 (acceptance-5 D) */ scale?: number }

/** Producers of Drawing2D (port 'view' of the sheet) and Table (port 'table'). `primary` drawings are placed by
 *  "Place all drawings" (plans, sections, elevations); the rest are offered by "Add drawing" / "Schedule". */
export const SOURCE_PORTS: SourceDef[] = [
  { type: 'myhouse.site', port: 'drawing', kind: 'view', label: 'Site plan', primary: true, order: 0.5, scale: 500 },
  { type: 'myhouse.floorplan', port: 'drawing', kind: 'view', label: 'Plan', primary: true, order: 1 },
  { type: 'myhouse.model', port: 'roofPlan', kind: 'view', label: 'Roof plan', primary: true, order: 1.5 },
  { type: 'myhouse.section', port: 'view', kind: 'view', label: 'Section', primary: true, order: 2 },
  // acceptance-5 review: `section` is always the section; `view` of a part from v1 may be a kept elevation
  { type: 'myhouse.section', port: 'section', kind: 'view', label: 'Section', primary: true, order: 2.1 },
  // acceptance-5 B: each elevation added alongside a section is its own drawing (placed distinctly); the four-in-one
  // sheet is placed only by a section part that has no elevations of its own
  { type: 'myhouse.section', port: 'elevationN', kind: 'view', label: 'North elevation', primary: true, order: 3 },
  { type: 'myhouse.section', port: 'elevationE', kind: 'view', label: 'East elevation', primary: true, order: 3.1 },
  { type: 'myhouse.section', port: 'elevationS', kind: 'view', label: 'South elevation', primary: true, order: 3.2 },
  { type: 'myhouse.section', port: 'elevationW', kind: 'view', label: 'West elevation', primary: true, order: 3.3 },
  { type: 'myhouse.section', port: 'elevations', kind: 'view', label: 'Elevations', primary: true, order: 3.5 },
  { type: 'myhouse.section', port: 'plan', kind: 'view', label: 'Plan with the section line', order: 4 },
  { type: 'myhouse.room', port: 'view', kind: 'view', label: 'Room plan', order: 10, scale: 25 },
  { type: 'myhouse.room', port: 'unfolding', kind: 'view', label: 'Wall unfolding', order: 11, scale: 25 },
  { type: 'myhouse.room', port: 'floor', kind: 'view', label: 'Floor finishes plan', order: 12, scale: 25 },
  { type: 'myhouse.room', port: 'ceiling', kind: 'view', label: 'Reflected ceiling plan', order: 13, scale: 25 },
  { type: 'myhouse.bathroom', port: 'view', kind: 'view', label: 'Bathroom plan', order: 14, scale: 20 },
  { type: 'myhouse.kitchen', port: 'elevation', kind: 'view', label: 'Front elevation', order: 15, scale: 20 },
  { type: 'myhouse.furnishing', port: 'view', kind: 'view', label: 'Furniture plan', order: 16, scale: 50 },
  { type: 'myhouse.lighting', port: 'plan', kind: 'view', label: 'Electrical plan', order: 17, scale: 50 },
  { type: 'myhouse.plumbing', port: 'sheet', kind: 'view', label: 'Plumbing plan', order: 18, scale: 25 },
  { type: 'myhouse.cladding', port: 'view', kind: 'view', label: 'Tile layout', primary: true, order: 19, scale: 25 },
  { type: 'myhouse.schedule', port: 'table', kind: 'table', label: 'Schedule', primary: true, order: 30 },
  { type: 'myhouse.room', port: 'finishes', kind: 'table', label: 'Finishes schedule', order: 31 },
  { type: 'myhouse.plumbing', port: 'table', kind: 'table', label: 'Plumbing points', order: 32 },
  { type: 'myhouse.lighting', port: 'circuits', kind: 'table', label: 'Circuits', order: 33 },
  { type: 'myhouse.cladding', port: 'cuts', kind: 'table', label: 'Cut list', order: 34 },
  { type: 'myhouse.costs', port: 'table', kind: 'table', label: 'Cost estimate', order: 35 },
];

export interface ProjectDrawing {
  /** Stable key: '<component>::<port>'. */
  key: string;
  /** Command id segment (Ctrl K / menu test id): 'draw-plan-l0-drawing'. */
  cmd: string;
  component: string;
  port: string;
  kind: SourceKind;
  /** Readable name ("Ground floor plan", "Section A-A", "Elevations") – never a raw id. */
  name: string;
  primary: boolean;
  order: number;
  /** Preferred print scale (1:n) when the source has one (room drawings). */
  scale?: number;
  /** The sheet's connector to it, when connected. */
  connector?: string;
  payload?: unknown;
  /** Sheet ids showing it. */
  placedOn: string[];
  /** Commands run before connecting it, in the same changeset: a single elevation the section part does not draw yet
   *  is added to that part first (rebuild bug 14). */
  prepare?: EditorCommand[];
}

const short = (c: string) => String(c).split('/').pop() ?? String(c);
const POLISH: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^przekr[oó]j\s+(.+)$/i, m => `Section ${m[1]}`],
  [/^elewacje(\s+N\/E\/S\/W)?$/i, () => 'Elevations'],
  [/^elewacja\s+p[oó]łnocna$/i, () => 'North elevation'], [/^elewacja\s+po[lł]udniowa$/i, () => 'South elevation'],
  [/^elewacja\s+wschodnia$/i, () => 'East elevation'], [/^elewacja\s+zachodnia$/i, () => 'West elevation'],
  [/^rzut z lini[aą] przekroju$/i, () => 'Plan with the section line'],
];
/** English name for a producer's Polish drawing title ("Przekrój A-A" → "Section A-A"); other titles unchanged. */
export function englishTitle(t: string | undefined): string | undefined {
  if (!t) return t;
  for (const [re, f] of POLISH) { const m = t.trim().match(re); if (m) return f(m); }
  return t;
}

const hasContent = (kind: SourceKind, p: unknown): boolean => {
  if (!p || typeof p !== 'object') return false;
  // a drawing that holds only a note ("Draw the section line on the plan") is not ready to place yet
  if (kind === 'view') return Array.isArray((p as Drawing).items) && (p as Drawing).items.some(i => i.kind !== 'text');
  return Array.isArray((p as TableIn).rows);
};

/** The project's drawings (kind 'view') and schedules (kind 'table'): the ones this sheet set is connected to plus every
 *  known producer in the project that has content. Sorted: plans, sections, elevations, interiors, schedules. */
export function projectDrawings(project: EditorProps['project'], self: LoadedComponent, inputs: ResolvedInputs, placed: Map<string, string[]>, outputOf?: EditorProps['outputOf']): ProjectDrawing[] {
  const out: ProjectDrawing[] = [];
  const comps = project?.components ?? {};
  const nameOf = (id: string) => comps[id]?.component.name ?? id;
  const typeOf = (id: string) => comps[id]?.component.type.id ?? '';
  const payloadOf = (connectorId: string, kind: SourceKind) => inputs[kind]?.find(x => x.connectorId === connectorId)?.payload;
  const seen = new Set<string>();
  // 1. what the sheet is connected to (any producer, also one this table does not know)
  for (const k of self.component.connectors) {
    const kind = k.target.port as SourceKind;
    if (kind !== 'view' && kind !== 'table') continue;
    const comp = short(String(k.source.component)), key = `${comp}::${k.source.port}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const def = SOURCE_PORTS.find(d => d.type === typeOf(comp) && d.port === k.source.port);
    out.push(entry(def, comp, k.source.port, kind, k.id, payloadOf(k.id, kind)));
  }
  // 2. every known producer in the project with content
  for (const [id, lc] of Object.entries(comps)) {
    if (id === self.component.id || lc.component.lifecycle?.deleted) continue;
    for (const def of SOURCE_PORTS.filter(d => d.type === lc.component.type.id)) {
      const key = `${id}::${def.port}`;
      if (seen.has(key)) continue;
      const payload = outputOf?.(id, def.port);
      if (!hasContent(def.kind, payload)) continue;
      seen.add(key);
      out.push(entry(def, id, def.port, def.kind, undefined, payload));
    }
  }
  function entry(def: SourceDef | undefined, comp: string, port: string, kind: SourceKind, connector: string | undefined, payload: unknown): ProjectDrawing {
    const cname = nameOf(comp), title = kind === 'view' ? (payload as Drawing | undefined)?.title : undefined;
    const main = def && (def.order === 1 || def.order === 30);
    const name = !def ? cname
      : main ? cname
      // m4: a section or an elevation is named after its drawing ("Section A-A", "North elevation"), never the part type
      : def.type === 'myhouse.section' && (port === 'view' || port === 'section') ? englishTitle(title) || cname
      : def.type === 'myhouse.section' && port === 'elevations' ? 'Elevations'
      : def.type === 'myhouse.section' && /^elevation[NESW]$/.test(port) ? englishTitle(title) || def.label
      : `${cname} – ${def.label.toLowerCase()}`;
    return {
      key: `${comp}::${port}`, cmd: `draw-${comp}-${port}`.replace(/[^A-Za-z0-9-]+/g, '-'), component: comp, port, kind, name,
      primary: !!def?.primary || (!def && kind === 'view'), order: def?.order ?? 50, ...(def?.scale ? { scale: def.scale } : {}),
      ...(connector ? { connector } : {}), ...(payload !== undefined ? { payload } : {}),
      placedOn: connector ? placed.get(connector) ?? [] : [],
    };
  }
  // 3. single elevations a section part does not draw yet (rebuild bug 14): offered from its four-in-one sheet, which
  //    holds them as 'N/…', 'E/…' items; Add draws that elevation in the part, then places it on its own
  for (const four of [...out]) {
    if (four.port !== 'elevations' || typeOf(four.component) !== 'myhouse.section') continue;
    const fp = four.payload as Drawing | undefined;
    if (!fp || !Array.isArray(fp.items)) continue;
    // the elevations the part draws now (a connected one whose part no longer draws it holds only a note)
    const has = (['N', 'E', 'S', 'W'] as const).filter(x => out.some(d => d.component === four.component && d.port === `elevation${x}` && hasContent('view', d.payload)));
    const offered = (['N', 'E', 'S', 'W'] as const).filter(x => out.some(d => d.component === four.component && d.port === `elevation${x}`));
    for (const dir of ['N', 'E', 'S', 'W'] as const) {
      if (offered.includes(dir)) continue;
      const items = fp.items.filter(i => typeof i.id === 'string' && i.id.startsWith(`${dir}/`));
      if (!items.some(i => i.kind !== 'text')) continue;
      const def = SOURCE_PORTS.find(d => d.type === 'myhouse.section' && d.port === `elevation${dir}`)!;
      const e = entry(def, four.component, def.port, 'view', undefined, { ...fp, items, title: def.label });
      e.primary = false;
      e.prepare = [{ type: 'section.setProps', target: `${self.component.workspace}/${four.component}`, payload: { elevations: [...has, dir] } as unknown as Json, label: `Add the ${def.label.toLowerCase()}` }];
      seen.add(e.key); out.push(e);
    }
  }
  // one drawing once: a section part's `section` / elevation that draws exactly what its `view` draws is not listed twice
  const dig = new Map<string, string>();
  for (let i = 0; i < out.length; i++) {
    const d = out[i];
    if (typeOf(d.component) !== 'myhouse.section' || d.payload === undefined) continue;
    const k = `${d.component}|${digestOf(d.payload)}`, have = dig.get(k);
    if (have && !d.connector) { out.splice(i--, 1); continue; }
    if (!have) dig.set(k, d.key);
  }
  // a section part with elevations of its own: those are placed, not the four-in-one sheet
  for (const d of out) if (d.port === 'elevations' && !d.connector && out.some(x => x.component === d.component && /^elevation[NESW]$/.test(x.port) && !x.prepare)) d.primary = false;
  // the same name twice (two sections, two plans named alike) → add the part's name
  const count = new Map<string, number>();
  for (const d of out) count.set(d.name, (count.get(d.name) ?? 0) + 1);
  for (const d of out) if ((count.get(d.name) ?? 0) > 1 && !d.name.includes(nameOf(d.component))) d.name = `${d.name} (${nameOf(d.component)})`;
  return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

/** Sheets that show each connector (viewports and tables). */
export function placedMap(sheets: { id: string; viewports: { connector: string }[]; tables: { connector: string }[] }[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const sh of sheets) for (const c of [...sh.viewports.map(v => v.connector), ...sh.tables.map(t => t.connector)]) {
    const l = m.get(c) ?? [];
    if (!l.includes(sh.id)) l.push(sh.id);
    m.set(c, l);
  }
  return m;
}

/** A free connector id for a new input ('c-view', 'c-view-2' …). */
export function newConnectorId(kind: SourceKind, taken: Iterable<string>): string {
  const t = new Set(taken);
  if (!t.has(`c-${kind}`)) return `c-${kind}`;
  let i = 2; while (t.has(`c-${kind}-${i}`)) i++;
  return `c-${kind}-${i}`;
}

export type EditorCommand = { type: string; target?: string; payload: Json; label?: string };

/** Connect the drawings that are not connected yet: assigns connector ids (in order) and returns the commands plus
 *  the connector id of every drawing. */
export function connectAll(ds: ProjectDrawing[], self: LoadedComponent): { commands: EditorCommand[]; ids: Map<string, string> } {
  const taken = self.component.connectors.map(k => k.id);
  const commands: EditorCommand[] = [], ids = new Map<string, string>();
  for (const d of ds) {
    if (d.connector) { ids.set(d.key, d.connector); continue; }
    const id = newConnectorId(d.kind, taken);
    taken.push(id); ids.set(d.key, id);
    commands.push({ type: 'core.connect', payload: { connector: { id, target: { port: d.kind }, source: { component: d.component, port: d.port }, policy: 'review' } } as unknown as Json, label: `Use ${d.name}` });
  }
  return { commands, ids };
}

/** Digest of a placed source – the "To review" baseline recorded with the placement (part.seen). */
export const seenOf = (payload: unknown): string | undefined => (payload === undefined || payload === null ? undefined : digestOf(payload));
