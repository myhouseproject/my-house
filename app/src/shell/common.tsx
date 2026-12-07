// Shared shell widgets: type icons, input dots, port labels, workspace chips and the component verbs
// (the same ⋯ menu everywhere – provided by the shell, never by plugins: E02-F02-S02).
import { bindUndo } from './undoBind';
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ComponentId, LoadedComponent } from '../core/model';
import {
  Button, Dialog, I, Icon, Input, Select, categoryToken, dataTypeOf, PortGlyph, useToast, type MenuItem, type PortFill,
} from '../ds';
import { useShell } from './context';
import { R } from './router';
import { monogram } from './format';

const WS_COLORS = ['#1E4E8C', '#0F766E', '#B45309', '#6D28D9', '#BE185D', '#15803D'];
export const wsColor = (index: number) => WS_COLORS[index % WS_COLORS.length];

export function WsChip({ name, index = 0, size = 28, number }: { name: string; index?: number; size?: number; number?: number }) {
  return (
    <span className="sh-wschip" style={{ width: size, height: size, background: wsColor(index), fontSize: size < 30 ? 11 : 13 }} aria-hidden="true">
      {monogram(name)}{number !== undefined && <span className="sh-wschip__num">{number}</span>}
    </span>
  );
}

export function TypeIcon({ typeId, tinted, size = 18 }: { typeId: string; tinted?: boolean; size?: number }) {
  const { manifest } = useShell();
  const m = manifest(typeId);
  const cat = categoryToken(m?.category ?? 'library');
  return (
    <span className="sh-ticon" style={tinted ? { background: cat.tint, color: cat.color } : undefined} aria-hidden="true">
      <Icon d={m?.icon ?? I.help} size={size} />
    </span>
  );
}

export function PortLabel({ contract, label, fill = 'filled', size = 12 }: { contract: string; label: string; fill?: PortFill; size?: number }) {
  const dt = dataTypeOf(contract);
  return <span className="sh-portlabel"><PortGlyph glyph={dt.glyph} color={dt.color} fill={fill} size={size} />{label}</span>;
}

/** One dot (glyph) per input port: filled = connected, ring = required and missing, hollow = open. */
export function InputDots({ lc }: { lc: LoadedComponent }) {
  const { manifest, L, t, snap } = useShell();
  const ins = manifest(lc.component.type.id)?.ports.inputs ?? [];
  if (!ins.length) return <span className="ds-muted">—</span>;
  const comps = snap.current?.components ?? {};
  let sat = 0;
  const items = ins.map(p => {
    const ks = lc.component.connectors.filter(k => k.target.port === p.name);
    const broken = ks.some(k => { const s = comps[String(k.source.component)]; return !String(k.source.component).includes('/') && (!s || s.component.lifecycle.deleted); });
    const ok = ks.length > 0 && !broken;
    if (ok) sat++;
    const fill: PortFill = broken ? 'error' : ok ? 'filled' : p.required ? 'ring' : 'hollow';
    const src = ks[0] ? comps[String(ks[0].source.component)]?.component.name ?? String(ks[0].source.component) : '';
    const text = ok ? t('wsp.inputOk', { port: L(p.label), src }) : p.required ? t('wsp.inputMissing', { port: L(p.label) }) : t('wsp.inputOpen', { port: L(p.label) });
    return { p, fill, text };
  });
  const summary = t('wsp.inputsOf', { s: sat, t: ins.length });
  return (
    <span className="sh-dots" title={[summary, ...items.map(i => i.text)].join('\n')} aria-label={[summary, ...items.map(i => i.text)].join('. ')} role="img">
      {items.map(({ p, fill }) => { const dt = dataTypeOf(p.contract); return <PortGlyph key={p.name} glyph={dt.glyph} color={dt.color} fill={fill} size={11} />; })}
      <span className="sh-dots__n ds-num" aria-hidden="true">{sat}/{ins.length}</span>
    </span>
  );
}

// ---------- component verbs ----------
interface VerbsCtx { items(lc: LoadedComponent, opts?: { exclude?: string[] }): MenuItem[] }
const VCtx = createContext<VerbsCtx>({ items: () => [] });
export const useVerbs = () => useContext(VCtx);

