// One project north: with a floor plan connected, its north arrow is the only north – the site placement, the site plan's
// north arrow, the published geo-reference and the boundary checks all follow it; nothing is kept in sync by hand.
import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { projectToGrid, trueNorthOnPlanDeg } from '../../contracts/geo';
import type { SitePlacement } from '../../contracts/site';
import type { Drawing } from '../../sdk/drawing';
import site from './index';
import { PLAN, SAMPLE, siteComponent } from './fixtures';
import { buildingOf, frameOf, siteInForce, sitePart } from './compute';
import { angleDiff, followPlanNorth, footprintCentre } from './north';
import type { GeoPart, LevelInput } from './model';

const geo: GeoPart = { crs: 'EPSG:2180', origin: { e: 500010, n: 459330, h: 120 }, rotationDeg: 90 };
const planAt = (northDeg: number) => ({ ...(PLAN as LevelInput), northDeg });

describe('followPlanNorth', () => {
  it('keeps the stored bearing when no floor plan is connected', () => {
    expect(followPlanNorth(geo, null, [0, 0])).toBe(geo);
  });
  it('turns the building to the plan north about the pivot, which stays put on the map', () => {
    const pivot: [number, number] = [6000, 4000];
    const g = followPlanNorth(geo, 30, pivot);
    expect(Math.abs(angleDiff(trueNorthOnPlanDeg(frameOf(g)), 30))).toBeLessThan(0.01);
    const before = projectToGrid(frameOf(geo), pivot), after = projectToGrid(frameOf(g), pivot);
    expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(0.002);
  });
  it('is a no-op when the stored bearing already matches', () => {
    const g = followPlanNorth(geo, 30, [0, 0]);
    expect(followPlanNorth(g, 30, [0, 0])).toBe(g);
  });
});

describe('site outputs follow the floor plan north', () => {
  const comp = siteComponent(site, 'site', SAMPLE);
  const out = (port: string, north: number) => computeOutput(site, comp, port, { plan: [{ connectorId: 'c-plan', payload: planAt(north) }] });
  it('publishes a geo-reference whose true north is the plan north, whatever bearing was stored', () => {
    for (const n of [0, 79.7, 200]) {
      const s = out('site', n) as SitePlacement;
      expect(Math.abs(angleDiff(s.geo!.trueNorthDeg, n))).toBeLessThan(0.01);
    }
  });
  it('draws the site plan north arrow at the plan north', () => {
    const arrow = (n: number) => (out('drawing', n) as Drawing).items.filter(i => i.layer === 'symbols' && i.kind === 'polygon');
    expect(JSON.stringify(arrow(0))).not.toBe(JSON.stringify(arrow(45)));
  });
  it('keeps the house centre where it was on the map when the plan north changes', () => {
    const p = sitePart(comp.parts), levels = [planAt(0)], b = buildingOf(levels)!;
    const c = footprintCentre(b.outline);
    const at = (n: number) => projectToGrid(frameOf(siteInForce(p, [planAt(n)]).geo!), c);
    const a = at(0), z = at(120);
    expect(Math.hypot(a[0] - z[0], a[1] - z[1])).toBeLessThan(0.002);
  });
});
