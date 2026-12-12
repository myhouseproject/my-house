// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Furniture shapes (usability round 8: "tiles and fixtures show as white boxes"): a product without its own 3D model
// is drawn as a simple recognisable shape built from its name and size – a WC with bowl and cistern, a basin bowl in
// a counter, a bath with its tub, a shower tray with a glass screen, kitchen units with plinth, worktop and fronts, a
// bed, a sofa, a table. Unknown names keep the plain box. Local frame (viewer axes, metres): x across the width,
// y up from the floor, z from the back (−d/2, against the wall) to the front (+d/2).
// Geometries are shared unit shapes scaled per part, materials are cached by the caller: nothing to dispose per item.
import * as THREE from 'three';

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 28);

export type Finish = 'body' | 'ceramic' | 'hollow' | 'chrome' | 'glass' | 'dark' | 'fabric' | 'wood' | 'mattress';
/** Material of a part: 'body' is the product's own colour, the others are fixed finishes. */
export type MaterialOf = (f: Finish) => THREE.Material;

export type ShapeKind = 'wc' | 'basin' | 'vanity' | 'bath' | 'shower' | 'washer' | 'fridge' | 'mirror' | 'radiator' | 'base' | 'wall' | 'tall' | 'worktop' | 'bed' | 'sofa' | 'table' | 'chair' | 'wardrobe';

const KINDS: [RegExp, ShapeKind][] = [
  [/sink unit|with sink|szafka zlew|zlewozmyw|\bhob\b|płyt\w* (grzew|indukc|gaz)|drawer|szuflad|corner unit|narożn|base unit|szafka dolna/i, 'base'],
  [/wall unit|szafka wisząca|szafka górna|\bhood\b|okap/i, 'wall'],
  [/\bwc\b|toilet|toalet|miska/i, 'wc'], [/vanity|szafk\w* (z|pod) ?umyw|podumyw|umywalk\w* (z|na) szafk/i, 'vanity'], [/basin|umyw/i, 'basin'],
  [/bath|wann/i, 'bath'], [/shower|prysznic|brodzik/i, 'shower'], [/washer|washing|pralk|dishwasher|zmywark/i, 'washer'],
  [/fridge|lodówk|freezer|zamrażar/i, 'fridge'], [/mirror|lustr/i, 'mirror'], [/radiator|grzejnik|drabink/i, 'radiator'],
  [/\btall\b|słupek|oven|piekarn/i, 'tall'], [/worktop|\bblat/i, 'worktop'],
  [/\bbed\b|łóżk/i, 'bed'], [/sofa|kanap|couch/i, 'sofa'], [/chair|krzes|stool|hoker/i, 'chair'], [/table|stół|stolik|desk|biurk|szafka nocna|nightstand/i, 'table'],
  [/wardrobe|\bszafa\b/i, 'wardrobe'],
];
export const shapeKind = (name: string): ShapeKind | null => KINDS.find(([re]) => re.test(name))?.[1] ?? null;

