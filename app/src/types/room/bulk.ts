// "Room sheets for all rooms in one confirm" (E18-F01-S02): one changeset creating N room-sheet components, each
// with an element-filtered `rooms` connector to the same source; rooms that already have a sheet are skipped.
// Pure planner; the editor applies it through the optional `transact` host extra (INTERFACE_REQUESTS, R2 – C).
import type { Component, Json, ProjectState } from '../../core/model';
import { roomCode } from '../../sdk/roomCode';

export interface CommandInputLike { type: string; target: string; payload: Json; label?: string }
export interface TransactHost {
  /** Apply several commands as ONE changeset (one undo step). Requested host extra. */
  transact?(label: string, commands: CommandInputLike[]): string | void;
  /** Unfiltered payload of a connector's source output (room list behind an element filter). Requested host extra. */
  sourcePayload?(connectorId: string): unknown;
}

const frag = (urn: string) => urn.split('#').pop() ?? urn;
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function planRoomSheets(project: ProjectState, self: Component, locale: 'pl' | 'en', rooms?: { urn: string; id?: string; name: string }[]) {
  const ws = project.workspace.id;
  const src = self.connectors.find(k => k.target.port === 'rooms');
  const list = rooms ?? [];
  const existing = new Set<string>();
  for (const { component: c } of Object.values(project.components)) {
    if (c.type.id !== self.type.id || c.lifecycle.deleted) continue;
    for (const k of c.connectors) if (k.target.port === 'rooms' && k.filter?.kind === 'elements') for (const u of k.filter.urns) existing.add(frag(u));
  }
  const taken = new Set(Object.keys(project.components));
  const create: { id: string; name: string; room: string }[] = [], skipped: string[] = [];
  for (const r of list) {
    const id0 = roomCode(r) ?? frag(r.urn);
    if (existing.has(frag(r.urn))) { skipped.push(id0); continue; }
    let id = `karta-${slug(id0)}`, i = 2;
    while (taken.has(id)) id = `karta-${slug(id0)}-${i++}`;
    taken.add(id);
    create.push({ id, name: `${locale === 'pl' ? 'Karta' : 'Sheet'} ${id0} ${r.name}`.trim(), room: r.urn });
  }
  const commands: CommandInputLike[] = [];
  for (const c of create) {
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id: c.id, type: self.type.id, name: c.name, ...(self.folder ? { folder: self.folder } : {}) } });
    if (src) commands.push({ type: 'core.connect', target: `${ws}/${c.id}`, payload: { connector: { id: 'c-rooms', target: { port: 'rooms' }, source: src.source, policy: src.policy, filter: { kind: 'elements', urns: [c.room] } } as unknown as Json } });
    for (const k of self.connectors.filter(x => x.target.port !== 'rooms')) commands.push({ type: 'core.connect', target: `${ws}/${c.id}`, payload: { connector: { id: k.id, target: k.target, source: k.source, policy: k.policy === 'pinned' ? 'review' : k.policy } as unknown as Json } });
  }
  return { create, skipped, commands };
}
