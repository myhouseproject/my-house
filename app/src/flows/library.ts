// Predefined workflows (Przepływy pracy) – the counterpart of Fabric's predesigned task flows (Medallion, Lambda …),
// written for Polish residential practice. Every flow is guidance: tasks recommend component types and suggest
// connections, arrows show a sensible order, nothing is enforced. Type ids must exist in the built-in registry
// (flows.test.ts checks this, planned types included).
import { kindInfo, type Localized, type SuggestedConnection, type TaskKind, type WorkflowDefinition, type WorkflowTask } from './model';

const T = (s: string) => `myhouse.${s}`;
const L = (pl: string, en: string): Localized => ({ pl, en });

/** Type-level "usually feeds" pairs, following the manifests' ports. Order matters: earlier pairs fill single inputs first. */
const FEEDS: [string, string][] = [
  ['documents', 'underlay'], ['documents', 'survey'], ['documents', 'site'],
  ['underlay', 'floorplan'], ['survey', 'floorplan'], ['library', 'floorplan'],
  ['floorplan', 'model'], ['floorplan', 'photos'],
  ['model', 'section'],
  // two-way pair: the model's surfaces feed Wykończenia, its layout comes back as the model's finishes (port graph is acyclic)
  ['cladding', 'model'],
  ['floorplan', 'room'], ['model', 'room'], ['survey', 'room'], ['cladding', 'room'], ['lighting', 'room'], ['plumbing', 'room'], ['furnishing', 'room'],
  ['model', 'cladding'], ['library', 'cladding'], ['lighting', 'cladding'], ['plumbing', 'cladding'], ['furnishing', 'cladding'],
  ['floorplan', 'furnishing'], ['model', 'furnishing'], ['library', 'furnishing'],
  ['floorplan', 'kitchen'], ['model', 'kitchen'], ['library', 'kitchen'],
  ['floorplan', 'bathroom'], ['model', 'bathroom'], ['furnishing', 'bathroom'], ['plumbing', 'bathroom'], ['cladding', 'bathroom'],
  ['floorplan', 'lighting'], ['model', 'lighting'], ['furnishing', 'lighting'], ['kitchen', 'lighting'], ['library', 'lighting'],
  ['floorplan', 'plumbing'], ['model', 'plumbing'], ['furnishing', 'plumbing'], ['kitchen', 'plumbing'],
  ['site', 'garden'], ['site', 'terrain'], ['site', 'surroundings'], ['site', 'map'], ['terrain', 'garden'], ['terrain', 'model'], ['map', 'model'], ['surroundings', 'model'], ['surroundings', 'floorplan'],
  ['cladding', 'costs'], ['furnishing', 'costs'], ['kitchen', 'costs'], ['lighting', 'costs'], ['plumbing', 'costs'], ['library', 'costs'],
  ['model', 'schedule'], ['floorplan', 'schedule'], ['cladding', 'schedule'], ['library', 'schedule'],
  ['section', 'sheet'], ['room', 'sheet'], ['schedule', 'sheet'], ['cladding', 'sheet'], ['lighting', 'sheet'], ['plumbing', 'sheet'], ['kitchen', 'sheet'], ['furnishing', 'sheet'], ['render', 'sheet'], ['costs', 'sheet'],
  ['model', 'render'], ['furnishing', 'render'], ['kitchen', 'render'], ['site', 'render'], ['garden', 'render'],
  ['cladding', 'decision'], ['costs', 'decision'],
  ['documents', 'library'],
];

/** Suggested connections INTO the given types (from any type of the flow's other tasks, or the same task). */
export function feedsInto(types: string[]): SuggestedConnection[] {
  const set = new Set(types.map(t => t.replace(/^myhouse\./, '')));
  return FEEDS.filter(([, to]) => set.has(to)).map(([from, to]) => ({ from: T(from), to: T(to) }));
}

interface TaskOpts { types?: string[]; desc?: Localized; deliver?: Localized[]; checks?: string[] }
function task(id: string, kind: TaskKind, name: Localized, o: TaskOpts = {}): WorkflowTask {
  const recommendedTypes = (o.types ?? kindInfo(kind).recommendedTypes.map(t => t.replace(/^myhouse\./, ''))).map(T);
  return {
    id, kind, name, description: o.desc ?? kindInfo(kind).description, recommendedTypes,
    suggestedConnections: feedsInto(recommendedTypes), deliverables: o.deliver ?? [], ...(o.checks ? { checks: o.checks } : {}),
  };
}
const edges = (...pairs: string[]) => pairs.flatMap(p => { const [a, b] = p.split('>'); return b.split(',').map(to => ({ from: a, to })); });

