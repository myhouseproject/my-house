// Global overlays: the Ctrl K command search (top-bar field with its dropdown; a dialog on the phone), Problems
// panel (reached from Ctrl K and status chips, no top-bar button in v2), Save-version dialog, autosave, conflicts,
// New-project dialog, Assistant placeholder.
import { bindUndo, stepRoute } from './undoBind';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Problem } from '../core/model';
import { Banner, Button, Dialog, EmptyState, I, Icon, Input, Kbd, Pane, Pill, Segmented, Select, SEVERITY, cx } from '../sdk/ui/kit';
import { useShell, type ShellCtx } from './context';
import { TypeIcon, WsChip } from './common';
import { R, parseUrn, type EditorParams, type Route } from './router';
import { useSwitchPart } from './TabBar';
import { ext } from './rt';
import { activeCommands, globalCommands } from './commandRegistry';
import { examplesOf } from '../sdk/define';
import { fmtDateTime } from './format';
import { fixCommand } from '../sdk/problems';
import { explorer } from './explorerHost';
import { notifier, notify, saveStatus } from './notify/notify';
import { createAutosaver } from './notify/autosave';

interface PalItem { id: string; group: string; label: string; hint?: string; icon?: React.ReactNode; run(): void; disabled?: string }

/** Shell-wide actions other parts of the shell provide (main.tsx registers them; Ctrl K and the account menu call them). */
export const shellActions: { toggleAssistant?: () => void; share?: () => void; notifications?: () => void } = {};

/** Ctrl K sources in the spec's order (§3.1): commands of the open editor → parts and elements of the open project →
 *  other projects → catalog (new part kinds) → help; then the shell's own commands and places. '>' lists commands only. */
