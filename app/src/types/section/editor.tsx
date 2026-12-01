// Section / elevation editor: plan with the cut line (click two points – or type the coordinates), mode, façade
// direction, view template, flip, depth; true-scale preview of the view and of the four elevations.
import { useMemo, useState } from 'react';
import type { EditorProps } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { L } from '../../sdk/ui';
import { VIEW_TEMPLATES, drawingExtents, drawingPage, pageToSvg, type Drawing, type P } from '../../sdk/drawing';
import { building, DIR_NAME, projectNorth, snapCut, type Dir } from './compute';
import { SECTION, SectionPart } from './model';
import './section.css';

function Svg({ d, scale, label, onPoint }: { d: Drawing | undefined; scale: number; label: string; onPoint?: (p: P, free: boolean) => void }) {
  const page = useMemo(() => (d ? drawingPage(d, scale) : null), [d, scale]);
  const svg = useMemo(() => (page ? pageToSvg(page, { picks: true, idPrefix: label.replace(/\W/g, '') }) : ''), [page, label]);
  if (!page || !d) return <p className="meta">—</p>;
  const b = drawingExtents(d, scale), c: P = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  return <div className={`se-draw${onPoint ? ' pick' : ''}`} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }}
    onClick={e => {
      if (!onPoint) return;
      const r = (e.currentTarget as HTMLElement).querySelector('svg')!.getBoundingClientRect();
      const mmX = ((e.clientX - r.left) / r.width) * page.w, mmY = ((e.clientY - r.top) / r.height) * page.h;
      onPoint([Math.round((mmX - page.w / 2) * scale + c[0]), Math.round((mmY - page.h / 2) * scale + c[1])], e.altKey);
    }} />;
}

