// Catalog sections other than products: materials, opening types, symbols, templates and laying patterns – a table
// per section and a one-line add form. Every edit is one library command (undo/redo, history).
import { useState, type ReactNode } from 'react';
import { slug, uniqueId, type Collection, type LibraryPart } from '../model';
import { SECTION_LABEL } from './chrome';
import { num } from './fields';

type Run = (type: string, payload: unknown) => void;

export function Footprint({ pts, label }: { pts: [number, number][]; label: string }) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0), pad = Math.max(w, h) * 0.05;
  return <svg role="img" aria-label={label} viewBox={`${x0 - pad} ${y0 - pad} ${w + 2 * pad} ${h + 2 * pad}`} style={{ width: '100%', maxHeight: 120, background: 'var(--canvas)', borderRadius: 6 }}>
    <polygon points={pts.map(p => p.join(',')).join(' ')} fill="var(--surface)" stroke="var(--ink)" strokeWidth={Math.max(w, h) / 150} />
  </svg>;
}

export function Section({ section, lib, run, ro }: { section: Exclude<Collection, 'products' | 'assemblies'>; lib: LibraryPart; run: Run; ro: boolean }) {
  const [name, setName] = useState('');
  const [extra, setExtra] = useState('');
  const [kind, setKind] = useState('');
  const ids = (c: Collection) => lib[c].map(x => x.id);
  const remove = (verb: string, id: string) => run(`library.remove${verb}`, { id });
  const del = (verb: string, id: string) => !ro && <button className="lib-link" aria-label={`Remove ${id}`} onClick={() => remove(verb, id)}>✕</button>;
  const add = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const n = name.trim(); if (!n) return;
    const id = uniqueId(slug(n), ids(section));
    if (section === 'materials') run('library.putMaterial', { id, name: n, kind: kind || 'other', ...(num(extra) ? { lambda: num(extra) } : {}) });
    if (section === 'openingTypes') {
      const m = extra.match(/^(\d+)\s*[x×]\s*(\d+)$/); if (!m) return;
      run('library.putOpeningType', { id, name: n, kind: kind === 'window' ? 'window' : 'door', nominal: { width_mm: Number(m[1]), height_mm: Number(m[2]) } });
    }
    if (section === 'templates') run('library.putTemplate', { id, name: n, kind: (kind || 'finish'), products: extra.split(',').map(s => s.trim()).filter(x => lib.products.some(p => p.id === x)) });
    if (section === 'patterns') run('library.putPattern', { id, name: n, kind: kind || 'grid', ...(num(extra) !== undefined ? { offset: Math.min(1, Math.max(0, num(extra)!)) } : {}) });
    if (section === 'symbols') {
      const m = extra.match(/^(\d+)\s*[x×]\s*(\d+)$/); if (!m) return;
      const w = Number(m[1]) / 2, d = Number(m[2]) / 2;
      run('library.putSymbol', { id, name: n, footprint_mm: [[-w, -d], [w, -d], [w, d], [-w, d]] });
    }
    setName(''); setExtra('');
  };
  const kinds: Record<string, [string, string][]> = {
    materials: [['masonry', 'masonry'], ['concrete', 'concrete'], ['insulation', 'insulation'], ['board', 'board'], ['finish', 'finish'], ['membrane', 'membrane'], ['timber', 'timber'], ['metal', 'metal'], ['other', 'other']],
    openingTypes: [['door', 'door'], ['window', 'window']],
    templates: [['finish', 'finish'], ['room', 'room'], ['schedule', 'schedule'], ['other', 'other']],
    patterns: [['grid', 'grid'], ['brick', 'brick'], ['herringbone', 'herringbone'], ['chevron', 'chevron'], ['custom', 'custom']],
    symbols: [],
  };
  const extraLabel: Record<string, string> = {
    materials: 'λ [W/(m·K)]', openingTypes: 'Nominal size “800×2000”',
    templates: 'Products (ids, comma)', patterns: 'Offset 0–1', symbols: 'Outline “600×450” mm',
  };
  let body: ReactNode;
  if (section === 'materials') body = <table><thead><tr><th>{'Name'}</th><th>{'Kind'}</th><th className="r">λ</th><th className="r">{'Density'}</th><th /></tr></thead>
    <tbody>{lib.materials.map(m => <tr key={m.id}><td>{m.name}</td><td>{kinds.materials.find(k => k[0] === m.kind)?.[1]}</td><td className="r">{m.lambda ?? ''}</td><td className="r">{m.density ?? ''}</td><td>{del('Material', m.id)}</td></tr>)}</tbody></table>;
  else if (section === 'openingTypes') body = <table><thead><tr><th>{'Name'}</th><th>{'Kind'}</th><th className="r">{'Nominal'}</th><th className="r">{'Structural'}</th><th /></tr></thead>
    <tbody>{lib.openingTypes.map(o => <tr key={o.id}><td>{o.name}</td><td>{o.kind === 'door' ? 'door' : 'window'}</td><td className="r">{o.nominal.width_mm}×{o.nominal.height_mm}</td><td className="r">{o.structural ? `${o.structural.width_mm}×${o.structural.height_mm}` : '–'}</td><td>{del('OpeningType', o.id)}</td></tr>)}</tbody></table>;
  else if (section === 'symbols') body = <div className="lib-grid">{lib.symbols.map(s => <div key={s.id} className="lib-card"><Footprint pts={s.footprint_mm} label={s.name} /><b>{s.name}</b><span className="meta">{s.product ? 'from product model' : 'manual'} {del('Symbol', s.id)}</span></div>)}</div>;
  else if (section === 'templates') body = <ul>{lib.templates.map(x => <li key={x.id}><b>{x.name}</b> <span className="meta">{x.description}</span><div>{x.products.map(pid => <span key={pid} className="lib-pill">{lib.products.find(p => p.id === pid)?.name ?? `⚠ ${pid}`}</span>)}</div>{del('Template', x.id)}</li>)}</ul>;
  else body = <table><thead><tr><th>{'Name'}</th><th>{'Kind'}</th><th className="r">{'Offset'}</th><th className="r">{'Angle'}</th><th /></tr></thead>
    <tbody>{lib.patterns.map(p => <tr key={p.id}><td>{p.name} <span className="meta">{p.id}</span></td><td>{kinds.patterns.find(k => k[0] === p.kind)?.[1]}</td><td className="r">{p.offset ?? ''}</td><td className="r">{p.angleDeg ?? ''}</td><td>{del('Pattern', p.id)}</td></tr>)}</tbody></table>;
  return <>
    <h2>{SECTION_LABEL[section]}</h2>
    {lib[section].length ? body : <div className="lib-empty">{`No ${SECTION_LABEL[section].toLowerCase()} yet.`}</div>}
    {!ro && <form className="lib-bar" onSubmit={add}>
      <label>{'Name'}<input value={name} onChange={e => setName(e.target.value)} required /></label>
      {kinds[section].length > 0 && <label>{'Kind'}<select value={kind} onChange={e => setKind(e.target.value)}>{kinds[section].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
      <label>{extraLabel[section]}<input value={extra} onChange={e => setExtra(e.target.value)} /></label>
      <button className="lib-btn" type="submit">{'Add'}</button>
    </form>}
  </>;
}
