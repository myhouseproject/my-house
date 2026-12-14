// The floor plan's chrome declaration (ux-v2 spec §9, plan S3; reference: Plan.dc.html). Pure: the editor passes its
// state and handlers, this builds the EditorChrome that useEditorChrome publishes.
//   Draw    Select V · Wall W · Room R · Door D · Window O · Dimension · More tools ▾ (Move, Copy, Rotate, Mirror,
//           Array, Match properties, Wall from underlay)
//   Insert  Text · From catalog │ PDF or DWG underlay · Phone measurement · Furniture   (links appear only when the
//           project has that part – types never create other types' parts themselves)
//   Check   Check regulations │ Room schedule
//   View bar  Level ▾ · View options ▾ (Heights, Level below, Plot and surroundings, Underlay, Snap to underlay, Snapping, selection filter,
//           Keyboard shortcuts) · zoom − % + · Fit all (host)
//   Ctrl K  Zoom to selection, Select all, snap kinds
// Tool keys come from the user's keyboard scheme (sdk/ui/keyboard.ts `action`); Window has no scheme action, so it
// carries the letter O.
import type { ChromeCommand, ChromePanes, ChromeStatus, EditorChrome, ObjectToolbar, PaneId, ViewItem } from '../../../sdk/chrome';
import type { FilterKind, SnapKind } from '../../../sdk/ui';
import type { Urn } from '../../../core/model';

export type ToolId = 'select' | 'wall' | 'opening' | 'room' | 'move' | 'copy' | 'rotate' | 'mirror' | 'array' | 'match' | 'text' | 'dimension' | 'trace' | 'separator';
export const TOOL_ACTION: Record<ToolId, string> = { select: 'tool.select', wall: 'tool.wall', opening: 'tool.opening', room: 'tool.room', move: 'tool.move', copy: 'tool.copy', rotate: 'tool.rotate', mirror: 'tool.mirror', array: 'tool.array', match: 'tool.match', text: 'tool.text', dimension: 'tool.dimension', trace: 'tool.trace', separator: 'tool.separator' };
export const TOOL_LABEL: Record<ToolId, string> = {
  select: 'Select', wall: 'Wall', opening: 'Door or window', room: 'Room', move: 'Move', copy: 'Copy', rotate: 'Rotate', mirror: 'Mirror', array: 'Array',
  match: 'Match properties', text: 'Text', dimension: 'Dimension', trace: 'Wall from underlay', separator: 'Room separator',
};

/** Value of the storey switcher's "Add a storey above" entry. */
export const ADD_STOREY = '__add-storey';
/** 24×24 stroke icons (path data). */
export const ICON = {
  select: 'M5 3l12 9-6 1-3 6z',
  wall: 'M3 7h18v4H3zM3 13h18v4H3z',
  room: 'M4 4h16v16H4z',
  door: 'M5 21V4h9v17M14 21a9 9 0 0 0-9-9',
  window: 'M4 9h16v6H4zM12 9v6',
  opening: 'M3 9h6v6H3zM15 9h6v6h-6zM9 15a6 6 0 0 0 6-6',
  dimension: 'M4 12h16M4 8v8M20 8v8',
  more: 'M4.5 11.5h1v1h-1zM11.5 11.5h1v1h-1zM18.5 11.5h1v1h-1z',
  export: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  rotate: 'M20 12a8 8 0 1 1-3-6.2M20 4v5h-5',
  mirror: 'M12 3v18M9 7 4 12l5 5zM15 7l5 5-5 5z',
  array: 'M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z',
  match: 'M14 4l6 6-9 9H5v-6zM12 6l6 6',
  text: 'M5 5h14M12 5v14',
  trace: 'M4 18 10 6l4 8 2-4 4 8M3 21h18',
  separator: 'M4 4h16v16H4zM12 4v3M12 10.5v3M12 17v3',
  catalog: 'M4 5h16v14H4zM4 10h16M10 10v9',
  plot: 'M3 20 9 4l6 10 3-4 3 10z',
  underlay: 'M6 3h9l4 4v14H6zM9 13h6M9 17h4',
  survey: 'M3 17L17 3l4 4L7 21H3zM12 8l2 2M9 11l1 1M15 5l2 2',
  furniture: 'M5 11h14v6H5zM7 17v3M17 17v3',
  kitchen: 'M4 10h16v10H4zM4 14h16M9 10v10M15 10v10M7 6h2M15 6h2',
  bathroom: 'M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM6 12V6a2 2 0 0 1 4 0',
  check: 'M5 12l5 5 9-10',
  schedule: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  height: 'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4M3 3h4M3 21h4',
  ghost: 'M4 8h16v12H4zM8 4h12v12',
  snap: 'M12 4v4M12 16v4M4 12h4M16 12h4M12 12h.01',
  help: 'M9 9a3 3 0 1 1 4 2.8c-.8.4-1 1-1 2.2M12 17h.01',
  filter: 'M4 5h16l-6 8v6l-4-2v-4z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  close: 'M6 6l12 12M18 6 6 18',
  all: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
} as const;

