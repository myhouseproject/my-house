// The site editor's chrome declaration (ux-v2 spec §9, plan S4b; reference: Site.dc.html). Pure: the editor passes its
// state and handlers, this builds the EditorChrome that useEditorChrome publishes.
//   Plot    Move building M · Place building P · Plot boundary G · Find parcel · More ▾
//           (Plot by size, Background map, Pick parcel, Neighbouring buildings, Terrain heights, From file, Place info, My location, Remove placement)
//   Garden  Driveway · Path · Terrace · Lawn · Planting bed · Fence · Tree (Land decision 2, 2026-12-09)
//   Check   Check distances · Plot balance · Sun and shadow │ Google Earth (KMZ)
//   View bar  Plan | Terrain 3D · Map background · Shadow at HH:MM · zoom − % + · Fit all (host)
//   Ctrl K  Pan the map (V – the default gesture: drag always pans), Background layers, Import file
// Commands that the mockup shows but that do not exist yet (compare variants) are not declared.
import type { ChromeCommand, ChromePanes, ChromeStatus, EditorChrome, ObjectToolbar, PaneId, ViewItem } from '../../../sdk/chrome';
import type { Urn } from '../../../core/model';

export type SiteTool = 'pan' | 'move' | 'place' | 'parcel' | 'info' | 'draw' | 'garden';
export type GardenTool = 'driveway' | 'path' | 'terrace' | 'lawn' | 'planting' | 'fence' | 'tree';
export type Topic = 'plot' | 'layers' | 'context' | 'terrain' | 'sun' | 'files' | 'garden';

export const ICON = {
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  place: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  parcel: 'M4 5l7-2 9 4-2 12-12 1zM4 5l2 15',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.5',
  boundary: 'M4 4h4M12 4h4M20 4v4M20 12v4M20 20h-4M12 20H8M4 20v-4M4 12V8',
  size: 'M4 6h16v12H4zM8 6v3M12 6v3M16 6v3',
  pan: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.6-1.5L8 13',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20',
  neighbours: 'M3 20V10l5-4 5 4v10zM13 20v-7l4-3 4 3v7M6 20v-4h4v4',
  terrain: 'M3 18l5-7 4 4 3-5 6 8zM3 21h18',
  file: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h4',
  check: 'M5 12l5 5 9-10',
  balance: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  earth: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z',
  more: 'M4.5 11.5h1v1h-1zM11.5 11.5h1v1h-1zM18.5 11.5h1v1h-1z',
  locate: 'M12 2v3M12 19v3M2 12h3M19 12h3M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  rotL: 'M4 12a8 8 0 1 0 3-6.2M4 4v5h5',
  rotR: 'M20 12a8 8 0 1 1-3-6.2M20 4v5h-5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  north: 'M12 3l5 16-5-4-5 4z',
  driveway: 'M7 21 9 3M17 21 15 3M12 5v2M12 11v2M12 17v2',
  path: 'M8 21c0-5 8-6 8-11 0-3-2-5-4-7',
  terrace: 'M3 10h18v9H3zM3 13h18M3 16h18M8 10v9M14 10v9',
  lawn: 'M4 20c1-4 2-6 2-9M9 20c0-4 1-7 3-10M15 20c0-3 1-6 3-8M3 20h18',
  planting: 'M12 20v-7M12 13c-3 0-5-2-5-5 3 0 5 2 5 5zM12 13c3 0 5-2 5-5-3 0-5 2-5 5zM6 20h12',
  fence: 'M5 21V6l2-2 2 2v15M15 21V6l2-2 2 2v15M3 10h18M3 16h18',
  tree: 'M12 21v-6M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12z',
} as const;

const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;

export interface SiteChromeState {
  /** Which Land item is open (2026-12-10: Land split into layer items) – its own tab comes first. */
  kind?: 'plot' | 'map' | 'terrain' | 'surroundings' | 'garden';
  /** The other Land items: open or add. */
  items?: { kind: string; name: string; open?(): void; add?(): void }[];
  tool: SiteTool;
  /** Armed garden element when tool = 'garden'. */
  garden?: GardenTool;
  mode: '2d' | '3d';
  readOnly: boolean;
  placed: boolean;
  hasBuilding: boolean;
  /** Reasons a command cannot run (null = available). */
  noSources: string | null;
  noParcelSource: string | null;
  sunTime: string | null;
  view: { map: boolean | null; shadows: boolean };
  zoomPercent: number | null;
  status: ChromeStatus;
  summary: string;
  objectToolbar: ObjectToolbar | null;
  panes: ChromePanes;
  elementLabel(urn: Urn): string | undefined;
}

export interface SiteChromeActions {
  tool(t: SiteTool): void;
  garden(k: GardenTool): void;
  topic(t: Topic, focus?: string): void;
  openPane(p: PaneId): void;
  background(): void;
  pickFile(): void;
  exportKmz(): void;
  myLocation(): void;
  clearGeo(): void;
  setMode(m: '2d' | '3d'): void;
  toggleMap(on: boolean): void;
  toggleShadows(on: boolean): void;
  zoomIn(): void; zoomOut(): void; fit(): void;
}