/** The shape for a product name and size (w across, h up, d deep; metres), or null for a plain box. */
export function furnitureShape(name: string, size: [number, number, number], mat: MaterialOf): THREE.Group | null {
  const kind = shapeKind(name);
  if (!kind) return null;
  const [w, h, d] = size, g = new THREE.Group();
  const z0 = -d / 2, z1 = d / 2, x0 = -w / 2, x1 = w / 2;
  /** box from corner to corner (local metres) */
  const box = (ax: number, bx: number, ay: number, by: number, az: number, bz: number, f: Finish = 'body') => {
    const m = new THREE.Mesh(UNIT_BOX, mat(f));
    m.scale.set(Math.max(1e-3, bx - ax), Math.max(1e-3, by - ay), Math.max(1e-3, bz - az));
    m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    g.add(m); return m;
  };
  /** upright cylinder (elliptic when rx ≠ rz) standing on y0 */
  const cyl = (cx: number, cz: number, rx: number, rz: number, y0: number, y1: number, f: Finish = 'body') => {
    const m = new THREE.Mesh(UNIT_CYL, mat(f));
    m.scale.set(rx * 2, Math.max(1e-3, y1 - y0), rz * 2); m.position.set(cx, (y0 + y1) / 2, cz);
    g.add(m); return m;
  };
  /** horizontal rail along x at height y, depth z */
  const rail = (ax: number, bx: number, y: number, z: number, r: number) => { const m = cyl((ax + bx) / 2, z, r, r, -(bx - ax) / 2, (bx - ax) / 2, 'chrome'); m.rotation.z = Math.PI / 2; m.position.y = y; return m; };
  /** a front of a unit: a slightly proud panel with a dark gap around it */
  const front = (ax: number, bx: number, ay: number, by: number, z: number) => { box(ax + 0.002, bx - 0.002, ay + 0.002, by - 0.002, z, z + 0.018); box((ax + bx) / 2 - 0.06, (ax + bx) / 2 + 0.06, by - 0.05, by - 0.035, z + 0.018, z + 0.03, 'chrome'); };
  const doors = (ay: number, by: number, z: number) => { const n = Math.max(1, Math.round(w / 0.6)); for (let i = 0; i < n; i++) front(x0 + (w * i) / n, x0 + (w * (i + 1)) / n, ay, by, z); };
  switch (kind) {
    case 'wc': {
      const hung = h < 0.6, bowlTop = Math.min(0.42, h || 0.42), bz = z0 + Math.min(0.18, d * 0.3);
      if (hung) box(-w * 0.45, w * 0.45, bowlTop - 0.02, bowlTop + 0.5, z0, z0 + 0.04, 'dark');          // plate of the concealed cistern
      else box(-w * 0.42, w * 0.42, bowlTop, Math.max(bowlTop + 0.35, h), z0, z0 + 0.18, 'ceramic');      // cistern
      if (!hung) cyl(0, (bz + z1) / 2, w * 0.2, (z1 - bz) * 0.3, 0, bowlTop - 0.1, 'ceramic');          // pedestal
      cyl(0, (bz + z1) / 2, w / 2, (z1 - bz) / 2, bowlTop - 0.16, bowlTop - 0.02, 'ceramic');           // bowl
      cyl(0, (bz + z1) / 2, w / 2, (z1 - bz) / 2, bowlTop - 0.02, bowlTop, 'ceramic');                  // seat
      if (hung) box(-0.08, 0.08, bowlTop + 0.38, bowlTop + 0.46, z0 + 0.04, z0 + 0.05, 'chrome');        // flush plate button
      break;
    }
    case 'vanity': case 'basin': {
      // the box top is the rim (a wall-hung basin's box already starts at its mounting height)
      const top = h || 0.85, lo = top > 0.7 ? 0.15 : 0;
      if (kind === 'vanity') { box(x0 + 0.01, x1 - 0.01, lo, top - 0.04, z0, z1 - 0.02); doors(lo, top - 0.05, z1 - 0.02); }
      box(x0, x1, top - 0.04, top, z0, z1, 'ceramic');                                                   // counter / rim
      cyl(0, z0 + d * 0.55, w * 0.32, d * 0.3, top - 0.035, top + 0.002, 'hollow');                     // the bowl, seen as its hollow
      cyl(0, z0 + 0.06, 0.018, 0.018, top, top + 0.18, 'chrome');                                       // tap
      box(-0.015, 0.015, top + 0.16, top + 0.18, z0 + 0.06, z0 + 0.18, 'chrome');                        // spout
      break;
    }
    case 'bath': {
      const t = 0.06, top = Math.min(0.6, h || 0.56);
      box(x0, x1, 0, top, z0, z0 + t, 'ceramic'); box(x0, x1, 0, top, z1 - t, z1, 'ceramic');
      box(x0, x0 + t, 0, top, z0, z1, 'ceramic'); box(x1 - t, x1, 0, top, z0, z1, 'ceramic');
      box(x0 + t, x1 - t, 0, 0.12, z0 + t, z1 - t, 'hollow');
      cyl(x1 - 0.2, z0 + 0.05, 0.02, 0.02, top, top + 0.16, 'chrome');
      break;
    }
    case 'shower': {
      box(x0, x1, 0, 0.05, z0, z1, 'ceramic');                                                           // tray
      const sh = Math.max(1.9, h || 2);
      box(x0, x0 + 0.008, 0.05, sh, z0, z1, 'glass');                                                    // side screen
      box(x0, x0 + w * 0.5, 0.05, sh, z1 - 0.008, z1, 'glass');                                         // front screen
      cyl(x1 - 0.12, z0 + 0.03, 0.012, 0.012, 0.9, sh + 0.1, 'chrome');                                 // riser
      cyl(x1 - 0.12, z0 + 0.15, 0.11, 0.11, sh + 0.08, sh + 0.1, 'chrome');                             // rain head
      break;
    }
    case 'washer': {
      box(x0 + 0.005, x1 - 0.005, 0, h, z0, z1);
      const r = Math.min(w, h) * 0.3, c = cyl(0, z1 + 0.004, r, r, -0.008, 0.008, 'dark'); c.rotation.x = Math.PI / 2; c.position.y = h * 0.45;
      box(x0 + 0.04, x1 - 0.04, h - 0.1, h - 0.04, z1, z1 + 0.006, 'dark');
      break;
    }
    case 'fridge': case 'tall': case 'wardrobe': {
      box(x0 + 0.003, x1 - 0.003, kind === 'wardrobe' ? 0 : 0.1, h, z0, z1 - 0.02);
      if (kind !== 'wardrobe') box(x0 + 0.03, x1 - 0.03, 0, 0.1, z0, z1 - 0.07, 'dark');                // plinth
      const lo = kind === 'wardrobe' ? 0.08 : 0.1;
      if (kind === 'fridge') { front(x0, x1, lo, lo + (h - lo) * 0.38, z1 - 0.02); front(x0, x1, lo + (h - lo) * 0.38, h, z1 - 0.02); } else doors(lo, h, z1 - 0.02);
      break;
    }
    case 'base': {
      box(x0 + 0.003, x1 - 0.003, 0.1, h - 0.04, z0, z1 - 0.02);
      box(x0 + 0.003, x1 - 0.003, 0, 0.1, z0, z1 - 0.07, 'dark');                                       // plinth set back
      box(x0, x1, h - 0.04, h, z0, z1 + 0.02, 'wood');                                                   // worktop
      if (/drawer|szuflad/i.test(name)) for (let i = 0; i < 3; i++) front(x0, x1, 0.1 + ((h - 0.14) * i) / 3, 0.1 + ((h - 0.14) * (i + 1)) / 3, z1 - 0.02);
      else doors(0.1, h - 0.04, z1 - 0.02);
      if (/hob|płyt/i.test(name)) box(x0 + 0.03, x1 - 0.03, h, h + 0.006, z0 + 0.05, z1 - 0.05, 'dark');
      if (/sink|zlew/i.test(name)) { box(x0 + 0.08, x1 - 0.08, h - 0.002, h + 0.001, z0 + 0.1, z1 - 0.1, 'chrome'); cyl(0, z0 + 0.06, 0.018, 0.018, h, h + 0.3, 'chrome'); }
      break;
    }
    case 'wall': box(x0 + 0.003, x1 - 0.003, 0, h, z0, z1 - 0.02); doors(0, h, z1 - 0.02); break;
    case 'worktop': box(x0, x1, Math.max(0, h - 0.04), h, z0, z1, 'wood'); break;
    case 'mirror': box(x0, x1, 0, h, z0, z1, 'chrome'); break;
    case 'radiator': {
      cyl(x0 + 0.02, 0, 0.015, 0.015, 0, h, 'chrome'); cyl(x1 - 0.02, 0, 0.015, 0.015, 0, h, 'chrome');
      for (let y = 0.1; y < h - 0.02; y += 0.06) rail(x0 + 0.02, x1 - 0.02, y, 0, 0.01);
      break;
    }
    case 'bed': {
      box(x0, x1, 0.1, 0.3, z0, z1, 'wood');
      box(x0 + 0.02, x1 - 0.02, 0.3, Math.max(0.5, h), z0 + 0.05, z1 - 0.02, 'mattress');
      box(x0, x1, 0, Math.max(0.9, h + 0.4), z0, z0 + 0.06, 'body');                                    // headboard
      const top = Math.max(0.5, h);
      box(x0 + 0.08, -0.04, top, top + 0.12, z0 + 0.1, z0 + 0.5, 'mattress'); box(0.04, x1 - 0.08, top, top + 0.12, z0 + 0.1, z0 + 0.5, 'mattress');
      break;
    }
    case 'sofa': {
      const seat = Math.min(0.45, h * 0.55), arm = Math.min(0.2, w * 0.12);
      box(x0, x1, 0.05, seat - 0.12, z0, z1, 'fabric');
      box(x0 + arm, x1 - arm, seat - 0.12, seat, z0 + 0.22, z1, 'fabric');                              // cushions
      box(x0, x1, seat - 0.12, h, z0, z0 + 0.22, 'fabric');                                              // back
      box(x0, x0 + arm, seat - 0.12, Math.min(h, seat + 0.2), z0, z1, 'fabric'); box(x1 - arm, x1, seat - 0.12, Math.min(h, seat + 0.2), z0, z1, 'fabric');
      break;
    }
    case 'table': case 'chair': {
      const top = kind === 'chair' ? Math.min(0.46, h) : h, l = 0.035;
      box(x0, x1, top - 0.03, top, z0, z1, kind === 'chair' ? 'fabric' : 'body');
      for (const [x, z] of [[x0 + 0.05, z0 + 0.05], [x1 - 0.05, z0 + 0.05], [x0 + 0.05, z1 - 0.05], [x1 - 0.05, z1 - 0.05]]) box(x - l / 2, x + l / 2, 0, top - 0.03, z - l / 2, z + l / 2, 'dark');
      if (kind === 'chair' && h > top + 0.1) box(x0, x1, top, h, z0, z0 + 0.03, 'fabric');
      break;
    }
  }
  return g;
}

/** Colour, roughness, metalness and opacity of the fixed finishes. */
export const FINISHES: Record<Exclude<Finish, 'body'>, { color: string; roughness: number; metalness: number; opacity?: number }> = {
  ceramic: { color: '#f7f7f5', roughness: 0.12, metalness: 0 }, hollow: { color: '#d9dde0', roughness: 0.2, metalness: 0 }, chrome: { color: '#c9ccd0', roughness: 0.18, metalness: 0.9 },
  glass: { color: '#cfe4ea', roughness: 0.05, metalness: 0, opacity: 0.28 }, dark: { color: '#3a3f44', roughness: 0.6, metalness: 0.1 },
  fabric: { color: '#8f98a3', roughness: 0.95, metalness: 0 }, wood: { color: '#b08a5c', roughness: 0.55, metalness: 0 },
  mattress: { color: '#eef0f2', roughness: 0.9, metalness: 0 },
};
