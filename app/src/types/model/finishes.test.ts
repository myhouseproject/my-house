// R2 finishes extension: every band kind in 3D – paint (NCS/RAL/hex, sheen), plaster, microcement, wallpaper,
// carpet, stone (procedural), boards (generated with stagger), slats (relief), ceiling systems (drop + LED cove),
// skirting / cornice profiles.
import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { ncsToHex, parseColour, roughnessOf } from './colour';
import { bandKind } from './finish';
import { stripPieces, edgeRuns, trimProfile } from './finishgen';
import model from './index';
import type { P2, Scene3D } from './model';
import { normaliseScene } from './scene/adapter';
import { SceneComposer } from './scene/composer';
import { buildRichGeometry } from './scene/shared/finishmesh';

const bath = (await model.fixtures!()).cases[3];
const scene = computeOutput(model, bath.component, 'scene', bath.inputs) as Scene3D;
const living = scene.nodes.filter(n => n.id.startsWith('fin:c-living:'));
const mat = (id: string) => scene.materials.find(m => m.id === id) as unknown as Record<string, unknown>;
const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) + ((n >> 8) & 255) + (n & 255)) / 3; };

describe('colours', () => {
  it('hex, RAL, NCS and colour words', () => {
    expect(parseColour('#ABCDEF')).toBe('#abcdef');
    expect(parseColour('RAL 9010')).toBe('#f1ece1');
    expect(lum(ncsToHex('S 0500-N')!)).toBeGreaterThan(225);
    expect(lum(ncsToHex('NCS S 9000-N')!)).toBeLessThan(50);
    const y = parseInt(ncsToHex('S 1070-Y')!.slice(1), 16);
    expect((y >> 16) & 255).toBeGreaterThan(y & 255);                  // yellow: red channel ≫ blue
    expect(parseColour('biały z szarym użyleniem')).toBe('#ece9e3');
    expect(parseColour('nothing')).toBeUndefined();
    expect(roughnessOf('mat', 0.5)).toBeGreaterThan(roughnessOf('satyna', 0.5));
    expect(roughnessOf('poler', 0.5)).toBeLessThan(0.1);
  });
  it('band kinds: 1.0 kinds, 1.1 names and subtypes, product hints', () => {
    expect(bandKind({ kind: 'plaster', material: 'microcement' })).toBe('microcement');
    expect(bandKind({ kind: 'panel', material: 'slats' })).toBe('slats');
    expect(bandKind({ kind: 'lamele' })).toBe('slats');
    expect(bandKind({ kind: 'ceiling-system' })).toBe('ceiling');
    expect(bandKind({ kind: 'plaster' }, { urn: 'x', name: 'Mikrocement demo', assets: [] })).toBe('microcement');
    expect(bandKind({ kind: 'tiles' })).toBe('tiles');
  });
});

