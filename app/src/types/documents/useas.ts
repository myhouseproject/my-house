// "Use as…" (E12-F01-S04): one changeset that creates (or targets) the consuming component and wires the connector
// from this Documents component, filtered to the one file (element filter on FileSet/PdfPageSet keys). For an
// underlay, the pages of the PDF are added in the same changeset. Pure: returns the commands; the host runs them
// with one `transact` (EditorHostExtras request B-04 – undo removes the whole thing in one step).
// Also: what a file probably is ("Co to jest?") from its MIME type, name and first bytes.
import type { Json, ProjectState } from '../../sdk';
import { isImage, isPdf } from './compute';
import type { FileEntry, Kind } from './model';

export type UseAs = 'underlay' | 'pricelist' | 'quote' | 'evidence';
export interface UseAsTarget { type: string; port: string; fromPort: 'files' | 'pages'; label: { pl: string; en: string }; name: { pl: string; en: string } }

export const USE_AS: Record<UseAs, UseAsTarget> = {
  underlay: { type: 'myhouse.underlay', port: 'source', fromPort: 'pages', label: { pl: 'Podkład w skali (PDF)', en: 'PDF underlay' }, name: { pl: 'Podkład', en: 'Underlay' } },
  pricelist: { type: 'myhouse.library', port: 'pricelists', fromPort: 'files', label: { pl: 'Cennik w bibliotece', en: 'Library price list' }, name: { pl: 'Biblioteka produktów', en: 'Product library' } },
  quote: { type: 'myhouse.costs', port: 'quotes', fromPort: 'files', label: { pl: 'Wycena w kosztach', en: 'Cost quote' }, name: { pl: 'Przedmiar i koszty', en: 'Quantities & costs' } },
  evidence: { type: 'myhouse.survey', port: 'evidence', fromPort: 'files', label: { pl: 'Dowód do inwentaryzacji', en: 'Survey evidence' }, name: { pl: 'Inwentaryzacja', en: 'Survey' } },
};

/** Image files go to the underlay's `files` port (images), PDFs to `source` (pages). */
function targetFor(use: UseAs, file: FileEntry): UseAsTarget {
  const t = USE_AS[use];
  if (use === 'underlay' && !isPdf(file)) return { ...t, port: 'files', fromPort: 'files' };
  return t;
}

export interface Command { type: string; target: string; payload: Json }
export interface Plan { label: string; commands: Command[]; component: string; created: boolean }

const uid = (base: string, taken: (x: string) => boolean) => { let id = base, n = 2; while (taken(id)) id = `${base}-${n++}`; return id; };

/** Existing components of the target type in the workspace (most recently modified first). */
export function candidates(project: ProjectState, use: UseAs): { id: string; name: string }[] {
  const type = USE_AS[use].type;
  return Object.values(project.components).filter(c => c.component.type.id === type && !c.component.lifecycle.deleted)
    .sort((a, b) => b.component.lifecycle.modified.at.localeCompare(a.component.lifecycle.modified.at)).map(c => ({ id: c.component.id, name: c.component.name }));
}

/** The underlay a "Use as: PDF underlay" goes to when none is chosen: one already fed by this Documents part, else one
 *  a floor plan draws, else the only one. Undefined → a new underlay is created (and connected to a floor plan). */
export function existingUnderlay(project: ProjectState, docsId: string): string | undefined {
  const live = Object.values(project.components).filter(c => c.component.type.id === 'myhouse.underlay' && !c.component.lifecycle.deleted);
  const idOf = (x: unknown) => String(x).split('/').pop();
  const drawn = (uid: string) => Object.values(project.components).some(c => c.component.type.id === 'myhouse.floorplan' && !c.component.lifecycle.deleted && c.component.connectors.some(k => idOf(k.source.component) === uid));
  const fed = live.filter(c => c.component.connectors.some(k => idOf(k.source.component) === docsId));
  return (fed.find(c => drawn(c.component.id)) ?? fed[0] ?? live.find(c => drawn(c.component.id)) ?? (live.length === 1 ? live[0] : undefined))?.component.id;
}

