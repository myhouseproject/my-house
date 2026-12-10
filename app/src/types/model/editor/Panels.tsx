// Tool panels of the building model editor shown in the host's Properties pane (ux-v2 S4a): Slab and Stair drafts
// (main fields + "More settings"), section box and saved views. All writes go through the callbacks (commands).
// The roof and the selection have kit-based panes in ./PropsPane.
import { useState, type ReactNode } from 'react';
import { fmtMm } from '../../../sdk';
import { Button, PropsSection } from '../../../sdk/ui/kit';
import type { ClipBox } from '../scene/caps';
import type { LevelInfo } from '../scene/levels';
import type { SlabDraft } from '../scene/roof';
import type { RouteCheck } from '../scene/routing';
import { routeExplanation } from '../scene/routing';
import { flights, stairPayload, type StairDraft } from '../scene/stair';
import type { SavedView } from '../scene/views';
import { LengthField, Seg, SelectField } from './fields';

type T = (pl: string, en: string) => string;
/** Two tiers of a legacy tool panel: the main fields and "More settings" (remembered per tool). */
const Tiers = ({ kind, main, more }: { kind: string; main: ReactNode; more: ReactNode }) => <>
  <PropsSection tier="main"><div className="mh-editor me-props">{main}</div></PropsSection>
  <PropsSection tier="more" kind={kind}><div className="mh-editor me-props">{more}</div></PropsSection>
</>;

export function SlabPanel({ draft, levels, rooms, t, locale, route, dirty, onChange, onApply, error, autoSlabs, onAutoSlabs }: {
  draft: SlabDraft & { loop?: unknown }; levels: LevelInfo[]; rooms: { urn: string; label: string }[]; t: T; locale: 'pl' | 'en'; route: RouteCheck; dirty: boolean; onChange(d: SlabDraft): void; onApply(): void; error: string | null;
  autoSlabs: boolean; onAutoSlabs(on: boolean): void;
}) {
  return <Tiers kind="slab" main={<>
      <SelectField label={draft.over ? t('Kondygnacja (strop nad nią)', 'Level (slab above it)') : t('Kondygnacja (strop pod nią)', 'Level (slab below it)')} value={draft.level} options={levels.map(l => ({ value: l.id, label: l.name }))} onChange={v => onChange({ ...draft, level: v })} />
      <LengthField label={t('Grubość', 'Thickness')} value={draft.thickness} min={50} max={1000} locale={locale} onChange={v => onChange({ ...draft, thickness: v })} />
      <SelectField label={t('Obrys', 'Boundary')} value={draft.boundary} onChange={v => onChange({ ...draft, boundary: v })}
        options={[{ value: 'outer-core', label: t('Zewnętrzne lico rdzenia ścian', 'Outer core face of walls') }, { value: 'outer-finish', label: t('Zewnętrzne lico wykończenia', 'Outer finish face') }, { value: 'room', label: draft.loop && !draft.room ? t('Własny obrys', 'Own outline') : t('Obrys pomieszczenia', 'Room outline') }]} />
      {draft.boundary === 'room' && <SelectField label={t('Pomieszczenie', 'Room')} value={draft.room ?? ''} options={[{ value: '', label: '—' }, ...rooms.map(r => ({ value: r.urn, label: r.label }))]} onChange={v => onChange({ ...draft, room: v || undefined })} />}
      {draft.holes?.length ? <p className="hint">{t(`Otwory w stropie: ${draft.holes.length} (np. nad schodami).`, `Holes: ${draft.holes.length} (e.g. above stairs).`)}</p> : null}
      {error && <p className="me-warn" role="alert">{error}</p>}
      {!route.ok && <p className="me-warn">{routeExplanation(route, t)}</p>}
      <button type="button" className="btn primary" disabled={!!error || !route.ok || !dirty} onClick={onApply}>{dirty ? t('Zapisz strop', 'Save slab') : t('Zapisano', 'Saved')}</button>
    </>} more={<>
      <label className="me-check"><input type="checkbox" checked={!!draft.over} onChange={e => onChange({ ...draft, over: e.target.checked || undefined })} /> {t('Strop nad kondygnacją (pod dachem, spód na wysokości pomieszczeń)', 'Slab above the level (under the roof, underside at room height)')}</label>
      <label className="me-check"><input type="checkbox" checked={autoSlabs} onChange={e => onAutoSlabs(e.target.checked)} /> {t('Stropy automatyczne: pod kondygnacjami bez własnego stropu i nad najwyższą (strop nad parterem / pod dachem)', 'Automatic slabs: under levels without an own slab and above the top one (ceiling under the roof)')}</label>
    </>} />;
}

