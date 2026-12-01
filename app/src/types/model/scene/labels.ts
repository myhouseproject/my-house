// Screen-space decluttering of height labels over the 3D view (dense real plans: 15+ rooms). Pure – unit-tested.
// Pinned labels (selected / hovered rooms) always show; the rest are placed greedily by priority (larger rooms on
// screen first), dropped when they overlap an already placed label, and hidden when the room itself is smaller on
// screen than its label.
export interface LabelCandidate {
  key: string;
  x: number; y: number;        // anchor (CSS px); the label box starts at x + dx, centred on y
  w: number; h: number;        // label box size (px)
  roomPx: [number, number];    // on-screen extent of the room (bbox of its projected corners, px)
  pinned?: boolean;            // selected / hovered: always shown
}
const DX = 6, PAD = 2;
type Box = [number, number, number, number];
const boxOf = (c: LabelCandidate): Box => [c.x + DX - PAD, c.y - c.h / 2 - PAD, c.x + DX + c.w + PAD, c.y + c.h / 2 + PAD];
const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Keys of the labels to show, pinned first, then by on-screen room size. */
export function declutterLabels(cands: LabelCandidate[], view?: { w: number; h: number }): Set<string> {
  const placed: Box[] = [], out = new Set<string>();
  const order = [...cands].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.roomPx[0] * b.roomPx[1] - a.roomPx[0] * a.roomPx[1] || a.key.localeCompare(b.key));
  for (const c of order) {
    const b = boxOf(c);
    if (!c.pinned) {
      if (c.roomPx[0] < c.w || c.roomPx[1] < c.h) continue;                       // room smaller than its label
      if (view && (b[2] < 0 || b[3] < 0 || b[0] > view.w || b[1] > view.h)) continue;
      if (placed.some(p => hit(p, b))) continue;
    }
    placed.push(b); out.add(c.key);
  }
  return out;
}
/** Approximate label width for a number in px (12 px tabular digits + padding). */
export const labelWidth = (text: string) => 12 + text.length * 7.2;
