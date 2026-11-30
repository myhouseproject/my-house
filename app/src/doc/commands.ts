// Rejestr komend (§5.13, §8.10): każda zmiana dokumentu to dane { type, ... }.
// Wykonanie zwraca nowy dokument i migawkę zmienionych elementów → undo bez pisania „odwrotności”.
// Komendy są serializowalne: szkic (draft) to lista komend odtwarzana na dokumencie bazowym.
import type { Claim, Doc, FileRef, Item, Measurement, Opening, Param, Spec, Status, Wall, Workspace } from './schema';
import { Doc as DocSchema } from './schema';
import { RANK } from './schema';
import { wallRun } from './derive';

export interface ClaimInput { status: Status; intent?: Claim['intent']; expression?: string; source_id?: string; note?: string }

export type Command =
  | { type: 'moveWall'; wall: string; delta: number; claim: ClaimInput; label?: string }
  | { type: 'setWallLine'; wall: string; value: number; claim: ClaimInput; label?: string }
  | { type: 'setThickness'; wall: string; value: number; claim: ClaimInput; label?: string }
  | { type: 'moveOpening'; opening: string; delta: number; claim: ClaimInput; label?: string }
  | { type: 'setOpeningParam'; opening: string; param: 'along' | 'width' | 'sill' | 'head'; value: number; claim: ClaimInput; label?: string }
  | { type: 'setMeasurement'; spec: string; key: string; patch: Partial<Pick<Measurement, 'status' | 'value' | 'pin' | 'expression'>>; label?: string }
  | { type: 'refresh'; stamps: Record<string, { inputs: string; on: string }>; label?: string }
  | { type: 'addWorkspace'; workspace: Workspace; label?: string }
  | { type: 'updateWorkspace'; id: string; patch: Partial<Omit<Workspace, 'id'>>; label?: string }
  | { type: 'removeWorkspace'; id: string; label?: string }
  | { type: 'addItem'; item: Item; spec?: Spec; label?: string }
  | { type: 'updateItem'; id: string; patch: Partial<Omit<Item, 'id' | 'type'>>; label?: string }
  | { type: 'removeItem'; id: string; label?: string }
  | { type: 'addFiles'; item: string; files: FileRef[]; label?: string }
  | { type: 'removeFile'; item: string; path: string; label?: string }
  | { type: 'addMeasurement'; spec: string; measurement: Measurement; label?: string }
  | { type: 'removeMeasurement'; spec: string; key: string; label?: string }
  | { type: 'setEvidence'; spec: string; evidence: string | null; label?: string };

const WORKSPACE_COMMANDS = new Set(['addWorkspace', 'updateWorkspace', 'removeWorkspace', 'addItem', 'updateItem', 'removeItem', 'addFiles', 'removeFile', 'addMeasurement', 'removeMeasurement', 'setEvidence']);
type WorkspaceCommand = Extract<Command, { type: 'addWorkspace' | 'updateWorkspace' | 'removeWorkspace' | 'addItem' | 'updateItem' | 'removeItem' | 'addFiles' | 'removeFile' | 'addMeasurement' | 'removeMeasurement' | 'setEvidence' }>;
export const isWorkspaceCommand = (c: Command): c is WorkspaceCommand => WORKSPACE_COMMANDS.has(c.type);

type Snapshot = Wall | Opening | Spec | Item[] | Workspace[] | Spec[];
export interface Applied { command: Command; before: Record<string, Snapshot>; on: string }

