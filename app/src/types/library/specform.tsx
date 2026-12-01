// "Parametry wykończenia" – the spec form of a finish product (paint, plaster/microcement, wallpaper, panels/slats,
// boards/LVT, carpet, stone, ceiling, trims). Each field commits on blur/change as one library.updateProduct
// (the whole spec group is validated by the schema; incomplete groups are kept as a local draft until valid).
import { useState } from 'react';
import { FinishSpecs, PAINT_SHEENS, finishQuantity } from '../../contracts/r2b';
import { L } from '../../sdk/ui';
import type { Product } from './model';

type Spec = keyof FinishSpecs;
type F = { k: string; pl: string; en: string; t: 'num' | 'int' | 'text' | 'enum' | 'nums' | 'pair' | 'bool' | 'multi'; opts?: readonly string[] };
export const SPEC_FIELDS: Record<Spec, F[]> = {
  paint: [
    { k: 'system', pl: 'System kolorów', en: 'Colour system', t: 'enum', opts: ['NCS', 'RAL', 'manufacturer', 'other'] }, { k: 'code', pl: 'Kod koloru', en: 'Colour code', t: 'text' },
    { k: 'sheen', pl: 'Połysk', en: 'Sheen', t: 'enum', opts: PAINT_SHEENS }, { k: 'coverage_m2_per_l', pl: 'Wydajność [m²/l, 1 warstwa]', en: 'Coverage [m²/l per coat]', t: 'num' },
    { k: 'coats', pl: 'Warstwy', en: 'Coats', t: 'int' }, { k: 'cans_l', pl: 'Opakowania [l] (np. 10, 5, 2,5)', en: 'Can sizes [l]', t: 'nums' }, { k: 'hex', pl: 'Kolor podglądu (#rrggbb)', en: 'Preview colour', t: 'text' },
  ],
  plaster: [
    { k: 'consumption_kg_m2', pl: 'Zużycie [kg/m², cały system]', en: 'Consumption [kg/m²]', t: 'num' }, { k: 'bag_kg', pl: 'Worek [kg]', en: 'Bag [kg]', t: 'num' },
    { k: 'layers', pl: 'Warstwy', en: 'Layers', t: 'int' }, { k: 'thickness_mm', pl: 'Grubość [mm]', en: 'Thickness [mm]', t: 'num' }, { k: 'sealer_m2_per_l', pl: 'Lakier/impregnat [m²/l]', en: 'Sealer [m²/l]', t: 'num' },
  ],
  wallpaper: [
    { k: 'roll_width_mm', pl: 'Szerokość rolki [mm]', en: 'Roll width [mm]', t: 'num' }, { k: 'roll_length_m', pl: 'Długość rolki [m]', en: 'Roll length [m]', t: 'num' },
    { k: 'repeat_mm', pl: 'Raport wzoru [mm]', en: 'Pattern repeat [mm]', t: 'num' }, { k: 'match', pl: 'Dopasowanie', en: 'Match', t: 'enum', opts: ['free', 'straight', 'offset', 'reversed'] },
  ],
  panel: [
    { k: 'module_width_mm', pl: 'Szerokość modułu [mm]', en: 'Module width [mm]', t: 'num' }, { k: 'length_mm', pl: 'Długość [mm]', en: 'Length [mm]', t: 'num' },
    { k: 'gap_mm', pl: 'Odstęp [mm]', en: 'Gap [mm]', t: 'num' }, { k: 'depth_mm', pl: 'Głębokość [mm]', en: 'Depth [mm]', t: 'num' }, { k: 'orientation', pl: 'Kierunek', en: 'Orientation', t: 'enum', opts: ['vertical', 'horizontal'] },
  ],
  board: [
    { k: 'length_mm', pl: 'Długość deski [mm]', en: 'Board length [mm]', t: 'num' }, { k: 'width_mm', pl: 'Szerokość deski [mm]', en: 'Board width [mm]', t: 'num' },
    { k: 'layouts', pl: 'Układy', en: 'Layouts', t: 'multi', opts: ['straight', 'brick', 'herringbone', 'chevron', 'diagonal'] }, { k: 'click', pl: 'Na klik', en: 'Click system', t: 'bool' }, { k: 'wear_class', pl: 'Klasa ścieralności', en: 'Wear class', t: 'text' },
  ],
  carpet: [{ k: 'roll_width_mm', pl: 'Szerokość rolki [mm]', en: 'Roll width [mm]', t: 'num' }, { k: 'pile', pl: 'Runo', en: 'Pile', t: 'text' }],
  stone: [
    { k: 'type', pl: 'Kamień', en: 'Stone', t: 'enum', opts: ['marble', 'granite', 'travertine', 'limestone', 'slate', 'quartzite', 'agglomerate', 'other'] },
    { k: 'slab_mm', pl: 'Płyta/blok [mm] (szer × dł)', en: 'Slab [mm] (w × l)', t: 'pair' }, { k: 'sealing', pl: 'Wymaga impregnacji', en: 'Needs sealing', t: 'bool' },
  ],
  ceiling: [
    { k: 'board_mm', pl: 'Płyta [mm] (szer × dł)', en: 'Board [mm] (w × l)', t: 'pair' }, { k: 'profile_system', pl: 'System profili', en: 'Profile system', t: 'text' },
    { k: 'grid_mm', pl: 'Rozstaw [mm]', en: 'Grid [mm]', t: 'pair' }, { k: 'profile_m_per_m2', pl: 'Profile [m/m²]', en: 'Profiles [m/m²]', t: 'num' },
  ],
  trim: [{ k: 'profile', pl: 'Profil', en: 'Profile', t: 'text' }, { k: 'piece_length_mm', pl: 'Długość sztuki [mm]', en: 'Piece length [mm]', t: 'num' }, { k: 'height_mm', pl: 'Wysokość [mm]', en: 'Height [mm]', t: 'num' }],
};
const DEFAULTS: Partial<Record<Spec, Record<string, unknown>>> = { paint: { coats: 2 }, wallpaper: { repeat_mm: 0, match: 'straight' }, panel: { gap_mm: 0 }, board: { layouts: ['straight', 'brick'] } };
const num = (s: string) => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) ? v : undefined; };

