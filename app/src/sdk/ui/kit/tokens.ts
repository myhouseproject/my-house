// Design tokens as TS constants (mirror of tokens.css) plus semantic maps: categories, port data types
// with glyph shapes, freshness → status pill. Design: docs/design/ux.md §2.4, §7.1, §7.4; ux-v2.md §12.
// Part of the kit (sdk/ui/kit): imports nothing outside sdk/ and React (sdk/boundaries.ts).

/** Port/part freshness. Structurally identical to core/model `Freshness` (sdk/ui/tokens.test.ts asserts it); declared
 *  here so the kit does not import core/. */
export type Freshness = 'fresh' | 'stale' | 'pinned-behind' | 'computing' | 'error' | 'blocked' | 'to_verify' | 'planned' | 'incomplete';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
export interface L10n { pl: string; en: string }

export const COLORS = {
  canvas: '#F6F7F9', surface: '#FFFFFF', line: '#E3E6EA', lineStrong: '#D5D9DF',
  ink: '#111827', ink2: '#374151', ink3: '#4B5563', muted: '#6B7280',
  accent: '#1E4E8C', accentStrong: '#163A69', accentTint: '#EEF3FA',
  successBg: '#ECF7F1', successFg: '#1B5E3F', warningBg: '#FDF6E7', warningFg: '#7A4E00',
  dangerBg: '#FDEEEE', dangerFg: '#9B1C1C', infoBg: '#EEF3FA', infoFg: '#163A69',
  /** v2: boundary of every form control and unfilled button (ux-v2.md §12, WCAG 1.4.11 ≥ 3:1). */
  controlBorder: '#7D8694', controlBorderHover: '#4B5563',
  surfaceSunken: '#F9FAFB', surfaceMuted: '#F3F4F6', lineSubtle: '#EEF0F3', accentLine: '#C5D6EC', accentPressed: '#DCE6F4', inkDisabled: '#9CA3AF',
  overlay: 'rgba(17,24,39,.40)', selFill: 'rgba(30,78,140,.12)',
} as const;

export const SHAPE = { radiusCard: 10, radiusControl: 6, radiusPill: 999, controlH: 36, controlHTouch: 44, spacing: [4, 8, 12, 16, 24, 32, 48] } as const;

/** v2 layout dimensions in px (ux-v2.md §12) – mirrored as --topbar-h, --rail-w, … in tokens.css. */
/** v2 layout (ux-v2.md §3, §4, §12). Host-canvas density (E02-F01-S02): one 40 px ribbon row (tabs + commands), a pane of
 *  20.5 % of the window between paneMinW and paneW (user-resizable to paneMaxW), a 72 px pane switcher, a 24 px status bar
 *  and a 48 px icon rail while an editor is open – the canvas gets ≥ 60 % of a 1440×900 window with the pane open and
 *  ≥ 80 % with it closed. */
export const LAYOUT = { topbarH: 48, railW: 208, railWEditor: 48, ribbonTabsH: 36, ribbonH: 40, commandH: 32, paneW: 320, paneMinW: 260, paneMaxW: 640, paneSwitcherW: 72, statusBarH: 24, segmentedH: 26 } as const;

/** Text/background and boundary pairs the product relies on, with the WCAG minimum each must meet
 *  (sdk/ui/tokens.test.ts computes every ratio). 4.5 = body text (1.4.3), 3 = large text / non-text (1.4.11). */
export const CONTRAST_PAIRS: { fg: keyof typeof COLORS; bg: keyof typeof COLORS; min: number; use: string }[] = [
  { fg: 'ink', bg: 'surface', min: 4.5, use: 'body text' },
  { fg: 'ink', bg: 'canvas', min: 4.5, use: 'body text on the canvas' },
  { fg: 'ink2', bg: 'surface', min: 4.5, use: 'secondary text' },
  { fg: 'ink2', bg: 'canvas', min: 4.5, use: 'secondary text on the canvas' },
  { fg: 'ink3', bg: 'surface', min: 4.5, use: 'hints, placeholders' },
  { fg: 'ink3', bg: 'canvas', min: 4.5, use: 'hints on the canvas' },
  { fg: 'muted', bg: 'surface', min: 4.5, use: 'muted ≥ 12 px text, white only' },
  { fg: 'accent', bg: 'surface', min: 4.5, use: 'links, accent text' },
  { fg: 'accentStrong', bg: 'accentTint', min: 4.5, use: 'selected tab / chip text' },
  { fg: 'surface', bg: 'accent', min: 4.5, use: 'primary button label' },
  { fg: 'surface', bg: 'accentStrong', min: 4.5, use: 'primary button hover' },
  { fg: 'successFg', bg: 'successBg', min: 4.5, use: 'Up to date / Done' },
  { fg: 'warningFg', bg: 'warningBg', min: 4.5, use: 'To fix' },
  { fg: 'dangerFg', bg: 'dangerBg', min: 4.5, use: 'errors' },
  { fg: 'infoFg', bg: 'infoBg', min: 4.5, use: 'info banner' },
  { fg: 'surface', bg: 'ink', min: 4.5, use: 'tooltip, toast' },
  { fg: 'controlBorder', bg: 'surface', min: 3, use: 'control boundary on white' },
  { fg: 'controlBorder', bg: 'canvas', min: 3, use: 'control boundary on the canvas' },
  { fg: 'controlBorder', bg: 'surfaceSunken', min: 3, use: 'control boundary on sunken surfaces' },
  { fg: 'controlBorder', bg: 'surfaceMuted', min: 3, use: 'control boundary on muted surfaces' },
  { fg: 'controlBorderHover', bg: 'surface', min: 3, use: 'control boundary (hover)' },
  { fg: 'accent', bg: 'surface', min: 3, use: 'focus ring, selected tab bar' },
  { fg: 'accent', bg: 'canvas', min: 3, use: 'focus ring on the canvas' },
];

