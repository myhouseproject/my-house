// Empty-state authoring strip (docs/design/AUTHORING-MODES.md §5: every component is usable with no inputs; its empty
// state offers the modes): "Zacznij: z pliku · z YAML · rysuj · formularz · pomiar · ze źródła".
import type { LoadedComponent } from '../../core/model';
import type { ComponentTypePlugin } from '../../sdk/plugin';
import { MODE_LABEL, authoringOf } from '../../sdk/authoring';
import { typeHasImporter } from '../../sdk/importers';
import { stableStringify } from '../../sdk/json';
import { useEffect, useRef, useState } from 'react';
import { Button, I, IconButton, Menu } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import { pickAndImport } from '../import/importHost';
import { sourceBindingsFor } from './sourceSlot';

/** Does an output payload carry content (a non-empty collection somewhere)? Status/titles alone do not count. */
export function hasContent(v: unknown, depth = 0): boolean {
  if (v === null || v === undefined || depth > 4) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v !== 'object') return false;
  return Object.entries(v as Record<string, unknown>).some(([k, x]) => !['status', 'title', 'units', 'unit', 'bounds', 'spec'].includes(k) && typeof x === 'object' && hasContent(x, depth + 1));
}

/** The component is empty: the plugin says so (`isEmpty`), or – by default – nothing is authored (every part equals
 *  what create() makes) AND, when it has connections, its outputs carry no content (a Building model fed by plans
 *  is not empty although its own parts are near-empty). */
export function isEmptyComponent(plugin: ComponentTypePlugin, lc: LoadedComponent, outputs: Readonly<Record<string, unknown>> = {}): boolean {
  if (plugin.isEmpty) { try { return plugin.isEmpty(lc.parts, outputs); } catch { return false; } }
  if (!partsPristine(plugin, lc)) return false;
  return !lc.component.connectors.length || !Object.values(outputs).some(v => hasContent(v));
}

/** True when every part still equals what create() makes (nothing authored yet). */
export function partsPristine(plugin: ComponentTypePlugin, lc: LoadedComponent): boolean {
  try {
    const fresh = plugin.definition.create({ workspace: lc.component.workspace, id: lc.component.id, at: lc.component.lifecycle.created.at, author: lc.component.lifecycle.created.by }, lc.component.settings);
    return Object.keys(plugin.definition.parts).every(p => stableStringify(fresh[p] ?? null) === stableStringify(lc.parts[p] ?? null));
  } catch { return false; }
}

/** ux-v2 S6e follow-up: the editor shows its own empty state (a kit StateView "empty" on the canvas, e.g. the floor
 *  plan's "The plan is empty…" card) – the strip then keeps only its buttons, without repeating the sentence. */
export const editorShowsEmptyState = (canvas: Element | null | undefined) => !!canvas?.querySelector('.mh-editor .ds-state--empty');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const dismissKey = (lc: LoadedComponent) => `myhouse.modes.dismissed.${lc.component.workspace}/${lc.component.id}`;
export const modesDismissed = (lc: LoadedComponent) => { try { return globalThis.localStorage?.getItem(dismissKey(lc)) === '1'; } catch { return false; } };

export function ModesStrip({ plugin, lc, onYaml, onForm }: { plugin: ComponentTypePlugin; lc: LoadedComponent; onYaml(): void; onForm(): void }) {
  const { locale, navigate, prefsState } = useShell();
  const pro = prefsState.mode === 'pro';
  const [dismissed, setDismissed] = useState(() => modesDismissed(lc));
  const ref = useRef<HTMLDivElement>(null);
  const [ownEmpty, setOwnEmpty] = useState(false);
  useEffect(() => {
    const canvas = ref.current?.closest('.ev2-canvas, .sh-edmain');
    if (!canvas) return;
    const check = () => setOwnEmpty(editorShowsEmptyState(canvas));
    check();
    const mo = new MutationObserver(check);
    mo.observe(canvas, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [dismissed]);
  if (dismissed) return null;
  const dismiss = () => { try { globalThis.localStorage?.setItem(dismissKey(lc), '1'); } catch { /* no storage */ } setDismissed(true); };
  // editing the part as text is a Pro tool (Ctrl K "Edit as text" stays available in Basic)
  const modes = authoringOf(plugin, typeHasImporter(plugin.manifest.id, plugin)).filter(m => m !== 'yaml' || pro);
  const sources = sourceBindingsFor(plugin.manifest.id);
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const ws = lc.component.workspace;
  return (
    <div ref={ref} className="sh-modes" role="region" aria-label={t('Jak zacząć', 'How to start')} data-own-empty={ownEmpty || undefined}>
      {!ownEmpty && <span className="sh-modes__lead">{t('Pusty składnik – zacznij:', 'Empty part – start:')}</span>}
      {modes.map(m => {
        const label = cap(m === 'yaml' ? t('jako tekst', 'Edit as text') : MODE_LABEL[m].verb[locale]);
        if (m === 'file') return <Button key={m} size="sm" onClick={() => pickAndImport({ component: lc.component.id })}>{label}</Button>;
        if (m === 'yaml') return <Button key={m} size="sm" onClick={onYaml}>{label}</Button>;
        if (m === 'form') return <Button key={m} size="sm" onClick={onForm}>{label}</Button>;
        if (m === 'capture') return <Button key={m} size="sm" onClick={() => navigate(R.capture(plugin.manifest.id))}>{label}</Button>;
        if (m === 'external') return sources.length
          ? <Menu key={m} size="sm" label={label} items={sources.map(b => ({ id: b.id, label: b.label[locale], onSelect: () => b.start({ ws, type: plugin.manifest.id, component: lc.component.id, locale }) }))} />
          : <Button key={m} size="sm" disabled title={t('Brak podłączonych źródeł danych', 'No data sources connected')}>{label}</Button>;
        if (m === 'draw') return <Button key={m} size="sm" variant="primary" onClick={() => (document.querySelector('.mh-editor canvas, .mh-editor svg, .mh-editor [tabindex]') as HTMLElement | null)?.focus()}>{label}</Button>;
        return <Button key={m} size="sm" disabled>{label}</Button>;
      })}
      {!ownEmpty && <span className="ds-hint">{t('Połączenia z innymi składnikami są opcjonalne – wzbogacają, nie blokują.', 'Using other parts is optional – you can add them at any time.')}</span>}
      <IconButton size="sm" icon={I.close} label={t('Nie pokazuj więcej dla tego składnika', 'Do not show again for this part')} onClick={dismiss} />
    </div>
  );
}
