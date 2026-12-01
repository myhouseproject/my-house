// Authoring modes (docs/design/AUTHORING-MODES.md): File, YAML, Drawing, Other interaction (form, capture,
// assistant, templates), External connector. Every mode writes the same canonical parts through commands; this module
// tells the shell which modes a type offers and carries the mode as provenance on every changeset.
import type { AuthoringMode, ComponentTypePlugin } from './plugin';

export const AUTHORING_MODES: AuthoringMode[] = ['file', 'yaml', 'draw', 'form', 'capture', 'assistant', 'external'];
export const MODE_LABEL: Record<AuthoringMode, { pl: string; en: string; verb: { pl: string; en: string } }> = {
  file: { pl: 'Plik', en: 'File', verb: { pl: 'z pliku', en: 'from a file' } },
  yaml: { pl: 'YAML', en: 'YAML', verb: { pl: 'z YAML', en: 'from YAML' } },
  draw: { pl: 'Rysunek', en: 'Drawing', verb: { pl: 'rysuj', en: 'draw' } },
  form: { pl: 'Formularz', en: 'Form', verb: { pl: 'formularz', en: 'form' } },
  capture: { pl: 'Pomiar', en: 'Capture', verb: { pl: 'pomiar telefonem', en: 'capture on the phone' } },
  assistant: { pl: 'Asystent', en: 'Assistant', verb: { pl: 'asystent', en: 'assistant' } },
  external: { pl: 'Źródło', en: 'Source', verb: { pl: 'ze źródła', en: 'from a source' } },
};

/** Provenance of a change: how it was authored and from what (file path + page, source id + time, …). */
export interface ChangeMode { mode: AuthoringMode; source?: string }

/** Modes a type offers: its declaration, or defaults (YAML + form always; file when an importer matches; drawing for
 *  2D/3D editors; capture when the type has a capture hook). Order = the order the shell shows them. */
export function authoringOf(plugin: ComponentTypePlugin, hasImporter = false): AuthoringMode[] {
  const d = plugin.manifest.authoring?.modes;
  const set = new Set<AuthoringMode>(d ?? []);
  if (!d) {
    if (hasImporter || plugin.manifest.capabilities.includes('import')) set.add('file');
    set.add('yaml');
    if (plugin.manifest.capabilities.some(c => c === 'editor2d' || c === 'editor3d')) set.add('draw');
    set.add('form');
    if (plugin.manifest.capabilities.includes('ai')) set.add('assistant');
  } else {
    set.add('yaml');                                    // every type's parts are YAML (rule 1)
    if (hasImporter) set.add('file');
  }
  return AUTHORING_MODES.filter(m => set.has(m));
}
