// Properties pane of the site editor (ux-v2 spec §5–§6, plan S4b; replaces the editor's own side panel with seven tabs).
// One section at a time – the ribbon opens it ("Background map" → layers, "Terrain heights" → terrain …), the default is
// the plot and the building:
//   plot     Plot balance (what can be computed today) · the selected plot · the building: Rotation, Ground floor
//            level (main) + move / rotate buttons, distances to the boundaries · find / draw / size the plot ·
//            More settings: setback lines, go to a place · Technical data (Pro): coordinate system, E / N, WGS84 …
//   layers · context · terrain · sun · files   the former side-panel tabs, in plain English
// Basic labels are plain ("Rotation", "Ground floor level"); Pro adds the technical ones (CRS, x-axis bearing,
// EVRF2007) – the same commands in both modes.
import { fmtDist } from '../boundary';
import type { ReactNode } from 'react';
import { CRS_LABEL, GRID_CRS, type GridCrs } from '../../../contracts/geo';
import type { FeatureInfo, ImportedFile, SourceInfo } from '../../../contracts/external';
import { Button, Checkbox, Input, NumberField, PropsSection, Select, StateView } from '../../../sdk/ui/kit';
import type { SitePart } from '../model';
import type { EdgeCheck } from '../boundary';
import type { BalanceRow } from './balance';
import type { SiteTool, Topic } from './chrome';

export const FOCUS_ATTR = 'data-st-focus';
/** Basic "Rotation": 0° = the plan's x-axis pointing east (unrotated), clockwise, −180…180 (acceptance-5 minor 3). */
export const basicRotation = (bearing: number) => { const r = ((((bearing - 90) % 360) + 540) % 360) - 180; return Math.round((r === -180 ? 180 : r) * 100) / 100 + 0; };
/** A distance next to its minimum (acceptance-5 minor 3): rounded DOWN to the centimetre, so a wall moved to 4.004 m
 *  reads 4.00 m (never 4.01 m) and 3.996 m reads 3.99 m – a value shown never meets a minimum the wall does not. */