describe('every finish kind in the scene (synthetic living room, option A/B)', () => {
  it('paint from NCS with matt sheen; wallpaper, microcement, carpet, stone carry a procedural texture', () => {
    const paint = living.find(n => n.id.endsWith('R01.S1:B1') && n.option?.id === 'A')!;
    expect(mat(paint.material)).toMatchObject({ kind: 'paint', color: ncsToHex('S 2010-Y30R') });
    expect(mat(paint.material).roughness).toBeGreaterThan(0.75);
    const kinds = (o: string) => living.filter(n => n.option?.id === o).map(n => mat(n.material)).filter(m => m.procedural).map(m => (m.procedural as { kind: string }).kind).sort();
    expect([...new Set(kinds('A'))]).toEqual(['linen', 'microcement', 'wood']);
    expect([...new Set(kinds('B'))]).toEqual(['carpet', 'stone']);
    expect(mat(living.find(n => n.id.endsWith('R01.S1:B1') && n.option?.id === 'B')!.material).color).toBe('#cac4b0');   // RAL 7044
  });
  it('boards are generated (staggered, per-board seeds) and fill the floor minus seams', () => {
    const floor = living.find(n => n.id.endsWith('R01.F:B1') && n.option?.id === 'A')! as Scene3D['nodes'][number] & { geometry: { pieces: { o: P2[]; s: number }[] } };
    const ps = floor.geometry.pieces;
    expect(ps.length).toBeGreaterThan(60);
    const area = ps.reduce((a, p) => { let s = 0; p.o.forEach((q, i) => { const r = p.o[(i + 1) % p.o.length]; s += q[0] * r[1] - r[0] * q[1]; }); return a + Math.abs(s / 2); }, 0);
    expect(area).toBeGreaterThan(4.79 * 5.7 * 0.98); expect(area).toBeLessThan(4.79 * 5.7);
    expect(new Set(ps.map(p => p.s)).size).toBe(ps.length);
  });
  it('slats: strips with gaps on a dark backing, extruded (relief) – sides in the mesh', () => {
    const sl = living.find(n => n.id.endsWith('R01.S3:B1'))!;
    const m = mat(sl.material);
    expect(m).toMatchObject({ kind: 'slats', relief: 0.02 });
    expect(mat(living.find(n => n.id.endsWith('R01.S3:B1:j'))!.material).color).toBe('#2b2a28');
    const ns = normaliseScene(scene), item = ns.items.find(i => i.id === sl.id)!, def = ns.materials.get(item.material)!;
    const g = item.geometry as Extract<typeof item.geometry, { kind: 'polygon' }>;
    const r = buildRichGeometry(g, item.transform, def)!;
    const top = g.pieces!.reduce((a, p) => a + p.o.length - 2, 0), sides = g.pieces!.reduce((a, p) => a + p.o.length * 2, 0);
    expect(r.triangles).toBe(top + sides);
  });
  it('ceiling system: ceiling, a lowered drop inset from the walls and an emissive LED cove', () => {
    const c = living.filter(n => n.id.includes('R01.C:B1'));
    expect(c.map(n => n.id.split(':').pop())).toEqual(['B1', 'drop', 'led']);
    expect(c[1].geometry).toMatchObject({ kind: 'extrusion', z0: 0, z1: 0.08 });
    expect(mat(c[2].material)).toMatchObject({ kind: 'led', emissive: '#ffd9a8' });
  });
  it('skirting splits at the door, cornice runs along the top; real profiles (ogee, cove)', () => {
    const t = (wall: string, k: number) => living.filter(n => n.option?.id === 'A' && n.id.includes(`${wall}:T${k}.`));
    expect(t('R01.S1', 0)).toHaveLength(2);                           // door in S1 reaches the floor
    expect(t('R01.S1', 1)).toHaveLength(1);
    expect(t('R01.S2', 0)).toHaveLength(1);                           // window above the skirting
    expect(trimProfile('cornice', undefined, 90, 90).length).toBeGreaterThan(8);
    expect(edgeRuns([[0, 0], [1000, 0], [1000, 2500], [0, 2500]], [[[200, 0], [300, 0], [300, 2000], [200, 2000]]], 'bottom')).toEqual([[0, 200], [300, 1000]]);
  });
  it('strip generator subtracts rectangular openings', () => {
    const ps = stripPieces({ outline: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]], holes: [[[400, 400], [600, 400], [600, 600], [400, 600]]] }, { dir: 'v', width: 100, gap: 0 });
    const area = ps.reduce((a, p) => { const xs = p.outline.map(q => q[0]), ys = p.outline.map(q => q[1]); return a + (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); }, 0);
    expect(area).toBeCloseTo(1e6 - 4e4, 0);
  });
  it('the composer builds all of it and leaks nothing', () => {
    const c = new SceneComposer();
    c.update(normaliseScene(scene));
    expect(c.stats.rich).toBeGreaterThan(10);
    c.dispose();
    expect(c.stats.geometriesDisposed).toBe(c.stats.geometriesCreated);
    expect(c.stats.materialsDisposed).toBe(c.stats.materialsCreated);
  });
});
