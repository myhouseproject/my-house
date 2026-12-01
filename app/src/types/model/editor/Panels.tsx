// Inspector panels of the building model editor: selection (owner banner + in-place edits routed to the owner),
// Roof / Slab / Stair tools, section box and saved views. All writes go through the callbacks (commands).
import { useState, type ReactNode } from 'react';
import { fmtMm, type ParsedLength } from '../../../sdk';
import { DecisionBar, ValueBox, type ResistDecision } from '../../../sdk/ui';
import type { ClipBox } from '../scene/caps';
import type { LevelInfo, LevelOpening, LevelWall } from '../scene/levels';
import { SIDES, roofPayload, type RoofDraft, type Side, type SlabDraft } from '../scene/roof';
import type { RouteCheck } from '../scene/routing';
import { routeExplanation } from '../scene/routing';
import { flights, stairPayload, type StairDraft } from '../scene/stair';
import type { SavedView } from '../scene/views';
import { LengthField, Seg, SelectField } from './fields';

type T = (pl: string, en: string) => string;

export function OwnerBanner({ ownerLabel, route, t, onOpen }: { ownerLabel: string; route: RouteCheck; t: T; onOpen?(): void }) {
  return (
    <div className={`me-owner${route.ok ? '' : ' is-blocked'}`} role="note">
      <div><b>{t('Właściciel', 'Owned by')}: {ownerLabel}</b> — {route.ok ? t('edycja zapisuje się tam', 'editing writes there') : t('edycja niedostępna', 'editing unavailable')}</div>
      {!route.ok && <div className="me-owner__why">{routeExplanation(route, t)}</div>}
      {onOpen && <button type="button" className="link" onClick={onOpen}>{t('Otwórz rzut', 'Open the plan')} ↗</button>}
    </div>);
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return <section className="me-sec"><header className="me-sec__head"><h3 className="caps">{title}</h3>{actions}</header>{children}</section>;
}

const STATUS_PL: Record<string, string> = { measured: 'pomiar', ordered: 'zamówione', project: 'projekt', assumed: 'założenie', derived: 'wyliczone', to_verify: 'do sprawdzenia' };

export function WallPanel({ wall, level, route, t, locale, pending, onDecide, onMove, onThickness, dragDelta }: {
  wall: LevelWall; level: LevelInfo; route: RouteCheck; t: T; locale: 'pl' | 'en';
  pending: { reason: string } | null; onDecide(c: ResistDecision): void;
  onMove(v: ParsedLength): void; onThickness(v: number): void; dragDelta: number | null;
}) {
  const normal = wall.axis === 'x' ? 'Y' : 'X';
  return (
    <>
      <dl className="me-kv">
        <dt>{t('Kondygnacja', 'Level')}</dt><dd>{level.name}</dd>
        <dt>{t('Rodzaj', 'Kind')}</dt><dd>{wall.kind === 'partition' ? t('ścianka działowa', 'partition') : wall.kind === 'column' ? t('słup', 'column') : t('ściana konstrukcyjna', 'structural wall')}</dd>
        <dt>{t('Długość', 'Length')}</dt><dd className="num">{fmtMm(wall.length, locale)}</dd>
        <dt>{t('Grubość', 'Thickness')}</dt><dd className="num">{fmtMm(wall.thickness, locale)}</dd>
        <dt>{t('Wysokość', 'Height')}</dt><dd className="num">{fmtMm(wall.zTop - wall.zBottom, locale)}</dd>
        <dt>{t('Status', 'Status')}</dt><dd>{locale === 'pl' ? STATUS_PL[wall.status] ?? wall.status : wall.status}</dd>
      </dl>
      <p className="hint">{t(`Przeciągnij pomarańczową strzałkę (oś ${normal}) albo wpisz przesunięcie: +52,6 przesuwa w stronę +${normal}. Shift = co 1 mm, Alt = co 50 mm.`, `Drag the orange arrow (${normal} axis) or type a shift: +52.6 moves towards +${normal}. Shift = 1 mm steps, Alt = 50 mm.`)}</p>
      {dragDelta !== null && <div className="me-live" aria-live="polite">Δ {dragDelta > 0 ? '+' : ''}{fmtMm(dragDelta, locale)}</div>}
      {pending && <DecisionBar reason={pending.reason} locale={locale} onDecide={onDecide} />}
      <ValueBox target={t('Przesuń ścianę', 'Move wall')} disabled={!route.ok || !!pending} locale={locale} resetKey={wall.urn}
        onValue={v => onMove(v.relative ? v : { ...v, relative: true })} />
      <LengthField label={t('Grubość (rdzeń)', 'Thickness (core)')} value={wall.thickness} locale={locale} min={20} max={1500} disabled={!route.ok || !!pending} onChange={onThickness} />
    </>);
}