export function SpecForm({ p, spec, locale, ro, onSave }: { p: Product; spec: Spec; locale: 'pl' | 'en'; ro: boolean; onSave(value: unknown): void }) {
  const t = L(locale);
  const [draft, setDraft] = useState<Record<string, unknown>>(() => ({ ...DEFAULTS[spec], ...((p[spec] as Record<string, unknown> | undefined) ?? {}) }));
  const shape = (FinishSpecs.shape[spec] as unknown as { unwrap(): { safeParse(v: unknown): { success: boolean; data?: unknown; error?: { issues: { path: (string | number)[] }[] } } } }).unwrap();
  const check = shape.safeParse(draft);
  const commit = (next: Record<string, unknown>) => { setDraft(next); const r = shape.safeParse(next); if (r.success && !ro) onSave(r.data); };
  const set = (k: string, v: unknown) => { const n = { ...draft }; if (v === undefined || v === '') delete n[k]; else n[k] = v; commit(n); };
  const missing = check.success ? [] : [...new Set(check.error!.issues.map(i => String(i.path[0])))];
  const q = check.success ? finishQuantity({ [spec]: check.data, pack: p.pack } as never, { area_m2: 10, length_m: 10, height_mm: 2600 }) : undefined;
  return <div className="lib-form">
    {SPEC_FIELDS[spec].map(f => {
      const v = draft[f.k], label = f[locale] + (missing.includes(f.k) ? ' *' : '');
      if (f.t === 'enum') return <label key={f.k}>{label}<select value={String(v ?? '')} disabled={ro} onChange={e => set(f.k, e.target.value || undefined)}><option value="">–</option>{f.opts!.map(o => <option key={o}>{o}</option>)}</select></label>;
      if (f.t === 'bool') return <label key={f.k} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!v} disabled={ro} onChange={e => set(f.k, e.target.checked)} />{label}</label>;
      if (f.t === 'multi') return <fieldset key={f.k} className="wide" disabled={ro}><legend className="meta">{label}</legend>{f.opts!.map(o => <label key={o} style={{ display: 'inline-flex', flexDirection: 'row', gap: 4, marginRight: 8 }}><input type="checkbox" checked={((v as string[]) ?? []).includes(o)} onChange={e => set(f.k, e.target.checked ? [...((v as string[]) ?? []), o] : ((v as string[]) ?? []).filter(x => x !== o))} />{o}</label>)}</fieldset>;
      const text = f.t === 'nums' ? ((v as number[] | undefined) ?? []).join('; ') : f.t === 'pair' ? ((v as number[] | undefined) ?? []).join(' × ') : String(v ?? '');
      return <label key={f.k}>{label}<input key={text} defaultValue={text} disabled={ro} inputMode={f.t === 'text' ? undefined : 'decimal'} onBlur={e => {
        const s = e.target.value;
        if (f.t === 'text') set(f.k, s.trim() || undefined);
        else if (f.t === 'nums') { const xs = s.split(/[;\s]+/).map(num).filter((x): x is number => x !== undefined && x > 0); set(f.k, xs.length ? xs : undefined); }
        else if (f.t === 'pair') { const xs = s.split(/[x×*]/).map(x => num(x.trim())); set(f.k, xs.length === 2 && xs.every(x => x && x > 0) ? xs : undefined); }
        else { const n = num(s); set(f.k, n === undefined ? undefined : f.t === 'int' ? Math.round(n) : n); }
      }} /></label>;
    })}
    <p className="meta wide">{check.success ? (q ? t(`Przykład: 10 m² ściany 2,6 m → ${q.buyUnit}`, `Example: 10 m² of 2.6 m wall → ${q.buyUnit}`) : '') : t('Uzupełnij pola oznaczone * – zapis po uzupełnieniu.', 'Fill the fields marked * – saved once complete.')}</p>
  </div>;
}
