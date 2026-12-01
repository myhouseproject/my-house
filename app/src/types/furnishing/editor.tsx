// Furniture & fixtures editor (E20-F01-S01..S05, ux.md §4.16): catalogue browser (Library input + type defaults)
// with filters, drag into the plan (or "Wstaw" – the non-drag alternative), snaps back-to-wall / edge-to-edge /
// corner, typed offset from a named corner, rotation, mounting height, clearance zones hatched when violated,
// checks list and service requests.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { L, Viewport, fitView, useIsPhone } from '../../sdk/ui';
import { type Analysis, type Resolved, analyze, servicePoint, zoneViolated } from './compute';
import { type Pt, add, bbox, onWall, rectPoly, wallOf } from './kit';
import { KIT_CSS, RoomsPlan, clientToPlan, planBounds, pts } from './kitview';
import { type CatalogItem, type Category, type FurnishingPart, CATEGORIES, CATEGORY_LABEL, PART, SERVICE_LABEL } from './model';
import { snapPlacement } from './snap';
import './furnishing.css';

const DND = 'application/x-myhouse-product';
type Drag = { id: string; start: Pt; now: Pt };

export default function FurnishingEditor(props: EditorProps) {
  const { component, inputs, locale, dispatch, selection, select } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<FurnishingPart>(component.parts, PART);
  const a: Analysis = useMemo(() => analyze(part, inputs), [part, inputs]);
  const isPhone = useIsPhone();
  const [roomId, setRoomId] = useState<string | undefined>(undefined);
  const room = a.ctx.rooms.find(r => r.id === roomId) ?? a.ctx.rooms[0];
  const selId = selection.map(s => s.split('#').pop()!).find(id => part.items.some(i => i.id === id));
  const sel = a.resolved.find(r => r.item.id === selId);
  const [drag, setDrag] = useState<Drag | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const urn = (id: string) => `${component.component.workspace}/${component.component.id}#${id}`;
  const pick = (id: string | null) => select(id ? [urn(id)] : []);
  const run = (type: string, payload: unknown, label?: string) => { if (!readOnly) dispatch(type, payload as Json, label ? { label } : undefined); };

  // ---- catalogue filters ----
  const [q, setQ] = useState(''); const [cat, setCat] = useState<Category | ''>(''); const [supplier, setSupplier] = useState('');
  const [maxPrice, setMaxPrice] = useState(''); const [maxW, setMaxW] = useState('');
  const suppliers = [...new Set(a.catalog.map(c => c.supplier).filter((s): s is string => !!s))].sort();
  const list = a.catalog.filter(c => (!cat || c.category === cat) && (!supplier || c.supplier === supplier)
    && (!q || `${c.name.pl} ${c.name.en} ${c.key}`.toLowerCase().includes(q.toLowerCase()))
    && (!maxPrice || (c.price ?? 0) <= Number(maxPrice)) && (!maxW || c.size.w <= Number(maxW)));

  const insert = (c: CatalogItem, at?: Pt) => {
    if (!room && !at) return;
    const desired: Pt = at ?? (() => { const w = room!.walls[0]; return onWall(w, w.length / 2, c.size.d / 2); })();
    const s = snapPlacement(a.ctx, c, desired, { roomHint: room?.id, resolved: a.resolved, free: c.mount === 'floor' && !at ? false : undefined });
    if (!s) { frame?.notify(t('Upuść wewnątrz pomieszczenia', 'Drop inside a room'), 'warning'); return; }
    run('furnishing.place', { product: c.key, room: s.room, ...(s.host ? { host: s.host } : { at: s.at }) }, t(`Wstaw ${c.name.pl}`, `Place ${c.name.en}`));
  };

  // ---- drag of placed items (Viewport tool) ----
  const preview = (r: Resolved): Resolved => {
    if (!drag || drag.id !== r.item.id) return r;
    const c = add(r.center, [drag.now[0] - drag.start[0], drag.now[1] - drag.start[1]]);
    return { ...r, center: c, footprint: rectPoly(c, r.cat.size.w, r.cat.size.d, r.rot) };
  };
  const tools = readOnly ? undefined : {
    onElementDown(id: string) { const r = a.resolved.find(x => x.item.id === id); if (!r) return false; pick(id); setDrag({ id, start: [0, 0], now: [0, 0] }); frame?.beginInteraction(); return true; },
    onToolMove(d: { dx: number; dy: number }) { setDrag(g => (g ? { ...g, now: [d.dx, d.dy] } : g)); },
    onToolUp() {
      const g = drag; setDrag(null); frame?.endInteraction();
      const r = g && a.resolved.find(x => x.item.id === g.id); if (!g || !r || (Math.abs(g.now[0]) < 1 && Math.abs(g.now[1]) < 1)) return;
      const desired = add(r.center, g.now);
      const s = snapPlacement(a.ctx, r.cat, desired, { roomHint: r.item.room, self: r.item.id, from: r.item.host?.from, resolved: a.resolved });
      if (s) run('furnishing.move', { id: r.item.id, room: s.room, ...(s.host ? { host: s.host } : { at: s.at, rot: r.rot }) });
    },
  };

  // ---- keyboard nudge (non-drag alternative): arrows 10 mm, Shift 100 mm; R rotates; Delete removes ----
  const onKey = (e: React.KeyboardEvent) => {
    if (!sel || readOnly || (e.target as HTMLElement).tagName === 'INPUT') return;
    const step = e.shiftKey ? 100 : 10;
    const k = e.key;
    if (k === 'Delete' || k === 'Backspace') { run('furnishing.remove', { id: sel.item.id }); pick(null); e.preventDefault(); return; }
    if (k === 'r' || k === 'R') { run('furnishing.rotate', { id: sel.item.id, rot: sel.item.rot + 90 }); e.preventDefault(); return; }
    const d: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!d[k]) return;
    e.preventDefault();
    if (sel.item.host && sel.wall) {
      const along = d[k][0] * sel.wall.dir[0] + d[k][1] * sel.wall.dir[1] || (k === 'ArrowRight' || k === 'ArrowDown' ? step : -step);
      const sign = sel.item.host.from === 'end' ? -1 : 1;
      run('furnishing.setOffset', { id: sel.item.id, u: Math.max(0, sel.item.host.u + sign * along) });
    } else run('furnishing.move', { id: sel.item.id, at: add(sel.center, d[k]) });
  };

  // ---- frame: ribbon + status ----
  const errors = a.findings.filter(f => f.severity === 'error').length, warnings = a.findings.filter(f => f.severity === 'warning').length;
  const requests = a.resolved.reduce((n, r) => n + (r.placed ? r.cat.services.length : 0), 0);
  useEffect(() => {
    frame?.setStatus([
      { id: 'items', text: `${part.items.length} ${t('elementów', 'items')}` },
      { id: 'problems', text: `${errors} ${t('błędów', 'errors')} · ${warnings} ${t('ostrzeżeń', 'warnings')}`, tone: errors ? 'danger' : warnings ? 'warning' : 'success' },
      { id: 'requests', text: `${requests} ${t('zapotrzebowań na przyłącza', 'service requests')}`, tone: requests ? 'warning' : 'neutral' },
    ]);
  }, [frame, part.items.length, errors, warnings, requests, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!frame) return;
    frame.setRibbon([{ id: 'furnishing', label: t('Wyposażenie', 'Furnishing'), groups: [
      { id: 'edit', label: t('Element', 'Item'), commands: [
        { id: 'rot', label: t('Obróć 90°', 'Rotate 90°'), icon: 'M4 12a8 8 0 1 1 3 6M4 18v-6h6', shortcut: 'R', disabled: !sel || readOnly, onClick: () => sel && run('furnishing.rotate', { id: sel.item.id, rot: sel.item.rot + 90 }) },
        { id: 'dup', label: t('Powiel', 'Duplicate'), icon: 'M8 8h12v12H8zM4 4h12v2', disabled: !sel || readOnly, onClick: () => sel && run('furnishing.duplicate', { id: sel.item.id, shift: sel.cat.size.w }) },
        { id: 'del', label: t('Usuń', 'Delete'), icon: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', shortcut: 'Del', disabled: !sel || readOnly, onClick: () => { if (sel) { run('furnishing.remove', { id: sel.item.id }); pick(null); } } },
      ] },
      { id: 'checks', label: t('Kontrole', 'Checks'), commands: [
        { id: 'swing', label: t('Pole drzwi', 'Door swings'), icon: 'M4 20V4h2a14 14 0 0 1 14 14v2', active: part.settings.swingChecks, disabled: readOnly, onClick: () => run('furnishing.setSettings', { swingChecks: !part.settings.swingChecks }) },
      ] },
    ] }]);
  }, [frame, sel?.item.id, sel?.item.rot, part.settings.swingChecks, readOnly, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a.ctx.rooms.length) {
    return <div className="page fu"><style>{KIT_CSS}</style><div className="card empty"><p>{t('Brak pomieszczeń. Połącz wejście „Pomieszczenia” (model budynku lub rzut kondygnacji), a najlepiej też „Rzut kondygnacji” – wtedy znane są drzwi i ich otwieranie.', 'No rooms. Connect the “Rooms” input (building model or floor plan), ideally also “Floor plan level” for doors and swings.')}</p></div></div>;
  }
  const b = planBounds(a.ctx);
  const n = (v: number) => Math.round(v).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB');

  return (
    <div className={'page fu' + (isPhone ? ' phone' : '')} onKeyDown={onKey}>
      <style>{KIT_CSS}</style>
      <div className="fu-grid">
        <aside className="card fu-cat" aria-label={t('Katalog', 'Catalogue')}>
          <h2>{t('Katalog', 'Catalogue')}</h2>
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Szukaj…', 'Search…')} aria-label={t('Szukaj w katalogu', 'Search the catalogue')} />
          <div className="fu-filters">
            <select value={cat} onChange={e => setCat(e.target.value as Category | '')} aria-label={t('Kategoria', 'Category')}>
              <option value="">{t('Wszystkie kategorie', 'All categories')}</option>
              {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c][locale]}</option>)}
            </select>
            <select value={supplier} onChange={e => setSupplier(e.target.value)} aria-label={t('Dostawca', 'Supplier')}>
              <option value="">{t('Każdy dostawca', 'Any supplier')}</option>
              {suppliers.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <label>{t('Cena do', 'Price ≤')} <input inputMode="numeric" value={maxPrice} onChange={e => setMaxPrice(e.target.value.replace(/\D/g, ''))} aria-label={t('Cena maksymalna (zł)', 'Max price (PLN)')} /> zł</label>
            <label>{t('Szer. do', 'Width ≤')} <input inputMode="numeric" value={maxW} onChange={e => setMaxW(e.target.value.replace(/\D/g, ''))} aria-label={t('Szerokość maksymalna (mm)', 'Max width (mm)')} /> mm</label>
          </div>
          <ul className="fu-list">
            {list.map(c => (
              <li key={c.key} draggable={!readOnly} onDragStart={e => { e.dataTransfer.setData(DND, c.key); e.dataTransfer.effectAllowed = 'copy'; }}>
                <div className="fu-li-main"><b>{c.name[locale]}</b><span className="meta">{n(c.size.w)}×{n(c.size.d)}×{n(c.size.h)} · {CATEGORY_LABEL[c.category][locale]}{c.price !== undefined ? ` · ${n(c.price)} zł` : ''}{c.key.startsWith('generic:') ? '' : ' · ◆'}</span></div>
                <button className="btn sm" disabled={readOnly} onClick={() => insert(c)} aria-label={`${t('Wstaw', 'Place')} ${c.name[locale]}`}>{t('Wstaw', 'Place')}</button>
              </li>))}
            {!list.length && <li className="meta">{t('Nic nie pasuje do filtrów.', 'Nothing matches the filters.')}</li>}
          </ul>
          <p className="meta">{t('Przeciągnij na rzut albo „Wstaw” – element stanie tyłem do ściany S1 wybranego pomieszczenia.', 'Drag onto the plan or “Place” – the item stands with its back to wall S1 of the chosen room.')}</p>
        </aside>

        <section className="card fu-plan" ref={host} tabIndex={0} aria-label={t('Rzut wyposażenia', 'Furniture plan')}
          onDragOver={e => { if (e.dataTransfer.types.includes(DND)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={e => { const key = e.dataTransfer.getData(DND); const c = a.catalog.find(x => x.key === key); const p = clientToPlan(host.current, e.clientX, e.clientY); if (c && p) { e.preventDefault(); insert(c, p); } }}>
          <div className="fu-toolbar">
            <label>{t('Pomieszczenie', 'Room')} <select value={room?.id} onChange={e => setRoomId(e.target.value)}>{a.ctx.rooms.map(r => <option key={r.id} value={r.id}>{r.id} · {r.name}</option>)}</select></label>
            <span className="meta">{t('sufit', 'ceiling')} {n(room?.clearHeight ?? 0)} mm{room && !room.clearHeightKnown ? ` (${t('przyjęty', 'assumed')})` : ''} · {a.ctx.source === 'solution' ? t('drzwi z rzutu', 'doors from the plan') : t('bez położenia drzwi – połącz rzut kondygnacji', 'no door positions – connect the floor plan level')}</span>
          </div>
          <Viewport key={a.ctx.rooms.length > 3 ? room?.id : 'all'} initial={fitView(a.ctx.rooms.length > 3 && room ? bbox(room.polygon) : b, a.ctx.rooms.length > 3 ? 0.25 : 0.08)} className="fu-vp" label={t('Rzut', 'Plan')} onSelect={id => pick(id && part.items.some(i => i.id === id) ? id : null)} tools={tools}>
            {api => (
              <g>
                <RoomsPlan ctx={a.ctx} px={api.px} activeRoom={room?.id} onRoom={id => setRoomId(id)} />
                <defs><pattern id="fu-hatch" width={api.px(8)} height={api.px(8)} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2={api.px(8)} stroke="#9B1C1C" strokeWidth={api.px(1.5)} /></pattern></defs>
                {a.resolved.filter(r => r.placed).map(r0 => {
                  const r = preview(r0); const bad = zoneViolated(a, r.item.id);
                  return r.zone ? <polygon key={'z' + r.item.id} points={pts(drag?.id === r.item.id ? rectPoly(add(r.center, [r.front[0] * (r.cat.size.d / 2 + r.cat.clearance.front / 2), r.front[1] * (r.cat.size.d / 2 + r.cat.clearance.front / 2)]), r.cat.size.w + 2 * r.cat.clearance.side, r.cat.clearance.front, r.rot) : r.zone)}
                    className={'fu-zone' + (bad ? ' bad' : '')} fill={bad ? 'url(#fu-hatch)' : undefined} strokeWidth={api.px(1)} /> : null;
                })}
                {a.resolved.filter(r => r.placed).map(r0 => {
                  const r = preview(r0); const probs = a.findings.filter(f => f.item === r.item.id && f.severity !== 'info');
                  const tone = probs.some(f => f.severity === 'error') ? ' err' : probs.length ? ' warn' : '';
                  return (
                    <g key={r.item.id} data-id={r.item.id} className={'fu-item' + tone + (r.item.id === selId ? ' sel' : '') + (r.cat.mount === 'wall' ? ' wall' : '')} role="button" aria-label={`${r.item.label ?? r.cat.name[locale]} ${r.item.id}`}>
                      <polygon points={pts(r.footprint)} strokeWidth={api.px(r.item.id === selId ? 2.5 : 1.5)} />
                      <line x1={r.center[0]} y1={r.center[1]} x2={r.center[0] + r.front[0] * r.cat.size.d / 2} y2={r.center[1] + r.front[1] * r.cat.size.d / 2} strokeWidth={api.px(1)} className="fu-front" />
                      <text x={r.center[0]} y={r.center[1]} fontSize={api.px(11)} textAnchor="middle" dominantBaseline="middle">{r.item.label ?? r.cat.name[locale]}</text>
                    </g>);
                })}
                {a.resolved.filter(r => r.placed).flatMap(r => r.cat.services.map((s, i) => { const p = servicePoint(r, s); return <g key={`${r.item.id}-s${i}`} className="fu-req"><circle cx={p[0]} cy={p[1]} r={api.px(6)} strokeWidth={api.px(1.2)} /><text x={p[0]} y={p[1]} fontSize={api.px(8)} textAnchor="middle" dominantBaseline="central">?</text><title>{SERVICE_LABEL[s.kind][locale]} h {s.h}</title></g>; }))}
                {sel?.wall && sel.uCenter !== undefined && !drag && (() => {
                  const w = sel.wall, from = sel.item.host!.from, c0 = from === 'end' ? w.length : 0;
                  const p0 = onWall(w, c0, -api.px(14)), p1 = onWall(w, sel.uCenter, -api.px(14));
                  return <g className="fu-dim"><line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} strokeWidth={api.px(1)} /><text x={(p0[0] + p1[0]) / 2} y={(p0[1] + p1[1]) / 2} fontSize={api.px(10)} textAnchor="middle" dy={-api.px(4)}>{n(sel.item.host!.u)}</text></g>;
                })()}
              </g>)}
          </Viewport>
        </section>

        <aside className="card fu-side">
          {sel ? <Inspector sel={sel} a={a} t={t} locale={locale} readOnly={readOnly} run={run} n={n} /> : <p className="meta">{t('Wybierz element na rzucie. Strzałki przesuwają o 10 mm (Shift 100 mm), R obraca, Delete usuwa.', 'Select an item on the plan. Arrows move by 10 mm (Shift 100 mm), R rotates, Delete removes.')}</p>}
          <h3>{t('Kontrole', 'Checks')} ({a.findings.length})</h3>
          <ul className="fu-findings">
            {a.findings.map((f, i) => (
              <li key={i} className={'sev-' + f.severity}><button className="link" onClick={() => pick(f.item)}>{f.message[locale]}</button></li>))}
            {!a.findings.length && <li className="meta">{t('Brak uwag.', 'No issues.')}</li>}
          </ul>
        </aside>
      </div>
    </div>);
}

function Num({ label, value, onSet, disabled, unit = 'mm', min = 0 }: { label: string; value: number; onSet(v: number): void; disabled?: boolean; unit?: string; min?: number }) {
  const [v, setV] = useState(String(Math.round(value * 10) / 10));
  useEffect(() => setV(String(Math.round(value * 10) / 10)), [value]);
  const commit = () => { const x = Number(v.replace(',', '.')); if (Number.isFinite(x) && x >= min && x !== value) onSet(x); else setV(String(value)); };
  return <label className="fu-num">{label}<span><input value={v} disabled={disabled} inputMode="decimal" onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} aria-label={label} />{unit}</span></label>;
}

