// Inputs & outputs panel (ux.md §4.8) – built by the shell for every editor: per input port its connectors with
// policy and Refresh (accept) / Pin / Disconnect, "Connect…" and "Create source…" for empty ports; per output the consumers.
import { useState } from 'react';
import type { ComponentId } from '../../core/model';
import { Button, Dialog, I, Menu, Pill, StatusPill, cx, useToast } from '../../ds';
import { useShell } from '../context';
import { PortLabel } from '../common';
import { contractsCompatible } from '../canvas/graph';
import { R } from '../router';

export function IOPanel({ id }: { id: ComponentId }) {
  const { t, snap, registry, runtime, navigate, L, locale, overlays } = useShell();
  const toast = useToast();
  const [pick, setPick] = useState<{ port: string; contract: string } | null>(null);
  const ws = snap.current!.workspace.id;
  const comps = snap.current!.components;
  const c = comps[id].component;
  const m = registry.get(c.type.id)?.manifest;
  const policyLabel = { live: t('k.live'), review: t('k.review'), pinned: `📌 ${t('k.pinned')}` } as const;
  const consumers = (port: string) => Object.values(comps).filter(d => !d.component.lifecycle.deleted).flatMap(d => d.component.connectors.filter(k => String(k.source.component) === id && k.source.port === port).map(k => ({ d: d.component, k })));
  const undoToast = (text: string) => toast({ text, action: { label: t('c.undo'), onClick: () => runtime.undo() } });

  const candidates = pick ? Object.values(comps).filter(d => !d.component.lifecycle.deleted && d.component.id !== id).flatMap(d =>
    (registry.get(d.component.type.id)?.manifest.ports.outputs ?? []).filter(o => contractsCompatible(o.contract, pick.contract)).map(o => ({ comp: d.component, out: o }))) : [];

  return (
    <div className="sh-io">
      <h3 className="ds-caps">{t('c.inputs')}</h3>
      {!m?.ports.inputs.length && <p className="ds-hint">—</p>}
      {m?.ports.inputs.map(p => {
        const ks = c.connectors.filter(k => k.target.port === p.name);
        return (
          <section key={p.name} className="sh-io__port">
            <PortLabel contract={p.contract} label={L(p.label)} fill={ks.length ? 'filled' : p.required ? 'ring' : 'hollow'} />
            {ks.map(k => {
              const ref = String(k.source.component);
              const src = ref.includes('/') ? undefined : comps[ref];
              const broken = !ref.includes('/') && (!src || !!src.component.lifecycle.deleted);
              const srcHash = src?.component.state?.outputs[k.source.port]?.hash;
              const behind = !broken && !!srcHash && (k.policy === 'review' ? k.accepted?.outputHash !== srcHash : k.policy === 'pinned' ? !!k.pin && k.pin.outputHash !== srcHash : false);
              return (
                <div key={k.id} className={cx('sh-io__row', broken && 'is-broken')}>
                  <span className="ds-grow sh-io__src">
                    <span className="sh-strong">{src?.component.name ?? ref}</span>
                    {k.filter?.kind === 'elements' && <span className="ds-muted"> · {k.filter.urns.map(u => u.split('#')[1]).join(', ')}</span>}
                  </span>
                  {broken ? <Pill tone="danger" glyph="✕">{t('k.broken').split(' – ')[0]}</Pill> : behind ? <StatusPill freshness={k.policy === 'pinned' ? 'pinned-behind' : 'stale'} locale={locale} compact /> : <Pill tone="success" glyph="✓">{policyLabel[k.policy]}</Pill>}
                  {behind && <Button size="sm" icon={I.check} onClick={() => { runtime.refresh(id, k.id); undoToast(t('k.acceptedDone')); }}>{t('k.accept').split(' ')[0]}</Button>}
                  <Menu size="sm" label={`${t('c.more')}: ${src?.component.name ?? ref}`} items={[
                    { id: 'open', label: t('ed.openSource'), icon: I.open, disabled: !src || broken || ref.includes('/'), onSelect: () => navigate(R.component(ws, ref)) },
                    { id: 'live', label: t('k.live'), icon: I.refresh, disabled: k.policy === 'live', onSelect: () => runtime.updateConnector(id, k.id, { policy: 'live' }) },
                    { id: 'review', label: t('k.review'), icon: I.check, disabled: k.policy === 'review', onSelect: () => runtime.updateConnector(id, k.id, { policy: 'review' }) },
                    { id: 'pin', label: t('k.pin'), icon: I.pin, disabled: broken, onSelect: () => { runtime.pin(id, k.id); undoToast(t('k.pinnedDone')); } },
                    { id: 'accept', label: t('k.accept'), icon: I.check, disabled: !behind, onSelect: () => { runtime.refresh(id, k.id); undoToast(t('k.acceptedDone')); } },
                    { id: 'canvas', label: t('ed.openCanvas'), icon: I.connections, onSelect: () => navigate(R.connections(ws, id)) },
                    { id: 'sep', label: '', separator: true },
                    { id: 'disc', label: t('k.disconnect'), icon: I.unplug, danger: true, onSelect: () => { runtime.disconnect(id, k.id); undoToast(t('k.disconnected')); } },
                  ]} />
                </div>
              );
            })}
            {(!ks.length || p.cardinality.endsWith('n')) && (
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
      {!m?.ports.outputs.length && <p className="ds-hint">—</p>}
      {m?.ports.outputs.map(o => {
        const cs = consumers(o.name);
        return (
          <section key={o.name} className="sh-io__port">
            <div className="ds-row"><PortLabel contract={o.contract} label={L(o.label)} fill={cs.length ? 'filled' : 'hollow'} /><span className="ds-muted sh-small">{t('cv.usedBy', { n: cs.length })}</span></div>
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
      <Button icon={I.connections} onClick={() => navigate(R.connections(ws, id))}>{t('ed.openCanvas')} ↗</Button>
      <Dialog open={!!pick} onClose={() => setPick(null)} title={t('ed.connect')} closeLabel={t('c.close')} footer={<Button onClick={() => setPick(null)}>{t('c.cancel')}</Button>}>
        {!candidates.length ? <p className="ds-hint">{t('new.noneYet')}</p> : (
          <div className="sh-targetlist">{candidates.map(({ comp, out }) => (
            <button key={comp.id + out.name} type="button" className="sh-cv__qitem" onClick={() => {
              const req = { target: { component: id, port: pick!.port }, source: { component: comp.id, port: out.name } };
              const chk = runtime.canConnect(req);
              if (!chk.ok) { toast({ text: `${t('cv.refused')}: ${chk.reason}${chk.cyclePath ? ' ' + chk.cyclePath.map(x => comps[x]?.component.name ?? x).join(' → ') : ''}`, tone: 'danger' }); return; }
              runtime.connect(req); setPick(null); undoToast(t('cv.connected', { src: comp.name, dst: c.name }));
            }}>
              <span className="ds-grow"><strong>{comp.name}</strong> · {L(out.label)}</span><PortLabel contract={out.contract} label="" />
            </button>
          ))}</div>
        )}
      </Dialog>
    </div>
  );
}
