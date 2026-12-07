// View bar (ux-v2 spec §4.3): bottom-left of the canvas, role="toolbar" labelled "View". ≤ 4 editor items (level
// picker, view-mode switch, toggles, "View options ▾"), then the host's zoom: − / percent / + / Fit all.
import { useRef, type ReactNode } from 'react';
import type { ViewBar, ViewItem } from '../../../sdk/chrome';
import { Icon, I, Menu, cx } from '../../../sdk/ui/kit';
import { CommandButton, tx, useRoving, type Locale } from './common';

export function ViewBarHost({ bar, locale, labels }: { bar: ViewBar; locale: Locale; labels: { view: string; zoomIn: string; zoomOut: string; fit: string; zoom(n: number): string } }) {
  const T = tx(locale);
  const ref = useRef<HTMLDivElement>(null);
  // count focusable items to keep one tab stop
  const count = bar.items.reduce((n, it) => n + (it.type === 'segmented' ? it.options.length : 1), 0) + (bar.zoom ? 3 : 0);
  const { cur, setFocus, onKeyDown } = useRoving(ref, count);
  let k = -1;
  const ti = () => { k++; const i = k; return { tabIndex: i === cur ? 0 : -1, onFocus: () => setFocus(i) }; };
  const item = (it: ViewItem): ReactNode => {
    if (it.type === 'menu') { const p = ti(); return <CommandButton key={it.id} cmd={{ id: `view.${it.id}`, label: it.label, icon: I.layout, kind: 'menu', items: it.commands }} locale={locale} {...p} testPrefix="vcmd" compact />; }
    if (it.type === 'toggle') {
      const p = ti();
      return <button key={it.id} type="button" data-rv="" {...p} data-testid={`vcmd-${it.id}`} className={cx('ds-tbtn', 'ev2-cmd', 'ev2-cmd--compact', it.on && 'is-active')} aria-pressed={it.on} onClick={() => it.onChange(!it.on)}><span className="ds-tbtn__label">{T(it.label)}</span></button>;
    }
    if (it.type === 'segmented') {
      return (
        <span key={it.id} role="group" aria-label={T(it.label)} className="ev2-vgroup">
          {it.options.map(o => { const p = ti(); return <button key={o.value} type="button" data-rv="" {...p} data-testid={`vcmd-${it.id}-${o.value}`} className={cx('ds-tbtn', 'ev2-cmd', 'ev2-cmd--compact', it.value === o.value && 'is-active')} aria-pressed={it.value === o.value} onClick={() => it.onChange(o.value)}><span className="ds-tbtn__label">{T(o.label)}</span></button>; })}
        </span>
      );
    }
    const p = ti();
    const current = it.options.find(o => o.value === it.value);
    return (
      <Menu key={it.id} label={T(it.label)} align="start" items={it.options.map(o => ({ id: `${it.id}-${o.value}`, label: T(o.label), hint: o.value === it.value ? '✓' : undefined, onSelect: () => it.onChange(o.value) }))}
        trigger={({ toggle, ref: r, open }) => (
          <button ref={r} type="button" data-rv="" {...p} data-testid={`vcmd-${it.id}`} className="ds-tbtn ev2-cmd ev2-cmd--compact ev2-cmd--strong" aria-haspopup="menu" aria-expanded={open}
            aria-label={`${T(it.label)}: ${T(current?.label)}`} onClick={e => { e.stopPropagation(); toggle(); }}>
            <span className="ds-tbtn__label">{T(current?.label) || T(it.label)}</span><Icon d={I.chevronDown} size={14} />
          </button>
        )} />
    );
  };
  const sep = (key: string) => <span key={key} role="separator" aria-orientation="vertical" className="ds-toolbar__sep" />;
  const nodes: ReactNode[] = [];
  bar.items.forEach((it, i) => { if (i) nodes.push(sep(`s${i}`)); nodes.push(item(it)); });
  if (bar.zoom) {
    const z = bar.zoom;
    if (nodes.length) nodes.push(sep('sz'));
    const a = ti(), b = ti(), c = ti();
    nodes.push(
      <button key="zo" type="button" data-rv="" {...a} data-testid="vcmd-zoom-out" className="ds-tbtn ev2-cmd ds-tbtn--icon" aria-label={labels.zoomOut} title={labels.zoomOut} onClick={z.zoomOut}><Icon d={I.zoomOut} size={18} /></button>,
      <span key="zp" className="ev2-zoom ds-num" aria-label={labels.zoom(Math.round(z.percent))}>{Math.round(z.percent)}%</span>,
      <button key="zi" type="button" data-rv="" {...b} data-testid="vcmd-zoom-in" className="ds-tbtn ev2-cmd ds-tbtn--icon" aria-label={labels.zoomIn} title={labels.zoomIn} onClick={z.zoomIn}><Icon d={I.zoomIn} size={18} /></button>,
      <button key="zf" type="button" data-rv="" {...c} data-testid="vcmd-fit" className="ds-tbtn ev2-cmd ev2-cmd--compact" onClick={z.fit}><Icon d={I.fit} size={18} /><span className="ds-tbtn__label">{labels.fit}</span></button>,
    );
  }
  if (!nodes.length) return null;
  return <div ref={ref} role="toolbar" aria-label={labels.view} className="ds-toolbar ev2-viewbar" data-testid="view-bar" data-canvas-obstacle="" onKeyDown={onKeyDown}>{nodes}</div>;
}
