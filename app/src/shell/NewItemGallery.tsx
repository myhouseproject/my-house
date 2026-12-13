// "New item" gallery (owner request 2026-12-10, modelled on the Fabric / Power BI "New item" dialog): a filter field,
// Favourites / All items, a Recents row, then every kind of item in categories that follow the product modules
// (Land, Building, Interior, Outputs, Files and measurements, Library). Each card has an icon, a name, one plain line
// on what it is for, and a star. Recents and favourites are kept on this device (localStorage).
import { useMemo, useState, type ReactNode } from 'react';
import type { ComponentTypePlugin } from '../sdk/plugin';
import { Button, I, Icon, SearchBox, Segmented, categoryToken, cx } from '../sdk/ui/kit';
import { useShell } from './context';
import { TypeIcon } from './common';
import type { StringKey } from './i18n';
import { ROOM_KINDS, kindOfCardId, roomCardId, type RoomKind } from './rooms/kinds';

/** Module groups, in the order they are shown. A type lands in a group by its manifest category. */
export const ITEM_GROUPS = [
  { id: 'land', cats: ['site'] },
  { id: 'building', cats: ['building'] },
  { id: 'interior', cats: ['interiors', 'services'] },
  { id: 'outputs', cats: ['deliverables', 'money', 'assistant'] },
  { id: 'sources', cats: ['sources'] },
  { id: 'library', cats: ['library'] },
] as const;
export type ItemGroupId = typeof ITEM_GROUPS[number]['id'];
/** Preferred order inside a group (the most used first); types not listed follow by name. */
const ORDER = ['site', 'map', 'terrain', 'surroundings', 'garden', 'floorplan', 'model', 'section', 'room', 'furnishing', 'kitchen', 'bathroom', 'cladding', 'lighting', 'plumbing',
  'schedule', 'costs', 'sheet', 'render', 'documents', 'underlay', 'survey', 'photos', 'library'];
const short = (typeId: string) => typeId.replace(/^myhouse\./, '');

export function groupOf(pl: ComponentTypePlugin): ItemGroupId {
  return ITEM_GROUPS.find(g => (g.cats as readonly string[]).includes(pl.manifest.category))?.id ?? 'library';
}

/** Types grouped for the gallery (planned types are left out: a kind is offered once its editor exists). */
export function groupTypes(list: ComponentTypePlugin[]): { id: ItemGroupId; types: ComponentTypePlugin[] }[] {
  const rank = (pl: ComponentTypePlugin) => { const i = ORDER.indexOf(short(pl.manifest.id)); return i < 0 ? ORDER.length : i; };
  return ITEM_GROUPS.map(g => ({
    id: g.id,
    types: list.filter(pl => pl.manifest.maturity !== 'planned' && groupOf(pl) === g.id).sort((a, b) => rank(a) - rank(b) || a.manifest.id.localeCompare(b.manifest.id)),
  })).filter(g => g.types.length);
}

// ---------- recents / favourites (this device) ----------
const RECENT_KEY = 'myhouse.newItem.recent', FAV_KEY = 'myhouse.newItem.fav';
const read = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } };
const write = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: not kept */ } };
/** Remember a kind of item that was just created (newest first, five kept). */
export function rememberRecentItem(typeId: string) { write(RECENT_KEY, [typeId, ...read(RECENT_KEY).filter(x => x !== typeId)].slice(0, 5)); }

/** One plain line on what a kind of item is for (falls back to the type's own description). */
export function itemDescription(t: (k: StringKey) => string, L: (v: ComponentTypePlugin['manifest']['description']) => string, pl: ComponentTypePlugin): string {
  const k = `item.d.${short(pl.manifest.id)}` as StringKey, s = t(k);
  return s === k ? L(pl.manifest.description) : s;
}

