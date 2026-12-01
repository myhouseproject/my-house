// Problem helpers: every kernel failure mode becomes a KProblem (pl + en), never an exception.
import type { KProblem } from './api';

export class Problems {
  readonly list: KProblem[] = [];
  private seen = new Set<string>();
  add(code: KProblem['code'], severity: KProblem['severity'], elements: string[], en: string, pl: string, extra: Partial<KProblem> = {}): void {
    const key = `${code}|${elements.join(',')}|${en}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.list.push({ code, severity, message: { en, pl }, elements, ...extra });
  }
  error(code: string, elements: string[], en: string, pl: string, extra: Partial<KProblem> = {}) { this.add(code, 'error', elements, en, pl, extra); }
  warn(code: string, elements: string[], en: string, pl: string, extra: Partial<KProblem> = {}) { this.add(code, 'warning', elements, en, pl, extra); }
  info(code: string, elements: string[], en: string, pl: string, extra: Partial<KProblem> = {}) { this.add(code, 'info', elements, en, pl, extra); }
  /** Deterministic order: severity, code, first element. */
  sorted(): KProblem[] {
    const rank = { error: 0, warning: 1, info: 2 } as const;
    return [...this.list].sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code) || (a.elements[0] ?? '').localeCompare(b.elements[0] ?? '') || a.message.en.localeCompare(b.message.en));
  }
}
export const fmt = (mm: number): string => (Math.round(mm * 10) / 10).toString();
export const fmtPl = (mm: number): string => fmt(mm).replace('.', ',');
