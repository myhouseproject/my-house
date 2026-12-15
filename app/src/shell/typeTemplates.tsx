// Type templates in the shell (D-R2-05 / D-R2-12): a type contributes `plugin.templates[]` with
// `plan(state, opts, registry) → { label, commands, focus }`; the shell applies `commands` with ONE runtime.transact
// (one undo step) and opens `focus`. Room-scoped templates (bathroom fit-out) get the common room options:
//   { room, roomUrn, rooms: RoomSet source, level?: Geometry.Level source, surfaces?: SurfaceSet source, products? }.
// Listed on the "Nowy składnik" sheet (pick the room there) and in the editor ribbon when a room is selected
// ("Łazienka – wykończenie dla R07").
import { useState } from 'react';
import type { ComponentId, ProjectState, Urn } from '../core/model';
import type { ProjectRuntime } from '../core/runtime';
import type { TypeRegistry, TypeTemplate } from '../sdk/plugin';
import { Button, Select } from '../sdk/ui/kit';
import { roomCode } from '../sdk/roomCode';

export interface RoomRef { urn: Urn; id: string; /** the number the plan shows ("R07") */ code: string; name: string; component: ComponentId; port: string }
export interface TemplateEntry { typeId: string; template: TypeTemplate }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const contractId = (c: string) => c.split('@')[0];

export function allTemplates(registry: TypeRegistry): TemplateEntry[] {
  return registry.list().flatMap(p => (p.templates ?? []).map(template => ({ typeId: p.manifest.id, template })));
}

/** Rooms published by RoomSet outputs of the open workspace (first producer wins per room URN). */
export function roomsOf(state: ProjectState | null, outputs: Record<string, Record<string, unknown>>, registry: TypeRegistry): RoomRef[] {
  if (!state) return [];
  const out: RoomRef[] = [], seen = new Set<string>();
  // prefer the floor plans (the template wires level + rooms from the same plan), then any other RoomSet producer
  const comps = Object.values(state.components).filter(c => !c.component.lifecycle.deleted)
    .sort((a, b) => Number(b.component.type.id === 'myhouse.floorplan') - Number(a.component.type.id === 'myhouse.floorplan'));
  for (const lc of comps) {
    for (const o of registry.get(lc.component.type.id)?.manifest.ports.outputs ?? []) {
      if (contractId(o.contract) !== 'RoomSet') continue;
      const rooms = (outputs[lc.component.id]?.[o.name] as { rooms?: unknown[] } | undefined)?.rooms;
      for (const r of Array.isArray(rooms) ? rooms : []) {
        if (!isObj(r) || typeof r.urn !== 'string') continue;
        const id = typeof r.id === 'string' ? r.id : r.urn.split('#').pop()!;
        // one entry per room URN: a model re-publishes its floor plan's rooms under the plan's URNs, while two floor
        // plans (a house and a room on its own floor) may both have an R01
        if (seen.has(r.urn)) continue;
        seen.add(r.urn);
        // code = the number the plan shows (R07 for R01 renumbered to 7, #856); the id stays the value
        const code = roomCode({ id, ...(typeof r.number === 'number' ? { number: r.number } : {}) }) ?? id;
        out.push({ urn: r.urn, id, code, name: typeof r.name === 'string' ? r.name : id, component: lc.component.id, port: o.name });
      }
    }
  }
  return out;
}

/** Common room options for room-scoped templates. */
export function roomTemplateOptions(state: ProjectState, registry: TypeRegistry, room: RoomRef, locale: 'pl' | 'en') {
  const outOf = (contract: string, prefer?: ComponentId) => {
    const list = Object.values(state.components).filter(c => !c.component.lifecycle.deleted).flatMap(c =>
      (registry.get(c.component.type.id)?.manifest.ports.outputs ?? []).filter(o => contractId(o.contract) === contract).map(o => ({ component: c.component.id, port: o.name })));
    return list.find(x => x.component === prefer) ?? list[0];
  };
  const level = outOf('Geometry.Level', room.component), surfaces = outOf('SurfaceSet'), products = outOf('ProductRef');
  return {
    room: room.id, roomUrn: room.urn, rooms: { component: room.component, port: room.port }, locale,
    ...(level ? { level } : {}), ...(surfaces ? { surfaces } : {}), ...(products ? { products } : {}),
  };
}

/** Plan + apply as one changeset; returns the focus component (open it) or throws with the bus message. */
let running = false;
export async function runTemplate(runtime: ProjectRuntime, registry: TypeRegistry, entry: TemplateEntry, opts: Record<string, unknown>): Promise<ComponentId> {
  // one run at a time (a double click while the template's code loads would plan the same ids twice)
  if (running) throw new Error('A template is already being created');
  running = true;
  try {
    let state = runtime.getSnapshot().current, plan;
    // the plan may load its code first: plan again on the current state when the project changed meanwhile
    for (let tries = 0; ; tries++) {
      if (!state) throw new Error('Otwórz obszar roboczy');
      plan = await entry.template.plan(state, opts, registry);
      const now = runtime.getSnapshot().current;
      if (now === state || tries >= 2) break;
      state = now;
    }
    runtime.transact(plan.label, plan.commands as never);
    return plan.focus;
  } finally { running = false; }
}

/** "Szablony" block of the New component sheet. */
export function TemplatePicker({ registry, state, outputs, locale, onRun }: {
  registry: TypeRegistry; state: ProjectState | null; outputs: Record<string, Record<string, unknown>>; locale: 'pl' | 'en';
  onRun(entry: TemplateEntry, opts: Record<string, unknown>): void;
}) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const list = allTemplates(registry);
  const rooms = roomsOf(state, outputs, registry);
  // the only templates are wet-room/kitchen finishes: default to a sanitary room or kitchen by name, not the first room
  const [room, setRoom] = useState((rooms.find(x => /łazien|wc|toalet|kuchn|aneks/i.test(x.name)) ?? rooms[0])?.id ?? '');
  if (!list.length) return null;
  const r = rooms.find(x => x.id === room);
  return (
    <section className="sh-typegroup sh-templates" aria-label={t('Szablony', 'Templates')}>
      {rooms.length > 0
        ? <Select label={t('Pomieszczenie', 'Room')} value={room} onChange={setRoom} options={rooms.map(x => ({ value: x.id, label: `${x.code} · ${x.name}` }))} />
        : <p className="ds-hint">{t('Szablony pomieszczeń potrzebują rzutu z pomieszczeniami.', 'Room templates need a floor plan with rooms.')}</p>}
      {list.map(e => (
        <div key={e.typeId + e.template.id} className="sh-templates__row">
          <div className="ds-grow"><strong>{e.template.title[locale]}</strong><div className="ds-hint">{e.template.lead[locale]}</div></div>
          <Button size="sm" variant="primary" disabled={!r || !state} onClick={() => r && state && onRun(e, roomTemplateOptions(state, registry, r, locale))}>
            {r ? t(`Utwórz dla ${r.code}`, `Create for ${r.code}`) : t('Utwórz', 'Create')}
          </Button>
        </div>
      ))}
    </section>
  );
}
