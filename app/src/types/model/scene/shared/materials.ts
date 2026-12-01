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
export const isRichMaterial = (d: MaterialDef | undefined) => !!d && (!!d.map || !!d.tile || !!d.pattern);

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
    const key = d.pattern && d.tile ? JSON.stringify([d.pattern, d.tile, d.joint, d.variation]) : '';
    if (key !== (mat.userData.patternKey ?? '')) {
      mat.userData.patternKey = key;
      if (key) patchPattern(mat, d); else { mat.onBeforeCompile = () => undefined; mat.customProgramCacheKey = () => 'std'; }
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

/** Procedural joints for a tiled band without pieces: grid or brick bond in local metres (attribute `aLocal`),
 *  rotated and offset from the band origin, seeded per-tile brightness variation; antialiased with fwidth. */
function patchPattern(mat: THREE.MeshStandardMaterial, d: MaterialDef) {
  const p = d.pattern!, tile = d.tile!, j = d.joint ?? { width: 0.002, color: '#cccccc' };
  const uniforms = {
    uTile: { value: new THREE.Vector2(tile[0], tile[1]) }, uJoint: { value: j.width }, uJointColor: { value: hexToVec(j.color) },
    uOffset: { value: p.kind === 'brick' ? p.offset : 0 }, uRot: { value: (p.rotationDeg * Math.PI) / 180 }, uOrigin: { value: new THREE.Vector2(p.origin[0], p.origin[1]) },
    uVar: { value: d.variation ?? 0.05 },
  };
  mat.customProgramCacheKey = () => 'mh-pattern';
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLocal;\nvarying vec2 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = aLocal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vLocal;
uniform vec2 uTile; uniform float uJoint; uniform vec3 uJointColor; uniform float uOffset; uniform float uRot; uniform vec2 uOrigin; uniform float uVar;
float mhHash(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 q = vLocal - uOrigin; float cr = cos(uRot), sr = sin(uRot);
  q = vec2(cr * q.x + sr * q.y, -sr * q.x + cr * q.y);
  vec2 pitch = uTile + vec2(uJoint);
  float row = floor(q.y / pitch.y);
  q.x += fract(row * uOffset) * pitch.x;
  vec2 cell = floor(q / pitch), f = q - cell * pitch;
  vec2 w = max(fwidth(q), vec2(1e-5));
  vec2 inside = smoothstep(vec2(0.0), w, f) * (1.0 - smoothstep(uTile - w, uTile, f));
  float tileMask = inside.x * inside.y;
  float v = 1.0 + (mhHash(cell) - 0.5) * 2.0 * uVar;
  diffuseColor.rgb = mix(uJointColor, diffuseColor.rgb * v, tileMask);
}`);
  };
}
