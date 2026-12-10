// Site context commands. Every write goes through these (undo/redo, history). Import commands receive the
// connector's result (already fetched by the editor through the external sources port) plus its SourceStamp, so
// the snapshot in the project says where it came from and when (Authoring modes rule 2).
import { z } from 'zod';
import { defineCommand, withPart, type Parts } from '../../sdk';
import { GridCrsSchema, SourceStamp } from '../../contracts/site';
import { sitePart } from './compute';
import { ringArea } from './area';
import { FeaturePart, MAX_PADS, PadPart, GARDEN, GARDEN_KINDS, gardenKindOf, GeoPart, LayerPart, ParcelPart, SITE, SetbackPart, TerrainPart, ZoningPart, nextId, type SitePart } from './model';

const put = (parts: Readonly<Parts>, p: SitePart) => withPart(parts, SITE, p);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ring = (r: [number, number][]) => r.map(([x, y]) => [r3(x), r3(y)] as [number, number]);
const ok = (parts: Readonly<Parts>) => sitePart(parts);
const STAMP = { connector: 'gugik.uldk', source: 'Geoportal – ULDK', at: '2026-12-01T10:00:00Z', policy: 'import' as const, attribution: 'Źródło: Geoportal.gov.pl (GUGiK)' };
const SQUARE: [number, number][] = [[500000, 459300], [500040, 459300], [500040, 459335], [500000, 459335]];

// ---------- placement ----------
export const setGeo = defineCommand<z.infer<typeof GeoPart>>({
  type: 'site.setGeo', schema: GeoPart,
  update: (_c, parts, g) => put(parts, { ...ok(parts), geo: { crs: g.crs, origin: { e: r3(g.origin.e), n: r3(g.origin.n), h: r3(g.origin.h) }, rotationDeg: r3(((g.rotationDeg % 360) + 360) % 360), ...(g.source ? { source: g.source } : {}) } }),
  describe: (g, l) => (l === 'pl' ? `Położenie budynku: ${g.crs} E ${g.origin.e.toFixed(2)} N ${g.origin.n.toFixed(2)}, obrót ${g.rotationDeg.toFixed(1)}°` : `Placement ${g.crs} ${g.origin.e.toFixed(2)}/${g.origin.n.toFixed(2)}, ${g.rotationDeg.toFixed(1)}°`),
  examples: () => [{ crs: 'EPSG:2180', origin: { e: 500010, n: 459320, h: 120 }, rotationDeg: 90, source: 'ręcznie' }],
  fuzz: (_p, r) => [{ crs: 'EPSG:2180', origin: { e: 500000 + r.int(0, 40), n: 459300 + r.int(0, 35), h: 100 + r.int(0, 50) }, rotationDeg: r.int(0, 359) }],
});

export const nudgeGeo = defineCommand<{ de?: number; dn?: number; dRot?: number; dh?: number }>({
  type: 'site.nudgeGeo',
  schema: z.object({ de: z.number().finite().min(-1000).max(1000).optional(), dn: z.number().finite().min(-1000).max(1000).optional(), dRot: z.number().finite().min(-360).max(360).optional(), dh: z.number().finite().min(-100).max(100).optional() }),
  update: (_c, parts, d) => {
    const p = ok(parts);
    if (!p.geo) throw new Error('Najpierw osadź budynek na mapie');
    const g = p.geo;
    return put(parts, { ...p, geo: { ...g, origin: { e: r3(g.origin.e + (d.de ?? 0)), n: r3(g.origin.n + (d.dn ?? 0)), h: r3(g.origin.h + (d.dh ?? 0)) }, rotationDeg: r3((((g.rotationDeg + (d.dRot ?? 0)) % 360) + 360) % 360) } });
  },
  // dRot turns the stored bearing only: with a floor plan connected the plan's north arrow decides the bearing in force
  // (./north followPlanNorth) – turn the building with the plan north (the site editor writes both)
  describe: { pl: 'Przesunięcie budynku na działce (obrót: północ rzutu)', en: 'Move the building on the plot (turning: the plan north)' },
  examples: () => [{ de: 0.5, dn: -0.2 }],
  fuzz: (p, r) => (sitePart(p).geo ? [{ de: r.int(-3, 3), dn: r.int(-3, 3), dRot: r.int(-15, 15) }] : []),
});

