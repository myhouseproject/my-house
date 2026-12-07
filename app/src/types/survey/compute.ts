import type { CheckDef, MeasureDef, OutputDef, Problem, ReadingStatus } from '../../sdk';
import { readPart, weakest } from '../../sdk';
import { checkOptions, surveyFindings, type Finding } from './checks';
import { READINGS, type MeasurementReading, type Measurements, type ReadingsPart } from './model';

export function measurements(p: ReadingsPart, specId?: string): Measurements {
  const readings: MeasurementReading[] = p.readings.map(r => ({
    key: r.key, label: r.label, value_mm: r.value_mm, status: r.status, datum: r.datum ?? 'finished',
    ...(r.expression ? { expression: r.expression } : {}),
    ...(r.note ? { note: r.note } : {}),
    ...(r.pin ? { pin: r.pin } : {}),
    ...(r.pin && p.evidence ? { evidence: p.evidence } : {}),
    ...(r.method ? { method: r.method } : {}), ...(r.by ? { by: r.by } : {}), ...(r.at ? { at: r.at } : {}),
    ...(r.device ? { device: r.device } : {}), ...(r.room ? { room: r.room } : {}),
    ...(r.target ? { target: r.target } : {}), ...(r.segmentOf ? { segmentOf: r.segmentOf } : {}),
    ...(r.photo ? { photo: r.photo } : {}),
  }));
  const status = weakest(readings.map(r => r.status));
  const spec = specId ? { spec: { id: specId, ...(p.evidence ? { evidence: p.evidence } : {}), ...(p.note ? { note: p.note } : {}) } } : {};
  return { ...spec, readings, ...(status ? { status } : {}) };
}

/** Contract-level status summary: 'to_verify' while any reading awaits verification (Measurements.statusOf). */
export const statusOf = (m: Measurements): ReadingStatus | undefined => weakest(m.readings.map(r => r.status));

export const outputs: Record<string, OutputDef> = {
  measurements: { dependsOn: { parts: [READINGS] }, compute: (ctx, parts) => measurements(readPart<ReadingsPart>(parts, READINGS), ctx.componentId) },
};

const PRACTICE = { kind: 'practice' as const, label: 'Good measuring practice, not a regulation' };
const KIND_TITLE: Record<Finding['kind'], string> = { value: 'Impossible value', diagonal: 'Diagonals', opposite: 'Opposite walls differ', segments: 'Segments do not add up',
  repeat: 'Repeated readings differ', outlier: 'Unusual value', duplicate: 'Possible duplicate', method: 'Measured without a method' };
const titleOf = (f: Finding) => `${f.room ? `${f.room}: ` : ''}${KIND_TITLE[f.kind]}`;

export const checks: CheckDef[] = [
  {
    id: 'survey.to-verify',
    run: (ctx, parts) => readPart<ReadingsPart>(parts, READINGS).readings.filter(r => r.status === 'to_verify').map(r => ({
      id: `survey.to-verify.${ctx.componentId}.${r.key}`, severity: 'warning' as const, component: ctx.componentId,
      urn: `${ctx.workspace}/${ctx.componentId}#${r.key}`, message: `Odczyt „${r.label}” czeka na weryfikację / reading awaits verification`,
      text: { en: `${r.label}: waits for verification\nThe value ${r.value_mm} mm was typed or corrected and nobody has confirmed it yet.` },
      hint: 'Approve the reading in the Survey table once you know how it was measured.', basis: PRACTICE,
    })),
  },
  {
    id: 'survey.consistency',
    run: (ctx, parts) => surveyFindings(readPart<ReadingsPart>(parts, READINGS).readings, checkOptions(ctx.settings))
      .filter(f => f.level !== 'ok')
      .map((f): Problem => ({
        id: `survey.${f.id}.${ctx.componentId}`, severity: f.level as Problem['severity'], component: ctx.componentId,
        urn: `${ctx.workspace}/${ctx.componentId}#${f.keys[0]}`, message: `${f.message.pl} / ${f.message.en}`,
        text: { en: titleOf(f) + '\n' + f.message.en, pl: f.message.pl }, ...(f.level === 'error' ? {} : { basis: PRACTICE }),
      })),
  },
];

export const measures: MeasureDef[] = [
  { id: 'survey.readings', label: { pl: 'Liczba odczytów', en: 'Readings' }, unit: 'pcs', port: 'measurements', evaluate: p => (p as Measurements).readings.length },
  { id: 'survey.toVerify', label: { pl: 'Odczyty do weryfikacji', en: 'Readings to verify' }, unit: 'pcs', port: 'measurements', evaluate: p => (p as Measurements).readings.filter(r => r.status === 'to_verify').length },
];
