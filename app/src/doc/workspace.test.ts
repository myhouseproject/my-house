import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { fromFiles, PROJECT_FILES, type ProjectFiles } from './yaml';
import { downstream, freshness, inputsHash, upstream, versions, type Manifest } from './workspace';
import { apply, revert } from './commands';

const dir = new URL('../../../project/', import.meta.url);
const base = fromFiles(Object.fromEntries(PROJECT_FILES.map(f => [f, readFileSync(new URL(f, dir), 'utf8')])) as ProjectFiles);
const manifest = (yaml.load(readFileSync(new URL('../../../sources/manifest.yaml', import.meta.url), 'utf8')) as { sources: Manifest }).sources;

describe('obszar roboczy', () => {
  it('każde źródło elementu istnieje w manifeście, a zapisany stan jest świeży', () => {
    for (const i of base.items) for (const s of i.sources ?? []) expect(manifest[s], `${i.id}: ${s}`).toBeTruthy();
    const f = freshness(base, manifest);
    for (const i of base.items) expect(f.get(i.id), i.id).toBe(i.planned ? 'planned' : 'fresh');
  });
  it('lineage: w górę i w dół przepływu', () => {
    expect(upstream(base, 'model-house')).toEqual(expect.arrayContaining(['plan-ground', 'spec-r07', 'src-r07-sketch']));
    expect(downstream(base, 'spec-r07')).toEqual(expect.arrayContaining(['plan-ground', 'model-house', 'semantic', 'interior-r07']));
  });
  it('zmiana pomiaru oznacza wszystko w dół jako do odświeżenia; odświeżenie przywraca świeżość', () => {
    const changed = apply(base, { type: 'setMeasurement', spec: 'spec-r07', key: 'dr12_from_n1_mm', patch: { value: 760 } }, '2026-11-30');
    const f = freshness(changed.doc, manifest);
    expect(f.get('spec-r07')).toBe('fresh');
    for (const id of ['plan-ground', 'model-house', 'semantic']) expect(f.get(id), id).toBe('stale');
    expect(f.get('spec-building')).toBe('fresh');
    const v = versions(changed.doc, manifest), on = '2026-11-30';
    const stamps = Object.fromEntries(downstream(changed.doc, 'spec-r07').map(id => {
      const item = changed.doc.items.find(i => i.id === id)!;
      return [id, { inputs: inputsHash(item, v), on }];
    }));
    const refreshed = apply(changed.doc, { type: 'refresh', stamps }, on).doc;
    for (const id of ['plan-ground', 'model-house', 'semantic']) expect(freshness(refreshed, manifest).get(id), id).toBe('fresh');
    expect(revert(changed.doc, changed.applied)).toEqual(base);
  });
  it('wartość do weryfikacji blokuje specyfikację', () => {
    const d = apply(base, { type: 'setMeasurement', spec: 'spec-r07', key: 's1_finished_mm', patch: { status: 'to_verify' } }).doc;
    expect(freshness(d, manifest).get('spec-r07')).toBe('to_verify');
  });
});

describe('projekty i elementy', () => {
  it('nowy projekt, element z plikiem, zmiana nazwy, usunięcie – wszystko cofalne', () => {
    let d = base;
    const steps: ReturnType<typeof apply>[] = [];
    const run = (c: Parameters<typeof apply>[1]) => { const r = apply(d, c, '2026-12-01'); steps.push(r); d = r.doc; };
    run({ type: 'addWorkspace', workspace: { id: 'podczele', name: 'Dom – Podczele' } });
    run({ type: 'addItem', item: { id: 'docs-1', name: 'Zdjęcia działki', type: 'documents', workspace: 'podczele' } });
    run({ type: 'addFiles', item: 'docs-1', files: [{ path: 'sources/uploads/podczele/docs-1/a.jpg', name: 'a.jpg', size: 10 }] });
    run({ type: 'addItem', item: { id: 'survey-1', name: 'Pomiary', type: 'survey', workspace: 'podczele', inputs: ['docs-1'] }, spec: { id: 'survey-1', measurements: [] } });
    run({ type: 'addMeasurement', spec: 'survey-1', measurement: { key: 'a', label: 'Szerokość', value: 1200, status: 'to_verify' } });
    run({ type: 'updateItem', id: 'docs-1', patch: { name: 'Zdjęcia' } });
    expect(d.items.find(i => i.id === 'docs-1')!.name).toBe('Zdjęcia');
    expect(freshness(d, manifest).get('survey-1')).toBe('to_verify');
    run({ type: 'removeItem', id: 'docs-1' });
    expect(d.items.find(i => i.id === 'survey-1')!.inputs).toEqual([]);
    expect(() => apply(d, { type: 'removeWorkspace', id: 'podczele' })).toThrow();
    for (const s of steps.reverse()) d = revert(d, s.applied);
    expect(d).toEqual(base);
  });
  it('element w nieznanym projekcie jest odrzucany', () => {
    expect(() => apply(base, { type: 'addItem', item: { id: 'x', name: 'X', type: 'documents', workspace: 'nie-ma' } })).toThrow();
  });
});