function buildItems(s: ShellCtx, q: string, close: () => void, switchTo: (ws: string, id: string, params?: EditorParams) => boolean): PalItem[] {
  const { t, overlays, snap, runtime, registry, L, prefs, locale, route, prefsState } = s;
  // a command that changes the page hands focus to the page (so the editor's shortcuts work), not back to the field
  const navigate = (r: Route) => { s.navigate(r); focusMain(); };
  const openPart = (ws: string, id: string, params?: EditorParams) => {
    const same = route.page === 'component' && route.ws === ws && route.id === id;
    if (same) navigate(R.component(ws, id, params)); else if (switchTo(ws, id, params)) focusMain();
  };
  const ws = snap.current?.workspace.id;
  const G = { cmd: t('pal2.commands'), editor: t('pal2.editor'), parts: t('pal2.parts'), els: t('pal2.elements'), projects: t('pal2.projects'), catalog: t('pal2.catalog'), help: t('pal2.help'), go: t('pal2.goTo'), recent: t('pal2.recent') };
  const ic = (d: string) => <Icon d={d} size={16} />;
  const rx = ext(runtime);
  const stale = rx.staleConnectors?.().length ?? 0;
  const pro = prefsState.mode === 'pro';
  // per-part undo: inside an editor the palette's Undo / Redo step through that part's own changes (as the ribbon)
  const inPart = route.page === 'component' && route.ws === ws ? route.id : undefined;
  const palStep = (dir: 'undo' | 'redo') => {
    if (inPart === undefined) return dir === 'undo' ? snap.undo.at(-1) : snap.redo.at(-1);
    const c = (dir === 'undo' ? rx.canUndo : rx.canRedo)?.({ part: inPart });
    return c ? (c.ok ? c.changeset : undefined) : (dir === 'undo' ? snap.undo.at(-1) : snap.redo.at(-1));
  };
  const palUndo = palStep('undo'), palRedo = palStep('redo');
  const commands: PalItem[] = [
    { id: 'c:new', group: G.cmd, label: t('pal2.newPart'), icon: ic(I.create), disabled: ws ? undefined : t('pal2.needProject'), run: () => { close(); overlays.openNew({ ws }); } },
    { id: 'c:newws', group: G.cmd, label: t('pal2.newProject'), icon: ic(I.workspaces), run: () => { close(); overlays.setNewWorkspace(true); } },
    ...(palUndo ? [{ id: 'c:undo', group: G.cmd, label: t('pal2.undo', { what: palUndo.label }), hint: 'Ctrl Z', icon: ic(I.undo), run: () => { close(); stepRoute(runtime, t, route, 'undo'); } }] : []),
    ...(palRedo ? [{ id: 'c:redo', group: G.cmd, label: t('pal2.redo'), hint: 'Ctrl Shift Z', icon: ic(I.redo), run: () => { close(); stepRoute(runtime, t, route, 'redo'); } }] : []),
    { id: 'c:name', group: G.cmd, label: t('pal2.nameVersion'), hint: 'Ctrl S', icon: ic(I.star), disabled: ws ? undefined : t('pal2.needProject'), run: () => { close(); overlays.setSave(true); } },
    { id: 'c:deps', group: G.cmd, label: t('pal2.dependencies'), icon: ic(I.connections), disabled: ws ? undefined : t('pal2.needProject'), run: () => { close(); if (ws) navigate(R.connections(ws)); } },
    { id: 'c:problems', group: G.cmd, label: t('pal2.remarks'), icon: ic(I.problems), run: () => { close(); if (route.page === 'component') navigate(R.component(route.ws, route.id, { ...route.params, pane: 'check' })); else overlays.setProblems(true); } },
    { id: 'c:explorer', group: G.cmd, label: t('pal2.explorer'), hint: 'Ctrl Shift E', icon: ic(I.list), run: () => { close(); explorer.toggle(); } },
    { id: 'c:assistant', group: G.cmd, label: t('pal2.assistant'), hint: 'Ctrl J', icon: ic(I.assistant), run: () => { close(); shellActions.toggleAssistant?.(); } },
    { id: 'c:mode', group: G.cmd, label: pro ? t('pal2.toBasic') : t('pal2.toPro'), icon: ic(I.layout), run: () => { close(); prefs.setMode(pro ? 'basic' : 'pro'); } },
    { id: 'c:share', group: G.cmd, label: t('pal2.share'), icon: ic(I.members), disabled: ws ? undefined : t('pal2.needProject'), run: () => { close(); shellActions.share?.(); } },
    { id: 'c:updall', group: G.cmd, label: t('pal2.updateAll'), icon: ic(I.refresh), disabled: !ws ? t('pal2.needProject') : !stale ? t('pal2.nothingToUpdate') : undefined, run: () => { close(); if (ws) navigate(R.ws(ws, { status: 'stale' })); window.dispatchEvent(new CustomEvent('myhouse:update-all')); } },
    { id: 'c:export', group: G.cmd, label: t('pal2.export'), icon: ic(I.download), disabled: ws ? undefined : t('pal2.needProject'), run: () => { close(); void downloadBundle(runtime).then(() => notify({ kind: 'transient', text: t('pal2.exported') })); } },
    { id: 'c:lang', group: G.cmd, label: locale === 'pl' ? t('pal2.toEnglish') : t('pal2.toPolish'), icon: ic(I.settings), run: () => { close(); prefs.setLocale(locale === 'pl' ? 'en' : 'pl'); } },
  ];
  // S5: global commands registered by shell areas (commandRegistry.globalCommands), e.g. "Custom workflows"
  for (const g of globalCommands.list()) if (!g.when || g.when({ ws })) commands.push({ id: `g:${g.id}`, group: G.cmd, label: g.label, icon: g.icon ? ic(g.icon) : undefined, run: () => { close(); g.run({ ws, navigate: h => { s.navigate(h); focusMain(); } }); } });
  const places: PalItem[] = [
    { id: 'g:home', group: G.go, label: t('shell.home'), icon: ic(I.home), run: () => { close(); navigate(R.home()); } },
    { id: 'g:projects', group: G.go, label: t('shell.projects'), icon: ic(I.browse), run: () => { close(); navigate(R.projects()); } },
    { id: 'g:catalog', group: G.catalog, label: t('pal2.openCatalog'), icon: ic(I.library), run: () => { close(); navigate(R.catalog()); } },
    { id: 'g:settings', group: G.go, label: t('shell.settings'), icon: ic(I.settings), run: () => { close(); navigate(R.settings()); } },
    { id: 'g:sources', group: G.go, label: t('pal2.dataSources'), icon: ic(I.plug), run: () => { close(); navigate(R.settings('sources')); } },
    { id: 'g:help', group: G.help, label: t('pal2.openHelp'), icon: ic(I.help), run: () => { close(); navigate(R.help()); } },
    { id: 'g:keys', group: G.help, label: t('pal2.shortcuts'), icon: ic(I.help), run: () => { close(); navigate(R.help()); } },
  ];
  // E01-F02-S02: the active editor's commands, published through the registry the editor host owns (S2)
  const act = activeCommands.get();
  const editorCmds: PalItem[] = (route.page === 'component' && act && act.component === `${route.ws}/${route.id}` ? act.commands : []).map((c, i) => ({
    id: `e:${c.group}:${c.id}:${i}`, group: `${G.editor} · ${c.group}`, label: c.label, hint: c.shortcut, icon: ic(c.icon),
    disabled: c.disabled ? t('pal.notNow') : undefined, run: () => { close(); c.onClick(); },
  }));
  const query = q.trim().toLowerCase();
  const has = (c: PalItem, x: string) => c.label.toLowerCase().includes(x) || c.group.toLowerCase().includes(x);
  if (query.startsWith('>')) {
    const pluginCmds: PalItem[] = registry.list().flatMap(p => p.commands.map(cmd => {
      const ex = examplesOf(cmd);
      let label = cmd.type;
      try { const e = ex?.({})?.[0]; if (e !== undefined) label = cmd.describe(cmd.schema.parse(e), locale); } catch { /* label falls back to the type */ }
      if (label === cmd.type) label = `${L(p.manifest.name)}: ${cmd.type.split('.').pop()}`;
      const here = route.page === 'component' && snap.current?.components[route.id]?.component.type.id === p.manifest.id;
      return { id: `p:${cmd.type}`, group: t('pal.typeCommands'), label, hint: L(p.manifest.name), icon: <TypeIcon typeId={p.manifest.id} size={16} />,
        disabled: here ? t('pal.useEditor') : t('pal.openTypeFirst', { type: L(p.manifest.name) }), run: () => undefined } as PalItem;
    }));
    const cq = query.slice(1).trim();
    return [...editorCmds, ...commands, ...places, ...pluginCmds].filter(c => !cq || has(c, cq)).sort((a, b) => Number(!!a.disabled) - Number(!!b.disabled));
  }
  if (!query) {
    const recent = prefsState.recent.slice(0, 5).map<PalItem>(r => ({ id: `r:${r.ws}/${r.id}`, group: G.recent, label: r.name, hint: snap.workspaces.find(w => w.id === r.ws)?.name, icon: <TypeIcon typeId={r.type} size={16} />, run: () => { close(); openPart(r.ws, r.id); } }));
    return [...editorCmds.slice(0, 7), ...recent, ...commands.filter(c => !c.disabled).slice(0, 4)];
  }
  const found = runtime.find(query);
  const comps = found.filter(f => f.kind === 'component').slice(0, 8).map<PalItem>(f => {
    const c = snap.current?.components[f.id]?.component;
    return { id: `k:${f.id}`, group: G.parts, label: f.label, hint: c ? s.typeName(c.type.id) : undefined, icon: c ? <TypeIcon typeId={c.type.id} size={16} /> : undefined, run: () => { close(); if (ws) openPart(ws, f.id); } };
  });
  const els = found.filter(f => f.kind === 'element').slice(0, 10).map<PalItem>(f => {
    const u = parseUrn(f.urn ?? '');
    return { id: `el:${f.urn ?? f.id}`, group: G.els, label: f.label, hint: f.id, icon: <span className="sh-elid">{f.id}</span>, run: () => { close(); if (u.component) openPart(u.workspace ?? ws ?? '', u.component, { sel: f.urn ? [f.urn] : undefined }); } };
  });
  const wss = snap.workspaces.filter(w => w.id !== ws && w.name.toLowerCase().includes(query)).map<PalItem>((w, i) => ({ id: `w:${w.id}`, group: G.projects, label: w.name, icon: <WsChip name={w.name} index={i} size={20} />, run: () => { close(); navigate(R.ws(w.id)); } }));
  const kinds = registry.list().filter(p => L(p.manifest.name).toLowerCase().includes(query) || p.manifest.id.includes(query)).slice(0, 5)
    .map<PalItem>(p => ({ id: `t:${p.manifest.id}`, group: G.catalog, label: t('pal2.newPartOf', { kind: L(p.manifest.name) }), icon: <TypeIcon typeId={p.manifest.id} size={16} tinted />, disabled: ws ? undefined : t('pal2.needProject'), run: () => { close(); overlays.openNew({ ws, type: p.manifest.id }); } }));
  const placesHit = places.filter(c => has(c, query));
  // minor 8 (acceptance-5): the exact name of an existing part opens that part first – never "New part" of its kind
  const exact = Object.values(snap.current?.components ?? {}).filter(lc => !lc.component.lifecycle.deleted && lc.component.name.trim().toLowerCase() === query)
    .map<PalItem>(lc => ({ id: `k:${lc.component.id}`, group: G.parts, label: lc.component.name, hint: s.typeName(lc.component.type.id), icon: <TypeIcon typeId={lc.component.type.id} size={16} />, run: () => { close(); if (ws) openPart(ws, lc.component.id); } }));
  if (exact.length) return [...exact, ...editorCmds.filter(c => has(c, query)), ...comps.filter(c => !exact.some(x => x.id === c.id)), ...els, ...wss, ...kinds, ...placesHit, ...commands.filter(c => has(c, query))];
  return [...editorCmds.filter(c => has(c, query)), ...comps, ...els, ...wss, ...kinds, ...placesHit.filter(p => p.group !== G.help && p.group !== G.go),
    ...placesHit.filter(p => p.group === G.help), ...commands.filter(c => has(c, query)), ...placesHit.filter(p => p.group === G.go)];
}

