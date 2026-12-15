import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../sdk/catalog';
import { ITEM_GROUPS, groupOf, groupTypes } from './NewItemGallery';

describe('New item gallery categories (#754)', () => {
  it('are exactly the nine agreed categories, in order', () => {
    expect(ITEM_GROUPS.map(g => g.id)).toEqual(['ideas', 'land', 'building', 'installations', 'interior', 'products', 'analysis', 'documents', 'files']);
  });
  it('every offered item type sits in one category', () => {
    const where = Object.fromEntries(createBuiltinRegistry().list().filter(p => p.manifest.maturity !== 'planned').map(p => [p.manifest.id.replace('myhouse.', ''), groupOf(p)]));
    expect(where).toMatchObject({
      site: 'land', map: 'land', terrain: 'land', surroundings: 'land', garden: 'land',
      floorplan: 'building', model: 'building',
      lighting: 'installations', plumbing: 'installations',
      room: 'interior', furnishing: 'interior', kitchen: 'interior', bathroom: 'interior', cladding: 'interior',
      library: 'products', schedule: 'analysis', costs: 'analysis',
      section: 'documents', sheet: 'documents', render: 'documents',
      documents: 'files', underlay: 'files', survey: 'files', photos: 'files',
    });
    for (const g of Object.values(where)) expect(ITEM_GROUPS.some(x => x.id === g)).toBe(true);
  });
});

describe('item inputs and outputs (#753)', () => {
  it('every item type offered in New item declares what it reads or what it provides', () => {
    for (const p of createBuiltinRegistry().list().filter(x => x.manifest.maturity !== 'planned')) {
      const { inputs, outputs } = p.manifest.ports;
      expect(inputs.length + outputs.length, p.manifest.id).toBeGreaterThan(0);
      for (const port of [...inputs, ...outputs]) expect(port.label.en, `${p.manifest.id}.${port.name}`).toBeTruthy();
    }
  });
  // #940: the offered types are fixed by the build – two loads (two registries, as two page loads or two
  // workspaces get) offer exactly the same list, and no planned type is ever offered
  it('offers the same item types on every load', () => {
    const offered = () => groupTypes(createBuiltinRegistry().list()).map(g => [g.id, g.types.map(p => p.manifest.id)]);
    expect(offered()).toEqual(offered());
    expect(offered().flatMap(([, ids]) => ids as string[]).length).toBeGreaterThan(20);
    // no built type is ever dropped: the gallery offers exactly the build's non-planned types (Muse, PR 948)
    const built = createBuiltinRegistry().list().filter(p => p.manifest.maturity !== 'planned').map(p => p.manifest.id).sort();
    expect(offered().flatMap(([, ids]) => ids as string[]).sort()).toEqual(built);
    expect(groupTypes(createBuiltinRegistry().list()).flatMap(g => g.types).some(p => p.manifest.maturity === 'planned')).toBe(false);
  });
});
