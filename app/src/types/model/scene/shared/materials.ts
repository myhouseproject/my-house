// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Physically based display materials (E30-F01-S01): MeshStandardMaterial per material id with sRGB colour textures
// from library products (resolved blob URLs, cached and reference counted), per-vertex tile variation, and a
// procedural joint shader (grid / brick) for tiled bands published without pieces. Every texture and material is
// counted so tests can prove nothing leaks.
import * as THREE from 'three';
import type { MaterialDef } from './adapter';

export interface MaterialStats { materialsCreated: number; materialsDisposed: number; texturesCreated: number; texturesDisposed: number; texturesLoaded: number; texturesFailed: number }
export type Resolve = (blobPath: string) => string | null;

/** A material needs the rich (uv + colour) geometry path: textured, tiled or procedural joints. */
export const isRichMaterial = (d: MaterialDef | undefined) => !!d && (!!d.map || !!d.tile || !!d.pattern || !!d.procedural);

const hexToVec = (hex: string) => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };   // linear (ColorManagement)

interface TexEntry { tex: THREE.Texture; refs: number; loaded: boolean }

export class MaterialFactory {
  readonly stats: MaterialStats = { materialsCreated: 0, materialsDisposed: 0, texturesCreated: 0, texturesDisposed: 0, texturesLoaded: 0, texturesFailed: 0 };
  private textures = new Map<string, TexEntry>();
  private loader = new THREE.TextureLoader();
  private pending = new Set<Promise<void>>();
  constructor(private opts: { clippingPlanes?: THREE.Plane[]; resolve?: Resolve; onChange?: () => void; anisotropy?: number } = {}) {}

  setResolve(r: Resolve | undefined) { this.opts.resolve = r; }

  /** New material for a definition (caller owns it; release with `release`). */
  create(d: MaterialDef, extra: { vertexColors?: boolean } = {}): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, clippingPlanes: this.opts.clippingPlanes ?? [], clipShadows: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.stats.materialsCreated++;
    this.apply(mat, d, extra);
    return mat;
  }

  /** (Re)apply a definition to a material (colour, roughness, texture, pattern). */
  apply(mat: THREE.MeshStandardMaterial, d: MaterialDef, extra: { vertexColors?: boolean; opacity?: number } = {}) {
    mat.color.set(d.color); mat.roughness = d.roughness; mat.metalness = d.metalness ?? 0;
    const opacity = extra.opacity ?? d.opacity;
    const transparent = opacity < 1;
    if (mat.transparent !== transparent) mat.needsUpdate = true;
    mat.transparent = transparent; mat.opacity = opacity; mat.depthWrite = !transparent;
    const vc = !!extra.vertexColors;
    if (mat.vertexColors !== vc) { mat.vertexColors = vc; mat.needsUpdate = true; }
    const url = d.map ? this.opts.resolve?.(d.map) ?? null : null;
    const prev = mat.userData.mapUrl as string | undefined;
    if ((url ?? undefined) !== prev) {
      if (prev) this.releaseTexture(prev);
      mat.map = url ? this.texture(url) : null;
      if (url) mat.color.set('#ffffff');                       // the texture carries the colour
      mat.userData.mapUrl = url ?? undefined;
      mat.needsUpdate = true;
    } else if (url) mat.color.set('#ffffff');
    mat.emissive.set(d.emissive ?? '#000000'); mat.emissiveIntensity = d.emissive ? d.emissiveIntensity ?? 1 : 0;
    const key = (d.pattern && d.tile) || d.procedural ? JSON.stringify([d.pattern && d.tile ? [d.pattern, d.tile, d.joint, d.variation] : null, d.procedural ?? null]) : '';
    if (key !== (mat.userData.patternKey ?? '')) {
      mat.userData.patternKey = key;
      if (key) patchSurface(mat, d); else { mat.onBeforeCompile = () => undefined; mat.customProgramCacheKey = () => 'std'; }
      mat.needsUpdate = true;
    }
  }

  release(mat: THREE.Material) {
    const url = mat.userData.mapUrl as string | undefined;
    if (url) this.releaseTexture(url);
    mat.dispose(); this.stats.materialsDisposed++;
  }

  private texture(url: string): THREE.Texture {
    const have = this.textures.get(url);
    if (have) { have.refs++; return have.tex; }
    const entry: TexEntry = { tex: new THREE.Texture(), refs: 1, loaded: false };
    const t = entry.tex;
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.opts.anisotropy ?? 4;
    this.textures.set(url, entry); this.stats.texturesCreated++;
    const p = new Promise<void>(resolve => {
      this.loader.load(url, img => {
        if (this.textures.get(url) !== entry) { img.dispose(); resolve(); return; }
        t.image = img.image; t.needsUpdate = true; entry.loaded = true; this.stats.texturesLoaded++;
        img.dispose();
        this.opts.onChange?.(); resolve();
      }, undefined, () => { this.stats.texturesFailed++; resolve(); });
    });
    this.pending.add(p); void p.then(() => this.pending.delete(p));
    return t;
  }
  private releaseTexture(url: string) {
    const e = this.textures.get(url); if (!e) return;
    if (--e.refs <= 0) { e.tex.dispose(); this.textures.delete(url); this.stats.texturesDisposed++; }
  }
  /** Resolves when every texture requested so far has loaded or failed (renders, screenshots). */
  async ready() { while (this.pending.size) await Promise.all([...this.pending]); }
  get liveTextures() { return this.textures.size; }

  dispose() { for (const e of this.textures.values()) { e.tex.dispose(); this.stats.texturesDisposed++; } this.textures.clear(); }
}

