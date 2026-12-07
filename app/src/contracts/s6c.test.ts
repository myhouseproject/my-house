// ux-v2 S6c: Measurements@1.1.0 and ScaledUnderlay@1.2.0 are additive, registered as the latest, older versions kept.
import { describe, expect, it } from 'vitest';
import { CHANGELOG, contracts } from './index';
import { MeasurementsV1_1, ScaledUnderlayV1_2 } from './s6c';
import { produces } from '../sdk/ports';

const reading = { key: 'm1', label: 'S1', value_mm: 2480, status: 'measured' };
const page = { blob: 'b/plan.pdf', page: 1, transform: [1, 0, 0, 0, 1, 0, 0, 0, 1], opacity: 0.4, calibration: { a: [0, 0], b: [1, 0], distance_mm: 1, residual_mm: 0 }, status: 'project' };

describe('S6c contract versions', () => {
  it('are the latest registered versions; 1.0 / 1.1 stay registered; ports produce them', () => {
    expect(contracts.resolve('Measurements@^1')?.version).toBe('1.1.0');
    expect(contracts.get('Measurements', '1.0.0')).toBeTruthy();
    expect(contracts.resolve('ScaledUnderlay@^1')?.version).toBe('1.2.0');
    expect(contracts.get('ScaledUnderlay', '1.1.0')).toBeTruthy();
    expect(CHANGELOG.Measurements.at(-1)?.version).toBe('1.1.0');
    expect(CHANGELOG.ScaledUnderlay.at(-1)?.version).toBe('1.2.0');
    expect(produces('Measurements')).toBe('Measurements@1.1.0');
    expect(produces('ScaledUnderlay')).toBe('ScaledUnderlay@1.2.0');
  });
  it('Measurements 1.1 accepts an optional site photo, still refuses duplicates and bad values', () => {
    expect(MeasurementsV1_1.schema.safeParse({ readings: [reading] }).success).toBe(true);
    expect(MeasurementsV1_1.schema.safeParse({ readings: [{ ...reading, photo: 'blobs/site/p1.jpg' }] }).success).toBe(true);
    expect(MeasurementsV1_1.schema.safeParse({ readings: [{ ...reading, photo: '' }] }).success).toBe(false);
    expect(MeasurementsV1_1.schema.safeParse({ readings: [reading, reading] }).success).toBe(false);
  });
  it('ScaledUnderlay 1.2 accepts width / height / image on the payload and every page', () => {
    const p = { ...page, width: 595, height: 842, image: 'blobs/r/plan-p1.png' };
    expect(ScaledUnderlayV1_2.schema.safeParse({ ...p, pages: [{ ...p, id: 'p1', name: 'P', kind: 'pdf', size: [595, 842], rotationDeg: 0, locked: false, calibrated: true, scale: { mmPerPx: 1 } }] }).success).toBe(true);
    expect(ScaledUnderlayV1_2.schema.safeParse({ ...page, width: -1 }).success).toBe(false);
  });
});
