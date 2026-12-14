// Workspace templates (E02-F04-S01, E01-F03-S03 "Start from"): several components plus their connectors created in ONE
// changeset (one undo step). Wiring is resolved from the manifests (first output whose contract satisfies an input of
// the next component), so templates keep working while types add ports; an edge that cannot be wired is reported.
// Pure: returns commands for runtime.transact – no runtime access here.
import type { ComponentId, Json, ProjectState } from '../core/model';
import type { TypeRegistry } from '../sdk/plugin';
import { contractsCompatible } from './canvas/graph';
import { STARTING_POINT_KEY, startingPointOfTemplate, startingPointSettings, type StartingPoint } from '../flows/stages';

export type TemplateId = 'new-house' | 'plot-house' | 'existing-pdf' | 'measure' | 'blank-plot' | 'one-room' | 'installations';

interface Node { key: string; type: string; name: { pl: string; en: string } }
interface TemplateDef {
  id: TemplateId;
  title: { pl: string; en: string };
  lead: { pl: string; en: string };
  /** What to do next (toast after creation). */
  next: { pl: string; en: string };
  /** Component the "next step" points at – the start opens its editor directly (not the connections canvas). */
  focus: string;
  /** The primary start (shown first, highlighted). */
  primary?: boolean;
  nodes: Node[];
  edges: [from: string, to: string][];
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'new-house', focus: 'plan', primary: true,
    title: { pl: 'Nowy dom (projekt od zera)', en: 'New house (design from scratch)' },
    lead: { pl: 'Projektujesz nowy dom: rzut parteru, model budynku i zestawienie pomieszczeń – zaczynasz od rysowania ścian.', en: 'Designing a new house: ground floor plan, building model and room schedule – start by drawing walls.' },
    next: { pl: 'Następny krok: narysuj ściany zewnętrzne narzędziem Ściana (W) – wpisuj długości, np. 12 ⏎ 9 ⏎.', en: 'Next step: draw the exterior walls with the Wall tool (W) – type the lengths, e.g. 12 ⏎ 9 ⏎.' },
    nodes: [
      { key: 'plan', type: 'myhouse.floorplan', name: { pl: 'Rzut parteru', en: 'Ground floor plan' } },
      { key: 'model', type: 'myhouse.model', name: { pl: 'Model budynku', en: 'Building model' } },
      { key: 'schedule', type: 'myhouse.schedule', name: { pl: 'Zestawienie pomieszczeń', en: 'Room schedule' } },
    ],
    edges: [['plan', 'model'], ['model', 'schedule']],
  },
  {
    // task flow "New house on a plot" (#750): the plot-first start, now one optional task flow instead of the default
    id: 'plot-house', focus: 'site',
    title: { pl: 'Nowy dom na działce', en: 'New house on a plot' },
    lead: { pl: 'Działka, rzut parteru, model budynku i zestawienie pomieszczeń – zacznij od działki albo od ścian, w dowolnej kolejności.', en: 'Plot, ground floor plan, building model and room schedule – start with the plot or the walls, in any order.' },
    next: { pl: 'Utworzono puste elementy. Otwórz dowolny z nich – działkę albo rzut – kolejność należy do Ciebie.', en: 'Empty items created. Open any of them – the plot or the floor plan – the order is up to you.' },
    nodes: [
      { key: 'site', type: 'myhouse.site', name: { pl: 'Działka', en: 'Site' } },
      { key: 'plan', type: 'myhouse.floorplan', name: { pl: 'Rzut parteru', en: 'Ground floor plan' } },
      { key: 'model', type: 'myhouse.model', name: { pl: 'Model budynku', en: 'Building model' } },
      { key: 'schedule', type: 'myhouse.schedule', name: { pl: 'Zestawienie pomieszczeń', en: 'Room schedule' } },
    ],
    edges: [['plan', 'model'], ['model', 'schedule']],   // the plot is placed over the building by the user (#795), never linked silently
  },
  {
    id: 'existing-pdf', focus: 'docs',
    title: { pl: 'Istniejący dom z PDF', en: 'Existing house from PDF' },
    lead: { pl: 'Masz projekt lub inwentaryzację w PDF – zaczniesz od podkładu i rzutu.', en: 'You have drawings as PDF – start from an underlay and a floor plan.' },
    next: { pl: 'Następny krok: dodaj plik PDF w składniku „Dokumenty”.', en: 'Next step: add the PDF to “Documents”.' },
    nodes: [
      { key: 'docs', type: 'myhouse.documents', name: { pl: 'Dokumenty', en: 'Documents' } },
      { key: 'underlay', type: 'myhouse.underlay', name: { pl: 'Podkład PDF', en: 'PDF underlay' } },
      { key: 'plan', type: 'myhouse.floorplan', name: { pl: 'Rzut · Parter', en: 'Floor plan · Ground' } },
      { key: 'model', type: 'myhouse.model', name: { pl: 'Model budynku', en: 'Building model' } },
      { key: 'schedule', type: 'myhouse.schedule', name: { pl: 'Zestawienie pomieszczeń', en: 'Room schedule' } },
    ],
    edges: [['docs', 'underlay'], ['underlay', 'plan'], ['plan', 'model'], ['model', 'schedule']],
  },
  {
    id: 'measure', focus: 'survey',
    title: { pl: 'Pomiar na miejscu', en: 'Measure on site' },
    lead: { pl: 'Mierzysz dom taśmą lub dalmierzem – wymiary trafiają prosto do rzutu.', en: 'You measure with a tape or laser – readings flow into the floor plan.' },
    next: { pl: 'Następny krok: wpisz pierwszy wymiar w „Inwentaryzacji”.', en: 'Next step: enter the first reading in “Survey”.' },
    nodes: [
      { key: 'survey', type: 'myhouse.survey', name: { pl: 'Inwentaryzacja', en: 'Survey' } },
      { key: 'plan', type: 'myhouse.floorplan', name: { pl: 'Rzut · Parter', en: 'Floor plan · Ground' } },
      { key: 'model', type: 'myhouse.model', name: { pl: 'Model budynku', en: 'Building model' } },
      { key: 'schedule', type: 'myhouse.schedule', name: { pl: 'Zestawienie pomieszczeń', en: 'Room schedule' } },
    ],
    edges: [['survey', 'plan'], ['plan', 'model'], ['model', 'schedule']],
  },
  {
    id: 'blank-plot', focus: 'site',
    title: { pl: 'Działka i zagospodarowanie', en: 'Plot and site layout' },
    lead: { pl: 'Zaczynasz od działki: granice w metrach (albo z mapy), budynek na działce, ukształtowanie terenu.', en: 'Start from the plot: boundaries in metres (or from a map), the building on the plot, terrain.' },
    next: { pl: 'Następny krok: narysuj granice działki (wpisz boki w metrach albo „Prostokąt 25 × 40 m”) lub dodaj mapę w „Dokumentach działki”.', en: 'Next step: draw the plot boundary (type the sides in metres or “Rectangle 25 × 40 m”) or add a map to “Plot documents”.' },
    nodes: [
      { key: 'docs', type: 'myhouse.documents', name: { pl: 'Dokumenty działki', en: 'Plot documents' } },
      { key: 'site', type: 'myhouse.site', name: { pl: 'Działka', en: 'Site' } },
    ],
    edges: [['docs', 'site']],
  },
  {
    id: 'one-room', focus: 'plan',   // usability round 2: open the drawing ("Room by size" waits on the empty plan), not an empty room sheet
    title: { pl: 'Tylko jedno pomieszczenie', en: 'One room only' },
    lead: { pl: 'Remontujesz jedno pomieszczenie – pomiar i karta pomieszczenia.', en: 'Renovating one room – survey and a room sheet.' },
    next: { pl: 'Następny krok: wpisz wymiary pomieszczenia (szerokość × długość w świetle) albo narysuj ściany.', en: 'Next step: type the room’s inside size (width × length) or draw the walls.' },
    nodes: [
      { key: 'survey', type: 'myhouse.survey', name: { pl: 'Inwentaryzacja pomieszczenia', en: 'Room survey' } },
      { key: 'plan', type: 'myhouse.floorplan', name: { pl: 'Rzut pomieszczenia', en: 'Room plan' } },
      { key: 'room', type: 'myhouse.room', name: { pl: 'Pomieszczenie', en: 'Room' } },
    ],
    edges: [['survey', 'plan'], ['plan', 'room'], ['survey', 'room']],
  },
  {
    // workflow "Installations only" (2026-12-12): an electrician's scheme needs no walls – board, circuits and points
    id: 'installations', focus: 'scheme',
    title: { pl: 'Tylko instalacje', en: 'Installations only' },
    lead: { pl: 'Schemat elektryczny bez ścian: rozdzielnica, obwody i punkty – w pomieszczeniach umieścisz je później.', en: 'An electrical scheme without walls: board, circuits and points – place them in rooms later.' },
    next: { pl: 'Następny krok: dodaj obwód i punkty w schemacie.', en: 'Next step: add a circuit and its points to the scheme.' },
    nodes: [{ key: 'scheme', type: 'myhouse.lighting', name: { pl: 'Schemat elektryczny', en: 'Electrical scheme' } }],
    edges: [],
  },
];