export const distM = (mm: number, _minMm?: number) => fmtDist(mm);
const n2 = (v: number, d = 2) => new Intl.NumberFormat('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }).format(v);

export const TOPIC_TITLE: Record<Topic, string> = {
  plot: 'The plot and the building', layers: 'Background map', context: 'Neighbouring buildings, roads and trees',
  terrain: 'Terrain', sun: 'Sun and shadow', files: 'Import and export files', garden: 'Garden',
};

/** One Land item in the "Land items" list: open it, or add it (created and connected in one step). */
export interface LandItemRow { kind: string; name: string; text: string; open?(): void; add?(): void; self: boolean }

export interface SitePaneModel {
  part: SitePart;
  /** The open item's own topic (Plot: 'plot', Map: 'layers', Terrain: 'terrain', Surroundings: 'context', Garden: 'garden'). */
  home?: Topic;
  /** Every Land item: open or add. */
  items?: LandItemRow[];
  mode: 'basic' | 'pro';
  readOnly: boolean;
  topic: Topic;
  setTopic(t: Topic): void;
  tool: SiteTool;
  setTool(t: SiteTool): void;
  hasBuilding: boolean;
  busy: string;
  noSvc: boolean;
  sources: SourceInfo[];
  // plot
  balance: BalanceRow[];
  /** Land decision 4: the limits of the local plan the balance is checked against (0 clears a limit). */
  limits: { builtUpMax_pct: number | null; greenMin_pct: number | null; set(k: 'builtUpMax_pct' | 'greenMin_pct', v: number | null): void };
  edges: EdgeCheck[];
  outside: boolean;
  selectedParcel: string | null;
  areaOf(id: string): number | undefined;
  parcelQuery: string; setParcelQuery(v: string): void; findParcel(): void;
  rectText: string; setRectText(v: string): void; rectOk: boolean; placeRectangle(): void;
  startDraw(): void;
  draw: { sideText: string; setSideText(v: string): void; typeSides(): void; finish(): void; undoPoint(): void; points: number; summary: string } | null;
  /** Land decision 2: the armed garden tool (its draft) and the selected garden element. */
  garden: { label: string; geom: 'polygon' | 'line' | 'point'; points: number; summary: string; finish(): void; undoPoint(): void } | null;
  gardenSel: { label: string; size: string; kind: string; kinds: { value: string; label: string }[]; setKind(v: string): void; remove(): void } | null;
  setRole(id: string, role: 'own' | 'neighbour'): void;
  removeParcel(id: string): void;
  showParcel(id: string): void;
  setbacks: { dist: string; setDist(v: string): void; kind: 'setback' | 'allow15' | 'allow0'; setKind(v: 'setback' | 'allow15' | 'allow0'): void; edges: number[]; toggleEdge(i: number): void; add(): void; remove(id: string): void; ownEdges: number };
  /** What lies beyond each side of the own plot. */
  edgeRoles: { roles: ('neighbour' | 'road')[]; set(i: number, role: 'neighbour' | 'road'): void } | null;
  goTo: { text: string; set(v: string): void; go(): void };
  // building
  rotation: number | null; setRotation(deg: number): void;
  level: number | null; setLevel(m: number): void;
  nudge(de: number, dn: number): void;
  rotate(deg: number): void;
  clearGeo(): void;
  /** Set when a floor plan is connected: its north arrow is the one project north and the building follows it. */
  north: { planDeg: number } | null;
  facts: { wgs: string; convergence: string; trueNorth: string; zone: string; source?: string } | null;
  geoForm: { crs: GridCrs; e: string; n: string; set(p: Partial<{ crs: GridCrs; e: string; n: string }>): void; save(): void };
  // other sections
  layers: { pick: string; setPick(v: string): void; options: { value: string; label: string; disabled?: boolean }[]; add(): void; toggle(id: string, on: boolean): void; opacity(id: string, v: number): void; move(id: string, to: number): void; remove(id: string): void; missing(id: string): boolean; manage?(): void; quickStart(): void };
  context: { source: string; setSource(v: string): void; margin: string; setMargin(v: string): void; fetch(): void; counts: string; connectors: string[]; removeFrom(c: string): void; heights: { id: string; name: string; height?: number }[]; setHeight(id: string, h: number | null): void; info: (FeatureInfo & { source: SourceInfo })[]; saveNote(i: number): void; removeNote(id: string): void };
  terrain: {
    /** Land decision 3: level areas under the house and under a terrace or driveway, with cut and fill. */
    pads: { canShape: string | null; list: { id: string; on: string; label: string; z_mm: number; margin_mm: number }[]; candidates: { on: string; label: string; z_mm: number }[];
      earthworks: { cut_m3: number; fill_m3: number }; set(on: string, z_mm: number, margin_mm?: number): void; remove(id: string): void };
    canFetch: string | null; fetch(): void; summary: [string, string][] | null; contours: boolean; setContours(v: boolean): void; step: string; setStep(v: string): void; remove(): void; tiles: string; setTiles(v: string): void; offset: string; setOffset(v: string): void };
  sun: { date: string; time: string; minutes: number; set(date: string, time: string): void; slide(min: number): void; azimuth: string; sunrise: string; shadows: boolean; setShadows(v: boolean): void } | null;
  files: { pick(): void; fromDocs: { name: string; open(): void }[]; preview: { file: ImportedFile; crsPick: string } | null; setPreviewCrs(v: string): void; apply(all: boolean): void; cancel(): void; exportKml(kmz: boolean): void; canExport: string | null };
}

const Row = ({ children }: { children: ReactNode }) => <div className="st-row">{children}</div>;
const focus = (id: string) => ({ [FOCUS_ATTR]: id });

function Balance({ rows, limits, ro }: { rows: BalanceRow[]; limits?: SitePaneModel['limits']; ro?: boolean }) {
  return (
    <section className="st-balance" aria-labelledby="st-balance-h" data-testid="st-balance">
      <h3 id="st-balance-h">Plot balance</h3>
      <dl>{rows.map(r => <div key={r.id} className={r.tone === 'warn' ? 'warn' : undefined}>
        <dt>{r.label}</dt><dd data-testid={`st-balance-${r.id}`}>{r.value}</dd>
        {r.hint && <p className="st-meta">{r.hint}</p>}
      </div>)}</dl>
      {limits && <div className="st-limits" data-testid="st-limits">
        <p className="st-meta">Limits from the local plan (MPZP) or the planning decision (WZ) – type 0 to remove a limit.</p>
        <NumberField kind="number" label="Built-up share at most" unit="%" min={0} max={100} step={1} value={limits.builtUpMax_pct} emptyText="no limit" onCommit={v => limits.set('builtUpMax_pct', v > 0 ? v : null)} disabled={ro} {...focus('limit-builtup')} />
        <NumberField kind="number" label="Green area at least" unit="%" min={0} max={100} step={1} value={limits.greenMin_pct} emptyText="no limit" onCommit={v => limits.set('greenMin_pct', v > 0 ? v : null)} disabled={ro} {...focus('limit-green')} />
      </div>}
    </section>
  );
}

function PlotSection({ m }: { m: SitePaneModel }) {
  const p = m.part, ro = m.readOnly, pro = m.mode === 'pro';
  // Basic keeps the technical settings (levels, coordinates, data sources) behind "Technical details ▾" (Land decision 5);
  // Pro shows them expanded as before.
  const levelField = <NumberField kind="number" label={pro ? '±0.00 elevation (m, EVRF2007)' : 'Ground floor level (m above sea level)'} unit="m" value={m.level} step={0.01} onCommit={v => m.setLevel(v)} disabled={ro} {...focus('level')} />;
  const goTo = <>
    <Input label="Go to a place (latitude, longitude)" placeholder="52.2297, 21.0122" value={m.goTo.text} onChange={e => m.goTo.set(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') m.goTo.go(); }} />
    <Row><Button onClick={m.goTo.go}>Go</Button></Row>
  </>;
  const technical = <>
    <Select label="Coordinate system (CRS)" value={m.geoForm.crs} onChange={v => m.geoForm.set({ crs: v as GridCrs })} disabled={ro} options={GRID_CRS.map(c => ({ value: c, label: CRS_LABEL[c] }))} />
    <Input label="E (m)" inputMode="decimal" value={m.geoForm.e} onChange={e => m.geoForm.set({ e: e.target.value })} disabled={ro} />
    <Input label="N (m)" inputMode="decimal" value={m.geoForm.n} onChange={e => m.geoForm.set({ n: e.target.value })} disabled={ro} />
    <Row><Button onClick={m.geoForm.save} disabled={ro}>Save placement</Button></Row>
    {m.facts && <dl className="st-dl">
      <dt>WGS84</dt><dd>{m.facts.wgs}</dd>
      <dt>Grid convergence</dt><dd>{m.facts.convergence}</dd>
      <dt>True north on the plan</dt><dd data-site-north="">{m.facts.trueNorth}</dd>
      <dt>Suggested PL-2000 zone</dt><dd>{m.facts.zone}</dd>
      {m.facts.source && <><dt>Elevation source</dt><dd>{m.facts.source}</dd></>}
    </dl>}
    {m.part.geo && <Button variant="ghost" onClick={m.clearGeo} disabled={ro}>Remove placement</Button>}
  </>;
  const sel = m.selectedParcel ? p.parcels.find(x => x.id === m.selectedParcel) : undefined;
  const own = p.parcels.find(x => x.role === 'own');
  return <>
    <GardenBits m={m} />
    {m.draw && <PropsSection tier="main" title="Drawing the plot boundary">
      <Input label="Next side (m)" hint="Type a length and press Enter – each side turns 90°; 25@90 sets the direction. An empty Enter closes the outline."
        value={m.draw.sideText} onChange={e => m.draw!.setSideText(e.target.value)} disabled={ro} {...focus('side')} data-plot-side=""
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (m.draw!.sideText.trim()) m.draw!.typeSides(); else if (m.draw!.points >= 3) m.draw!.finish(); } }} />
      <Row><Button variant="primary" onClick={m.draw.finish} disabled={m.draw.points < 3}>Finish</Button><Button onClick={m.draw.undoPoint} disabled={!m.draw.points}>Undo point</Button></Row>
      <p className="st-meta" data-plot-summary="">{m.draw.points ? m.draw.summary : 'Click the corners on the map, or type the sides here.'}</p>
    </PropsSection>}
    <Balance rows={m.balance} limits={m.limits} ro={ro} />
    {sel && <section className="st-sec" aria-label="Selected plot">
      <h3>{sel.role === 'own' ? 'Plot' : 'Neighbour plot'} {sel.number ?? sel.id}</h3>
      <dl className="st-dl">
        <dt>Area</dt><dd>{m.areaOf(sel.id) !== undefined ? `${n2(m.areaOf(sel.id)!, 0)} m²` : '—'}</dd>
        {sel.source && <><dt>Source</dt><dd>{sel.source.source}, {sel.source.at.slice(0, 10)}</dd></>}
        {sel.status === 'to_verify' && <><dt>State</dt><dd>to verify</dd></>}
      </dl>
    </section>}
    {m.hasBuilding && p.geo ? <PropsSection tier="main" title="Building on the plot">
      <NumberField kind="number" label={pro ? 'x-axis bearing (° from grid north)' : 'Rotation'} unit="°" value={pro || m.rotation === null ? m.rotation : basicRotation(m.rotation)} step={1} onCommit={v => m.setRotation(pro ? v : v + 90)} disabled={ro} {...focus('rotation')} data-testid="st-rotation" />
      {pro && levelField}
      <div className="st-nudge" role="group" aria-label="Move and rotate the building">
        <Button size="sm" onClick={() => m.nudge(0, 0.1)} disabled={ro} aria-label="Move north 10 cm">↑</Button>
        <Button size="sm" onClick={() => m.nudge(-0.1, 0)} disabled={ro} aria-label="Move west 10 cm">←</Button>
        <Button size="sm" onClick={() => m.nudge(0.1, 0)} disabled={ro} aria-label="Move east 10 cm">→</Button>
        <Button size="sm" onClick={() => m.nudge(0, -0.1)} disabled={ro} aria-label="Move south 10 cm">↓</Button>
        <Button size="sm" onClick={() => m.rotate(-1)} disabled={ro} aria-label="Rotate left 1°">⟲ 1°</Button>
        <Button size="sm" onClick={() => m.rotate(1)} disabled={ro} aria-label="Rotate right 1°">⟳ 1°</Button>
        <Button size="sm" onClick={() => m.rotate(-0.1)} disabled={ro} aria-label="Rotate left 0.1°">⟲ 0.1°</Button>
        <Button size="sm" onClick={() => m.rotate(0.1)} disabled={ro} aria-label="Rotate right 0.1°">⟳ 0.1°</Button>
      </div>
      <p className="st-meta">On the map: Move building (M), then arrows move it (Shift: 1 m) and [ ] rotate it about its centre.</p>
    </PropsSection> : m.hasBuilding ? <section className="st-sec" aria-label="Building">
      <p className="st-meta">The building is not on the map yet. Place it with a click – or draw the plot first.</p>
      <Row><Button variant="primary" aria-pressed={m.tool === 'place'} onClick={() => m.setTool('place')} disabled={ro}>Place by click</Button></Row>
    </section> : <p className="st-empty">Connect a floor plan to see the building on the plot.</p>}
    {m.north && m.rotation !== null && <p className="st-meta" data-site-north-source="">
      North follows the floor plan's north arrow ({n2(m.north.planDeg, 1)}°): one project north for the site plan, the map, the sun and the elevation names. Turning the building here turns the plan's arrow too.</p>}
    {m.edges.length > 0 && <section className="st-sec" aria-labelledby="st-dist-h">
      <h3 id="st-dist-h">Distances to the boundaries</h3>
      <ul className="st-list" data-testid="st-distances">{m.edges.map(d => <li key={`${d.parcel}-${d.edge}`} className={d.warn ? 'warn' : ''} data-edge={d.edge + 1}>
        Boundary {d.edge + 1}{d.role === 'road' ? ' (road)' : ''}: <strong>{distM(d.rule === 'none' ? d.distance_mm : d.wall_mm, d.required_mm)} m</strong> ({d.rule === 'none' ? 'no minimum' : `min. ${n2(d.required_mm / 1000, 1)} m`}{d.rule === 'setback' ? ', setback line' : d.rule === 'assumed' ? ', windows assumed' : d.rule === 'openings' ? ', wall with windows' : d.rule === 'blank' ? ', wall without windows' : ''}{d.exception ? (d.exception === 'allowance' ? ', local plan allows closer' : ', plot up to 16 m wide') : ''}{d.warn && d.consider ? ' – to consider' : ''})</li>)}</ul>
      {m.outside && <p className="st-meta warn">Part of the building is outside the plot.</p>}
      <p className="st-meta">Dashed lines on the map show these distances (red: too close). Remarks are listed in Check.</p>
    </section>}
    <PropsSection tier="main" title="Plot">
      {!m.noSvc && <Input label="Find parcel" placeholder="Address, parcel id or region + number" value={m.parcelQuery} onChange={e => m.setParcelQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && m.parcelQuery.trim()) m.findParcel(); }} disabled={ro} {...focus('find')} />}
      {!m.noSvc && <Row><Button onClick={m.findParcel} disabled={ro || !m.parcelQuery.trim()}>Find</Button><Button aria-pressed={m.tool === 'parcel'} onClick={() => m.setTool('parcel')} disabled={ro}>Pick on the map</Button></Row>}
      <Input label="Plot by size (width × depth, m)" value={m.rectText} onChange={e => m.setRectText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') m.placeRectangle(); }} disabled={ro} {...focus('rect')} data-plot-rect="" />
      <Row><Button onClick={m.placeRectangle} disabled={ro || !m.rectOk} data-testid="st-insert-plot">Insert plot</Button><Button aria-pressed={m.tool === 'draw'} onClick={m.startDraw} disabled={ro} data-draw-plot="">Draw by hand</Button></Row>
    </PropsSection>
    {p.parcels.length > 0 && <section className="st-sec" aria-labelledby="st-plots-h">
      <h3 id="st-plots-h">Plots ({p.parcels.length})</h3>
      <ul className="st-list">{p.parcels.map(x => <li key={x.id}>
        <div><strong>{x.number ? `Plot ${x.number}` : x.id}</strong> <span className="st-meta">{m.areaOf(x.id) !== undefined ? `${n2(m.areaOf(x.id)!, 0)} m²` : ''}{x.status === 'to_verify' ? ' · to verify' : ''}</span></div>
        <div className="st-row">
          <Select label="Whose plot" hideLabel value={x.role} onChange={v => m.setRole(x.id, v as 'own' | 'neighbour')} disabled={ro} options={[{ value: 'own', label: 'Our plot' }, { value: 'neighbour', label: 'Neighbour plot' }]} />
          <Button size="sm" variant="ghost" onClick={() => m.showParcel(x.id)}>Show</Button>
          <Button size="sm" variant="ghost" onClick={() => m.removeParcel(x.id)} disabled={ro}>Remove</Button>
        </div>
      </li>)}</ul>
    </section>}
    <PropsSection tier="more" kind="site-plot" marked={p.setbacks.length > 0}>
      {own && m.edgeRoles && <fieldset className="st-edges st-roles"><legend>Beyond each side</legend>
        {m.edgeRoles.roles.map((r, i) => <Select key={i} label={`Side ${i + 1}`} value={r} onChange={v => m.edgeRoles!.set(i, v as 'neighbour' | 'road')} disabled={ro}
          options={[{ value: 'neighbour', label: 'Neighbouring building plot' }, { value: 'road', label: 'Road (not a building plot)' }]} />)}
      </fieldset>}
      {own && <>
        <Select label="From the local plan" value={m.setbacks.kind} onChange={v => m.setbacks.setKind(v as 'setback' | 'allow15' | 'allow0')} disabled={ro}
          options={[{ value: 'setback', label: 'Setback line (keep at least …)' }, { value: 'allow15', label: 'Allows a blank wall at 1.5 m' }, { value: 'allow0', label: 'Allows a blank wall on the boundary' }]} />
        {m.setbacks.kind === 'setback' && <Input label="Setback line: distance from the boundary (m)" inputMode="decimal" value={m.setbacks.dist} onChange={e => m.setbacks.setDist(e.target.value)} disabled={ro} />}
        <fieldset className="st-edges"><legend>Sides (none = all)</legend>
          {Array.from({ length: m.setbacks.ownEdges }, (_, i) => <Checkbox key={i} label={String(i + 1)} checked={m.setbacks.edges.includes(i)} onChange={() => m.setbacks.toggleEdge(i)} disabled={ro} />)}
        </fieldset>
        <Row><Button onClick={m.setbacks.add} disabled={ro}>{m.setbacks.kind === 'setback' ? 'Add setback line' : 'Add allowance'}</Button></Row>
        {p.setbacks.length > 0 && <ul className="st-list">{p.setbacks.map(s => <li key={s.id}>{s.kind === 'allowance' ? `Allowed: blank wall ${s.distance_mm ? `at ${n2(s.distance_mm / 1000, 1)} m` : 'on the boundary'}` : `${n2(s.distance_mm / 1000, 1)} m`} {s.edges ? `(sides ${s.edges.map(e => e + 1).join(', ')})` : '(all sides)'} <Button size="sm" variant="ghost" onClick={() => m.setbacks.remove(s.id)} disabled={ro}>Remove</Button></li>)}</ul>}
      </>}
    </PropsSection>
    {pro ? <PropsSection tier="technical" mode="pro">{technical}{goTo}</PropsSection>
      : <PropsSection tier="more" kind="site-technical" title="Technical details">{m.hasBuilding && p.geo && levelField}{goTo}{technical}</PropsSection>}
  </>;
}