export function OpeningPanel({ opening, route, t, locale, onMove }: { opening: LevelOpening; route: RouteCheck; t: T; locale: 'pl' | 'en'; onMove(v: ParsedLength): void }) {
  return (
    <>
      <dl className="me-kv">
        <dt>{t('Rodzaj', 'Type')}</dt><dd>{opening.type === 'window' ? t('okno', 'window') : opening.type === 'door' ? t('drzwi', 'door') : t('przejście', 'passage')}</dd>
        <dt>{t('Szerokość', 'Width')}</dt><dd className="num">{fmtMm(opening.width, locale)}</dd>
        <dt>{t('Parapet', 'Sill')}</dt><dd className="num">{fmtMm(opening.sill, locale)}</dd>
        <dt>{t('Nadproże', 'Head')}</dt><dd className="num">{fmtMm(opening.head, locale)}</dd>
        <dt>{t('W ścianie', 'Host wall')}</dt><dd>{opening.host}</dd>
      </dl>
      <ValueBox target={t('Przesuń otwór wzdłuż ściany', 'Move opening along wall')} disabled={!route.ok} locale={locale} resetKey={opening.urn} onValue={v => onMove(v.relative ? v : { ...v, relative: true })} />
    </>);
}

// ---------- roof ----------
const SIDE_LABEL: Record<Side, { pl: string; en: string }> = { N: { pl: 'Krawędź górna rzutu', en: 'Plan top edge' }, E: { pl: 'Krawędź prawa rzutu', en: 'Plan right edge' }, S: { pl: 'Krawędź dolna rzutu', en: 'Plan bottom edge' }, W: { pl: 'Krawędź lewa rzutu', en: 'Plan left edge' } };

