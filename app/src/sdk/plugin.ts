// @myhouse/sdk – the component type plugin contract (FROZEN INTERFACE for R0; change only via the tech lead).
// A component type = one plugin in app/src/types/<name>/. Plugins never import each other; they couple
// only through data contracts (app/src/contracts). Design: docs/design/system-design.md §6.
import type { ComponentType as ReactComponentType } from 'react';
import type { z } from 'zod';
import type {
  Author, ClaimInput, CommandEnvelope, Component, ComponentId, ComponentStatus, Json, LoadedComponent,
  Parts, Patch, PortName, Problem, ProjectState, RefreshPolicy, Role, Status, Urn, WorkspaceId,
} from '../core/model';

export type Category = 'sources' | 'building' | 'interiors' | 'services' | 'site' | 'money' | 'deliverables' | 'assistant' | 'library';
export type Maturity = 'ready' | 'basic' | 'preview' | 'planned';

export interface Localized { en: string; pl?: string }

export interface InputPortDecl {
  name: PortName;
  contract: string;                              // 'Measurements@^1'
  cardinality: '1' | '0..1' | '1..n' | '0..n';
  filter?: 'none' | 'elements' | 'query';
  defaultPolicy: RefreshPolicy;
  required: boolean;
  label: Localized;
}

export interface OutputPortDecl {
  name: PortName;
  contract: string;                              // exact version produced: 'Measurements@1.0.0'
  cost: 'cheap' | 'heavy' | 'job';
  label: Localized;
}

export interface SuggestedSource { port: PortName; fromType: string; fromPort: PortName }

export interface ComponentTypeManifest {
  id: string;                                    // 'myhouse.survey'
  version: string;                               // semver of the type
  name: Localized;                               // { en: 'Survey', pl: 'Inwentaryzacja' }
  description: Localized;
  category: Category;
  icon: string;                                  // 24×24 SVG path data, stroke 1.5
  ports: { inputs: InputPortDecl[]; outputs: OutputPortDecl[] };
  suggestedSources?: SuggestedSource[];
  capabilities: Array<'editor2d' | 'editor3d' | 'compute' | 'import' | 'export' | 'ai'>;
  maturity: Maturity;
  /** R2 authoring modes (docs/design/AUTHORING-MODES.md): which modes the type supports and its importers.
   *  Optional – `sdk/authoring.ts authoringOf()` derives sensible defaults (YAML and form always, drawing for editors). */
  authoring?: AuthoringDecl | AuthoringModeLike[];
}

/** G-07 reconciliation: the short array form (`['file', 'yaml', 'drawing', 'form', 'external']`) is accepted too;
 *  'drawing' is an alias of 'draw'. Read it through `sdk/authoring.ts authoringDecl()`. */
export type AuthoringModeLike = AuthoringMode | 'drawing';

export type AuthoringMode = 'file' | 'yaml' | 'draw' | 'form' | 'capture' | 'assistant' | 'external';
export interface AuthoringDecl {
  modes: AuthoringMode[];
  /** Importer ids (sdk/importers.ts) that target this type, e.g. ['dxf-walls', 'csv-table']. */
  importers?: string[];
  /** For the generic CSV/XLSX importer: the type's command that takes `{ table: Table@1 }` (schedule-like tables). */
  tableCommand?: string;
  /** External source kinds the type can bind (agent G's source connectors), e.g. ['geoportal.parcel']. */
  sources?: string[];
}

export interface PartDecl {
  schema: z.ZodTypeAny;
  version: number;                               // current schema version; written as `${part}/${version}`
  migrate?: Record<number, (old: Json) => Json>; // from version n → n+1
}

export interface CreateContext { workspace: WorkspaceId; id: ComponentId; at: string; author: Author;
  /** Additive (OUT-SECT-006): the parts of the live items of the same type already in the workspace, so a new item can
   *  pick a free name (a second section is B-B, not A-A again). */
  siblings?: readonly Readonly<Parts>[] }

/** Resolved inputs for compute: per input port, the payloads of all connected sources (after filter). */
export type ResolvedInputs = Record<PortName, { connectorId: string; payload: unknown; status?: Status }[]>;

export interface ComputeContext {
  typeVersion: string;
  componentId: ComponentId;
  workspace: WorkspaceId;
  settings: Record<string, Json>;
  log(msg: string): void;
  signal?: AbortSignal;
}

export interface OutputDef {
  dependsOn: { parts?: string[]; settings?: boolean; inputs?: PortName[] };
  /** Pure and deterministic: no Date, Math.random, network. */
  compute(ctx: ComputeContext, parts: Parts, inputs: ResolvedInputs): unknown;
}

export interface ApplyContext { component: Component; at: string; author: Author; claim?: ClaimInput }

export interface CommandDef<P = Json> {
  type: string;                                  // namespaced by type: 'survey.addReading'
  schema: z.ZodType<P>;
  /** Pure: new parts (and optionally new settings) for the target component. The bus derives patches/inverse. */
  apply(ctx: ApplyContext, parts: Readonly<Parts>, payload: P): { parts: Parts; settings?: Record<string, Json> };
  touches?(payload: P, parts: Readonly<Parts>): Urn[];
  rights: { minRole: Role; aiAllowed: boolean; forbidsStatuses?: Status[] };
  describe(payload: P, locale: 'pl' | 'en'): string;
}

export interface CheckDef { id: string; run(ctx: ComputeContext, parts: Parts, outputs: Record<PortName, unknown>): Problem[] }
export interface MeasureDef { id: string; label: Localized; unit: string; port: PortName; evaluate(payload: unknown): number }