export default function SectionEditor(props: EditorProps) {
  const { component, outputs, locale, dispatch } = props;
  const t = L(locale);
  const north = projectNorth(building(props.inputs));
  const fmtDeg = (d: number) => (Math.round(d * 10) / 10).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB');
  const ro = !!frameOf(props)?.readOnly;
  const part = SectionPart.parse(readPart<SectionPart>(component.parts, SECTION) ?? {});
  const [pending, setPending] = useState<P | null>(null);
  const [scale, setScale] = useState(100);
  const [show, setShow] = useState<'view' | 'elevations'>('view');
  const onPoint = (p0: P, free: boolean) => {
    if (ro || part.mode !== 'section') return;
    if (!pending) { setPending(p0); return; }
    const p = snapCut(pending, p0, free);   // within 7° of horizontal/vertical → straight (Alt: free angle)
    if (Math.hypot(p[0] - pending[0], p[1] - pending[1]) >= 100) dispatch('section.setCut', { a: pending, b: p });
    setPending(null);
  };
  const num = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) ? n : undefined; };
  const setCoord = (which: 'a' | 'b', i: 0 | 1, v: string) => {
    const n = num(v); if (n === undefined || !part.cut) return;
    const cut = { a: [...part.cut.a] as P, b: [...part.cut.b] as P };
    cut[which][i] = n;
    if (Math.hypot(cut.b[0] - cut.a[0], cut.b[1] - cut.a[1]) >= 100) dispatch('section.setCut', cut);
  };
  const numField = (label: string, value: number, set: (v: number) => unknown) => (
    <label>{label} <input type="number" defaultValue={value} disabled={ro} style={{ width: 80 }} onBlur={e => { const n = num(e.target.value); if (n !== undefined && n !== value) set(n); }} /></label>);
  return (
    <div className="page se">
      <div className="ribbon" role="toolbar" aria-label={t('Przekrój / elewacja', 'Section / elevation')}>
        <label>{t('Rodzaj', 'Kind')} <select value={part.mode} disabled={ro} onChange={e => dispatch('section.setProps', { mode: e.target.value })}><option value="section">{t('przekrój', 'section')}</option><option value="elevation">{t('elewacja', 'elevation')}</option></select></label>
        {part.mode === 'section'
          ? <><label>{t('Nazwa', 'Name')} <input type="text" defaultValue={part.name} disabled={ro} size={5} onBlur={e => e.target.value && e.target.value !== part.name && dispatch('section.setProps', { name: e.target.value })} /></label>
            <label className="chk"><input type="checkbox" checked={part.flip} disabled={ro} onChange={e => dispatch('section.setProps', { flip: e.target.checked })} />{t('Odwróć kierunek patrzenia', 'Flip view direction')}</label>
            <label>{t('Głębokość widoku [mm]', 'View depth [mm]')} <input type="number" defaultValue={part.depth_mm ?? ''} disabled={ro} placeholder={t('cały budynek', 'whole building')} onBlur={e => dispatch('section.setProps', { depth_mm: e.target.value ? Math.max(100, Number(e.target.value)) : null })} /></label></>
          : <label>{t('Elewacja', 'Elevation')} <select value={part.direction} disabled={ro} onChange={e => dispatch('section.setProps', { direction: e.target.value })}>{(['N', 'E', 'S', 'W'] as Dir[]).map(d => <option key={d} value={d}>{DIR_NAME[d]}</option>)}</select></label>}
        <label>{t('Szablon', 'Template')} <select value={part.template} disabled={ro} onChange={e => dispatch('section.setProps', { template: e.target.value })}>{Object.values(VIEW_TEMPLATES).map(v => <option key={v.id} value={v.id}>{v.name[locale]}</option>)}</select></label>
        <span className="se-north" data-section-north title={t('Północ projektu ustawia się w rzucie (Północ rzutu) – ta sama dla strzałki na rzucie, działki i nazw elewacji.', 'The project north is set in the floor plan (Plan north) – the same for the plan arrow, the site and the elevation names.')}>{t('Północ', 'North')}: {fmtDeg(north)}° {t('(z rzutu)', '(from the plan)')}</span>
        <details className="se-more">
          <summary>{t('Teren, fundamenty, dach', 'Terrain, foundations, roof')}</summary>
          <div className="se-more-body">
            {numField(t('Teren względem ±0,00 [mm]', 'Terrain relative to ±0.00 [mm]'), part.terrain_mm, v => dispatch('section.setProps', { terrain_mm: v }))}
            <label>{t('±0,00 = [m n.p.m.]', '±0.00 = [m a.s.l.]')} <input type="text" inputMode="decimal" defaultValue={part.absolute_m ?? ''} disabled={ro} size={7} placeholder={t('nieznane', 'unknown')} onBlur={e => { const v = e.target.value.trim(); const n = v ? num(v) : null; if (n !== undefined && n !== part.absolute_m) dispatch('section.setProps', { absolute_m: n }); }} /></label>
            {numField(t('Posadowienie poniżej terenu [mm]', 'Footing depth below terrain [mm]'), part.foundation.depth_mm, v => v > 0 && dispatch('section.setProps', { foundation: { depth_mm: v } }))}
            {numField(t('Szerokość ławy [mm]', 'Footing width [mm]'), part.foundation.width_mm, v => v > 0 && dispatch('section.setProps', { foundation: { width_mm: v } }))}
            {numField(t('Wysokość ławy [mm]', 'Footing height [mm]'), part.foundation.footing_mm, v => v > 0 && dispatch('section.setProps', { foundation: { footing_mm: v } }))}
            {numField(t('Pokrycie z łatami [mm]', 'Covering + battens [mm]'), part.roofLayers.covering_mm, v => v >= 0 && dispatch('section.setProps', { roofLayers: { covering_mm: v } }))}
            {numField(t('Krokwie [mm]', 'Rafters [mm]'), part.roofLayers.rafters_mm, v => v >= 0 && dispatch('section.setProps', { roofLayers: { rafters_mm: v } }))}
            {numField(t('Wełna pod krokwiami [mm]', 'Insulation under rafters [mm]'), part.roofLayers.insulation_mm, v => v >= 0 && dispatch('section.setProps', { roofLayers: { insulation_mm: v } }))}
          </div>
        </details>
        <span className="grow" />
        <label>{t('Skala podglądu', 'Preview scale')} <select value={scale} onChange={e => setScale(Number(e.target.value))}>{[50, 100, 200].map(s => <option key={s} value={s}>1:{s}</option>)}</select></label>
      </div>
      <div className="se-grid">
        <section className="card">
          <h2>{t('Rzut z linią przekroju', 'Plan with section line')}</h2>
          <p className="meta">{part.mode === 'section' ? (pending ? t('Kliknij drugi punkt linii przekroju. Linia prawie pozioma lub pionowa (do 7°) zostanie wyprostowana – przytrzymaj Alt, aby wskazać dowolny kąt.', 'Click the second point of the section line. A nearly horizontal or vertical line (within 7°) is straightened – hold Alt for any angle.') : t('Kliknij dwa punkty na rzucie, aby wyznaczyć linię przekroju – albo wpisz współrzędne.', 'Click two points on the plan to set the section line – or type the coordinates.')) : t('Elewacje powstają automatycznie z modelu.', 'Elevations are generated from the model.')}</p>
          <Svg d={outputs.plan as Drawing | undefined} scale={200} label={t('Rzut', 'Plan')} onPoint={onPoint} />
          {part.mode === 'section' && <div className="se-coords">
            {(['a', 'b'] as const).map(w => <fieldset key={w}><legend>{w === 'a' ? t('Początek', 'Start') : t('Koniec', 'End')} [mm]</legend>
              {([0, 1] as const).map(i => <label key={i}>{i ? 'Y' : 'X'} <input type="number" disabled={ro || !part.cut} defaultValue={part.cut?.[w][i] ?? ''} key={`${w}${i}${part.cut?.[w][i]}`} onBlur={e => setCoord(w, i, e.target.value)} /></label>)}
            </fieldset>)}
            {!part.cut && <button className="btn sm" disabled={ro} onClick={() => dispatch('section.setCut', { a: [-1000, 3000], b: [10000, 3000] })}>{t('Wstaw linię przykładową', 'Insert a default line')}</button>}
          </div>}
        </section>
        <section className="card se-out">
          <div className="se-tabs" role="tablist">
            <button role="tab" aria-selected={show === 'view'} className={`btn sm${show === 'view' ? ' on' : ''}`} onClick={() => setShow('view')}>{part.mode === 'section' ? `${t('Przekrój', 'Section')} ${part.name}` : `${t('Elewacja', 'Elevation')} ${DIR_NAME[part.direction]}`}</button>
            <button role="tab" aria-selected={show === 'elevations'} className={`btn sm${show === 'elevations' ? ' on' : ''}`} onClick={() => setShow('elevations')}>{t('Elewacje N/E/S/W', 'Elevations N/E/S/W')}</button>
          </div>
          <Svg d={(show === 'view' ? outputs.view : outputs.elevations) as Drawing | undefined} scale={scale} label={t('Widok', 'View')} />
        </section>
      </div>
    </div>);
}
