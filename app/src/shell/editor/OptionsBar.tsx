// Options A/B/C switcher in the editor header (E08-F03-S01). Shown for every type wrapped with sdk/options
// `withOptions`; all actions are the type's own `<ns>.option.*` commands (undoable, one changeset each).
// Keyboard: the options are a radiogroup (arrow keys move, Enter/Space activates); rename is a dialog, not a
// double-click only (non-drag/non-gesture alternative).
import { useState } from 'react';
import type { ComponentTypePlugin } from '../../sdk/plugin';
import type { LoadedComponent } from '../../core/model';
import { activeOptionId, optionNamespace, readOptions, MAX_OPTIONS } from '../../sdk/options';
import { Button, Dialog, I, Input, Menu, cx } from '../../ds';

interface VariantRow { id: string; summary: string; measures: Record<string, number> }

export function OptionsBar({ plugin, lc, variants, locale, readOnly, dispatch, onCompare }: {
  plugin: ComponentTypePlugin; lc: LoadedComponent; variants?: { options?: VariantRow[] }; locale: 'pl' | 'en'; readOnly: boolean;
  dispatch(type: string, payload: Record<string, unknown>, label: string): void;
  onCompare?(a: string, b: string): void;
}) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const ns = optionNamespace(plugin);
  const list = readOptions(lc.parts).list;
  const active = activeOptionId(lc.parts, lc.component.settings);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const summary = (id: string) => variants?.options?.find(o => o.id === id)?.summary ?? '';
  const act = (id: string) => { if (id !== active && !readOnly) dispatch(`${ns}.option.activate`, { id }, t(`Wariant ${id}`, `Option ${id}`)); };

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = list[(i + d + list.length) % list.length];
    act(next.id);
    const el = (e.currentTarget.parentElement?.querySelector(`[data-opt="${next.id}"]`) as HTMLElement | null); el?.focus();
  };

  const other = list.find(o => o.id !== active)?.id;
  return (
    <div className="sh-options" aria-label={t('Warianty', 'Options')}>
      <div role="radiogroup" aria-label={t('Aktywny wariant', 'Active option')} className="sh-options__group">
        {list.map((o, i) => (
          <button key={o.id} type="button" role="radio" data-opt={o.id} aria-checked={o.id === active} tabIndex={o.id === active ? 0 : -1}
            className={cx('sh-options__opt', o.id === active && 'is-on')} disabled={readOnly && o.id !== active}
            title={[o.name !== o.id ? `${o.id} · ${o.name}` : o.id, summary(o.id)].filter(Boolean).join('\n')}
            onClick={() => act(o.id)} onKeyDown={e => onKey(e, i)} onDoubleClick={() => { if (!readOnly) { setRenaming(o.id); setName(o.name); } }}>
            <span className="sh-options__id">{o.id}</span>{o.name !== o.id && <span className="sh-options__name">{o.name}</span>}
          </button>
        ))}
      </div>
      {!readOnly && <Menu label={t('Działania na wariantach', 'Option actions')} size="sm" items={[
        { id: 'dup', label: t(`Powiel wariant ${active}`, `Duplicate option ${active}`), icon: I.create, disabled: list.length >= MAX_OPTIONS,
          onSelect: () => dispatch(`${ns}.option.duplicate`, { activate: true }, t('Nowy wariant', 'New option')) },
        { id: 'ren', label: t('Zmień nazwę…', 'Rename…'), icon: I.edit, onSelect: () => { setRenaming(active); setName(list.find(o => o.id === active)!.name); } },
        ...(onCompare && other ? [{ id: 'cmp', label: t(`Porównaj ${active} z ${other}`, `Compare ${active} with ${other}`), icon: I.layout, onSelect: () => onCompare(active, other) }] : []),
        { id: 'sep', label: '', separator: true },
        { id: 'del', label: t(`Usuń wariant ${active}`, `Delete option ${active}`), danger: true, disabled: list.length <= 1,
          onSelect: () => dispatch(`${ns}.option.delete`, { id: active }, t(`Usuń wariant ${active}`, `Delete option ${active}`)) },
      ]} />}
      <span className="sh-options__summary ds-muted" aria-live="polite">{summary(active)}</span>
      <Dialog open={!!renaming} onClose={() => setRenaming(null)} title={t(`Nazwa wariantu ${renaming ?? ''}`, `Option ${renaming ?? ''} name`)} width={480}
        footer={<><Button onClick={() => setRenaming(null)}>{t('Anuluj', 'Cancel')}</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => { dispatch(`${ns}.option.rename`, { id: renaming!, name: name.trim().slice(0, 60) }, t('Zmień nazwę wariantu', 'Rename option')); setRenaming(null); }}>{t('Zapisz', 'Save')}</Button></>}>
        <Input label={t('Nazwa', 'Name')} value={name} autoFocus maxLength={60} onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && name.trim()) { dispatch(`${ns}.option.rename`, { id: renaming!, name: name.trim() }, t('Zmień nazwę wariantu', 'Rename option')); setRenaming(null); } }} />
      </Dialog>
    </div>
  );
}