const claimOf = (c: Command): ClaimInput | undefined => ('claim' in c ? c.claim : undefined);
export { claimOf };

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Dopisanie twierdzenia i ustalenie wartości efektywnej wg pierwszeństwa statusów (ostatnie w danej randze wygrywa). */
export function addClaim(p: Param, value: number, input: ClaimInput, on: string): Param {
  const claim: Claim = { value: r1(value), status: input.status, on, by: 'owner',
    ...(input.intent ? { intent: input.intent } : {}), ...(input.expression ? { expression: input.expression } : {}),
    ...(input.source_id ? { source_id: input.source_id } : {}), ...(input.note ? { note: input.note } : {}) };
  const claims = [...p.claims, claim];
  // Rozstrzygnięcie: nowe twierdzenie wygrywa, chyba że istnieje silniejsze chronione (pomiar/zamówienie),
  // a zmiana nie jest świadomą decyzją (planowana zmiana / odblokowanie) – §3.3 i §5.6.
  const protectedRank = Math.max(0, ...p.claims.filter(c => c.status === 'measured' || c.status === 'ordered').map(c => RANK[c.status]));
  const deliberate = input.intent === 'change' || input.intent === 'unlock';
  const winner = deliberate || RANK[claim.status] >= protectedRank
    ? claim
    : p.claims.filter(c => RANK[c.status] === protectedRank).at(-1)!;
  return { ...p, value: winner.value, status: winner.status, claims };
}

function replace<T extends { id: string }>(list: T[], items: T[]): T[] {
  const map = new Map(items.map(i => [i.id, i]));
  return list.map(x => map.get(x.id) ?? x);
}

export function describe(c: Command): string {
  if (c.label) return c.label;
  const sign = (v: number) => (v > 0 ? '+' : '') + v.toLocaleString('pl-PL');
  switch (c.type) {
    case 'moveWall': return `Przesuń ${c.wall} o ${sign(c.delta)} mm`;
    case 'setWallLine': return `Oś ${c.wall} = ${c.value.toLocaleString('pl-PL')} mm`;
    case 'setThickness': return `Grubość ${c.wall} = ${c.value.toLocaleString('pl-PL')} mm`;
    case 'moveOpening': return `Przesuń ${c.opening} o ${sign(c.delta)} mm`;
    case 'setOpeningParam': return `${c.opening}.${c.param} = ${c.value.toLocaleString('pl-PL')} mm`;
    case 'setMeasurement': return `${c.spec}: ${c.key} → ${c.patch.status === 'measured' ? 'zatwierdzone' : c.patch.status === 'to_verify' ? 'do weryfikacji' : c.patch.pin ? 'pinezka na zdjęciu' : 'zmiana wartości'}`;
    case 'refresh': return `Zaktualizuj: ${Object.keys(c.stamps).join(', ')}`;
    case 'addWorkspace': return `Nowy projekt „${c.workspace.name}”`;
    case 'updateWorkspace': return `Projekt ${c.id}: zmiana ustawień`;
    case 'removeWorkspace': return `Usuń projekt ${c.id}`;
    case 'addItem': return `Nowy element „${c.item.name}”`;
    case 'updateItem': return c.patch.name ? `Zmiana nazwy na „${c.patch.name}”` : `Element ${c.id}: zmiana ustawień`;
    case 'removeItem': return `Usuń element ${c.id}`;
    case 'addFiles': return `Prześlij: ${c.files.map(f => f.name).join(', ')}`;
    case 'removeFile': return `Usuń plik ${c.path.split('/').pop()}`;
    case 'addMeasurement': return `Nowy odczyt „${c.measurement.label}”`;
    case 'removeMeasurement': return `${c.spec}: usuń odczyt ${c.key}`;
    case 'setEvidence': return c.evidence ? `Zdjęcie dowodu: ${c.evidence.split('/').pop()}` : 'Usuń zdjęcie dowodu';
  }
}