export const clearGeo = defineCommand<Record<string, never>>({
  type: 'site.clearGeo', schema: z.object({}).strict(),
  update: (_c, parts) => put(parts, { ...ok(parts), geo: null }),
  describe: { pl: 'Usunięcie osadzenia na mapie (czysty arkusz)', en: 'Remove the placement on the map' },
  examples: () => [{}],
});

// ---------- parcels ----------
const ParcelIn = ParcelPart.extend({ status: ParcelPart.shape.status.optional(), role: ParcelPart.shape.role.optional() });
export const importParcels = defineCommand<{ parcels: z.infer<typeof ParcelIn>[]; source?: z.infer<typeof SourceStamp>; replace?: boolean }>({
  type: 'site.importParcels', schema: z.object({ parcels: z.array(ParcelIn).min(1).max(50), source: SourceStamp.optional(), replace: z.boolean().optional() }),
  update: (_c, parts, a) => {
    const p = ok(parts);
    const incoming = a.parcels.map(x => ParcelPart.parse({ ...x, outline: ring(x.outline), ...(x.holes ? { holes: x.holes.map(ring) } : {}), ...(a.source && !x.source ? { source: a.source } : {}) }));
    const keep = a.replace ? [] : p.parcels.filter(x => !incoming.some(y => y.id === x.id));
    const ids = new Set([...keep, ...incoming].map(x => x.id));
    return put(parts, { ...p, parcels: [...keep, ...incoming], setbacks: p.setbacks.filter(s => ids.has(s.parcel)) });
  },
  describe: (a, l) => (l === 'pl' ? `Działki z ${a.source?.source ?? 'źródła'}: ${a.parcels.map(x => x.number ?? x.id).join(', ')}` : `Parcels imported: ${a.parcels.length}`),
  examples: () => [{ parcels: [{ id: '000000_0.0000.1', crs: 'EPSG:2180', outline: SQUARE, number: '1' }], source: STAMP }],
  fuzz: (_p, r) => [{ parcels: [{ id: `000000_0.0000.${r.int(1, 4)}`, crs: 'EPSG:2180', outline: SQUARE.map(([x, y]) => [x + r.int(-2, 2), y + r.int(-2, 2)] as [number, number]), role: r.pick(['own', 'neighbour'] as const) }], source: STAMP }],
});

export const drawParcel = defineCommand<{ id?: string; crs: z.infer<typeof GridCrsSchema>; outline: [number, number][]; number?: string }>({
  type: 'site.drawParcel', schema: z.object({ id: z.string().regex(/^[A-Za-z0-9_.\-/ ]+$/).max(80).optional(), crs: GridCrsSchema, outline: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(3).max(500), number: z.string().max(40).optional() }),
  update: (c, parts, a) => {
    const p = ok(parts), id = a.id ?? nextId('dz', p.parcels);   // the editor passes newParcelId(); no id = an older history
    const parcel = ParcelPart.parse({ id, crs: a.crs, outline: ring(a.outline), ...(a.number ? { number: a.number } : {}), role: 'own', status: 'to_verify', source: { connector: 'drawn', source: 'drawn outline', at: c.at, policy: 'drawn' } });
    return put(parts, { ...p, parcels: [...p.parcels.filter(x => x.id !== id), parcel] });
  },
  describe: { pl: 'Obrys działki (ręcznie)', en: 'Parcel outline (drawn)' },
  examples: () => [{ crs: 'EPSG:2180', outline: SQUARE, number: '7/2' }],
});

export const removeParcel = defineCommand<{ id: string }>({
  type: 'site.removeParcel', schema: z.object({ id: z.string() }),
  update: (_c, parts, { id }) => { const p = ok(parts); if (!p.parcels.some(x => x.id === id)) throw new Error(`Nie ma działki ${id}`); return put(parts, { ...p, parcels: p.parcels.filter(x => x.id !== id), setbacks: p.setbacks.filter(s => s.parcel !== id) }); },
  describe: (a, l) => (l === 'pl' ? `Usunięcie działki ${a.id}` : `Remove parcel ${a.id}`),
  examples: parts => ok(parts).parcels.slice(0, 1).map(x => ({ id: x.id })),
  fuzz: parts => ok(parts).parcels.slice(0, 1).map(x => ({ id: x.id })),
});