const SNAP_LABEL: Partial<Record<SnapKind, string>> = {
  endpoint: 'endpoints', midpoint: 'midpoints', intersection: 'intersections', perpendicular: 'perpendicular', parallel: 'parallel',
  extension: 'extensions', onFace: 'wall faces', axis: 'axes', grid: 'grid',
};
const FILTER_LABEL: Record<string, string> = { wall: 'walls', opening: 'doors and windows', room: 'rooms', annotation: 'texts and dimensions' };
const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;

export interface PlanChromeState {
  tool: ToolId;
  /** Kind of the armed opening preset (Door / Window are one tool with a preset). */
  openingKind: 'window' | 'door' | 'passage' | 'niche';
  readOnly: boolean;
  hasTrace: boolean;
  levels: { value: string; label: string }[];
  level: string;
  view: {
    heights: boolean; ghost: boolean; ghostAvailable: boolean; snaps: boolean;
    underlay: { on: boolean; trace: boolean } | null;
    /** The plot under the walls: shown/hidden, or `connect` – a Land part exists but is not connected yet. */
    plot: { on: boolean; connect?: boolean } | null;
    filter: ReadonlySet<FilterKind>; snapKinds: Partial<Record<SnapKind, boolean>>;
  };
  zoomPercent: number;
  /** Parts of the project this plan can open (shown only when present). */
  links: { land?(): void; underlay?(): void; survey?(): void; furniture?(): void; schedule?(): void; kitchen?(): void; bathroom?(): void; storey?(): void; roomBySize?(): void; sheet?(): void };
  hasSelection: boolean;
  status: ChromeStatus;
  summary: string;
  objectToolbar: ObjectToolbar | null;
  panes: ChromePanes;
  elementLabel(urn: Urn): string | undefined;
}

export interface PlanChromeActions {
  tool(id: ToolId, preset?: 'door' | 'window'): void;
  openPane(p: PaneId): void;
  toggle(v: 'heights' | 'ghost' | 'underlay' | 'trace' | 'snaps' | 'plot'): void;
  filter(k: FilterKind): void;
  snapKind(k: SnapKind): void;
  openLevel(id: string): void;
  zoomIn(): void; zoomOut(): void; fit(): void; fitSelection(): void;
  selectAll(): void;
  help(): void;
  /** Download the plan as an SVG drawing (Export ▾). */
  exportSvg(): void;
}