export function NewItemGallery({ types, onPick, extra, roomCards, focus }: {
  /** Workflow preset (shell/workflows.ts): these groups come first and the others start folded. */
  focus?: readonly ItemGroupId[];
  /** The kinds that may be created here (already filtered by the caller, e.g. "fits this source"). */
  types: ComponentTypePlugin[];
  /** false: no room cards (e.g. a new item for one particular source). onPick gets `room:<kind>` for a room card. */
  roomCards?: false;
  onPick(typeId: string): void;
  /** Ready-made sets, shown as the last category. */
  extra?: ReactNode;
}) {
  const { t, typeName, L } = useShell();
  const [q, setQ] = useState('');
  const [view, setView] = useState<'all' | 'fav'>('all');
  const [fav, setFav] = useState(() => read(FAV_KEY));
  const [closed, setClosed] = useState<Set<string>>(() => new Set(focus?.length ? [...ITEM_GROUPS.map(g => g.id as string), 'sets'].filter(id => !focus.includes(id as ItemGroupId)) : []));
  const desc = (pl: ComponentTypePlugin) => itemDescription(t, L, pl);
  const qq = q.trim().toLowerCase();
  const shown = useMemo(() => types.filter(pl => (view === 'all' || !!qq || fav.includes(pl.manifest.id))   // a typed keyword searches every kind (round 4)
    && (!qq || [typeName(pl.manifest.id), desc(pl), L(pl.manifest.description), t(`item.g.${groupOf(pl)}` as StringKey)].some(s => s.toLowerCase().includes(qq)))),
  [types, view, fav, qq]); // eslint-disable-line react-hooks/exhaustive-deps
  // room cards (owner request 2026-12-10): one per kind of room, at the top of Interior; offered when its tool is
  const roomName = (k: RoomKind) => t(`room.k.${k.id}` as StringKey), roomDesc = (k: RoomKind) => t(`room.d.${k.id}` as StringKey);
  const rooms = roomCards !== false ? ROOM_KINDS.filter(k => types.some(p => p.manifest.id === k.tool && p.manifest.maturity !== 'planned')
    && (view === 'all' || !!qq || fav.includes(roomCardId(k.id)))
    && (!qq || [roomName(k), roomDesc(k), t('item.g.interior'), t('room.cards')].some(s => s.toLowerCase().includes(qq)))) : [];
  const groups = groupTypes(shown);
  if (focus?.length) groups.sort((a, b) => Number(!focus.includes(a.id)) - Number(!focus.includes(b.id)));
  if (rooms.length && !groups.some(g => g.id === 'interior')) {
    const at = groups.findIndex(g => ITEM_GROUPS.findIndex(x => x.id === g.id) > ITEM_GROUPS.findIndex(x => x.id === 'interior'));
    groups.splice(at < 0 ? groups.length : at, 0, { id: 'interior', types: [] });
  }
  const recents = read(RECENT_KEY).map(id => {
    const k = kindOfCardId(id);
    if (k) return roomCards !== false && types.some(p => p.manifest.id === k.tool) ? { id, name: roomName(k), icon: <RoomIcon kind={k} size={20} /> } : undefined;
    const pl = types.find(p => p.manifest.id === id);
    return pl && pl.manifest.maturity !== 'planned' ? { id, name: typeName(id), icon: <TypeIcon typeId={id} tinted size={20} /> } : undefined;
  }).filter((x): x is { id: string; name: string; icon: JSX.Element } => !!x);
  const toggleFav = (id: string) => { const next = fav.includes(id) ? fav.filter(x => x !== id) : [...fav, id]; setFav(next); write(FAV_KEY, next); };
  const toggle = (id: string) => setClosed(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allIds = [...ITEM_GROUPS.map(g => g.id as string), 'sets'];
  const isOpen = (id: string) => !!qq || !closed.has(id);

  const card = (id: string, name: string, text: string, icon: ReactNode) => {
    const on = fav.includes(id);
    return (
      <div key={id} role="listitem" className="sh-ni-card">
        <button type="button" className="sh-ni-card__main" data-testid={`type-${id}`} onClick={() => onPick(id)}>
          <span className="sh-ni-card__top"><span className="sh-ni-card__name">{name}</span>{icon}</span>
          <span className="ds-hint">{text}</span>
        </button>
        <button type="button" className={cx('sh-ni-card__star', on && 'is-on')} aria-pressed={on} aria-label={t(on ? 'ni.unfav' : 'ni.fav', { name })} title={t(on ? 'ni.unfav' : 'ni.fav', { name })} onClick={() => toggleFav(id)}>
          <Icon d={I.star} size={16} />
        </button>
      </div>
    );
  };
  const section = (id: string, title: string, lead: string, body: ReactNode) => (
    <section key={id} className="sh-ni-group" aria-labelledby={`ni-h-${id}`}>
      <h3 className="ds-h3 sh-ni-group__h" id={`ni-h-${id}`}>
        <button type="button" aria-expanded={isOpen(id)} disabled={!!qq} onClick={() => toggle(id)} data-testid={`ni-group-${id}`}>
          <Icon d={isOpen(id) ? I.chevronDown : I.chevronRight} size={16} />{title}
        </button>
      </h3>
      <div hidden={!isOpen(id)}><p className="ds-hint sh-ni-group__lead">{lead}</p>{body}</div>
    </section>
  );

  return (
    <div className="sh-ni">
      <div className="sh-ni-bar">
        <Segmented<'all' | 'fav'> label={t('ni.view')} value={view} onChange={v => setView(v)} options={[{ value: 'fav', label: t('ni.favourites'), icon: I.star }, { value: 'all', label: t('ni.all') }]} />
        <span className="ds-grow" />
        <div className="sh-ni-filter"><SearchBox label={t('ni.filter')} placeholder={t('ni.filter')} value={q} onChange={setQ} autoFocus /></div>
      </div>

      {!qq && view === 'all' && recents.length > 0 && (
        <section className="sh-ni-recents" aria-labelledby="sh-ni-h-recent">
          <h3 className="ds-h3 sh-ni-group__h" id="sh-ni-h-recent"><span>{t('ni.recents')}</span></h3>
          <div className="sh-ni-recents__row" role="list">
            {recents.map(r => (
              <div key={r.id} role="listitem"><button type="button" className="sh-ni-recent" data-testid={`ni-recent-${r.id}`} onClick={() => onPick(r.id)}>
                {r.icon}<span>{r.name}</span>
              </button></div>
            ))}
          </div>
        </section>
      )}

      <div className="sh-ni-allhead">
        <h3 className="ds-h3">{view === 'fav' ? t('ni.favourites') : t('ni.allCategories')}</h3>
        {!qq && <span className="sh-ni-allhead__btns">
          <Button size="sm" onClick={() => setClosed(new Set())}>{t('ni.expandAll')}</Button>
          <Button size="sm" onClick={() => setClosed(new Set(allIds))}>{t('ni.collapseAll')}</Button>
        </span>}
      </div>

      {groups.map(g => section(g.id, t(`item.g.${g.id}` as StringKey), t(`item.gl.${g.id}` as StringKey), <>
        {g.id === 'interior' && rooms.length > 0 && <>
          <h4 className="sh-ni-sub">{t('room.cards')}</h4>
          <p className="ds-hint sh-ni-group__lead">{t('room.cardsLead')}</p>
          <div className="sh-ni-cards" role="list" data-testid="ni-rooms">
            {rooms.map(k => card(roomCardId(k.id), roomName(k), roomDesc(k), <RoomIcon kind={k} />))}
          </div>
          {g.types.length > 0 && <h4 className="sh-ni-sub">{t('room.tools')}</h4>}
        </>}
        {g.types.length > 0 && <div className="sh-ni-cards" role="list">
          {g.types.map(pl => card(pl.manifest.id, typeName(pl.manifest.id), desc(pl), <TypeIcon typeId={pl.manifest.id} tinted size={18} />))}
        </div>}
      </>))}
      {!groups.length && !rooms.length && <p className="ds-hint">{view === 'fav' && !fav.length ? t('ni.noFav') : t('create.noTypes')}</p>}
      {extra && !qq && view === 'all' && section('sets', t('ni.sets'), t('ni.setsLead'), extra)}
    </div>
  );
}

/** Icon of a room card, tinted like the Interior item kinds. */
function RoomIcon({ kind, size = 18 }: { kind: RoomKind; size?: number }) {
  const cat = categoryToken('interiors');
  return <span className="sh-ticon" style={{ background: cat.tint, color: cat.color }} aria-hidden="true"><Icon d={kind.icon} size={size} /></span>;
}