export const setParcelRole = defineCommand<{ id: string; role: 'own' | 'neighbour' }>({
  type: 'site.setParcelRole', schema: z.object({ id: z.string(), role: z.enum(['own', 'neighbour']) }),
  update: (_c, parts, a) => { const p = ok(parts); if (!p.parcels.some(x => x.id === a.id)) throw new Error(`Nie ma działki ${a.id}`); return put(parts, { ...p, parcels: p.parcels.map(x => (x.id === a.id ? { ...x, role: a.role } : x)) }); },
  describe: (a, l) => (l === 'pl' ? `Działka ${a.id}: ${a.role === 'own' ? 'inwestora' : 'sąsiednia'}` : `Parcel ${a.id}: ${a.role}`),
  examples: parts => ok(parts).parcels.slice(0, 1).map(x => ({ id: x.id, role: 'neighbour' as const })),
  fuzz: (parts, r) => ok(parts).parcels.slice(0, 1).map(x => ({ id: x.id, role: r.pick(['own', 'neighbour'] as const) })),
});

export const setEdgeRole = defineCommand<{ parcel: string; edge: number; role: 'neighbour' | 'road' }>({
  type: 'site.setEdgeRole', schema: z.object({ parcel: z.string(), edge: z.number().int().min(0), role: z.enum(['neighbour', 'road']) }),
  update: (_c, parts, a) => {
    const p = ok(parts), par = p.parcels.find(x => x.id === a.parcel);
    if (!par) throw new Error(`No plot ${a.parcel}`);
    if (a.edge >= par.outline.length) throw new Error('Side number outside the plot outline');
    const roles = Array.from({ length: par.outline.length }, (_, i) => par.edgeRoles?.[i] ?? null);
    roles[a.edge] = a.role === 'neighbour' ? null : a.role;
    const { edgeRoles: _r, ...rest } = par;
    return put(parts, { ...p, parcels: p.parcels.map(x => (x.id === a.parcel ? (roles.some(Boolean) ? { ...rest, edgeRoles: roles } : rest) : x)) });
  },
  describe: (a, l) => (l === 'pl' ? `Bok ${a.edge + 1} działki: ${a.role === 'road' ? 'droga' : 'działka budowlana sąsiada'}` : `Plot side ${a.edge + 1}: ${a.role === 'road' ? 'road' : 'neighbouring building plot'}`),
  examples: parts => ok(parts).parcels.slice(0, 1).map(x => ({ parcel: x.id, edge: 0, role: 'road' as const })),
  fuzz: (parts, r) => ok(parts).parcels.slice(0, 1).map(x => ({ parcel: x.id, edge: r.int(0, x.outline.length - 1), role: r.pick(['neighbour', 'road'] as const) })),
});

// ---------- terrain ----------
export const setTerrain = defineCommand<{ terrain: z.infer<typeof TerrainPart> | null }>({
  type: 'site.setTerrain', schema: z.object({ terrain: TerrainPart.nullable() }) as unknown as z.ZodType<{ terrain: z.infer<typeof TerrainPart> | null }>,
  update: (_c, parts, a) => put(parts, { ...ok(parts), terrain: a.terrain ? { ...a.terrain, origin: [r3(a.terrain.origin[0]), r3(a.terrain.origin[1])], h: a.terrain.h.map(v => (v === null ? null : r3(v))) } : null }),
  describe: (a, l) => (a.terrain ? (l === 'pl' ? `Teren: siatka ${a.terrain.cols}×${a.terrain.rows}, krok ${a.terrain.step_m} m${a.terrain.source ? ` (${a.terrain.source.source})` : ''}` : `Terrain grid ${a.terrain.cols}×${a.terrain.rows}`) : (l === 'pl' ? 'Usunięcie terenu' : 'Remove terrain')),
  examples: () => [{ terrain: { crs: 'EPSG:2180', origin: [499980, 459360], step_m: 20, cols: 4, rows: 4, h: Array.from({ length: 16 }, (_, i) => 120 + (i % 4) * 0.3 - Math.floor(i / 4) * 0.2), kind: 'dtm', status: 'measured', source: { ...STAMP, connector: 'gugik.nmt', source: 'Geoportal – NMT' } } }],
  fuzz: (_p, r) => [{ terrain: r.bool(0.15) ? null : { crs: 'EPSG:2180', origin: [499980, 459360], step_m: 10 * r.int(1, 3), cols: 3, rows: 3, h: Array.from({ length: 9 }, () => 120 + r.int(-20, 20) / 10), kind: 'dtm', status: 'measured' } }],
});

