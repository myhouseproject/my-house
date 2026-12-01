// Global overlays: Ctrl K command palette, Problems panel, Save-version dialog, New-workspace dialog, Assistant placeholder.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Problem } from '../core/model';
import { Banner, Button, Dialog, EmptyState, I, Icon, Input, Kbd, Pane, Pill, Segmented, Select, SEVERITY, useToast, cx } from '../ds';
import { useShell } from './context';
import { TypeIcon, WsChip } from './common';
import { R, parseUrn } from './router';

interface PalItem { id: string; group: string; label: string; hint?: string; icon?: React.ReactNode; run(): void }

export function CommandPalette() {
  const s = useShell();
  const { t, overlays, snap, runtime, registry, navigate, L, prefs, locale } = s;
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const open = overlays.palette;
  useEffect(() => { if (open) { setQ(''); setActive(0); requestAnimationFrame(() => inputRef.current?.focus()); } }, [open]);

  const items = useMemo<PalItem[]>(() => {
    if (!open) return [];
    const close = () => overlays.setPalette(false);
    const ws = snap.current?.workspace.id;
    const commands: PalItem[] = [
      { id: 'c:new', group: t('pal.commands'), label: t('cmd.newComponent'), icon: <Icon d={I.create} size={16} />, run: () => { close(); overlays.openNew({ ws }); } },
      { id: 'c:newws', group: t('pal.commands'), label: t('cmd.newWorkspace'), icon: <Icon d={I.workspaces} size={16} />, run: () => { close(); overlays.setNewWorkspace(true); } },
      ...(snap.dirty ? [{ id: 'c:save', group: t('pal.commands'), label: t('cmd.save'), hint: 'Ctrl S', icon: <Icon d={I.history} size={16} />, run: () => { close(); overlays.setSave(true); } }] : []),
      ...(snap.undo.length ? [{ id: 'c:undo', group: t('pal.commands'), label: `${t('cmd.undo')}: ${snap.undo[snap.undo.length - 1].label}`, hint: 'Ctrl Z', icon: <Icon d={I.undo} size={16} />, run: () => { close(); runtime.undo(); } }] : []),
      ...(snap.redo.length ? [{ id: 'c:redo', group: t('pal.commands'), label: t('cmd.redo'), hint: 'Ctrl Shift Z', icon: <Icon d={I.redo} size={16} />, run: () => { close(); runtime.redo(); } }] : []),
      ...(ws ? [{ id: 'c:conn', group: t('pal.commands'), label: t('cmd.connections'), icon: <Icon d={I.connections} size={16} />, run: () => { close(); navigate(R.connections(ws)); } }] : []),
      { id: 'c:problems', group: t('pal.commands'), label: t('cmd.problems'), icon: <Icon d={I.problems} size={16} />, run: () => { close(); overlays.setProblems(true); } },
      { id: 'c:lang', group: t('pal.commands'), label: t('cmd.language'), icon: <Icon d={I.settings} size={16} />, run: () => { close(); prefs.setLocale(locale === 'pl' ? 'en' : 'pl'); } },
      { id: 'c:export', group: t('pal.commands'), label: t('cmd.export'), icon: <Icon d={I.download} size={16} />, run: () => { close(); void downloadBundle(runtime).then(() => toast({ text: t('wsp.exported') })); } },
    ];
    const query = q.trim().toLowerCase();
    if (query.startsWith('>')) { const cq = query.slice(1).trim(); return commands.filter(c => !cq || c.label.toLowerCase().includes(cq)); }
    if (!query) {
      const recent = s.prefsState.recent.slice(0, 5).map<PalItem>(r => ({ id: `r:${r.ws}/${r.id}`, group: t('home.recent'), label: r.name, hint: snap.workspaces.find(w => w.id === r.ws)?.name, icon: <TypeIcon typeId={r.type} size={16} />, run: () => { close(); navigate(R.component(r.ws, r.id)); } }));
      return [...recent, ...commands.slice(0, 4)];
    }
    const found = runtime.find(query);
    const comps = found.filter(f => f.kind === 'component').slice(0, 8).map<PalItem>(f => {
      const c = snap.current?.components[f.id]?.component;
      return { id: `k:${f.id}`, group: t('pal.components'), label: f.label, hint: c ? s.typeName(c.type.id) : undefined, icon: c ? <TypeIcon typeId={c.type.id} size={16} /> : undefined, run: () => { close(); if (ws) navigate(R.component(ws, f.id)); } };
    });
    const els = found.filter(f => f.kind === 'element').slice(0, 10).map<PalItem>(f => {
      const u = parseUrn(f.urn ?? '');
      return { id: `e:${f.urn ?? f.id}`, group: t('pal.elements'), label: f.label, hint: f.id, icon: <span className="sh-elid">{f.id}</span>, run: () => { close(); if (u.component) navigate(R.component(u.workspace ?? ws ?? '', u.component, { sel: f.urn ? [f.urn] : undefined })); } };
    });
    const wss = snap.workspaces.filter(w => w.name.toLowerCase().includes(query)).map<PalItem>((w, i) => ({ id: `w:${w.id}`, group: t('pal.workspaces'), label: w.name, icon: <WsChip name={w.name} index={i} size={20} />, run: () => { close(); navigate(R.ws(w.id)); } }));
    const types = registry.list().filter(p => L(p.manifest.name).toLowerCase().includes(query) || p.manifest.id.includes(query)).slice(0, 5)
      .map<PalItem>(p => ({ id: `t:${p.manifest.id}`, group: t('pal.types'), label: L(p.manifest.name), hint: t('cmd.newComponent'), icon: <TypeIcon typeId={p.manifest.id} size={16} tinted />, run: () => { close(); overlays.openNew({ ws, type: p.manifest.id }); } }));
    return [...comps, ...els, ...wss, ...types, ...commands.filter(c => c.label.toLowerCase().includes(query))];
  }, [open, q, snap, s.prefsState.recent, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [active]);
  if (!open) return null;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); items[active]?.run(); }
    else if (e.key === 'Escape') { e.preventDefault(); overlays.setPalette(false); }
  };
  let lastGroup = '';
  return createPortal(
    <div className="ds-overlay ds-portal" onMouseDown={e => { if (e.target === e.currentTarget) overlays.setPalette(false); }}>
      <div className="sh-pal" role="dialog" aria-modal="true" aria-label={t('pal.title')} onKeyDown={onKey}>
        <div className="sh-pal__input">
          <Icon d={I.search} size={18} />
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} placeholder={t('pal.placeholder')} aria-label={t('pal.title')}
            role="combobox" aria-expanded="true" aria-controls="sh-pal-list" aria-activedescendant={items[active] ? `pal-${active}` : undefined} />
          <Kbd>Esc</Kbd>
        </div>
        <div className="sh-pal__list" id="sh-pal-list" role="listbox" ref={listRef} aria-label={t('pal.title')}>
          {!items.length && <div className="sh-pal__none">{t('pal.none')}</div>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? (lastGroup = it.group) : null;
            return (
              <div key={it.id} role="presentation">
                {head && <div className="sh-pal__group" role="presentation">{head}</div>}
                <div id={`pal-${i}`} role="option" aria-selected={i === active} className={cx('sh-pal__item', i === active && 'is-active')}
                  onMouseMove={() => setActive(i)} onClick={() => it.run()}>
                  <span className="sh-pal__icon">{it.icon}</span><span className="ds-grow">{it.label}</span>{it.hint && <span className="sh-pal__hint">{it.hint}</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="sh-pal__foot">{t('pal.hint')}</div>
      </div>
    </div>, document.body);
}

export async function downloadBundle(runtime: { exportBundle(): Promise<Blob> }) {
  const blob = await runtime.exportBundle();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `projekt-${new Date().toISOString().slice(0, 10)}.myhouse.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Problems panel ----------
export function ProblemsPanel() {
  const { t, snap, overlays, navigate, runtime, locale, isPhone } = useShell();
  const [sev, setSev] = useState<'all' | Problem['severity']>('all');
  const [comp, setComp] = useState('');
  const toast = useToast();
  if (!overlays.problems) return null;
  const ws = snap.current?.workspace.id;
  const comps = snap.current?.components ?? {};
  const order = { error: 0, warning: 1, info: 2 } as const;
  const list = snap.problems.filter(p => (sev === 'all' || p.severity === sev) && (!comp || p.component === comp)).sort((a, b) => order[a.severity] - order[b.severity]);
  const counts = { error: 0, warning: 0, info: 0 }; snap.problems.forEach(p => counts[p.severity]++);
  const involved = [...new Set(snap.problems.map(p => p.component))];
  const body = (
    <div className="sh-problems">
      <p className="ds-hint" style={{ margin: 0 }}>{t('pr.lead')}</p>
      <Segmented size="sm" label={t('c.filter')} value={sev} onChange={v => setSev(v as typeof sev)} options={[
        { value: 'all', label: `${t('pr.all')} ${snap.problems.length}` },
        { value: 'error', label: `${SEVERITY.error.glyph} ${counts.error}`, title: SEVERITY.error.label[locale] },
        { value: 'warning', label: `${SEVERITY.warning.glyph} ${counts.warning}`, title: SEVERITY.warning.label[locale] },
        { value: 'info', label: `${SEVERITY.info.glyph} ${counts.info}`, title: SEVERITY.info.label[locale] },
      ]} />
      {involved.length > 1 && <Select label={t('pal.components')} hideLabel value={comp} onChange={setComp} placeholder={t('c.all') + ' – ' + t('pal.components').toLowerCase()}
        options={involved.map(id => ({ value: id, label: comps[id]?.component.name ?? id }))} />}
      {!list.length && <EmptyState compact icon={I.check} text={t('pr.none')} />}
      <ul className="sh-problems__list">
        {list.map(p => {
          const sv = SEVERITY[p.severity];
          const name = comps[p.component]?.component.name ?? p.component;
          return (
            <li key={p.id} className="sh-problem">
              <Pill tone={sv.tone} glyph={sv.glyph}>{sv.label[locale]}</Pill>
              <div className="sh-problem__body">
                <button type="button" className="sh-link" onClick={() => { if (ws) { navigate(R.component(ws, p.component, { sel: p.urn ? [p.urn] : undefined })); if (isPhone) overlays.setProblems(false); } }}>
                  {name}{p.urn ? ` · ${p.urn.split('#')[1]}` : ''}
                </button>
                <p>{p.message}</p>
                {p.fix && <Button size="sm" onClick={() => { runtime.dispatch(p.fix!.command); toast({ text: `${p.fix!.label} ✓`, action: { label: t('c.undo'), onClick: () => runtime.undo() } }); }}>{p.fix.label}</Button>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
  if (isPhone) return <Dialog open onClose={() => overlays.setProblems(false)} title={t('pr.title')} closeLabel={t('c.close')}>{body}</Dialog>;
  return (
    <div className="sh-drawer" role="complementary" aria-label={t('pr.title')}>
      <Pane title={`${t('pr.title')} (${snap.problems.length})`} width={380} actions={<Button variant="ghost" size="sm" icon={I.close} aria-label={t('c.close')} onClick={() => overlays.setProblems(false)} />}>{body}</Pane>
    </div>
  );
}

// ---------- Save version ----------
export function SaveDialog() {
  const { t, overlays, runtime, snap } = useShell();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (overlays.save) setMsg(snap.undo.slice(-3).map(c => c.label).join(', ')); }, [overlays.save]); // eslint-disable-line react-hooks/exhaustive-deps
  const doSave = async () => {
    setBusy(true);
    try { const r = await runtime.save(msg.trim() || undefined); toast({ text: t('save.done', { v: r.version }), tone: 'success' }); overlays.setSave(false); }
    catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={overlays.save} onClose={() => overlays.setSave(false)} title={t('save.title')} closeLabel={t('c.close')} subtitle={t('save.unsaved', { n: snap.undo.length })}
      footer={<>
        <Button variant="ghost" onClick={() => { runtime.discardDraft(); overlays.setSave(false); toast({ text: t('save.discarded') }); }}>{t('save.discard')}</Button>
        <span className="ds-grow" />
        <Button onClick={() => overlays.setSave(false)}>{t('c.cancel')}</Button>
        <Button variant="primary" loading={busy} onClick={doSave}>{t('save.save')}</Button></>}>
      <form onSubmit={e => { e.preventDefault(); void doSave(); }}>
        <Input label={t('save.message')} hint={t('save.messageHint')} value={msg} onChange={e => setMsg(e.target.value)} data-autofocus />
      </form>
    </Dialog>
  );
}

// ---------- New workspace ----------
export function NewWorkspaceDialog() {
  const { t, overlays, runtime, navigate } = useShell();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'house' | 'library' | 'sandbox'>('house');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (overlays.newWorkspace) { setName(''); setKind('house'); } }, [overlays.newWorkspace]);
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const id = await runtime.createWorkspace({ name: name.trim(), kind });
    setBusy(false); overlays.setNewWorkspace(false); navigate(R.ws(id));
  };
  return (
    <Dialog open={overlays.newWorkspace} onClose={() => overlays.setNewWorkspace(false)} title={t('ws.new')} closeLabel={t('c.close')}
      footer={<><Button onClick={() => overlays.setNewWorkspace(false)}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={create}>{t('ws.create')}</Button></>}>
      <form onSubmit={e => { e.preventDefault(); void create(); }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Input label={t('ws.name')} value={name} onChange={e => setName(e.target.value)} data-autofocus placeholder="Dom – …" />
        <Select label={t('ws.kind')} value={kind} onChange={v => setKind(v as 'house')} options={[
          { value: 'house', label: t('ws.kind.house') }, { value: 'library', label: t('ws.kind.library') }, { value: 'sandbox', label: t('ws.kind.sandbox') }]} />
      </form>
    </Dialog>
  );
}

export function AssistantPane({ onClose }: { onClose(): void }) {
  const { t } = useShell();
  return (
    <div className="sh-drawer" role="complementary" aria-label={t('nav.assistant')}>
      <Pane title={t('nav.assistant')} width={340} actions={<Button variant="ghost" size="sm" icon={I.close} aria-label={t('c.close')} onClick={onClose} />}>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Banner tone="accent" glyph="✦">{t('asst.lead')}</Banner>
          <EmptyState compact text={t('c.placeholderPage')} />
        </div>
      </Pane>
    </div>
  );
}