export function buildPlanChrome(s: PlanChromeState, a: PlanChromeActions): EditorChrome {
  const ro = (c: ChromeCommand): ChromeCommand => (s.readOnly ? { ...c, disabled: READ_ONLY } : c);
  const tool = (id: ToolId, extra: Partial<ChromeCommand> = {}): ChromeCommand => {
    const c: ChromeCommand = { id: `floorplan.${id}`, label: TOOL_LABEL[id], icon: ICON[id as keyof typeof ICON] ?? ICON.move, kind: 'tool', ...(id === 'trace' || id === 'separator' ? {} : { action: TOOL_ACTION[id] }), active: s.tool === id, run: () => a.tool(id), ...extra };
    return id === 'select' ? c : ro(c);
  };
  const opening = (kind: 'door' | 'window'): ChromeCommand => ro({
    id: `floorplan.${kind}`, label: kind === 'door' ? 'Door' : 'Window', icon: ICON[kind], kind: 'tool',
    ...(kind === 'door' ? { action: TOOL_ACTION.opening } : { shortcut: 'O' }),
    active: s.tool === 'opening' && s.openingKind === kind, keywords: kind === 'door' ? ['opening', 'doorway'] : ['opening', 'glazing'],
    run: () => a.tool('opening', kind),
  });
  const action = (id: string, label: string, icon: string, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => ({ id: `floorplan.${id}`, label, icon, run, ...extra });
  const toggle = (id: string, label: string, icon: string, on: boolean, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => ({ id: `floorplan.view.${id}`, label, icon, active: on, run, ...extra });

  // SHL-RIB-006 (#707, usability round 8 #14): each command lives in one place and no "More tools" junk drawer.
  // Draw holds the drawing tools, Modify ▾ only the tools that change what is drawn; adding things (a room by size, a
  // storey, furniture, an underlay to trace) is Insert. The catalog pane opens from View › Catalog (no second button).
  const draw: ChromeCommand[] = [
    tool('select'), tool('wall'), tool('room'),
    tool('separator', { keywords: ['split room', 'divide room', 'kitchen', 'open plan', 'room separation line', 'zone boundary'] }),
    opening('door'), opening('window'), tool('dimension'),
    { id: 'floorplan.modify', label: 'Modify', icon: ICON.move, kind: 'menu', groupStart: true, keywords: ['edit', 'transform'], items: [
      tool('move'), tool('copy'), tool('rotate'), tool('mirror'), tool('array'), tool('match'),
    ] },
  ];
  // what the plan is drawn over or from: one menu, so Insert stays one row with Import a file at its end
  const reference: ChromeCommand[] = [
    ...(s.links.land ? [action('land', 'Plot and surroundings', ICON.plot, s.links.land, { keywords: ['land', 'site', 'map', 'garden'] })] : []),
    ...(s.links.underlay ? [action('underlay', 'PDF or DWG underlay', ICON.underlay, s.links.underlay)] : []),
    ...(s.hasTrace ? [tool('trace')] : []),
    ...(s.links.survey ? [action('survey', 'Phone measurement', ICON.survey, s.links.survey)] : []),
  ];
  const insert: ChromeCommand[] = [
    tool('text'),
    ...(s.links.roomBySize ? [action('roomBySize', 'Room by size', ICON.ghost, s.links.roomBySize, { keywords: ['add a room by size', 'room size', 'type room', 'another room', 'second room', 'inside size', 'measured room'] })] : []),
    // usability round 3: furniture, kitchen units and bathroom fixtures from the drawing (testers only found them via search)
    ...(s.links.furniture ? [action('furniture', 'Furniture', ICON.furniture, s.links.furniture, { groupStart: true, keywords: ['bed', 'sofa', 'wardrobe', 'table', 'chair', 'desk'] })] : []),
    ...(s.links.kitchen ? [action('kitchen', 'Kitchen units', ICON.kitchen, s.links.kitchen, { keywords: ['cabinet', 'sink', 'hob', 'fridge', 'worktop', 'oven'] })] : []),
    ...(s.links.bathroom ? [action('bathroom', 'Bathroom fixtures', ICON.bathroom, s.links.bathroom, { keywords: ['toilet', 'wc', 'basin', 'shower', 'bath', 'tiles'] })] : []),
    ...(reference.length ? [{ id: 'floorplan.reference', label: 'Reference', icon: ICON.underlay, kind: 'menu' as const, groupStart: true, keywords: ['underlay', 'plot', 'trace', 'survey', 'measurement'], items: reference }] : []),
  ];
  const check: ChromeCommand[] = [
    action('check', 'Check regulations', ICON.check, () => a.openPane('check'), { keywords: ['remarks', 'to fix', 'rules'] }),
    ...(s.links.schedule ? [action('schedule', 'Room schedule', ICON.schedule, s.links.schedule, { groupStart: true })] : []),
  ];

  const filters = (['wall', 'opening', 'room', 'annotation'] as FilterKind[]).map(k =>
    toggle(`filter-${k}`, `Select ${FILTER_LABEL[k]}`, ICON.filter, s.view.filter.has(k), () => a.filter(k), { keywords: ['selection filter'] }));
  const viewOptions: ChromeCommand[] = [
    toggle('heights', 'Heights', ICON.height, s.view.heights, () => a.toggle('heights'), { keywords: ['clear height'] }),
    toggle('ghost', 'Level below', ICON.ghost, s.view.ghost && s.view.ghostAvailable, () => a.toggle('ghost'), s.view.ghostAvailable ? {} : { disabled: { reason: 'There is no level below this one.' } }),
    ...(s.view.plot ? [toggle('plot', s.view.plot.connect ? 'Show the plot' : 'Plot and surroundings', ICON.plot, s.view.plot.on, () => a.toggle('plot'), { keywords: ['land', 'site', 'map', 'boundary', 'garden'] })] : []),
    ...(s.view.underlay ? [
      toggle('underlay', 'Underlay', ICON.underlay, s.view.underlay.on, () => a.toggle('underlay')),
      toggle('trace', 'Snap to underlay lines', ICON.trace, s.view.underlay.trace, () => a.toggle('trace')),
    ] : []),
    toggle('snaps', 'Snapping', ICON.snap, s.view.snaps, () => a.toggle('snaps')),
    ...filters,
    action('shortcuts', 'Keyboard shortcuts', ICON.help, a.help),
  ];
  const items: ViewItem[] = [
    // usability round 5: the storey switcher also adds a storey (testers looked for "add storey" here, like ArchiCAD)
    ...(s.levels.length > 1 || s.links.storey ? [{ type: 'select' as const, id: 'level', label: 'Level', value: s.level, options: [...s.levels, ...(s.links.storey ? [{ value: ADD_STOREY, label: '+ Add a storey above' }] : [])], onChange: (v: string) => (v === ADD_STOREY ? s.links.storey?.() : a.openLevel(v)) }] : []),
    { type: 'menu', id: 'view-options', label: 'View options', commands: viewOptions },
  ];

  // Export (#707): the plan as a drawing file, and the way to a printable PDF (its sheet)
  const exportMenu: ChromeCommand = { id: 'floorplan.export', label: 'Export', icon: ICON.export, kind: 'menu', keywords: ['download', 'svg', 'pdf', 'print', 'drawing file'], items: [
    action('exportSvg', 'Plan as SVG drawing', ICON.export, a.exportSvg),
    s.links.sheet ? action('exportPdf', 'PDF for print (on a sheet)', ICON.export, s.links.sheet) : action('exportPdf', 'PDF for print (on a sheet)', ICON.export, () => undefined, { disabled: { reason: 'Add a Sheets item to this workspace first, then place this plan on a sheet.' } }),
  ] };

  return {
    trailing: [exportMenu],
    tabs: [
      { id: 'draw', label: 'Draw', commands: draw },
      { id: 'insert', label: 'Insert', commands: insert },
      { id: 'check', label: 'Check', commands: check },
    ],
    activeTab: s.tool === 'text' ? 'insert' : s.tool === 'select' ? undefined : 'draw',
    objectToolbar: s.objectToolbar,
    viewBar: { items, zoom: { percent: s.zoomPercent, zoomIn: a.zoomIn, zoomOut: a.zoomOut, fit: a.fit } },
    panes: s.panes,
    status: s.status,
    canvasSummary: s.summary,
    more: [
      // a storey is added from the Level picker on the view bar ("+ Add a storey above"); here for Ctrl K only
      ...(s.links.storey ? [action('storey', 'Add a storey above', ICON.ghost, s.links.storey, { keywords: ['level', 'floor', 'first floor', 'add storey', 'new level', 'upstairs'] })] : []),
      action('fitSelection', 'Zoom to selection', ICON.fit, a.fitSelection, s.hasSelection ? {} : { disabled: { reason: 'Nothing is selected.' } }),
      action('selectAll', 'Select all', ICON.all, a.selectAll),
      ...(Object.keys(SNAP_LABEL) as SnapKind[]).map(k => toggle(`snap-${k}`, `Snap to ${SNAP_LABEL[k]}`, ICON.snap, s.view.snapKinds[k] !== false, () => a.snapKind(k), { keywords: ['snapping'] })),
    ],
    elementLabel: s.elementLabel,
  };
}
