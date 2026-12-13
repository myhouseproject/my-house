// The building model's chrome declaration (ux-v2 spec §9 "Massing and roof", plan S4a; reference: View3D.dc.html).
// Pure: the editor passes its state and handlers, this builds the EditorChrome that useEditorChrome publishes.
//   Roof     Select V │ Roof shape · More tools ▾ (Slab, Stair, Railing, Post, Section box)
//   Present  View snapshot (PNG) · Saved views
//   Check    Check regulations │ Compare finish options ▾ (only when the finishes offer options)
//   View bar  View: Outside | Top · Level ▾ (more than one level) · View options ▾ (layout 3D / 3D with plan / plan,
//             cutaway, edges, X-ray, room heights) · zoom − % + · Fit all (host)
//   Ctrl K   zoom to selection, fit all, 3D quality, every named camera view, categories, 3D backdrop
// Roof windows are edited in the roof's Properties. Commands the mockup shows that do not exist yet (dormer, chimney, facade, walk through the house,
// 360° panorama, sun and shadow, walkthrough link, recent changes) are not declared – see the S4a gap list.
import type { ChromeCommand, ChromePanes, ChromeStatus, EditorChrome, ObjectToolbar, PaneId, ViewItem } from '../../../sdk/chrome';
import type { Urn } from '../../../core/model';

export type Tool = 'select' | 'slab' | 'stair' | 'railing' | 'post' | 'section' | 'views';
export type Layout = '3d' | 'split' | '2d';
export type CameraView = 'outside' | 'top';

/** 24×24 stroke icons (path data). */
export const ICON = {
  select: 'M5 3l12 9-6 1-3 6z',
  roof: 'M3 13l9-8 9 8M6 11v8h12v-8',
  slab: 'M3 10h18v4H3z',
  stair: 'M4 20h4v-4h4v-4h4V8h4',
  railing: 'M3 7h18M5 7v12M19 7v12M9.5 7v12M14.5 7v12M3 19h18',
  post: 'M10 4h4v15h-4zM6 19h12M7 4h10',
  box: 'M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10',
  more: 'M4.5 11.5h1v1h-1zM11.5 11.5h1v1h-1zM18.5 11.5h1v1h-1z',
  photo: 'M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 100 6 3 3 0 000-6z',
  views: 'M4 7h12v12H4zM8 3h12v12',
  check: 'M5 12l5 5 9-10',
  options: 'M8 4v16M16 4v16M4 8h4M16 16h4',
  outside: 'M12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
  top: 'M12 4v16M8 8l4-4 4 4',
  level: 'M4 18h16M4 13h16M4 8h16',
  cut: 'M3 12h18M6 8l6-4 6 4M6 16l6 4 6-4',
  plan: 'M4 4h16v16H4zM4 12h9M13 4v16',
  split: 'M4 5h16v14H4zM12 5v14',
  front: 'M4 6h16v12H4z',
  edges: 'M4 4h16v16H4zM4 4l16 16',
  xray: 'M12 5c-5 0-9 7-9 7s4 7 9 7 9-7 9-7-4-7-9-7zM12 9v6',
  height: 'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4',
  quality: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  category: 'M4 6h16M4 12h10M4 18h6',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  pitch: 'M3 19h18M3 19 17 7M12 19a7 7 0 0 0-2-5',
  overhang: 'M3 12 12 4l9 8M1 14l2-2M23 14l-2-2',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  close: 'M6 6l12 12M18 6 6 18',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
} as const;

const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;
const NO_LEVELS = { reason: 'Connect a floor plan first – the model is built from its walls.' } as const;

export interface NamedViewItem { id: string; label: string }
export interface ModelChromeState {
  tool: Tool;
  readOnly: boolean;
  hasLevels: boolean;
  hasBounds: boolean;
  hasRoof: boolean;
  /** a room's own 3D view (bathroom, room on its own floor): no roof tool */
  roomView?: boolean;
  sectionOn: boolean;
  layout: Layout;
  camera: CameraView | null;
  levels: { value: string; label: string }[];
  level: string;                              // '' = all levels
  view: { cut: boolean; edges: boolean; xray: boolean; heights: boolean; tier: 'auto' | 'low' | 'high'; autoTier: 'low' | 'high'; tiles: boolean | null };
  categories: { id: string; label: string; on: boolean }[];
  namedViews: NamedViewItem[];
  options: { group: string; label: string; options: { id: string; name: string; on: boolean }[] }[];
  zoomPercent: number;
  hasSelection: boolean;
  status: ChromeStatus;
  summary: string;
  objectToolbar: ObjectToolbar | null;
  panes: ChromePanes;
  elementLabel(urn: Urn): string | undefined;
}

