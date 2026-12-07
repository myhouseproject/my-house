// Underlay output ScaledUnderlay@1 (all pages; the first at the top level) and calibration checks.
import type { CheckDef, OutputDef, Parts, Problem } from '../../sdk';
import { inputPayloads, readPart } from '../../sdk';
import { problemFix } from '../../sdk/problems';
import { payloadOf } from './calibrate';
import { decodeSegments, segmentsToMm } from './vectors';
import { UNDERLAY, type PdfPageSet, type ScaledUnderlayOut, type UnderlayPage, type UnderlayPart } from './model';

/** Pages of the part; when none were added yet, the first connected PDF page is shown uncalibrated (assumed 1:100). */
export function pagesOf(parts: Readonly<Parts>, inputs: Record<string, { payload: unknown }[]> = {}): UnderlayPage[] {
  const u = readPart<UnderlayPart>(parts, UNDERLAY);
  if (u.pages.length) return u.pages;
  const p = inputPayloads<PdfPageSet>(inputs, 'source').flatMap(s => s.pages)[0];
  return p ? [{ id: 'p1', name: `Page ${p.page}`, source: { kind: 'pdf', blob: p.blob, page: p.page, size: p.sizePt }, rotationDeg: 0, opacity: 0.4, locked: false }] : [];
}

export function scaledUnderlay(pages: UnderlayPage[], ws: string, comp: string): ScaledUnderlayOut {
  if (!pages.length) throw new Error('Podkład nie ma stron – podłącz Dokumentację z PDF lub obrazem i dodaj stronę / no pages – connect a PDF or image and add a page');
  const all = pages.map(p => {
    const out = payloadOf(p, `${ws}/${comp}#${p.id}`);
    if (!p.vectors) return out;
    // ScaledUnderlay 1.1 (staged): the vector snap layer in project mm
    const segments = segmentsToMm(decodeSegments(p.vectors.data), out.transform, p.crop as [number, number, number, number] | undefined);
    return { ...out, vectors: { segments, count: segments.length / 4, truncated: p.vectors.truncated, minLength_mm: Math.round(p.vectors.minLength_pt * out.scale.mmPerPx * 10) / 10 } };
  });
  return { ...all[0], pages: all };
}

export const outputs: Record<string, OutputDef> = {
  underlay: { dependsOn: { parts: [UNDERLAY], inputs: ['source'] }, compute: (ctx, parts, inputs) => scaledUnderlay(pagesOf(parts, inputs), ctx.workspace, ctx.componentId) },
};

const pct = (v: number) => Math.abs(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
const scEn = (v: number) => v.toLocaleString('en-GB', { maximumFractionDigits: 1, useGrouping: false });
const sc = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 1, useGrouping: false });

/** E14-F01-S02/S03: uncalibrated pages, declared ≠ measured scale, residual over 0.05 % (5 mm over 10 m), rotation residual.
 *  `message` keeps the legacy bilingual text (CLI, nightly); `text` / `hint` / `basis` are what the Check pane shows. */
export function underlayProblems(ws: string, comp: string, pages: UnderlayPage[]): Problem[] {
  const out: Problem[] = [];
  const practice = { kind: 'practice' as const, label: 'Good practice for scaled drawings, not a regulation' };
  for (const page of pages) {
    const p = payloadOf(page, `${ws}/${comp}#${page.id}`), urn = `${ws}/${comp}#${page.id}`;
    if (!p.calibrated) {
      const assumed = page.source.kind === 'pdf' ? `1:${page.declaredScale ?? 100}` : '1 mm per pixel';
      out.push({ id: `underlay.uncalibrated.${comp}.${page.id}`, severity: 'warning', component: comp, urn,
        message: `${page.name}: strona nie jest skalibrowana (przyjęto ${page.source.kind === 'pdf' ? `1:${page.declaredScale ?? 100}` : '1 mm/px'}) / page not calibrated`,
        text: { en: `${page.name}: not calibrated\nThe page is shown at ${assumed}, so walls traced on it may have the wrong length.` },
        hint: 'Set scale (S): place two points on a known dimension and type its real length.',
        ...(page.source.kind === 'pdf' && page.declaredScale ? { fix: problemFix(`Use the stated scale 1:${page.declaredScale}`, ws, comp, 'underlay.calibrate', { page: page.id, calibration: { mode: 'declared', scale: page.declaredScale } }) } : {}) });
    }
    const d = p.scale.deviationPct;
    if (d !== undefined && Math.abs(d) > 0.5) out.push({ id: `underlay.scale.${comp}.${page.id}`, severity: 'warning', component: comp, urn,
      message: `${page.name}: skala deklarowana 1:${p.scale.declared} różni się od zmierzonej ≈ 1:${sc(p.scale.measured!)} o ${pct(d)}% – PDF wydrukowany w innej skali? / declared scale differs from measured by ${Math.abs(d).toFixed(2)}%`,
      text: { en: `${page.name}: stated scale 1:${p.scale.declared} differs from the measured 1:${scEn(p.scale.measured!)}\nThe two differ by ${Math.abs(d).toFixed(2)} % – the PDF may have been printed or exported at another size.` },
      hint: 'Check the two points and the typed distance, or measure a second dimension as a check pair.', basis: practice });
    if (p.residualPct !== undefined && p.residualPct > 0.05) out.push({ id: `underlay.residual.${comp}.${page.id}`, severity: p.residualPct > 0.2 ? 'warning' : 'info', component: comp, urn,
      message: `${page.name}: para kontrolna odbiega o ${sc(p.calibration.residual_mm)} mm (${pct(p.residualPct)}%; cel < 0,05%) / check pair residual ${p.calibration.residual_mm} mm`,
      text: { en: `${page.name}: the check pair is off by ${scEn(p.calibration.residual_mm)} mm\nThat is ${p.residualPct.toFixed(3)} % of the check distance; aim for less than 0.05 % (5 mm over 10 m).` },
      hint: 'Place A and B further apart on a long dimension, then set the scale again.', basis: practice });
    if (p.rotationResidualDeg !== undefined && p.rotationResidualDeg > 0.2 && p.rotationResidualDeg < 44) out.push({ id: `underlay.rotation.${comp}.${page.id}`, severity: 'info', component: comp, urn,
      message: `${page.name}: linia kontrolna odchylona od osi o ${sc(p.rotationResidualDeg)}° – wyrównaj obrót / check line is ${p.rotationResidualDeg}° off axis`,
      text: { en: `${page.name}: the check line is ${scEn(p.rotationResidualDeg)}° off the axis\nThe drawing is probably slightly rotated.` },
      hint: 'Rotate: place two points on a line that should be horizontal.', basis: practice });
  }
  return out;
}

export const checks: CheckDef[] = [{ id: 'underlay.calibration', run: (ctx, parts) => underlayProblems(ctx.workspace, ctx.componentId, readPart<UnderlayPart>(parts, UNDERLAY).pages) }];