// ---------- features ----------
const FeatureIn = FeaturePart.extend({ status: FeaturePart.shape.status.optional(), attrs: FeaturePart.shape.attrs.optional() });
export const importFeatures = defineCommand<{ features: z.infer<typeof FeatureIn>[]; source?: z.infer<typeof SourceStamp>; replaceFrom?: string }>({
  type: 'site.importFeatures', schema: z.object({ features: z.array(FeatureIn).max(3000), source: SourceStamp.optional(), replaceFrom: z.string().max(80).optional() }),
  update: (_c, parts, a) => {
    const p = ok(parts);
    const keep = p.features.filter(f => !(a.replaceFrom && f.source?.connector === a.replaceFrom) && !a.features.some(n => n.id === f.id));
    const incoming = a.features.map(f => FeaturePart.parse({ ...f, ...(a.source && !f.source ? { source: a.source } : {}) }));
    if (keep.length + incoming.length > 5000) throw new Error('Za dużo obiektów otoczenia (limit 5000) – zmniejsz obszar');
    return put(parts, { ...p, features: [...keep, ...incoming] });
  },
  describe: (a, l) => (l === 'pl' ? `Obiekty otoczenia z ${a.source?.source ?? 'źródła'}: ${a.features.length}` : `Context features imported: ${a.features.length}`),
  examples: () => [{ features: [{ id: 'osm-w1', kind: 'building', crs: 'EPSG:2180', geometry: { type: 'polygon', coords: [[500050, 459300], [500060, 459300], [500060, 459310], [500050, 459310]] }, height_m: 7.5 }, { id: 'osm-n2', kind: 'tree', crs: 'EPSG:2180', geometry: { type: 'point', coords: [500020, 459340] }, height_m: 12 }], source: { ...STAMP, connector: 'osm.overpass', source: 'OpenStreetMap', attribution: '© OpenStreetMap contributors', licence: 'ODbL' }, replaceFrom: 'osm.overpass' }],
  fuzz: (_p, r) => [{ features: [{ id: `f${r.int(1, 6)}`, kind: r.pick(['building', 'tree', 'road'] as const), crs: 'EPSG:2180', geometry: { type: 'point', coords: [500000 + r.int(0, 80), 459300 + r.int(0, 80)] }, ...(r.bool() ? { height_m: r.int(3, 20) } : {}) }] }],
});

export const removeFeatures = defineCommand<{ ids?: string[]; connector?: string }>({
  type: 'site.removeFeatures', schema: z.object({ ids: z.array(z.string()).max(5000).optional(), connector: z.string().optional() }),
  update: (_c, parts, a) => { const p = ok(parts); return put(parts, { ...p, features: p.features.filter(f => !(a.ids?.includes(f.id) || (a.connector && f.source?.connector === a.connector))) }); },
  describe: { pl: 'Usunięcie obiektów otoczenia', en: 'Remove context features' },
  examples: parts => [{ ids: ok(parts).features.slice(0, 1).map(f => f.id) }],
  fuzz: parts => [{ ids: ok(parts).features.slice(0, 1).map(f => f.id) }],
});

export const setFeatureHeight = defineCommand<{ id: string; height_m: number | null }>({
  type: 'site.setFeatureHeight', schema: z.object({ id: z.string(), height_m: z.number().min(0).max(300).nullable() }),
  update: (_c, parts, a) => {
    const p = ok(parts);
    if (!p.features.some(f => f.id === a.id)) throw new Error(`Nie ma obiektu ${a.id}`);
    return put(parts, { ...p, features: p.features.map(f => { if (f.id !== a.id) return f; const { height_m: _h, ...rest } = f; return a.height_m === null ? rest : { ...rest, height_m: r3(a.height_m), status: 'measured' as const }; }) });
  },
  describe: (a, l) => (l === 'pl' ? `Wysokość ${a.id}: ${a.height_m ?? '—'} m` : `Height ${a.id}: ${a.height_m ?? '—'} m`),
  examples: parts => ok(parts).features.slice(0, 1).map(f => ({ id: f.id, height_m: 9 })),
  fuzz: (parts, r) => ok(parts).features.slice(0, 1).map(f => ({ id: f.id, height_m: r.bool(0.2) ? null : r.int(2, 30) })),
});

