// Version history helpers (E06-F03-S04, E07-F03-S04, E08-F02-S01): impact summaries rendered into commit trailers
// and PR bodies, trailer parsing for the history view, element-level diffs between two versions of a component.
import type { Author, ComponentId, Json, LoadedComponent, Parts, ProjectState } from '../core/model';
import type { ImpactReport } from '../core/runtime';

export interface ImpactSummary {
  items: { component: ComponentId; name?: string; port?: string; change: string; summary: string }[];
  measures: { component: ComponentId; measure: string; label: string; unit: string; before: number | null; after: number | null }[];
  problemsAdded: { component: ComponentId; severity: string; message: string }[];
  problemsRemoved: number;
}

export const emptyImpact = (): ImpactSummary => ({ items: [], measures: [], problemsAdded: [], problemsRemoved: 0 });

export function summarizeImpact(report: ImpactReport, state: ProjectState, measures: ImpactSummary['measures'] = []): ImpactSummary {
  return {
    items: report.items.filter(i => i.change !== 'unchanged').map(i => ({ component: i.component, name: state.components[i.component]?.component.name, ...(i.port ? { port: i.port } : {}), change: i.change, summary: i.summary })),
    measures: measures.filter(m => m.before !== m.after),
    problemsAdded: report.problemsAdded.filter(p => p.severity !== 'info').map(p => ({ component: p.component, severity: p.severity, message: p.message })),
    problemsRemoved: report.problemsRemoved.length,
  };
}

export const impactIsEmpty = (s: ImpactSummary | undefined) => !s || (!s.items.length && !s.measures.length && !s.problemsAdded.length && !s.problemsRemoved);

const fmt = (v: number | null, unit: string) => (v === null ? '—' : `${Number(v.toFixed(3))} ${unit}`.trim());

/** Markdown for a PR body / release note: components, area & measure deltas, new problems. */
export function renderImpactMarkdown(s: ImpactSummary, locale: 'pl' | 'en' = 'pl'): string {
  const L = locale === 'pl';
  const out: string[] = [];
  if (s.items.length) {
    out.push(L ? '### Wpływ na składniki' : '### Affected components', '', L ? '| Składnik | Wyjście | Zmiana | Szczegóły |' : '| Component | Output | Change | Details |', '|---|---|---|---|');
    for (const i of s.items) out.push(`| ${i.name ?? i.component} | ${i.port ?? ''} | ${i.change} | ${i.summary.replace(/\|/g, '\\|')} |`);
    out.push('');
  }
  if (s.measures.length) {
    out.push(L ? '### Miary' : '### Measures', '');
    for (const m of s.measures) out.push(`- ${m.label} (${m.component}): ${fmt(m.before, m.unit)} → ${fmt(m.after, m.unit)}`);
    out.push('');
  }
  if (s.problemsAdded.length) {
    out.push(L ? '### Nowe problemy' : '### New problems', '');
    for (const p of s.problemsAdded) out.push(`- **${p.severity}** ${p.component}: ${p.message}`);
    out.push('');
  }
  if (s.problemsRemoved) out.push(L ? `Rozwiązane problemy: ${s.problemsRemoved}` : `Problems resolved: ${s.problemsRemoved}`, '');
  if (!out.length) out.push(L ? 'Bez wpływu na inne składniki.' : 'No effect on other components.');
  return out.join('\n').trim() + '\n';
}

// ---------- commit messages with trailers ----------

export interface CommitMeta {
  title: string;
  body: string[];                                // changeset labels
  author?: Author;
  onBehalf?: string;                             // 'Assistant (by Radek)'
  versionName?: string;                          // Ctrl S named version
  auto?: boolean;                                // autosave
  impact?: ImpactSummary;
  restoredFrom?: string;
  components?: ComponentId[];                    // components written
  workspace?: string;                            // the workspace saved (#864: one store holds every workspace)
}

export function formatCommitMessage(m: CommitMeta): string {
  const lines = [m.title];
  if (m.body.length > 1) lines.push('', ...m.body.map(l => `- ${l}`));
  const trailers: string[] = [];
  if (m.author) trailers.push(`Myhouse-Author: ${m.author}`);
  if (m.onBehalf) trailers.push(`Myhouse-On-Behalf: ${m.onBehalf}`);
  if (m.versionName) trailers.push(`Myhouse-Version-Name: ${m.versionName.replace(/\n/g, ' ')}`);
  if (m.auto) trailers.push('Myhouse-Autosave: true');
  if (m.restoredFrom) trailers.push(`Myhouse-Restored-From: ${m.restoredFrom}`);
  if (m.workspace) trailers.push(`Myhouse-Workspace: ${m.workspace}`);
  if (m.components?.length) trailers.push(`Myhouse-Components: ${m.components.join(',')}`);
  if (m.impact && !impactIsEmpty(m.impact)) trailers.push(`Myhouse-Impact: ${JSON.stringify(m.impact)}`);
  if (trailers.length) lines.push('', ...trailers);
  return lines.join('\n');
}

