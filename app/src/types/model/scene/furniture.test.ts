// Furniture shapes (round 8: fixtures were white boxes): recognisable shapes inside the product's own box.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { furnitureShape, shapeKind } from './shared/furniture';

const mat = () => new THREE.MeshStandardMaterial();
describe('furniture shapes', () => {
  it('recognises the catalogue names, English and Polish; unknown keeps the box', () => {
    expect(['Wall-hung WC', 'Miska WC', 'Basin', 'Vanity unit 80', 'Bathtub 170', 'Shower tray', 'Washer', 'Mirror', 'Towel radiator', 'Base unit 600', 'Drawer unit 600', 'Hob unit 600', 'Tall unit', 'Built-in fridge 600', 'Łóżko 160', 'Sofa', 'Stół', 'Krzesło'].map(shapeKind))
      .toEqual(['wc', 'wc', 'basin', 'vanity', 'bath', 'shower', 'washer', 'mirror', 'radiator', 'base', 'base', 'base', 'tall', 'fridge', 'bed', 'sofa', 'table', 'chair']);
    expect(['Sink unit 800', 'Base unit with sink', 'Szafka z umywalką 80', 'Szafka podumywalkowa demo 80', 'Szafka nocna', 'Płytki gres', 'Metallic table', 'Wall unit 600', 'Hood 600', 'Washbasin 60', 'Corner unit', 'Dishwasher 600'].map(shapeKind))
      .toEqual(['base', 'base', 'vanity', 'vanity', 'table', null, 'table', 'wall', 'wall', 'basin', 'base', 'washer']);
    expect(furnitureShape('Plant', [0.5, 0.5, 0.5], mat)).toBeNull();
  });
  it('stays inside its footprint, stands on the floor and has more than one part', () => {
    for (const [name, size] of [['Bathtub 170', [1.7, 0.56, 0.75]], ['Base unit 600', [0.6, 0.9, 0.6]], ['Basin', [0.6, 0.18, 0.46]], ['Sofa', [2, 0.8, 0.9]], ['Wall-hung WC', [0.36, 0.4, 0.54]]] as [string, [number, number, number]][]) {
      const g = furnitureShape(name, size, mat)!;
      expect(g.children.length, name).toBeGreaterThan(2);
      const b = new THREE.Box3().setFromObject(g);
      expect(b.min.y, name).toBeGreaterThanOrEqual(-1e-6);
      if (!/WC/.test(name)) expect(b.max.y, name).toBeLessThanOrEqual(size[1] + 0.2);   // a wall-hung basin's rim is its box top (taps stand above)
      expect(b.max.x - b.min.x, name).toBeLessThanOrEqual(size[0] + 1e-6);
      expect(b.max.z - b.min.z, name).toBeLessThanOrEqual(size[2] + 0.03);
    }
  });
});