// ---------- garden (Land decision 2) ----------
const GardenKindSchema = z.enum(GARDEN_KINDS as [keyof typeof GARDEN, ...(keyof typeof GARDEN)[]]);
const XY = z.tuple([z.number().finite(), z.number().finite()]);
export const drawGarden = defineCommand<{ surface: keyof typeof GARDEN; crs: z.infer<typeof GridCrsSchema>; coords: [number, number][]; name?: string }>({
  type: 'site.drawGarden', schema: z.object({ surface: GardenKindSchema, crs: GridCrsSchema, coords: z.array(XY).min(1).max(500), name: z.string().max(200).optional() }),
  update: (c, parts, a) => {
    const p = ok(parts), g = GARDEN[a.surface];
    const need = g.geom === 'polygon' ? 3 : g.geom === 'line' ? 2 : 1;
    if (a.coords.length < need) throw new Error(`${g.label}: ${need} points needed`);
    if (g.geom === 'polygon' && ringArea(a.coords) < 0.01) throw new Error(`${g.label}: the outline has no area`);
    if (g.geom === 'line' && a.coords.every(q => q[0] === a.coords[0][0] && q[1] === a.coords[0][1])) throw new Error(`${g.label}: the line has no length`);
    const pts = ring(a.coords);
    const geometry = g.geom === 'point' ? { type: 'point' as const, coords: pts[0] } : { type: g.geom, coords: pts };
    const f = FeaturePart.parse({ id: nextId(a.surface, p.features), kind: g.kind, crs: a.crs, geometry, name: a.name ?? g.label, attrs: { surface: a.surface },
      source: { connector: 'drawn', source: 'Drawn by hand', at: c.at, policy: 'drawn' }, status: 'project' });
    return put(parts, { ...p, features: [...p.features, f] });
  },
  describe: (a, l) => (l === 'pl' ? `Ogród: ${a.surface}` : `${GARDEN[a.surface].label} drawn`),
  examples: () => [{ surface: 'lawn', crs: 'EPSG:2180', coords: [[500005, 459305], [500020, 459305], [500020, 459320], [500005, 459320]] }, { surface: 'fence', crs: 'EPSG:2180', coords: [[500000, 459300], [500040, 459300]] }, { surface: 'tree', crs: 'EPSG:2180', coords: [[500030, 459330]] }],
  fuzz: (_p, r) => [{ surface: r.pick(GARDEN_KINDS), crs: 'EPSG:2180', coords: [[500000 + r.int(0, 20), 459300 + r.int(0, 20)], [500025 + r.int(0, 10), 459300 + r.int(0, 10)], [500030, 459330 + r.int(0, 5)]] }],
});
export const setGardenKind = defineCommand<{ id: string; surface: keyof typeof GARDEN }>({
  type: 'site.setGardenKind', schema: z.object({ id: z.string(), surface: GardenKindSchema }),
  update: (_c, parts, a) => {
    const p = ok(parts), g = GARDEN[a.surface], f = p.features.find(x => x.id === a.id);
    if (!f) throw new Error(`Nie ma obiektu ${a.id}`);
    const was = gardenKindOf(f);
    if (!was) throw new Error(`${a.id} is not part of the garden`);
    if ((f.geometry.type === 'point') !== (g.geom === 'point') || (f.geometry.type === 'line') !== (g.geom === 'line')) throw new Error(`${g.label} needs a ${g.geom}`);
    return put(parts, { ...p, features: p.features.map(x => (x.id === a.id ? { ...x, kind: g.kind, name: !x.name || x.name === GARDEN[was].label ? g.label : x.name, attrs: { ...x.attrs, surface: a.surface } } : x)) });
  },
  describe: (a, l) => (l === 'pl' ? `Rodzaj: ${a.surface}` : `Now a ${GARDEN[a.surface].label.toLowerCase()}`),
  examples: parts => ok(parts).features.filter(f => f.geometry.type === 'polygon' && gardenKindOf(f)).slice(0, 1).map(f => ({ id: f.id, surface: 'terrace' as const })),
  fuzz: parts => ok(parts).features.filter(f => f.geometry.type === 'polygon' && gardenKindOf(f)).slice(0, 1).map(f => ({ id: f.id, surface: 'lawn' as const })),
});

