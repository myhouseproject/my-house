// Chrome declaration of the tile layout ("Finishes", type myhouse.cladding) – ux-v2 spec §9, plan S6b. Pure: the
// editor passes its state and handlers.
//   Layout   Select V │ Pattern · Optimise start point · Grout · Tile from catalog · More tools ▾ (tile / joint on the
//            centre line, start from the corner, copy to similar surfaces, clear finish, add a room by hand, add a
//            free-form wall, remember the surface geometry)
//   Check    Check cuts · Compare variants │ Quantities
//   Trailing Variant A ▾ (switch, duplicate, compare)
//   View bar Surface ▾ · Drawing | Cuts | Quantities | Variants · Cut labels · zoom (host, drawing only)
// The old variant options bar of the host is gone: variants live in "Compare variants" and the Variants view.
import type { ChromeCommand, ChromePanes, ChromeStatus, EditorChrome, ObjectToolbar, ViewItem } from '../../../sdk/chrome';

export type ClView = 'drawing' | 'cuts' | 'quantities' | 'variants';
export const VIEW_LABEL: Record<ClView, string> = { drawing: 'Drawing', cuts: 'Cuts', quantities: 'Quantities', variants: 'Variants' };

export const ICON = {
  select: 'M5 3l12 9-6 1-3 6z',
  pattern: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  optimise: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  grout: 'M4 4h16v16H4zM12 4v16M4 12h16',
  catalog: 'M4 5h16v14H4zM4 10h16M10 10v9',
  more: 'M4.5 11.5h1v1h-1zM11.5 11.5h1v1h-1zM18.5 11.5h1v1h-1z',
  centre: 'M12 4v16M4 12h16M8 8h8v8H8z',
  corner: 'M4 20V4h16M4 4l6 6',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  room: 'M4 4h16v16H4zM4 10h16',
  wall: 'M3 7h18v10H3z',
  accept: 'M5 12l5 5L20 7',
  cuts: 'M6 6l12 12M6 18 18 6M4 4h16v16H4z',
  variants: 'M4 6h7v12H4zM13 6h7v12h-7z',
  quantities: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  size: 'M4 20 20 4M4 14v6h6M20 10V4h-6',
  dup: 'M8 8h11v11H8zM5 16V5h11',
} as const;

const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;

export interface ClChromeState {
  readOnly: boolean;
  view: ClView;
  /** Name of the surface on the drawing ('Floor', 'Wall 1'), undefined when there are no surfaces. */
  surface?: string;
  surfaces: { value: string; label: string }[];
  surfaceUrn?: string;
  /** The surface's band is laid in pieces (tiles, boards, panels): start point, pattern and grout apply. */
  pieceBand: boolean;
  /** Tiled surfaces in the active variant (Optimise all surfaces). */
  tiled: number;
  hasFinish: boolean;
  hasSimilar: boolean;
  /** False once the part has a floor (one room typed by hand per part). */
  canAddRoom: boolean;
  labels: boolean;
  variants: { id: string; name: string }[];
  activeVariant: string;
  nextVariant: string;
  canDuplicate: boolean;
  needsReview: boolean;
  zoomPercent: number;
  objectToolbar: ObjectToolbar | null;
  panes: ChromePanes;
  status: ChromeStatus;
  summary: string;
  elementLabel(urn: string): string | undefined;
}

export interface ClChromeActions {
  focusField(f: 'pattern' | 'joint' | 'length'): void;
  optimise(): void;
  optimiseAll(includeManual: boolean): void;
  catalog(): void;
  centre(mode: 'tile' | 'joint'): void;
  fromCorner(): void;
  copySimilar(): void;
  clearFinish(): void;
  addRoom(): void;
  addWall(): void;
  acceptGeometry(): void;
  setView(v: ClView): void;
  setSurface(urn: string): void;
  setLabels(on: boolean): void;
  activate(id: string): void;
  duplicate(): void;
  zoomIn(): void; zoomOut(): void; fit(): void;
}

