// "Typy przegród" editor: create / duplicate a wall or slab type, add / reorder / remove layers (material, thickness,
// function), live total thickness and indicative U-value. Every change is one library.putAssembly (a material picked
// from the typical list is added to the library in the same step). Published through the TypeLibrary output, which
// the floor plan reads on its "Typy ścian" input.
import { useEffect, useState } from 'react';
import { L } from '../../sdk/ui';
import { COMMON_MATERIALS, LAYER_FN, assemblyCalc, autoName, materialOf, type LayerFn } from './assemblies';
import { slug, uniqueId, type Assembly, type LibraryPart, type Material } from './model';

type Cmd = { type: string; payload: unknown };
const fmt = (v: number, d = 3, l: 'pl' | 'en' = 'pl') => v.toLocaleString(l === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: d });

export function AssembliesSection({ lib, locale, ro, apply }: { lib: LibraryPart; locale: 'pl' | 'en'; ro: boolean; apply(label: string, cmds: Cmd[]): void }) {
  const t = L(locale);
  const [sel, setSel] = useState<string | undefined>(lib.assemblies[0]?.id);
  const cur = lib.assemblies.find(a => a.id === sel) ?? lib.assemblies[0];
  const ids = lib.assemblies.map(a => a.id);
  const save = (a: Assembly, extra: Cmd[] = [], label?: string) => apply(label ?? t(`Typ przegrody „${a.name}”`, `Assembly “${a.name}”`), [...extra, { type: 'library.putAssembly', payload: a }]);
  const create = (kind: 'wall' | 'slab') => {
    const layers: Assembly['layers'] = kind === 'wall'
      ? [{ material: 'tynk-gipsowy', thickness_mm: 15, function: 'finish' }, { material: 'silikat', thickness_mm: 240, function: 'structure' }, { material: 'eps', thickness_mm: 200, function: 'insulation' }, { material: 'tynk-cienkowarstwowy', thickness_mm: 5, function: 'finish' }]
      : [{ material: 'beton', thickness_mm: 50, function: 'finish' }, { material: 'eps', thickness_mm: 100, function: 'insulation' }, { material: 'zelbet', thickness_mm: 200, function: 'structure' }];
    const need = missingMaterials(layers, lib.materials);
    const a: Assembly = { id: '', kind, name: '', layers };
    a.name = autoName(a, [...lib.materials, ...need]);
    a.id = uniqueId(slug(a.name), ids);
    save(a, need.map(m => ({ type: 'library.putMaterial', payload: m })), t(`Nowy typ przegrody „${a.name}”`, `New assembly “${a.name}”`));
    setSel(a.id);
  };
  const duplicate = () => {
    if (!cur) return;
    const name = `${cur.name} (kopia)`, id = uniqueId(slug(name), ids);
    save({ ...cur, id, name, layers: cur.layers.map(l => ({ ...l })) }, [], t(`Duplikat „${cur.name}”`, `Duplicate “${cur.name}”`));
    setSel(id);
  };
  return <>
    <h2>{t('Typy przegród', 'Wall and slab types')}</h2>
    <p className="meta">{t('Układ warstw ściany lub stropu. Typy ścian trafiają do rzutu przez wyjście „Typy przegród i otworów” (połącz je z wejściem rzutu „Typy ścian”).', 'Layer build-ups of walls and slabs. Wall types reach the floor plan through the “Wall and opening types” output (connect it to the plan’s “Wall types” input).')}</p>
    <div className="lib-asm">
      <ul className="lib-asm-list" role="listbox" aria-label={t('Typy przegród', 'Assemblies')}>
        {lib.assemblies.map(a => { const c = assemblyCalc(a, lib.materials); return <li key={a.id}>
          <button role="option" aria-selected={a.id === cur?.id} className={a.id === cur?.id ? 'on' : ''} onClick={() => setSel(a.id)}>
            <b>{a.name}</b><span className="meta">{a.kind === 'wall' ? t('ściana', 'wall') : t('strop', 'slab')} · {fmt(c.thickness_mm / 10, 1, locale)} cm{c.u !== undefined ? ` · U ${fmt(c.u, 2, locale)}` : ''}</span>
          </button></li>; })}
        {!lib.assemblies.length && <li className="meta">{t('Brak typów.', 'No types yet.')}</li>}
      </ul>
      {!ro && <div className="lib-bar">
        <button className="lib-btn" onClick={() => create('wall')}>{t('+ Typ ściany', '+ Wall type')}</button>
        <button className="lib-btn" onClick={() => create('slab')}>{t('+ Typ stropu', '+ Slab type')}</button>
        <button className="lib-btn" disabled={!cur} onClick={duplicate}>{t('Duplikuj', 'Duplicate')}</button>
      </div>}
      {cur && <AssemblyForm key={cur.id} a={cur} lib={lib} locale={locale} ro={ro} onSave={save} onRemove={() => { apply(t(`Usuń typ „${cur.name}”`, `Remove “${cur.name}”`), [{ type: 'library.removeAssembly', payload: { id: cur.id } }]); setSel(undefined); }} />}
    </div>
  </>;
}