// ---------- reusable tasks ----------
const tSources = (types = ['documents', 'underlay']) => task('zrodla', 'pozyskaj', L('Dokumenty i podkłady', 'Documents & underlays'), {
  types, desc: L('Zbierz projekt PDF, inwentaryzację, mapy i zdjęcia; wstaw rzut PDF jako podkład w skali.', 'Collect PDF drawings, surveys, maps and photos; place the PDF plan as a scaled underlay.'),
  deliver: [L('Komplet dokumentów źródłowych', 'Source documents'), L('Podkład w skali', 'Scaled underlay')],
});
const tSurvey = () => task('pomiar', 'zmierz', L('Pomiar na miejscu', 'On-site survey'), {
  types: ['survey', 'photos'], desc: L('Zmierz ściany, otwory i wysokości taśmą lub dalmierzem; oznacz wartości do sprawdzenia.', 'Measure walls, openings and heights with a tape or laser; flag values to verify.'),
  deliver: [L('Wymiary zmierzone i zweryfikowane', 'Measured and verified dimensions'), L('Zdjęcia z oznaczeniami', 'Pinned photos')],
});
const tPlan = () => task('rzut', 'zaprojektuj', L('Rzut kondygnacji', 'Floor plan'), {
  types: ['floorplan'], desc: L('Narysuj ściany, otwory i pomieszczenia na każdej kondygnacji.', 'Draw walls, openings and rooms on every level.'),
  deliver: [L('Rzuty kondygnacji z pomieszczeniami', 'Level plans with rooms'), L('Powierzchnie pomieszczeń', 'Room areas')],
});
const tModel = () => task('model', 'zaprojektuj', L('Model 3D budynku', '3D building model'), {
  types: ['model'], desc: L('Złóż kondygnacje w model budynku: wysokości, stropy, dach, powierzchnie ścian.', 'Stack levels into the building model: heights, slabs, roof, wall surfaces.'),
  deliver: [L('Model 3D', '3D model'), L('Powierzchnie ścian, podłóg i sufitów', 'Wall, floor and ceiling surfaces')],
});
const tSections = () => task('przekroje', 'zaprojektuj', L('Przekroje i elewacje', 'Sections & elevations'), {
  types: ['section'], deliver: [L('Przekroje', 'Sections'), L('Elewacje', 'Elevations')],
  desc: L('Wygeneruj przekroje i elewacje z modelu; dodaj wymiary wysokościowe.', 'Generate sections and elevations from the model; add height dimensions.'),
});
const tDocs = (types = ['sheet', 'schedule'], deliver: Localized[] = [L('Arkusze PDF w skali', 'True-to-scale PDF sheets')]) => task('dokumentacja', 'udokumentuj', L('Dokumentacja', 'Documentation'), { types, deliver });
const tCosts = (deliver: Localized[] = [L('Kosztorys', 'Cost estimate')]) => task('wycena', 'wyceń', L('Przedmiar i koszty', 'Quantities & costs'), { types: ['costs', 'schedule'], deliver });
const tRender = () => task('wizualizacje', 'wizualizuj', L('Wizualizacje', 'Renderings'), { types: ['render', 'model'], deliver: [L('Obrazy dla klienta', 'Images for the client')] });
const tDecide = () => task('warianty', 'zatwierdź', L('Warianty i decyzje', 'Options & decisions'), {
  types: ['decision'], desc: L('Porównaj warianty A/B/C (wygląd, koszt) i zapisz wybór.', 'Compare options A/B/C (look, cost) and record the choice.'), deliver: [L('Zapisana decyzja', 'Recorded decision')],
});

