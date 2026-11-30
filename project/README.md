# Projekt domu – źródło prawdy aplikacji (myhouse.document/2)

Pliki w tym folderze zapisuje i czyta aplikacja `app/` (rzut 2D, 3D, edycja). Format jest kanoniczny:
stała kolejność kluczy, liczby do 0,1 mm – zmiana w aplikacji daje mały, czytelny diff w PR.

- `walls.yaml` – ściany jako odcinki (oś, grubość, końce przypięte do lic innych ścian); każdy parametr ma stos twierdzeń
  (`claims`: projekt → pomiar → planowana zmiana) ze statusem i źródłem.
- `openings.yaml` – okna, drzwi, przejścia osadzone w ścianach (`host`), z parametrami wzdłuż ściany i wysokościami.
- `rooms.yaml` – pomieszczenia; krawędzie związane z licami ścian (`bind`), więc obrys i pole liczą się ze ścian.
- `project.yaml`, `issues.yaml` – kondygnacje i kwestie do wyjaśnienia.

Powstały jednorazową migracją z dotychczasowych modułów YAML (`npm run migrate --prefix app`, zob. `app/scripts/migrate.ts`).
Dotychczasowy portal nadal korzysta z `modules/` – do czasu jego wygaszenia (docs/PRODUCT_DESIGN.md §8.14) zmiany
wprowadzone w aplikacji nie trafiają automatycznie do starego portalu.