export function StairPanel({ draft, levels, t, locale, route, dirty, picking, onPick, onChange, onApply, height }: {
  draft: StairDraft; levels: LevelInfo[]; t: T; locale: 'pl' | 'en'; route: RouteCheck; dirty: boolean; picking: boolean; onPick(): void; onChange(d: StairDraft): void; onApply(): void; height: number;
}) {
  const p = stairPayload(draft), f = flights(draft), rh = height / draft.risers;
  const err = !p.ok ? { width: t('Szerokość biegu 600–3000 mm.', 'Flight width 600–3000 mm.'), going: t('Głębokość stopnia 200–400 mm.', 'Going 200–400 mm.'), risers: t('Liczba podstopni 2–40.', 'Risers 2–40.'), 'same-level': t('Wybierz inną kondygnację docelową.', 'Choose another target level.') }[p.reason] : null;
  const rule = 2 * rh + draft.going;
  return <Tiers kind="stair" main={<>
      <SelectField label={t('Z kondygnacji', 'From level')} value={draft.from} options={levels.map(l => ({ value: l.id, label: l.name }))} onChange={v => onChange({ ...draft, from: v })} />
      <SelectField label={t('Na kondygnację', 'To level')} value={draft.to} options={[{ value: '', label: '—' }, ...levels.filter(l => l.id !== draft.from).map(l => ({ value: l.id, label: l.name }))]} onChange={v => onChange({ ...draft, to: v })} />
      <Seg label={t('Kształt', 'Shape')} value={draft.kind} onChange={v => onChange({ ...draft, kind: v })}
        options={[{ value: 'straight', label: t('Prosty', 'Straight') }, { value: 'L', label: 'L' }, { value: 'U', label: 'U' }]} />
      <div className="me-row">
        <LengthField label={t('Szerokość', 'Width')} value={draft.width} min={600} max={3000} locale={locale} onChange={v => onChange({ ...draft, width: v })} />
        <LengthField label={t('Stopień', 'Going')} value={draft.going} min={200} max={400} locale={locale} onChange={v => onChange({ ...draft, going: v })} />
      </div>
      <p className="hint">{t(`Wysokość ${fmtMm(height, locale)} → podstopień ${fmtMm(rh, locale)}; biegi: ${f.join(' + ')} stopni. 2h+s = ${Math.round(rule)} mm ${rule >= 600 && rule <= 650 ? '✓' : '(zalecane 600–650)'}.`,
        `Height ${fmtMm(height, locale)} → riser ${fmtMm(rh, locale)}; flights: ${f.join(' + ')} treads. 2R+G = ${Math.round(rule)} mm ${rule >= 600 && rule <= 650 ? '✓' : '(600–650 recommended)'}.`)}</p>
      {err && <p className="me-warn" role="alert">{err}</p>}
      {!route.ok && <p className="me-warn">{routeExplanation(route, t)}</p>}
      <button type="button" className="btn primary" disabled={!p.ok || !route.ok || !dirty} onClick={onApply}>{dirty ? t('Zapisz schody', 'Save stair') : t('Zapisano', 'Saved')}</button>
    </>} more={<>
      <div className="me-row">
        <LengthField label="X" value={draft.start[0]} locale={locale} onChange={v => onChange({ ...draft, start: [v, draft.start[1]] })} />
        <LengthField label="Y" value={draft.start[1]} locale={locale} onChange={v => onChange({ ...draft, start: [draft.start[0], v] })} />
      </div>
      <button type="button" className={`btn sm${picking ? ' primary' : ''}`} aria-pressed={picking} onClick={onPick}>{picking ? t('Kliknij w rzucie lub na podłodze 3D…', 'Click in the plan or on a 3D floor…') : t('Wskaż początek', 'Pick start point')}</button>
      <SelectField label={t('Kierunek wejścia', 'Direction up')} value={draft.dir} onChange={v => onChange({ ...draft, dir: v })}
        options={[{ value: '+x', label: t('w prawo (+X)', 'right (+X)') }, { value: '-x', label: t('w lewo (−X)', 'left (−X)') }, { value: '+y', label: t('w dół rzutu (+Y)', 'down the plan (+Y)') }, { value: '-y', label: t('w górę rzutu (−Y)', 'up the plan (−Y)') }]} />
      {draft.kind !== 'straight' && <Seg label={t('Skręt', 'Turn')} value={draft.turn} onChange={v => onChange({ ...draft, turn: v })} options={[{ value: 'left', label: t('w lewo', 'left') }, { value: 'right', label: t('w prawo', 'right') }]} />}
      <SelectField label={t('Balustrada', 'Railing')} value={draft.railing ?? 'auto'} onChange={v => onChange({ ...draft, railing: v === 'auto' ? undefined : v })}
        options={[{ value: 'auto', label: t('Po otwartych stronach (bez ściany)', 'On the open sides (no wall)') }, { value: 'both', label: t('Po obu stronach', 'Both sides') }, { value: 'left', label: t('Po lewej (idąc w górę)', 'Left side (going up)') }, { value: 'right', label: t('Po prawej (idąc w górę)', 'Right side (going up)') }, { value: 'none', label: t('Bez balustrady', 'No railing') }]} />
      <LengthField label={t('Podstopnie', 'Risers')} unit={t('szt.', 'pcs')} value={draft.risers} min={2} max={40} locale={locale} onChange={v => onChange({ ...draft, risers: Math.round(v) })} />
      <p className="hint">{t('Otwór w stropie nad schodami model wycina automatycznie.', 'The model cuts the slab hole above the stair automatically.')}</p>
    </>} />;
}

