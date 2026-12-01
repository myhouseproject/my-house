// Inspector (E15-F02-S03, E15-F03-S04 Change type, E36-F01-S03): parameters with claim stacks and provenance
// glyphs, edited through the status rules (chips choose the claim status; protected values resist through the
// editor's decision bar). Multi-select shows common values or '— mixed —' and applies edits to all.
import { useState } from 'react';
import type { Cell, PlanSolution, Status } from '../../../kernel/api';
import type { ClaimInput, Param } from '../../../sdk';
import { fmtMm, fmtNum } from '../../../sdk';
import { InspectorHeader, InspectorRows, L, ParamRow, ProvenanceGlyph, WhyButton, type Emitted } from '../../../sdk/ui';
import { frame, kindIndex, openingOf, roomOf, wallOf } from './plan';
import { WALL_TYPES } from './presets';
import { RoomHeightPanel } from './RoomHeight';
import type { RoomHeight } from '../heights';
import { classifyRoom, ROOM_USE_LABEL, ROOM_USES } from '../../../kernel/rules/classify';

export interface InspectorProps {
  sol: PlanSolution;
  params: Map<string, Record<string, Param>>;
  selection: string[];
  locale: 'pl' | 'en';
  emit(cmd: Emitted, status?: Status): void;
  /** Past version: show values, no editing. */
  readOnly?: boolean;
  select(ids: string[]): void;
  /** Read-only source of a consumed value, e.g. a survey reading. */
  sourceOf?(id: string, param: string): { label: string; onJump?(): void } | undefined;
  /** R2 E06-F02-S10: "why is this value what it is?" for an element (host explain). */
  explain?(id: string, field?: string): void;
  /** R2 heights: effective clear heights (level default / override / reading Δ) per room. */
  heights?: RoomHeight[];
  /** Direct dispatch with an explicit claim (accept a survey reading as a bound claim). */
  send?(cmd: Emitted, claim: ClaimInput): void;
  /** B5: authored room use code and stated ventilation (from the rooms part). */
  roomMeta?(id: string): { use: string; ventilation?: 'gravity' | 'mechanical' | 'none' };
  /** B5: the project north – the floor plan's `northDeg` setting (north arrow, published on Geometry.Level). */
  north?: { deg: number; set?(deg: number): void };
}

/** Room uses offered by "Funkcja pomieszczenia" (written as the 'myhouse.use' classification the building rules read). */
const USE_OPTIONS: { code: string; label: { pl: string; en: string } }[] = [
  ...ROOM_USES.map(u => ({ code: u as string, label: ROOM_USE_LABEL[u] })),
  { code: 'habitable,kitchen', label: { pl: 'pokój z aneksem kuchennym', en: 'room with kitchenette' } },
];
const VENT_OPTIONS = [
  { code: 'auto', label: { pl: 'nieokreślona (z nazwy / okna)', en: 'not stated (name / window)' } },
  { code: 'gravity', label: { pl: 'grawitacyjna (kanał wywiewny)', en: 'gravity (extract duct)' } },
  { code: 'mechanical', label: { pl: 'mechaniczna (wentylator, rekuperacja)', en: 'mechanical (fan, MVHR)' } },
  { code: 'none', label: { pl: 'brak', en: 'none' } },
] as const;

const KIND_LABEL: Record<string, { pl: string; en: string }> = {
  exterior: { pl: 'Ściana zewnętrzna', en: 'Exterior wall' }, structural: { pl: 'Ściana konstrukcyjna', en: 'Structural wall' },
  partition: { pl: 'Ścianka działowa', en: 'Partition' }, column: { pl: 'Słup', en: 'Column' },
  window: { pl: 'Okno', en: 'Window' }, door: { pl: 'Drzwi', en: 'Door' }, passage: { pl: 'Przejście', en: 'Passage' }, niche: { pl: 'Wnęka', en: 'Niche' },
};

/** A pseudo claim stack from a solved cell when the authored parameter is not readable here. */
const asParam = (c: Cell): Param => ({ value: c.v, status: c.status === 'derived' ? 'assumed' : c.status, claims: [{ value: c.v, status: c.status === 'derived' ? 'assumed' : c.status }] });

