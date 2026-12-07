// Render strings – keyed (AGENTS.md rule 6), English source text resolved with sdk msg(); `pl` kept where the pre-v2
// editor had a Polish text.
import { msg, type Locale, type Text } from '../../sdk/i18n';

export const RD = {
  readOnly: 'This is a past version – it cannot be changed.',
  rendering: { en: 'Rendering…', pl: 'Renderowanie…' }, noPicture: { en: 'No picture yet – Render (R) makes one.', pl: 'Brak obrazu – kliknij „Renderuj”.' },
  newShotLabel: { en: 'New shot {name}', pl: 'Nowe ujęcie {name}' }, added: 'Shot “{name}” added. Render (R) makes its picture.',
  camMissing: { en: 'This shot’s camera is no longer in the 3D scene – choose another camera in Properties.', pl: 'Kamera tego ujęcia nie istnieje już w scenie.' },
  rendered: { en: 'Rendered {w}×{h} in {s} s.', pl: 'Gotowe: {w}×{h} w {s} s.' }, texturesFailed: ' {n} textures were not available.',
  renderFailed: 'The picture could not be rendered on this computer (3D graphics are not available).',
  rendererFailed: 'The renderer could not be loaded – check the connection and try again.',
  downloaded: 'Downloaded {file}.', imageLabel: { en: 'Image {name}', pl: 'Obraz {name}' },
  published: { en: 'Published as the Image of this part (boards and sheets can use it).', pl: 'Opublikowano jako wyjście „Obraz”.' },
  storeFailed: 'The picture could not be stored in the project.', deleted: 'Shot “{name}” deleted.',
  whyNoShot: 'Add a shot first: New shot.', whyNoPic: 'Render the shot first.', whyCam: 'The shot’s camera is not in the 3D scene – choose a camera in Properties.',
  whyNoCams: { en: 'The 3D scene has no saved cameras – save a view in the building model (3D view › Saved views).', pl: 'W scenie nie ma zapisanych kamer. Zapisz ujęcie w Modelu budynku: Widok 3D → Zapisane widoki.' },
  whyNoStore: { en: 'Storing pictures in the project is not available here – download the PNG.', pl: 'Zapis obrazu w projekcie nie jest dostępny w tym widoku – pobierz PNG.' },
  tab: { en: 'Render', pl: 'Wizualizacja' }, newShot: 'New shot', fromCamera: 'From camera “{name}”', render: { en: 'Render', pl: 'Renderuj' },
  download: { en: 'Download PNG', pl: 'Pobierz PNG' }, publish: { en: 'Publish as image', pl: 'Opublikuj jako Obraz' }, delete: 'Delete shot',
  tabCheck: 'Check', check: 'Check the render', scene: { en: '3D scene', pl: 'Scena' }, sceneN: { en: 'Scene {n}', pl: 'Scena {n}' },
  subShot: 'Shot “{name}”', subNone: 'No shot yet', addShot: 'Add a shot: Render › New shot.', noCams: 'The 3D scene has no saved cameras yet.',
  listSub: 'Shots of this render', shots: { en: 'Shots', pl: 'Ujęcia' }, noShots: { en: 'No shots yet.', pl: 'Brak ujęć.' },
  vPublished: { en: ' · published', pl: ' · opublikowany' }, vPicture: { en: ' · picture', pl: ' · obraz' },
  hintNoScene: 'Connect a 3D scene (building model) in Dependencies.', hintNoShot: 'Add a shot from a saved camera: Render › New shot.',
  hintFresh: 'Download the PNG or publish it as the image of this part.', hintRender: 'Render (R) makes the picture of this shot.',
  factRo: 'Read-only', sumNone: 'Render without shots.', sum: 'Shot “{name}”, {w}×{h} px: {state}.',
  stNew: 'new picture rendered', stStored: 'stored picture', stNone: 'no picture yet',
  region: 'Picture of the shot {name}', regionNone: { en: 'Render', pl: 'Wizualizacja' },
  emptyScene: { en: 'Connect a 3D scene: Dependencies › this part › 3D scenes ← Building model (3D scene).', pl: 'Podłącz scenę 3D (Model budynku → wyjście „Scena 3D”) do wejścia „Sceny 3D”.' },
  emptyShots: 'No shots yet. Render › New shot takes one from a saved camera.',
  emptyCams: 'The 3D scene has no saved cameras. Save a view in the building model (3D view › Saved views).',
  capNew: 'New picture {w}×{h} – not stored yet', capStored: { en: 'Stored picture {w}×{h} · {at}', pl: 'Zapisany obraz {w}×{h} · {at}' },
  shot: 'Shot', name: { en: 'Name', pl: 'Nazwa' }, camera: { en: 'Camera', pl: 'Kamera' }, camMissingOpt: { en: '{id} (not in the scene)', pl: '{id} (brak w scenie)' },
  verticals: { en: ' · verticals', pl: ' · piony' }, resolution: { en: 'Resolution', pl: 'Rozdzielczość' }, custom: { en: 'Custom size', pl: 'własna' },
  lighting: { en: 'Lighting', pl: 'Oświetlenie' }, full: { en: 'Full (soft shadows, occlusion)', pl: 'Pełne (cienie miękkie, okluzja)' }, fast: { en: 'Fast (no shadows)', pl: 'Szybkie (bez cieni)' },
  width: 'Width', height: 'Height', variant: { en: 'Variant: {name}', pl: 'Wariant: {name}' },
  shotLabel: { en: 'Shot {name}', pl: 'Ujęcie {name}' }, shotCamera: 'Shot camera', shotLighting: 'Shot lighting', shotWidth: 'Shot width', shotHeight: 'Shot height',
  tShotId: 'Shot id', tCamId: 'Camera id', tStored: 'Stored picture', tPublished: 'Published', yes: 'yes', no: 'no',
} satisfies Record<string, Text>;

export type RdKey = keyof typeof RD;
export const tr = (locale: Locale, key: RdKey, vars?: Record<string, string | number>) => msg(locale, RD[key], vars);