// ---------- railing (E11-F02-S01) ----------
export interface RailingDraft { id: string; level: string; path: [number, number][]; height: number; infill: 'bars' | 'glass' | 'panel' }
export function RailingPanel({ draft, levels, t, locale, route, dirty, onChange, onApply }: {
  draft: RailingDraft; levels: LevelInfo[]; t: T; locale: 'pl' | 'en'; route: RouteCheck; dirty: boolean; onChange(d: RailingDraft): void; onApply(): void;
}) {
  const n = draft.path.length, len = draft.path.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - draft.path[i][0], q[1] - draft.path[i][1]), 0);
  return <Tiers kind="railing" main={<>
      <p className="hint">{n < 2 ? t('Klikaj na podłodze w 3D lub w rzucie: każdy klik to narożnik balustrady.', 'Click on a floor in 3D or in the plan: each click adds a corner of the railing.')
        : t(`Punkty: ${n}, długość ${fmtMm(len, locale)}. Kliknij dalej, aby dodać narożnik.`, `Points: ${n}, length ${fmtMm(len, locale)}. Click on to add a corner.`)}</p>
      <SelectField label={t('Kondygnacja', 'Level')} value={draft.level} options={levels.map(l => ({ value: l.id, label: l.name }))} onChange={v => onChange({ ...draft, level: v })} />
      <LengthField label={t('Wysokość', 'Height')} value={draft.height} min={300} max={2000} locale={locale} onChange={v => onChange({ ...draft, height: v })} />
      {draft.height < 1100 && <p className="me-warn">{t('Balustrada antresoli, podestu lub balkonu: co najmniej 1100 mm (WT §298).', 'A gallery, landing or balcony railing needs at least 1100 mm (WT §298).')}</p>}
      <Seg label={t('Wypełnienie', 'Infill')} value={draft.infill} onChange={v => onChange({ ...draft, infill: v })}
        options={[{ value: 'bars', label: t('Pręty', 'Bars') }, { value: 'glass', label: t('Szkło', 'Glass') }, { value: 'panel', label: t('Panel', 'Panel') }]} />
      {!route.ok && <p className="me-warn">{routeExplanation(route, t)}</p>}
      <div className="me-row">
        <Button size="sm" disabled={!n} onClick={() => onChange({ ...draft, path: draft.path.slice(0, -1) })}>{t('Cofnij punkt', 'Remove last point')}</Button>
        <Button variant="primary" disabled={n < 2 || !route.ok || !dirty} onClick={onApply}>{dirty ? t('Zapisz balustradę', 'Save railing') : t('Zapisano', 'Saved')}</Button>
      </div>
    </>} more={<>
      <p className="hint">{t('Schody dostają balustradę same, po stronach bez ściany (ustawienie w narzędziu Schody). Tu rysujesz balustrady antresoli, podestów i balkonów.', 'Stairs get their own railing on the sides without a wall (set in the Stair tool). Draw gallery, landing and balcony railings here.')}</p>
    </>} />;
}

