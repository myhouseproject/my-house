import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { z } from 'zod';
import { defineCommand, definePart, definePlugin, readPart, withPart } from './define';
import { output } from './ports';
import { applyCommand, computeOutput } from './compute';
import { formatFuzzReport, runFuzz } from './fuzz';
import { OPTIONS_PART, VARIANTS_PORT, activeOptionId, optionViews, readOptions, withOptions, ensureOptionsPart, nextOptionId } from './options';
import { contracts } from '../contracts/index';
import type { ComponentTypePlugin, LoadedComponent, Parts } from './types';

const Layout = z.object({ tile: z.number().positive(), joint: z.number().nonnegative() });
const Room = z.object({ area: z.number().positive() });
type L = z.infer<typeof Layout>;

const base: ComponentTypePlugin = definePlugin({
  manifest: { id: 'myhouse.optprobe', version: '1.0.0', name: { pl: 'Sonda', en: 'Probe' }, description: { pl: 'x', en: 'x' }, category: 'interiors', icon: 'M4 4h16v16H4z',
    ports: { inputs: [], outputs: [output('table', 'Table', { pl: 'T', en: 'T' })] }, capabilities: ['compute'], maturity: 'basic' },
  definition: {
    parts: { 'layout.yaml': definePart(Layout), 'room.yaml': definePart(Room) },
    create: () => ({ 'layout.yaml': { tile: 600, joint: 2 }, 'room.yaml': { area: 6 } }),
  },
  outputs: {
    table: {
      dependsOn: {},
      compute: (_c, parts) => {
        const l = readPart<L>(parts, 'layout.yaml'), a = readPart<{ area: number }>(parts, 'room.yaml').area;
        const pieces = Math.ceil((a * 1e6) / ((l.tile + l.joint) ** 2));
        return { columns: [{ id: 'n', label: 'n', type: 'number' }], rows: [{ id: 'pieces', cells: { n: pieces } }] };
      },
    },
  },
  measures: [{ id: 'pieces', label: { pl: 'Płytki', en: 'Tiles' }, unit: 'szt.', port: 'table', evaluate: p => Number((p as { rows: { cells: { n: number } }[] }).rows[0].cells.n) }],
  commands: [
    defineCommand<{ tile: number }>({
      type: 'optprobe.setTile', schema: z.object({ tile: z.number().int().min(100).max(1200) }),
      update: (_c, parts, p) => withPart(parts, 'layout.yaml', { ...readPart<L>(parts, 'layout.yaml'), tile: p.tile }),
      describe: { pl: 'Format', en: 'Size' }, fuzz: (_p, rng) => [{ tile: rng.pick([300, 450, 600, 1200]) }],
    }),
    defineCommand<{ area: number }>({
      type: 'optprobe.setArea', schema: z.object({ area: z.number().min(1).max(40) }),
      update: (_c, parts, p) => withPart(parts, 'room.yaml', { area: p.area }),
      describe: { pl: 'Pole', en: 'Area' }, fuzz: (_p, rng) => [{ area: rng.int(2, 20) }],
    }),
  ],
  ui: { editor: async () => ({ default: () => createElement('div', null, 'probe') }) },
});

const plugin = withOptions(base, { parts: ['layout.yaml'] });

function make(): LoadedComponent {
  const parts = plugin.definition.create({ workspace: 'w', id: 'c', at: '2026-01-01T00:00:00Z', author: 'owner' }, {});
  return { component: { schema: 'myhouse.component/1', id: 'c', workspace: 'w', type: { id: plugin.manifest.id, version: '1.0.0' }, name: 'C', parts: [], settings: {}, connectors: [],
    lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'owner' }, modified: { at: '2026-01-01T00:00:00Z', by: 'owner' } } }, parts };
}
/** apply a command including settings (the bus does the same) */
function run(lc: LoadedComponent, type: string, payload: unknown): LoadedComponent {
  const cmd = plugin.commands.find(c => c.type === type)!;
  const out = cmd.apply({ component: lc.component, at: '2026-01-01T00:00:00Z', author: 'owner' }, lc.parts, cmd.schema.parse(payload));
  return { component: { ...lc.component, settings: out.settings ?? lc.component.settings }, parts: out.parts };
}
const tile = (p: Parts) => readPart<L>(p, 'layout.yaml').tile;

