// Survey checks (E13-F01-S04): diagonal closure for rectangular rooms, opposite sides, sum of segments vs overall,
// repeated readings that disagree, duplicates and outliers. Pure; used by the plugin's CheckDef (→ Problems) and by
// the editor footer (which also shows the passing checks: "R05: 4 mm, OK").
import type { Quantity, Reading } from './model';

export type FindingLevel = 'error' | 'warning' | 'info' | 'ok';
export interface Finding {
  id: string;                                    // stable: 'diagonal.R01.m7'
  level: FindingLevel;
  kind: 'diagonal' | 'opposite' | 'segments' | 'repeat' | 'duplicate' | 'outlier' | 'method' | 'value';
  keys: string[];                                // readings involved
  room?: string;
  deviation_mm?: number;
  message: { pl: string; en: string };
}

export interface CheckOptions { tolerance_mm: number; diagonalTolerance_mm: number }
export const DEFAULT_CHECK_OPTIONS: CheckOptions = { tolerance_mm: 5, diagonalTolerance_mm: 10 };

export function checkOptions(settings: Record<string, unknown> | undefined): CheckOptions {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return { tolerance_mm: num(settings?.tolerance_mm, DEFAULT_CHECK_OPTIONS.tolerance_mm), diagonalTolerance_mm: num(settings?.diagonalTolerance_mm, DEFAULT_CHECK_OPTIONS.diagonalTolerance_mm) };
}

/** Plausible ranges per quantity (mm); outside → "unusual value" warning. */
const RANGE: Record<Quantity, [number, number]> = {
  length: [100, 30000], thickness: [30, 1000], width: [300, 6000], offset: [0, 20000], sill: [0, 2500], head: [1500, 3500],
  height: [1800, 6000], diagonal: [300, 40000], other: [0, 100000],
};

const ROOM_RE = /^(R\d+[A-Za-z]?)(?:\.|$)/;
/** Room a reading belongs to: explicit `room`, else the room prefix of its target element ('R01.S1' → 'R01'). */
export function roomOf(r: Reading): string | undefined {
  if (r.room) return r.room;
  const m = r.target?.element.match(ROOM_RE);
  return m?.[1];
}

const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const fmtEn = (v: number) => String(Math.round(v * 10) / 10);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const usable = (r: Reading) => r.status !== 'assumed' && r.status !== 'derived';