// ---------- posts and columns (E11-F03-S01) ----------
export interface PostDraft { id: string | null; level: string; shape: 'square' | 'round'; size: number; material: 'timber' | 'steel' | 'concrete'; height?: number; at?: [number, number] }
export function PostPanel({ draft, levels, t, locale, route, wallTop, onChange }: {
  draft: PostDraft; levels: LevelInfo[]; t: T; locale: 'pl' | 'en'; route: RouteCheck; wallTop: number; onChange(d: PostDraft): void;
}) {
  return <Tiers kind="post" main={<>
      <p className="hint">{draft.id ? t(`Słup ${draft.id}: zmiany zapisują się od razu. Kliknij na podłodze lub terenie, aby postawić kolejny.`, `Post ${draft.id}: changes save at once. Click on a floor or the ground to place another.`)
        : t('Kliknij na podłodze lub terenie, aby postawić słup (np. wiata, zadaszenie tarasu, carport).', 'Click on a floor or the ground to place a post (porch, terrace roof, carport).')}</p>
      <SelectField label={t('Kondygnacja', 'Level')} value={draft.level} options={levels.map(l => ({ value: l.id, label: l.name }))} onChange={v => onChange({ ...draft, level: v })} />
      <Seg label={t('Przekrój', 'Section')} value={draft.shape} onChange={v => onChange({ ...draft, shape: v })} options={[{ value: 'square', label: t('Kwadratowy', 'Square') }, { value: 'round', label: t('Okrągły', 'Round') }]} />
      <LengthField label={draft.shape === 'round' ? t('Średnica', 'Diameter') : t('Bok', 'Side')} value={draft.size} min={50} max={1500} locale={locale} onChange={v => onChange({ ...draft, size: v })} />
      <Seg label={t('Materiał', 'Material')} value={draft.material} onChange={v => onChange({ ...draft, material: v })} options={[{ value: 'timber', label: t('Drewno', 'Timber') }, { value: 'steel', label: t('Stal', 'Steel') }, { value: 'concrete', label: t('Żelbet', 'Concrete') }]} />
      {!route.ok && <p className="me-warn">{routeExplanation(route, t)}</p>}
    </>} more={<>
      <label className="me-check"><input type="checkbox" checked={draft.height === undefined} onChange={e => onChange({ ...draft, height: e.target.checked ? undefined : wallTop })} /> {t('Do wierzchu ścian kondygnacji', 'Up to the top of the walls of the level')}</label>
      {draft.height !== undefined && <LengthField label={t('Wysokość', 'Height')} value={draft.height} min={300} max={15000} locale={locale} onChange={v => onChange({ ...draft, height: v })} />}
      {draft.at && <div className="me-row">
        <LengthField label="X" value={draft.at[0]} locale={locale} onChange={v => onChange({ ...draft, at: [v, draft.at![1]] })} />
        <LengthField label="Y" value={draft.at[1]} locale={locale} onChange={v => onChange({ ...draft, at: [draft.at![0], v] })} />
      </div>}
    </>} />;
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