// ---------- level areas (Land decision 3) ----------
export const setPad = defineCommand<{ id?: string; on: string; z_mm: number; margin_mm?: number; slope?: number }>({
  type: 'site.setPad', schema: PadPart.extend({ id: PadPart.shape.id.optional(), margin_mm: z.number().min(0).max(20000).optional(), slope: z.number().min(0.1).max(3).optional() }) as unknown as z.ZodType<{ id?: string; on: string; z_mm: number; margin_mm?: number; slope?: number }>,
  update: (_c, parts, a) => {
    const p = ok(parts), pads = p.pads ?? [];
    // the Terrain item cannot see the Garden's surfaces: a pad on an unknown surface simply has no ring to level
    if (a.on.startsWith('feature:') && p.features.length && !p.features.some(f => f.id === a.on.slice(8) && f.geometry.type === 'polygon')) throw new Error(`No surface ${a.on.slice(8)} to level`);
    const prev = pads.find(d => (a.id ? d.id === a.id : d.on === a.on));
    if (!prev && pads.length >= MAX_PADS) throw new Error(`At most ${MAX_PADS} level areas`);
    const pad = PadPart.parse({ id: prev?.id ?? a.id ?? nextId('pad', pads), on: a.on, z_mm: Math.round(a.z_mm), margin_mm: a.margin_mm ?? prev?.margin_mm ?? (a.on === 'building' ? 1000 : 0), slope: a.slope ?? prev?.slope ?? 0.5 });
    return put(parts, { ...p, pads: prev ? pads.map(d => (d === prev ? pad : d)) : [...pads, pad] });
  },
  describe: (a, l) => (l === 'pl' ? 'Wyrównanie terenu' : `Level the ground ${a.on === 'building' ? 'under the house' : 'under the surface'} at ${(a.z_mm / 1000).toFixed(2)} m`),
  examples: () => [{ on: 'building', z_mm: -300 }],
  fuzz: (_p, r) => [{ on: 'building', z_mm: -r.int(0, 800), ...(r.bool() ? { margin_mm: r.int(0, 3000) } : {}) }],
});
export const removePad = defineCommand<{ id: string }>({
  type: 'site.removePad', schema: z.object({ id: z.string() }),
  update: (_c, parts, a) => { const p = ok(parts), pads = (p.pads ?? []).filter(d => d.id !== a.id); const { pads: _x, ...rest } = p; return put(parts, pads.length ? { ...rest, pads } : rest as SitePart); },
  describe: { pl: 'Usunięcie wyrównania terenu', en: 'Remove a level area' },
  examples: parts => (ok(parts).pads ?? []).slice(0, 1).map(d => ({ id: d.id })),
  fuzz: parts => (ok(parts).pads ?? []).slice(0, 1).map(d => ({ id: d.id })),
});

// ---------- plot balance limits (Land decision 4) ----------
export const setLimits = defineCommand<{ builtUpMax_pct?: number | null; greenMin_pct?: number | null }>({
  type: 'site.setLimits', schema: z.object({ builtUpMax_pct: z.number().min(0).max(100).nullable().optional(), greenMin_pct: z.number().min(0).max(100).nullable().optional() }),
  update: (_c, parts, a) => {
    const p = ok(parts), l: { builtUpMax_pct?: number; greenMin_pct?: number } = { ...p.limits };
    for (const k of ['builtUpMax_pct', 'greenMin_pct'] as const) if (a[k] === null) delete l[k]; else if (a[k] !== undefined) l[k] = Math.round(a[k]! * 10) / 10;
    const { limits: _old, ...rest } = p;
    return put(parts, Object.keys(l).length ? { ...rest, limits: l } : rest as SitePart);
  },
  describe: (a, l) => (l === 'pl' ? 'Wskaźniki z planu miejscowego' : `Local plan limits${a.builtUpMax_pct != null ? `: built-up ≤ ${a.builtUpMax_pct}%` : ''}${a.greenMin_pct != null ? `, green ≥ ${a.greenMin_pct}%` : ''}`),
  examples: () => [{ builtUpMax_pct: 30, greenMin_pct: 50 }],
  fuzz: (_p, r) => [{ builtUpMax_pct: r.bool(0.2) ? null : r.int(10, 60), greenMin_pct: r.int(20, 70) }],
});

