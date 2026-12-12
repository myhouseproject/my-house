// Catalog pane of the floor plan (ux-v2 spec §6): ready windows, doors and wall types from the default library
// (kernel/library.ts via presets.ts and the plan's own types). "Click a product, then a place on the drawing":
// picking a card arms the matching tool with that product.
import { useState } from 'react';
import { fmtNum } from '../../../sdk';
import { CatalogGrid, type CatalogItem } from '../../../sdk/ui/kit';
import { OPENING_PRESETS } from './presets';
import type { OpeningPreset, WallTypePreset } from './tools/context';

export type CatalogChip = 'windows' | 'doors' | 'walls';
export interface CatalogPick { kind: 'opening'; preset: OpeningPreset }
export interface CatalogWall { kind: 'wall'; type: WallTypePreset }

/** Cards for a chip and query (exported for tests). */
export function catalogItems(chip: CatalogChip, q: string, wallTypes: WallTypePreset[], locale: 'pl' | 'en'): CatalogItem[] {
  const cm = (mm: number) => fmtNum(Math.round(mm / 10), locale, 0);
  const hit = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());
  if (chip === 'walls') return wallTypes.filter(w => hit(w.name.en)).map(w => ({ id: `wall:${w.id}`, title: w.name.en, subtitle: `${fmtNum(w.thickness, locale, 0)} mm`, testId: `fp-cat-${w.id}` }));
  const kind = chip === 'windows' ? 'window' : 'door';
  return OPENING_PRESETS.filter(o => o.kind === kind && hit(o.name.en)).map(o => ({ id: `opening:${o.id}`, title: o.name.en, subtitle: `${cm(o.width)} × ${cm(o.head - o.sill)} cm`, testId: `fp-cat-${o.id}` }));
}

export function PlanCatalog({ wallTypes, locale, selected, onPick, readOnly }: {
  wallTypes: WallTypePreset[]; locale: 'pl' | 'en'; selected: string | null; readOnly: boolean;
  onPick(p: CatalogPick | CatalogWall): void;
}) {
  const [chip, setChip] = useState<CatalogChip>('windows');
  const [q, setQ] = useState('');
  return <CatalogGrid label="Catalog" query={q} onQuery={setQ} chip={chip} onChip={v => setChip(v as CatalogChip)}
    chips={[{ value: 'windows', label: 'Windows' }, { value: 'doors', label: 'Doors' }, { value: 'walls', label: 'Walls' }]}
    hint={readOnly ? 'This is a past version – products cannot be placed.' : 'Click a product, then a place on the drawing. Furniture, kitchen units and bathroom fixtures: Insert › Furniture, Kitchen units or Bathroom fixtures.'}
    items={catalogItems(chip, q, wallTypes, locale)} selected={selected}
    onPick={id => {
      if (readOnly) return;
      const [k, rest] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
      if (k === 'wall') { const t = wallTypes.find(w => w.id === rest); if (t) onPick({ kind: 'wall', type: t }); }
      else { const o = OPENING_PRESETS.find(x => x.id === rest); if (o) onPick({ kind: 'opening', preset: o }); }
    }} />;
}