export function planUseAs(project: ProjectState, docsId: string, file: FileEntry, use: UseAs, opts: { target?: string; locale?: 'pl' | 'en' } = {}): Plan {
  const l = opts.locale ?? 'pl', ws = project.workspace.id, t = targetFor(use, file);
  if (use === 'underlay' && !isPdf(file) && !isImage(file)) throw new Error(l === 'pl' ? 'Podkład przyjmuje PDF albo obraz' : 'An underlay takes a PDF or an image');
  const cmds: Command[] = [];
  let id = opts.target ?? (use === 'underlay' ? existingUnderlay(project, docsId) : undefined), created = false;
  if (id && !project.components[id]) throw new Error(`Brak składnika ${id}`);
  if (!id) {
    id = uid(`${t.type.replace('myhouse.', '')}-${file.name.replace(/\.[^.]+$/, '')}`.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'skladnik', x => !!project.components[x]);
    cmds.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id, type: t.type, name: `${t.name[l]} – ${file.name}` } });
    created = true;
  }
  const target = project.components[id];
  const taken = new Set(target?.component.connectors.map(k => k.id) ?? []);
  const urns = t.fromPort === 'pages' ? (file.pages?.length ? file.pages.map((_, i) => `${file.path}#${i + 1}`) : [`${file.path}#1`]) : [file.path];
  // an existing connector from this Documents port is widened instead of duplicated
  const existing = target?.component.connectors.find(k => k.target.port === t.port && String(k.source.component).split('/').pop() === docsId && k.source.port === t.fromPort);
  if (existing) {
    if (existing.filter?.kind === 'elements') {
      const merged = [...new Set([...existing.filter.urns, ...urns])];
      cmds.push({ type: 'core.updateConnector', target: `${ws}/${id}`, payload: { connectorId: existing.id, patch: { filter: { kind: 'elements', urns: merged } } } });
    }
  } else {
    cmds.push({ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: uid(`c-${t.port}`, x => taken.has(x)), target: { port: t.port }, source: { component: docsId, port: t.fromPort }, policy: 'live', filter: { kind: 'elements', urns } } } });
  }
  // an underlay no floor plan draws yet is connected to a floor plan whose underlay input is still free (one PDF journey: acceptance-5 A)
  if (use === 'underlay' && !Object.values(project.components).some(c => c.component.type.id === 'myhouse.floorplan' && !c.component.lifecycle.deleted && c.component.connectors.some(k => String(k.source.component).split('/').pop() === id))) {
    const plan = Object.values(project.components).find(c => c.component.type.id === 'myhouse.floorplan' && !c.component.lifecycle.deleted && !c.component.connectors.some(k => k.target.port === 'underlay'));
    if (plan) cmds.push({ type: 'core.connect', target: `${ws}/${plan.component.id}`, payload: { connector: { id: uid('c-underlay', x => plan.component.connectors.some(k => k.id === x)), target: { port: 'underlay' }, source: { component: id, port: 'underlay' }, policy: 'live' } } });
  }
  if (use === 'underlay') {
    const have = new Set(((target?.parts['underlay.yaml'] as { pages?: { id: string; source: { blob: string; page: number } }[] } | undefined)?.pages ?? []).map(p => `${p.source.blob}#${p.source.page}`));
    const pages = isPdf(file) ? (file.pages?.length ? file.pages : [{ sizePt: [595.3, 841.9] as [number, number] }]) : [{ sizePt: [1000, 1000] as [number, number] }];
    pages.forEach((p, i) => {
      if (have.has(`${file.path}#${i + 1}`)) return;
      cmds.push({ type: 'underlay.addPage', target: `${ws}/${id}`, payload: { name: pages.length > 1 ? `${file.name} – s. ${i + 1}` : file.name, source: { kind: isPdf(file) ? 'pdf' : 'image', blob: file.path, page: i + 1, size: p.sizePt, name: file.name } } });
    });
  }
  return { label: `${l === 'pl' ? 'Użyj jako' : 'Use as'}: ${t.label[l]} – ${file.name}`, commands: cmds, component: id, created };
}

/** "Co to jest?" – suggested kind and use from MIME, name and the first bytes. Ordered by likelihood. */
export function suggest(file: { name: string; mime?: string }, head?: Uint8Array): { kind: Kind; uses: UseAs[] } {
  const n = file.name.toLowerCase(), mime = file.mime ?? '';
  const text = head ? String.fromCharCode(...head.subarray(0, Math.min(head.length, 2048))) : '';
  const pdf = mime === 'application/pdf' || n.endsWith('.pdf') || text.includes('%PDF-');
  if (/\.(glb|gltf)$/.test(n) || mime.startsWith('model/')) return { kind: 'model', uses: [] };
  if (/cennik|price|lista.?cen/.test(n)) return { kind: 'price-list', uses: ['pricelist'] };
  if (/ofert|wycen|quote|kosztorys/.test(n)) return { kind: 'offer', uses: ['quote', 'pricelist'] };
  if (/faktur|invoice|zam[oó]wien|potwierdzen/.test(n)) return { kind: 'invoice', uses: ['quote'] };
  if (/karta|datasheet|katalog|instrukcj/.test(n)) return { kind: 'datasheet', uses: [] };
  if (pdf) {
    // architect drawings: large pages, words like "rzut", "przekrój", "skala"
    if (/rzut|przekr|elewac|projekt|plan|pzt|pab|wnetrz|wnętrz|budowl/.test(n) || /\/MediaBox\s*\[\s*0\s+0\s+(1[0-9]{3}|[2-9][0-9]{3})/.test(text)) return { kind: 'drawing', uses: ['underlay'] };
    return { kind: 'other', uses: ['underlay', 'quote'] };
  }
  if (mime.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/.test(n)) {
    if (/szkic|skan|scan|sketch/.test(n)) return { kind: 'scan', uses: ['evidence', 'underlay'] };
    return { kind: 'photo', uses: ['evidence', 'underlay'] };
  }
  return { kind: 'other', uses: [] };
}