/** All findings for a list of readings. Deterministic order: by kind, then by id. */
export function surveyFindings(readings: Reading[], opts: CheckOptions = DEFAULT_CHECK_OPTIONS): Finding[] {
  const out: Finding[] = [];
  const tol = opts.tolerance_mm, dtol = opts.diagonalTolerance_mm;

  // values and methods
  for (const r of readings) {
    if (!(r.value_mm > 0)) out.push({ id: `value.${r.key}`, level: 'error', kind: 'value', keys: [r.key], message: { pl: `${r.label}: wartość ${fmt(r.value_mm)} mm musi być dodatnia`, en: `${r.label}: value ${fmtEn(r.value_mm)} mm must be positive` } });
    if (r.status === 'measured' && !r.method) out.push({ id: `method.${r.key}`, level: 'info', kind: 'method', keys: [r.key], message: { pl: `${r.label}: pomiar bez metody (dalmierz / taśma / z rysunku / LiDAR)`, en: `${r.label}: measured without a method (laser / tape / drawing / LiDAR)` } });
    const q = r.target?.quantity;
    if (q && r.value_mm > 0) {
      const [lo, hi] = RANGE[q];
      if (r.value_mm < lo || r.value_mm > hi) out.push({ id: `outlier.range.${r.key}`, level: 'warning', kind: 'outlier', keys: [r.key], room: roomOf(r), message: { pl: `${r.label}: nietypowa wartość ${fmt(r.value_mm)} mm (oczekiwane ${lo}–${hi} mm) – sprawdź jednostkę`, en: `${r.label}: unusual value ${fmtEn(r.value_mm)} mm (expected ${lo}–${hi} mm) – check the unit` } });
    }
  }

  // repeated readings of the same thing: disagreement, duplicates, statistical outliers
  const groups = new Map<string, Reading[]>();
  for (const r of readings) {
    if (!r.target || !usable(r)) continue;
    const t = r.target, k = `${t.element}|${t.quantity}|${t.from ?? ''}|${t.to ?? ''}|${r.datum ?? 'finished'}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const [k, rs] of groups) {
    if (rs.length < 2) continue;
    const vals = rs.map(r => r.value_mm), spread = Math.max(...vals) - Math.min(...vals), what = k.split('|').slice(0, 2).join(' ');
    const dupes = rs.filter((r, i) => rs.findIndex(x => x.value_mm === r.value_mm && (x.expression ?? '') === (r.expression ?? '')) !== i);
    for (const d of dupes) out.push({ id: `duplicate.${d.key}`, level: 'info', kind: 'duplicate', keys: [d.key, rs.find(x => x.value_mm === d.value_mm)!.key], room: roomOf(d), message: { pl: `${d.label}: możliwy duplikat (ta sama wartość ${fmt(d.value_mm)} mm)`, en: `${d.label}: possible duplicate (same value ${fmtEn(d.value_mm)} mm)` } });
    if (rs.length >= 3) {
      const m = median(vals), mad = median(vals.map(v => Math.abs(v - m))), lim = Math.max(3 * mad, 3 * tol);
      const outliers = rs.filter(r => Math.abs(r.value_mm - m) > lim);
      for (const o of outliers) out.push({ id: `outlier.group.${o.key}`, level: 'warning', kind: 'outlier', keys: [o.key], room: roomOf(o), deviation_mm: Math.round((o.value_mm - m) * 10) / 10, message: { pl: `${o.label}: odstaje od pozostałych odczytów ${what} o ${fmt(o.value_mm - m)} mm`, en: `${o.label}: deviates from the other readings of ${what} by ${fmtEn(o.value_mm - m)} mm` } });
      if (outliers.length) continue;
    }
    if (spread > tol) out.push({ id: `repeat.${rs.map(r => r.key).join('.')}`, level: 'warning', kind: 'repeat', keys: rs.map(r => r.key), room: roomOf(rs[0]), deviation_mm: Math.round(spread * 10) / 10, message: { pl: `Powtórzone odczyty ${what} różnią się o ${fmt(spread)} mm (tolerancja ${fmt(tol)} mm)`, en: `Repeated readings of ${what} differ by ${fmtEn(spread)} mm (tolerance ${fmtEn(tol)} mm)` } });
  }

  // sum of segments vs overall
  for (const overall of readings) {
    const segs = readings.filter(r => r.segmentOf === overall.key);
    if (!segs.length) continue;
    const sum = segs.reduce((s, r) => s + r.value_mm, 0), d = sum - overall.value_mm;
    const ok = Math.abs(d) <= tol;
    out.push({ id: `segments.${overall.key}`, level: ok ? 'ok' : 'warning', kind: 'segments', keys: [overall.key, ...segs.map(s => s.key)], room: roomOf(overall), deviation_mm: Math.round(d * 10) / 10,
      message: ok ? { pl: `${overall.label}: suma odcinków zgodna (${fmt(d)} mm)`, en: `${overall.label}: segments add up (${fmtEn(d)} mm)` }
        : { pl: `${overall.label}: suma odcinków ${fmt(sum)} mm ≠ całość ${fmt(overall.value_mm)} mm (Δ ${fmt(d)} mm)`, en: `${overall.label}: segments sum ${fmtEn(sum)} mm ≠ overall ${fmtEn(overall.value_mm)} mm (Δ ${fmtEn(d)} mm)` } });
  }

  // rectangular rooms: opposite sides and diagonal closure
  const rooms = new Map<string, Reading[]>();
  for (const r of readings) { const room = roomOf(r); if (room && usable(r)) rooms.set(room, [...(rooms.get(room) ?? []), r]); }
  for (const [room, rs] of [...rooms].sort(([a], [b]) => a.localeCompare(b))) {
    const side = (n: number) => rs.filter(r => r.target?.quantity === 'length' && r.target.element === `${room}.S${n}`).map(r => r.value_mm);
    const sideNums = new Set(rs.flatMap(r => (r.target?.quantity === 'length' ? [r.target.element.match(/\.S(\d+)$/)?.[1]] : [])).filter(Boolean).map(Number));
    if ([...sideNums].some(n => n > 4)) continue;                  // not a rectangle – no closure rule
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
    const s = [1, 2, 3, 4].map(n => avg(side(n)));
    for (const [p, q] of [[0, 2], [1, 3]] as const) {
      if (s[p] === undefined || s[q] === undefined) continue;
      const d = s[p]! - s[q]!;
      if (Math.abs(d) > dtol) out.push({ id: `opposite.${room}.S${p + 1}`, level: 'warning', kind: 'opposite', keys: rs.filter(r => r.target?.element === `${room}.S${p + 1}` || r.target?.element === `${room}.S${q + 1}`).map(r => r.key), room, deviation_mm: Math.round(d * 10) / 10,
        message: { pl: `${room}: przeciwległe ściany S${p + 1} i S${q + 1} różnią się o ${fmt(Math.abs(d))} mm`, en: `${room}: opposite walls S${p + 1} and S${q + 1} differ by ${fmtEn(Math.abs(d))} mm` } });
    }
    const a = avg([...side(1), ...side(3)]), b = avg([...side(2), ...side(4)]);
    const diags = rs.filter(r => r.target?.quantity === 'diagonal');
    if (diags.length >= 2) {
      const d = Math.abs(diags[0].value_mm - diags[1].value_mm), ok = d <= dtol;
      out.push({ id: `diagonal.${room}.pair`, level: ok ? 'ok' : 'warning', kind: 'diagonal', keys: diags.slice(0, 2).map(r => r.key), room, deviation_mm: Math.round(d * 10) / 10,
        message: ok ? { pl: `${room}: przekątne zgodne (${fmt(d)} mm), OK`, en: `${room}: diagonals agree (${fmtEn(d)} mm), OK` }
          : { pl: `${room}: przekątne różnią się o ${fmt(d)} mm – pomieszczenie nie jest prostokątne`, en: `${room}: diagonals differ by ${fmtEn(d)} mm – the room is not rectangular` } });
    }
    if (a === undefined || b === undefined) continue;
    const expected = Math.hypot(a, b);
    for (const dg of diags) {
      const d = dg.value_mm - expected, ok = Math.abs(d) <= dtol;
      out.push({ id: `diagonal.${room}.${dg.key}`, level: ok ? 'ok' : 'warning', kind: 'diagonal', keys: [dg.key], room, deviation_mm: Math.round(d * 10) / 10,
        message: ok ? { pl: `${room}: przekątna ${fmt(Math.abs(d))} mm od prostokąta, OK`, en: `${room}: diagonal within ${fmtEn(Math.abs(d))} mm of a rectangle, OK` }
          : { pl: `${room}: przekątna ${fmt(dg.value_mm)} mm odbiega od prostokąta ${fmt(a)} × ${fmt(b)} mm o ${fmt(d)} mm`, en: `${room}: diagonal ${fmtEn(dg.value_mm)} mm deviates from a ${fmtEn(a)} × ${fmtEn(b)} mm rectangle by ${fmtEn(d)} mm` } });
    }
  }
  const order: Finding['kind'][] = ['value', 'diagonal', 'opposite', 'segments', 'repeat', 'outlier', 'duplicate', 'method'];
  return out.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || x.id.localeCompare(y.id));
}