export const templateById = (id: string) => TEMPLATES.find(t => t.id === id);

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'item';

export interface TemplatePlan {
  label: string;
  commands: { type: string; target: string; payload: Json }[];
  /** template key → created component id */
  created: Record<string, ComponentId>;
  wired: { from: ComponentId; to: ComponentId; port: string }[];
  skipped: { from: string; to: string; reason: string }[];
  next: string;
  focus: ComponentId;
  /** ux-v2 S5: the project's starting point (written to workspace.settings.startingPoint in the same changeset). */
  startingPoint: StartingPoint;
}

export function planTemplate(id: TemplateId, state: ProjectState, registry: TypeRegistry, locale: 'pl' | 'en', folder?: string): TemplatePlan {
  const def = templateById(id);
  if (!def) throw new Error(`Unknown template ${id}`);
  const ws = state.workspace.id;
  const taken = new Set(Object.keys(state.components));
  const created: Record<string, ComponentId> = {};
  const commands: TemplatePlan['commands'] = [];
  for (const n of def.nodes) {
    const base = slug(n.name.en);
    let cid = base;
    for (let i = 2; taken.has(cid); i++) cid = `${base}-${i}`;
    taken.add(cid); created[n.key] = cid;
    const planned = !registry.get(n.type) || registry.get(n.type)!.manifest.maturity === 'planned';
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id: cid, type: n.type, name: n.name[locale], ...(folder ? { folder } : {}), ...(planned && !registry.get(n.type) ? { planned: true } : {}) } });
  }
  const wired: TemplatePlan['wired'] = [], skipped: TemplatePlan['skipped'] = [];
  const usedIds = new Map<string, Set<string>>();
  for (const [fk, tk] of def.edges) {
    const fn = def.nodes.find(n => n.key === fk)!, tn = def.nodes.find(n => n.key === tk)!;
    const fm = registry.get(fn.type)?.manifest, tm = registry.get(tn.type)?.manifest;
    if (!fm || !tm) { skipped.push({ from: fk, to: tk, reason: 'type not installed' }); continue; }
    let found: { out: string; inp: string; policy: string } | undefined;
    for (const inp of tm.ports.inputs) {
      const out = fm.ports.outputs.find(o => contractsCompatible(o.contract, inp.contract));
      if (out && !wired.some(w => w.to === created[tk] && w.port === inp.name && (inp.cardinality === '1' || inp.cardinality === '0..1'))) { found = { out: out.name, inp: inp.name, policy: inp.defaultPolicy }; break; }
    }
    if (!found) { skipped.push({ from: fk, to: tk, reason: `no ${fm.id} output fits an input of ${tm.id}` }); continue; }
    const ids = usedIds.get(created[tk]) ?? new Set<string>();
    let kid = `c-${found.inp}`;
    for (let i = 2; ids.has(kid); i++) kid = `c-${found.inp}-${i}`;
    ids.add(kid); usedIds.set(created[tk], ids);
    commands.push({ type: 'core.connect', target: `${ws}/${created[tk]}`, payload: { connector: { id: kid, target: { port: found.inp }, source: { component: created[fk], port: found.out }, policy: found.policy } as unknown as Json } });
    wired.push({ from: created[fk], to: created[tk], port: found.inp });
  }
  // S5: record the starting point once (the first template applied to a project decides it; later ones keep it)
  const sp = startingPointOfTemplate(id);
  if (state.workspace.settings?.[STARTING_POINT_KEY] === undefined) commands.push({ type: 'core.updateWorkspace', target: `${ws}/`, payload: { patch: { settings: startingPointSettings(state.workspace.settings, sp) } } as unknown as Json });
  return { startingPoint: sp, label: locale === 'pl' ? `Szablon „${def.title.pl}”` : `Template “${def.title.en}”`, commands, created, wired, skipped, next: def.next[locale], focus: created[def.focus] };
}
