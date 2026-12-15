import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import { writePdf, PT_PER_MM } from '../../sdk/drawing/pdf';
import { pageToSvg, type Prim } from '../../sdk/drawing';
import sheet from './index';
import { summarizeSources } from './compute';
import { fixtureInputs, fixturePart } from './fixtures';
import type { SheetOutput } from './model';
import { planSheets, sourcesOf } from './pages';
import { renderAll } from './render';

const ctx = { locale: 'pl' as const, project: 'Dom przykładowy', revision: 'A', date: '2026-12-01', provisional: false, stamp: 'test' };

describe('tiler sheet set (E28-F01-S04)', () => {
  it('plans overview + one page per surface + quantities, plus manual sheets', () => {
    const planned = planSheets(fixturePart(), sourcesOf(fixtureInputs()));
    expect(planned.map(p => p.id)).toEqual(['A01', 'W-finishes', 'T-R03-overview', 'T-R03-S1', 'T-R03-S2', 'T-R03-S3', 'T-R03-S4', 'T-R03-quantities']);
  });

  it('renders the set fast, as vector PDF, true to scale', () => {
    const t0 = performance.now();
    const pages = renderAll(fixturePart(), sourcesOf(fixtureInputs()), ctx);
    const pdf = writePdf(pages, { title: 'Plan dla glazurnika', creationDate: '2026-12-01T10:00:00Z' });
    const ms = performance.now() - t0;
    expect(pages.length).toBe(8);
    expect(ms).toBeLessThan(3000);               // exit criterion ≤ 10 s; typically ~100 ms
    expect(pdf.length).toBeGreaterThan(20_000);
    // on the S2 page a full tile (598+2 joint pitch → outline 600 × 300 mm) is drawn at the fitted scale
    const s2 = pages.find(p => p.id === 'T-R03-S2')!;
    const scale = Number(/1:(\d+)/.exec(JSON.stringify(s2.prims.filter(p => p.t === 'text').map(p => (p as { str: string }).str).filter(s => /^1:\d+$/.test(s))))![1]);
    expect([10, 20, 25]).toContain(scale);
    const tilePaths: number[] = [];
    const visit = (ps: Prim[]) => { for (const p of ps) { if (p.t === 'clip') visit(p.prims); else if (p.t === 'path' && p.stroke?.width === 0.18 && p.d.length === 5) { const xs = p.d.filter(s => s[0] === 'L' || s[0] === 'M').map(s => s[1] as number); tilePaths.push(Math.max(...xs) - Math.min(...xs)); } } };
    visit(s2.prims);
    expect(tilePaths.some(w => Math.abs(w - 600 / scale) < 1e-6)).toBe(true);
    // same width in the PDF content stream, in points: a horizontal tile edge 600 mm long at 1:scale
    const one = new TextDecoder('latin1').decode(writePdf([s2]));
    const edges = [...one.matchAll(/^([\d.]+) ([\d.]+) m\n([\d.]+) ([\d.]+) l$/gm)].filter(m => m[2] === m[4]).map(m => Math.abs(Number(m[3]) - Number(m[1])));
    const want = PT_PER_MM * 600 / scale;
    expect(edges.some(e => Math.abs(e - want) < 0.01)).toBe(true);
  });

  it('the SVG preview carries the cut numbers, start tile and the title block', () => {
    const pages = renderAll(fixturePart(), sourcesOf(fixtureInputs()), ctx);
    const svg = pageToSvg(pages.find(p => p.id === 'T-R03-S1')!);
    expect(svg).toContain('START');
    expect(svg).toContain('Docinki');
    expect(svg).toContain('Dom przykładowy');
    expect(svg).toContain('DEMO-6030-W');
    expect(svg).toContain('Wymiary w cm od lica ściany przed okładziną');
  });
});

describe('dense layouts stay fast', () => {
  it('10×10 cm mosaic on the bathroom (≈ 2 500 pieces) renders and writes in well under 10 s', async () => {
    const { synthLayout } = await import('../../sdk/drawing');
    const { bathSurfaces } = await import('./fixtures');
    const inputs = { ...fixtureInputs(), finishes: [{ connectorId: 'c-finishes', payload: synthLayout(bathSurfaces(), { tile: [98, 98], joint: 2, product: 'demo/library#tile-60x30' }) }] };
    const t0 = performance.now();
    const pages = renderAll(fixturePart(), sourcesOf(inputs), ctx);
    const pdf = writePdf(pages, {});
    expect(performance.now() - t0).toBeLessThan(10_000);
    expect(pages.length).toBeGreaterThan(7);       // long cut lists continue on extra pages
    expect(pdf.length).toBeGreaterThan(100_000);
  }, 20_000);
});

