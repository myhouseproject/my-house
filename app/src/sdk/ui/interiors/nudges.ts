// Deferred nudges for adapters that cannot group commands (the bathroom façade edits other parts): arrow presses
// accumulate per element and are sent as ONE command after a pause. Pure and timer-injectable (unit-tested): the
// pending delta lives here, never in React state updaters; switching to another element, Esc / blur, unmount and an
// explicit flush send the previous element's delta first, exactly once.
export type Delta = [number, number];
export interface NudgeTimers { set(fn: () => void, ms: number): unknown; clear(h: unknown): void }
const realTimers: NudgeTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };

export class NudgeBuffer {
  private pending: { id: string; d: Delta } | null = null;
  private timer: unknown = null;
  constructor(private send: (id: string, d: Delta) => void, private onChange: () => void = () => undefined, private delayMs = 700, private timers: NudgeTimers = realTimers) {}
  /** Pending delta (for the preview on the drawing). */
  get current(): { id: string; d: Delta } | null { return this.pending; }
  add(id: string, d: Delta): void {
    if (this.pending && this.pending.id !== id) this.flush();
    this.pending = this.pending ? { id, d: [this.pending.d[0] + d[0], this.pending.d[1] + d[1]] } : { id, d };
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => { this.timer = null; this.flush(); }, this.delayMs);
    this.onChange();
  }
  /** Send what is pending (once). */
  flush(): void {
    if (this.timer !== null) { this.timers.clear(this.timer); this.timer = null; }
    const p = this.pending; this.pending = null;
    if (p && (p.d[0] || p.d[1])) this.send(p.id, p.d);
    if (p) this.onChange();
  }
}
