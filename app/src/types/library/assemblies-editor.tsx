// Wall and slab types editor: create / duplicate a wall or slab type, add / reorder / remove layers (material, thickness,
// function), live total thickness and indicative U-value. Every change is one library.putAssembly (a material picked
// from the typical list is added to the library in the same step). Published through the TypeLibrary output, which
// the floor plan reads on its wall types.
import { useEffect, useState } from 'react';
import { COMMON_MATERIALS, LAYER_FN, assemblyCalc, assemblyUse, assemblyUseOf, autoName, followName, isAutoName, materialOf, type LayerFn } from './assemblies';
import { slug, uniqueId, type Assembly, type LibraryPart, type Material } from './model';

type Cmd = { type: string; payload: unknown };
const fmt = (v: number, d = 3) => v.toLocaleString('en-GB', { maximumFractionDigits: d });

export function AssembliesSection({ lib, ro, apply, selected, onSelect }: { lib: LibraryPart; ro: boolean; apply(label: string, cmds: Cmd[]): void; selected?: string; onSelect?(id: string | undefined): void }) {
  const [own, setOwn] = useState<string | undefined>(lib.assemblies[0]?.id);
  const sel = onSelect ? selected : own;
  const setSel = (id: string | undefined) => (onSelect ? onSelect(id) : setOwn(id));
  const cur = lib.assemblies.find(a => a.id === sel) ?? lib.assemblies[0];
  const ids = lib.assemblies.map(a => a.id);
  const save = (a: Assembly, extra: Cmd[] = [], label?: string) => apply(label ?? `Wall or slab type “${a.name}”`, [...extra, { type: 'library.putAssembly', payload: a }]);
  const create = (kind: 'wall' | 'slab') => {
    const layers: Assembly['layers'] = kind === 'wall'
      ? [{ material: 'tynk-gipsowy', thickness_mm: 15, function: 'finish' }, { material: 'silikat', thickness_mm: 240, function: 'structure' }, { material: 'eps', thickness_mm: 200, function: 'insulation' }, { material: 'tynk-cienkowarstwowy', thickness_mm: 5, function: 'finish' }]
      : [{ material: 'beton', thickness_mm: 50, function: 'finish' }, { material: 'eps', thickness_mm: 100, function: 'insulation' }, { material: 'zelbet', thickness_mm: 200, function: 'structure' }];
    const need = missingMaterials(layers, lib.materials);
    const a: Assembly = { id: '', kind, name: '', layers, named: false };
    a.name = autoName(a, [...lib.materials, ...need]);
    a.id = uniqueId(slug(a.name), ids);
    save(a, need.map(m => ({ type: 'library.putMaterial', payload: m })), `New wall or slab type “${a.name}”`);
    setSel(a.id);
  };
  const duplicate = () => {
    if (!cur) return;
    const name = `${cur.name} (copy)`, id = uniqueId(slug(name), ids);
    save({ ...cur, id, name, named: true, layers: cur.layers.map(l => ({ ...l })) }, [], `Duplicate “${cur.name}”`);
    setSel(id);
  };
  return <>
    <h2>{'Wall and slab types'}</h2>
    <p className="meta">{'Layer build-ups of walls and slabs. A floor plan that uses this catalog offers these wall types.'}</p>
    <div className="lib-asm">
      <ul className="lib-asm-list" aria-label={'Wall and slab types'}>
        {lib.assemblies.map(a => { const c = assemblyCalc(a, lib.materials); return <li key={a.id}>
          <button type="button" aria-pressed={a.id === cur?.id} data-testid={`lib-asm-${a.id}`} className={a.id === cur?.id ? 'on' : ''} onClick={() => setSel(a.id)}>
            <b>{a.name}</b><span className="meta">{a.kind === 'wall' ? 'wall' : 'slab'} · {fmt(c.thickness_mm / 10, 1)} cm{c.u !== undefined ? ` · U ${fmt(c.u, 2)}` : ''}</span>
          </button></li>; })}
        {!lib.assemblies.length && <li className="meta">{'No types yet.'}</li>}
      </ul>
      {!ro && <div className="lib-bar">
        <button className="lib-btn" onClick={() => create('wall')}>{'+ Wall type'}</button>
        <button className="lib-btn" onClick={() => create('slab')}>{'+ Slab type'}</button>
        <button className="lib-btn" disabled={!cur} onClick={duplicate}>{'Duplicate'}</button>
      </div>}
      {cur && <AssemblyForm key={cur.id} a={cur} lib={lib} ro={ro} onSave={save} onRemove={() => { apply(`Remove “${cur.name}”`, [{ type: 'library.removeAssembly', payload: { id: cur.id } }]); setSel(undefined); }} />}
    </div>
  </>;
}

