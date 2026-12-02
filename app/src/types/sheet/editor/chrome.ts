// The sheet set's chrome declaration (ux-v2 spec §9 `sheet`, plan S4c; mockup Sheets.dc.html). Pure: the editor
// passes its state and handlers, this builds the EditorChrome that useEditorChrome publishes.
//   Sheet   Select V │ New sheet · Add drawing ▾ · Schedule ▾ │ Title block · More tools ▾ (Arrange one per sheet,
//           Arrange in a grid, Issue revision)
//   Check   Check before print · Mark as reviewed
//   ribbon right: Export ▾ (PDF for print)
//   canvas  the page strip (left) and the true-scale sheet; view bar: zoom − % + · Fit all (host)
//   Ctrl K  Move sheet up / down, Delete this sheet
// Commands the mockup shows that do not exist yet (Text, Show recent changes, Compare with previous version, DWG, IFC,
// Preview link) are not declared (contract: no placeholders) – listed as gaps in docs/dev/INTERFACE_REQUESTS.md (UXV2-S4c).
import type { ChromeCommand, ChromePanes, ChromeStatus, EditorChrome, ObjectToolbar } from '../../../sdk/chrome';
import type { Urn } from '../../../core/model';

export const ICON = {
  select: 'M5 3l12 9-6 1-3 6z',
  add: 'M12 5v14M5 12h14',
  drawing: 'M3 3h18v18H3zM3 12h9v9M12 3v5',
  schedule: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  titleBlock: 'M6 3h9l4 4v14H6zM14 3v5h5',
  more: 'M4.5 11.5h1v1h-1zM11.5 11.5h1v1h-1zM18.5 11.5h1v1h-1z',
  perSheet: 'M4 5h7v14H4zM13 5h7v14h-7z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  issue: 'M5 12l4 4 10-10',
  check: 'M5 12l5 5 9-10',
  reviewed: 'M3 12l4 4 8-8M13 16l2 2 6-8',
  export: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  pdf: 'M6 3h9l3 3v15H6zM9 13h6M9 17h6',
  scale: 'M4 20 20 4M4 14v6h6M14 4h6v6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
} as const;

const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;

export interface DrawingChoice { cmd: string; name: string; placed: boolean }
export interface SheetChromeState {
  readOnly: boolean;
  /** props.transact exists (connecting a drawing and placing it is one changeset). */
  canWire: boolean;
  drawings: DrawingChoice[];
  tables: DrawingChoice[];
  /** Drawings "Arrange" can lay out (placed, connected or in the project). */
  arrangeable: number;
  /** A sheet with drawings is on screen (Delete / Move need one). */
  sheet: { no: string; canUp: boolean; canDown: boolean } | null;
  hasPages: boolean;
  nextRev: string;
  busy: boolean;
  /** Sheets in the "To review" state. */
  toReview: number;
  zoomPercent: number;
  objectToolbar: ObjectToolbar | null;
  status: ChromeStatus;
  summary: string;
  panes: ChromePanes;
  elementLabel(urn: Urn): string | undefined;
}

export interface SheetChromeActions {
  deselect(): void;
  newSheet(): void;
  addDrawing(cmd: string): void;
  titleBlock(): void;
  arrange(mode: 'perSheet' | 'grid'): void;
  issue(): void;
  exportPdf(): void;
  check(): void;
  reviewed(): void;
  moveSheet(dir: -1 | 1): void;
  deleteSheet(): void;
  zoomIn(): void; zoomOut(): void; fit(): void;
}

