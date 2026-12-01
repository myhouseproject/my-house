// "Why is this value what it is?" (E06-F02-S10): the chain of records behind a number, e.g.
//   R07.S2.netArea (model › surfaces, derived) ← P12 (plan › level, project) ← w1 (survey › measurements, measured, spec-r07)
// Built generically from the last engine outputs and the contracts (no plugin cooperation needed):
//   1. the start record = the output record whose contract key matches the element id of the URN;
//   2. its upstream references = URN-like strings inside the record ('plan#P12', 'ws/plan#P12.1'), explicit source
//      fields (source, sourceId, source_id, bind, quantityRef) and identifiers named in its expression/derivation that
//      match record keys of the component's upstream sources (connectors);
//   3. recurse (depth ≤ 6, each record once) until records with no further references – measured readings carry
//      their survey spec as `source`.
// Pure; used by the shell's WhyDialog. Each link names its owning component so the UI can open it.
import type { ComponentId, PortName, ProjectState, Urn } from '../core/model';
import type { TypeRegistry } from '../sdk/plugin';
import type { ContractRegistry } from '../contracts/index';

export interface WhyLink {
  depth: number;
  component: ComponentId;
  componentName: string;
  port: PortName;
  record: string;                       // record key inside the port payload
  urn: Urn;                             // 'ws/component#record'
  field?: string;
  value?: number | string;
  unit?: string;
  status?: string;
  derivation?: string;                  // expression / derivation text when the record carries one
  source?: string;                      // evidence: spec id, document, product, quantity ref …
  via?: 'start' | 'reference' | 'expression' | 'input';
}

const URN_RE = /^(?:[a-z0-9][\w-]*\/)?[a-z0-9][\w-]*#[\w][\w.:\-]*$/i;
const SOURCE_FIELDS = ['source', 'sourceId', 'source_id', 'bind', 'quantityRef', 'evidence', 'spec'];
const VALUE_FIELDS = ['value_mm', 'value', 'qty', 'area_m2', 'netArea_m2', 'grossArea_m2', 'length_mm', 'amount', 'thickness_mm'];
const frag = (s: string) => (s.includes('#') ? s.slice(s.lastIndexOf('#') + 1) : s);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function getPath(v: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (isObj(o) ? o[k] : undefined), v);
}

interface Ctx {
  state: ProjectState;
  outputs: Record<ComponentId, Record<PortName, unknown>>;
  registry: TypeRegistry;
  contracts: ContractRegistry;
}

interface Found { component: ComponentId; port: PortName; key: string; record: Record<string, unknown>; payload: unknown }

/** All keyed records of one component's outputs. */
function recordsOf(ctx: Ctx, component: ComponentId): Found[] {
  const lc = ctx.state.components[component];
  const plugin = lc && ctx.registry.get(lc.component.type.id);
  if (!plugin) return [];
  const out: Found[] = [];
  for (const decl of plugin.manifest.ports.outputs) {
    const payload = ctx.outputs[component]?.[decl.name];
    const c = ctx.contracts.resolve(decl.contract);
    if (!c?.collection || !c.key || payload === undefined) continue;
    const recs = getPath(payload, c.collection);
    if (!Array.isArray(recs)) continue;
    for (const r of recs) {
      if (!isObj(r)) continue;
      let key: string;
      try { key = frag(c.key(r)); } catch { continue; }
      out.push({ component, port: decl.name, key, record: r, payload });
    }
  }
  return out;
}

function pickValue(rec: Record<string, unknown>, field?: string): { field?: string; value?: number | string } {
  if (field) {
    const v = getPath(rec, field);
    if (typeof v === 'number' || typeof v === 'string') return { field, value: v };
  }
  for (const f of VALUE_FIELDS) if (typeof rec[f] === 'number') return { field: f, value: rec[f] as number };
  for (const [k, v] of Object.entries(rec)) if (typeof v === 'number') return { field: k, value: v };
  return {};
}

function unitOf(field?: string, rec?: Record<string, unknown>): string | undefined {
  if (!field) return undefined;
  if (field.endsWith('_mm')) return 'mm';
  if (field.endsWith('_m2')) return 'm²';
  if (field.endsWith('_m')) return 'm';
  if (field === 'qty' && typeof rec?.unit === 'string') return rec.unit as string;
  return undefined;
}

/** URN-like strings anywhere in a record (bounded scan). */
function urnRefs(rec: unknown, self: string, acc = new Set<string>(), depth = 0): Set<string> {
  if (depth > 4 || acc.size > 40) return acc;
  if (typeof rec === 'string') { if (URN_RE.test(rec) && frag(rec) !== self) acc.add(rec); return acc; }
  if (Array.isArray(rec)) { for (const x of rec.slice(0, 50)) urnRefs(x, self, acc, depth + 1); return acc; }
  if (isObj(rec)) for (const [k, v] of Object.entries(rec)) { if (k === 'outline' || k === 'polygon' || k === 'pieces') continue; urnRefs(v, self, acc, depth + 1); }
  return acc;
}