export const WORKFLOWS: WorkflowDefinition[] = [
  {
    id: 'rzut-2d', group: 'plan', name: L('Rzut 2D', '2D floor plan'),
    description: L('Tylko rzut: z PDF albo z pomiaru do rzutu z pomieszczeniami i zestawienia powierzchni.', 'Plan only: from a PDF or a survey to a floor plan with rooms and an area schedule.'),
    tasks: [tSources(), tSurvey(), tPlan(), tDocs(['schedule', 'sheet'], [L('Zestawienie powierzchni', 'Area schedule'), L('Rzut w PDF', 'Plan as PDF')])],
    edges: edges('zrodla>rzut', 'pomiar>rzut', 'rzut>dokumentacja'),
  },
  {
    id: 'model-3d', group: 'plan', name: L('Model 3D', '3D model'),
    description: L('Model budynku 3D z istniejących rzutów: kondygnacje, wysokości, przekroje i widoki.', '3D building model from existing plans: levels, heights, sections and views.'),
    tasks: [tSources(['documents', 'underlay', 'survey']), tPlan(), tModel(), tSections(), tRender()],
    edges: edges('zrodla>rzut', 'rzut>model', 'model>przekroje,wizualizacje'),
  },
  {
    id: 'rzut-2d-3d', group: 'plan', name: L('Rzut 2D + model 3D', '2D plan + 3D model'),
    description: L('Rzuty i model 3D razem: każda zmiana na rzucie od razu widoczna w 3D i w przekrojach.', 'Plans and the 3D model together: every plan change shows in 3D and in sections.'),
    tasks: [tSources(), tSurvey(), tPlan(), tModel(), tSections(), tDocs()],
    edges: edges('zrodla>rzut', 'pomiar>rzut', 'rzut>model', 'model>przekroje', 'przekroje>dokumentacja', 'rzut>dokumentacja'),
  },
  {
    id: 'projekt-wnetrz', group: 'interiors', name: L('Projekt wnętrz', 'Interior design'),
    description: L('Od rzutu do wykończeń, mebli, oświetlenia, wariantów i kart pomieszczeń dla wykonawców.', 'From the plan to finishes, furniture, lighting, options and room sheets for contractors.'),
    tasks: [
      tSources(['documents', 'underlay', 'survey', 'photos']),
      task('uklad', 'zaprojektuj', L('Układ i bryła', 'Layout & shell'), { types: ['floorplan', 'model'], deliver: [L('Rzut z pomieszczeniami', 'Plan with rooms'), L('Powierzchnie ścian', 'Wall surfaces')] }),
      task('wykonczenia', 'wykończ', L('Wykończenia', 'Finishes'), {
        types: ['cladding', 'library'], desc: L('Podłogi, ściany i sufity: farby, tynki, płytki, panele, listwy – z ilościami.', 'Floors, walls and ceilings: paint, plaster, tiles, panels, trims – with quantities.'),
        deliver: [L('Układy okładzin na powierzchniach', 'Finish layouts on surfaces'), L('Ilości materiałów', 'Material quantities')] }),
      task('wyposazenie', 'wykończ', L('Meble i zabudowy', 'Furniture & fitted units'), {
        types: ['furnishing', 'kitchen', 'bathroom'], desc: L('Ustaw meble, zabudowę kuchenną i armaturę; sprawdź odległości.', 'Place furniture, kitchen units and sanitary ware; check clearances.'),
        deliver: [L('Rozmieszczenie mebli', 'Furniture layout')], checks: ['clearances'] }),
      task('oswietlenie', 'zainstaluj', L('Oświetlenie i gniazda', 'Lighting & sockets'), { types: ['lighting'], deliver: [L('Plan punktów elektrycznych', 'Electrical points plan')] }),
      tDecide(), tRender(),
      task('dokumentacja', 'udokumentuj', L('Karty pomieszczeń i arkusze', 'Room sheets & drawings'), { types: ['room', 'sheet', 'schedule'], deliver: [L('Karty pomieszczeń z rozwinięciami ścian', 'Room sheets with wall unfoldings'), L('Zestawienie wykończeń', 'Finish schedule')] }),
      tCosts(),
    ],
    edges: edges('zrodla>uklad', 'uklad>wykonczenia,wyposazenie', 'wyposazenie>oswietlenie', 'wykonczenia>warianty', 'wyposazenie>wizualizacje', 'wykonczenia>wizualizacje', 'oswietlenie>dokumentacja', 'wykonczenia>dokumentacja', 'wykonczenia>wycena', 'wycena>warianty'),
  },
  {
    id: 'projekt-lazienki', group: 'interiors', name: L('Projekt łazienki', 'Bathroom design'),
    description: L('Jedna łazienka od pomiaru do rysunków dla glazurnika i hydraulika.', 'One bathroom from survey to drawings for the tiler and the plumber.'),
    tasks: [
      tSurvey(),
      task('rzut', 'zaprojektuj', L('Rzut i ściany', 'Plan & walls'), { types: ['floorplan', 'model'] }),
      task('armatura', 'wykończ', L('Układ armatury', 'Sanitary layout'), { types: ['bathroom', 'furnishing'], deliver: [L('Rozmieszczenie WC, umywalki, prysznica', 'WC, basin and shower layout')], checks: ['clearances'] }),
      task('plytki', 'wykończ', L('Płytki i okładziny', 'Tiles & finishes'), { types: ['cladding', 'library'], deliver: [L('Układ płytek na każdej ścianie', 'Tile layout on every wall'), L('Lista cięć', 'Cut list')] }),
      task('instalacje', 'zainstaluj', L('Woda, odpływy, elektryka', 'Water, drains, electrics'), { types: ['plumbing', 'lighting'], deliver: [L('Punkty wod-kan z wysokościami', 'Plumbing points with heights')] }),
      task('kontrola', 'sprawdź', L('Kontrola', 'Check'), { types: ['bathroom', 'room'], checks: ['clearances', 'clashes'], desc: L('Kolizje płytek z punktami, odległości od armatury, strefy IP.', 'Tile/point clashes, sanitary clearances, IP zones.') }),
      task('dokumentacja', 'udokumentuj', L('Rysunki dla wykonawców', 'Contractor drawings'), { types: ['room', 'sheet'], deliver: [L('Rozwinięcia ścian', 'Wall unfoldings'), L('Arkusz glazurnika i hydraulika', 'Tiler and plumber sheets')] }),
      tCosts(),
    ],
    edges: edges('pomiar>rzut', 'rzut>armatura', 'armatura>plytki,instalacje', 'plytki>kontrola', 'instalacje>kontrola', 'kontrola>dokumentacja', 'plytki>wycena'),
  },
  {
    id: 'projekt-kuchni', group: 'interiors', name: L('Projekt kuchni', 'Kitchen design'),
    description: L('Zabudowa kuchenna z AGD, przyłączami i widokami ścian dla stolarza.', 'Fitted kitchen with appliances, connections and wall elevations for the joiner.'),
    tasks: [
      tSurvey(),
      task('rzut', 'zaprojektuj', L('Rzut i ściany', 'Plan & walls'), { types: ['floorplan', 'model'] }),
      task('zabudowa', 'wykończ', L('Zabudowa i AGD', 'Units & appliances'), { types: ['kitchen', 'library'], deliver: [L('Układ szafek i AGD', 'Unit and appliance layout')], checks: ['clearances'] }),
      task('wykonczenia', 'wykończ', L('Blaty, fronty, okładziny', 'Worktops, fronts, finishes'), { types: ['cladding', 'library'] }),
      task('instalacje', 'zainstaluj', L('Przyłącza i gniazda', 'Connections & sockets'), { types: ['plumbing', 'lighting'], deliver: [L('Gniazda, woda i odpływ pod zabudowę', 'Sockets, water and drain for the units')] }),
      task('kontrola', 'sprawdź', L('Kontrola', 'Check'), { types: ['kitchen', 'room'], checks: ['clearances', 'clashes'] }),
      task('dokumentacja', 'udokumentuj', L('Widoki dla stolarza', 'Joiner drawings'), { types: ['sheet', 'room'], deliver: [L('Widoki ścian z wymiarami', 'Dimensioned wall elevations')] }),
      tCosts(),
    ],
    edges: edges('pomiar>rzut', 'rzut>zabudowa', 'zabudowa>wykonczenia,instalacje', 'instalacje>kontrola', 'wykonczenia>kontrola', 'kontrola>dokumentacja', 'zabudowa>wycena'),
  },
  {
    id: 'wykonczenia', group: 'interiors', name: L('Wykończenia i materiały', 'Finishes & materials'),
    description: L('Wykończenia wszystkich powierzchni z produktami z biblioteki, ilościami, wariantami i kosztami.', 'Finishes on every surface with library products, quantities, options and costs.'),
    tasks: [
      task('powierzchnie', 'zaprojektuj', L('Pomieszczenia i powierzchnie', 'Rooms & surfaces'), { types: ['floorplan', 'model'] }),
      task('produkty', 'pozyskaj', L('Biblioteka produktów', 'Product library'), { types: ['library', 'documents'], deliver: [L('Produkty z cenami', 'Products with prices')] }),
      task('okladziny', 'wykończ', L('Okładziny', 'Finishes'), { types: ['cladding'], deliver: [L('Warstwy i układy na ścianach, podłogach, sufitach', 'Build-ups and layouts on walls, floors, ceilings')] }),
      tDecide(),
      task('ilosci', 'udokumentuj', L('Ilości materiałów', 'Material quantities'), { types: ['schedule'], deliver: [L('Zestawienie materiałów z zapasem', 'Material schedule with waste')] }),
      tCosts(),
      tDocs(['sheet', 'room'], [L('Arkusz wykończeń', 'Finishes sheet')]),
    ],
    edges: edges('powierzchnie>okladziny', 'produkty>okladziny', 'okladziny>warianty,ilosci', 'ilosci>wycena', 'wycena>warianty', 'warianty>dokumentacja'),
  },
  {
    id: 'ogrod', group: 'site', name: L('Ogród i zagospodarowanie terenu', 'Garden & landscaping'),
    description: L('Działka, ukształtowanie terenu, nasadzenia, nawierzchnie i ilości.', 'Plot, terrain, planting, paving and quantities.'),
    tasks: [
      task('dokumenty', 'pozyskaj', L('Mapa i dokumenty działki', 'Site map & documents'), { types: ['documents', 'photos'], deliver: [L('Mapa do celów projektowych', 'Survey map for design')] }),
      task('dzialka', 'zaprojektuj', L('Działka i teren', 'Plot & terrain'), { types: ['site'], deliver: [L('Granice, rzędne, budynek na działce', 'Boundaries, levels, building on the plot')] }),
      task('bryla', 'zaprojektuj', L('Bryła domu', 'House shell'), { types: ['model'] }),
      task('ogrod', 'wykończ', L('Ogród', 'Garden'), { types: ['garden', 'library'], deliver: [L('Nasadzenia i nawierzchnie', 'Planting and paving')] }),
      task('wycena', 'wyceń', L('Ilości i koszty', 'Quantities & costs'), { types: ['costs'] }),
      tRender(),
      tDocs(['sheet'], [L('Plan zagospodarowania', 'Landscape plan')]),
    ],
    edges: edges('dokumenty>dzialka', 'dzialka>ogrod', 'bryla>ogrod', 'ogrod>wycena,wizualizacje,dokumentacja'),
  },
  {
    id: 'elektryka', group: 'services', name: L('Instalacja elektryczna', 'Electrical installation'),
    description: L('Oświetlenie, gniazda i obwody dopasowane do mebli; plan dla elektryka.', 'Lighting, sockets and circuits fitted to the furniture; a plan for the electrician.'),
    tasks: [
      task('podklad', 'zaprojektuj', L('Rzut i model', 'Plan & model'), { types: ['floorplan', 'model'] }),
      task('meble', 'wykończ', L('Meble i urządzenia', 'Furniture & appliances'), { types: ['furnishing', 'kitchen'], desc: L('Ustawienie mebli i AGD wyznacza, gdzie potrzebne są gniazda i wypusty.', 'Furniture and appliance positions decide where sockets and outlets go.') }),
      task('punkty', 'zainstaluj', L('Oświetlenie i gniazda', 'Lighting & sockets'), { types: ['lighting', 'library'], deliver: [L('Punkty z wysokościami montażu', 'Points with mounting heights')] }),
      task('obwody', 'zainstaluj', L('Obwody', 'Circuits'), { types: ['lighting'], deliver: [L('Lista obwodów i zabezpieczeń', 'Circuit and protection list')], desc: L('Pogrupuj punkty w obwody; sprawdź obciążenie i strefy łazienek.', 'Group points into circuits; check loads and bathroom zones.') }),
      task('kontrola', 'sprawdź', L('Kontrola', 'Check'), { types: ['room', 'schedule'], checks: ['clashes', 'electrical-zones'] }),
      tDocs(['sheet'], [L('Arkusz elektryka', 'Electrician sheet')]),
      tCosts(),
    ],
    edges: edges('podklad>meble,punkty', 'meble>punkty', 'punkty>obwody', 'obwody>kontrola', 'kontrola>dokumentacja', 'obwody>wycena'),
  },
  {
    id: 'wod-kan', group: 'services', name: L('Instalacje wod-kan', 'Plumbing & drainage'),
    description: L('Punkty wody i odpływów z armatury i kuchni, spadki, zestawienie dla hydraulika.', 'Water and drain points from sanitary ware and the kitchen, falls, a plumber schedule.'),
    tasks: [
      task('podklad', 'zaprojektuj', L('Rzut i model', 'Plan & model'), { types: ['floorplan', 'model'] }),
      task('armatura', 'wykończ', L('Armatura i zabudowy', 'Sanitary ware & units'), { types: ['bathroom', 'kitchen', 'furnishing'] }),
      task('punkty', 'zainstaluj', L('Punkty wod-kan', 'Plumbing points'), { types: ['plumbing'], deliver: [L('Punkty z wysokościami i średnicami', 'Points with heights and diameters')] }),
      task('kontrola', 'sprawdź', L('Kontrola', 'Check'), { types: ['room', 'schedule'], checks: ['clashes', 'drain-falls'] }),
      tDocs(['sheet', 'schedule'], [L('Arkusz hydraulika', 'Plumber sheet')]),
      tCosts(),
    ],
    edges: edges('podklad>armatura', 'armatura>punkty', 'punkty>kontrola,wycena', 'kontrola>dokumentacja'),
  },
  {
    id: 'ogrzewanie', group: 'services', name: L('Ogrzewanie i wentylacja', 'Heating & ventilation'),
    description: L('Zapotrzebowanie na ciepło, grzejniki lub podłogówka, wentylacja – z rzutu i modelu.', 'Heat demand, radiators or underfloor heating, ventilation – from the plan and model.'),
    tasks: [
      task('podklad', 'zaprojektuj', L('Rzut i model', 'Plan & model'), { types: ['floorplan', 'model'] }),
      task('bilans', 'zaprojektuj', L('Pomieszczenia i zapotrzebowanie', 'Rooms & heat demand'), { types: ['room', 'schedule'], desc: L('Kubatury i powierzchnie pomieszczeń jako dane do bilansu ciepła i wentylacji.', 'Room volumes and areas as input for heat and ventilation balance.') }),
      task('ogrzewanie', 'zainstaluj', L('Ogrzewanie', 'Heating'), { types: ['plumbing'], desc: L('Rozdzielacze, pętle podłogówki lub grzejniki (na razie punkty w instalacjach wod-kan i notatki).', 'Manifolds, underfloor loops or radiators (for now as plumbing points and notes).') }),
      task('wentylacja', 'zainstaluj', L('Wentylacja', 'Ventilation'), { types: ['section', 'model'], desc: L('Kanały i anemostaty; sprawdź wysokości w przekrojach.', 'Ducts and diffusers; check heights in sections.') }),
      task('kontrola', 'sprawdź', L('Kontrola', 'Check'), { types: ['section', 'room'], checks: ['clashes', 'ceiling-height'] }),
      tDocs(['sheet'], [L('Arkusz instalatora', 'Installer sheet')]),
      tCosts(),
    ],
    edges: edges('podklad>bilans', 'bilans>ogrzewanie,wentylacja', 'ogrzewanie>kontrola', 'wentylacja>kontrola', 'kontrola>dokumentacja', 'ogrzewanie>wycena'),
  },
  {
    id: 'pelny-projekt', group: 'full', name: L('Pełny projekt domu', 'Full house design'),
    description: L('Wszystko: działka, rzuty, model, wnętrza, instalacje, teren, warianty, koszty i dokumentacja.', 'Everything: plot, plans, model, interiors, services, landscape, options, costs and documentation.'),
    tasks: [
      tSources(['documents', 'underlay', 'photos', 'library']),
      task('dzialka', 'zaprojektuj', L('Działka', 'Plot'), { types: ['site'] }),
      tSurvey(), tPlan(), tModel(), tSections(),
      task('wnetrza', 'wykończ', L('Wnętrza i wykończenia', 'Interiors & finishes'), { types: ['room', 'cladding', 'furnishing', 'kitchen', 'bathroom'] }),
      task('elektryka', 'zainstaluj', L('Elektryka i oświetlenie', 'Electrics & lighting'), { types: ['lighting'] }),
      task('wod-kan', 'zainstaluj', L('Wod-kan i ogrzewanie', 'Plumbing & heating'), { types: ['plumbing'] }),
      task('teren', 'wykończ', L('Ogród i teren', 'Garden & landscape'), { types: ['terrain', 'garden'] }),
      tDecide(), tCosts(), tRender(),
      tDocs(['sheet', 'schedule', 'room'], [L('Komplety arkuszy dla wykonawców', 'Contractor sheet sets')]),
    ],
    edges: edges('zrodla>rzut,dzialka', 'pomiar>rzut', 'rzut>model', 'model>przekroje,wnetrza,teren', 'dzialka>teren', 'wnetrza>elektryka,wod-kan,warianty,wycena,wizualizacje', 'elektryka>dokumentacja', 'wod-kan>dokumentacja', 'przekroje>dokumentacja', 'teren>wycena', 'wycena>warianty'),
  },
  {
    id: 'inwentaryzacja', group: 'plan', name: L('Inwentaryzacja istniejącego budynku', 'As-built survey'),
    description: L('Istniejący dom: projekt PDF jako podkład, pomiary na miejscu, weryfikacja różnic, rzut i model zgodne ze stanem.', 'Existing house: PDF drawings as underlay, site measurements, discrepancy check, plan and model as built.'),
    tasks: [
      tSources(), tSurvey(), tPlan(),
      task('weryfikacja', 'sprawdź', L('Weryfikacja PDF z pomiarem', 'PDF vs survey check'), { types: ['survey', 'schedule'], checks: ['to-verify'], desc: L('Porównaj wymiary z PDF z pomiarem; rozstrzygnij wartości „do sprawdzenia”.', 'Compare PDF dimensions with the survey; resolve "to verify" values.'), deliver: [L('Lista rozbieżności', 'Discrepancy list')] }),
      tModel(),
      tDocs(['sheet', 'schedule'], [L('Rzuty inwentaryzacyjne', 'As-built plans'), L('Zestawienie pomieszczeń', 'Room schedule')]),
    ],
    edges: edges('zrodla>rzut', 'pomiar>rzut', 'rzut>weryfikacja,model', 'weryfikacja>dokumentacja', 'model>dokumentacja'),
  },
  {
    id: 'remont', group: 'interiors', name: L('Remont / modernizacja', 'Renovation'),
    description: L('Stan istniejący, zmiany (wyburzenia, nowe ściany), nowe wykończenia i instalacje, koszt remontu.', 'Existing state, changes (demolition, new walls), new finishes and services, renovation cost.'),
    tasks: [
      task('stan', 'zmierz', L('Stan istniejący', 'Existing state'), { types: ['survey', 'photos', 'documents'], deliver: [L('Pomiar i zdjęcia przed remontem', 'Survey and photos before works')] }),
      tPlan(),
      task('zmiany', 'zaprojektuj', L('Zmiany i pomieszczenia', 'Changes & rooms'), { types: ['room', 'model'], desc: L('Wyburzenia, nowe ściany i otwory jako wariant; karty zmienianych pomieszczeń.', 'Demolition, new walls and openings as an option; sheets of the changed rooms.') }),
      task('wykonczenia', 'wykończ', L('Nowe wykończenia i meble', 'New finishes & furniture'), { types: ['cladding', 'furnishing', 'kitchen', 'bathroom'] }),
      task('instalacje', 'zainstaluj', L('Instalacje do wymiany', 'Services to replace'), { types: ['lighting', 'plumbing'] }),
      tDecide(), tCosts([L('Kosztorys remontu', 'Renovation estimate')]),
      tDocs(['sheet', 'room'], [L('Rysunki dla ekipy remontowej', 'Drawings for the crew')]),
    ],
    edges: edges('stan>rzut', 'rzut>zmiany', 'zmiany>wykonczenia,instalacje', 'wykonczenia>warianty,wycena', 'instalacje>wycena', 'wycena>warianty', 'warianty>dokumentacja'),
  },
  {
    id: 'pozwolenie', group: 'docs', name: L('Projekt do pozwolenia / zgłoszenia', 'Permit / notification design'),
    description: L('Projekt budowlany: PZT i PAB z rzutami, przekrojami, elewacjami i zestawieniami; kontrola parametrów z MPZP/WZ.', 'Building design: site plan (PZT) and architectural design (PAB) with plans, sections, elevations and schedules; checks against the local plan.'),
    tasks: [
      task('formalne', 'pozyskaj', L('Dokumenty formalne', 'Formal documents'), { types: ['documents'], deliver: [L('Mapa do celów projektowych', 'Survey map for design'), L('Wypis z MPZP lub decyzja WZ', 'Local plan extract or zoning decision'), L('Warunki przyłączy', 'Utility connection terms')] }),
      task('pzt', 'zaprojektuj', L('Projekt zagospodarowania (PZT)', 'Site plan (PZT)'), { types: ['site', 'terrain', 'surroundings', 'garden'], deliver: [L('Usytuowanie budynku, odległości, dojazd, przyłącza', 'Building position, distances, access, connections')] }),
      task('pab', 'zaprojektuj', L('Projekt architektoniczno-budowlany (PAB)', 'Architectural design (PAB)'), { types: ['floorplan', 'model'], deliver: [L('Rzuty kondygnacji i dachu', 'Level and roof plans')] }),
      task('przekroje', 'zaprojektuj', L('Przekroje i elewacje', 'Sections & elevations'), { types: ['section'] }),
      task('kontrola', 'sprawdź', L('Zgodność z MPZP / WZ', 'Local plan compliance'), { types: ['schedule', 'site'], checks: ['boundary-distances', 'biologically-active-area', 'building-height', 'roof-angle'], desc: L('Odległości od granic, powierzchnia zabudowy i biologicznie czynna, wysokość, kąt dachu.', 'Boundary distances, built-up and biologically active area, height, roof angle.') }),
      task('zestawienia', 'udokumentuj', L('Zestawienia powierzchni', 'Area schedules'), { types: ['schedule'], deliver: [L('Powierzchnia użytkowa i zabudowy, kubatura', 'Usable and built-up area, volume')] }),
      task('komplet', 'udokumentuj', L('Komplet projektu', 'Design set'), { types: ['sheet'], deliver: [L('PZT', 'Site plan'), L('PAB: opis techniczny i rysunki', 'PAB: technical description and drawings'), L('Oświadczenia i uzgodnienia', 'Declarations and approvals')] }),
    ],
    edges: edges('formalne>pzt,pab', 'pab>przekroje,pzt,zestawienia', 'pzt>kontrola', 'przekroje>kontrola', 'zestawienia>kontrola', 'kontrola>komplet'),
  },
  {
    id: 'kosztorys', group: 'money', name: L('Wycena i kosztorys', 'Pricing & estimate'),
    description: L('Ilości z modelu, wykończeń i instalacji połączone z cennikami w jeden kosztorys z wariantami.', 'Quantities from the model, finishes and services joined with price lists into one estimate with options.'),
    tasks: [
      task('cenniki', 'pozyskaj', L('Cenniki i produkty', 'Price lists & products'), { types: ['library', 'documents'] }),
      task('ilosci-bryla', 'zaprojektuj', L('Ilości z modelu', 'Quantities from the model'), { types: ['model', 'schedule'] }),
      task('ilosci-wykonczenia', 'wykończ', L('Ilości wykończeń', 'Finish quantities'), { types: ['cladding', 'furnishing'] }),
      task('ilosci-instalacje', 'zainstaluj', L('Ilości instalacji', 'Service quantities'), { types: ['lighting', 'plumbing'] }),
      task('kosztorys', 'wyceń', L('Kosztorys', 'Estimate'), { types: ['costs'], deliver: [L('Kosztorys z podziałem na branże', 'Estimate by trade')] }),
      tDecide(),
      tDocs(['sheet', 'schedule'], [L('Zestawienie kosztów w PDF', 'Cost summary PDF')]),
    ],
    edges: edges('cenniki>kosztorys', 'ilosci-bryla>kosztorys', 'ilosci-wykonczenia>kosztorys', 'ilosci-instalacje>kosztorys', 'kosztorys>warianty', 'warianty>dokumentacja'),
  },
  {
    id: 'wizualizacje', group: 'docs', name: L('Wizualizacje dla klienta', 'Client visualisations'),
    description: L('Model z wykończeniami i meblami, sceny, warianty do porównania i prezentacja.', 'Model with finishes and furniture, scenes, options to compare and a presentation.'),
    tasks: [
      task('model', 'zaprojektuj', L('Model 3D', '3D model'), { types: ['floorplan', 'model'] }),
      task('wnetrza', 'wykończ', L('Wykończenia i meble', 'Finishes & furniture'), { types: ['cladding', 'furnishing', 'kitchen'] }),
      task('sceny', 'wizualizuj', L('Sceny i ujęcia', 'Scenes & shots'), { types: ['render'], deliver: [L('Obrazy w wysokiej rozdzielczości', 'High-resolution images')] }),
      tDecide(),
      task('prezentacja', 'udokumentuj', L('Prezentacja', 'Presentation'), { types: ['sheet'], deliver: [L('Plansze dla klienta', 'Client boards')] }),
    ],
    edges: edges('model>wnetrza', 'wnetrza>sceny', 'sceny>warianty', 'warianty>prezentacja'),
  },
  {
    id: 'pusty', group: 'custom', name: L('Pusty przepływ', 'Blank workflow'),
    description: L('Zacznij od zera i dodaj własne zadania.', 'Start from scratch and add your own tasks.'),
    tasks: [], edges: [],
  },
];

