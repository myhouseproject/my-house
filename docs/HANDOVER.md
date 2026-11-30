# Handover – my-house (stan na 2026-11-30, aktualizacja: narzędzie płytek)

Dokument przekazania pracy dla kolejnej sesji AI (np. claude.ai) i dla inwestora.
Zasady pracy: `AGENTS.md`. Źródła: `sources/manifest.yaml`.

## 1. Cel projektu (od inwestora)
- Narzędzie do projektowania całego domu: rzut 2D, model 3D, wnętrza – używane przez inwestora i żonę.
- Docelowo **edytor w przeglądarce (PC + telefon, online)** w stylu SketchUp: rysowanie, zaznaczanie,
  podgląd i edycja YAML stojącego za elementem. **YAML pozostaje źródłem prawdy.**
- **Katalog realnych produktów**, w pierwszej kolejności płytki polskich producentów
  (Tubądzin, Paradyż, Cersanit, Opoczno, Cerrad, …).
- Obecny priorytet: **łazienka główna R07** – realne wymiary, potem płytki (format, kształt, układ na podłodze i ścianach, kilka wariantów do porównania).
- Inwestor woli krótkie odpowiedzi (kilka punktów), bez długich podsumowań.

## 2. Architektura (skrót)
- Python + trimesh/shapely; opcjonalnie Blender do renderów. Moduły deklaratywne `modules/01_map … 07_garden`
  (`module.yaml`, `model.yaml`, `extracts/*.yaml`). Geometria w mm, scena runtime w m.
- Ładowanie: `project_config.py` (`load_house_2d_model`, `load_interior_model`, …).
- Build: `python scripts/build.py --scope interior --test` → `build/current/index.html`, publikacja `dist/`.
- Walidacja: `python scripts/project.py validate`.
- Podgląd: `podglad_szablon.html` (tylko odczyt) + `serwer_live.py` (lokalny, GET, live-reload).
- Publikacja: GitHub Pages przez `.github/workflows/rebuild-portal.yml` (statyczna – edytor z zapisem
  będzie potrzebował zapisu przez GitHub, np. commit/PR z przeglądarki).