export function RoofPanel({ draft, levels, t, locale, route, dirty, onChange, onApply }: {
  draft: RoofDraft; levels: LevelInfo[]; t: T; locale: 'pl' | 'en'; route: RouteCheck; dirty: boolean; onChange(d: RoofDraft): void; onApply(): void;
}) {
  const m = roofPayload(draft);
  const set = (side: Side, patch: Partial<RoofDraft['edges'][number]>) => onChange({ ...draft, edges: draft.edges.map(e => (e.side === side ? { ...e, ...patch } : e)) });
  const preset = (kind: 'gable-x' | 'gable-y' | 'hip' | 'mono' | 'flat') => {
    const p = draft.edges[0]?.pitchDeg || 38, o = draft.edges[0]?.overhang ?? 500;
    const slope: Record<Side, boolean> = kind === 'hip' ? { N: true, E: true, S: true, W: true } : kind === 'gable-x' ? { N: true, S: true, E: false, W: false } : kind === 'gable-y' ? { N: false, S: false, E: true, W: true } : kind === 'mono' ? { N: false, E: false, S: true, W: false } : { N: false, E: false, S: false, W: false };
    onChange({ ...draft, edges: SIDES.map(side => ({ side, slope: slope[side], pitchDeg: kind === 'flat' ? 0 : p, overhang: o })) });
  };
  const reason = !m.ok ? { 'pitch-differs': t('Różne spadki na krawędziach – polecenie model.putRoof przyjmuje jeden spadek (zgłoszono rozszerzenie).', 'Different pitches per edge – model.putRoof takes one pitch (extension requested).'),
    'overhang-differs': t('Różne okapy na krawędziach – polecenie model.putRoof przyjmuje jeden okap (zgłoszono rozszerzenie).', 'Different overhangs per edge – model.putRoof takes one overhang (extension requested).'),
    'adjacent-slopes': t('Dwie sąsiednie połacie bez pozostałych nie tworzą dachu dwu-, cztero- ani jednospadowego.', 'Two adjacent slopes alone are not a gable, hip or mono roof.'),
    'pitch-range': t('Spadek musi być między 1° a 75°.', 'Pitch must be between 1° and 75°.') }[m.reason] : '';
  return (
    <>
      <SelectField label={t('Kondygnacja (dach na jej ścianach)', 'Level (roof on its walls)')} value={draft.level} options={levels.map(l => ({ value: l.id, label: l.name }))} onChange={v => onChange({ ...draft, level: v })} />
      <div className="me-presets" role="group" aria-label={t('Typ dachu', 'Roof type')}>
        <button type="button" className="btn sm" onClick={() => preset('gable-x')}>{t('Dwuspadowy ↔', 'Gable ↔')}</button>
        <button type="button" className="btn sm" onClick={() => preset('gable-y')}>{t('Dwuspadowy ↕', 'Gable ↕')}</button>
        <button type="button" className="btn sm" onClick={() => preset('hip')}>{t('Czterospadowy', 'Hip')}</button>
        <button type="button" className="btn sm" onClick={() => preset('mono')}>{t('Jednospadowy', 'Mono')}</button>
        <button type="button" className="btn sm" onClick={() => preset('flat')}>{t('Płaski', 'Flat')}</button>
      </div>
      <table className="me-edges">
        <thead><tr><th>{t('Krawędź', 'Edge')}</th><th>{t('Połać', 'Slope')}</th><th>{t('Spadek °', 'Pitch °')}</th><th>{t('Okap mm', 'Overhang mm')}</th></tr></thead>
        <tbody>{draft.edges.map(e => (
          <tr key={e.side}>
            <th scope="row" title={SIDE_LABEL[e.side][locale]}>{e.side}</th>
            <td><input type="checkbox" checked={e.slope} aria-label={t(`Połać na krawędzi ${e.side}`, `Slope on edge ${e.side}`)} onChange={x => set(e.side, { slope: x.target.checked })} /></td>
            <td><input className="me-num" type="number" min={0} max={75} step={1} value={e.pitchDeg} disabled={!e.slope} aria-label={t(`Spadek ${e.side}`, `Pitch ${e.side}`)} onChange={x => set(e.side, { pitchDeg: Number(x.target.value) })} /></td>
            <td><input className="me-num" type="number" min={0} max={2000} step={10} value={e.overhang} aria-label={t(`Okap ${e.side}`, `Overhang ${e.side}`)} onChange={x => set(e.side, { overhang: Number(x.target.value) })} /></td>
          </tr>))}
        </tbody>
      </table>
      <p className="hint">{m.ok ? t(`Polecenie: dach ${({ gable: 'dwuspadowy', hip: 'czterospadowy', mono: 'jednospadowy', flat: 'płaski' } as const)[m.roof.kind]}, ${m.roof.pitchDeg}°, okap ${m.roof.overhang} mm. Obrys z zewnętrznych ścian – dach przebuduje się, gdy ściany się przesuną.`, `Command: ${m.roof.kind} roof, ${m.roof.pitchDeg}°, overhang ${m.roof.overhang} mm. Footprint follows the outer walls, so the roof rebuilds when walls move.`) : ''}</p>
      {!m.ok && <p className="me-warn" role="alert">{reason}</p>}
      {!route.ok && <p className="me-warn">{routeExplanation(route, t)}</p>}
      <p className="hint">{t('Materiał pokrycia: z wejścia Biblioteka (R2) – na razie domyślny.', 'Covering material: from the Library input (R2) – default for now.')}</p>
      <button type="button" className="btn primary" disabled={!m.ok || !route.ok || !dirty} onClick={onApply}>{dirty ? t('Zapisz dach', 'Save roof') : t('Zapisano', 'Saved')}</button>
    </>);
}