export function parseCommitMessage(message: string): CommitMeta {
  const lines = message.split('\n');
  const meta: CommitMeta = { title: lines[0] ?? '', body: [] };
  for (const l of lines.slice(1)) {
    const t = l.match(/^Myhouse-([A-Za-z-]+): (.*)$/);
    if (t) {
      const [, k, v] = t;
      if (k === 'Author') meta.author = v as Author;
      else if (k === 'On-Behalf') meta.onBehalf = v;
      else if (k === 'Version-Name') meta.versionName = v;
      else if (k === 'Autosave') meta.auto = v === 'true';
      else if (k === 'Restored-From') meta.restoredFrom = v;
      else if (k === 'Workspace') meta.workspace = v;
      else if (k === 'Components') meta.components = v.split(',').filter(Boolean);
      else if (k === 'Impact') { try { meta.impact = JSON.parse(v) as ImpactSummary; } catch { /* malformed trailer: ignore */ } }
    } else if (l.startsWith('- ')) meta.body.push(l.slice(2));
  }
  if (!meta.body.length && meta.title) meta.body = [meta.title];
  return meta;
}

/** Display attribution: 'owner', 'Asystent (dla owner)' for agent authors. */
export function attribution(author: Author | undefined, locale: 'pl' | 'en' = 'pl', onBehalf?: string): string {
  if (!author) return locale === 'pl' ? 'nieznany' : 'unknown';
  if (author.startsWith('agent:')) return onBehalf ?? (locale === 'pl' ? `Asystent (${author.slice(6)})` : `Assistant (${author.slice(6)})`);
  return author;
}

// ---------- element-level diff ----------

export interface ElementChange { part: string; element: string; kind: 'added' | 'removed' | 'changed' }

const idOf = (v: unknown): string | undefined => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const r = v as Record<string, unknown>;
  return typeof r.id === 'string' ? r.id : typeof r.key === 'string' ? r.key : typeof r.urn === 'string' ? r.urn : undefined;
};

/** Records (objects with id/key/urn inside arrays) added / removed / changed between two part sets. */
export function elementDiff(before: Parts | undefined, after: Parts | undefined): ElementChange[] {
  const out: ElementChange[] = [];
  const paths = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].sort();
  for (const part of paths) {
    const a = index(before?.[part]), b = index(after?.[part]);
    for (const [id, v] of b) { const w = a.get(id); if (w === undefined) out.push({ part, element: id, kind: 'added' }); else if (JSON.stringify(w) !== JSON.stringify(v)) out.push({ part, element: id, kind: 'changed' }); }
    for (const id of a.keys()) if (!b.has(id)) out.push({ part, element: id, kind: 'removed' });
    if (!a.size && !b.size && JSON.stringify(before?.[part] ?? null) !== JSON.stringify(after?.[part] ?? null)) {
      // no records with ids: report changed keys of nested maps (e.g. { values: { x: 1 } } → element 'x')
      const keys = keyDiff(before?.[part], after?.[part]);
      if (keys.length) out.push(...keys.map(k => ({ part, ...k })));
      else out.push({ part, element: '(całość)', kind: before?.[part] === undefined ? 'added' : after?.[part] === undefined ? 'removed' : 'changed' });
    }
  }
  return out;
}

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function keyDiff(a: unknown, b: unknown): { element: string; kind: ElementChange['kind'] }[] {
  if (!isMap(a) || !isMap(b)) return [];
  const out: { element: string; kind: ElementChange['kind'] }[] = [];
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[k], y = b[k];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    if (isMap(x) && isMap(y)) { const inner = keyDiff(x, y); out.push(...(inner.length ? inner : [{ element: k, kind: 'changed' as const }])); }
    else out.push({ element: k, kind: x === undefined ? 'added' : y === undefined ? 'removed' : 'changed' });
  }
  return out;
}

function index(v: Json | undefined): Map<string, unknown> {
  const m = new Map<string, unknown>();
  const walk = (x: unknown) => {
    if (Array.isArray(x)) { for (const e of x) { const id = idOf(e); if (id !== undefined) m.set(id, e); else walk(e); } return; }
    if (x && typeof x === 'object') Object.values(x).forEach(walk);
  };
  walk(v);
  return m;
}

/** Elements of `id` that changed between two states (for draft rebase conflict detection). */
export function changedElements(a: LoadedComponent | undefined, b: LoadedComponent | undefined): Set<string> {
  return new Set(elementDiff(a?.parts, b?.parts).map(c => c.element));
}