describe('component options (E08-F03-S01)', () => {
  it('adds the options part, four commands and a VariantSet output', () => {
    expect(Object.keys(plugin.definition.parts)).toContain(OPTIONS_PART);
    expect(plugin.commands.map(c => c.type)).toEqual(expect.arrayContaining(['optprobe.option.duplicate', 'optprobe.option.rename', 'optprobe.option.delete', 'optprobe.option.activate']));
    expect(plugin.manifest.ports.outputs.find(o => o.name === VARIANTS_PORT)?.contract).toBe('VariantSet@1.0.0');
    expect(withOptions(plugin, { parts: ['layout.yaml'] })).toBe(plugin);   // idempotent
  });

  it('duplicate → edit → activate swaps only the optioned parts; shared parts stay common', () => {
    let c = make();
    c = run(c, 'optprobe.option.duplicate', { name: 'Duże' });         // B copies A, A stays active
    expect(readOptions(c.parts).list.map(o => o.id)).toEqual(['A', 'B']);
    c = run(c, 'optprobe.option.activate', { id: 'B' });
    expect(c.component.settings.option).toBe('B');
    c = { ...c, parts: applyCommand(plugin, c, 'optprobe.setTile', { tile: 1200 }) };
    c = { ...c, parts: applyCommand(plugin, c, 'optprobe.setArea', { area: 10 }) };   // shared part
    c = run(c, 'optprobe.option.activate', { id: 'A' });
    expect(tile(c.parts)).toBe(600);
    expect(readPart<{ area: number }>(c.parts, 'room.yaml').area).toBe(10);
    const views = optionViews(c.parts, c.component.settings, ['layout.yaml']);
    expect(views.map(v => [v.id, v.active, tile(v.parts)])).toEqual([['A', true, 600], ['B', false, 1200]]);
    // inactive options hold their parts; the active one does not
    expect(readOptions(c.parts).list[0].parts).toBeUndefined();
    expect(readOptions(c.parts).list[1].parts).toBeDefined();
  });

  it('the engine-facing VariantSet output evaluates every option and passes the contract', () => {
    let c = make();
    c = run(c, 'optprobe.option.duplicate', { activate: true });
    c = { ...c, parts: applyCommand(plugin, c, 'optprobe.setTile', { tile: 300 }) };
    const vs = computeOutput(plugin, c, VARIANTS_PORT) as { options: { id: string; measures: Record<string, number>; summary: string }[] };
    expect(contracts.resolve('VariantSet@1.0.0')!.schema.safeParse(vs).success).toBe(true);
    const [a, b] = vs.options;
    expect(a.id).toBe('A'); expect(b.id).toBe('B');
    expect(b.measures.pieces).toBeGreaterThan(a.measures.pieces);
    expect(a.summary).toContain('Płytki');
    // active output follows the switch
    expect(activeOptionId(c.parts, c.component.settings)).toBe('B');
  });

  it('delete of the active option activates another; the last option cannot be deleted', () => {
    let c = make();
    c = run(c, 'optprobe.option.duplicate', { activate: true });
    c = { ...c, parts: applyCommand(plugin, c, 'optprobe.setTile', { tile: 450 }) };
    c = run(c, 'optprobe.option.delete', { id: 'B' });
    expect(c.component.settings.option).toBe('A');
    expect(tile(c.parts)).toBe(600);
    expect(() => run(c, 'optprobe.option.delete', { id: 'A' })).toThrow(/last option/);
    expect(() => run(c, 'optprobe.option.activate', { id: 'Z' })).toThrow(/does not exist/);
  });

  it('ids and migration helpers', () => {
    expect(nextOptionId([{ id: 'A' }, { id: 'B' }])).toBe('C');
    expect(ensureOptionsPart({ x: 1 })[OPTIONS_PART]).toEqual({ list: [{ id: 'A', name: 'A' }] });
  });

  it('300-step fuzz with undo/redo keeps invariants', () => {
    const report = runFuzz(plugin, { steps: 300, seed: 5 });
    expect(report.ok, formatFuzzReport(report)).toBe(true);
    expect(report.uncovered, formatFuzzReport(report)).toEqual([]);
  });
});
