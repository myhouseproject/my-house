// New component: 3-step sheet Type → Inputs → Details (ux.md §4.6, E01-F04-S03). Every step except Type is
// skippable; the Inputs step preselects the single obvious source per port by contract compatibility.
import { workflowOf } from './workflows';
import { bindUndo, bindUndoSince } from './undoBind';
import { useEffect, useMemo, useState } from 'react';
import type { ComponentId } from '../core/model';
import type { RuntimeSnapshotEx } from '../runtime/runtime';
import { storeyLinkCommands } from '../sdk/storeys';
import { connectReason } from '../core/runtime';
import type { ComponentTypePlugin, InputPortDecl } from '../sdk/plugin';
import { Banner, Button, Dialog, I, Input, Pill, Select, cx, useToast } from '../sdk/ui/kit';
import { useShell } from './context';
import { PortLabel, TypeIcon, folderPath } from './common';
import { contractsCompatible } from './canvas/graph';
import { R } from './router';
import { TemplatePicker, runTemplate } from './typeTemplates';
import { MODE_LABEL, authoringOf } from '../sdk/authoring';
import type { AuthoringMode } from '../sdk/plugin';
import { typeHasImporter } from '../sdk/importers';
import { pickAndImport } from './import/importHost';
import { sourceBindingsFor } from './editor/sourceSlot';
import { NewItemGallery, itemDescription, rememberRecentItem } from './NewItemGallery';
import { kindOfCardId } from './rooms/kinds';
import { loadCommandBodies } from '../sdk/define';
import { LOGICAL_ITEMS, catalogWiring, hasRoomFor, isRoomTool, kindForTool, sameRoomTool, placementsWiring, planNewRoom, roomInputOf, roomSettingsOf, surfacesWiring, type RoomSource } from './rooms/plan';
import { roomsOf } from './typeTemplates';
import type { StringKey } from './i18n';

type Choice = Record<string, string>; // port → 'componentId::port' | ''