export function buildSiteChrome(s: SiteChromeState, a: SiteChromeActions): EditorChrome {
  const ro = (c: ChromeCommand): ChromeCommand => (s.readOnly && !c.disabled ? { ...c, disabled: READ_ONLY } : c);
  const notPlaced = { reason: 'Place the building on the map first.' };
  const tool = (id: SiteTool, label: string, icon: string, extra: Partial<ChromeCommand> = {}): ChromeCommand =>
    (id === 'pan' || id === 'info' ? (c: ChromeCommand) => c : ro)({ id: `site.${id}`, label, icon, kind: 'tool', active: s.tool === id && s.mode === '2d', run: () => a.tool(id), ...extra });
  const act = (id: string, label: string, icon: string, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => ({ id: `site.${id}`, label, icon, run, ...extra });

  const draw: ChromeCommand[] = [
    tool('move', 'Move building', ICON.move, { action: 'tool.move', keywords: ['rotate', 'turn'], ...(s.placed ? {} : { disabled: notPlaced }) }),
    tool('place', 'Place building', ICON.place, { shortcut: 'P', keywords: ['position', 'geo-reference'] }),
    tool('draw', 'Plot boundary', ICON.boundary, { shortcut: 'G', keywords: ['parcel outline', 'draw plot'] }),
    act('findParcel', 'Find parcel', ICON.search, () => a.topic('plot', 'find'), s.noSources ? { disabled: { reason: s.noSources } } : { groupStart: true, keywords: ['address', 'parcel number'] }),
    { id: 'site.moreTools', label: 'More tools', icon: ICON.more, kind: 'menu', groupStart: true, items: [
      ro(act('rectangle', 'Plot by size', ICON.size, () => a.topic('plot', 'rect'), { keywords: ['rectangle', 'width depth'] })),
      ro(act('background', 'Background map', ICON.map, a.background, s.noSources ? { disabled: { reason: s.noSources } } : { keywords: ['orthophoto', 'layers'] })),
      tool('parcel', 'Pick parcel', ICON.parcel, s.noParcelSource ? { disabled: { reason: s.noParcelSource } } : { keywords: ['land registry'] }),
      act('neighbours', 'Neighbouring buildings', ICON.neighbours, () => a.topic('context'), { keywords: ['roads', 'trees', 'context'] }),
      act('terrain', 'Terrain heights', ICON.terrain, () => a.topic('terrain'), { keywords: ['contours', 'slope'] }),
      ro(act('file', 'From file', ICON.file, a.pickFile, s.noSources ? { disabled: { reason: s.noSources } } : { keywords: ['KML', 'GML', 'DXF', 'survey map'] })),
      tool('info', 'Place info', ICON.info, s.noSources ? { disabled: { reason: s.noSources } } : { groupStart: true, keywords: ['local plan', 'utilities'] }),
      act('myLocation', 'My location', ICON.locate, a.myLocation),
      ro(act('clearGeo', 'Remove placement', ICON.trash, a.clearGeo, s.placed ? {} : { disabled: { reason: 'The building is not on the map.' } })),
    ] },
  ];
  const gardenTool = (k: GardenTool, label: string, keywords: string[], extra: Partial<ChromeCommand> = {}): ChromeCommand =>
    ro({ id: `site.garden.${k}`, label, icon: ICON[k], kind: 'tool', active: s.tool === 'garden' && s.garden === k && s.mode === '2d', run: () => a.garden(k), keywords: ['garden', ...keywords], ...extra });
  const garden: ChromeCommand[] = [
    gardenTool('driveway', 'Driveway', ['paving', 'parking', 'hardstanding']),
    gardenTool('path', 'Path', ['walkway', 'paving']),
    gardenTool('terrace', 'Terrace', ['patio', 'deck']),
    gardenTool('lawn', 'Lawn', ['grass', 'green area', 'biologically active'], { groupStart: true }),
    gardenTool('planting', 'Planting bed', ['plants', 'shrubs', 'flowers', 'hedge']),
    gardenTool('fence', 'Fence', ['boundary', 'gate', 'wall'], { groupStart: true }),
    gardenTool('tree', 'Tree', ['plant', 'shade']),
    { id: 'site.gardenMore', label: 'More', icon: ICON.more, kind: 'menu', groupStart: true, items: [
      act('levelGround', 'Level the ground', ICON.terrain, () => a.topic('terrain', 'pads'), { keywords: ['terrain', 'pad', 'earthworks', 'cut and fill', 'slope'] }),
    ] },
  ];
  const check: ChromeCommand[] = [
    act('checkDistances', 'Check distances', ICON.check, () => a.openPane('check'), { keywords: ['boundary', 'remarks', 'to fix'] }),
    act('balance', 'Plot balance', ICON.balance, () => a.topic('plot', 'balance'), { keywords: ['built-up', 'green area'] }),
    act('sun', 'Sun and shadow', ICON.sun, () => a.topic('sun'), s.placed ? { keywords: ['shadow study'] } : { disabled: notPlaced }),
    act('export', 'Google Earth (KMZ)', ICON.earth, a.exportKmz, { groupStart: true, ...(!s.placed ? { disabled: notPlaced } : s.noSources ? { disabled: { reason: s.noSources } } : { keywords: ['export', 'KML'] }) }),
  ];

  const items: ViewItem[] = [
    { type: 'segmented', id: 'view', label: 'View', value: s.mode, options: [{ value: '2d', label: 'Plan' }, { value: '3d', label: 'Terrain 3D' }], onChange: v => a.setMode(v === '3d' ? '3d' : '2d') },
    ...(s.view.map !== null ? [{ type: 'toggle' as const, id: 'map', label: 'Map background', on: s.view.map, onChange: a.toggleMap }] : []),
    ...(s.sunTime ? [{ type: 'toggle' as const, id: 'shadow', label: `Shadow at ${s.sunTime}`, on: s.view.shadows, onChange: a.toggleShadows }] : []),
  ];

  const kind = s.kind ?? 'plot';
  const itemsMenu: ChromeCommand[] = (s.items ?? []).length ? [{ id: 'site.landItems', label: 'Land items', icon: ICON.map, kind: 'menu', groupStart: true,
    items: (s.items ?? []).map(it => it.open ? act(`open.${it.kind}`, `Open ${it.name}`, ICON.map, it.open) : ro(act(`add.${it.kind}`, `Add ${it.name}`, ICON.map, it.add ?? (() => undefined)))) }] : [];
  const own: Record<string, { id: string; label: string; commands: ChromeCommand[] }> = {
    plot: { id: 'draw', label: 'Plot', commands: [...draw, ...itemsMenu] },
    // the Garden tab is full: the other Land items go into its More menu
    garden: { id: 'garden', label: 'Garden', commands: garden.map(c => (c.id === 'site.gardenMore' && itemsMenu[0] ? { ...c, items: [...(c.items ?? []), ...(itemsMenu[0].items ?? []).map((x, i) => (i === 0 ? { ...x, groupStart: true } : x))] } : c)) },
    terrain: { id: 'terrain', label: 'Terrain', commands: [
      act('terrain', 'Terrain heights', ICON.terrain, () => a.topic('terrain'), { keywords: ['contours', 'slope', 'elevation model'] }),
      act('levelGround', 'Level the ground', ICON.terrain, () => a.topic('terrain', 'pads'), { keywords: ['pad', 'earthworks', 'cut and fill'] }),
      ro(act('file', 'From file', ICON.file, a.pickFile, s.noSources ? { disabled: { reason: s.noSources } } : { groupStart: true, keywords: ['DEM', 'survey', 'XYZ', 'ASC'] })),
      ...itemsMenu] },
    surroundings: { id: 'surroundings', label: 'Surroundings', commands: [
      act('neighbours', 'Neighbouring buildings', ICON.neighbours, () => a.topic('context'), { keywords: ['roads', 'trees', 'utilities', 'context'] }),
      tool('info', 'Place info', ICON.info, s.noSources ? { disabled: { reason: s.noSources } } : { keywords: ['local plan', 'utilities', 'water', 'power', 'gas'] }),
      ro(act('file', 'From file', ICON.file, a.pickFile, s.noSources ? { disabled: { reason: s.noSources } } : { groupStart: true, keywords: ['KML', 'GML', 'DXF', 'GeoJSON', 'SHP'] })),
      ...itemsMenu] },
    map: { id: 'map', label: 'Map', commands: [
      ro(act('background', 'Base map', ICON.map, a.background, s.noSources ? { disabled: { reason: s.noSources } } : { keywords: ['orthophoto', 'aerial', 'OpenStreetMap', 'layers'] })),
      act('layers', 'Map layers', ICON.map, () => a.topic('layers')),
      act('myLocation', 'My location', ICON.locate, a.myLocation, { groupStart: true }),
      act('export', 'Google Earth (KMZ)', ICON.earth, a.exportKmz, { groupStart: true, ...(!s.placed ? { disabled: notPlaced } : s.noSources ? { disabled: { reason: s.noSources } } : { keywords: ['export', 'KML'] }) }),
      ...itemsMenu] },
  };
  const tabs = [own[kind], ...(kind === 'plot' || kind === 'garden' ? [{ id: 'check', label: 'Check', commands: check }] : [])];
  return {
    tabs,
    activeTab: kind !== 'plot' ? undefined : s.tool !== 'pan' && s.tool !== 'info' ? 'draw' : undefined,
    objectToolbar: s.objectToolbar,
    viewBar: { items, ...(s.zoomPercent !== null && s.mode === '2d' ? { zoom: { percent: s.zoomPercent, zoomIn: a.zoomIn, zoomOut: a.zoomOut, fit: a.fit } } : {}) },
    panes: s.panes,
    status: s.status,
    canvasSummary: s.summary,
    more: [
      tool('pan', 'Pan the map', ICON.pan, { action: 'tool.select', keywords: ['hand', 'navigate'] }),
      act('layers', 'Background layers', ICON.map, () => a.topic('layers')),
      act('files', 'Import or export files', ICON.file, () => a.topic('files')),
    ],
    elementLabel: s.elementLabel,
  };
}