export interface ModelChromeActions {
  tool(t: Tool): void;
  roofShape(): void;
  toggleSection(): void;
  snapshot(): void;
  openPane(p: PaneId): void;
  camera(v: CameraView): void;
  namedView(id: string): void;
  level(id: string): void;
  layout(l: Layout): void;
  toggle(v: 'cut' | 'edges' | 'xray' | 'heights' | 'tiles'): void;
  tier(t: 'auto' | 'low' | 'high'): void;
  category(id: string): void;
  option(group: string, id: string): void;
  zoomIn(): void; zoomOut(): void; fit(): void; fitSelection(): void;
}

export function buildModelChrome(s: ModelChromeState, a: ModelChromeActions): EditorChrome {
  const writes = (c: ChromeCommand): ChromeCommand => (s.readOnly ? { ...c, disabled: READ_ONLY } : !s.hasLevels ? { ...c, disabled: NO_LEVELS } : c);
  const cmd = (id: string, label: string, icon: string, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => ({ id: `model.${id}`, label, icon, run, ...extra });
  const tool = (t: Exclude<Tool, 'select'>, label: string, icon: string, extra: Partial<ChromeCommand> = {}): ChromeCommand =>
    writes(cmd(t, label, icon, () => a.tool(s.tool === t ? 'select' : t), { kind: 'tool', active: s.tool === t, ...extra }));
  const toggle = (id: string, label: string, icon: string, on: boolean, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => cmd(`view.${id}`, label, icon, run, { active: on, ...extra });

  const roof: ChromeCommand[] = [
    cmd('select', 'Select', ICON.select, () => a.tool('select'), { kind: 'tool', action: 'tool.select', active: s.tool === 'select' }),
    ...(s.roomView ? [] : [writes(cmd('roofShape', 'Roof shape', ICON.roof, a.roofShape, { groupStart: true, keywords: ['roof', 'pitch', 'gable', 'hip', 'flat roof'] }))]),
    { id: 'model.moreTools', label: 'More tools', icon: ICON.more, kind: 'menu', groupStart: true, items: [
      tool('slab', 'Slab', ICON.slab, { keywords: ['floor', 'ceiling'] }),
      tool('stair', 'Stair', ICON.stair, { keywords: ['stairs', 'steps'] }),
      tool('railing', 'Railing', ICON.railing, { keywords: ['balustrade', 'handrail', 'gallery', 'balcony'] }),
      tool('post', 'Post', ICON.post, { keywords: ['column', 'pillar', 'porch', 'carport'] }),
      cmd('sectionBox', 'Section box', ICON.box, a.toggleSection, { active: s.sectionOn, keywords: ['clip', 'cut'], ...(s.hasBounds ? {} : { disabled: { reason: 'The model is empty – there is nothing to cut.' } }) }),
    ] },
  ];
  const present: ChromeCommand[] = [
    cmd('snapshot', 'View snapshot', ICON.photo, a.snapshot, { keywords: ['png', 'image', 'picture', 'render'] }),
    cmd('views', 'Saved views', ICON.views, () => a.tool(s.tool === 'views' ? 'select' : 'views'), { kind: 'tool', active: s.tool === 'views', keywords: ['camera', 'lens'] }),
  ];
  const check: ChromeCommand[] = [
    cmd('check', 'Check regulations', ICON.check, () => a.openPane('check'), { keywords: ['remarks', 'to fix', 'rules'] }),
    ...(s.options.length ? [{
      id: 'model.compare', label: 'Compare finish options', icon: ICON.options, kind: 'menu' as const, groupStart: true, keywords: ['variants', 'options'],
      items: s.options.flatMap(g => g.options.map(o => cmd(`option.${g.group}.${o.id}`, `${g.label}: option ${o.id}${o.name && o.name !== o.id ? ` (${o.name})` : ''}`, ICON.options, () => a.option(g.group, o.id), { active: o.on }))),
    }] : []),
  ];

  const tierLabel = s.view.autoTier === 'high' ? 'desktop' : 'phone';
  const viewOptions: ChromeCommand[] = [
    toggle('layout-3d', '3D only', ICON.outside, s.layout === '3d', () => a.layout('3d')),
    toggle('layout-split', '3D with the plan alongside', ICON.split, s.layout === 'split', () => a.layout('split'), { keywords: ['2d', 'split'] }),
    toggle('layout-2d', 'Plan only', ICON.plan, s.layout === '2d', () => a.layout('2d'), { keywords: ['2d'] }),
    toggle('cut', 'Cutaway at 1.6 m', ICON.cut, s.view.cut, () => a.toggle('cut'), { groupStart: true, keywords: ['horizontal section'], ...(s.readOnly ? { disabled: READ_ONLY } : {}) }),
    toggle('edges', 'Edges', ICON.edges, s.view.edges, () => a.toggle('edges'), { groupStart: true }),
    toggle('xray', 'X-ray', ICON.xray, s.view.xray, () => a.toggle('xray'), { keywords: ['transparent'] }),
    toggle('heights', 'Room heights', ICON.height, s.view.heights, () => a.toggle('heights'), { keywords: ['clear height'] }),
  ];
  // rarer view settings: Ctrl K only (a long View options menu would not fit a laptop screen)
  const quality: ChromeCommand[] = [
    toggle('tier-auto', `3D quality: automatic (${tierLabel})`, ICON.quality, s.view.tier === 'auto', () => a.tier('auto'), { keywords: ['shadows', 'performance'] }),
    toggle('tier-low', '3D quality: light', ICON.quality, s.view.tier === 'low', () => a.tier('low'), { keywords: ['shadows', 'performance'] }),
    toggle('tier-high', '3D quality: shadows and ambient light', ICON.quality, s.view.tier === 'high', () => a.tier('high'), { keywords: ['shadows', 'performance'] }),
  ];
  const items: ViewItem[] = [
    { type: 'segmented', id: 'camera', label: 'View', value: s.camera ?? '', options: [{ value: 'outside', label: 'Outside' }, { value: 'top', label: 'Top' }], onChange: v => a.camera(v as CameraView) },
    ...(s.levels.length > 1 ? [{ type: 'select' as const, id: 'level', label: 'Level', value: s.level, options: [{ value: '', label: 'All levels' }, ...s.levels], onChange: a.level }] : []),
    { type: 'menu', id: 'view-options', label: 'View options', commands: viewOptions },
  ];

  return {
    tabs: [
      { id: 'roof', label: 'Roof', commands: roof },
      { id: 'present', label: 'Present', commands: present },
      { id: 'check', label: 'Check', commands: check },
    ],
    activeTab: s.tool === 'views' ? 'present' : s.tool === 'select' ? undefined : 'roof',
    objectToolbar: s.objectToolbar,
    viewBar: { items, zoom: { percent: s.zoomPercent, zoomIn: a.zoomIn, zoomOut: a.zoomOut, fit: a.fit } },
    panes: s.panes,
    status: s.status,
    canvasSummary: s.summary,
    more: [
      cmd('fitSelection', 'Zoom to selection', ICON.fit, a.fitSelection, { action: 'view.fitSelection', ...(s.hasSelection ? {} : { disabled: { reason: 'Nothing is selected.' } }) }),
      cmd('fitAll', 'Show the whole model', ICON.fit, a.fit, { action: 'view.fit', keywords: ['zoom to fit', 'home view'] }),
      ...quality,
      ...s.namedViews.map(v => cmd(`camera.${v.id}`, `View from ${v.label}`, ICON.front, () => a.namedView(v.id), { keywords: ['camera'] })),
      ...s.categories.map(c => toggle(`cat.${c.id}`, `Show ${c.label.toLowerCase()}`, ICON.category, c.on, () => a.category(c.id), { keywords: ['category', 'filter'] })),
      ...(s.view.tiles === null ? [] : [toggle('tiles', '3D map backdrop', ICON.map, s.view.tiles, () => a.toggle('tiles'), { keywords: ['google', 'map'] })]),
    ],
    elementLabel: s.elementLabel,
  };
}
