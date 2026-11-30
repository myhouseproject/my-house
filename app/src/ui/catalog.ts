// Katalog typów elementów – słownictwo budowlane. Etap porządkuje projekt (jak „task flow” w Fabric,
// ale w języku budowy); „Oparty na” podpowiada, z jakich elementów typ zwykle powstaje.
import type { ItemType } from '../doc/schema';

export type StageId = 'survey' | 'design' | 'interior' | 'site' | 'delivery';
export const STAGES: { id: StageId; label: string; desc: string }[] = [
  { id: 'survey', label: 'Inwentaryzacja', desc: 'Dokumentacja, pomiary i podkłady – stan, od którego zaczynamy.' },
  { id: 'design', label: 'Projekt', desc: 'Rzuty kondygnacji, model budynku, przekroje i elewacje.' },
  { id: 'interior', label: 'Wnętrza', desc: 'Pomieszczenia, wykończenia, wyposażenie, światło i instalacje.' },
  { id: 'site', label: 'Teren', desc: 'Działka, budynek na działce, ogród.' },
  { id: 'delivery', label: 'Dokumentacja wykonawcza', desc: 'Zestawienia, koszty, arkusze dla wykonawcy, decyzje.' },
];

/** Etap planu budowy aplikacji, w którym edytor danego typu dostaje pełne możliwości. */
export type Readiness = 'ready' | 'basic' | 'planned';

export interface TypeInfo { label: string; stage: StageId; desc: string; icon: string; basedOn: ItemType[]; readiness: Readiness; coming?: string }

export const TYPES: Record<ItemType, TypeInfo> = {
  documents: { label: 'Dokumentacja', stage: 'survey', icon: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6', basedOn: [], readiness: 'ready',
    desc: 'Pliki źródłowe: projekt w PDF, zdjęcia, szkice, oferty, mapy. Prześlij z komputera albo z telefonu.' },
  survey: { label: 'Inwentaryzacja', stage: 'survey', icon: 'M4 17 17 4l3 3L7 20H4zM13 8l3 3M8 13l2 2', basedOn: ['documents'], readiness: 'ready',
    desc: 'Odczyty wymiarów ze szkicu lub zdjęcia: wartość, wyrażenie („75+100+90 cm”), status i miejsce na zdjęciu.' },
  underlay: { label: 'Podkład w skali', stage: 'survey', icon: 'M4 4h16v16H4zM4 9h16M9 4v16', basedOn: ['documents'], readiness: 'planned',
    desc: 'Rzut z PDF lub zdjęcia przeskalowany dwoma punktami – podkład do rysowania ścian.', coming: 'etap 2 – model budynku' },
  floorplan: { label: 'Rzut kondygnacji', stage: 'design', icon: 'M3 3h18v18H3zM3 12h8V3M11 12v9M15 12h6', basedOn: ['survey', 'underlay'], readiness: 'basic',
    desc: 'Ściany, otwory i pomieszczenia jednej kondygnacji. Edycja przeciąganiem albo wpisaniem wymiaru.', coming: 'rysowanie i wstawianie – etap 2' },
  model: { label: 'Model budynku', stage: 'design', icon: 'M12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8', basedOn: ['floorplan'], readiness: 'basic',
    desc: 'Bryła 3D: wysokości, stropy, przekrój poziomy. Wszystkie inne elementy czytają z tego modelu.', coming: 'stropy, dach, schody – etap 2' },
  section: { label: 'Przekrój / elewacja', stage: 'design', icon: 'M3 20h18M5 20V9l7-5 7 5v11M3 12h18', basedOn: ['model'], readiness: 'planned',
    desc: 'Linia przekroju na rzucie i widok z wymiarami wysokości.', coming: 'etap 3 – widoki z modelu' },
  room: { label: 'Karta pomieszczenia', stage: 'interior', icon: 'M4 4h16v16H4zM8 8h8v8H8z', basedOn: ['model', 'survey'], readiness: 'basic',
    desc: 'Jedno pomieszczenie: obrys, ściany z długościami, otwory, powierzchnie podłogi i ścian netto.', coming: 'rozwinięcia ścian – etap 3' },
  cladding: { label: 'Okładziny', stage: 'interior', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', basedOn: ['room'], readiness: 'planned',
    desc: 'Płytki, panele, tynki dekoracyjne: format, fuga, układ, docinki, ilości z zapasem.', coming: 'etap 4 – wykończenia' },
  furnishing: { label: 'Umeblowanie i armatura', stage: 'interior', icon: 'M4 14h16v4H4zM6 14V9h12v5M6 18v2M18 18v2', basedOn: ['room'], readiness: 'planned',
    desc: 'Meble, zabudowy, AGD i armatura z biblioteki; odległości i kolizje.', coming: 'etap 4 – wyposażenie' },
  lighting: { label: 'Światło i instalacje', stage: 'interior', icon: 'M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11zM10 21h4', basedOn: ['room'], readiness: 'planned',
    desc: 'Punkty świetlne, łączniki, gniazda, wyjścia wody i kanalizacji na ścianach.', coming: 'etap 4 – instalacje' },
  site: { label: 'Działka', stage: 'site', icon: 'M3 20 9 4l6 10 3-4 3 10z', basedOn: ['documents'], readiness: 'planned',
    desc: 'Granice, rzędne z Geoportalu, budynek na działce, dojazdy.', coming: 'etap 7 – działka i ogród' },
  garden: { label: 'Ogród', stage: 'site', icon: 'M12 21v-8M12 13c-4 0-6-3-6-7 4 0 6 3 6 7zM12 13c4 0 6-3 6-7-4 0-6 3-6 7z', basedOn: ['site'], readiness: 'planned',
    desc: 'Strefy, nasadzenia, ścieżki, mała architektura.', coming: 'etap 7 – działka i ogród' },
  schedule: { label: 'Zestawienie powierzchni', stage: 'delivery', icon: 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16', basedOn: ['model'], readiness: 'ready',
    desc: 'Pola, obwody, wysokości, ściany netto i otwory dla każdego pomieszczenia. Eksport CSV.' },
  costs: { label: 'Przedmiar i koszty', stage: 'delivery', icon: 'M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6', basedOn: ['cladding', 'furnishing', 'schedule'], readiness: 'planned',
    desc: 'Ilości materiałów, lista zakupów, ceny, budżet i harmonogram prac.', coming: 'etap 5 – zestawienia i koszty' },
  sheet: { label: 'Arkusz', stage: 'delivery', icon: 'M5 3h14v18H5zM5 17h14M9 7h6', basedOn: ['floorplan', 'section', 'cladding'], readiness: 'planned',
    desc: 'Rysunek z wymiarami i opisami w ramce, eksport PDF dla wykonawcy, rewizje.', coming: 'etap 3 – arkusze' },
  decision: { label: 'Plansza decyzji', stage: 'delivery', icon: 'M5 4h6v6H5zM13 4h6v6h-6zM5 14h14v6H5z', basedOn: ['cladding', 'furnishing'], readiness: 'planned',
    desc: 'Warianty obok siebie z kosztami i zdjęciami; wybór i akceptacja na telefonie.', coming: 'etap 6 – warianty i decyzje' },
};

export const TYPE_ORDER = Object.keys(TYPES) as ItemType[];
export const READINESS: Record<Readiness, string> = { ready: 'Gotowy', basic: 'Podstawowy', planned: 'Wkrótce' };
