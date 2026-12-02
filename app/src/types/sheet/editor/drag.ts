// Dragging a placed drawing on the sheet (pure, unit-tested): pointer down → moves (3 px threshold) → pointer up gives
// the ONE patch to dispatch; a cancelled gesture (pointercancel, lost pointer capture – review S4c #3) gives nothing.
export interface DragGhost { id: string; x: number; y: number }

export class ViewDrag {
  private s: { id: string; x0: number; y0: number; vx: number; vy: number; moved: boolean } | null = null;
  ghost: DragGhost | null = null;
  get active() { return !!this.s; }
  start(id: string, clientX: number, clientY: number, vx: number, vy: number) { this.s = { id, x0: clientX, y0: clientY, vx, vy, moved: false }; this.ghost = null; }
  /** Pointer move at `k` px per paper mm: the ghost position, or null while under the threshold / not dragging. */
  move(clientX: number, clientY: number, k: number): DragGhost | null {
    const d = this.s; if (!d) return null;
    const dx = (clientX - d.x0) / k, dy = (clientY - d.y0) / k;
    if (!d.moved && Math.hypot(dx, dy) * k < 3) return null;
    d.moved = true;
    this.ghost = { id: d.id, x: Math.round(d.vx + dx), y: Math.round(d.vy + dy) };
    return this.ghost;
  }
  /** Pointer up: the move to commit (null when nothing moved). Ends the gesture. */
  end(): { id: string; x: number; y: number } | null {
    const d = this.s, g = this.ghost;
    this.s = null; this.ghost = null;
    return d && d.moved && g && (g.x !== d.vx || g.y !== d.vy) ? { id: d.id, x: g.x, y: g.y } : null;
  }
  /** pointercancel / lostpointercapture: forget the gesture – nothing is dispatched. Returns whether one was active. */
  cancel(): boolean { const was = !!this.s; this.s = null; this.ghost = null; return was; }
}