/** What every editor receives from the shell. Editors write ONLY through `dispatch`. */
export interface EditorProps {
  component: LoadedComponent;
  /** View mode the host shows this editor in (#823, additive): 'split' = beside a plan (lower quality, current level
   *  only), 'dollhouse' = roof and ceilings off, cut at `viewLevel`. Editors that do not know a mode ignore it. */
  viewMode?: 'split' | '3d' | 'dollhouse';
  /** The storey the plan beside shows (floor plan level id), for split and dollhouse. */
  viewLevel?: string;
  status: ComponentStatus | undefined;
  inputs: ResolvedInputs;                        // current input payloads (for display)
  outputs: Record<PortName, unknown>;            // last computed own outputs
  locale: 'pl' | 'en';
  dispatch(type: string, payload: Json, opts?: { label?: string; claim?: ClaimInput }): void;
  selection: Urn[];
  select(urns: Urn[]): void;
  /** Read-only access to the project, e.g. to list files of a connected Documents component. */
  project: ProjectState;
  blobUrl(path: string): string;                 // URL for a repo/blob path (local draft blob or remote)
  /** R1: route an edit to the component that owns the element (e.g. the 3D model editing a wall of a floor plan).
   *  Same bus, same undo stack; the target must be an upstream source of this component. */
  dispatchTo?(component: string, type: string, payload: Json, opts?: { label?: string; claim?: ClaimInput }): void;
  /** R1: open another component's editor focused on elements (lineage "jump to source"). */
  openComponent?(component: string, select?: Urn[]): void;
  /** R2: several commands (core.* workspace/component commands and plugin commands on any component) as ONE changeset /
   *  one undo step – "Użyj jako…", "room sheets for all rooms", the bathroom fit-out. Returns the changeset id. */
  transact?(label: string, commands: { type: string; target?: string; payload: Json; label?: string }[]): string;
  /** R2: "Why is this value what it is?" for an element ('ws/comp#R07.S2', optional field 'netArea_m2'). */
  explain?(urn: Urn, field?: string): void;
  /** R2: read-only last output of any component of the open workspace. */
  outputOf?(component: string, port: PortName): unknown;
  /** R2: the UNFILTERED source output behind one of this component's connectors (before its element filter). */
  sourcePayload?(connectorId: string): unknown;
}

/** R2 (D-R2-05/12): a template a type contributes – planned commands for one transact, then open `focus`. */
export interface TypeTemplate<O = Record<string, unknown>> {
  id: string;
  title: Localized;
  lead: Localized;
  /** May load its code on demand (a Promise): templates stay out of the boot chunk. */
  plan(state: ProjectState, opts: O, registry?: TypeRegistry): TemplatePlan | Promise<TemplatePlan>;
}
export interface TemplatePlan { label: string; commands: { type: string; target: string; payload: Json }[]; focus: ComponentId;
}

export interface CardProps { component: Component; status: ComponentStatus | undefined; locale: 'pl' | 'en' }

export interface FixtureSet {
  /** Example components of this type with parts, plus input payloads, and expected outputs by port. */
  cases: { name: string; component: LoadedComponent; inputs: ResolvedInputs; expected?: Record<PortName, unknown> }[];
}

export interface ComponentTypePlugin {
  manifest: ComponentTypeManifest;
  definition: {
    parts: Record<string, PartDecl>;            // part path → declaration
    create(ctx: CreateContext, settings: Record<string, Json>): Parts;
    validate?(parts: Parts): Problem[];
  };
  outputs: Record<PortName, OutputDef>;
  commands: CommandDef<any>[];                   // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Optional (boot budget): loads command bodies kept out of the boot chunk (sdk/define.ts lazyCommandBodies). The
   *  runtime awaits it before replaying a stored draft and starts it as soon as a workspace opens. */
  loadCommands?(): Promise<void>;
  checks?: CheckDef[];
  measures?: MeasureDef[];
  ui: {
    editor: () => Promise<{ default: ReactComponentType<EditorProps> }>;
    card?: ReactComponentType<CardProps>;
  };
  fixtures?: () => Promise<FixtureSet>;
  /** R2: templates offered by the shell (Create page, "Nowy składnik", room context menu). */
  templates?: TypeTemplate<any>[];   // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Optional: is the component still empty (the shell then offers the authoring modes strip)? Default: parts equal
   *  what create() makes AND – when it has connections – its outputs carry no content (shell/editor/ModesStrip.tsx). */
  isEmpty?(parts: Readonly<Parts>, outputs: Readonly<Record<string, unknown>>): boolean;
  /** Optional (2026-12-10, Land split): commands that bring an older workspace up to date across components (new
   *  items, moved data, connectors). The shell runs it once when a workspace opens, as one undoable step; null = nothing. */
  upgrade?(state: ProjectState): TypeUpgrade | null | Promise<TypeUpgrade | null>;
  /** Optional (2026-12-14, LIB-SRC-007): the parts as they may leave the project in a full workspace export
   *  (.myhouse.json) – references to files whose licence forbids sharing are taken out; the runtime then leaves
   *  those files out of the bundle. null = export as stored. */
  forExport?(parts: Readonly<Parts>): ExportParts | null | Promise<ExportParts | null>;
}

/** What ComponentTypePlugin.forExport returns: the parts to export and how many files were left out. */
export interface ExportParts { parts: Parts; withheld: number }

/** Registry: the only way the shell and engine reach plugins. */
export interface TypeRegistry {
  register(plugin: ComponentTypePlugin): void;
  get(typeId: string): ComponentTypePlugin | undefined;
  list(): ComponentTypePlugin[];
}

export type { Patch, CommandEnvelope };

/** What ComponentTypePlugin.upgrade returns: one undoable changeset that brings older workspaces up to date. */
export interface TypeUpgrade { label: string; commands: { type: string; target: string; payload: Json }[] }