// ---------- layers ----------
export const addLayer = defineCommand<z.infer<typeof LayerPart>>({
  type: 'site.addLayer', schema: LayerPart as unknown as z.ZodType<z.infer<typeof LayerPart>>,
  update: (_c, parts, l) => { const p = ok(parts); return put(parts, { ...p, layers: [...p.layers.filter(x => x.id !== l.id), LayerPart.parse(l)] }); },
  describe: (l, loc) => (loc === 'pl' ? `Warstwa podkładu: ${l.title}` : `Background layer: ${l.title}`),
  examples: () => [{ id: 'orto', title: 'Ortofotomapa', kind: 'raster', sourceId: 'gugik-orto-1', connector: 'gugik.orto', layer: 'standard', policy: 'live', visible: true, opacity: 1, attribution: 'Źródło: Geoportal.gov.pl (GUGiK)' }],
  fuzz: (_p, r) => [{ id: `L${r.int(1, 4)}`, title: 'Warstwa', kind: r.pick(['raster', 'tiles3d'] as const), connector: 'osm.tiles', policy: 'live', visible: r.bool(), opacity: r.int(1, 10) / 10, attribution: '© OpenStreetMap contributors' }],
});
export const updateLayer = defineCommand<{ id: string; visible?: boolean; opacity?: number; title?: string; layer?: string; order?: number }>({
  type: 'site.updateLayer', schema: z.object({ id: z.string(), visible: z.boolean().optional(), opacity: z.number().min(0).max(1).optional(), title: z.string().min(1).max(120).optional(), layer: z.string().max(80).optional(), order: z.number().int().min(0).max(100).optional() }),
  update: (_c, parts, a) => {
    const p = ok(parts), i = p.layers.findIndex(l => l.id === a.id);
    if (i < 0) throw new Error(`Nie ma warstwy ${a.id}`);
    const { id: _id, order, ...patch } = a;
    const layers = p.layers.map(l => (l.id === a.id ? { ...l, ...patch } : l));
    if (order !== undefined) { const [x] = layers.splice(i, 1); layers.splice(Math.min(order, layers.length), 0, x); }
    return put(parts, { ...p, layers });
  },
  describe: { pl: 'Zmiana warstwy podkładu', en: 'Change background layer' },
  examples: parts => ok(parts).layers.slice(0, 1).map(l => ({ id: l.id, opacity: 0.6 })),
  fuzz: (parts, r) => ok(parts).layers.slice(0, 1).map(l => ({ id: l.id, visible: r.bool(), opacity: r.int(0, 10) / 10, order: r.int(0, 3) })),
});
export const removeLayer = defineCommand<{ id: string }>({
  type: 'site.removeLayer', schema: z.object({ id: z.string() }),
  update: (_c, parts, a) => { const p = ok(parts); if (!p.layers.some(l => l.id === a.id)) throw new Error(`Nie ma warstwy ${a.id}`); return put(parts, { ...p, layers: p.layers.filter(l => l.id !== a.id) }); },
  describe: { pl: 'Usunięcie warstwy podkładu', en: 'Remove background layer' },
  examples: parts => ok(parts).layers.slice(0, 1).map(l => ({ id: l.id })),
  fuzz: parts => ok(parts).layers.slice(0, 1).map(l => ({ id: l.id })),
});