export function SlabPanel({ draft, levels, rooms, t, locale, route, dirty, onChange, onApply, error, autoSlabs, onAutoSlabs }: {
  draft: SlabDraft & { loop?: unknown }; levels: LevelInfo[]; rooms: { urn: string; label: string }[]; t: T; locale: 'pl' | 'en'; route: RouteCheck; dirty: boolean; onChange(d: SlabDraft): void; onApply(): void; error: string | null;
  autoSlabs: boolean; onAutoSlabs(on: boolean): void;
}) {
  return (
    <>
      <SelectField label={draft.over ? t('Kondygnacja (strop nad nią)', 'Level (slab above it)') : t('Kondygnacja (strop pod nią)', 'Level (slab below it)')} value={draft.level} options={levels.map(l => ({ value: l.id, label: l.name }))} onChange={v => onChange({ ...draft, level: v })} />
      <label className="me-check"><input type="checkbox" checked={!!draft.over} onChange={e => onChange({ ...draft, over: e.target.checked || undefined })} /> {t('Strop nad kondygnacją (pod dachem, spód na wysokości pomieszczeń)', 'Slab above the level (under the roof, underside at room height)')}</label>
      <LengthField label={t('Grubość', 'Thickness')} value={draft.thickness} min={50} max={1000} locale={locale} onChange={v => onChange({ ...draft, thickness: v })} />
      <SelectField label={t('Obrys', 'Boundary')} value={draft.boundary} onChange={v => onChange({ ...draft, boundary: v })}
        options={[{ value: 'outer-core', label: t('Zewnętrzne lico rdzenia ścian', 'Outer core face of walls') }, { value: 'outer-finish', label: t('Zewnętrzne lico wykończenia', 'Outer finish face') }, { value: 'room', label: draft.loop && !draft.room ? t('Własny obrys', 'Own outline') : t('Obrys pomieszczenia', 'Room outline') }]} />
      {draft.boundary === 'room' && <SelectField label={t('Pomieszczenie', 'Room')} value={draft.room ?? ''} options={[{ value: '', label: '—' }, ...rooms.map(r => ({ value: r.urn, label: r.label }))]} onChange={v => onChange({ ...draft, room: v || undefined })} />}
      {draft.holes?.length ? <p className="hint">{t(`Otwory w stropie: ${draft.holes.length} (np. nad schodami).`, `Holes: ${draft.holes.length} (e.g. above stairs).`)}</p> : null}
      {error && <p className="me-warn" role="alert">{error}</p>}
      {!route.ok && <p className="me-warn">{routeExplanation(route, t)}</p>}
      <button type="button" className="btn primary" disabled={!!error || !route.ok || !dirty} onClick={onApply}>{dirty ? t('Zapisz strop', 'Save slab') : t('Zapisano', 'Saved')}</button>
      <label className="me-check"><input type="checkbox" checked={autoSlabs} onChange={e => onAutoSlabs(e.target.checked)} /> {t('Stropy automatyczne: pod kondygnacjami bez własnego stropu i nad najwyższą (strop nad parterem / pod dachem)', 'Automatic slabs: under levels without an own slab and above the top one (ceiling under the roof)')}</label>
    </>);
}