export function buildClChrome(s: ClChromeState, a: ClChromeActions): EditorChrome {
  const noPiece = !s.surface ? { reason: 'There is no surface yet – add a room or a wall first.' } : !s.hasFinish ? { reason: 'This surface has no finish yet – lay tiles in Properties first.' } : { reason: 'The start point and joints apply to tiles, boards and panels only.' };
  const cmd = (id: string, label: string, icon: string, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => ({ id: `cladding.${id}`, label, icon, run, ...extra });
  const write = (c: ChromeCommand, ok = true, why: { reason: string } = noPiece): ChromeCommand => (s.readOnly ? { ...c, disabled: READ_ONLY } : ok ? c : { ...c, disabled: why });
  const piece = (c: ChromeCommand) => write(c, s.pieceBand);
  const noFinish = { reason: s.surface ? 'This surface has no finish yet.' : 'There is no surface yet.' };

  const layout: ChromeCommand[] = [
    { id: 'cladding.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: true, run: () => a.setView('drawing') },
    piece(cmd('pattern', 'Pattern', ICON.pattern, () => a.focusField('pattern'), { groupStart: true, keywords: ['brick', 'herringbone', 'grid'] })),
    piece(cmd('optimise', 'Optimise start point', ICON.optimise, a.optimise, { keywords: ['cuts', 'symmetric', 'centre', 'start point'] })),
    piece(cmd('grout', 'Grout', ICON.grout, () => a.focusField('joint'), { keywords: ['joint'] })),
    write(cmd('catalog', 'Tile from catalog', ICON.catalog, a.catalog, { keywords: ['product', 'tile'] }), !!s.surface, { reason: 'There is no surface yet – add a room or a wall first.' }),
    { id: 'cladding.moreTools', label: 'More tools', icon: ICON.more, kind: 'menu', groupStart: true, items: [
      write(cmd('optimiseAll', 'Optimise all surfaces', ICON.optimise, () => a.optimiseAll(false), { keywords: ['cuts', 'whole room'] }), s.tiled > 0, { reason: 'No surface is tiled yet.' }),
      write(cmd('optimiseAllManual', 'Optimise all surfaces, also hand-set start points', ICON.optimise, () => a.optimiseAll(true)), s.tiled > 0, { reason: 'No surface is tiled yet.' }),
      piece(cmd('centreTile', 'Tile on the centre line', ICON.centre, () => a.centre('tile'))),
      piece(cmd('centreJoint', 'Joint on the centre line', ICON.centre, () => a.centre('joint'))),
      piece(cmd('fromCorner', 'Start from the corner', ICON.corner, a.fromCorner)),
      write(cmd('copySimilar', 'Copy the finish to similar surfaces', ICON.copy, a.copySimilar), s.hasFinish && s.hasSimilar, s.hasFinish ? { reason: 'There is no other surface of this kind.' } : noFinish),
      write(cmd('clearFinish', 'Clear the finish', ICON.trash, a.clearFinish), s.hasFinish, noFinish),
      write(cmd('addRoom', 'Add a room by hand', ICON.room, a.addRoom, { keywords: ['floor', 'walls', 'surfaces'] }), s.canAddRoom, { reason: 'This part already has a floor – a second room needs its own Finishes part.' }),
      write(cmd('addWall', 'Add a free-form wall', ICON.wall, a.addWall)),
      write(cmd('acceptGeometry', 'Remember the surface geometry', ICON.accept, a.acceptGeometry), s.needsReview, { reason: 'The surfaces have not changed since they were remembered.' }),
    ] },
  ];
  const check: ChromeCommand[] = [
    cmd('checkCuts', 'Check cuts', ICON.cuts, () => a.setView('cuts'), { active: s.view === 'cuts', keywords: ['cut list', 'below minimum'] }),
    cmd('compare', 'Compare variants', ICON.variants, () => a.setView('variants'), { active: s.view === 'variants', keywords: ['options', 'A/B/C', 'variant'] }),
    cmd('quantities', 'Quantities', ICON.quantities, () => a.setView('quantities'), { groupStart: true, active: s.view === 'quantities', keywords: ['order', 'packs', 'waste'] }),
  ];
  const variantMenu: ChromeCommand = {
    id: 'cladding.variant', label: `Variant ${s.activeVariant}`, icon: ICON.variants, kind: 'menu', items: [
      ...s.variants.map(v => write(cmd(`variant-${v.id}`, v.name && v.name !== v.id ? `Variant ${v.id} · ${v.name}` : `Variant ${v.id}`, ICON.variants, () => a.activate(v.id), { active: v.id === s.activeVariant }))),
      write(cmd('duplicate', `Duplicate as variant ${s.nextVariant}`, ICON.dup, a.duplicate), s.canDuplicate, { reason: 'A part holds at most 8 variants.' }),
      cmd('compareVariants', 'Compare variants', ICON.variants, () => a.setView('variants')),
    ],
  };
  const items: ViewItem[] = [
    ...(s.surfaces.length ? [{ type: 'select' as const, id: 'surface', label: 'Surface', value: s.surfaceUrn ?? '', options: s.surfaces, onChange: a.setSurface }] : []),
    { type: 'segmented', id: 'view', label: 'Show', value: s.view, options: (Object.keys(VIEW_LABEL) as ClView[]).map(v => ({ value: v, label: VIEW_LABEL[v] })), onChange: v => a.setView(v as ClView) },
    ...(s.view === 'drawing' && s.pieceBand ? [{ type: 'toggle' as const, id: 'labels', label: 'Cut labels', on: s.labels, onChange: a.setLabels }] : []),
  ];
  return {
    tabs: [{ id: 'layout', label: 'Layout', commands: layout }, { id: 'check', label: 'Check', commands: check }],
    activeTab: s.view === 'drawing' ? undefined : 'check',
    trailing: [variantMenu],
    objectToolbar: s.view === 'drawing' ? s.objectToolbar : null,
    viewBar: { items, ...(s.view === 'drawing' ? { zoom: { percent: s.zoomPercent, zoomIn: a.zoomIn, zoomOut: a.zoomOut, fit: a.fit } } : {}) },
    panes: s.panes,
    status: s.status,
    canvasSummary: s.summary,
    more: [
      cmd('showDrawing', 'Show the drawing', ICON.pattern, () => a.setView('drawing')),
      write(cmd('tileSize', 'Tile size', ICON.size, () => a.focusField('length'), { keywords: ['dimensions'] }), s.pieceBand),
    ],
    elementLabel: s.elementLabel,
  };
}