## 3. Zrobione w tej sesji
**Branch `feature/r07-as-built`** (commit `ffb504d`, wypchnięty; PR do main do otwarcia ręcznie:
https://github.com/myhouseproject/my-house/compare/main...feature/r07-as-built)

- Nowa warstwa **as-built**: `modules/03_house_2d/model.yaml` → `as_built.overrides`
  (kolekcja → id → pola). Stosowana w `project_config.apply_as_built_overrides()` przy ładowaniu.
  Ekstrakcja PDF (`extracts/source-data.yaml`) **nie jest zmieniana**; wartość projektowa trafia do
  `project_values`, element dostaje `as_built_status: measured`.
- Łazienka R07 wg szkicu wykonawcy `sources/photos/IMG-20261119-WA0000.jpg`
  (źródło `bathroom-r07-survey-2026-11`, status measured):
  - na gotowym tynku: S1 = 75 + drzwi 100 + 90 = **265 cm**, S2/S4 = **422 cm**;
  - tynk 15 mm → rdzeń **2680 × 4250 mm** (było 2627,4 × 4250);
  - ścianka **P12 (S2) 150 mm** – potwierdzona przez inwestora – przesunięta o **52,6 mm** w stronę R05/R06;
  - **DR12**: 750 mm od narożnika N1 (przesunięcie o 37,6 mm; zmienione P27 i P13);
  - **sufit podwieszany**: 288 cm od wylewki, po płytkach (1,5 cm) **2865 mm** nad gotową posadzką
    → `room_reference.ceiling_level_mm: 2865` w `bathroom.yaml` i `bathroom-finishes.yaml`;
  - wnęki okien W05/W06: 85 cm szer., **25 cm głęb.**, okna od podłogi – wnęki mają być obłożone płytkami (**jeszcze niezamodelowane**);
  - podłoga ok. 12 m² (zaokrąglone; model ≈ 11,2 m² + wnęki ≈ 11,6 m²).
- Wyposażenie przy S2 (WC, zabudowa, prysznic, odpływ, bidetka, grzejnik) i **wanna** (200 mm od S2)
  przesunięte o +52,6 mm; kabina: panele szersze o 13,15 mm; oświetlenie przeliczone.
- **R05 (pokój dziecięcy 2)**: uskok wschodniej ściany 52,6 mm od lokalnego y = 1609,2 (lico P21 bez zmian – **założenie, wymaga pomiaru**); łóżko przesunięte o −52,6 mm.
- **R06 (komunikacja)**: węższa o 52,6 mm; styk P12 z DR06/P27 **do pomiaru**.
- Testy zaktualizowane (sufit z konfiguracji pokoju, nowa szerokość). Walidacja + pełny build interior z testami: **OK**.

### Kody ścian R07 (uzgodnione z inwestorem)
Patrząc z drzwi DR12 w stronę okien: **S1** ściana z drzwiami, **S2** prawa (WC, prysznic; = P12),
**S3** okienna (W05), **S4** lewa (umywalki, W06; ściana zewnętrzna).
Narożniki: N1 = S1/S4, N2 = S1/S2, N3 = S2/S3, N4 = S3/S4.
Układ lokalny `bathroom.yaml`: origin (27737.4, 6419.2), x = −X świata (od S4 do S2), y = −Y (od S1 do S3).

## 3a. Edytor w portalu + moduł płytek (branch `feature/r07-tiles`, PR #45)
- **Edytor** (przycisk ✎ w portalu): zakładki *Właściwości* (dowolny element: dane, źródło, wycinek YAML),
  *Płytki*, *YAML* (edycja pliku modułu z walidacją), *Zapis* (PR do repo przez GitHub API, token fine-grained
  w przeglądarce). Kod: `editor/editor.js`, dane osadza `aktualizuj_podglad.py` (`editor_data`), adres repo
  i pliki modułów w `project.yaml → editor`. Hooki w szablonie: `selectModelPart → editorSelect`,
  `__editorReplaceGeometry` (WebGL i Canvas2D) – podmiana geometrii bez przebudowy sceny.
- **Moduł płytek**: plik `modules/06_interior/extracts/bathroom-tile-design.yaml` (warianty, `active_variant`,
  zapas, próg wąskich docinek); `project_config.load_interior_model` dołącza go do `bathroom_finishes.tile_design`.
  Silnik: `tile_layout.py` (model 3D w buildzie) i port `editor/tile_layout.js` (na żywo w portalu) –
  test zgodności Python↔JS dla każdego wariantu i ściany; test round-trip YAML z edytora.
- Wzory: prosty, 1/2, 1/3, jodełka, karo; pion/poziom; punkt startu; „Wyśrodkuj układ”; nowy wariant = kopia.
- Następne moduły edytora: ściany i otwory (rysowanie/przesuwanie), meble, katalog produktów, rzut 2D w edytorze.

## 4. Otwarte sprawy / do potwierdzenia
1. ~~PR `feature/r07-as-built`~~ – otwarty jako #44.
2. **Błąd w buildzie (z PR #43)**: `scripts/generate_puzzle_viewer.py` ignoruje `--output` i zapisuje do
   `/sdcard/Download/Dom_Lazienka_R07_Puzzle/` → `scripts/build.py` pada poza telefonem (prawdopodobnie też w CI).
   Obejście lokalne: `mkdir -p /sdcard/Download/Dom_Lazienka_R07_Puzzle`. Do naprawy osobnym branchem.
3. Pomiar: szerokość R05 przy oknie i przy łóżku, szerokość R06, styk z DR06.
4. Płytki we wnękach okiennych W05/W06 (ościeża 250 mm, od podłogi).
5. Pozycja W06: model w granicach ~1,5 cm od szkicu (335 cm od N1) – pozostawiona.
6. Druga łazienka (mała, R02/R03) – brak pomiarów; sufit 2600 założony.
7. Powierzchnie S4 (`EAST_*`) sięgają y = 4250 (rdzeń), a S2 kończy się na 4235 (lico) – rozbieżność 15 mm w danych
   wykończeń sprzed sesji; do ujednolicenia przy modelowaniu wnęk okiennych.
8. Wybór wariantu płytek i punktów startu (S1 w wariancie A nie ma ani jednej całej płytki; B ma pasy 20–25 mm).

## 5. Następne kroki (uzgodniony plan)
1. **Narzędzie płytek** (deklaratywne, per ściana/podłoga): produkt, wzór (prosty, przesunięcie 1/2 i 1/3,
   jodełka, chevron, pionowo, karo), punkt startu, fuga; zestawienie docinek, m² i liczby płytek;
   warianty „Pomysł A/B” do porównania. Obecnie: `tile_format_presets` i `surfaces` w `bathroom-finishes.yaml`
   (formaty 120×60, 120×120, 120×280; brak wzorów).
2. **Katalog produktów** (jeden plik dla domu): producent, seria, format, wykończenie, grubość, tekstura, cena, link.
3. **Edytor w przeglądarce**: 3D + rzut 2D, panel właściwości, panel YAML (synchronizacja w obie strony),
   narzędzia: zaznacz, rysuj, przesuń, miarka, przyciąganie, wpisywanie wymiarów, undo/redo; walidacja przed zapisem;
   zapis jako commit/PR na GitHubie; dostęp z PC i telefonu.

### Źródła płytek (research)
- **CAD Projekt K&A** – bazy płytek do CAD Decor: https://www.en.cadprojekt.com.pl/download-the-bases/
  (Tubądzin, Opoczno, Paradyż, Cersanit, Cerrad, Końskie, Arte, Domino, Stargres, Dunin, Mexen …;
  instalatory .exe, format własny – sprawdzić licencję i czytelność).
- **BIMobject** – obiekty Paradyż i Cersanit (SketchUp/Revit/ArchiCAD), specyfikacje i tekstury.
- Strony producentów – karty techniczne i zdjęcia do tekstur.
- Inspiracja UI (nie dane): https://github.com/mitul013/Tiles_visualiser – 11 wzorów, fuga, kalkulator.

## 6. Środowisko i workflow Git
- Workflow inwestora: **branch `feature/...` → PR do main** (nie pytać, robić tak).
- Inwestor wgrywa zdjęcia przez GitHub web UI do `sources/photos/` (brak uploadu w czacie agenta).
- Sesja claude.ai (Claude Code): push działa; PR przez REST: `gh api repos/myhouseproject/my-house/pulls -f title=… -f head=… -f base=main -F body=@plik`
  (`gh pr create` używa GraphQL – zablokowane). Workflow auto-PR niepotrzebny.
- `requirements*.txt` przypina wersje niedostępne w zwykłym indeksie pip (np. numpy 2.5.3) –
  lokalnie instalować bez pinów.