// ---------- categories (ux.md §7.4) ----------
export type CategoryId = 'sources' | 'building' | 'interiors' | 'services' | 'site' | 'money' | 'deliverables' | 'assistant' | 'library';
export interface CategoryToken { id: CategoryId; label: L10n; color: string; tint: string }
export const CATEGORIES: CategoryToken[] = [
  { id: 'sources', label: { pl: 'Źródła', en: 'Sources' }, color: '#475569', tint: '#F1F5F9' },
  { id: 'building', label: { pl: 'Budynek', en: 'Building' }, color: '#1E4E8C', tint: '#EEF3FA' },
  { id: 'interiors', label: { pl: 'Wnętrza', en: 'Interiors' }, color: '#0F766E', tint: '#EAF6F4' },
  { id: 'services', label: { pl: 'Instalacje', en: 'Services' }, color: '#6D28D9', tint: '#F3EEFC' },
  { id: 'site', label: { pl: 'Teren', en: 'Site' }, color: '#15803D', tint: '#ECF7F1' },
  { id: 'money', label: { pl: 'Ilości i koszty', en: 'Quantities & money' }, color: '#B45309', tint: '#FDF6E7' },
  { id: 'deliverables', label: { pl: 'Dokumenty wynikowe', en: 'Deliverables' }, color: '#BE185D', tint: '#FCEEF4' },
  { id: 'assistant', label: { pl: 'Asystent', en: 'Assistant' }, color: '#163A69', tint: '#EEF3FA' },
  { id: 'library', label: { pl: 'Biblioteka', en: 'Library' }, color: '#4B5563', tint: '#F3F4F6' },
];
export const categoryToken = (id: string): CategoryToken => CATEGORIES.find(c => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];

// ---------- port data types (ux.md §2.4) – colour is ALWAYS paired with a glyph shape ----------
export type DataTypeId = 'measure' | 'underlay' | 'file' | 'shell' | 'room' | 'product' | 'decision' | 'qty' | 'cost' | 'view' | 'site' | 'other';
export type Glyph = 'circle' | 'bar' | 'page' | 'square' | 'house' | 'diamond' | 'star' | 'triangle' | 'triangle-down' | 'hexagon' | 'cross' | 'dot';
export interface DataTypeToken { id: DataTypeId; label: L10n; color: string; cssVar: string; glyph: Glyph; contracts: string[] }
export const DATA_TYPES: DataTypeToken[] = [
  { id: 'measure', label: { pl: 'Pomiary', en: 'Measurements' }, color: '#0E7490', cssVar: '--dt-measure', glyph: 'circle', contracts: ['Measurements'] },
  { id: 'underlay', label: { pl: 'Podkład', en: 'Underlay' }, color: '#6B7280', cssVar: '--dt-underlay', glyph: 'bar', contracts: ['ScaledUnderlay'] },
  { id: 'file', label: { pl: 'Pliki', en: 'Files' }, color: '#4B5563', cssVar: '--dt-file', glyph: 'page', contracts: ['FileSet', 'PdfPageSet', 'Image', 'PdfDocument'] },
  { id: 'shell', label: { pl: 'Bryła i kondygnacje', en: 'Levels & shell' }, color: '#1E4E8C', cssVar: '--dt-shell', glyph: 'square', contracts: ['Geometry.Level', 'Geometry.Building', 'LevelDefs', 'SemanticModel', 'ElementSet'] },
  { id: 'room', label: { pl: 'Pomieszczenia i powierzchnie', en: 'Rooms & surfaces' }, color: '#0F766E', cssVar: '--dt-room', glyph: 'house', contracts: ['RoomSet', 'SurfaceSet', 'RoomSheet'] },
  { id: 'product', label: { pl: 'Produkty i materiały', en: 'Products & materials' }, color: '#7C3AED', cssVar: '--dt-product', glyph: 'diamond', contracts: ['ProductRef', 'TypeLibrary', 'PatternLibrary', 'PlacementSet', 'ServicePointSet'] },
  { id: 'decision', label: { pl: 'Wybory', en: 'Selections' }, color: '#BE185D', cssVar: '--dt-decision', glyph: 'star', contracts: ['VariantSet', 'Decision'] },
  { id: 'qty', label: { pl: 'Ilości', en: 'Quantities' }, color: '#B45309', cssVar: '--dt-qty', glyph: 'triangle', contracts: ['Quantities', 'Table'] },
  { id: 'cost', label: { pl: 'Koszty', en: 'Costs' }, color: '#92400E', cssVar: '--dt-cost', glyph: 'triangle-down', contracts: ['Budget'] },
  { id: 'view', label: { pl: 'Widoki', en: 'Views' }, color: '#9F1239', cssVar: '--dt-view', glyph: 'hexagon', contracts: ['Drawing2D', 'Scene3D', 'FinishLayout'] },
  { id: 'site', label: { pl: 'Teren', en: 'Site' }, color: '#15803D', cssVar: '--dt-site', glyph: 'cross', contracts: ['SitePlacement', 'Terrain'] },
  { id: 'other', label: { pl: 'Inne dane', en: 'Other data' }, color: '#4B5563', cssVar: '--dt-other', glyph: 'dot', contracts: [] },
];