/** Move focus to the page (after a navigating command; the editor may take it from there). */
function focusMain() {
  requestAnimationFrame(() => document.getElementById('sh-main')?.focus({ preventScroll: true }));
}

/** Items + keyboard state shared by the top-bar dropdown and the phone dialog. */
function usePalette(open: boolean) {
  const s = useShell();
  const switchTo = useSwitchPart();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const close = () => s.overlays.setPalette(false);
  const items = useMemo(() => (open ? buildItems(s, q, close, switchTo) : []), [open, q, s.snap, s.prefsState, s.locale, s.route]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => { if (!open) setQ(''); }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) s.overlays.setPalette(true); else setActive(a => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Home' && open && items.length && !q) { e.preventDefault(); setActive(0); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = items[active]; if (it && !it.disabled) it.run(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else close(); }
  };
  return { q, setQ, items, active, setActive, onKey };
}

function PaletteList({ id, items, active, setActive, t }: { id: string; items: PalItem[]; active: number; setActive(i: number): void; t: ShellCtx['t'] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' }); }, [active]);
  let lastGroup = '';
  return (
    <div className="sh-pal__list" id={id} role="listbox" ref={ref} aria-label={t('pal2.results')}>
      {!items.length && <div className="sh-pal__none" role="presentation">{t('pal2.none')}</div>}
      {items.map((it, i) => {
        const head = it.group !== lastGroup ? (lastGroup = it.group) : null;
        return (
          <div key={`${it.id}#${i}`} role="presentation">
            {head && <div className="sh-pal__group" role="presentation">{head}</div>}
            <div id={`${id}-${i}`} role="option" aria-selected={i === active} aria-disabled={it.disabled ? true : undefined} className={cx('sh-pal__item', i === active && 'is-active', it.disabled && 'is-disabled')}
              data-testid={`pal-${it.id}`} onMouseDown={e => e.preventDefault()} onMouseMove={() => setActive(i)} onClick={() => { if (!it.disabled) it.run(); }}>
              <span className="sh-pal__icon">{it.icon}</span><span className="ds-grow">{it.label}{it.disabled && <span className="sh-pal__reason">{it.disabled}</span>}</span>{it.hint && <span className="sh-pal__hint">{it.hint}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The top-bar search field (spec §3.1 item 3): one field for search and commands; Ctrl K focuses it and the results
 *  drop down below it (combobox + listbox). Focus alone never opens it (a dialog started from it returns focus here):
 *  a click, typing, ArrowDown or Ctrl K does. */
export function CommandSearch() {
  const s = useShell();
  const { t, overlays } = s;
  const open = overlays.palette;
  const p = usePalette(open);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, '') + '-pal';
  useEffect(() => { if (open && document.activeElement !== input.current) input.current?.focus(); }, [open]);
  return (
    <div className={cx('sh-search', open && 'is-open')} ref={wrap} onBlur={e => { if (!wrap.current?.contains(e.relatedTarget as Node)) overlays.setPalette(false); }}>
      <Icon d={I.search} size={16} />
      <input ref={input} type="search" className="sh-search__input" value={p.q} placeholder={t('search.placeholder')} aria-label={t('search.label')} aria-keyshortcuts="Control+K"
        role="combobox" aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-activedescendant={open && p.items[p.active] ? `${id}-${p.active}` : undefined}
        data-testid="top-search" autoComplete="off" spellCheck={false}
        onChange={e => { p.setQ(e.target.value); if (!open) overlays.setPalette(true); }}
        onClick={() => { if (!open) overlays.setPalette(true); }} onKeyDown={p.onKey} />
      <kbd className="sh-search__kbd" aria-hidden="true">Ctrl K</kbd>
      {open && (
        <div className="sh-pal sh-pal--drop">
          <PaletteList id={id} items={p.items} active={p.active} setActive={p.setActive} t={t} />
          <div className="sh-pal__foot" aria-hidden="true">{t('pal2.hint')}</div>
        </div>
      )}
    </div>
  );
}

/** Phone: the same search as a dialog (opened from the top bar's search button or Ctrl K). */
export function CommandPalette() {
  const s = useShell();
  const { t, overlays } = s;
  const open = overlays.palette;
  const p = usePalette(open);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) requestAnimationFrame(() => inputRef.current?.focus()); }, [open]);
  if (!open) return null;
  const id = 'sh-pal-list';
  return createPortal(
    <div className="ds-overlay ds-portal" onMouseDown={e => { if (e.target === e.currentTarget) overlays.setPalette(false); }}>
      <div className="sh-pal" role="dialog" aria-modal="true" aria-label={t('search.label')}>
        <div className="sh-pal__input">
          <Icon d={I.search} size={18} />
          <input ref={inputRef} value={p.q} onChange={e => p.setQ(e.target.value)} placeholder={t('search.placeholderShort')} aria-label={t('search.label')} onKeyDown={p.onKey}
            role="combobox" aria-expanded="true" aria-controls={id} aria-autocomplete="list" aria-activedescendant={p.items[p.active] ? `${id}-${p.active}` : undefined} />
          <button type="button" className="sh-message__x" aria-label={t('c.close')} onClick={() => overlays.setPalette(false)}><Icon d={I.close} size={16} /></button>
        </div>
        <PaletteList id={id} items={p.items} active={p.active} setActive={p.setActive} t={t} />
        <div className="sh-pal__foot">{t('pal2.hint')} <Kbd>Esc</Kbd></div>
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
  // opened from a component's status chip: filter to that component
  useEffect(() => { if (overlays.problems) setComp(overlays.problemsFor ?? ''); }, [overlays.problems, overlays.problemsFor]);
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
          // open the component with the element selected (the whole problem text is a link)
          const show = () => { if (ws) { navigate(R.component(ws, p.component, { sel: p.urn ? [p.urn] : undefined })); if (isPhone) overlays.setProblems(false); } };
          const el = p.urn ? p.urn.split('#')[1] : '';
          return (
            <li key={p.id} className="sh-problem" data-problem={p.id}>
              <Pill tone={sv.tone} glyph={sv.glyph}>{sv.label[locale]}</Pill>
              <div className="sh-problem__body">
                <button type="button" className="sh-link" onClick={show}>
                  {name}{el ? ` · ${el}` : ''}
                </button>
                <p><button type="button" className="sh-problem__msg" onClick={show}>{p.message}</button></p>
                {p.hint && <p className="ds-hint" data-problem-hint style={{ margin: 0 }}>{p.hint}</p>}
                {p.source && <p className="ds-hint" data-problem-source title={p.source.rule} style={{ margin: 0, fontSize: '0.75rem' }}>{locale === 'pl' ? 'Podstawa: ' : 'Source: '}{p.source.label}</p>}
                <div className="ds-row">
                  {p.fix && <Button size="sm" variant="primary" data-fix onClick={() => {
                    try { runtime.dispatch(fixCommand(p.fix!) as never); notify({ kind: 'result', text: `${p.fix!.label} ✓`, undo: bindUndo(runtime, t) }); }
                    catch (e) { notify({ kind: 'error', text: t('notice.fixFailed'), details: String((e as Error)?.message ?? e) }); }
                  }}>{p.fix.label}</Button>}
                  {ws && comps[p.component] && <Button size="sm" data-show onClick={show}>{locale === 'pl' ? 'Pokaż' : 'Show'}{el ? ` ${el}` : ''}</Button>}
                </div>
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

// ---------- Name a version (Ctrl S) – autosave is continuous (E07-F03-S04) ----------
export function SaveDialog() {
  const { t, overlays, runtime, snap } = useShell();
  const rx = ext(runtime);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (overlays.save) { setName(''); setErr(null); } }, [overlays.save]);
  const doSave = async () => {
    if (!name.trim()) { setErr(t('ver.nameRequired')); return; }
    setBusy(true);
    try {
      const r = rx.nameVersion ? await rx.nameVersion(name.trim()) : await runtime.save(name.trim());
      saveStatus.saved(); notify({ kind: 'result', text: t('ver.named', { name: name.trim(), v: r.version }) }); overlays.setSave(false);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={overlays.save} onClose={() => overlays.setSave(false)} title={t('ver.title')} closeLabel={t('c.close')} subtitle={t('ver.lead')}
      footer={<>
        {snap.dirty && <Button variant="ghost" onClick={() => { runtime.discardDraft(); overlays.setSave(false); notify({ kind: 'result', text: t('save.discarded'), undo: bindUndo(runtime, t) }); }}>{t('save.discard')}</Button>}
        <span className="ds-grow" />
        <Button onClick={() => overlays.setSave(false)}>{t('c.cancel')}</Button>
        <Button variant="primary" loading={busy} onClick={doSave}>{t('ver.save')}</Button></>}>
      <form onSubmit={e => { e.preventDefault(); void doSave(); }}>
        <Input label={t('ver.nameLabel')} hint={t('ver.nameHint')} value={name} onChange={e => { setName(e.target.value); setErr(null); }} data-autofocus error={err ?? undefined} />
      </form>
    </Dialog>
  );
}

/** Continuous autosave: the draft is committed as a version ~2.5 s after the last edit (undo keeps working).
 *  Spec §7: never a toast. A failure turns the save state into "Not saved – retrying" (one retry timer with
 *  back-off); the third failure in a row raises one decision notice; a later success clears it. Timing lives in
 *  notify/autosave.ts (tested). */
export function useAutosave() {
  const { runtime, snap, t } = useShell();
  const tRef = useRef(t); tRef.current = t;
  const saverRef = useRef<ReturnType<typeof createAutosaver> | null>(null);
  // created in an effect (not a memo) so StrictMode's mount → cleanup → mount gets a live controller
  useEffect(() => {
    const saver = createAutosaver({
    save: () => ext(runtime).save(undefined, { auto: true }),
    canSave: () => {
      const sn = runtime.getSnapshot();
      return sn.dirty && !!sn.current && !sn.loading && !(ext(runtime).conflicts?.() ?? []).length;
    },
    status: saveStatus,
    onPersistentFailure: () => {
      if (notifier.has('autosave')) return;
      notify({ kind: 'decision', id: 'autosave', title: tRef.current('save.notSavedTitle'), body: tRef.current('save.notSavedBody'),
        actions: [{ label: tRef.current('save.tryAgain'), primary: true, run: () => saver.retryNow() }] });
    },
    onRecovered: () => notifier.dismiss('autosave'),
    });
    saverRef.current = saver;
    if (runtime.getSnapshot().dirty) saver.edited();
    return () => { saver.dispose(); if (saverRef.current === saver) saverRef.current = null; };
  }, [runtime]);
  useEffect(() => {
    if (!snap.dirty || !snap.current || snap.loading) return;
    saverRef.current?.edited();
  }, [snap.undo.length, snap.redo.length, snap.current, snap.dirty]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------- Draft rebase conflicts (E07-F03-S02) ----------
export function ConflictBanner() {
  const { t, runtime, snap } = useShell();
  const [open, setOpen] = useState(false);
  const conflicts = ext(runtime).conflicts?.() ?? [];
  if (!conflicts.length || !snap.current) return null;
  return (
    <>
      <div className="sh-conflictbar"><Banner tone="warning" glyph="⇄" action={<Button size="sm" variant="primary" onClick={() => setOpen(true)}>{t('cf.resolve')}</Button>}>{t('cf.banner', { n: conflicts.length })}</Banner></div>
      <ConflictPanel open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function ConflictPanel({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, runtime, snap, navigate, locale } = useShell();
  const rx = ext(runtime);
  const conflicts = rx.conflicts?.() ?? [];
  useEffect(() => { if (open && !conflicts.length) onClose(); }, [open, conflicts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const ws = snap.current?.workspace.id;
  const resolve = (id: string, choice: 'mine' | 'theirs') => {
    try { rx.resolveConflict?.(id, choice); } catch (e) { notify({ kind: 'error', text: t('cf.mineFailed'), details: String((e as Error)?.message ?? e) }); }
  };
  return (
    <Dialog open={open} onClose={onClose} width={720} title={t('cf.title')} subtitle={t('cf.lead')} closeLabel={t('c.close')} footer={<Button onClick={onClose}>{t('c.close')}</Button>}>
      <ul className="sh-conflicts">
        {conflicts.map(c => {
          const target = c.changeset.commands[0]?.target.split('/')[1];
          return (
            <li key={c.changeset.id} className="sh-conflict">
              <div className="ds-grow">
                <p className="sh-strong">{c.changeset.label}</p>
                <p className="ds-hint">{c.error}</p>
                <p className="ds-muted sh-small">{fmtDateTime(c.changeset.at, locale)}</p>
              </div>
              <div className="sh-conflict__actions">
                <Button size="sm" variant="primary" disabled={!c.changeset.commands.length} onClick={() => resolve(c.changeset.id, 'mine')}>{t('cf.mine')}</Button>
                <Button size="sm" onClick={() => resolve(c.changeset.id, 'theirs')}>{t('cf.theirs')}</Button>
                {target && ws && <Button size="sm" variant="ghost" onClick={() => { resolve(c.changeset.id, 'theirs'); onClose(); navigate(R.component(ws, target)); notify({ kind: 'transient', text: t('cf.editHint', { label: c.changeset.label }) }); }}>{t('cf.edit')}</Button>}
              </div>
            </li>
          );
        })}
      </ul>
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