function missingMaterials(layers: Assembly['layers'], lib: Material[]): Material[] {
  const out: Material[] = [];
  for (const l of layers) if (!lib.some(m => m.id === l.material) && !out.some(m => m.id === l.material)) { const c = COMMON_MATERIALS.find(m => m.id === l.material); if (c) out.push(c); }
  return out;
}

function AssemblyForm({ a, lib, locale, ro, onSave, onRemove }: { a: Assembly; lib: LibraryPart; locale: 'pl' | 'en'; ro: boolean; onSave(a: Assembly, extra?: Cmd[], label?: string): void; onRemove(): void }) {
  const t = L(locale);
  const [name, setName] = useState(a.name);
  useEffect(() => setName(a.name), [a.name]);
  const c = assemblyCalc(a, lib.materials);
  const setLayers = (layers: Assembly['layers'], label?: string) => {
    if (!layers.length) return;
    onSave({ ...a, layers }, missingMaterials(layers, lib.materials).map(m => ({ type: 'library.putMaterial', payload: m })), label);
  };
  const patch = (i: number, p: Partial<Assembly['layers'][number]>) => setLayers(a.layers.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= a.layers.length) return; const n = [...a.layers]; [n[i], n[j]] = [n[j], n[i]]; setLayers(n, t('Kolejność warstw', 'Layer order')); };
  const libIds = new Set(lib.materials.map(m => m.id));
  const options = [...lib.materials, ...COMMON_MATERIALS.filter(m => !libIds.has(m.id))];
  return <section className="lib-asm-form" aria-label={t('Warstwy', 'Layers')}>
    <div className="lib-bar">
      <label>{t('Nazwa', 'Name')}<input value={name} disabled={ro} onChange={e => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== a.name) onSave({ ...a, name: name.trim() }); }} /></label>
      <label>{t('Rodzaj', 'Kind')}<select value={a.kind} disabled={ro} onChange={e => onSave({ ...a, kind: e.target.value as Assembly['kind'] })}><option value="wall">{t('ściana', 'wall')}</option><option value="slab">{t('strop / podłoga', 'slab')}</option></select></label>
      {!ro && <button type="button" className="lib-btn" onClick={() => onSave({ ...a, name: autoName(a, lib.materials) })}>{t('Nazwa z warstw', 'Name from layers')}</button>}
    </div>
    <table className="lib-asm-table">
      <thead><tr><th>#</th><th>{t('Materiał', 'Material')}</th><th className="r">{t('Grubość [mm]', 'Thickness [mm]')}</th><th>{t('Funkcja', 'Function')}</th><th className="r">λ</th><th className="r">R</th><th /></tr></thead>
      <tbody>{a.layers.map((l, i) => { const lc = c.layers[i]; return <tr key={i}>
        <td>{i + 1}</td>
        <td><select aria-label={t(`Materiał warstwy ${i + 1}`, `Layer ${i + 1} material`)} value={materialOf(l.material, lib.materials)?.id ?? l.material} disabled={ro} onChange={e => { const m = options.find(x => x.id === e.target.value); patch(i, { material: e.target.value, ...(m && !l.function ? { function: fnFor(m) } : {}) }); }}>
          {!options.some(m => m.id === l.material) && <option value={l.material}>{l.material}</option>}
          <optgroup label={t('Biblioteka', 'Library')}>{lib.materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>
          <optgroup label={t('Typowe (dodane do biblioteki po wyborze)', 'Typical (added to the library)')}>{COMMON_MATERIALS.filter(m => !libIds.has(m.id)).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>
        </select></td>
        <td className="r"><Num value={l.thickness_mm} disabled={ro} label={t(`Grubość warstwy ${i + 1}`, `Layer ${i + 1} thickness`)} onSet={v => patch(i, { thickness_mm: v })} /></td>
        <td><select aria-label={t(`Funkcja warstwy ${i + 1}`, `Layer ${i + 1} function`)} value={l.function ?? ''} disabled={ro} onChange={e => patch(i, { function: (e.target.value || undefined) as LayerFn | undefined })}>
          <option value="">—</option>{LAYER_FN.map(f => <option key={f.id} value={f.id}>{f[locale]}</option>)}</select></td>
        <td className="r">{lc?.lambda !== undefined ? fmt(lc.lambda, 3, locale) : '—'}</td>
        <td className="r">{lc?.r !== undefined ? fmt(lc.r, 2, locale) : '—'}</td>
        <td className="lib-asm-acts">{!ro && <>
          <button className="lib-link" aria-label={t(`Warstwa ${i + 1} wyżej`, `Layer ${i + 1} up`)} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
          <button className="lib-link" aria-label={t(`Warstwa ${i + 1} niżej`, `Layer ${i + 1} down`)} disabled={i === a.layers.length - 1} onClick={() => move(i, 1)}>↓</button>
          <button className="lib-link" aria-label={t(`Usuń warstwę ${i + 1}`, `Remove layer ${i + 1}`)} disabled={a.layers.length < 2} onClick={() => setLayers(a.layers.filter((_, k) => k !== i), t('Usuń warstwę', 'Remove layer'))}>✕</button>
        </>}</td>
      </tr>; })}</tbody>
      <tfoot><tr><td /><td><b>{t('Razem', 'Total')}</b></td><td className="r"><b>{fmt(c.thickness_mm, 1, locale)}</b></td><td colSpan={2} className="r">{c.r !== undefined ? <>R = {fmt(c.r, 2, locale)} m²K/W</> : ''}</td><td colSpan={2} className="r"><b>{c.u !== undefined ? `U = ${fmt(c.u, 2, locale)} W/(m²K)` : 'U: —'}</b></td></tr></tfoot>
    </table>
    <p className="meta">{c.u !== undefined
      ? t(`U orientacyjnie (PN-EN ISO 6946: Rsi ${a.kind === 'wall' ? '0,13' : '0,10'}, Rse 0,04; bez mostków i łączników).${a.kind === 'wall' ? ` WT 2026 zał. 7 pkt 1.1 (ściana zewnętrzna, ti ≥ 16 °C): U ≤ 0,20 – ${c.u <= 0.2 ? 'spełnia' : 'nie spełnia'}.` : ''}`, `Indicative U (ISO 6946, no thermal bridges).`)
      : t(`U nie jest liczone – brak λ dla: ${c.missing.join(', ')}. Uzupełnij λ w sekcji Materiały.`, `U not computed – no λ for: ${c.missing.join(', ')}.`)}</p>
    {!ro && <div className="lib-bar">
      <button className="lib-btn" onClick={() => setLayers([...a.layers, { material: 'tynk-gipsowy', thickness_mm: 10, function: 'finish' }], t('Dodaj warstwę', 'Add layer'))}>{t('+ Warstwa', '+ Layer')}</button>
      <button className="lib-btn danger" onClick={onRemove}>{t('Usuń typ', 'Delete type')}</button>
    </div>}
  </section>;
}

const fnFor = (m: Material): LayerFn => (m.kind === 'insulation' ? 'insulation' : m.kind === 'finish' || m.kind === 'board' ? 'finish' : m.kind === 'membrane' ? 'membrane' : 'structure');

function Num({ value, onSet, disabled, label }: { value: number; onSet(v: number): void; disabled?: boolean; label: string }) {
  const [s, setS] = useState(String(value));
  useEffect(() => setS(String(value)), [value]);
  const commit = () => { const v = Number(s.replace(',', '.')); if (Number.isFinite(v) && v > 0 && v !== value) onSet(Math.round(v * 10) / 10); else setS(String(value)); };
  return <input className="lib-asm-num" aria-label={label} inputMode="decimal" value={s} disabled={disabled} onChange={e => setS(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />;
}