export const workflowById = (id: string) => WORKFLOWS.find(w => w.id === id);

export const WORKFLOW_GROUPS: { id: string; label: Localized }[] = [
  { id: 'plan', label: L('Rzuty i model', 'Plans & model') },
  { id: 'interiors', label: L('Wnętrza', 'Interiors') },
  { id: 'services', label: L('Instalacje', 'Services') },
  { id: 'site', label: L('Teren', 'Site') },
  { id: 'full', label: L('Cały dom', 'Whole house') },
  { id: 'docs', label: L('Dokumentacja i prezentacja', 'Documentation & presentation') },
  { id: 'money', label: L('Koszty', 'Money') },
  { id: 'custom', label: L('Własny', 'Custom') },
];

// ---------- R1 workspace templates as flows with starter components ----------
type TemplateKey = 'new-house' | 'plot-house' | 'existing-pdf' | 'measure' | 'blank-plot' | 'one-room' | 'installations';
const STARTERS: Record<TemplateKey, { flow: string; starters: NonNullable<WorkflowDefinition['starters']> }> = {
  // a new house: the full house workflow with the three components to start drawing (the plan opens first)
  'new-house': { flow: 'pelny-projekt', starters: [
    { key: 'plan', task: 'rzut', type: T('floorplan'), name: L('Rzut parteru', 'Ground floor plan') },
    { key: 'model', task: 'model', type: T('model'), name: L('Model budynku', 'Building model') },
    { key: 'schedule', task: 'dokumentacja', type: T('schedule'), name: L('Zestawienie pomieszczeń', 'Room schedule') },
  ] },
  // task flow "New house on a plot" (#750): the same full house workflow, started with the plot as well
  'plot-house': { flow: 'pelny-projekt', starters: [
    { key: 'site', task: 'dzialka', type: T('site'), name: L('Działka', 'Site') },
    { key: 'plan', task: 'rzut', type: T('floorplan'), name: L('Rzut parteru', 'Ground floor plan') },
    { key: 'model', task: 'model', type: T('model'), name: L('Model budynku', 'Building model') },
    { key: 'schedule', task: 'dokumentacja', type: T('schedule'), name: L('Zestawienie pomieszczeń', 'Room schedule') },
  ] },
  'existing-pdf': { flow: 'inwentaryzacja', starters: [
    { key: 'docs', task: 'zrodla', type: T('documents'), name: L('Dokumenty', 'Documents') },
    { key: 'underlay', task: 'zrodla', type: T('underlay'), name: L('Podkład PDF', 'PDF underlay') },
    { key: 'plan', task: 'rzut', type: T('floorplan'), name: L('Rzut · Parter', 'Floor plan · Ground') },
    { key: 'model', task: 'model', type: T('model'), name: L('Model budynku', 'Building model') },
    { key: 'schedule', task: 'dokumentacja', type: T('schedule'), name: L('Zestawienie pomieszczeń', 'Room schedule') },
  ] },
  measure: { flow: 'rzut-2d-3d', starters: [
    { key: 'survey', task: 'pomiar', type: T('survey'), name: L('Inwentaryzacja', 'Survey') },
    { key: 'plan', task: 'rzut', type: T('floorplan'), name: L('Rzut · Parter', 'Floor plan · Ground') },
    { key: 'model', task: 'model', type: T('model'), name: L('Model budynku', 'Building model') },
    { key: 'schedule', task: 'dokumentacja', type: T('schedule'), name: L('Zestawienie pomieszczeń', 'Room schedule') },
  ] },
  'blank-plot': { flow: 'ogrod', starters: [
    { key: 'docs', task: 'dokumenty', type: T('documents'), name: L('Dokumenty działki', 'Plot documents') },
    { key: 'site', task: 'dzialka', type: T('site'), name: L('Działka', 'Site') },
  ] },
  'one-room': { flow: 'remont', starters: [
    { key: 'survey', task: 'stan', type: T('survey'), name: L('Inwentaryzacja pomieszczenia', 'Room survey') },
    { key: 'plan', task: 'rzut', type: T('floorplan'), name: L('Rzut pomieszczenia', 'Room plan') },
    { key: 'room', task: 'zmiany', type: T('room'), name: L('Pomieszczenie', 'Room') },
  ] },
  // installations only: the electrical scheme, a logical item that needs no walls (the plan can come later)
  installations: { flow: 'elektryka', starters: [
    { key: 'scheme', task: 'punkty', type: T('lighting'), name: L('Schemat elektryczny', 'Electrical scheme') },
  ] },
};

// the flows that replace templates carry the starters themselves, so the picker offers "create starter components"
// (when two templates share a flow, the first one's starters are the flow's own)
for (const s of Object.values(STARTERS)) { const def = workflowById(s.flow); if (def && !def.starters) def.starters = s.starters; }

/** The flow that replaces an R1 workspace template, with that template's starter components (compatibility path). */
export function flowForTemplate(id: string): WorkflowDefinition | undefined {
  const s = STARTERS[id as TemplateKey];
  const def = s && workflowById(s.flow);
  return def && (def.starters === s.starters ? def : { ...def, starters: s.starters });
}
export const TEMPLATE_FLOW_IDS = Object.fromEntries(Object.entries(STARTERS).map(([k, v]) => [k, v.flow])) as Record<TemplateKey, string>;