export function StairPanel({ draft, levels, t, locale, route, dirty, picking, onPick, onChange, onApply, height }: {
  draft: StairDraft; levels: LevelInfo[]; t: T; locale: 'pl' | 'en'; route: RouteCheck; dirty: boolean; picking: boolean; onPick(): void; onChange(d: StairDraft): void; onApply(): void; height: number;
}) {
  const p = stairPayload(draft), f = flights(draft), rh = height / draft.risers;
  const err = !p.ok ? { width: t('Szerokość biegu 600–3000 mm.', 'Flight width 600–3000 mm.'), going: t('Głębokość stopnia 200–400 mm.', 'Going 200–400 mm.'), risers: t('Liczba podstopni 2–40.', 'Risers 2–40.'), 'same-level': t('Wybierz inną kondygnację docelową.', 'Choose another target level.') }[p.reason] : null;
  const rule = 2 * rh + draft.going;
  return (
    <>
      <SelectField label={t('Z kondygnacji', 'From level')} value={draft.from} options={levels.map(l => ({ value: l.id, label: l.name }))} onChange={v => onChange({ ...draft, from: v })} />
      <SelectField label={t('Na kondygnację', 'To level')} value={draft.to} options={[{ value: '', label: '—' }, ...levels.filter(l => l.id !== draft.from).map(l => ({ value: l.id, label: l.name }))]} onChange={v => onChange({ ...draft, to: v })} />
      <Seg label={t('Kształt', 'Shape')} value={draft.kind} onChange={v => onChange({ ...draft, kind: v })}
        options={[{ value: 'straight', label: t('Prosty', 'Straight') }, { value: 'L', label: 'L' }, { value: 'U', label: 'U' }]} />
      <div className="me-row">
        <LengthField label="X" value={draft.start[0]} locale={locale} onChange={v => onChange({ ...draft, start: [v, draft.start[1]] })} />
        <LengthField label="Y" value={draft.start[1]} locale={locale} onChange={v => onChange({ ...draft, start: [draft.start[0], v] })} />
      </div>
      <button type="button" className={`btn sm${picking ? ' primary' : ''}`} aria-pressed={picking} onClick={onPick}>{picking ? t('Kliknij w rzucie lub na podłodze 3D…', 'Click in the plan or on a 3D floor…') : t('Wskaż początek', 'Pick start point')}</button>
      <SelectField label={t('Kierunek wejścia', 'Direction up')} value={draft.dir} onChange={v => onChange({ ...draft, dir: v })}
        options={[{ value: '+x', label: t('w prawo (+X)', 'right (+X)') }, { value: '-x', label: t('w lewo (−X)', 'left (−X)') }, { value: '+y', label: t('w dół rzutu (+Y)', 'down the plan (+Y)') }, { value: '-y', label: t('w górę rzutu (−Y)', 'up the plan (−Y)') }]} />
      {draft.kind !== 'straight' && <Seg label={t('Skręt', 'Turn')} value={draft.turn} onChange={v => onChange({ ...draft, turn: v })} options={[{ value: 'left', label: t('w lewo', 'left') }, { value: 'right', label: t('w prawo', 'right') }]} />}
      <div className="me-row">
        <LengthField label={t('Szerokość', 'Width')} value={draft.width} min={600} max={3000} locale={locale} onChange={v => onChange({ ...draft, width: v })} />
        <LengthField label={t('Stopień', 'Going')} value={draft.going} min={200} max={400} locale={locale} onChange={v => onChange({ ...draft, going: v })} />
      </div>
      <LengthField label={t('Podstopnie', 'Risers')} unit={t('szt.', 'pcs')} value={draft.risers} min={2} max={40} locale={locale} onChange={v => onChange({ ...draft, risers: Math.round(v) })} />
      <p className="hint">{t(`Wysokość ${fmtMm(height, locale)} → podstopień ${fmtMm(rh, locale)}; biegi: ${f.join(' + ')} stopni. 2h+s = ${Math.round(rule)} mm ${rule >= 600 && rule <= 650 ? '✓' : '(zalecane 600–650)'}.`,
        `Height ${fmtMm(height, locale)} → riser ${fmtMm(rh, locale)}; flights: ${f.join(' + ')} treads. 2R+G = ${Math.round(rule)} mm ${rule >= 600 && rule <= 650 ? '✓' : '(600–650 recommended)'}.`)}</p>
      <p className="hint">{t('Otwór w stropie nad schodami model wycina automatycznie.', 'The model cuts the slab hole above the stair automatically.')}</p>
      {err && <p className="me-warn" role="alert">{err}</p>}
      {!route.ok && <p className="me-warn">{routeExplanation(route, t)}</p>}
      <button type="button" className="btn primary" disabled={!p.ok || !route.ok || !dirty} onClick={onApply}>{dirty ? t('Zapisz schody', 'Save stair') : t('Zapisano', 'Saved')}</button>
    </>);
}

