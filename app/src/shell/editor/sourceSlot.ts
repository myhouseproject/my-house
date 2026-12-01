// Mount point for EXTERNAL data-source bindings (authoring mode "External connector"). Agent G owns the source
// connector registry (`app/src/external/`, `shell/sources/`) and registers bindings here at integration:
//   registerSourceBinding({ id: 'geoportal.parcel', label, types: ['myhouse.site'], start({ ws, component?, type }) })
// `start` opens G's UI (Import = snapshot into parts through commands with mode 'external', or Live = a connector).
// The shell lists bindings for a type in "Nowy składnik → ze źródła" and in the editor's empty-state mode strip.
export interface SourceBindingContext { ws: string; type: string; component?: string; locale: 'pl' | 'en' }
export interface SourceBinding {
  id: string;
  label: { pl: string; en: string };
  /** Target type ids ('*' = any). */
  types: string[];
  policies?: ('import' | 'live')[];
  start(ctx: SourceBindingContext): void;
}
const bindings = new Map<string, SourceBinding>();
export function registerSourceBinding(b: SourceBinding): void { bindings.set(b.id, b); }
export const sourceBindingsFor = (type: string): SourceBinding[] => [...bindings.values()].filter(b => b.types.includes('*') || b.types.includes(type));