export function Inspector(p: InspectorProps) {
  const { sol, selection, locale } = p, t = L(locale);
  if (!selection.length) return <Summary {...p} />;
  if (selection.length > 1) return <Multi {...p} />;
  const id = selection[0], w = wallOf(sol, id), o = openingOf(sol, id), r = roomOf(sol, id), ps = p.params.get(id) ?? {};
  const typeOptions = [...WALL_TYPES.map(x => ({ id: x.id, name: x.name[locale] })), ...(w && !WALL_TYPES.some(x => x.id === w.type) ? [{ id: w.type, name: w.type }] : [])];
  const del = <button type="button" className="btn sm danger" onClick={() => p.emit({ type: 'floorplan.deleteElements', payload: { ids: [id] } })}>{t('Usuń', 'Delete')}</button>;
  if (w) {
    const f = frame(w), openings = sol.openings.filter(x => x.host === w.id);
    return (
      <div className="props">
        <InspectorHeader title={w.id} kind={KIND_LABEL[w.kind]?.[locale]}><ProvenanceGlyph status={w.status} locale={locale} variant="glyph" /><WhyButton explain={p.explain && (() => p.explain!(w.id))} urn={w.id} locale={locale} /></InspectorHeader>
        <label className="field">{t('Typ ściany', 'Wall type')}
          <select disabled={p.readOnly} value={w.type} onChange={e => p.emit({ type: 'floorplan.setWallType', payload: { wall: w.id, type: e.target.value } })}>
            {typeOptions.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        {(ps.line || Math.abs(f.dir[0]) < 1e-9 || Math.abs(f.dir[1]) < 1e-9) && <ParamRow label={t('Położenie osi', 'Axis position')} p={ps.line ?? asParam({ v: Math.abs(f.dir[1]) < 1e-9 ? w.a[1] : w.a[0], status: w.status })} locale={locale} allowRelative
          source={p.sourceOf?.(id, 'line')} driven={!!sol.driven[`walls/${w.id}/line`]}
          onSet={p.readOnly ? undefined : (v, e, s, rel) => p.emit(rel ? { type: 'floorplan.moveWall', payload: { wall: w.id, delta: v, expression: e } } : { type: 'floorplan.setWallLine', payload: { wall: w.id, value: v, expression: e } }, s)} />}
        <ParamRow label={t('Grubość muru (rdzeń)', 'Core thickness')} p={ps.thickness ?? asParam({ v: w.layers.filter(l => l.fn === 'core').reduce((a, l) => a + l.thickness.v, 0) || w.thickness.v, status: w.thickness.status })} locale={locale}
          onSet={p.readOnly ? undefined : (v, e, s) => p.emit({ type: 'floorplan.setThickness', payload: { wall: w.id, value: v, expression: e } }, s)} />
        <ParamRow label={t('Długość', 'Length')} p={asParam({ v: w.length.v, status: w.status })} locale={locale} allowRelative
          onSet={p.readOnly ? undefined : (v, e, s, rel) => { const len = rel ? w.length.v + v : v; if (len >= 10) p.emit({ type: 'floorplan.setWallEnd', payload: { wall: w.id, end: 'end', length: Math.round(len * 10) / 10, expression: e } }, s); }} />
        <InspectorRows rows={[
          [t('Grubość całkowita', 'Total thickness'), fmtMm(w.thickness.v, locale)],
          [t('Kierunek', 'Direction'), Math.abs(f.dir[1]) < 1e-9 ? t('poziomy (oś X)', 'horizontal (X)') : Math.abs(f.dir[0]) < 1e-9 ? t('pionowy (oś Y)', 'vertical (Y)') : t('ukośny', 'oblique')],
          [t('Wysokość', 'Height'), `${fmtMm(w.base.v, locale)} → ${fmtMm(w.top.v, locale)}`],
          [t('Otwory', 'Openings'), openings.length ? <span>{openings.map(x => <button key={x.id} type="button" className="link" onClick={() => p.select([x.id])}>{x.id} </button>)}</span> : '—'],
        ]} />
        <div className="acts" hidden={p.readOnly}>{del}</div>
      </div>);
  }
  if (o) {
    const labels = { along: t('Początek wzdłuż ściany', 'Start along wall'), width: t('Szerokość', 'Width'), sill: t('Dół (parapet)', 'Sill'), head: t('Góra (nadproże)', 'Head') };
    return (
      <div className="props">
        <InspectorHeader title={o.id} kind={KIND_LABEL[o.kind]?.[locale]}><ProvenanceGlyph status={o.status} locale={locale} variant="glyph" /><WhyButton explain={p.explain && (() => p.explain!(o.id))} urn={o.id} locale={locale} /></InspectorHeader>
        {(['along', 'width', 'sill', 'head'] as const).map(k => (
          <ParamRow key={k} label={labels[k]} p={ps[k] ?? asParam(o[k])} locale={locale} allowRelative={k === 'along'} source={p.sourceOf?.(id, k)}
            onSet={p.readOnly ? undefined : (v, e, s, rel) => p.emit(rel ? { type: 'floorplan.moveOpening', payload: { opening: o.id, delta: v, expression: e } } : { type: 'floorplan.setOpeningParam', payload: { opening: o.id, param: k, value: v, expression: e } }, s)} />))}
        <InspectorRows rows={[
          [t('Ściana', 'Wall'), <button type="button" className="link" onClick={() => p.select([o.host])}>{o.host}</button>],
          [t('Pomieszczenia', 'Rooms'), o.rooms.join(', ') || '—'],
          [t('Wysokość otworu', 'Opening height'), fmtMm(o.head.v - o.sill.v, locale)],
        ]} />
        <div className="acts" hidden={p.readOnly}>
          {o.kind === 'door' && <>
            <button type="button" className="btn sm" onClick={() => p.emit({ type: 'floorplan.flipOpening', payload: { opening: o.id, swing: 'L' } })}>{t('Zawias lewy', 'Hinge left')}</button>
            <button type="button" className="btn sm" onClick={() => p.emit({ type: 'floorplan.flipOpening', payload: { opening: o.id, swing: 'R' } })}>{t('Zawias prawy', 'Hinge right')}</button>
          </>}
          <button type="button" className="btn sm" onClick={() => p.emit({ type: 'floorplan.flipOpening', payload: { opening: o.id, side: -1 } })}>{t('Odwróć stronę', 'Flip side')}</button>
          {del}
        </div>
      </div>);
  }
  if (r) return <RoomPanel key={r.id} {...p} id={r.id} />;   // key: fresh name/number fields per room
  const fz = sol.frozen.find(x => x.id === id);
  if (fz) return <div className="props"><InspectorHeader title={fz.id} kind={t('zamrożona (z dowodu)', 'frozen (from evidence)')} /><p className="note">{fz.reason || t('Geometria przyjęta wprost z dowodu.', 'Geometry taken as-is from evidence.')}</p></div>;
  return <div className="props empty"><p>{id}</p></div>;
}

function RoomPanel(p: InspectorProps & { id: string }) {
  const { locale } = p, t = L(locale), r = roomOf(p.sol, p.id)!;
  const [name, setName] = useState(r.name), [num, setNum] = useState(String(r.number));
  const cellRow = (label: string, c: Cell, unit: string, digits = 2): [string, React.ReactNode] => [label, <span className="num">{fmtNum(c.v, locale, digits)} {unit} <ProvenanceGlyph status={c.status} locale={locale} variant="glyph" /></span>];
  return (
    <div className="props">
      <InspectorHeader title={`${r.id} · ${r.name}`}><ProvenanceGlyph status={r.status} locale={locale} variant="glyph" /><WhyButton explain={p.explain && (() => p.explain!(r.id, 'area_m2'))} urn={r.id} locale={locale} /></InspectorHeader>
      <form className="inline-set" onSubmit={e => { e.preventDefault(); const n = Number(num); p.emit({ type: 'floorplan.setRoom', payload: { room: r.id, ...(name.trim() && name !== r.name ? { name: name.trim() } : {}), ...(Number.isInteger(n) && n > 0 && n !== r.number ? { number: n } : {}) } }); }}>
        <label className="field">{t('Nazwa', 'Name')}<input value={name} onChange={e => setName(e.target.value)} /></label>
        <div className="row">
          <label className="field">{t('Numer', 'Number')}<input value={num} inputMode="numeric" onChange={e => setNum(e.target.value)} /></label>
        </div>
        <button className="btn sm primary" hidden={p.readOnly}>{t('Zapisz', 'Save')}</button>
      </form>
      {(() => {
        const meta = p.roomMeta?.(r.id) ?? { use: '' }, fromName = classifyRoom(r.name).uses;
        const auto = fromName.length ? fromName.map(u => ROOM_USE_LABEL[u][locale]).join(' + ') : t('nieznana', 'unknown');
        return <>
          <label className="field">{t('Funkcja pomieszczenia', 'Room use')}
            <select data-room-use disabled={p.readOnly} value={meta.use} onChange={e => p.emit({ type: 'floorplan.setRoom', payload: { room: r.id, use: e.target.value } })}>
              <option value="">{t(`z nazwy: ${auto}`, `from the name: ${auto}`)}</option>
              {USE_OPTIONS.map(o => <option key={o.code} value={o.code}>{o.label[locale]}</option>)}
              {meta.use && !USE_OPTIONS.some(o => o.code === meta.use) && <option value={meta.use}>{meta.use}</option>}
            </select>
          </label>
          <label className="field">{t('Wentylacja', 'Ventilation')}
            <select data-room-ventilation disabled={p.readOnly} value={meta.ventilation ?? 'auto'} onChange={e => p.emit({ type: 'floorplan.setRoom', payload: { room: r.id, ventilation: e.target.value } })}>
              {VENT_OPTIONS.map(o => <option key={o.code} value={o.code}>{o.label[locale]}</option>)}
            </select>
          </label>
        </>;
      })()}
      {p.heights && p.send && <RoomHeightPanel sol={p.sol} rooms={[r.id]} heights={p.heights} params={p.params} locale={locale} readOnly={p.readOnly} emit={p.emit} send={p.send} explain={p.explain} />}
      <InspectorRows rows={[
        cellRow(t('Pole', 'Area'), r.area_m2, 'm²'), cellRow(t('Obwód', 'Perimeter'), r.perimeter_m, 'm'), cellRow(t('Kubatura', 'Volume'), r.volume_m3, 'm³'),
        [t('Narożniki', 'Corners'), r.corners.map(c => c.name).join(' ') || '—'],
        [t('Otwory', 'Openings'), r.openings.length ? <span>{r.openings.map(x => <button key={x} type="button" className="link" onClick={() => p.select([x])}>{x} </button>)}</span> : '—'],
      ]} />
      <p className="hint">⨍ {t('Obrys i pole wynikają ze ścian – przesuń ścianę, a pole przeliczy się samo.', 'Outline and area follow the walls – move a wall and the area updates.')}</p>
      <div className="acts" hidden={p.readOnly}><button type="button" className="btn sm danger" onClick={() => p.emit({ type: 'floorplan.deleteElements', payload: { ids: [r.id] } })}>{t('Usuń', 'Delete')}</button></div>
    </div>);
}

function Multi(p: InspectorProps) {
  const { sol, selection, locale } = p, t = L(locale), kind = kindIndex(sol);
  const walls = selection.map(id => wallOf(sol, id)).filter((w): w is NonNullable<typeof w> => !!w);
  const ops = selection.map(id => openingOf(sol, id)).filter((o): o is NonNullable<typeof o> => !!o);
  const rooms = selection.filter(id => !!roomOf(sol, id));
  const counts = new Map<string, number>(); for (const id of selection) counts.set(kind(id), (counts.get(kind(id)) ?? 0) + 1);
  const KN: Record<string, string> = { wall: t('ściany', 'walls'), opening: t('otwory', 'openings'), room: t('pomieszczenia', 'rooms'), frozen: t('zamrożone', 'frozen'), other: t('inne', 'other') };
  const common = (vals: number[]) => vals.every(v => Math.abs(v - vals[0]) < 0.05) ? vals[0] : null;
  const thick = common(walls.map(w => w.thickness.v)), type = walls.every(w => w.type === walls[0]?.type) ? walls[0]?.type : '';
  return (
    <div className="props">
      <InspectorHeader title={t(`Zaznaczono ${selection.length}`, `${selection.length} selected`)} kind={[...counts].map(([k, n]) => `${n} ${KN[k] ?? k}`).join(', ')} />
      {walls.length > 0 && <>
        <label className="field">{t('Typ ścian', 'Wall type')}
          <select value={type} onChange={e => walls.forEach(w => p.emit({ type: 'floorplan.setWallType', payload: { wall: w.id, type: e.target.value } }))}>
            {!type && <option value="">{t('— mieszane —', '— mixed —')}</option>}
            {WALL_TYPES.map(x => <option key={x.id} value={x.id}>{x.name[locale]}</option>)}
            {type && !WALL_TYPES.some(x => x.id === type) && <option value={type}>{type}</option>}
          </select>
        </label>
        <ParamRow label={t('Grubość', 'Thickness')} p={thick !== null ? asParam({ v: thick, status: walls[0].thickness.status }) : undefined} mixed={thick === null} locale={locale}
          onSet={p.readOnly ? undefined : (v, e, s) => walls.forEach(w => p.emit({ type: 'floorplan.setThickness', payload: { wall: w.id, value: v, expression: e } }, s))} />
      </>}
      {ops.length > 0 && (['width', 'sill', 'head'] as const).map(k => {
        const c = common(ops.map(o => o[k].v));
        return <ParamRow key={k} label={{ width: t('Szerokość otworów', 'Opening width'), sill: t('Parapet', 'Sill'), head: t('Nadproże', 'Head') }[k]} p={c !== null ? asParam({ v: c, status: ops[0][k].status }) : undefined} mixed={c === null} locale={locale}
          onSet={p.readOnly ? undefined : (v, e, s) => ops.forEach(o => p.emit({ type: 'floorplan.setOpeningParam', payload: { opening: o.id, param: k, value: v, expression: e } }, s))} />;
      })}
      {rooms.length > 0 && p.heights && p.send && <RoomHeightPanel sol={sol} rooms={rooms} heights={p.heights} params={p.params} locale={locale} readOnly={p.readOnly} emit={p.emit} send={p.send} explain={p.explain} />}
      <div className="acts" hidden={p.readOnly}>
        <button type="button" className="btn sm" onClick={() => p.select([])}>{t('Wyczyść zaznaczenie', 'Clear selection')}</button>
        <button type="button" className="btn sm danger" onClick={() => p.emit({ type: 'floorplan.deleteElements', payload: { ids: selection } })}>{t('Usuń wszystkie', 'Delete all')}</button>
      </div>
    </div>);
}

function Summary({ sol, locale, emit, readOnly, heights, north }: InspectorProps) {
  const t = L(locale), area = sol.rooms.reduce((s, r) => s + r.area_m2.v, 0);
  const lv = sol.level, overrides = (heights ?? []).filter(h => h.override).length;
  const levelRow = (label: string, c: Cell, key: 'ceiling' | 'elevation' | 'slab' | 'wallTop', allowZero = false) => (
    <ParamRow key={key} label={label} p={asParam(c)} locale={locale}
      onSet={readOnly ? undefined : (v, e, _s, rel) => { const value = rel ? c.v + v : v; if (allowZero ? value >= 0 || key === 'elevation' : value > 0) emit({ type: 'floorplan.setLevel', payload: { [key]: value }, label: `${label} = ${value}${e && e !== String(value) ? ` („${e}”)` : ''}` }); }} allowRelative />);
  return (
    <div className="props empty">
      <InspectorHeader title={sol.level.name} kind={t('kondygnacja', 'level')} />
      <div className="fp-level">
        {levelRow(t('Wysokość w świetle (domyślna)', 'Clear height (default)'), lv.ceiling, 'ceiling')}
        <p className="hint">{overrides ? t(`${sol.rooms.length - overrides} z ${sol.rooms.length} pomieszczeń dziedziczy tę wartość; ${overrides} ma własną.`, `${sol.rooms.length - overrides} of ${sol.rooms.length} rooms inherit it; ${overrides} have their own.`) : t('Wszystkie pomieszczenia dziedziczą tę wartość. Kliknij etykietę pomieszczenia, aby nadać mu własną.', 'All rooms inherit this value. Click a room tag to give it its own.')}</p>
        {(() => {
          // rooms that store the same value as the level default (typical after import) – one click makes them inherit
          const same = (heights ?? []).filter(h => h.override && Math.abs(h.value - lv.ceiling.v) < 0.5 && h.status !== 'measured' && h.status !== 'ordered');
          return !readOnly && same.length > 0 && <button type="button" className="btn sm" onClick={() => emit({ type: 'floorplan.setRoomHeights', payload: { rooms: same.map(h => h.room), reset: true } })}>
            {t(`Niech ${same.length} pomieszcz. z tą samą wartością dziedziczy domyślną`, `Make ${same.length} room(s) with the same value inherit the default`)}</button>;
        })()}
        {levelRow(t('Rzędna posadzki (FFL)', 'Floor level (FFL)'), lv.elevation, 'elevation', true)}
        {levelRow(t('Grubość stropu', 'Slab thickness'), lv.slab, 'slab', true)}
        {levelRow(t('Góra ścian', 'Wall top'), lv.wallTop, 'wallTop')}
      </div>
      {north && <div className="fp-north">
        <label className="field">{t('Północ rzutu [°]', 'Plan north [°]')}
          <input key={north.deg} data-plan-north type="number" step="any" defaultValue={north.deg} disabled={readOnly || !north.set}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            onBlur={e => { const v = Number(e.target.value.replace(',', '.')); if (Number.isFinite(v) && Math.abs(v - north.deg) > 1e-9) north.set?.(((v % 360) + 360) % 360); }} />
        </label>
        <p className="hint">{t('Kierunek północy na rysunku, w stopniach zgodnie z ruchem wskazówek zegara od góry. Jedna północ projektu: strzałka na rzucie, osadzenie budynku na działce i nazwy elewacji.', 'Direction of north on the drawing, degrees clockwise from up. One project north: the plan arrow, the placement on the plot and the elevation names.')}</p>
      </div>}
      <InspectorRows rows={[
        [t('Ściany', 'Walls'), <span data-testid="fp-count-walls">{sol.walls.length}</span>], [t('Otwory', 'Openings'), String(sol.openings.length)], [t('Pomieszczenia', 'Rooms'), <span data-testid="fp-count-rooms">{sol.rooms.length}</span>],
        [t('Pole pomieszczeń', 'Room area'), <span className="num">{fmtNum(area, locale, 2)} m² <ProvenanceGlyph status="derived" locale={locale} variant="glyph" /></span>],
      ]} />
      {sol.problems.length > 0 && <ul className="problems">{sol.problems.map((x, i) => {
        // a closed area without a room gets a one-click fix (same command as the Room tool's click)
        const at = x.code === 'face-no-seed' ? x.params?.map(String).find(q => q.startsWith('at/'))?.slice(3).split(',').map(Number) : undefined;
        const fix = at && at.length === 2 && at.every(Number.isFinite) && !readOnly ? () => emit({ type: 'floorplan.addRoom', payload: {
          number: Math.max(0, ...sol.rooms.map(r => Number((r as { number?: number }).number) || 0)) + 1, name: t('Pomieszczenie', 'Room'), seed: [at[0], at[1]] } }) : undefined;
        return <li key={i} className={x.severity}>{x.message[locale]}{fix && <> <button type="button" className="btn sm" data-testid="fp-place-room" onClick={fix}>{t('Wstaw pomieszczenie', 'Place a room')}</button></>}</li>;
      })}</ul>}
      <p className="hint">{t('Kliknij element, aby go zaznaczyć. Ściany przeciągnij albo wpisz wymiar (np. +52,6). Strzałki: 10 mm, Shift: 1 mm. „?” – skróty.', 'Click an element to select it. Drag walls or type a dimension (e.g. +52.6). Arrows: 10 mm, Shift: 1 mm. "?" – shortcuts.')}</p>
    </div>);
}