function Inspector({ sel, a, t, locale, readOnly, run, n }: { sel: Resolved; a: Analysis; t: (pl: string, en: string) => string; locale: 'pl' | 'en'; readOnly: boolean; run(type: string, p: unknown, label?: string): void; n(v: number): string }) {
  const it = sel.item, id = it.id, wall = sel.wall;
  const corner = wall ? (it.host!.from === 'end' ? wall.corners[1] : wall.corners[0]) : undefined;
  return (
    <div className="fu-insp">
      <h2>{it.label ?? sel.cat.name[locale]} <span className="meta">{id}</span></h2>
      <label className="fu-num">{t('Produkt', 'Product')}<select value={it.product} disabled={readOnly} onChange={e => run('furnishing.setProduct', { id, product: e.target.value })}>
        {a.catalog.filter(c => c.category === sel.cat.category || c.key === it.product).map(c => <option key={c.key} value={c.key}>{c.name[locale]}</option>)}</select></label>
      <label className="fu-num">{t('Opis', 'Label')}<input defaultValue={it.label ?? ''} disabled={readOnly} onBlur={e => { if ((e.target.value || null) !== (it.label ?? null)) run('furnishing.setLabel', { id, label: e.target.value || null }); }} /></label>
      {it.host && wall ? (<>
        <p className="meta">{t('Tyłem do ściany', 'Back to wall')} {sel.room?.id}.{wall.id} ({n(wall.length)} mm)</p>
        <Num label={`${t('Oś od narożnika', 'Axis from corner')} ${corner}`} value={it.host.u} disabled={readOnly} onSet={v => run('furnishing.setOffset', { id, u: v })} />
        <div className="fu-row">
          <button className="btn sm" disabled={readOnly} onClick={() => run('furnishing.setOffset', { id, from: it.host!.from === 'end' ? 'start' : 'end', u: Math.max(0, wall.length - it.host!.u) })}>{t('Mierz od', 'Measure from')} {it.host.from === 'end' ? wall.corners[0] : wall.corners[1]}</button>
          <button className="btn sm" disabled={readOnly} onClick={() => run('furnishing.move', { id, at: sel.center, rot: sel.rot })}>{t('Odepnij od ściany', 'Detach from wall')}</button>
        </div>
        <Num label={t('Odsunięcie od lica', 'Gap from face')} value={it.host.gap} disabled={readOnly} onSet={v => run('furnishing.setOffset', { id, gap: v })} />
      </>) : (<>
        <Num label="X" value={sel.center[0]} min={-1e9} disabled={readOnly} onSet={v => run('furnishing.move', { id, at: [v, sel.center[1]] })} />
        <Num label="Y" value={sel.center[1]} min={-1e9} disabled={readOnly} onSet={v => run('furnishing.move', { id, at: [sel.center[0], v] })} />
        {sel.room && <button className="btn sm" disabled={readOnly} onClick={() => { const s = snapPlacement(a.ctx, sel.cat, sel.center, { roomHint: sel.room!.id, self: id, resolved: a.resolved }); if (s?.host) run('furnishing.move', { id, room: s.room, host: s.host }); }}>{t('Dosuń tyłem do ściany', 'Snap back to wall')}</button>}
      </>)}
      <Num label={t('Obrót', 'Rotation')} unit="°" value={it.rot} min={-360} disabled={readOnly} onSet={v => run('furnishing.rotate', { id, rot: v })} />
      <Num label={t('Wysokość montażu (spód)', 'Mounting height (bottom)')} value={sel.z0} disabled={readOnly} onSet={v => run('furnishing.setHeight', { id, z: v })} />
      <div className="fu-size">
        {(['w', 'd', 'h'] as const).map(k => <Num key={k} label={{ w: t('Szer.', 'W'), d: t('Głęb.', 'D'), h: t('Wys.', 'H') }[k]} value={sel.cat.size[k]} min={1} disabled={readOnly} onSet={v => run('furnishing.setSize', { id, size: { ...sel.cat.size, [k]: v } })} />)}
      </div>
      <Num label={t('Strefa dojścia z przodu', 'Clearance in front')} value={sel.cat.clearance.front} disabled={readOnly} onSet={v => run('furnishing.setClearance', { id, clearance: { front: v, side: sel.cat.clearance.side } })} />
      <p className="meta">{t('Góra', 'Top')} {n(sel.z1)} mm · {t('sufit', 'ceiling')} {n(sel.room?.clearHeight ?? 0)} mm</p>
      {sel.cat.services.length > 0 && <><h3>{t('Przyłącza (zapotrzebowanie)', 'Services (requests)')}</h3>
        <ul className="fu-svc">{sel.cat.services.map((s, i) => <li key={i}>? {SERVICE_LABEL[s.kind][locale]} – h {n(s.h)} mm</li>)}</ul>
        <p className="meta">{t('Trafiają do składników „Światło i elektryka” i „Instalacje wod-kan” jako nierozwiązane punkty.', 'They appear in “Lighting & electrics” and “Plumbing” as unresolved points.')}</p></>}
      <div className="fu-row">
        <button className="btn sm" disabled={readOnly} onClick={() => run('furnishing.rotate', { id, rot: it.rot + 90 })}>{t('Obróć 90°', 'Rotate 90°')}</button>
        <button className="btn sm danger" disabled={readOnly} onClick={() => run('furnishing.remove', { id })}>{t('Usuń', 'Delete')}</button>
      </div>
      {wallOf(sel.room, it.host?.wall) ? null : it.host ? <p className="fu-warn">{t('Ściana nie istnieje w pomieszczeniu – element nie jest ustawiony.', 'The wall is not in the room – the item is not placed.')}</p> : null}
    </div>);
}