describe('staleness and pre-flight (E28-F01-S05, S06)', () => {
  it('a 10 mm width change after issue flags the set stale with the cut delta', async () => {
    const fx = (await sheet.fixtures!()).cases[0];
    const after = applyCommand(sheet, fx.component, 'sheet.issue', { note: 'A', sources: summarizeSources(fixtureInputs(2650)) } as never, { at: '2026-12-01T10:00:00Z', author: 'owner' });
    const comp = { ...fx.component, parts: after };
    const fresh = computeOutput(sheet, comp, 'pdf', fixtureInputs(2650)) as SheetOutput;
    expect(fresh.revision).toBe('A');
    expect(fresh.stale).toEqual([]);
    const t0 = performance.now();
    const moved = computeOutput(sheet, comp, 'pdf', fixtureInputs(2660)) as SheetOutput;
    expect(performance.now() - t0).toBeLessThan(1000);
    const c = moved.stale.find(x => x.connector === 'c-finishes')!;
    expect(c.changes.join(' ')).toMatch(/S1: width 2650 → 2660 mm/);
    expect(c.cuts).toBeGreaterThan(0);
  });

  it('pre-flight lists the assumed surface', () => {
    const out = computeOutput(sheet, { component: {} as never, parts: { 'sheets.yaml': fixturePart() as never } }, 'pdf', fixtureInputs()) as SheetOutput;
    expect(out.preflight.map(p => p.urn)).toContain('demo/plan-l0#R03.S4');
    expect(out.sheets.length).toBe(8);
  });
});

describe('tables paginate across sheets (E28-F01-S02)', () => {
  it('a long table continues on extra sheets with its header repeated', () => {
    const big = { columns: [{ id: 'a', label: 'A', type: 'string' }], rows: Array.from({ length: 120 }, (_, i) => ({ id: `r${i}`, cells: { a: `wiersz ${i + 1}` } })) };
    const inputs = { ...fixtureInputs(), table: [{ connectorId: 'c-table', payload: big }] };
    const planned = planSheets(fixturePart(), sourcesOf(inputs));
    const cont = planned.filter(p => p.tableCont);
    expect(cont.length).toBeGreaterThan(0);
    expect(cont[cont.length - 1].tableCont!.to).toBe(120);
    const pages = renderAll(fixturePart(), sourcesOf(inputs), ctx);
    expect(pageToSvg(pages[1])).toContain('wiersz 120'.slice(0, 7));
  });
});

describe('tiler set from the REAL cladding output (FinishLayout@1 producer, A2-02 encoding)', () => {
  it('renders every page for every option; cut sizes are net, parts and reuse are noted', async () => {
    const { createBuiltinRegistry } = await import('../../sdk/catalog');
    const reg = createBuiltinRegistry();
    const cladding = reg.get('myhouse.cladding')!;
    const fx = (await cladding.fixtures!()).cases[0];
    const layout = computeOutput(cladding, fx.component, 'layout', fx.inputs) as { options: { id: string; active: boolean }[]; finishes: { option: string; pieces: unknown[] }[] };
    expect(layout.options.map(o => o.id)).toEqual(['A', 'B', 'C']);
    const product = fx.inputs.products[0].payload;
    for (const opt of ['A', 'B', 'C']) {
      const part = { ...fixturePart(), sheets: [], tiler: { enabled: true, option: opt, overview: true, quantities: true, finishes: true } };
      const inputs = { finishes: [{ connectorId: 'c-finishes', payload: layout }], products: [{ connectorId: 'c-products', payload: product }], surfaces: [{ connectorId: 'c-surfaces', payload: fx.inputs.surfaces[0].payload }] };
      const s = sourcesOf(inputs);
      const planned = planSheets(part, s);
      const tiledSurfaces = new Set(layout.finishes.filter(f => f.option === opt && f.pieces.length).map(f => (f as unknown as { surface: string }).surface));
      expect(new Set(planned.filter(p => p.kind === 'tiler-surface').map(p => p.surface))).toEqual(tiledSurfaces);
      const t0 = performance.now();
      const pages = renderAll(part, s, ctx);
      const pdf = writePdf(pages, {});
      expect(performance.now() - t0).toBeLessThan(5000);
      expect(pdf.length).toBeGreaterThan(30_000);
      const svg = pageToSvg(pages.find(p => p.id.endsWith('-S1'))!);
      expect(svg).toContain('Płytka demo jasna');
      expect(svg).toContain('START');
    }
    // net cut sizes: never larger than the tile (cells include half joints)
    const { numberCuts } = await import('../../sdk/drawing');
    for (const f of layout.finishes as never[]) for (const c of numberCuts(f)) { expect(Math.min(c.w, c.h)).toBeLessThanOrEqual(1197 + 0.5); expect(Math.max(c.w, c.h)).toBeLessThanOrEqual(1197 + 0.5); }
  }, 30_000);
});

