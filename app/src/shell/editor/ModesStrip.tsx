// Empty-state authoring strip (docs/design/AUTHORING-MODES.md §5: every component is usable with no inputs; its empty
// state offers the modes): "Zacznij: z pliku · z YAML · rysuj · formularz · pomiar · ze źródła".
import type { LoadedComponent } from '../../core/model';
import type { ComponentTypePlugin } from '../../sdk/plugin';
import { MODE_LABEL, authoringOf } from '../../sdk/authoring';
import { typeHasImporter } from '../../sdk/importers';
import { stableStringify } from '../../sdk/json';
import { Button, Menu } from '../../ds';
import { useShell } from '../context';
import { R } from '../router';
import { pickAndImport } from '../import/importHost';
import { sourceBindingsFor } from './sourceSlot';

/** True when every part still equals what create() makes (nothing authored yet). */
export function isEmptyComponent(plugin: ComponentTypePlugin, lc: LoadedComponent): boolean {
  try {
    const fresh = plugin.definition.create({ workspace: lc.component.workspace, id: lc.component.id, at: lc.component.lifecycle.created.at, author: lc.component.lifecycle.created.by }, lc.component.settings);
    return Object.keys(plugin.definition.parts).every(p => stableStringify(fresh[p] ?? null) === stableStringify(lc.parts[p] ?? null));
  } catch { return false; }
}

export function ModesStrip({ plugin, lc, onYaml, onForm }: { plugin: ComponentTypePlugin; lc: LoadedComponent; onYaml(): void; onForm(): void }) {
  const { locale, navigate } = useShell();
  const modes = authoringOf(plugin, typeHasImporter(plugin.manifest.id, plugin));
  const sources = sourceBindingsFor(plugin.manifest.id);
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const ws = lc.component.workspace;
  return (
    <div className="sh-modes" role="region" aria-label={t('Jak zacząć', 'How to start')}>
      <span className="sh-modes__lead">{t('Pusty składnik – zacznij:', 'Empty component – start:')}</span>
      {modes.map(m => {
        const label = MODE_LABEL[m].verb[locale];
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
      <span className="ds-hint">{t('Połączenia z innymi składnikami są opcjonalne – wzbogacają, nie blokują.', 'Connections to other components are optional – they enrich, never gate.')}</span>
    </div>
  );
}