/** 'Measurements@^1' → data type token (unknown contracts → 'other'). */
export function dataTypeOf(contract: string): DataTypeToken {
  const id = contract.split('@')[0];
  return DATA_TYPES.find(d => d.contracts.includes(id)) ?? DATA_TYPES[DATA_TYPES.length - 1];
}

// ---------- freshness → status pill (label + glyph + tone, never colour only) ----------
export interface FreshnessToken { label: L10n; glyph: string; tone: Tone; dashed?: boolean }
export const FRESHNESS: Record<Freshness, FreshnessToken> = {
  fresh: { label: { pl: 'Aktualne', en: 'Up to date' }, glyph: '✓', tone: 'success' },
  stale: { label: { pl: 'Wymaga aktualizacji', en: 'To review' }, glyph: '⚠', tone: 'warning' },
  'pinned-behind': { label: { pl: 'Przypięte – źródło nowsze', en: 'Kept at an older version' }, glyph: '📌', tone: 'warning' },
  computing: { label: { pl: 'Przeliczanie…', en: 'Updating…' }, glyph: '◌', tone: 'accent' },
  error: { label: { pl: 'Błąd', en: 'Error' }, glyph: '✕', tone: 'danger' },
  blocked: { label: { pl: 'Zablokowane', en: 'Blocked' }, glyph: '⊘', tone: 'danger' },
  to_verify: { label: { pl: 'Do sprawdzenia', en: 'To verify' }, glyph: '?', tone: 'warning' },
  planned: { label: { pl: 'Planowany', en: 'Planned' }, glyph: '◇', tone: 'neutral', dashed: true },
  incomplete: { label: { pl: 'Niekompletny', en: 'Incomplete' }, glyph: '○', tone: 'neutral' },
};
export const FRESHNESS_ORDER: Freshness[] = ['error', 'blocked', 'stale', 'pinned-behind', 'to_verify', 'computing', 'incomplete', 'planned', 'fresh'];

export type MaturityId = 'ready' | 'basic' | 'preview' | 'planned';
export const MATURITY: Record<MaturityId, { label: L10n; tone: Tone }> = {
  ready: { label: { pl: 'Gotowy', en: 'Ready' }, tone: 'success' },
  basic: { label: { pl: 'Podstawowy', en: 'Basic' }, tone: 'accent' },
  preview: { label: { pl: 'Wersja próbna', en: 'Preview' }, tone: 'warning' },
  planned: { label: { pl: 'Planowany', en: 'Planned' }, tone: 'neutral' },
};

export const SEVERITY: Record<'error' | 'warning' | 'info', { label: L10n; glyph: string; tone: Tone }> = {
  error: { label: { pl: 'Błąd', en: 'Error' }, glyph: '✕', tone: 'danger' },
  warning: { label: { pl: 'Ostrzeżenie', en: 'Warning' }, glyph: '⚠', tone: 'warning' },
  info: { label: { pl: 'Informacja', en: 'Info' }, glyph: 'i', tone: 'accent' },
};