function missingMaterials(layers: Assembly['layers'], lib: Material[]): Material[] {
  const out: Material[] = [];
  for (const l of layers) if (!lib.some(m => m.id === l.material) && !out.some(m => m.id === l.material)) { const c = COMMON_MATERIALS.find(m => m.id === l.material); if (c) out.push(c); }
  return out;
}

function AssemblyForm({ a, lib, ro, onSave, onRemove }: { a: Assembly; lib: LibraryPart; ro: boolean; onSave(a: Assembly, extra?: Cmd[], label?: string): void; onRemove(): void }) {
  const [name, setName] = useState(a.name);
  useEffect(() => setName(a.name), [a.name]);
  const c = assemblyCalc(a, lib.materials);
  const setLayers = (layers: Assembly['layers'], label?: string) => {
    if (!layers.length) return;
    const need = missingMaterials(layers, lib.materials);
    onSave(followName(a, { ...a, layers }, [...lib.materials, ...need]), need.map(m => ({ type: 'library.putMaterial', payload: m })), label);
  };
  const patch = (i: number, p: Partial<Assembly['layers'][number]>) => setLayers(a.layers.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= a.layers.length) return; const n = [...a.layers]; [n[i], n[j]] = [n[j], n[i]]; setLayers(n, 'Layer order'); };
  const libIds = new Set(lib.materials.map(m => m.id));
  const options = [...lib.materials, ...COMMON_MATERIALS.filter(m => !libIds.has(m.id))];
  return <section className="lib-asm-form" aria-label={'Layers'}>
    <div className="lib-bar">
      <label htmlFor={`lib-asm-name-${a.id}`}>{'Name'}</label>
      <input id={`lib-asm-name-${a.id}`} data-testid="lib-asm-name" value={name} disabled={ro} aria-describedby={`lib-asm-name-hint-${a.id}`} onChange={e => setName(e.target.value)}
        onBlur={() => { if (name.trim() && name !== a.name) onSave({ ...a, name: name.trim(), named: true }); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <span id={`lib-asm-name-hint-${a.id}`} className="meta">{isAutoName(a, lib.materials) ? 'Follows the layers until you rename it.' : 'Your own name.'}</span>
      <label>{'Kind'}<select value={a.kind} disabled={ro} onChange={e => onSave(followName(a, { ...a, kind: e.target.value as Assembly['kind'] }, lib.materials))}><option value="wall">{'wall'}</option><option value="slab">{'slab'}</option></select></label>
      {a.kind === 'wall' && <label>{'Used as'}<select data-testid="lib-asm-use" value={a.use ?? ''} disabled={ro} onChange={e => onSave(withUse(a, (e.target.value || undefined) as Assembly['use']))}>
        <option value="">{`Automatic – guessed: ${USE_LABEL[assemblyUse(a)]}`}</option>
        {(['exterior', 'interior', 'partition'] as const).map(u => <option key={u} value={u}>{USE_LABEL[u]}</option>)}
      </select></label>}
      {!ro && <button type="button" className="lib-btn" onClick={() => onSave({ ...a, name: autoName(a, lib.materials), named: false })}>{'Name from layers'}</button>}
    </div>
    <table className="lib-asm-table">
      <thead><tr><th>#</th><th>{'Material'}</th><th className="r">{'Thickness [mm]'}</th><th>{'Function'}</th><th className="r">λ</th><th className="r">R</th><th /></tr></thead>
      <tbody>{a.layers.map((l, i) => { const lc = c.layers[i]; return <tr key={i}>
        <td>{i + 1}</td>
        <td><select aria-label={`Layer ${i + 1} material`} value={materialOf(l.material, lib.materials)?.id ?? l.material} disabled={ro} onChange={e => { const m = options.find(x => x.id === e.target.value); patch(i, { material: e.target.value, ...(m && !l.function ? { function: fnFor(m) } : {}) }); }}>
          {!options.some(m => m.id === l.material) && <option value={l.material}>{l.material}</option>}
          <optgroup label={'In this catalog'}>{lib.materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>
          <optgroup label={'Typical (added to the catalog when picked)'}>{COMMON_MATERIALS.filter(m => !libIds.has(m.id)).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>
        </select></td>
        <td className="r"><Num value={l.thickness_mm} disabled={ro} label={`Layer ${i + 1} thickness`} onSet={v => patch(i, { thickness_mm: v })} /></td>
        <td><select aria-label={`Layer ${i + 1} function`} value={l.function ?? ''} disabled={ro} onChange={e => patch(i, { function: (e.target.value || undefined) as LayerFn | undefined })}>
          <option value="">—</option>{LAYER_FN.map(f => <option key={f.id} value={f.id}>{f.en}</option>)}</select></td>
        <td className="r">{lc?.lambda !== undefined ? fmt(lc.lambda, 3) : '—'}</td>
        <td className="r">{lc?.r !== undefined ? fmt(lc.r, 2) : '—'}</td>
        <td className="lib-asm-acts">{!ro && <>
          <button className="lib-link" aria-label={`Layer ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
          <button className="lib-link" aria-label={`Layer ${i + 1} down`} disabled={i === a.layers.length - 1} onClick={() => move(i, 1)}>↓</button>
          <button className="lib-link" aria-label={`Remove layer ${i + 1}`} disabled={a.layers.length < 2} onClick={() => setLayers(a.layers.filter((_, k) => k !== i), 'Remove layer')}>✕</button>
        </>}</td>
      </tr>; })}</tbody>
      <tfoot><tr><td /><td><b>{'Total'}</b></td><td className="r"><b>{fmt(c.thickness_mm, 1)}</b></td><td colSpan={2} className="r">{c.r !== undefined ? <>R = {fmt(c.r, 2)} m²K/W</> : ''}</td><td colSpan={2} className="r"><b>{c.u !== undefined ? `U = ${fmt(c.u, 2)} W/(m²K)` : 'U: —'}</b></td></tr></tfoot>
    </table>
    <p className="meta" data-testid="lib-asm-u">{uNote(a, c)}</p>
    {!ro && <div className="lib-bar">
      <button className="lib-btn" onClick={() => setLayers([...a.layers, { material: 'tynk-gipsowy', thickness_mm: 10, function: 'finish' }], 'Add layer')}>{'+ Layer'}</button>
      <button className="lib-btn danger" onClick={onRemove}>{'Delete type'}</button>
    </div>}
  </section>;
}

const USE_LABEL = { exterior: 'exterior wall', interior: 'interior wall', partition: 'partition' } as const;
const withUse = (a: Assembly, use: Assembly['use']): Assembly => { const { use: _u, ...rest } = a; return use ? { ...rest, use } : rest; };
/** U-value line (M8/M9): the WT 2026 U ≤ 0.20 limit (annex 2, external wall, ti ≥ 16 °C) is stated for walls the owner
 *  marked exterior; for a guessed use it stays as "To consider" (a guess never says "no limit"); an interior wall or
 *  partition gets no number – walls next to unheated spaces have their own limits in the regulation (to verify). */
export function uNote(a: Pick<Assembly, 'kind' | 'layers' | 'use' | 'id' | 'name'>, c: { u?: number; missing: string[] }): string {
  if (c.u === undefined) return `U not computed – no λ for: ${c.missing.join(', ')}.`;
  const both = a.kind === 'wall' && (a.use === 'interior' || a.use === 'partition');
  const rs = a.kind === 'slab' ? 'Rsi 0.10, Rse 0.04' : both ? 'Rsi 0.13 on both sides' : 'Rsi 0.13, Rse 0.04';
  const head = `Indicative U (ISO 6946: ${rs}; no thermal bridges or fixings).`;
  if (a.kind !== 'wall') return head;
  const met = c.u <= 0.2 ? 'met' : 'not met';
  const { use, guessed } = assemblyUseOf(a);
  if (!guessed && use === 'exterior') return `${head} WT 2026 annex 2 (external wall, ti ≥ 16 °C) asks for U ≤ 0.20 – ${met}.`;
  if (guessed) return `${head} To consider: if this is an exterior wall, WT 2026 annex 2 asks for U ≤ 0.20 – ${met}. Set “Used as” to confirm (guessed: ${USE_LABEL[use]}).`;
  return `${head} No limit between heated rooms; a wall next to an unheated space has its own limit in WT 2026 annex 2 (verify).`;
}

const fnFor = (m: Material): LayerFn => (m.kind === 'insulation' ? 'insulation' : m.kind === 'finish' || m.kind === 'board' ? 'finish' : m.kind === 'membrane' ? 'membrane' : 'structure');

function Num({ value, onSet, disabled, label }: { value: number; onSet(v: number): void; disabled?: boolean; label: string }) {
  const [s, setS] = useState(String(value));
  useEffect(() => setS(String(value)), [value]);
  const commit = () => { const v = Number(s.replace(',', '.')); if (Number.isFinite(v) && v > 0 && v !== value) onSet(Math.round(v * 10) / 10); else setS(String(value)); };
  return <input className="lib-asm-num" aria-label={label} inputMode="decimal" value={s} disabled={disabled} onChange={e => setS(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />;
}