function applyWorkspace(doc: Doc, c: Command): Doc {
  const items = (fn: (i: Item) => Item) => doc.items.map(fn);
  const spec = (id: string, fn: (s: Spec) => Spec) => {
    if (!doc.specs.some(s => s.id === id)) throw new Error(`Nie ma inwentaryzacji ${id}`);
    return { ...doc, specs: doc.specs.map(s => (s.id === id ? fn(s) : s)) };
  };
  switch (c.type) {
    case 'addWorkspace':
      if (doc.workspaces.some(w => w.id === c.workspace.id)) throw new Error(`Projekt ${c.workspace.id} już istnieje`);
      return { ...doc, workspaces: [...doc.workspaces, c.workspace] };
    case 'updateWorkspace': return { ...doc, workspaces: doc.workspaces.map(w => (w.id === c.id ? { ...w, ...c.patch } : w)) };
    case 'removeWorkspace':
      if (doc.items.some(i => i.workspace === c.id)) throw new Error('Projekt zawiera elementy – najpierw je usuń lub przenieś');
      if (doc.workspaces.length === 1) throw new Error('To jedyny projekt');
      return { ...doc, workspaces: doc.workspaces.filter(w => w.id !== c.id) };
    case 'addItem':
      if (doc.items.some(i => i.id === c.item.id)) throw new Error(`Element ${c.item.id} już istnieje`);
      return { ...doc, items: [...doc.items, c.item], specs: c.spec ? [...doc.specs, c.spec] : doc.specs };
    case 'updateItem': return { ...doc, items: items(i => (i.id === c.id ? { ...i, ...c.patch } : i)) };
    case 'removeItem':
      return {
        ...doc,
        items: doc.items.filter(i => i.id !== c.id).map(i => (i.inputs?.includes(c.id) ? { ...i, inputs: i.inputs.filter(x => x !== c.id) } : i)),
        specs: doc.specs.filter(s => s.id !== c.id),
      };
    case 'addFiles': return { ...doc, items: items(i => (i.id === c.item ? { ...i, files: [...(i.files ?? []).filter(f => !c.files.some(n => n.path === f.path)), ...c.files] } : i)) };
    case 'removeFile': return { ...doc, items: items(i => (i.id === c.item ? { ...i, files: (i.files ?? []).filter(f => f.path !== c.path) } : i)) };
    case 'addMeasurement': return spec(c.spec, s => {
      if (s.measurements.some(m => m.key === c.measurement.key)) throw new Error(`Odczyt ${c.measurement.key} już istnieje`);
      return { ...s, measurements: [...s.measurements, c.measurement] };
    });
    case 'removeMeasurement': return spec(c.spec, s => ({ ...s, measurements: s.measurements.filter(m => m.key !== c.key) }));
    case 'setEvidence': return spec(c.spec, s => { const { evidence: _drop, ...rest } = s; return c.evidence ? { ...rest, evidence: c.evidence } : rest; });
    default: return doc;
  }
}

