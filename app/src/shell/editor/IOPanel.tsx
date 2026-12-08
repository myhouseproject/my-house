// Inputs & outputs panel (ux.md §4.8, E05-F04-S01) – built by the shell for every editor: per input port its
// connectors with source, policy, status and actions (Open source, Change source…, Edit mapping…, Live / Review / Pin,
// Accept, Show in canvas, Disconnect); "Connect…" and "Create source…" for empty ports; per output "used by N" with
// each consumer's status. Hovering (or focusing) an input row reports the element URNs that came through that wire
// (onHighlight) so the editor canvas can highlight them.
import { bindUndo } from '../undoBind';
import { useEffect, useState } from 'react';
import type { ComponentId, Connector, Json, Urn } from '../../core/model';
import { Button, Dialog, I, Menu, Pill, StatusPill, cx, useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { connectOneStep } from '../connect';
import { PortLabel } from '../common';
import { contractsCompatible, contractsMappable } from '../canvas/graph';
import { R } from '../router';
import { MappingDialogSlot } from './mappingSlot';
import { sourceCandidates } from '../../flows/sources';
import { ImpactReportView } from '../impactView';
import { connectReason, errorText, type ImpactReport } from '../../core/runtime';
import { ext } from '../rt';

/** Element URNs inside a payload (record `urn` fields and Scene3D `pick`s), capped. */
export function urnsIn(payload: unknown, cap = 2000): Urn[] {
  const out = new Set<Urn>();
  const walk = (v: unknown) => {
    if (out.size >= cap || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach(walk); return; }
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if ((k === 'urn' || k === 'pick') && typeof x === 'string' && x.includes('#')) out.add(x);
      else if (x && typeof x === 'object') walk(x);
    }
  };
  walk(payload);
  return [...out];
}

type Pick = { port: string; contract: string; replace?: Connector };

