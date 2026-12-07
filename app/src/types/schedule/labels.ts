// Readable field names for the editor's field list (editor only – kept out of the boot chunk).
/** Readable names of base-table fields (architect finding m4: never raw ids such as `area_h220_m2`). */
const FIELD_LABEL: Record<string, string> = {
  urn: 'Element reference', id: 'Mark', number: 'Number', name: 'Name', level: 'Level', area_m2: 'Area', perimeter_m: 'Perimeter',
  clearHeight_mm: 'Clear height', volume_m3: 'Volume', area_h220_m2: 'Area with headroom ≥ 2.20 m', area_h140_220_m2: 'Area with headroom 1.40–2.20 m',
  area_h0_140_m2: 'Area with headroom < 1.40 m', group: 'Group', type: 'Type', kind: 'Kind', length_m: 'Length', height_m: 'Height',
  thickness_mm: 'Thickness', grossArea_m2: 'Gross area', netArea_m2: 'Net area', openingsArea_m2: 'Openings area', room: 'Room', wall: 'Wall',
  side: 'Side', width_mm: 'Width', clear_width_mm: 'Clear width', height_mm: 'Height', host: 'Host wall', label: 'Label', sill_mm: 'Sill height', head_mm: 'Head height',
  rooms: 'Rooms', material: 'Material', fn: 'Function', holes: 'Holes', slopeArea_m2: 'Slope area', pitchDeg: 'Pitch', ridge_mm: 'Ridge height',
  elevation_mm: 'Elevation', ceiling_mm: 'Ceiling height', wallTop_mm: 'Top of walls', slab_mm: 'Slab thickness', risers: 'Risers',
  riser_mm: 'Riser height', going_mm: 'Going', to: 'To level',
};
const UNIT_OF = (id: string) => /_m2$/.test(id) ? 'm²' : /_m3$/.test(id) ? 'm³' : /_mm$/.test(id) ? 'mm' : /_m$/.test(id) ? 'm' : /Deg$/.test(id) ? '°' : '';
/** "Area with headroom ≥ 2.20 m [m²]" for a field id; unknown ids are spelled out ("buy_m2" → "Buy [m²]"). */
export function fieldLabel(id: string): string {
  const base = FIELD_LABEL[id] ?? (id.replace(/_(m2|m3|mm|m|pct|PLN.*)$/, '').replace(/Deg$/, '').replace(/([a-z])([A-Z])/g, (_m, a: string, b: string) => `${a} ${b.toLowerCase()}`).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()));
  const u = UNIT_OF(id);
  return u ? `${base} [${u}]` : base;
}