export function buildSheetChrome(s: SheetChromeState, a: SheetChromeActions): EditorChrome {
  const ro = (c: ChromeCommand): ChromeCommand => (s.readOnly ? { ...c, disabled: READ_ONLY } : c);
  const cmd = (id: string, label: string, icon: string, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => ({ id: `sheet.${id}`, label, icon, run, ...extra });
  const choice = (list: DrawingChoice[]) => list.map(d => ro(cmd(d.cmd, d.placed ? `${d.name} (placed)` : d.name, d.placed ? ICON.check : ICON.drawing, () => a.addDrawing(d.cmd))));
  const noWire = !s.canWire ? { reason: 'Connect it in Dependencies first.' } : undefined;
  const menuOr = (id: string, label: string, icon: string, list: DrawingChoice[], none: string, extra: Partial<ChromeCommand> = {}): ChromeCommand =>
    list.length && !s.readOnly
      ? { id: `sheet.${id}`, label, icon, kind: 'menu', items: choice(list), keywords: ['place', 'drawing', 'view', 'plan', 'section', 'elevation'], ...extra }
      : { id: `sheet.${id}`, label, icon, disabled: s.readOnly ? READ_ONLY : { reason: none }, ...extra };
  const arrangeOff = s.arrangeable ? (noWire ? { disabled: noWire } : {}) : { disabled: { reason: 'There are no drawings to arrange yet.' } };

  const sheetTab: ChromeCommand[] = [
    { id: 'sheet.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: true, run: a.deselect },
    ro(cmd('newSheet', 'New sheet', ICON.add, a.newSheet, { groupStart: true })),
    menuOr('addDrawing', 'Add drawing', ICON.drawing, s.drawings, 'There are no drawings in this project yet. Draw a floor plan or add sections and elevations.'),
    menuOr('schedule', 'Schedule', ICON.schedule, s.tables, 'There are no schedules in this project yet.', { keywords: ['table', 'room schedule', 'list'] }),
    cmd('titleBlock', 'Title block', ICON.titleBlock, a.titleBlock, { groupStart: true, keywords: ['stage', 'designer', 'project name'] }),
    { id: 'sheet.moreTools', label: 'More tools', icon: ICON.more, kind: 'menu', items: [
      ro(cmd('arrangePerSheet', 'Arrange one per sheet', ICON.perSheet, () => a.arrange('perSheet'), arrangeOff)),
      ro(cmd('arrangeGrid', 'Arrange in a grid', ICON.grid, () => a.arrange('grid'), arrangeOff)),
      ro(cmd('issue', `Issue revision ${s.nextRev}`, ICON.issue, a.issue, s.hasPages ? (s.busy ? { disabled: { reason: 'A PDF is being made.' } } : {}) : { disabled: { reason: 'There are no sheets to issue yet.' } })),
    ] },
  ];
  const checkTab: ChromeCommand[] = [
    cmd('check', 'Check before print', ICON.check, a.check, { keywords: ['remarks', 'to fix', 'pre-flight'] }),
    ro(cmd('reviewed', 'Mark as reviewed', ICON.reviewed, a.reviewed, s.toReview ? {} : { disabled: { reason: 'No sheet changed since it was placed or last reviewed.' } })),
  ];
  const exportPdf = cmd('exportPdf', 'PDF for print', ICON.pdf, a.exportPdf, s.hasPages ? (s.busy ? { disabled: { reason: 'A PDF is being made.' } } : {}) : { disabled: { reason: 'There are no sheets to print yet.' } });
  const sheetOnly = (c: ChromeCommand): ChromeCommand => (s.sheet ? ro(c) : { ...c, disabled: { reason: 'Open a sheet with drawings first.' } });

  return {
    tabs: [
      { id: 'sheet', label: 'Sheet', commands: sheetTab },
      { id: 'check', label: 'Check', commands: checkTab },
    ],
    trailing: [{ id: 'sheet.export', label: 'Export', icon: ICON.export, kind: 'menu', items: [exportPdf], keywords: ['pdf', 'print'] }],
    objectToolbar: s.objectToolbar,
    viewBar: { items: [], zoom: { percent: s.zoomPercent, zoomIn: a.zoomIn, zoomOut: a.zoomOut, fit: a.fit } },
    panes: s.panes,
    status: s.status,
    canvasSummary: s.summary,
    more: [
      sheetOnly(cmd('moveUp', s.sheet ? `Move sheet ${s.sheet.no} up` : 'Move sheet up', ICON.up, () => a.moveSheet(-1), s.sheet && !s.sheet.canUp ? { disabled: { reason: 'It is the first sheet.' } } : {})),
      sheetOnly(cmd('moveDown', s.sheet ? `Move sheet ${s.sheet.no} down` : 'Move sheet down', ICON.down, () => a.moveSheet(1), s.sheet && !s.sheet.canDown ? { disabled: { reason: 'It is the last sheet.' } } : {})),
      sheetOnly(cmd('deleteSheet', s.sheet ? `Delete sheet ${s.sheet.no}` : 'Delete this sheet', ICON.trash, a.deleteSheet)),
    ],
    elementLabel: s.elementLabel,
  };
}

export type FocusField = 'title' | 'scale' | 'sheetTitle' | 'project';
export interface ViewActionDeps {
  title: string; scale: number; readOnly: boolean; canReset: boolean;
  focusField(f: FocusField): void; reset(): void; remove(): void;
}
/** On-object toolbar of a view placed on a sheet: Scale · Rename · Show all, More: Remove from sheet. */
export function viewActions(d: ViewActionDeps): ObjectToolbar {
  const w = (c: ChromeCommand): ChromeCommand => (d.readOnly ? { ...c, disabled: READ_ONLY } : c);
  return {
    label: `Actions for: ${d.title}`,
    actions: [
      w({ id: 'sheet.obj.scale', label: `Scale 1:${d.scale}`, icon: ICON.scale, run: () => d.focusField('scale') }),
      w({ id: 'sheet.obj.rename', label: 'Rename', icon: ICON.edit, run: () => d.focusField('title') }),
      w({ id: 'sheet.obj.showAll', label: 'Show all', icon: ICON.fit, run: d.reset, ...(d.canReset ? {} : { disabled: { reason: 'The whole drawing is already shown.' } }) }),
    ],
    more: [w({ id: 'sheet.obj.remove', label: 'Remove from sheet', icon: ICON.trash, run: d.remove })],
  };
}