const tokens = (s: string | undefined): string[] => (s ? [...new Set(s.match(/[A-Za-z_][\w.]*/g) ?? [])] : []);

/** Upstream component ids of `id` (connector sources in the same workspace). */
function upstream(ctx: Ctx, id: ComponentId): { component: ComponentId; port: PortName }[] {
  const lc = ctx.state.components[id];
  if (!lc) return [];
  return lc.component.connectors.map(k => ({ component: String(k.source.component).split('/').pop()!, port: k.source.port }))
    .filter(x => ctx.state.components[x.component]);
}

export function whyChain(ctx: Ctx, start: { urn: Urn; field?: string; component?: ComponentId }, maxDepth = 6): WhyLink[] {
  const ws = ctx.state.workspace.id;
  const head = start.urn.includes('#') ? start.urn.slice(0, start.urn.indexOf('#')) : start.urn;
  const startComp = start.component ?? head.split('/').pop()!;
  const out: WhyLink[] = [];
  const seen = new Set<string>();
  const nameOf = (id: string) => ctx.state.components[id]?.component.name ?? id;

  const visit = (f: Found, depth: number, via: WhyLink['via'], field?: string) => {
    const sig = `${f.component}#${f.port}#${f.key}`;
    if (seen.has(sig) || depth > maxDepth) return;
    seen.add(sig);
    const v = pickValue(f.record, field);
    // per-field explanation published by the producer (e.g. floor plan rooms: why.clearHeight_mm)
    const fw = v.field ? (f.record.why as Record<string, { derivation?: string; source?: string }> | undefined)?.[v.field] : undefined;
    const derivation = fw?.derivation ?? ['expression', 'derivation', 'formula'].map(k => f.record[k]).find((x): x is string => typeof x === 'string');
    let source = fw?.source ?? SOURCE_FIELDS.map(k => f.record[k]).find((x): x is string => typeof x === 'string' && !URN_RE.test(x));
    if (!source && f.record.status === 'measured') {
      const spec = getPath(f.payload, 'spec.id');
      if (typeof spec === 'string') source = `${spec}/${f.key}`;
    }
    out.push({
      depth, component: f.component, componentName: nameOf(f.component), port: f.port, record: f.key, urn: `${ws}/${f.component}#${f.key}`,
      ...(v.field ? { field: v.field } : {}), ...(v.value !== undefined ? { value: v.value } : {}), ...(unitOf(v.field, f.record) ? { unit: unitOf(v.field, f.record) } : {}),
      ...(typeof f.record.status === 'string' ? { status: f.record.status } : {}), ...(derivation ? { derivation } : {}), ...(source ? { source } : {}), via,
    });
    // 1. explicit references (URNs and source fields that are URNs)
    for (const ref of urnRefs(f.record, f.key)) {
      const h = ref.slice(0, ref.indexOf('#')), comp = h.split('/').pop()!, el = frag(ref);
      if (h.includes('/') && h.split('/')[0] !== ws) continue;      // other workspace: not loaded here
      const target = recordsOf(ctx, comp).find(r => r.key === el || el.startsWith(r.key + '.'));
      if (target) visit(target, depth + 1, 'reference');
    }
    // 2. identifiers in expression / derivation matched against upstream record keys
    const ids = tokens(derivation);
    if (ids.length) {
      for (const up of upstream(ctx, f.component)) for (const r of recordsOf(ctx, up.component).filter(x => x.port === up.port)) {
        if (ids.some(t => t === r.key || t.startsWith(r.key + '.'))) visit(r, depth + 1, 'expression');
      }
    }
    // 3. same element id upstream (a surface computed from the plan's room R07 …)
    if (out.filter(l => l.depth === depth + 1).length === 0) {
      for (const up of upstream(ctx, f.component)) {
        const r = recordsOf(ctx, up.component).find(x => x.port === up.port && (x.key === f.key || f.key.startsWith(x.key + '.')));
        if (r) visit(r, depth + 1, 'input');
      }
    }
  };

  const el = frag(start.urn);
  const recs = recordsOf(ctx, startComp);
  const first = recs.find(r => r.key === el) ?? recs.find(r => el.startsWith(r.key + '.'));
  if (first) visit(first, 0, 'start', start.field ?? (el.startsWith(first.key + '.') ? el.slice(first.key.length + 1) : undefined));
  return out;
}