export function NewComponentSheet() {
  const s = useShell();
  const { t, overlays, registry, L, snap, runtime, navigate, isPhone, locale } = s;
  const preset = overlays.newComponent;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [type, setType] = useState<string>('');
  const [choice, setChoice] = useState<Choice>({});
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  /** AUTHORING-MODES rule 3: how the new component is started (z pliku / z YAML / rysuj / formularz / ze źródła). */
  const [startMode, setStartMode] = useState<AuthoringMode>('draw');
  /** No-duplication rule (owner 2026-12-12): a room card in a workspace that already has rooms asks which room it is
   *  (the house's walls are used, not drawn again); an interior item with no room anywhere offers "Create room walls". */
  const [roomPick, setRoomPick] = useState<string | null>(null);
  const [noRoom, setNoRoom] = useState<string>('');
  const toast = useToast();
  const plugin = type ? registry.get(type) : undefined;
  const live = s.liveComponents();

  const planSources = (p: InputPortDecl) => candidates(p).filter(c => live.find(l => l.component.id === c.comp)?.component.type.id === 'myhouse.floorplan');
  /** Quantities: a cost estimate (or list) that takes several reads every item with quantities by default. */
  const isQty = (p: InputPortDecl) => /n$/.test(p.cardinality ?? '') && p.contract.split('@')[0] === 'Quantities';
  const allSources = (p: InputPortDecl) => (isQty(p) ? candidates(p) : planSources(p));
  const allLabel = (p: InputPortDecl) => t(isQty(p) ? 'new.allQuantities' : 'new.allPlans');
  const candidates = (p: InputPortDecl) => live.flatMap(lc => (registry.get(lc.component.type.id)?.manifest.ports.outputs ?? [])
    .filter(o => contractsCompatible(o.contract, p.contract))
    .map(o => ({ value: `${lc.component.id}::${o.name}`, label: `${lc.component.name} · ${L(o.label)}`, comp: lc.component.id })));

  /** A room card: the room on its own floor (own floor plan + tool, one undo step), then its start view. */
  const houseRooms = useMemo(() => roomsOf(snap.current, snap.outputs, registry), [snap.current, snap.outputs, registry]); // eslint-disable-line react-hooks/exhaustive-deps
  const createRoom = async (cardId: string, src?: RoomSource & { name: string }, own = false) => {
    const kind = kindOfCardId(cardId) ?? (registry.get(cardId) ? kindForTool(cardId) : undefined), state0 = snap.current;
    if (!kind || busy) return;
    const roomName = kind.id !== 'room' ? t(`room.k.${kind.id}` as StringKey) : t('new.roomName');
    // the workspace already has rooms: ask which one first (or a new room on its own floor)
    if (!src && !own && houseRooms.length && (!preset?.ws || state0?.workspace.id === preset.ws)) { setRoomPick(cardId); return; }
    setBusy(true);
    try {
      if (preset?.ws && state0?.workspace.id !== preset.ws) await runtime.openWorkspace(preset.ws);
      await loadCommandBodies(registry);   // the room set writes to several item types (lazy command bodies)
      const state = runtime.getSnapshot().current;
      if (!state) throw new Error(t('new.workspaceFirst'));
      const p = planNewRoom(state, registry, kind, { room: src?.name ?? roomName, walls: t('room.wallsItem', { room: '{room}' }), label: t('room.created', { room: '{room}' }), catalog: t('cat.title'), model: t('new.roomModel', { room: '{room}' }) }, { source: src, consumer: preset?.consumer });
      runtime.transact(p.label, p.commands as never);
      rememberRecentItem(cardId);
      toast({ text: p.label, action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
      preset?.onCreated?.(p.tool);
      overlays.closeNew();
      setRoomPick(null); setNoRoom(''); setBusy(false);
      navigate(R.component(state.workspace.id, p.tool, src ? undefined : { dialog: 'room' }));
    } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); setBusy(false); }
  };

  const pickType = (id: string) => {
    if (kindOfCardId(id)) { void createRoom(id); return; }
    const pl = registry.get(id); if (!pl) return;
    // an item that stands in a room, with no room anywhere in the workspace, is not created loose
    // (only against the workspace the item goes into; create() checks again after opening another one)
    if (snap.current && (!preset?.ws || preset.ws === snap.current.workspace.id) && !hasRoomFor(snap.current, registry, id)) { setNoRoom(id); return; }
    setType(id);
    setStartMode(pl.manifest.capabilities.some(c => c === 'editor2d' || c === 'editor3d') ? 'draw' : 'form');
    const ch: Choice = {};
    const ri = roomInputOf(registry, id), inRoom = !!ri;
    let usedSource = false;
    for (const p of pl.manifest.ports.inputs) {
      if (preset?.source && !usedSource && contractsCompatible(preset.source.contract, p.contract)) { ch[p.name] = `${preset.source.component}::${preset.source.port}`; usedSource = true; continue; }
      // an item that stands in a room never reads another room's tool by default (Pro can still pick one)
      const roomsFrom = ri && ch[ri.name] ? ch[ri.name].split('::')[0] : undefined;
      const cs = candidates(p).filter(c => !inRoom || !snap.current || !isRoomTool(snap.current, registry, c.comp)
        || sameRoomTool(snap.current, registry, snap.outputs as never, c.comp, roomsFrom));
      const suggested = pl.manifest.suggestedSources?.find(x => x.port === p.name);
      const bySuggestion = suggested ? cs.filter(c => live.find(l => l.component.id === c.comp)?.component.type.id === suggested.fromType && c.value.endsWith('::' + suggested.fromPort)) : [];
      ch[p.name] = bySuggestion.length === 1 ? bySuggestion[0].value : cs.length === 1 ? cs[0].value : '';
    }
    // usability round 4: an input that takes several storeys (levels, rooms) reads every floor plan by default, so a
    // 3D model or a room table covers the whole house instead of one storey (a room table fed by the building model
    // keeps that source)
    for (const p of pl.manifest.ports.inputs) {
      if (!ch[p.name] && isQty(p) && candidates(p).length > 1) { ch[p.name] = ALL_PLANS; continue; }
      if (ch[p.name] || !/n$/.test(p.cardinality ?? '') || (p.name !== 'rooms' && p.name !== 'levels')) continue;
      if (p.name === 'rooms' && ch.semantic) continue;
      // round 7: with a second 3D model (or a model plus a plan) in the workspace the room table had no single
      // candidate and stayed empty ("Connect the building model in Dependencies"); the floor plans are the obvious source
      const plans = planSources(p);
      if (plans.length > 1) ch[p.name] = ALL_PLANS;
      else if (plans.length === 1) ch[p.name] = plans[0].value;
    }
    setChoice(ch);
    const base = L(pl.manifest.name);
    const taken = new Set(live.map(l => l.component.name));
    let n = base, i = 2; while (taken.has(n)) n = `${base} ${i++}`;
    setName(n);
    // Basic goes straight to the name: the obvious sources are already chosen. The connection step shows only when a
    // required input has several candidates and none is obvious (or always in Pro).
    const unsure = pl.manifest.ports.inputs.some(p => p.required && !ch[p.name] && candidates(p).length !== 1);
    setStep(pl.manifest.ports.inputs.length && (s.prefsState.mode === 'pro' || unsure) ? 2 : 3);
  };

  useEffect(() => {
    if (!preset) return;
    setShowAll(false); setFolder(preset.folder ?? ''); setBusy(false); setType(''); setChoice({}); setStep(1); setRoomPick(null); setNoRoom('');
    if (preset.type) pickType(preset.type);
  }, [preset]); // eslint-disable-line react-hooks/exhaustive-deps

  const fits = (pl: ComponentTypePlugin) =>
    (!preset?.source || pl.manifest.ports.inputs.some(p => contractsCompatible(preset.source!.contract, p.contract))) &&
    (!preset?.consumer || pl.manifest.ports.outputs.some(o => contractsCompatible(o.contract, preset.consumer!.contract)));
  const types = useMemo(() => registry.list().filter(pl => {
    return showAll || fits(pl);
  }), [showAll, preset, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!preset) return null;
  const ws = snap.current?.workspace;
  const close = () => overlays.closeNew();

  const create = async (openAfter: boolean) => {
    if (!plugin || !name.trim()) return;
    setBusy(true);
    try {
      if (preset.ws && ws?.id !== preset.ws) await runtime.openWorkspace(preset.ws);
      { const st = runtime.getSnapshot().current;
        if (st && !hasRoomFor(st, registry, type)) { setNoRoom(type); setStep(1); setBusy(false); return; } }
      const undoFrom = runtime.getSnapshot().undo.length;
      const before = new Set(Object.keys(runtime.getSnapshot().current?.components ?? {}));
      const id: ComponentId = runtime.createComponent({ type, name: name.trim(), folder: folder || undefined, ...(type === 'myhouse.floorplan' ? { settings: nextStorey(runtime.getSnapshot(), name.trim()) } : {}) });
      for (const [port, v] of Object.entries(choice)) {
        if (!v || v === ALL_PLANS) continue;
        const [component, srcPort] = v.split('::');
        const req = { target: { component: id, port }, source: { component, port: srcPort } };
        const chk = runtime.canConnect(req);
        if (chk.ok) runtime.connect(req);
        else toast({ text: `${t('new.notConnected')} ${connectReason(chk, locale)}`.trim(), tone: 'danger' });
      }
      // "All floor plans": one connector per storey
      for (const p of plugin.manifest.ports.inputs) {
        if (choice[p.name] !== ALL_PLANS) continue;
        for (const c of allSources(p)) {
          const [component, srcPort] = c.value.split('::');
          const req = { target: { component: id, port: p.name }, source: { component, port: srcPort } };
          if (runtime.canConnect(req).ok) runtime.connect(req);
        }
      }
      // usability round 2: when the workspace has no Catalog yet, an item that takes products gets one (with the basic
      // products) and uses it. With a Catalog present, the source picker above already offered it (and "None" stays None).
      { const st = runtime.getSnapshot().current;
        const hasLib = !!st && Object.values(st.components).some(c => !c.component.lifecycle.deleted && c.component.type.id === 'myhouse.library');
        if (st && !hasLib) { const cmds = catalogWiring(st, registry, id, type, t('cat.title')).filter(c => c.type !== 'core.connect' || !choice[((c.payload as { connector: { target: { port: string } } }).connector.target.port)]);
          if (cmds.length) runtime.transact(t('cat.created'), cmds as never); } }
      // tiles lie on the drawn walls: a 3D model of the floor plans gives them the surfaces (no room typed twice)
      { const st = runtime.getSnapshot().current, cmds = st ? surfacesWiring(st, registry, id, type, t('new.houseModel')) : [];
        if (cmds.length) runtime.transact(t('new.surfacesLinked'), cmds as never); }
      // what it places shows on the floor plan of its room (the house plan, not only the item's own view)
      { const st = runtime.getSnapshot().current, cmds = st ? placementsWiring(st, registry, id, type) : [];
        if (cmds.length) runtime.transact(t('new.onPlan'), cmds as never); }
      if (preset.consumer) {
        const out = plugin.manifest.ports.outputs.find(o => contractsCompatible(o.contract, preset.consumer!.contract));
        const req = { target: { component: preset.consumer.component, port: preset.consumer.port }, source: { component: id, port: out?.name ?? '' } };
        const chk = out ? runtime.canConnect(req) : { ok: false, reason: t('new.noCompatibleOutput') };
        if (chk.ok) runtime.connect(req);
        else toast({ text: `${t('new.notConnected')} ${connectReason(chk, locale)}`.trim(), tone: 'danger' });
      }
      // a new storey joins the room tables and 3D models that already read the other floor plans (round 5)
      if (type === 'myhouse.floorplan') {
        const st = runtime.getSnapshot().current, links = st ? storeyLinkCommands(st as never, type, id, st.workspace.id) : [];
        if (links.length) runtime.transact(t('new.storeyLinked'), links as never);
      }
      rememberRecentItem(type);
      // usability round 3: say which helper items came along (testers found a Catalog they never asked for)
      const extra = Object.values(runtime.getSnapshot().current?.components ?? {})
        .filter(c => c.component.id !== id && !before.has(c.component.id) && !c.component.lifecycle.deleted).map(c => c.component.name);
      toast({ text: t('new.created', { name: name.trim() }) + (extra.length ? ` ${t('new.alsoAdded', { names: extra.join(', ') })}` : ''), action: { label: t('c.undo'), onClick: bindUndoSince(runtime, t, undoFrom) } });
      preset.onCreated?.(id);
      close();
      const wsId = preset.ws ?? runtime.getSnapshot().current?.workspace.id;
      if (openAfter && wsId) {
        if (startMode === 'yaml') navigate(R.component(wsId, id, { dialog: 'text' }));
        else if (startMode === 'form') navigate(R.component(wsId, id, { pane: 'props' }));
        else if (startMode === 'capture') navigate(R.capture(type));
        else navigate(R.component(wsId, id));
        if (startMode === 'file') pickAndImport({ component: id });
        if (startMode === 'external') sourceBindingsFor(type)[0]?.start({ ws: wsId, type, component: id, locale });
      }
    } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); setBusy(false); }
  };

  // an item that stands in a room is never created without one: with several rooms to choose from, a choice is needed
  const ri = plugin ? roomInputOf(registry, type) : undefined;
  const roomMissing = !!ri && ri.contract.startsWith('RoomSet') && !choice[ri.name] && !LOGICAL_ITEMS.has(type);   // the electrical scheme needs no room
  const steps: [1 | 2 | 3, string][] = [[1, t('new.step.type')], [2, t('new.step.inputs')], [3, t('new.step.details')]];
  const noWs = !ws && !preset.ws;
  const footer = (
    <>
      {step > 1 && !preset.type && <Button variant="ghost" icon={I.chevronLeft} onClick={() => setStep(step === 3 && plugin?.manifest.ports.inputs.length ? 2 : 1)}>{t('c.back')}</Button>}
      <span className="ds-grow" />
      {!isPhone && <Button onClick={close}>{t('c.cancel')}</Button>}
      {step === 2 && <Button onClick={() => setStep(3)}>{t('c.next')}</Button>}
      {!isPhone && step >= 2 && <Button disabled={!name.trim() || busy || noWs || roomMissing} onClick={() => create(false)}>{t('new.create')}</Button>}
      {step >= 2 && <Button variant="primary" iconRight={I.chevronRight} loading={busy} disabled={!name.trim() || noWs || roomMissing} data-testid="new-create-open" onClick={() => create(true)}>{t('new.createOpen')}</Button>}
    </>
  );

  return (
    <Dialog open onClose={close} title={t('new.title')} width={step === 1 ? 960 : 720} closeLabel={t('c.close')} footer={step === 1 ? undefined : footer}
      subtitle={step === 1 || s.prefsState.mode !== 'pro' ? undefined : <ol className="sh-steps" aria-label={t('new.title')}>{steps.map(([n, label], i) => (
        <li key={n} className={cx(step === n && 'is-current', step > n && 'is-done')} aria-current={step === n ? 'step' : undefined}>
          {i > 0 && <span className="sh-steps__line" aria-hidden="true" />}
          <button type="button" disabled={!type || (n === 2 && !plugin?.manifest.ports.inputs.length)} onClick={() => setStep(n)}><span className="sh-steps__n">{n}</span>{label}</button>
        </li>))}</ol>}>
      {noWs && <Banner tone="warning" glyph="⚠">{t('new.workspaceFirst')}</Banner>}
      {preset.source && <Banner tone="accent" glyph="→">{t('cv.quickAdd', { port: preset.source.port })}</Banner>}

      {step === 1 && noRoom && (() => {
        const pl = registry.get(noRoom);
        return (
          <div className="sh-noroom" data-testid="new-no-room">
            <Banner tone="warning" glyph="⚠">{t('new.noRoom', { item: pl ? L(pl.manifest.name) : noRoom })}</Banner>
            <div className="ds-row">
              <Button variant="primary" loading={busy} data-testid="new-create-room-walls" onClick={() => void createRoom(noRoom, undefined, true)}>{t('new.createRoomWalls')}</Button>
              <Button variant="ghost" onClick={() => setNoRoom('')}>{t('c.back')}</Button>
            </div>
          </div>
        );
      })()}
      {step === 1 && !noRoom && roomPick && (
        <div className="sh-roompick" data-testid="new-room-pick">
          <p className="ds-caps">{t('new.whichRoom')}</p>
          <p className="ds-hint">{t('new.whichRoomD')}</p>
          <div className="sh-rs-use" role="list">
            {houseRooms.map(r => (
              <div key={r.urn} role="listitem">
                <button type="button" className="sh-rs-use__room" data-testid={`new-room-${r.id}`} disabled={busy}
                  onClick={() => void createRoom(roomPick, { component: r.component, port: r.port, urn: r.urn, id: r.id, name: r.name })}>
                  <strong>{r.name}</strong> <span className="ds-muted">{r.id} · {t('room.useIn', { item: snap.current?.components[r.component]?.component.name ?? r.component })}</span>
                </button>
              </div>
            ))}
          </div>
          <div className="ds-row">
            <Button data-testid="new-room-own" loading={busy} onClick={() => void createRoom(roomPick, undefined, true)}>{t('new.roomOwnFloor')}</Button>
            <Button variant="ghost" onClick={() => setRoomPick(null)}>{t('c.back')}</Button>
          </div>
        </div>
      )}
      {step === 1 && !noRoom && !roomPick && <>
        {(preset.source || preset.consumer) && <label className="sh-check"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> {t('c.all')}</label>}
        <NewItemGallery types={types} onPick={pickType} focus={preset.source || preset.consumer ? undefined : workflowOf(snap.current?.workspace.settings)?.focus} roomCards={preset.source || preset.consumer ? false : undefined} extra={!preset.source && !preset.consumer ? (
          <TemplatePicker registry={registry} state={snap.current} outputs={snap.outputs} locale={locale} onRun={async (e, opts) => {
            try {
              const focus = await runTemplate(runtime, registry, e, opts);
              rememberRecentItem(e.typeId);
              toast({ text: e.template.title[locale] || e.template.title.en, action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
              close();
              const wsId = runtime.getSnapshot().current?.workspace.id;
              if (wsId) navigate(R.component(wsId, focus));
            } catch (err) { toast({ text: (err as Error).message, tone: 'danger' }); }
          }} />) : undefined} />
      </>}

      {step >= 2 && plugin && (
        <div className="sh-chosen">
          <TypeIcon typeId={type} tinted />
          <span className="ds-grow"><strong>{L(plugin.manifest.name)}</strong> <span className="ds-muted">· {itemDescription(t, L, plugin)}</span></span>
          {!preset.type && <Button size="sm" variant="ghost" onClick={() => setStep(1)}>{t('new.change')}</Button>}
        </div>
      )}

      {step === 2 && plugin && <>
        <p className="ds-caps">{t('c.inputs')} <span className="ds-muted" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>– {t('new.inputsLead')}</span></p>
        {!plugin.manifest.ports.inputs.length && <p className="ds-hint">{t('new.noInputs')}</p>}
        <div className="sh-inputs">
          {/* acceptance-5: Basic shows what a homeowner needs – required inputs and the ones already filled; the rest of
              the wiring is listed in Pro */}
          {plugin.manifest.ports.inputs.filter(p => s.prefsState.mode === 'pro' || p.required || choice[p.name]).map(p => {
            const cs = candidates(p);
            return (
              <div key={p.name} className="sh-inputrow">
                <div className="sh-inputrow__label">
                  <PortLabel contract={p.contract} label={L(p.label)} fill={choice[p.name] ? 'filled' : p.required ? 'ring' : 'hollow'} />
                  <Pill tone={p.required ? 'warning' : 'neutral'}>{p.required ? t('new.required') : t('new.optional')}</Pill>
                </div>
                {cs.length ? (
                  <Select label={L(p.label)} hideLabel value={choice[p.name] ?? ''} onChange={v => setChoice({ ...choice, [p.name]: v })} placeholder={t('c.none')} options={[...(/n$/.test(p.cardinality ?? '') && allSources(p).length > 1 ? [{ value: ALL_PLANS, label: allLabel(p) }] : []), ...cs.map(c => ({ value: c.value, label: c.label }))]} />
                ) : <p className="ds-hint" style={{ margin: 0 }}>{t('new.noneYet')}</p>}
              </div>
            );
          })}
        </div>
        {s.prefsState.mode !== 'pro' && plugin.manifest.ports.inputs.some(p => !p.required && !choice[p.name]) && <p className="ds-hint" data-testid="new-more-inputs">{t('new.moreInPro', { n: plugin.manifest.ports.inputs.filter(p => !p.required && !choice[p.name]).length })}</p>}
        {roomMissing && <p className="ds-hint" data-testid="new-pick-room">{t('new.pickRoom')}</p>}
        {Object.values(choice).some(Boolean) && <p className="ds-hint">✓ {t('new.suggested')}</p>}
      </>}

      {step === 3 && plugin && <>
        <form onSubmit={e => { e.preventDefault(); void create(true); }} className="sh-details">
          <Input label={t('c.name')} value={name} onChange={e => setName(e.target.value)} data-autofocus />
          <Select label={t('c.folder')} value={folder} onChange={setFolder}
            options={[{ value: '', label: t('c.noFolder') }, ...(ws?.folders ?? []).map(f => ({ value: f.id, label: folderPath(ws!.folders, f.id) }))]} />
          <fieldset className="sh-startmodes"><legend>{locale === 'pl' ? 'Jak zaczniesz?' : 'How will you start?'}</legend>
            {authoringOf(plugin, typeHasImporter(plugin.manifest.id, plugin)).filter(m => m !== 'assistant' && (s.prefsState.mode === 'pro' || m !== 'yaml')).map(m => {
              const ext = m === 'external' ? sourceBindingsFor(plugin.manifest.id) : [];
              return <label key={m} className="sh-radio"><input type="radio" name="startmode" checked={startMode === m} disabled={m === 'external' && !ext.length} onChange={() => setStartMode(m)} /> {MODE_LABEL[m].verb[locale]}{m === 'external' && !ext.length ? (locale === 'pl' ? ' (brak źródeł)' : ' (no sources)') : ''}</label>;
            })}
          </fieldset>
        </form>
        {Object.entries(choice).filter(([, v]) => v).length > 0 && (
          <div className="ds-row">{Object.entries(choice).filter(([, v]) => v).map(([port, v]) => {
            const decl = plugin.manifest.ports.inputs.find(p => p.name === port)!;
            const src = live.find(l => l.component.id === v.split('::')[0]);
            return <Pill key={port} tone="accent" glyph="→">{L(decl.label)} {t('new.from', { name: v === ALL_PLANS ? allLabel(decl) : src?.component.name ?? v })}</Pill>;
          })}</div>
        )}
      </>}
    </Dialog>
  );
}

/** Usability round 4: a second floor plan is the next storey up (its own id, its name, above the highest one),
 *  not another "Ground floor" at 0 m that the room table and the 3D model merge with the first. */
const ALL_PLANS = '*all-floor-plans';
type Snap = RuntimeSnapshotEx;
export function nextStorey(snap: Snap, name: string): Record<string, string | number> {
  const st = snap.current; if (!st) return {};
  // a room's own walls (a one-room workspace) are not a storey: the first house plan there is the ground floor
  const own = new Set(Object.values(st.components).map(c => roomSettingsOf(c.component.settings)?.plan).filter(Boolean));
  const levels = Object.values(st.components).filter(c => !c.component.lifecycle.deleted && c.component.type.id === 'myhouse.floorplan' && !own.has(c.component.id))
    .map(c => (snap.outputs?.[c.component.id] as { level?: { level?: { id?: string; elevation_mm?: number; wall_top_mm?: number } } } | undefined)?.level?.level
      ?? { id: typeof c.component.settings?.level === 'string' ? c.component.settings.level : 'L0', elevation_mm: typeof c.component.settings?.elevation === 'number' ? c.component.settings.elevation : 0 });
  if (!levels.length) return {};   // the first plan keeps the 'Ground floor' default
  const ids = new Set(levels.map(l => l.id));
  let n = levels.length; while (ids.has(`L${n}`)) n++;
  const top = Math.max(...levels.map(l => (l.elevation_mm ?? 0) + (l.wall_top_mm ?? 2950)));
  // a name the user typed names the storey; the generated "Floor plan 2" does not
  const typed = !/^floor plan( \d+)?$/i.test(name.trim());
  return { level: `L${n}`, levelName: typed ? name : `Floor ${n}`, elevation: Math.round(top) };
}