const FOLDER_BAD = /[~"#.&*:<>?/{|}\u0000-\u001f]/;
export function folderNameError(name: string, siblings: string[]): boolean {
  const n = name.trim();
  return !n || n !== name.replace(/^\s+|\s+$/g, '') || FOLDER_BAD.test(n) || n.length > 255 || ['$recycle.bin', 'recycled', 'recycler'].includes(n.toLowerCase()) || siblings.some(s => s.toLowerCase() === n.toLowerCase());
}

export function VerbsProvider({ children }: { children: ReactNode }) {
  const { runtime, t, navigate, snap, prefs, prefsState } = useShell();
  const toast = useToast();
  const [rename, setRename] = useState<{ id: ComponentId; name: string; description: string } | null>(null);
  const [move, setMove] = useState<{ id: ComponentId; name: string; folder: string } | null>(null);
  const ws = snap.current?.workspace;

  const items = (lc: LoadedComponent, opts?: { exclude?: string[] }): MenuItem[] => {
    const c = lc.component;
    const fav = prefsState.favourites.some(f => f.ws === c.workspace && f.id === c.id);
    const all: MenuItem[] = [
      { id: 'open', label: t('v.open'), icon: I.open, onSelect: () => navigate(R.component(c.workspace, c.id)) },
      { id: 'connections', label: t('v.showConnections'), icon: I.connections, onSelect: () => navigate(R.connections(c.workspace, c.id)) },
      { id: 'fav', label: fav ? t('c.unfavourite') : t('c.favourite'), icon: I.star, onSelect: () => prefs.toggleFavourite(c.workspace, c.id) },
      { id: 'sep1', label: '', separator: true },
      { id: 'duplicate', label: t('v.duplicate'), icon: I.copy, onSelect: () => { runtime.duplicateComponent(c.id, false); toast({ text: t('v.duplicated', { name: c.name }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); } },
      { id: 'duplicateInputs', label: t('v.duplicateInputs'), icon: I.copy, onSelect: () => { runtime.duplicateComponent(c.id, true); toast({ text: t('v.duplicated', { name: c.name }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); } },
      { id: 'move', label: t('v.move'), icon: I.move, onSelect: () => setMove({ id: c.id, name: c.name, folder: c.folder ?? '' }) },
      { id: 'rename', label: t('v.rename'), icon: I.edit, onSelect: () => setRename({ id: c.id, name: c.name, description: c.description ?? '' }) },
      { id: 'sep2', label: '', separator: true },
      { id: 'delete', label: t('v.delete'), icon: I.trash, danger: true, onSelect: () => { runtime.deleteComponent(c.id); toast({ text: t('v.deleted', { name: c.name }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); } },
    ];
    return all.filter(i => !opts?.exclude?.includes(i.id));
  };

  return (
    <VCtx.Provider value={{ items }}>
      {children}
      <Dialog open={!!rename} onClose={() => setRename(null)} title={t('wsp.renameTitle')} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setRename(null)}>{t('c.cancel')}</Button>
          <Button variant="primary" disabled={!rename?.name.trim()} onClick={() => { runtime.renameComponent(rename!.id, rename!.name.trim(), rename!.description || undefined); toast({ text: t('v.renamed') }); setRename(null); }}>{t('c.save')}</Button></>}>
        {rename && <form onSubmit={e => { e.preventDefault(); if (rename.name.trim()) { runtime.renameComponent(rename.id, rename.name.trim(), rename.description || undefined); setRename(null); } }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Input label={t('c.name')} value={rename.name} data-autofocus onChange={e => setRename({ ...rename, name: e.target.value })} error={rename.name.trim() ? undefined : ' '} />
          <Input label={t('c.description')} value={rename.description} onChange={e => setRename({ ...rename, description: e.target.value })} />
          <button type="submit" hidden />
        </form>}
      </Dialog>
      <Dialog open={!!move} onClose={() => setMove(null)} title={move ? t('wsp.moveTitle', { name: move.name }) : ''} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setMove(null)}>{t('c.cancel')}</Button>
          <Button variant="primary" onClick={() => { const f = ws?.folders.find(x => x.id === move!.folder); runtime.moveComponent(move!.id, move!.folder || undefined); toast({ text: t('v.moved', { folder: f?.name ?? t('c.noFolder') }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); setMove(null); }}>{t('c.save')}</Button></>}>
        {move && <Select label={t('c.folder')} value={move.folder} onChange={v => setMove({ ...move, folder: v })}
          options={[{ value: '', label: t('c.noFolder') }, ...(ws?.folders ?? []).map(f => ({ value: f.id, label: folderPath(ws!.folders, f.id) }))]} />}
      </Dialog>
    </VCtx.Provider>
  );
}

export function folderPath(folders: { id: string; name: string; parent?: string }[], id: string | undefined): string {
  const out: string[] = []; let cur = folders.find(f => f.id === id); let guard = 0;
  while (cur && guard++ < 12) { out.unshift(cur.name); cur = folders.find(f => f.id === cur!.parent); }
  return out.join(' / ');
}
