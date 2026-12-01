import type { CheckDef, MeasureDef, OutputDef, ReadingStatus } from '../../sdk';
import { readPart, weakest } from '../../sdk';
import { READINGS, type Measurements, type ReadingsPart } from './model';

export function measurements(p: ReadingsPart): Measurements {
  const readings = p.readings.map(r => ({
    key: r.key, label: r.label, value_mm: r.value_mm, status: r.status, datum: r.datum ?? 'finished',
    ...(r.expression ? { expression: r.expression } : {}),
    ...(r.pin ? { pin: r.pin } : {}),
    ...(r.pin && p.evidence ? { evidence: p.evidence } : {}),
  }));
  const status = weakest(readings.map(r => r.status));
  return { readings, ...(status ? { status } : {}) };
}

/** Contract-level status summary: 'to_verify' while any reading awaits verification (Measurements.statusOf). */
export const statusOf = (m: Measurements): ReadingStatus | undefined => weakest(m.readings.map(r => r.status));

export const outputs: Record<string, OutputDef> = {
  measurements: { dependsOn: { parts: [READINGS] }, compute: (_ctx, parts) => measurements(readPart<ReadingsPart>(parts, READINGS)) },
};

export const checks: CheckDef[] = [{
  id: 'survey.to-verify',
  run: (ctx, parts) => readPart<ReadingsPart>(parts, READINGS).readings.filter(r => r.status === 'to_verify').map(r => ({
    id: `survey.to-verify.${ctx.componentId}.${r.key}`, severity: 'warning' as const, component: ctx.componentId,
    urn: `${ctx.workspace}/${ctx.componentId}#${r.key}`, message: `Odczyt „${r.label}” czeka na weryfikację / reading awaits verification`,
  })),
}];

export const measures: MeasureDef[] = [
  { id: 'survey.readings', label: { pl: 'Liczba odczytów', en: 'Readings' }, unit: 'pcs', port: 'measurements', evaluate: p => (p as Measurements).readings.length },
  { id: 'survey.toVerify', label: { pl: 'Odczyty do weryfikacji', en: 'Readings to verify' }, unit: 'pcs', port: 'measurements', evaluate: p => (p as Measurements).readings.filter(r => r.status === 'to_verify').length },
];
