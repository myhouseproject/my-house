# my-house – plan projektu: narzędzie do projektowania domu

Cel: przeglądarkowa aplikacja (PC + telefon), w której inwestor i żona projektują cały dom –
od ścian po płytki i meble – z jakością przewyższającą SketchUp/Homestyler w tym, co dla nich
ważne: precyzja wymiarów, realne produkty, pochodzenie każdej wartości, warianty, ilości i koszty, AI.

## Zasady
1. **Dokument jest źródłem prawdy.** Dom to dokument elementów (ściany, otwory, pomieszczenia,
   wykończenia, meble) w YAML/JSON w git. UI i AI zmieniają go wyłącznie przez komendy.
2. **Każda wartość ma pochodzenie:** `measured` / `project` / `ordered` / `assumed` / `derived` + źródło.
3. **Zmiana = komenda** (undo/redo, historia, warianty, podgląd zmian AI przed akceptacją).
4. **Natychmiastowa reakcja w przeglądarce**; zapis to osobny krok (commit/PR w GitHub).
5. **Każda faza kończy się czymś używalnym na żywej stronie** i ma testy automatyczne.

## Architektura
| Obszar | Wybór |
|---|---|
| Język / UI | TypeScript, React, Vite |
| 3D | three.js (WebGL2; WebGPU gdy dostępne) |
| 2D | własny edytor wektorowy (SVG/canvas): przyciąganie, wymiary, więzy |
| Geometria | manifold-3d (WASM): otwory w ścianach, połączenia ścian, bryły |
| Model danych | schemat zod/JSON Schema, wersjonowany (`myhouse.document/N`) |
| Edycja | wzorzec komend → undo/redo, historia, warianty |
| Zapis | YAML w git (PR przez GitHub API) + szkic lokalny w przeglądarce (IndexedDB) |
| Współpraca | Yjs (później) |
| Rendery | path tracer w przeglądarce + Blender w CI (HQ) |
| Eksport | GLB, PDF (rzuty, widoki ścian, układy płytek); później IFC/DXF |
| AI | panel asystenta wywołujący te same komendy, z podglądem i cofaniem |
| Testy | Vitest (logika), Playwright (przeglądarka), zgodność z importerem |
| Hosting | GitHub Pages: `/my-house/app/` (nowa aplikacja), `/my-house/` (dotychczasowy portal) |

Repozytorium: `app/` – nowa aplikacja; dotychczasowy kod Pythona zostaje jako **importer i walidator**
(`scripts/export_document.py` → dokument), aż aplikacja przejmie jego rolę.

## Fazy
1. **Fundamenty** – szkielet aplikacji i deploy `/app`, schemat dokumentu, importer z obecnego YAML,
   dom w rzucie 2D i 3D, zaznaczanie elementu, panel właściwości z pochodzeniem danych.
2. **Rdzeń edycji** – ściany, otwory, pomieszczenia: rysowanie, przesuwanie, wpisywanie wymiarów,
   przyciąganie, więzy, undo/redo; zapis jako PR; dokument w YAML staje się źródłem prawdy.
3. **Wnętrza** – meble i wyposażenie, wykończenia (płytki – silnik z `tile_layout`, farby, podłogi),
   katalog produktów (Tubądzin, Paradyż, Cersanit, Opoczno, Cerrad…).
4. **Wizualizacja** – materiały PBR, światło, spacer na telefonie, rendery path tracing / Blender.
5. **Dokumentacja i ilości** – rzuty, widoki ścian, układy płytek do PDF, zestawienia, koszty, eksporty.
6. **AI i współpraca** – asystent zmieniający projekt komendami; równoczesna praca dwóch osób.

## Stan
- [x] Faza 0: portal statyczny, deklaratywne YAML, pomiary R07, silnik płytek (Python + JS).
- [~] Faza 1 – część 1 (branch `feature/app-phase1`): aplikacja `app/` (React + three.js + manifold),
  schemat `myhouse.document/1`, importer `scripts/export_document.py`, rzut 2D + 3D zsynchronizowane,
  drzewo elementów, właściwości z pochodzeniem, widok na telefon, deploy `/app`, testy (Vitest + CI).
- [x] Projekt produktu i platformy: `docs/PRODUCT_DESIGN.md` (kierunek zaakceptowany; kolejność: korekta → wykończenie → udostępnianie → rysowanie).
- [~] Faza 2 „Korekta” – część 1: `document/2` (ściany jako odcinki z przypięciami, otwory w ścianach, pomieszczenia
  związane z licami, stosy twierdzeń), folder `project/` (kanoniczny YAML), komendy z undo/redo i szkicem w przeglądarce,
  przeciąganie ścian/otworów z przyciąganiem, pole wymiaru (`+52,6`, `75+100+90cm`), reguły statusu (pomiar stawia opór),
  panele Wpływ / Problemy / Historia, zapis jako PR (token). Aplikacja nie potrzebuje już Pythona.
- [ ] Faza 1 – część 2 (przeniesione): wymiarowanie w 2D, przyciąganie do narożników, przekroje/widoki ścian,
  ostrość renderu (materiały), wnętrza istniejące jako odniesienie (meble z obecnego modelu).

## Faza 3 (część 1) – obszar roboczy w stylu Fabric

Aplikacja nie jest już jednym ekranem edytora. Startuje od **obszaru roboczego** z elementami (items), połączonymi w przepływ jak w platformie danych:

| Warstwa | Element | Plik |
|---|---|---|
| Źródła | PDF-y, zdjęcia, usługi geoportalu (z `sources/manifest.yaml`) | `project/workspace.yaml` |
| Brąz | Specyfikacje YAML – odczyty ze statusem (pomiar / projekt / do weryfikacji) i pinezką na zdjęciu-dowodzie | `project/specs.yaml` |
| Srebro | Rzut 2D – edytor ścian i otworów | `walls.yaml`, `openings.yaml`, `rooms.yaml` |
| Złoto | Model 3D | `project.yaml` |
| Semantyka | Elementy i miary (pola, obwody, ściany netto) | liczone z modelu |
| Wizualizacja | Wnętrza, teren i ogród | na razie `planned` |

Świeżość działa jak w lakehouse: każdy element ma wersję = hash własnej treści + wersje wejść. Element jest „do odświeżenia”, gdy jego zapisany `refreshed.inputs` różni się od bieżącego hasha wejść. Zmiana odczytu w specyfikacji natychmiast oznacza rzut, model i semantykę jako nieaktualne; „Odśwież w dół” stempluje je jako komenda (z cofaniem) i trafia do PR razem z resztą zmian.

Następne kroki: dodawanie elementów z UI (upload plików do repo), definicje miar w semantyce, element „wnętrze” z kartami decyzji (płytki R07), teren/ogród.
