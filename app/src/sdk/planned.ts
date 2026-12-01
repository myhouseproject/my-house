// Placeholder types: manifest + ports + maturity 'planned' + a friendly planned editor. They exist in the
// catalogue and in lineage before they have a definition; a free-text notes part lets the owner capture intent.
import { z } from 'zod';
import type { Category, ComponentTypePlugin, InputPortDecl, Localized, OutputPortDecl, SuggestedSource } from './types';
import { defineCommand, definePart, definePlugin, readPart, withPart } from './define';

export const NotesPart = z.object({ notes: z.string() });
export type Notes = z.infer<typeof NotesPart>;

export interface PlannedSpec {
  name: string;                                   // short name: 'cladding' → id 'myhouse.cladding'
  title: Localized;
  description: Localized;
  category: Category;
  icon: string;
  inputs?: InputPortDecl[];
  outputs?: OutputPortDecl[];
  suggestedSources?: SuggestedSource[];
  capabilities?: ComponentTypePlugin['manifest']['capabilities'];
  coming?: Localized;                             // 'R4 – finishes'
}

export function definePlannedPlugin(spec: PlannedSpec): ComponentTypePlugin {
  const manifest: ComponentTypePlugin['manifest'] = {
    id: `myhouse.${spec.name}`, version: '0.1.0', name: spec.title, description: spec.description, category: spec.category,
    icon: spec.icon, ports: { inputs: spec.inputs ?? [], outputs: spec.outputs ?? [] },
    ...(spec.suggestedSources ? { suggestedSources: spec.suggestedSources } : {}),
    capabilities: spec.capabilities ?? [], maturity: 'planned',
  };
  return definePlugin({
    manifest,
    definition: {
      parts: { 'notes.yaml': definePart(NotesPart) },
      create: () => ({ 'notes.yaml': { notes: '' } }),
    },
    outputs: {},
    commands: [defineCommand<{ notes: string }>({
      type: `${spec.name}.setNotes`,
      schema: z.object({ notes: z.string().max(20000) }),
      update: (_ctx, parts, p) => withPart(parts, 'notes.yaml', { ...readPart<Notes>(parts, 'notes.yaml'), notes: p.notes }),
      describe: { pl: 'Zmiana notatek', en: 'Edit notes' },
      examples: () => [{ notes: 'Pierwsza notatka / first note' }],
    })],
    ui: { editor: () => import('./ui/PlannedEditor').then(m => ({ default: m.plannedEditorFor(manifest, spec.coming) })) },
    fixtures: async () => ({ cases: [] }),
  });
}

/** Read-only stand-in for a component whose type is not registered (E03-F02-S01: load as card, never fail). */
export function unknownTypePlugin(typeId: string): ComponentTypePlugin {
  const manifest: ComponentTypePlugin['manifest'] = {
    id: typeId, version: '0.0.0', name: { pl: `Nieznany typ ${typeId}`, en: `Unknown type ${typeId}` },
    description: { pl: 'Ten typ nie jest zainstalowany w tej wersji aplikacji. Dane są zachowane bez zmian.', en: 'This type is not installed in this app version. Data is kept unchanged.' },
    category: 'library', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01',
    ports: { inputs: [], outputs: [] }, capabilities: [], maturity: 'planned',
  };
  return {
    manifest,
    definition: { parts: {}, create: () => ({}) },
    outputs: {},
    commands: [],
    ui: { editor: () => import('./ui/PlannedEditor').then(m => ({ default: m.plannedEditorFor(manifest) })) },
  };
}
