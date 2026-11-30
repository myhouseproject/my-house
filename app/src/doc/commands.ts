// Rejestr komend (§5.13, §8.10): każda zmiana dokumentu to dane { type, ... }.
// Wykonanie zwraca nowy dokument i migawkę zmienionych elementów → undo bez pisania „odwrotności”.
// Komendy są serializowalne: szkic (draft) to lista komend odtwarzana na dokumencie bazowym.
import type { Claim, Doc, Opening, Param, Status, Wall } from './schema';
import { RANK } from './schema';
import { wallRun } from './derive';

export interface ClaimInput { status: Status; intent?: Claim['intent']; expression?: string; source_id?: string; note?: string }

export type Command =
  | { type: 'moveWall'; wall: string; delta: number; claim: ClaimInput; label?: string }
  | { type: 'setWallLine'; wall: string; value: number; claim: ClaimInput; label?: string }
  | { type: 'setThickness'; wall: string; value: number; claim: ClaimInput; label?: string }
  | { type: 'moveOpening'; opening: string; delta: number; claim: ClaimInput; label?: string }
  | { type: 'setOpeningParam'; opening: string; param: 'along' | 'width' | 'sill' | 'head'; value: number; claim: ClaimInput; label?: string };

export interface Applied { command: Command; before: Record<string, Wall | Opening>; on: string }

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
  }
}

export function apply(doc: Doc, command: Command, on = new Date().toISOString().slice(0, 10)): { doc: Doc; applied: Applied } {
  const before: Record<string, Wall | Opening> = {};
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
  const items = Object.values(applied.before);
  return {
    ...doc,
    walls: replace(doc.walls, items.filter((i): i is Wall => 'axis' in i && 'line' in i)),
    openings: replace(doc.openings, items.filter((i): i is Opening => 'host' in i)),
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
  if (c.type === 'moveWall' || c.type === 'setWallLine') return doc.walls.find(w => w.id === c.wall)?.line;
  if (c.type === 'setThickness') return doc.walls.find(w => w.id === c.wall)?.thickness;
  const o = doc.openings.find(x => x.id === c.opening);
  return o ? o[c.type === 'moveOpening' ? 'along' : c.param] : undefined;
}
