// Site context in the 3D editor (G-06): what the optional site inputs bring (terrain, neighbours, parcels, geo
// reference) and the optional Google Photorealistic 3D Tiles backdrop – mounted lazily through the external sources
// port only when the user turns it on (the 3d-tiles-renderer chunk is never loaded otherwise). Attribution of the
// visible tiles is always shown over the view while the backdrop is on.
import { useEffect, useState } from 'react';
import { externalSources, type Tiles3dHandle } from '../../../contracts/external';
import type { ModelViewer } from '../scene/viewer';
import type { SiteContext } from '../scene/site';

type T = (pl: string, en: string) => string;
export type TilesState = { status: 'off' | 'loading' | 'on' | 'error' | 'unavailable'; attribution: string; error?: string };

/** Mount / unmount the 3D tiles backdrop on the viewer. `gen` bumps when the viewer is recreated. */
export function useTilesBackdrop(viewer: ModelViewer | null, ctx: SiteContext, on: boolean, gen: number): TilesState {
  const [state, setState] = useState<TilesState>({ status: 'off', attribution: '' });
  const tiles = ctx.tiles;
  const key = tiles ? `${tiles.sourceId}|${tiles.anchor.lon}|${tiles.anchor.lat}|${tiles.anchor.height_m}|${tiles.trueNorthDeg}` : '';
  useEffect(() => {
    if (!on || !tiles || !viewer) { setState({ status: 'off', attribution: '' }); return; }
    const ext = externalSources();
    if (!ext?.mountTiles3d) { setState({ status: 'unavailable', attribution: tiles.attribution }); return; }
    let handle: Tiles3dHandle | null = null, unhook: (() => void) | null = null, dead = false, last = 0;
    setState({ status: 'loading', attribution: tiles.attribution });
    ext.mountTiles3d(tiles.sourceId, { scene: viewer.scene, camera: viewer.camera, renderer: viewer.renderer, anchor: tiles.anchor, trueNorthDeg: tiles.trueNorthDeg })
      .then(h => {
        if (dead) { h.dispose(); return; }
        handle = h;
        unhook = viewer.addFrameHook(() => {
          h.update();
          const now = performance.now();
          if (now - last > 1000) { last = now; const a = h.attributions(); setState(s => (s.status === 'on' && s.attribution === a ? s : { status: 'on', attribution: a })); }
        });
        setState({ status: 'on', attribution: h.attributions() || tiles.attribution });
      })
      .catch((e: unknown) => { if (!dead) setState({ status: 'error', attribution: '', error: e instanceof Error ? e.message : String(e) }); });
    return () => { dead = true; unhook?.(); handle?.dispose(); viewer.invalidate(); };
  }, [on, key, viewer, gen]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export function SitePanel({ t, locale, ctx, visible, tilesOn, onTiles, undulation, onUndulation, tiles }: {
  t: T; locale: 'pl' | 'en'; ctx: SiteContext; visible: boolean; tilesOn: boolean; onTiles(on: boolean): void;
  undulation: number; onUndulation(v: number): void; tiles: TilesState;
}) {
  const n = (v: number, d = 1) => v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: d });
  const own = ctx.parcels.filter(p => p.own).length;
  return (
    <section aria-label={t('Otoczenie działki', 'Plot and surroundings')}>
      <h4 className="me-sub">{t('Otoczenie działki', 'Plot and surroundings')}</h4>
      <dl className="me-kv">
        <dt>{t('Teren', 'Terrain')}</dt><dd>{ctx.terrain ? `${ctx.terrain.kind === 'dsm' ? 'NMPT' : 'NMT'} ${n(ctx.terrain.min, 2)} … ${n(ctx.terrain.max, 2)} m` : '—'}</dd>
        <dt>{t('Działki', 'Parcels')}</dt><dd className="num">{ctx.parcels.length ? `${own} + ${ctx.parcels.length - own}` : '—'}</dd>
        <dt>{t('Budynki sąsiednie', 'Neighbouring buildings')}</dt><dd className="num">{ctx.neighbours || '—'}</dd>
        <dt>{t('Osadzenie', 'Placement')}</dt><dd>{ctx.geo ? `${ctx.geo.crs}, ${t('północ', 'north')} ${n(ctx.geo.trueNorthDeg, 1)}°` : t('bez georeferencji', 'not geo-referenced')}</dd>
      </dl>
      {!visible && <p className="hint">{t('Kategoria „Teren” jest ukryta (Widok → Kategorie).', 'The “Site” category is hidden (View → Categories).')}</p>}
      {ctx.tiles ? (<>
        <label className="me-check"><input type="checkbox" checked={tilesOn} disabled={!visible} onChange={e => onTiles(e.target.checked)} /> {t('Podkład 3D Google (fotorealistyczny)', 'Google photorealistic 3D backdrop')}</label>
        <label className="me-field">{t('Odstęp geoidy (m)', 'Geoid undulation (m)')}
          <input type="number" min={20} max={45} step={0.5} value={undulation} onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 20 && v <= 45) onUndulation(v); }} />
        </label>
        {tiles.status === 'loading' && <p className="hint" role="status">{t('Wczytywanie kafli 3D…', 'Loading 3D tiles…')}</p>}
        {tiles.status === 'unavailable' && <p className="hint" role="status">{t('Źródło kafli 3D nie jest skonfigurowane w tej przeglądarce (Źródła danych).', 'The 3D tiles source is not configured in this browser (Data sources).')}</p>}
        {tiles.status === 'error' && <p className="hint" role="alert">{t('Nie udało się wczytać kafli 3D: ', 'Could not load the 3D tiles: ')}{tiles.error}</p>}
      </>) : (ctx.geo ? <p className="hint">{t('Podkład 3D: dodaj warstwę Google 3D w składniku Otoczenie działki.', '3D backdrop: add a Google 3D layer in the Plot and surroundings part.')}</p> : null)}
      {ctx.attributions.length > 0 && <p className="hint">{t('Źródła: ', 'Sources: ')}{ctx.attributions.join(' · ')}</p>}
    </section>);
}
