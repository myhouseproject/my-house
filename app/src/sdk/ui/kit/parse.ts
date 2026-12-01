// Typed values for NumberField (ux-v2 plan S1a). Self-contained on purpose: the kit is imported by the shell chunk,
// and importing the kernel's full dimension grammar (kernel/length.ts) from here would split kernel modules out of
// the boot chunk. Editors that need sums with products and parentheses pass the kernel parser through
// NumberField's `parse` prop (sdk/ui `parseLengthExpr`).

export type KitParseResult = { ok: true; mm: number; relative: boolean; expression: string } | { ok: false };

const UNIT: Record<string, number> = { mm: 1, cm: 10, dm: 100, m: 1000 };

/** '2650', '265 cm', '2,65 m', '75+100+90cm', '+52,6' (relative), '-10'. A trailing unit applies to every term
 *  written without one; no unit at all means `unit`. Result in mm, quantised to 0.1 mm. */
export function parseKitLength(input: string, unit: 'mm' | 'cm' | 'm' = 'mm'): KitParseResult {
  const expression = input.trim();
  const s = expression.replace(/[\s ]+/g, '').replace(/,/g, '.').toLowerCase();
  if (!s) return { ok: false };
  const relative = /^[+-]/.test(s);
  const tail = /(mm|cm|dm|m)$/.exec(s)?.[1] ?? unit;
  const terms = s.match(/[+-]?[^+-]+/g);
  if (!terms) return { ok: false };
  let total = 0;
  for (const term of terms) {
    const m = /^([+-]?)(\d+(?:\.\d+)?|\.\d+)(mm|cm|dm|m)?$/.exec(term);
    if (!m) return { ok: false };
    total += (m[1] === '-' ? -1 : 1) * Number(m[2]) * UNIT[m[3] ?? tail];
  }
  if (!Number.isFinite(total) || Math.abs(total) > 1e7) return { ok: false };
  return { ok: true, mm: Math.round(total * 10) / 10, relative, expression };
}

/** Plain number (angles, counts): '90', '-45', '12,5', '90°'. */
export function parseKitNumber(input: string): number | null {
  const s = input.trim().replace(/[\s ]+/g, '').replace(',', '.').replace(/°$/, '');
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}
