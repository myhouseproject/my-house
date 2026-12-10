// Land command bodies – the `update` of every command in commands.ts (the catalogue: schema, describe, examples).
// A lazy chunk (boot budget): the Land editor imports it statically, the runtime loads it right after a workspace
// opens (plugin.loadCommands).
import type { Parts } from '../../sdk';
import { body, withPart } from '../../sdk';
import { sitePart } from './compute';
import { ringArea } from './area';
import { FeaturePart, MAX_PADS, PadPart, GARDEN, gardenKindOf, LayerPart, ParcelPart, SITE, ZoningPart, nextId, type SitePart } from './model';
import { bodies } from './commands';
import type * as C from './commands';

const put = (parts: Readonly<Parts>, p: SitePart) => withPart(parts, SITE, p);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ring = (r: [number, number][]) => r.map(([x, y]) => [r3(x), r3(y)] as [number, number]);
const ok = (parts: Readonly<Parts>) => sitePart(parts);
/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'site.setGeo': body<P<'setGeo'>>({ update: (_c, parts, g) => put(parts, { ...ok(parts), geo: { crs: g.crs, origin: { e: r3(g.origin.e), n: r3(g.origin.n), h: r3(g.origin.h) }, rotationDeg: r3(((g.rotationDeg % 360) + 360) % 360), ...(g.source ? { source: g.source } : {}) } }) }),
  'site.nudgeGeo': body<P<'nudgeGeo'>>({ update: (_c, parts, d) => {
    const p = ok(parts);
    if (!p.geo) throw new Error('Najpierw osadź budynek na mapie');
    const g = p.geo;
    return put(parts, { ...p, geo: { ...g, origin: { e: r3(g.origin.e + (d.de ?? 0)), n: r3(g.origin.n + (d.dn ?? 0)), h: r3(g.origin.h + (d.dh ?? 0)) }, rotationDeg: r3((((g.rotationDeg + (d.dRot ?? 0)) % 360) + 360) % 360) } });
  } }),
  'site.clearGeo': body<P<'clearGeo'>>({ update: (_c, parts) => put(parts, { ...ok(parts), geo: null }) }),
  'site.importParcels': body<P<'importParcels'>>({ update: (_c, parts, a) => {
    const p = ok(parts);
    const incoming = a.parcels.map(x => ParcelPart.parse({ ...x, outline: ring(x.outline), ...(x.holes ? { holes: x.holes.map(ring) } : {}), ...(a.source && !x.source ? { source: a.source } : {}) }));
    const keep = a.replace ? [] : p.parcels.filter(x => !incoming.some(y => y.id === x.id));
    const ids = new Set([...keep, ...incoming].map(x => x.id));
    return put(parts, { ...p, parcels: [...keep, ...incoming], setbacks: p.setbacks.filter(s => ids.has(s.parcel)) });
  } }),
  'site.drawParcel': body<P<'drawParcel'>>({ update: (c, parts, a) => {
    const p = ok(parts), id = a.id ?? nextId('dz', p.parcels);   // the editor passes newParcelId(); no id = an older history
    const parcel = ParcelPart.parse({ id, crs: a.crs, outline: ring(a.outline), ...(a.number ? { number: a.number } : {}), role: 'own', status: 'to_verify', source: { connector: 'drawn', source: 'drawn outline', at: c.at, policy: 'drawn' } });
    return put(parts, { ...p, parcels: [...p.parcels.filter(x => x.id !== id), parcel] });
  } }),
  'site.removeParcel': body<P<'removeParcel'>>({ update: (_c, parts, { id }) => { const p = ok(parts); if (!p.parcels.some(x => x.id === id)) throw new Error(`Nie ma działki ${id}`); return put(parts, { ...p, parcels: p.parcels.filter(x => x.id !== id), setbacks: p.setbacks.filter(s => s.parcel !== id) }); } }),
  'site.setParcelRole': body<P<'setParcelRole'>>({ update: (_c, parts, a) => { const p = ok(parts); if (!p.parcels.some(x => x.id === a.id)) throw new Error(`Nie ma działki ${a.id}`); return put(parts, { ...p, parcels: p.parcels.map(x => (x.id === a.id ? { ...x, role: a.role } : x)) }); } }),
  'site.setEdgeRole': body<P<'setEdgeRole'>>({ update: (_c, parts, a) => {
    const p = ok(parts), par = p.parcels.find(x => x.id === a.parcel);
    if (!par) throw new Error(`No plot ${a.parcel}`);
    if (a.edge >= par.outline.length) throw new Error('Side number outside the plot outline');
    const roles = Array.from({ length: par.outline.length }, (_, i) => par.edgeRoles?.[i] ?? null);
    roles[a.edge] = a.role === 'neighbour' ? null : a.role;
    const { edgeRoles: _r, ...rest } = par;
    return put(parts, { ...p, parcels: p.parcels.map(x => (x.id === a.parcel ? (roles.some(Boolean) ? { ...rest, edgeRoles: roles } : rest) : x)) });
  } }),
  'site.setTerrain': body<P<'setTerrain'>>({ update: (_c, parts, a) => put(parts, { ...ok(parts), terrain: a.terrain ? { ...a.terrain, origin: [r3(a.terrain.origin[0]), r3(a.terrain.origin[1])], h: a.terrain.h.map(v => (v === null ? null : r3(v))) } : null }) }),
  'site.importFeatures': body<P<'importFeatures'>>({ update: (_c, parts, a) => {
    const p = ok(parts);
    const keep = p.features.filter(f => !(a.replaceFrom && f.source?.connector === a.replaceFrom) && !a.features.some(n => n.id === f.id));
    const incoming = a.features.map(f => FeaturePart.parse({ ...f, ...(a.source && !f.source ? { source: a.source } : {}) }));
    if (keep.length + incoming.length > 5000) throw new Error('Za dużo obiektów otoczenia (limit 5000) – zmniejsz obszar');
    return put(parts, { ...p, features: [...keep, ...incoming] });
  } }),
  'site.removeFeatures': body<P<'removeFeatures'>>({ update: (_c, parts, a) => { const p = ok(parts); return put(parts, { ...p, features: p.features.filter(f => !(a.ids?.includes(f.id) || (a.connector && f.source?.connector === a.connector))) }); } }),
  'site.setFeatureHeight': body<P<'setFeatureHeight'>>({ update: (_c, parts, a) => {
    const p = ok(parts);
    if (!p.features.some(f => f.id === a.id)) throw new Error(`Nie ma obiektu ${a.id}`);
    return put(parts, { ...p, features: p.features.map(f => { if (f.id !== a.id) return f; const { height_m: _h, ...rest } = f; return a.height_m === null ? rest : { ...rest, height_m: r3(a.height_m), status: 'measured' as const }; }) });
  } }),
  'site.drawGarden': body<P<'drawGarden'>>({ update: (c, parts, a) => {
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
  } }),
  'site.setGardenKind': body<P<'setGardenKind'>>({ update: (_c, parts, a) => {
    const p = ok(parts), g = GARDEN[a.surface], f = p.features.find(x => x.id === a.id);
    if (!f) throw new Error(`Nie ma obiektu ${a.id}`);
    const was = gardenKindOf(f);
    if (!was) throw new Error(`${a.id} is not part of the garden`);
    if ((f.geometry.type === 'point') !== (g.geom === 'point') || (f.geometry.type === 'line') !== (g.geom === 'line')) throw new Error(`${g.label} needs a ${g.geom}`);
    return put(parts, { ...p, features: p.features.map(x => (x.id === a.id ? { ...x, kind: g.kind, name: !x.name || x.name === GARDEN[was].label ? g.label : x.name, attrs: { ...x.attrs, surface: a.surface } } : x)) });
  } }),
  'site.setPad': body<P<'setPad'>>({ update: (_c, parts, a) => {
    const p = ok(parts), pads = p.pads ?? [];
    // the Terrain item cannot see the Garden's surfaces: a pad on an unknown surface simply has no ring to level
    if (a.on.startsWith('feature:') && p.features.length && !p.features.some(f => f.id === a.on.slice(8) && f.geometry.type === 'polygon')) throw new Error(`No surface ${a.on.slice(8)} to level`);
    const prev = pads.find(d => (a.id ? d.id === a.id : d.on === a.on));
    if (!prev && pads.length >= MAX_PADS) throw new Error(`At most ${MAX_PADS} level areas`);
    const pad = PadPart.parse({ id: prev?.id ?? a.id ?? nextId('pad', pads), on: a.on, z_mm: Math.round(a.z_mm), margin_mm: a.margin_mm ?? prev?.margin_mm ?? (a.on === 'building' ? 1000 : 0), slope: a.slope ?? prev?.slope ?? 0.5 });
    return put(parts, { ...p, pads: prev ? pads.map(d => (d === prev ? pad : d)) : [...pads, pad] });
  } }),
  'site.removePad': body<P<'removePad'>>({ update: (_c, parts, a) => { const p = ok(parts), pads = (p.pads ?? []).filter(d => d.id !== a.id); const { pads: _x, ...rest } = p; return put(parts, pads.length ? { ...rest, pads } : rest as SitePart); } }),
  'site.setLimits': body<P<'setLimits'>>({ update: (_c, parts, a) => {
    const p = ok(parts), l: { builtUpMax_pct?: number; greenMin_pct?: number } = { ...p.limits };
    for (const k of ['builtUpMax_pct', 'greenMin_pct'] as const) if (a[k] === null) delete l[k]; else if (a[k] !== undefined) l[k] = Math.round(a[k]! * 10) / 10;
    const { limits: _old, ...rest } = p;
    return put(parts, Object.keys(l).length ? { ...rest, limits: l } : rest as SitePart);
  } }),
  'site.addLayer': body<P<'addLayer'>>({ update: (_c, parts, l) => { const p = ok(parts); return put(parts, { ...p, layers: [...p.layers.filter(x => x.id !== l.id), LayerPart.parse(l)] }); } }),
  'site.updateLayer': body<P<'updateLayer'>>({ update: (_c, parts, a) => {
    const p = ok(parts), i = p.layers.findIndex(l => l.id === a.id);
    if (i < 0) throw new Error(`Nie ma warstwy ${a.id}`);
    const { id: _id, order, ...patch } = a;
    const layers = p.layers.map(l => (l.id === a.id ? { ...l, ...patch } : l));
    if (order !== undefined) { const [x] = layers.splice(i, 1); layers.splice(Math.min(order, layers.length), 0, x); }
    return put(parts, { ...p, layers });
  } }),
  'site.removeLayer': body<P<'removeLayer'>>({ update: (_c, parts, a) => { const p = ok(parts); if (!p.layers.some(l => l.id === a.id)) throw new Error(`Nie ma warstwy ${a.id}`); return put(parts, { ...p, layers: p.layers.filter(l => l.id !== a.id) }); } }),
  'site.setSetback': body<P<'setSetback'>>({ update: (_c, parts, a) => {
    const p = ok(parts);
    const par = p.parcels.find(x => x.id === a.parcel);
    if (!par) throw new Error(`Nie ma działki ${a.parcel}`);
    if (a.edges?.some(e => e >= par.outline.length)) throw new Error('Side number outside the plot outline');
    if (a.kind !== 'allowance' && !(a.distance_mm > 0)) throw new Error('A setback line needs a distance above 0');
    const id = a.id ?? nextId('s', p.setbacks);
    return put(parts, { ...p, setbacks: [...p.setbacks.filter(s => s.id !== id), { id, parcel: a.parcel, distance_mm: Math.round(a.distance_mm), ...(a.edges ? { edges: [...new Set(a.edges)].sort((x, y) => x - y) } : {}), ...(a.label ? { label: a.label } : {}), ...(a.kind === 'allowance' ? { kind: 'allowance' as const } : {}) }] });
  } }),
  'site.removeSetback': body<P<'removeSetback'>>({ update: (_c, parts, a) => { const p = ok(parts); if (!p.setbacks.some(s => s.id === a.id)) throw new Error(`Nie ma linii ${a.id}`); return put(parts, { ...p, setbacks: p.setbacks.filter(s => s.id !== a.id) }); } }),
  'site.addZoning': body<P<'addZoning'>>({ update: (_c, parts, a) => { const p = ok(parts); return put(parts, { ...p, zoning: [...p.zoning, ZoningPart.parse({ id: nextId('z', p.zoning), title: a.title, text: a.text, attrs: a.attrs ?? {}, ...(a.source ? { source: a.source } : {}) })] }); } }),
  'site.removeZoning': body<P<'removeZoning'>>({ update: (_c, parts, a) => { const p = ok(parts); if (!p.zoning.some(s => s.id === a.id)) throw new Error(`Nie ma notatki ${a.id}`); return put(parts, { ...p, zoning: p.zoning.filter(s => s.id !== a.id) }); } }),
  'site.setSun': body<P<'setSun'>>({ update: (_c, parts, a) => put(parts, { ...ok(parts), sun: { date: a.date, time: a.time } }) }),
};

bodies.install(impl);