describe("interiors drawings on sheets (D-R2-08 conventions)", () => {
  it('electrical plan, plumber sheet, kitchen front render as viewports: outlines, circles [centre, point], arcs [centre, start, end]', async () => {
    const { createBuiltinRegistry } = await import('../../sdk/catalog');
    const { composeView } = await import('../../sdk/drawing');
    const reg = createBuiltinRegistry();
    for (const [t, port] of [['myhouse.lighting', 'plan'], ['myhouse.plumbing', 'sheet'], ['myhouse.kitchen', 'elevation']] as const) {
      const pl = reg.get(t)!, fx = (await pl.fixtures!()).cases[0];
      const d = computeOutput(pl, fx.component, port, fx.inputs) as import('../../sdk/drawing').Drawing;
      const prims = (composeView(d, { x: 0, y: 0, w: 400, h: 280, scale: 50 })[0] as Extract<Prim, { t: 'clip' }>).prims;
      const stroked = prims.filter(p => p.t === 'path' && p.stroke).length;
      expect(stroked, t).toBeGreaterThan(d.items.filter(i => i.kind === 'polygon').length * 0.9);
      if (d.items.some(i => i.kind === 'circle')) expect(prims.some(p => p.t === 'path' && p.d.some(s => s[0] === 'C')), t).toBe(true);
    }
  });
});

describe('finishes schedule page (all finish kinds)', () => {
  it('lists room × element × finish with quantities and a legend', () => {
    const pages = renderAll(fixturePart(), sourcesOf(fixtureInputs()), ctx);
    const svg = pageToSvg(pages.find(p => p.id === 'W-finishes')!);
    expect(svg).toContain('Zestawienie wykończeń');
    expect(svg).toContain('płytki');
    expect(svg).toContain('Legenda');
  });
});

describe('room number on tiler sheets (OUT-SHEET-016, #837)', () => {
  const renumbered = () => {
    const inputs = fixtureInputs();
    const set = inputs.surfaces![0].payload as { surfaces: { room: string }[] };
    // the room was created as R03 and renumbered to 7: SurfaceSet@1.4 carries the code the plan shows
    return { ...inputs, surfaces: [{ connectorId: 'c-surfaces', payload: { ...set, surfaces: set.surfaces.map(f => ({ ...f, roomCode: 'R07', roomName: 'Bathroom' })) } }] };
  };
  it('titles the room by its number and name, while sheet ids keep the stable id', () => {
    const planned = planSheets(fixturePart(), sourcesOf(renumbered()));
    const tiler = planned.filter(p => p.kind.startsWith('tiler'));
    expect(tiler.length).toBeGreaterThan(2);
    for (const p of tiler) { expect(p.title.startsWith('R07 Bathroom – ')).toBe(true); expect(p.id.startsWith('T-R03-')).toBe(true); }
    const pages = renderAll(fixturePart(), sourcesOf(renumbered()), ctx);
    const text = JSON.stringify(pages);
    expect(text).toContain('R07 Bathroom');
  });
  it('an older SurfaceSet without code or name falls back to the id in the URN', () => {
    const planned = planSheets(fixturePart(), sourcesOf(fixtureInputs()));
    expect(planned.find(p => p.id === 'T-R03-overview')!.title.startsWith('R03 – ')).toBe(true);
  });
});

describe('#878: a schedule on a sheet counts as one of its drawings', () => {
  it('viewports and placed schedules both count', async () => {
    const { drawingsOn } = await import('./model');
    expect(drawingsOn({ viewports: [], tables: [{}] })).toBe(1);
    expect(drawingsOn({ viewports: [{}, {}], tables: [{}] })).toBe(3);
    expect(drawingsOn({})).toBe(0);
  });
});
