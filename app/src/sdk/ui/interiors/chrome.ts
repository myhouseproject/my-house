// Chrome of the five interiors editors (ux-v2 spec §9 rows furnishing / kitchen / bathroom / lighting / plumbing,
// plan S6a). ONE pure builder, parametrised per type, so the five editors behave identically:
//   <Main tab>  Select V │ up to three catalog shortcuts (e.g. Fixtures · Tiles · Lighting points) · From catalog ·
//               type extras │ More tools ▾ (Move · Rotate · Mirror · Replace product · Delete)
//   Check       Show remarks · Clearance zones (toggle) · type check extras │ List everything
//   View bar    Room ▾ · type views (Plan | Sheet …) · zoom (host)
//   On-object   Move · Rotate · Mirror · Replace product     More: Duplicate · Zoom to it · Delete
// A capability a type does not have is still shown, disabled, with the reason (Basic and Pro share every id).
import type { ChromeCommand, ChromePanes, ChromeStatus, EditorChrome, ObjectToolbar, ViewItem } from '../../chrome';

export const IK_ICON = {
  select: 'M5 3l12 9-6 1-3 6z',
  catalog: 'M4 5h16v14H4zM4 10h16M10 10v9',
  fixture: 'M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM6 12V5a2 2 0 0 1 4 0',
  furniture: 'M4 14h16v4H4zM6 14V9h12v5M6 18v2M18 18v2',
  light: 'M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11zM10 21h4',
  socket: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9 10v3M15 10v3',
  switch: 'M6 4h12v16H6zM10 9h4v6h-4z',
  water: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z',
  drain: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8 12h8M12 8v8',
  riser: 'M8 3v18M16 3v18M8 8h8M8 16h8',
  tiles: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  cabinet: 'M4 10h16v10H4zM4 14h16M8 4v3M12 4v3M16 4v3',
  appliance: 'M5 3h14v18H5zM5 9h14M9 6h1',
  worktop: 'M3 9h18v3H3zM5 12v8M19 12v8',
  circuit: 'M4 12h4l2-5 4 10 2-5h4',
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  rotate: 'M4 12a8 8 0 1 1 3 6M4 18v-6h6',
  mirror: 'M12 3v18M8 7l-5 5 5 5zM16 7l5 5-5 5z',
  replace: 'M4 7h13l-3-3M20 17H7l3 3',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  remarks: 'M12 3l9 16H3zM12 10v4M12 17v.5',
  zones: 'M4 4h16v16H4zM4 4l16 16M12 4l8 8M4 12l8 8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.5M4 12h.5M4 18h.5',
  more: 'M4.5 11.5h1v1h-1zM11.5 11.5h1v1h-1zM18.5 11.5h1v1h-1z',
  sheet: 'M5 3h10l4 4v14H5zM15 3v4h4',
  door: 'M4 20V4h2a14 14 0 0 1 14 14v2',
  set: 'M4 4h7v7H4zM13 13h7v7h-7zM13 4h7v7h-7zM4 13h7v7H4z',
} as const;

const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;

/** A catalog shortcut on the main tab: opens the Catalog pane on its chip ("Fixtures", "Lighting points"). */
export interface IkShortcut { chip: string; label: string; icon: string; keywords?: string[] }
/** Selection capabilities: true = available; a string = the reason it is not. */
export interface IkCaps { move: true | string; rotate: true | string; mirror: true | string; replace: true | string; duplicate: true | string }

export interface IkChromeDef {
  /** Command id prefix ('bathroom') and main tab ('Bathroom'). */
  key: string; tab: string;
  /** "fixture" / "point" / "unit" – used in labels and reasons. */
  noun: string;
  shortcuts: IkShortcut[];
  /** Extra commands on the main tab (≤ 2) and the Check tab (≤ 2); already namespaced. */
  extra?: ChromeCommand[];
  checkExtra?: ChromeCommand[];
  more?: ChromeCommand[];
}

export interface IkChromeState {
  readOnly: boolean;
  /** Placing is possible (a room and the target part exist); otherwise the reason. */
  canPlace: true | string;
  armed?: string;
  moving: boolean;
  selection?: { label: string; caps: IkCaps };
  zones: boolean;
  rooms: { value: string; label: string }[];
  room?: string;
  views?: { value: string; label: string }[];
  view?: string;
  zoomPercent: number;
  showZoom: boolean;
  panes: ChromePanes;
  status: ChromeStatus;
  summary: string;
  elementLabel(urn: string): string | undefined;
}

export interface IkChromeActions {
  select(): void;
  catalog(chip?: string): void;
  move(): void; rotate(): void; mirror(): void; replace(): void; duplicate(): void; remove(): void; zoomTo(): void;
  remarks(): void; list(): void; toggleZones(): void;
  setRoom(id: string): void; setView(v: string): void;
  zoomIn(): void; zoomOut(): void; fit(): void;
}

