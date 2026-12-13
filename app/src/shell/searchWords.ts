// Trade words for the top-bar search (usability round 1, 2026-12-11). First-time testers from architecture, interior
// and landscape design typed what they wanted – "3D", "roof", "bathtub", "bed", "tiles", "print", "area" – and got
// "Nothing matches", because search only knew item names and type names. This maps the words people use (English and
// Polish) to the item type that does the job. Search then offers to open the existing item of that type, or to add one.
// Pure data + one function, so it is cheap to extend and to test.

const WORDS: Record<string, string[]> = {
  'myhouse.model': ['3d', 'roof', 'massing', 'model', 'storey', 'storeys', 'height', 'heights', 'dach', 'bryła', 'model 3d', 'wysokość'],
  'myhouse.section': ['section', 'elevation', 'elevations', 'cut', 'facade', 'przekrój', 'elewacja', 'elewacje', 'fasada'],
  'myhouse.floorplan': ['wall', 'walls', 'plan', 'floor plan', 'door', 'doors', 'window', 'windows', 'room', 'rooms', 'draw', 'ściana', 'ściany', 'rzut', 'drzwi', 'okno', 'okna', 'pokój'],
  'myhouse.furnishing': ['furniture', 'bed', 'wardrobe', 'desk', 'sofa', 'chair', 'table', 'shelf', 'meble', 'łóżko', 'szafa', 'biurko', 'kanapa', 'krzesło', 'stół'],
  'myhouse.bathroom': ['bathroom', 'bath', 'bathtub', 'tub', 'toilet', 'wc', 'shower', 'basin', 'washbasin', 'sink', 'łazienka', 'wanna', 'prysznic', 'umywalka', 'sedes', 'toaleta'],
  'myhouse.kitchen': ['kitchen', 'cabinet', 'cabinets', 'worktop', 'hob', 'oven', 'fridge', 'kuchnia', 'szafki', 'blat', 'lodówka', 'płyta'],
  'myhouse.cladding': ['tile', 'tiles', 'tiling', 'finish', 'finishes', 'paint', 'flooring', 'płytki', 'płytka', 'glazura', 'terakota', 'farba', 'wykończenie'],
  'myhouse.sheet': ['print', 'pdf', 'drawing', 'drawings', 'sheet', 'sheets', 'export drawings', 'tiler', 'wydruk', 'drukuj', 'rysunek', 'rysunki', 'arkusz'],
  // round 9: price words lead to schedules (order list, shopping list, priced quantities) – "Quantities & costs" is
  // still a planned item with no editor, and offering it was a dead end for two testers
  'myhouse.schedule': ['area', 'areas', 'm2', 'm²', 'floor area', 'schedule', 'room list', 'quantities', 'powierzchnia', 'metraż', 'zestawienie',
    'cost', 'costs', 'price', 'prices', 'budget', 'estimate', 'shopping list', 'order list', 'bill of materials', 'koszt', 'koszty', 'cena', 'budżet', 'kosztorys', 'lista zakupów', 'zamówienie'],
  'myhouse.site': ['plot', 'site', 'boundary', 'parcel', 'map', 'distance', 'setback', 'działka', 'granica', 'mapa'],
  'myhouse.garden': ['garden', 'tree', 'trees', 'hedge', 'lawn', 'terrace', 'driveway', 'ogród', 'drzewo', 'żywopłot', 'trawnik', 'taras', 'podjazd'],
  'myhouse.lighting': ['light', 'lights', 'lighting', 'lamp', 'socket', 'switch', 'oświetlenie', 'lampa', 'gniazdko', 'włącznik'],
  'myhouse.plumbing': ['plumbing', 'pipe', 'pipes', 'water', 'drain', 'hydraulika', 'rury', 'odpływ'],
};

/** Item types whose trade words match the query, best match first (whole word before prefix). Queries shorter than two
 *  characters match nothing, except "3d"-style exact words. */
export function typesForWords(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const exact: string[] = [], prefix: string[] = [];
  for (const [type, words] of Object.entries(WORDS)) {
    if (words.includes(q)) exact.push(type);
    else if (q.length >= 3 && words.some(w => w.startsWith(q) || w.split(' ').some(p => p.startsWith(q)))) prefix.push(type);
  }
  return [...exact, ...prefix];
}