export function IOPanel({ id, onHighlight, readOnly }: { id: ComponentId; onHighlight?(urns: Urn[]): void; readOnly?: boolean }) {
  const { t, snap, registry, runtime, navigate, L, locale, overlays, prefsState } = useShell();
  // Basic shows parts and states; port kinds, field matching and the connections view are Pro details
  const pro = prefsState.mode === 'pro';
  const toast = useToast();
  const [pick, setPick] = useState<Pick | null>(null);
  const [mapping, setMapping] = useState<Connector | null>(null);
  // E06-F02-S06: what accepting the pending source changes would do, computed in shadow (never persisted)
  const [shadow, setShadow] = useState<string>('');
  const rx = ext(runtime);
  // E04-F03-S01: read-only references to other workspaces (library) – default pinned, update with impact first
  const extList = rx.externalComponents?.() ?? [];
  const extUpdates = rx.externalUpdates?.() ?? [];
  const [update, setUpdate] = useState<NonNullable<typeof extUpdates>[number] | null>(null);
  const [updImpact, setUpdImpact] = useState<ImpactReport | null>(null);
  useEffect(() => {
    setUpdImpact(null);
    if (!update) return;
    let live = true;
    void runtime.impact([{ type: 'core.pin', target: `${ws}/${update.component}`, payload: { connectorId: update.connectorId, outputHash: update.outputHash, label: update.to } }])
      .then(r => { if (live) setUpdImpact(r); }, () => { if (live) setUpdImpact({ items: [], problemsAdded: [], problemsRemoved: [] }); });
    return () => { live = false; };
  }, [update]); // eslint-disable-line react-hooks/exhaustive-deps
  const libraries = snap.workspaces.filter(w => w.id !== snap.current?.workspace.id && w.kind === 'library');
  useEffect(() => { if (pick) for (const w of libraries) if (!extList.some(e => e.workspace === w.id)) void rx.reloadExternal?.(w.id); }, [pick]); // eslint-disable-line react-hooks/exhaustive-deps
  const stale = snap.statuses[id]?.freshness === 'stale';
  // one truth with the part's state (project tables, status bar): a connection waits for review only while the engine
  // reports this part as not up to date – a stored hash alone never contradicts "Up to date"
  const engineBehind = stale || snap.statuses[id]?.freshness === 'pinned-behind';
  useEffect(() => {
    setShadow('');
    if (!stale || !rx.shadow || readOnly) return;
    let live = true;
    const h = setTimeout(() => { void rx.shadow!(id).then(r => { if (live) setShadow(r.text); }, () => undefined); }, 300);
    return () => { live = false; clearTimeout(h); };
  }, [id, stale, snap.outputs]); // eslint-disable-line react-hooks/exhaustive-deps
  const ws = snap.current!.workspace.id;
  const comps = snap.current!.components;
  const c = comps[id].component;
  const m = registry.get(c.type.id)?.manifest;
  const policyLabel = { live: t('k.live'), review: t('k.review'), pinned: `📌 ${t('k.pinned')}` } as const;
  const consumers = (port: string) => Object.values(comps).filter(d => !d.component.lifecycle.deleted).flatMap(d => d.component.connectors.filter(k => String(k.source.component) === id && k.source.port === port).map(k => ({ d: d.component, k })));
  const undoToast = (text: string) => toast({ text, action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
  const guard = (fn: () => void) => { try { fn(); } catch (e) { toast({ text: `${t('err.action')} ${errorText(e, locale)}`, tone: 'danger' }); } };
  const brokenReason = (k: Connector) => snap.problems.find(p => p.id === `${id}:broken:${k.id}`)?.message;
  /** Two connections of one input from parts with the same name: tell them apart by what each provides. */
  const nameOf = (k: Connector) => comps[String(k.source.component)]?.component.name ?? String(k.source.component);
  const dupName = (ks: Connector[], k: Connector) => ks.filter(x => nameOf(x) === nameOf(k)).length > 1;
  const srcPortLabel = (k: Connector) => {
    const src = comps[String(k.source.component)];
    const o = src ? registry.get(src.component.type.id)?.manifest.ports.outputs.find(x => x.name === k.source.port) : undefined;
    return o ? L(o.label) : k.source.port;
  };
  const payloadOf = (k: Connector) => snap.outputs[String(k.source.component).split('/').pop()!]?.[k.source.port];

  // compatible sources first (exact, then bridged minors), field-mapped Tables in a collapsed advanced group; never a
  // source downstream of this component (it would close a loop)
  const groups = pick ? sourceCandidates(snap.current!, registry, { component: id, port: pick.port, contract: pick.contract }) : { compatible: [], mapped: [] };

  const isCurrent = (cid: string, port: string) => !!pick?.replace && String(pick.replace.source.component) === cid && pick.replace.source.port === port;
  /** The source already feeds this input (another connector of the same port) – shown with a badge, not offered again. */
  const lastId = (x: unknown) => String(x).split('/').pop()!;
  const isConnected = (cid: string, port: string) => !!pick && c.connectors.some(k => k.target.port === pick.port && k.source.port === port && (String(k.source.component) === cid || lastId(k.source.component) === lastId(cid)));
  const taken = (cid: string, port: string) => isCurrent(cid, port) || isConnected(cid, port);
  const badge = (cid: string, port: string) => (taken(cid, port) ? <Pill tone="success" glyph="✓">{t('io.alreadyConnected')}</Pill> : null);
  const choose = (comp: { id: string; name: string }, outPort: string) => {
    const p = pick!;
    const req = { target: { component: id, port: p.port }, source: { component: comp.id, port: outPort } };
    if (p.replace) {
      // Change source: disconnect + connect as ONE undo step; the bus validates the new connector like a new connect
      const k = p.replace;
      const next: Connector = { id: k.id, target: k.target, source: { component: comp.id, port: outPort }, policy: k.policy, ...(k.mapping ? { mapping: k.mapping } : {}) };
      try {
        runtime.transact(t('io.changedSource', { src: comp.name }), [
          { type: 'core.disconnect', target: `${ws}/${id}`, payload: { connectorId: k.id } },
          { type: 'core.connect', target: `${ws}/${id}`, payload: { connector: next as unknown as Json } },
        ]);
        setPick(null); undoToast(t('io.changedSource', { src: comp.name }));
      } catch (e) { toast({ text: `${t('cv.refused')}: ${errorText(e, locale)}`, tone: 'danger' }); }
      return;
    }
    const chk = runtime.canConnect(req);
    if (!chk.ok) { toast({ text: `${t('cv.refused')}: ${connectReason(chk, locale)}${chk.cyclePath ? ' ' + chk.cyclePath.map(x => comps[x]?.component.name ?? x).join(' → ') : ''}`, tone: 'danger' }); return; }
    // ux-v2 S6e: connect (and pin) as one undo step – the toast's Undo removes the connection
    void connectOneStep(runtime, req).then(kid => {
      setPick(null); undoToast(t('cv.connected', { src: comp.name, dst: c.name }));
      // E04-F02-S07: a mapped connector opens the field mapping editor right away
      const srcOut = registry.get(comp.id in comps ? comps[comp.id].component.type.id : '')?.manifest.ports.outputs.find(o => o.name === outPort);
      if (srcOut && contractsMappable(srcOut.contract, p.contract)) {
        const k = runtime.component(id)?.component.connectors.find(x => x.id === kid);
        if (k) setMapping(k);
      }
    }, e => guard(() => { throw e; }));
  };

  const mapSrc = mapping ? comps[String(mapping.source.component)] : undefined;
  const mapSrcPort = mapSrc ? registry.get(mapSrc.component.type.id)?.manifest.ports.outputs.find(o => o.name === mapping!.source.port) : undefined;
  const mapPort = mapping ? m?.ports.inputs.find(p => p.name === mapping.target.port) : undefined;

  return (
    <div className="sh-io" onMouseLeave={() => onHighlight?.([])}>
      <h3 className="ds-caps">{t('c.inputs')}</h3>
      {!m?.ports.inputs.length && <p className="ds-hint">{t('io.noInputs')}</p>}
      {m?.ports.inputs.map(p => {
        const ks = c.connectors.filter(k => k.target.port === p.name);
        return (
          <section key={p.name} className="sh-io__port" aria-label={L(p.label)}>
            <PortLabel contract={p.contract} label={L(p.label)} fill={ks.length ? 'filled' : p.required ? 'ring' : 'hollow'} />
            {ks.map(k => {
              const ref = String(k.source.component);
              const src = ref.includes('/') ? undefined : comps[ref];
              const xref = ref.includes('/') && !ref.startsWith(ws + '/') ? extList.find(e => e.ref === ref) : undefined;
              const xup = xref ? extUpdates.find(u => u.component === id && u.connectorId === k.id) : undefined;
              const reason = brokenReason(k);
              const broken = !!reason || (!ref.includes('/') && (!src || !!src.component.lifecycle.deleted));
              const srcHash = src?.component.state?.outputs[k.source.port]?.hash;
              const behind = engineBehind && !broken && !!srcHash && (k.policy === 'review' ? k.accepted?.outputHash !== srcHash : k.policy === 'pinned' ? !!k.pin && k.pin.outputHash !== srcHash : false);
              const hl = () => onHighlight?.(urnsIn(payloadOf(k)));
              return (
                <div key={k.id} className={cx('sh-io__row', broken && 'is-broken')} onMouseEnter={hl} onFocus={hl} data-connector={k.id}>
                  <span className="ds-grow sh-io__src" title={reason}>
                    <span className="sh-strong">{src?.component.name ?? xref?.name ?? ref}</span>
                    {ref.includes('/') && !ref.startsWith(ws + '/') && <span className="ds-muted"> ↗ {xref?.workspaceName ?? ref.split('/')[0]} · {locale === 'pl' ? 'tylko do odczytu' : 'read-only'}</span>}
                    {k.filter?.kind === 'elements' && <span className="ds-muted"> · {k.filter.urns.map(u => u.split('#')[1]).join(', ')}</span>}
                    {dupName(ks, k) && <span className="ds-muted"> · {srcPortLabel(k)}</span>}
                    {k.mapping && pro && <span className="ds-muted"> · {t('io.mapped')}</span>}
                  </span>
                  {broken ? <Pill tone="danger" glyph="✕">{t('io.broken')}</Pill> : behind ? <Pill tone="warning" glyph="↻">{k.policy === 'pinned' ? t('io2.keptOlder') : t('io2.newVersion')}</Pill> : <Pill tone="success" glyph="✓">{policyLabel[k.policy]}</Pill>}
                  {behind && !readOnly && <Button size="sm" icon={I.check} onClick={() => guard(() => { runtime.refresh(id, k.id); undoToast(t('k.acceptedDone')); })}>{t('io.accept')}</Button>}
                  <Menu size="sm" label={`${t('c.more')}: ${src?.component.name ?? ref}`} items={[
                    { id: 'open', label: t('ed.openSource'), icon: I.open, disabled: !src || broken || ref.includes('/'), onSelect: () => navigate(R.component(ws, ref)) },
                    { id: 'change', label: t('io.changeSource'), icon: I.link, disabled: readOnly, onSelect: () => setPick({ port: p.name, contract: p.contract, replace: k }) },
                    ...(pro ? [{ id: 'map', label: t('io.editMapping'), icon: I.edit, disabled: readOnly || broken, onSelect: () => setMapping(k) }] : []),
                    { id: 'live', label: t('k.live'), icon: I.refresh, disabled: readOnly || k.policy === 'live', onSelect: () => guard(() => runtime.updateConnector(id, k.id, { policy: 'live' })) },
                    { id: 'review', label: t('k.review'), icon: I.check, disabled: readOnly || k.policy === 'review', onSelect: () => guard(() => runtime.updateConnector(id, k.id, { policy: 'review' })) },
                    { id: 'pin', label: t('k.pin'), icon: I.pin, disabled: readOnly || broken, onSelect: () => guard(() => { runtime.pin(id, k.id); undoToast(t('k.pinnedDone')); }) },
                    { id: 'accept', label: t('k.accept'), icon: I.check, disabled: readOnly || !behind, onSelect: () => guard(() => { runtime.refresh(id, k.id); undoToast(t('k.acceptedDone')); }) },
                    ...(pro ? [{ id: 'canvas', label: t('io.showInCanvas'), icon: I.connections, onSelect: () => navigate(R.connections(ws, id)) }] : []),
                    { id: 'sep', label: '', separator: true },
                    { id: 'disc', label: t('k.disconnect'), icon: I.unplug, danger: true, disabled: readOnly, onSelect: () => guard(() => { runtime.disconnect(id, k.id); undoToast(t('k.disconnected')); }) },
                  ]} />
                  {xup && !readOnly && (
                    <span className="sh-io__update" role="note">
                      {locale === 'pl' ? `Dostępna aktualizacja ${xup.from ?? 'przypięta'} → ${xup.to}, dotyczy ${xup.affects.length} ${xup.affects.length === 1 ? 'składnika' : 'składników'}` : `Update available ${xup.from ?? 'pinned'} → ${xup.to}, affects ${xup.affects.length} component${xup.affects.length === 1 ? '' : 's'}`}
                      {' '}<Button size="sm" onClick={() => setUpdate(xup)}>{locale === 'pl' ? 'Pokaż wpływ…' : 'Show impact…'}</Button>
                    </span>
                  )}
                  {broken && reason && <span className="sh-io__reason" role="note">{reason}</span>}
                  {behind && k.policy === 'review' && shadow && <span className="sh-io__shadow" role="note">{t('io.shadow', { text: shadow })}</span>}
                </div>
              );
            })}
            {!readOnly && (!ks.length || p.cardinality.endsWith('n')) && (
              <div className="sh-io__row sh-io__row--empty">
                {!ks.length && <span className="ds-grow ds-muted">○ {t('cv.notConnected')}</span>}
                {ks.length > 0 && <span className="ds-grow" />}
                <Button size="sm" onClick={() => setPick({ port: p.name, contract: p.contract })}>{t('ed.connect')}</Button>
                <Button size="sm" variant="ghost" onClick={() => overlays.openNew({ ws, consumer: { component: id, port: p.name, contract: p.contract } })}>{t('ed.createSource')}</Button>
              </div>
            )}
          </section>
        );
      })}
      <h3 className="ds-caps">{t('c.outputs')}</h3>
      {!m?.ports.outputs.length && <p className="ds-hint">{t('io.noOutputs')}</p>}
      {!pro && m && m.ports.outputs.length > 0 && (() => {
        const all = m.ports.outputs.flatMap(o => consumers(o.name));
        const parts = [...new Map(all.map(x => [x.d.id, x.d])).values()];
        return parts.length ? parts.map(d => (
          <div key={d.id} className="sh-io__row">
            <a className="ds-grow sh-strong sh-rowlink" href={`#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(d.id)}`}>{d.name}</a>
            <StatusPill freshness={snap.statuses[d.id]?.freshness} locale={locale} compact />
          </div>
        )) : <p className="ds-hint sh-io__row">{t('ed.noConsumers')}</p>;
      })()}
      {pro && m?.ports.outputs.map(o => {
        const cs = consumers(o.name);
        return (
          <section key={o.name} className="sh-io__port" aria-label={L(o.label)}>
            <div className="ds-row"><PortLabel contract={o.contract} label={L(o.label)} fill={cs.length ? 'filled' : 'hollow'} /><span className="ds-muted sh-small">{t('cv.usedBy', { n: cs.length })}</span></div>
            {!cs.length && <p className="ds-hint sh-io__row">{t('ed.noConsumers')}</p>}
            {cs.map(({ d, k }) => (
              <div key={d.id + k.id} className="sh-io__row">
                <a className="ds-grow sh-strong sh-rowlink" href={`#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(d.id)}`}>{d.name}</a>
                <StatusPill freshness={snap.statuses[d.id]?.freshness} locale={locale} compact />
                <Pill>{policyLabel[k.policy]}</Pill>
              </div>
            ))}
          </section>
        );
      })}
      {pro && <Button icon={I.connections} onClick={() => navigate(R.connections(ws, id))}>{t('io.showInCanvas')} ↗</Button>}
      <Dialog open={!!pick} onClose={() => setPick(null)} title={pick?.replace ? t('io.changeSource') : t('ed.connect')} closeLabel={t('c.close')} footer={<Button onClick={() => setPick(null)}>{t('c.cancel')}</Button>}>
        {pick && extList.length > 0 && (() => {
          const xs = extList.flatMap(e => (registry.get(e.typeId)?.manifest.ports.outputs ?? []).filter(o => contractsCompatible(o.contract, pick.contract)).map(o => ({ e, o })));
          return xs.length ? <div className="sh-targetlist" aria-label={locale === 'pl' ? 'Z innych obszarów (tylko do odczytu, przypięte)' : 'From other workspaces (read-only, pinned)'}>
            <h4 className="ds-caps">{locale === 'pl' ? 'Z biblioteki i innych obszarów – tylko do odczytu, przypięte' : 'From the library and other workspaces – read-only, pinned'}</h4>
            {xs.map(({ e, o }) => <button key={e.ref + o.name} type="button" className="sh-cv__qitem is-ghost" disabled={taken(e.ref, o.name)} aria-disabled={taken(e.ref, o.name) || undefined} onClick={() => choose({ id: e.ref, name: e.name }, o.name)}>
              <span className="ds-grow"><strong>{e.name}</strong> · {L(o.label)} <span className="ds-muted">↗ {e.workspaceName}</span></span>{badge(e.ref, o.name)}<PortLabel contract={o.contract} label="" />
            </button>)}
          </div> : null;
        })()}
        {!groups.compatible.length && (!pro || !groups.mapped.length) && <p className="ds-hint">{t('new.noneYet')}</p>}
        {groups.compatible.length > 0 && (
          <div className="sh-targetlist" aria-label={t('io.pickCompatible')}>{groups.compatible.map(({ comp, out, match }) => (
            <button key={comp.id + out.name} type="button" className="sh-cv__qitem" disabled={taken(comp.id, out.name)} onClick={() => choose(comp, out.name)}>
              <span className="ds-grow"><strong>{comp.name}</strong> · {L(out.label)}{match === 'bridged' && <span className="ds-muted"> · {t('io.pickBridged')}</span>}</span>{badge(comp.id, out.name)}<PortLabel contract={out.contract} label="" />
            </button>
          ))}</div>
        )}
        {pro && groups.mapped.length > 0 && (
          <details className="sh-targetlist sh-io__mapped" open={!groups.compatible.length}>
            <summary className="ds-caps">{t('io.pickMapped')} ({groups.mapped.length})</summary>
            <p className="ds-hint">{t('io.pickMappedHint')}</p>
            {groups.mapped.map(({ comp, out }) => (
              <button key={comp.id + out.name} type="button" className="sh-cv__qitem is-ghost" disabled={taken(comp.id, out.name)} onClick={() => choose(comp, out.name)}>
                <span className="ds-grow"><strong>{comp.name}</strong> · {L(out.label)} <span className="ds-muted">· {t('io.mapped')}</span></span>{badge(comp.id, out.name)}<PortLabel contract={out.contract} label="" />
              </button>
            ))}
          </details>
        )}
      </Dialog>
      <Dialog open={!!update} onClose={() => setUpdate(null)} title={locale === 'pl' ? 'Aktualizacja odwołania do innego obszaru' : 'Update a cross-workspace reference'} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setUpdate(null)}>{t('c.cancel')}</Button><Button variant="primary" disabled={!updImpact} onClick={() => guard(() => {
          runtime.dispatch({ type: 'core.pin', target: `${ws}/${update!.component}`, payload: { connectorId: update!.connectorId, outputHash: update!.outputHash, label: update!.to } });
          setUpdate(null); undoToast(t('k.pinnedDone'));
        })}>{locale === 'pl' ? 'Zastosuj aktualizację' : 'Apply update'}</Button></>}>
        {update && <p>{update.source} · {update.from ?? '—'} → {update.to}</p>}
        {updImpact ? <ImpactReportView report={updImpact} /> : <p className="ds-hint">…</p>}
      </Dialog>
      {mapping && mapPort && (
        <MappingDialogSlot open onClose={() => setMapping(null)} workspace={ws} target={id} connector={mapping} targetPort={mapPort}
          source={mapSrc && mapSrcPort ? { component: mapSrc.component.id, name: mapSrc.component.name, port: mapSrcPort } : undefined}
          sourcePayload={payloadOf(mapping)} locale={locale}
          onSave={mp => guard(() => { runtime.updateConnector(id, mapping.id, { mapping: mp as unknown as Record<string, string> }); undoToast(t('io.mappingSaved')); })} />
      )}
    </div>
  );
}