/** Procedural surface shader on MeshStandardMaterial: joints for a tiled band without pieces (grid / brick bond in
 *  local metres, attribute `aLocal`, rotated and offset from the band origin, seeded per-tile brightness), and/or a
 *  procedural texture – plaster (soft cloud), microcement (trowel clouds), stone (veins), carpet (fine pile), linen
 *  (wallpaper weave), wood (grain along the board, from the per-board UVs). Antialiased with fwidth. */
function patchSurface(mat: THREE.MeshStandardMaterial, d: MaterialDef) {
  const p = d.pattern && d.tile ? d.pattern : null, tile = d.tile ?? [1, 1], j = d.joint ?? { width: 0.002, color: '#cccccc' };
  const pr = d.procedural ?? null;
  const PK: Record<string, number> = { plaster: 1, microcement: 2, stone: 3, carpet: 4, linen: 5, wood: 6 };
  const uniforms = {
    uTile: { value: new THREE.Vector2(tile[0], tile[1]) }, uJoint: { value: j.width }, uJointColor: { value: hexToVec(j.color) },
    uOffset: { value: p?.kind === 'brick' ? p.offset : 0 }, uRot: { value: ((p?.rotationDeg ?? 0) * Math.PI) / 180 }, uOrigin: { value: new THREE.Vector2(p?.origin[0] ?? 0, p?.origin[1] ?? 0) },
    uVar: { value: d.variation ?? 0.05 }, uPattern: { value: p ? 1 : 0 },
    uProc: { value: pr ? PK[pr.kind] ?? 0 : 0 }, uScale: { value: pr?.scale ?? 1 }, uContrast: { value: pr?.contrast ?? 0 },
  };
  mat.customProgramCacheKey = () => 'mh-surface';
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLocal;\nvarying vec2 vLocal;\nvarying vec2 vTileUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = aLocal;\nvTileUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vLocal; varying vec2 vTileUv;
uniform vec2 uTile; uniform float uJoint; uniform vec3 uJointColor; uniform float uOffset; uniform float uRot; uniform vec2 uOrigin; uniform float uVar;
uniform float uPattern; uniform float uProc; uniform float uScale; uniform float uContrast;
float mhHash(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
float mhNoise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mhHash(i), mhHash(i + vec2(1.0, 0.0)), f.x), mix(mhHash(i + vec2(0.0, 1.0)), mhHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float mhFbm(vec2 x) { float v = 0.0, a = 0.5; for (int k = 0; k < 5; k++) { v += a * mhNoise(x); x = x * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return v; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
if (uProc > 0.5) {
  vec2 q = vLocal * uScale; float t = 0.0;
  if (uProc < 1.5) t = mhFbm(q) - 0.5;                                                   // plaster
  else if (uProc < 2.5) t = (mhFbm(q) - 0.5) + 0.6 * (mhFbm(q * 3.7 + 5.0) - 0.5);       // microcement
  else if (uProc < 3.5) { float v = abs(sin((q.x + q.y * 0.4 + mhFbm(q * 1.5) * 3.0) * 3.1)); t = (mhFbm(q * 2.0) - 0.5) * 0.6 - smoothstep(0.93, 1.0, 1.0 - v) * 1.4; }  // stone veins
  else if (uProc < 4.5) t = (mhHash(floor(vLocal * uScale)) - 0.5) + 0.5 * (mhFbm(vLocal * 8.0) - 0.5);  // carpet pile
  else if (uProc < 5.5) t = 0.5 * (sin(vLocal.x * uScale * 6.283) * sin(vLocal.y * uScale * 6.283)) + (mhNoise(vLocal * uScale) - 0.5);  // linen
  else { vec2 g = uScale > 0.0 ? vTileUv : vTileUv.yx; t = (mhFbm(vec2(g.x * 2.5, g.y * 9.0)) - 0.5) + 0.3 * sin((g.y + (mhFbm(vec2(g.x * 3.0, g.y * 2.0)) - 0.5) * 0.25) * 56.0); }  // wood grain
  diffuseColor.rgb *= 1.0 + t * 2.0 * uContrast;
}
if (uPattern > 0.5) {
  vec2 q = vLocal - uOrigin; float cr = cos(uRot), sr = sin(uRot);
  q = vec2(cr * q.x + sr * q.y, -sr * q.x + cr * q.y);
  vec2 pitch = uTile + vec2(uJoint);
  float row = floor(q.y / pitch.y);
  q.x += fract(row * uOffset) * pitch.x;
  vec2 cell = floor(q / pitch), f = q - cell * pitch;
  vec2 w = max(fwidth(q), vec2(1e-5));
  // round 9: 2 mm joints were thinner than a pixel and light grey on light tiles – the tiles read as plain wall. A joint
  // is drawn at least ~1 px wide, and a joint colour too close to the tile is darkened so the grid shows.
  vec2 jw = max(vec2(uJoint), w * 1.1), edge = pitch - jw;
  vec2 inside = smoothstep(vec2(0.0), w * 0.5, f) * (1.0 - smoothstep(edge - w * 0.5, edge, f));
  float tileMask = inside.x * inside.y;
  float v = 1.0 + (mhHash(cell) - 0.5) * 2.0 * uVar;
  vec3 jc = abs(dot(uJointColor - diffuseColor.rgb, vec3(0.299, 0.587, 0.114))) < 0.12 ? diffuseColor.rgb * 0.6 : uJointColor;
  diffuseColor.rgb = mix(jc, diffuseColor.rgb * v, tileMask);
}`);
  };
}