// ---------- section box ----------
export function SectionPanel({ box, t, locale, onChange, onReset }: { box: ClipBox; t: T; locale: 'pl' | 'en'; onChange(b: ClipBox): void; onReset(): void }) {
  const axes = ['X', 'Y', 'Z'];
  const set = (end: 'min' | 'max', k: number, mm: number) => {
    const b: ClipBox = { min: [...box.min], max: [...box.max] };
    b[end][k] = mm / 1000;
    if (b.max[k] - b.min[k] < 0.1) return;
    onChange(b);
  };
  return (
    <>
      <p className="hint">{t('Przeciągnij niebieskie uchwyty na ścianach ramki albo wpisz granice.', 'Drag the blue handles on the box faces or type the limits.')}</p>
      {axes.map((a, k) => (
        <div className="me-row" key={a}>
          <LengthField label={`${a} min`} value={Math.round(box.min[k] * 1000)} locale={locale} onChange={v => set('min', k, v)} />
          <LengthField label={`${a} max`} value={Math.round(box.max[k] * 1000)} locale={locale} onChange={v => set('max', k, v)} />
        </div>))}
      <button type="button" className="btn sm" onClick={onReset}>{t('Dopasuj do modelu', 'Fit to model')}</button>
    </>);
}

export function ViewsPanel({ views, t, lens, onLens, correction, onCorrection, onSave, onApply, onDelete, legacy, onImport, readOnly }: {
  views: SavedView[]; t: T; lens: number; onLens(mm: number): void; correction: boolean; onCorrection(on: boolean): void;
  onSave(name: string): void; onApply(v: SavedView): void; onDelete(id: string): void; legacy: number; onImport(): void; readOnly: boolean;
}) {
  const [name, setName] = useState('');
  const lensOf = (fov: number) => Math.round(12 / Math.tan((fov * Math.PI) / 360));
  return (
    <>
      <form className="me-row" onSubmit={e => { e.preventDefault(); if (name.trim()) { onSave(name.trim()); setName(''); } }}>
        <input className="me-text" value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={t('Nazwa ujęcia, np. Łazienka od drzwi', 'View name, e.g. Bathroom from the door')} aria-label={t('Nazwa widoku', 'View name')} disabled={readOnly} />
        <button className="btn sm primary" disabled={!name.trim() || readOnly}>{t('Zapisz', 'Save')}</button>
      </form>
      <div className="me-row">
        <label className="me-check">{t('Obiektyw', 'Lens')}
          <select value={String(lens)} onChange={e => onLens(Number(e.target.value))} aria-label={t('Ogniskowa (ekwiwalent 35 mm)', 'Focal length (35 mm equivalent)')}>
            {[14, 18, 20, 24, 28, 35, 50].map(mm => <option key={mm} value={mm}>{mm} mm</option>)}
          </select>
        </label>
        <label className="me-check"><input type="checkbox" checked={correction} onChange={e => onCorrection(e.target.checked)} /> {t('Piony pionowe (perspektywa 2-punktowa)', 'Vertical lines vertical (two-point perspective)')}</label>
      </div>
      <p className="hint">{t('Ujęcia zapisują się w modelu (cofanie Ctrl+Z) i są wyjściem „Scena 3D” – używają ich wizualizacje, tablice i arkusze.', 'Views are stored in the model (undo with Ctrl+Z) and published with the “3D scene” output – renders, boards and sheets use them.')}</p>
      {legacy > 0 && <p className="hint">{t(`W tej przeglądarce są ${legacy} starsze widoki.`, `${legacy} older views are kept in this browser.`)} <button type="button" className="btn sm" onClick={onImport} disabled={readOnly}>{t('Przenieś do modelu', 'Move into the model')}</button></p>}
      <ul className="me-views">
        {views.map(v => (
          <li key={v.id}>
            <button type="button" className="link" onClick={() => onApply(v)}>{v.name}</button>
            <span className="meta">{lensOf(v.camera.fovDeg)} mm{v.camera.verticalCorrection ? t(' · piony', ' · verticals') : ''}{v.section ? t(' · ramka', ' · box') : ''}{v.level ? ` · ${v.level}` : ''}{v.options ? ` · ${Object.values(v.options).join('/')}` : ''}</span>
            <button type="button" className="icon-btn sm" aria-label={t(`Usuń widok ${v.name}`, `Delete view ${v.name}`)} onClick={() => onDelete(v.id)} disabled={readOnly}>×</button>
          </li>))}
        {!views.length && <li className="meta">{t('Brak zapisanych widoków.', 'No saved views.')}</li>}
      </ul>
    </>);
}