function LayersSection({ m }: { m: SitePaneModel }) {
  const L = m.layers, ro = m.readOnly, p = m.part;
  return <section className="st-sec" aria-label="Background map">
    {!p.layers.length && <StateView kind="empty" compact text="No background map yet. Add an orthophoto with plot boundaries, or pick a layer below."
      primary={!m.noSvc && !ro ? { label: 'Add background map', onClick: L.quickStart, testId: 'st-quick-bg' } : undefined} />}
    <ul className="st-list">{p.layers.map((l, i) => <li key={l.id}>
      <Checkbox label={l.title} checked={l.visible} onChange={v => L.toggle(l.id, v)} disabled={ro} />
      <div className="st-row">
        <label className="st-range">Opacity<input type="range" min={0} max={1} step={0.05} value={l.opacity} onChange={e => L.opacity(l.id, Number(e.target.value))} disabled={ro} /></label>
        <Button size="sm" variant="ghost" onClick={() => L.move(l.id, Math.max(0, i - 1))} disabled={ro || i === 0} aria-label={`Move ${l.title} down`}>▼</Button>
        <Button size="sm" variant="ghost" onClick={() => L.move(l.id, i + 1)} disabled={ro || i === p.layers.length - 1} aria-label={`Move ${l.title} up`}>▲</Button>
        <Button size="sm" variant="ghost" onClick={() => L.remove(l.id)} disabled={ro}>Remove</Button>
      </div>
      {L.missing(l.id) && <p className="st-meta warn">This layer's source is not set up in this browser – add it in Settings › Data sources.</p>}
    </li>)}</ul>
    {!m.noSvc && <><Select label="Add a layer" value={L.pick} onChange={L.setPick} placeholder="— choose a layer —" options={L.options} disabled={ro} />
      <Row><Button onClick={L.add} disabled={ro || !L.pick}>Add</Button>{L.manage && <Button variant="ghost" onClick={L.manage}>Manage data sources…</Button>}</Row></>}
    {m.noSvc && <p className="st-empty">Map data sources are not available here – live layers and file import are off.</p>}
  </section>;
}

function ContextSection({ m }: { m: SitePaneModel }) {
  const c = m.context, ro = m.readOnly;
  const opts = m.sources.filter(s => s.provides.includes('features')).map(s => ({ value: s.id, label: s.ready ? s.name : `${s.name} (no key)`, disabled: !s.ready }));
  return <section className="st-sec" aria-label="Surroundings">
    <Select label="Source" value={c.source} onChange={c.setSource} placeholder="— choose —" options={opts} disabled={ro || m.noSvc} />
    <Input label="Area around the plot (m)" inputMode="numeric" value={c.margin} onChange={e => c.setMargin(e.target.value)} />
    <Row><Button onClick={c.fetch} disabled={ro || !c.source}>Fetch</Button></Row>
    <p className="st-meta">{c.counts}</p>
    {c.connectors.map(k => <Button key={k} size="sm" variant="ghost" onClick={() => c.removeFrom(k)} disabled={ro}>Remove the objects from {m.sources.find(x => x.id === k)?.name ?? k}</Button>)}
    {c.heights.length > 0 && <details><summary>Heights of neighbouring buildings</summary>
      <ul className="st-list">{c.heights.map(f => <li key={f.id}>
        <NumberField kind="number" label={f.name} unit="m" value={f.height ?? null} emptyText="6 (assumed)" onCommit={v => c.setHeight(f.id, v)} disabled={ro} />
      </li>)}</ul></details>}
    <h3>Place info (local plan, parcels, utilities)</h3>
    <Row><Button aria-pressed={m.tool === 'info'} onClick={() => m.setTool('info')}>Click on the map…</Button></Row>
    <ul className="st-list">{c.info.map((r, i) => <li key={i}><strong>{r.title}</strong> <span className="st-meta">{r.source.name}</span><pre className="st-pre">{r.text.slice(0, 1200)}</pre>
      <Button size="sm" variant="ghost" disabled={ro} onClick={() => c.saveNote(i)}>Save as a note</Button></li>)}</ul>
    {m.part.zoning.length > 0 && <><h3>Notes (local plan and others)</h3><ul className="st-list">{m.part.zoning.map(z => <li key={z.id}><strong>{z.title}</strong><pre className="st-pre">{z.text}</pre>
      <Button size="sm" variant="ghost" onClick={() => c.removeNote(z.id)} disabled={ro}>Remove</Button></li>)}</ul></>}
  </section>;
}

function TerrainSection({ m }: { m: SitePaneModel }) {
  const t = m.terrain, ro = m.readOnly;
  const tiles = m.sources.filter(s => s.provides.includes('tiles3d')).map(s => ({ value: s.id, label: s.ready ? s.name : `${s.name} (no key)`, disabled: !s.ready }));
  return <section className="st-sec" aria-label="Terrain">
    <Input label="Area around the plot (m)" inputMode="numeric" value={m.context.margin} onChange={e => m.context.setMargin(e.target.value)} />
    <Row><Button variant="primary" onClick={t.fetch} disabled={ro || !!t.canFetch} title={t.canFetch ?? undefined}>Fetch terrain heights</Button></Row>
    {t.canFetch && <p className="st-meta">{t.canFetch}</p>}
    <p className="st-meta">Or import a terrain file (GeoTIFF, ASC, XYZ) in “Import and export files”.</p>
    {t.summary ? <dl className="st-dl">{t.summary.filter(([k]) => m.mode === 'pro' || k !== 'Grid').map(([k, v]) => <div key={k} className="st-dl-row"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      : <p className="st-empty">No terrain yet – the ground is assumed flat.</p>}
    <Checkbox label="Contour lines" checked={t.contours} onChange={t.setContours} />
    <Input label="Contour interval (m)" inputMode="decimal" value={t.step} onChange={e => t.setStep(e.target.value)} />
    {m.part.terrain && <Button variant="ghost" onClick={t.remove} disabled={ro}>Remove terrain</Button>}
    <h3 {...focus('pads')}>Level the ground</h3>
    {t.pads.canShape ? <p className="st-meta">{t.pads.canShape}</p> : <>
      <p className="st-meta">A level area sits at the height you give (relative to the ground floor ±0.00); around it the ground meets the existing terrain on a 1:2 slope. Contours and the 3D view follow.</p>
      <ul className="st-list" data-testid="st-pads">{t.pads.list.map(d => <li key={d.id}>
        <strong>{d.label}</strong>
        <NumberField kind="number" label="Ground level (m, ±0.00 = ground floor)" unit="m" step={0.05} value={d.z_mm / 1000} onCommit={v => t.pads.set(d.on, Math.round(v * 1000))} disabled={ro} />
        {d.on === 'building' && <NumberField kind="number" label="Level strip around the house" unit="m" step={0.5} min={0} value={d.margin_mm / 1000} onCommit={v => t.pads.set(d.on, d.z_mm, Math.round(v * 1000))} disabled={ro} />}
        <Button size="sm" variant="ghost" onClick={() => t.pads.remove(d.id)} disabled={ro}>Remove</Button>
      </li>)}</ul>
      {t.pads.candidates.length > 0 && <Row>{t.pads.candidates.map(c => <Button key={c.on} onClick={() => t.pads.set(c.on, c.z_mm)} disabled={ro}>{c.label}</Button>)}</Row>}
      {t.pads.list.length > 0 && <p className="st-meta" data-testid="st-earthworks">Earthworks: fill {t.pads.earthworks.fill_m3.toLocaleString('en-GB')} m³ · cut {t.pads.earthworks.cut_m3.toLocaleString('en-GB')} m³ (from the terrain grid – an estimate).</p>}
    </>}
    <h3>3D surroundings</h3>
    <Select label="Photorealistic 3D tiles (preview)" value={t.tiles} onChange={t.setTiles} placeholder="— none —" options={tiles} disabled={m.noSvc} />
    {t.tiles && m.mode === 'pro' && <Input label="Geoid undulation (m)" hint="Google tiles use ellipsoidal heights; in Poland the quasi-geoid is about 29–36 m above the ellipsoid." inputMode="decimal" value={t.offset} onChange={e => t.setOffset(e.target.value)} />}
  </section>;
}

function SunSection({ m }: { m: SitePaneModel }) {
  const s = m.sun, ro = m.readOnly;
  if (!s) return <StateView kind="empty" compact text="The sun study needs the building on the map (latitude and north)." primary={ro ? undefined : { label: 'Place the building', onClick: () => m.setTool('place') }} />;
  return <section className="st-sec" aria-label="Sun and shadow">
    <Input type="date" label="Date" value={s.date} onChange={e => e.target.value && s.set(e.target.value, s.time)} disabled={ro} />
    <Input type="time" label="Time (Polish time)" value={s.time} onChange={e => e.target.value && s.set(s.date, e.target.value)} disabled={ro} />
    <label className="st-range">Time of day<input type="range" min={240} max={1320} step={15} value={s.minutes} disabled={ro} onChange={e => s.slide(Number(e.target.value))} /></label>
    <Row>{([['03-21', 'March equinox'], ['06-21', 'June solstice'], ['12-21', 'December solstice']] as const).map(([d, l]) => <Button key={d} size="sm" onClick={() => s.set(`${s.date.slice(0, 4)}-${d}`, s.time)} disabled={ro}>{l}</Button>)}</Row>
    <dl className="st-dl"><dt>Sun direction / height</dt><dd>{s.azimuth}</dd><dt>Sunrise – sunset</dt><dd>{s.sunrise}</dd></dl>
    <Checkbox label="Show shadows (building and neighbours)" checked={s.shadows} onChange={s.setShadows} />
  </section>;
}

function FilesSection({ m }: { m: SitePaneModel }) {
  const f = m.files, ro = m.readOnly;
  return <section className="st-sec" aria-label="Files">
    <p className="st-meta">KML/KMZ (Google Earth), GeoJSON, GeoTIFF (terrain, orthophoto), ASC/XYZ (terrain), DXF, GML (survey maps), SHP, ZIP.</p>
    <Row><Button variant="primary" onClick={f.pick} disabled={ro || m.noSvc}>Choose a file…</Button></Row>
    {f.fromDocs.map(d => <Button key={d.name} variant="ghost" onClick={d.open} disabled={ro || m.noSvc}>From Documents: {d.name}</Button>)}
    {f.preview && <div className="st-preview" role="group" aria-label="Import preview">
      <strong>{f.preview.file.name}</strong> <span className="st-meta">{f.preview.file.format.toUpperCase()}</span>
      <Select label="Coordinate system of the file" value={f.preview.crsPick} onChange={f.setPreviewCrs} placeholder="— choose —"
        options={[{ value: '4326', label: CRS_LABEL['EPSG:4326'] }, ...GRID_CRS.map(c => ({ value: c, label: CRS_LABEL[c] }))]} />
      <ul className="st-meta">
        <li>Plots: {f.preview.file.features.filter(x => x.kind === 'parcel' && x.geometry.type === 'polygon').length}</li>
        <li>Objects: {f.preview.file.features.filter(x => x.kind !== 'parcel').length}</li>
        {f.preview.file.dem && <li>Terrain: {f.preview.file.dem.cols}×{f.preview.file.dem.rows}, {n2(f.preview.file.dem.dx)} m</li>}
        {f.preview.file.image?.corners && <li>Map image with position</li>}
        {f.preview.file.warnings.map((w, i) => <li key={i} className="warn">{w}</li>)}
      </ul>
      <Row>
        <Button variant="primary" disabled={!f.preview.crsPick} onClick={() => f.apply(true)}>Import all</Button>
        <Button disabled={!f.preview.crsPick} onClick={() => f.apply(false)}>Only objects as surroundings</Button>
        <Button variant="ghost" onClick={f.cancel}>Cancel</Button>
      </Row>
    </div>}
    <h3>Export to Google Earth</h3>
    <Row><Button onClick={() => f.exportKml(true)} disabled={!!f.canExport}>KMZ</Button><Button onClick={() => f.exportKml(false)} disabled={!!f.canExport}>KML</Button></Row>
    <p className="st-meta">{f.canExport ?? 'Plots, the building raised to its height and the neighbouring buildings.'}</p>
  </section>;
}

function GardenBits({ m }: { m: SitePaneModel }) {
  const ro = m.readOnly, g = m.garden, gs = m.gardenSel;
  return <>
    {g && <PropsSection tier="main" title={`Drawing: ${g.label}`}>
      <p className="st-meta" data-garden-hint="">{g.geom === 'point' ? 'Click on the map to plant it. Each click adds one more.'
        : g.geom === 'line' ? 'Click the points of the fence; click the last point again or press Finish.'
        : 'Click the corners on the map; click the first corner again or press Finish.'}</p>
      {g.geom !== 'point' && <Row><Button variant="primary" onClick={g.finish} disabled={ro || g.points < (g.geom === 'line' ? 2 : 3)}>Finish</Button><Button onClick={g.undoPoint} disabled={!g.points}>Undo point</Button></Row>}
      {g.points > 0 && <p className="st-meta" data-garden-summary="">{g.summary}</p>}
    </PropsSection>}
    {gs && !g && <PropsSection tier="main" title={gs.label}>
      <p className="st-meta" data-garden-size="">{gs.size}</p>
      {gs.kinds.length > 1 && <label className="st-field">What it is
        <select value={gs.kind} onChange={e => gs.setKind(e.target.value)} disabled={ro} data-garden-kind="">{gs.kinds.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
      <Row><Button onClick={gs.remove} disabled={ro} data-garden-remove="">Remove</Button></Row>
    </PropsSection>}
  </>;
}

function GardenSection({ m }: { m: SitePaneModel }) {
  return <>
    <GardenBits m={m} />
    {!m.garden && !m.gardenSel && <p className="st-meta" data-garden-start="">Pick what to draw in the Garden tab – driveway, path, terrace, lawn, planting bed, fence or tree – then click on the map. The plot, the terrain and the surroundings show underneath.</p>}
    <Balance rows={m.balance} limits={m.limits} ro={m.readOnly} />
  </>;
}

function ItemsSection({ m }: { m: SitePaneModel }) {
  if (!m.items?.length) return null;
  return <section className="st-sec" aria-labelledby="st-items-h" data-testid="st-land-items">
    <h3 id="st-items-h">Land items</h3>
    <p className="st-meta">Land is built from layers. Start with any of them and add the others when you need more detail.</p>
    <ul className="st-list">{m.items.map(it => <li key={it.kind} data-land-item={it.kind}>
      <strong>{it.name}</strong>{it.self ? ' (open)' : ''} – {it.text}{' '}
      {!it.self && it.open && <Button size="sm" variant="ghost" onClick={it.open}>Open</Button>}
      {!it.self && it.add && <Button size="sm" onClick={it.add} disabled={m.readOnly}>Add</Button>}
    </li>)}</ul>
  </section>;
}

export function SiteProps({ m }: { m: SitePaneModel }) {
  const Sec = { plot: PlotSection, layers: LayersSection, context: ContextSection, terrain: TerrainSection, sun: SunSection, files: FilesSection, garden: GardenSection }[m.topic];
  const home = m.home ?? 'plot';
  return <>
    {m.topic !== home && <div className="st-topic"><Button size="sm" variant="ghost" onClick={() => m.setTopic(home)} data-testid="st-topic-back">← {home === 'plot' ? 'Plot and building' : TOPIC_TITLE[home]}</Button><h3>{TOPIC_TITLE[m.topic]}</h3></div>}
    {m.busy && <p className="st-meta" role="status">{m.busy}</p>}
    <Sec m={m} />
    {m.topic === home && <ItemsSection m={m} />}
  </>;
}