// ---------- setbacks / zoning / sun ----------
export const setSetback = defineCommand<{ id?: string; parcel: string; distance_mm: number; edges?: number[]; label?: string; kind?: 'setback' | 'allowance' }>({
  type: 'site.setSetback', schema: SetbackPart.extend({ id: SetbackPart.shape.id.optional() }),
  update: (_c, parts, a) => {
    const p = ok(parts);
    const par = p.parcels.find(x => x.id === a.parcel);
    if (!par) throw new Error(`Nie ma działki ${a.parcel}`);
    if (a.edges?.some(e => e >= par.outline.length)) throw new Error('Side number outside the plot outline');
    if (a.kind !== 'allowance' && !(a.distance_mm > 0)) throw new Error('A setback line needs a distance above 0');
    const id = a.id ?? nextId('s', p.setbacks);
    return put(parts, { ...p, setbacks: [...p.setbacks.filter(s => s.id !== id), { id, parcel: a.parcel, distance_mm: Math.round(a.distance_mm), ...(a.edges ? { edges: [...new Set(a.edges)].sort((x, y) => x - y) } : {}), ...(a.label ? { label: a.label } : {}), ...(a.kind === 'allowance' ? { kind: 'allowance' as const } : {}) }] });
  },
  describe: (a, l) => (l === 'pl' ? `Linia odsunięcia ${(a.distance_mm / 1000).toFixed(1).replace('.', ',')} m od granicy` : `Setback ${(a.distance_mm / 1000).toFixed(1)} m`),
  examples: parts => ok(parts).parcels.slice(0, 1).map(x => ({ parcel: x.id, distance_mm: 4000, label: '4,0 m' })),
  fuzz: (parts, r) => ok(parts).parcels.slice(0, 1).map(x => ({ parcel: x.id, distance_mm: r.pick([3000, 4000]), ...(r.bool() ? { edges: [r.int(0, x.outline.length - 1)] } : {}) })),
});
export const removeSetback = defineCommand<{ id: string }>({
  type: 'site.removeSetback', schema: z.object({ id: z.string() }),
  update: (_c, parts, a) => { const p = ok(parts); if (!p.setbacks.some(s => s.id === a.id)) throw new Error(`Nie ma linii ${a.id}`); return put(parts, { ...p, setbacks: p.setbacks.filter(s => s.id !== a.id) }); },
  describe: { pl: 'Usunięcie linii odsunięcia', en: 'Remove setback' },
  examples: parts => ok(parts).setbacks.slice(0, 1).map(s => ({ id: s.id })),
  fuzz: parts => ok(parts).setbacks.slice(0, 1).map(s => ({ id: s.id })),
});
export const addZoning = defineCommand<{ title: string; text: string; attrs?: Record<string, string>; source?: z.infer<typeof SourceStamp> }>({
  type: 'site.addZoning', schema: z.object({ title: z.string().min(1).max(200), text: z.string().max(4000), attrs: z.record(z.string().max(500)).optional(), source: SourceStamp.optional() }),
  update: (_c, parts, a) => { const p = ok(parts); return put(parts, { ...p, zoning: [...p.zoning, ZoningPart.parse({ id: nextId('z', p.zoning), title: a.title, text: a.text, attrs: a.attrs ?? {}, ...(a.source ? { source: a.source } : {}) })] }); },
  describe: (a, l) => (l === 'pl' ? `Ustalenia: ${a.title}` : `Zoning note: ${a.title}`),
  examples: () => [{ title: 'MPZP', text: 'MN – zabudowa mieszkaniowa jednorodzinna', attrs: { symbol: 'MN' } }],
});
export const removeZoning = defineCommand<{ id: string }>({
  type: 'site.removeZoning', schema: z.object({ id: z.string() }),
  update: (_c, parts, a) => { const p = ok(parts); if (!p.zoning.some(s => s.id === a.id)) throw new Error(`Nie ma notatki ${a.id}`); return put(parts, { ...p, zoning: p.zoning.filter(s => s.id !== a.id) }); },
  describe: { pl: 'Usunięcie ustaleń', en: 'Remove zoning note' },
  examples: parts => ok(parts).zoning.slice(0, 1).map(s => ({ id: s.id })),
  fuzz: parts => ok(parts).zoning.slice(0, 1).map(s => ({ id: s.id })),
});
export const setSun = defineCommand<{ date: string; time: string }>({
  type: 'site.setSun', schema: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
  update: (_c, parts, a) => put(parts, { ...ok(parts), sun: { date: a.date, time: a.time } }),
  describe: (a, l) => (l === 'pl' ? `Studium nasłonecznienia: ${a.date} ${a.time}` : `Sun study ${a.date} ${a.time}`),
  examples: () => [{ date: '2026-12-21', time: '12:00' }],
  fuzz: (_p, r) => [{ date: r.pick(['2026-03-21', '2026-06-21', '2026-12-21']), time: `${String(r.int(6, 19)).padStart(2, '0')}:${r.pick(['00', '30'])}` }],
});

export const commands = [setGeo, nudgeGeo, clearGeo, importParcels, drawParcel, removeParcel, setParcelRole, setEdgeRole, setTerrain, importFeatures, removeFeatures, setFeatureHeight, drawGarden, setGardenKind, setPad, removePad, setLimits, addLayer, updateLayer, removeLayer, setSetback, removeSetback, addZoning, removeZoning, setSun];
