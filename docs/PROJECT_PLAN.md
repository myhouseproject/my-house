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

## Plan od 2026-11-30: platforma w modelu pracy Power BI Service / Fabric

Benchmark Fabric + narzędzi architektonicznych (Revit, Archicad, SketchUp, Chief Architect, Homestyler, Rayon, Arcol, magicplan) i docelowa koncepcja: dokument „my-house – benchmark” (claude.ai). W aplikacji obowiązuje słownictwo budowlane; terminy z platform danych służą tylko do porównań.

| Etap | Zakres | Stan |
|---|---|---|
| 1. Powłoka i projekty | Wąski pasek nawigacji (Strona główna, Utwórz, Przeglądaj, Projekty + otwarty projekt), wyszukiwanie, projekty (obszary robocze) z listą, folderami, etapami i powiązaniami; galeria „Nowy element”; przesyłanie plików do repo; ustawienia elementu („Oparty na”); zmiany jako PR | ta zmiana |
| 2. Model budynku | Kondygnacje, ściany warstwowe, stropy, dach, schody, otwory z biblioteki; rzut z rysowaniem i wstawianiem; podkład PDF w skali; fazy | następny |
| 3. Widoki z modelu | Przekroje, elewacje, rozwinięcia ścian, sceny 3D, arkusze PDF z rewizjami | |
| 4. Wykończenia i wyposażenie | Materiały, okładziny (w tym płytki), meble, armatura, światło, instalacje – dla każdego pomieszczenia, z biblioteki | |
| 5. Zestawienia i koszty | Przedmiar, lista zakupów, ceny, budżet, harmonogram | |
| 6. Warianty i decyzje | Warianty A/B/C, plansze decyzji, komentarze, widoki dla innych | |
| 7. Działka i ogród | Geoportal, budynek na działce, nasadzenia | |
| 8. Asystent | Pytania i polecenia w języku naturalnym | |

Model danych (`project/workspace.yaml`): `workspaces` (projekty, foldery) i `items` (id, nazwa, typ, projekt, folder, opis, pliki z manifestu albo przesłane, `inputs` = „Oparty na”, ustawienia, `refreshed`). Typy elementów i ich etapy: `app/src/ui/catalog.ts`. Aktualność: wersja elementu = skrót treści + wersji elementów, na których się opiera; „Wymaga aktualizacji”, gdy zapisany skrót wejść się różni.