export function apply(doc: Doc, command: Command, on = new Date().toISOString().slice(0, 10)): { doc: Doc; applied: Applied } {
  if (isWorkspaceCommand(command)) {
    const next = applyWorkspace(doc, command);
    const check = DocSchema.safeParse(next);
    if (!check.success) throw new Error(check.error.issues[0]?.message ?? 'Niepoprawna zmiana');
    return { doc: next, applied: { command, before: { 'workspace:workspaces': doc.workspaces, 'workspace:items': doc.items, 'workspace:specs': doc.specs }, on } };
  }
  if (command.type === 'setMeasurement') {
    const spec = doc.specs.find(s => s.id === command.spec);
    if (!spec || !spec.measurements.some(m => m.key === command.key)) throw new Error(`Nie ma pomiaru ${command.spec}.${command.key}`);
    const next = { ...spec, measurements: spec.measurements.map(m => (m.key === command.key ? { ...m, ...command.patch } : m)) };
    return { doc: { ...doc, specs: doc.specs.map(s => (s.id === spec.id ? next : s)) }, applied: { command, before: { ['spec:' + spec.id]: spec }, on } };
  }
  if (command.type === 'refresh') {
    const items = doc.items.map(i => (command.stamps[i.id] ? { ...i, refreshed: command.stamps[i.id] } : i));
    return { doc: { ...doc, items }, applied: { command, before: { 'workspace:items': doc.items }, on } };
  }
  const before: Record<string, Snapshot> = {};
  const snap = (e: Wall | Opening) => { before[e.id] = e; };
  let walls = doc.walls, openings = doc.openings;

  if (command.type === 'moveWall' || command.type === 'setWallLine') {
    const run = wallRun(doc, command.wall);
    if (!run.length) throw new Error(`Nie ma ściany ${command.wall}`);
    const base = run.find(w => w.id === command.wall)!;
    const delta = command.type === 'moveWall' ? command.delta : command.value - base.line.value;
    const moved = run.map(w => { snap(w); return { ...w, line: addClaim(w.line, w.line.value + delta, command.claim, on) }; });
    walls = replace(walls, moved);
    // otwory w przesuwanej ścianie podążają za nią (oś i przekrój pochodzą ze ściany)
    const ids = new Set(run.map(w => w.id));
    const loose = openings.filter(o => ids.has(o.host) && o.cross_mm).map(o => {
      snap(o);
      return { ...o, cross_mm: [r1(o.cross_mm![0] + delta), r1(o.cross_mm![1] + delta)] as [number, number] };
    });
    openings = replace(openings, loose);
  } else if (command.type === 'setThickness') {
    const w = walls.find(x => x.id === command.wall);
    if (!w) throw new Error(`Nie ma ściany ${command.wall}`);
    snap(w);
    walls = replace(walls, [{ ...w, thickness: addClaim(w.thickness, command.value, command.claim, on) }]);
  } else {
    const o = openings.find(x => x.id === command.opening);
    if (!o) throw new Error(`Nie ma otworu ${command.opening}`);
    snap(o);
    const key = command.type === 'moveOpening' ? 'along' : command.param;
    const value = command.type === 'moveOpening' ? o.along.value + command.delta : command.value;
    openings = replace(openings, [{ ...o, [key]: addClaim(o[key], value, command.claim, on) }]);
  }
  return { doc: { ...doc, walls, openings }, applied: { command, before, on } };
}

export function revert(doc: Doc, applied: Applied): Doc {
  let out = doc;
  const elements: (Wall | Opening)[] = [];
  for (const [key, snap] of Object.entries(applied.before)) {
    if (key === 'workspace:items') out = { ...out, items: snap as Item[] };
    else if (key === 'workspace:workspaces') out = { ...out, workspaces: snap as Workspace[] };
    else if (key === 'workspace:specs') out = { ...out, specs: snap as Spec[] };
    else if (key.startsWith('spec:')) out = { ...out, specs: out.specs.map(s => (s.id === (snap as Spec).id ? (snap as Spec) : s)) };
    else elements.push(snap as Wall | Opening);
  }
  return {
    ...out,
    walls: replace(out.walls, elements.filter((i): i is Wall => 'axis' in i && 'line' in i)),
    openings: replace(out.openings, elements.filter((i): i is Opening => 'host' in i)),
  };
}

/** Odtworzenie szkicu: lista komend na dokumencie bazowym (deterministycznie, z zapisaną datą). */
export function replay(base: Doc, list: { command: Command; on: string }[]): { doc: Doc; applied: Applied[] } {
  let doc = base;
  const applied: Applied[] = [];
  for (const item of list) { const r = apply(doc, item.command, item.on); doc = r.doc; applied.push(r.applied); }
  return { doc, applied };
}

/** Wartość, której dotyczy komenda – do reguł statusu w edytorze (§5.6). */
export function targetParam(doc: Doc, c: Command): Param | undefined {
  if (c.type === 'setMeasurement' || c.type === 'refresh' || isWorkspaceCommand(c)) return undefined;
  if (c.type === 'moveWall' || c.type === 'setWallLine') return doc.walls.find(w => w.id === c.wall)?.line;
  if (c.type === 'setThickness') return doc.walls.find(w => w.id === c.wall)?.thickness;
  const o = doc.openings.find(x => x.id === c.opening);
  return o ? o[c.type === 'moveOpening' ? 'along' : c.param] : undefined;
}