export function buildIkChrome(d: IkChromeDef, s: IkChromeState, a: IkChromeActions): EditorChrome {
  const id = (x: string) => `${d.key}.${x}`;
  const write = (c: ChromeCommand, ok: true | string = true): ChromeCommand => (s.readOnly ? { ...c, disabled: READ_ONLY } : ok === true ? c : { ...c, disabled: { reason: ok } });
  const noSel = `Select a ${d.noun} first.`;
  const cap = (k: keyof IkCaps): true | string => (s.selection ? s.selection.caps[k] : noSel);
  const sel: Record<'move' | 'rotate' | 'mirror' | 'replace' | 'duplicate' | 'zoom' | 'delete', ChromeCommand> = {
    move: write({ id: id('move'), label: 'Move', icon: IK_ICON.move, run: a.move, active: s.moving, keywords: ['against the wall', 'position'] }, cap('move')),
    rotate: write({ id: id('rotate'), label: 'Rotate', icon: IK_ICON.rotate, run: a.rotate, keywords: ['turn 90°'] }, cap('rotate')),
    mirror: write({ id: id('mirror'), label: 'Mirror', icon: IK_ICON.mirror, run: a.mirror, keywords: ['flip', 'hand'] }, cap('mirror')),
    replace: write({ id: id('replace'), label: 'Replace product', icon: IK_ICON.replace, run: a.replace, keywords: ['swap', 'product'] }, cap('replace')),
    duplicate: write({ id: id('duplicate'), label: 'Duplicate', icon: IK_ICON.copy, run: a.duplicate, keywords: ['copy'] }, cap('duplicate')),
    zoom: s.selection ? { id: id('zoomTo'), label: 'Zoom to it', icon: IK_ICON.fit, run: a.zoomTo } : { id: id('zoomTo'), label: 'Zoom to it', icon: IK_ICON.fit, run: a.zoomTo, disabled: { reason: noSel } },
    delete: write({ id: id('delete'), label: 'Delete', icon: IK_ICON.trash, run: a.remove, action: 'edit.delete' }, s.selection ? true : noSel),
  };
  const main: ChromeCommand[] = [
    { id: id('select'), label: 'Select', icon: IK_ICON.select, kind: 'tool', action: 'tool.select', active: !s.armed && !s.moving, run: a.select },
    ...d.shortcuts.slice(0, 3).map((x, i) => write({ id: id(`cat-${x.chip}`), label: x.label, icon: x.icon, run: () => a.catalog(x.chip), groupStart: i === 0, keywords: x.keywords }, s.canPlace)),
    write({ id: id('fromCatalog'), label: 'From catalog', icon: IK_ICON.catalog, run: () => a.catalog(), keywords: ['product', 'library', 'place'] }, s.canPlace),
    ...(d.extra ?? []).slice(0, 2),
    { id: id('moreTools'), label: 'More tools', icon: IK_ICON.more, kind: 'menu', groupStart: true, items: [{ ...sel.move, id: id('tool-move') }, { ...sel.rotate, id: id('tool-rotate') }, { ...sel.mirror, id: id('tool-mirror') }, { ...sel.replace, id: id('tool-replace') }, { ...sel.delete, id: id('tool-delete'), action: undefined }] },
  ];
  const check: ChromeCommand[] = [
    { id: id('remarks'), label: 'Show remarks', icon: IK_ICON.remarks, run: a.remarks, keywords: ['to fix', 'to consider', 'clearance'] },
    { id: id('zones'), label: 'Clearance zones', icon: IK_ICON.zones, run: a.toggleZones, active: s.zones, keywords: ['free space', 'in front'] },
    ...(d.checkExtra ?? []).slice(0, 2),
    { id: id('list'), label: 'List everything', icon: IK_ICON.list, run: a.list, groupStart: true },
  ];
  const items: ViewItem[] = [
    ...(s.rooms.length > 1 ? [{ type: 'select' as const, id: 'room', label: 'Room', value: s.room ?? '', options: s.rooms, onChange: a.setRoom }] : []),
    ...(s.views && s.views.length > 1 ? [{ type: 'segmented' as const, id: 'view', label: 'Show', value: s.view ?? s.views[0].value, options: s.views, onChange: a.setView }] : []),
  ];
  const ot: ObjectToolbar | null = s.selection && !s.armed ? {
    label: `Actions for: ${s.selection.label}`,
    actions: [sel.move, sel.rotate, sel.mirror, sel.replace],
    more: [sel.duplicate, sel.zoom, sel.delete],
  } : null;
  return {
    tabs: [{ id: d.key, label: d.tab, commands: main }, { id: 'check', label: 'Check', commands: check }],
    objectToolbar: ot,
    viewBar: { items, ...(s.showZoom ? { zoom: { percent: s.zoomPercent, zoomIn: a.zoomIn, zoomOut: a.zoomOut, fit: a.fit } } : {}) },
    panes: s.panes,
    status: s.status,
    canvasSummary: s.summary,
    more: [sel.duplicate, sel.zoom, ...(d.more ?? [])],
    elementLabel: s.elementLabel,
  };
}
