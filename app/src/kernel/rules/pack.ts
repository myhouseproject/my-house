// Building rules (backlog E40, first set): the rules of the agreed rule packs that the building checks evaluate today.
// Every entry mirrors one rule of docs/design/standards/rules/*.yaml (id, legal reference, kind, severity, confidence,
// params, verified) – rules.test.ts compares them with the YAML, so a pack change fails the build until this table follows.
// WT 2026 = Rozporządzenie MFiG z 20.11.2026 w sprawie warunków technicznych (Dz.U. 2026 poz. 1579), in force 2026-12-01.
// Policy: law rules report errors, practice rules warnings or info – and no problem ever blocks work.
//
// Verification (2026-12-01): every `verified` rule below had its WT 2026 paragraph and value read in the published
// text; the WT 2002 paragraph ("dawniej") was read in the consolidated text. Sources (URLs only):
//   WT 2026 register entry:  https://dziennikustaw.gov.pl/DU/2026/1579  (robots-blocked for automated reads)
//   WT 2026 text read:       https://inzynierbudownictwa.pl/wp-content/uploads/2026/12/Rozporzadzenie_z_dnia_20.11.2026_r.pdf
//                            (copy of the signed regulation linked from https://inzynierbudownictwa.pl/nowe-warunki-techniczne-opublikowane-od-kiedy-obowiazuja/)
//   WT 2002 consolidated:    https://api.sejm.gov.pl/eli/acts/DU/2022/1225/text.pdf
// Paragraph table: docs/design/standards/STANDARDS.md § 8.3.

import { DEFAULT_OPENING_TYPES } from '../library';

export type RuleKind = 'law' | 'standard' | 'practice';
export type RuleSeverity = 'error' | 'warning' | 'info';
export type RuleConfidence = 'high' | 'medium' | 'verify';

export interface RuleMeta {
  id: string;
  /** Pack file (docs/design/standards/rules/<pack>.yaml). */
  pack: 'pl-wt2026' | 'installations-practice' | 'interior-practice';
  title: { pl: string; en: string };
  /** Short act name + reference as cited in Problems ("WT 2026 §74 ust. 1–2"). */
  act: string;
  ref: string;
  /** The same rule's paragraph in WT 2002 (pl-wt2002t.yaml, 'equivalent'), cited as "dawniej …". */
  ref02?: string;
  /** Additive (acceptance-5, owner decision): the value is a requirement the owner confirmed for this project – cited
   *  as "owner-confirmed requirement" next to the regulation reference. */
  ownerConfirmed?: boolean;
  /** Paragraph and value checked against the published WT 2026 text (YAML `verified: <date>`). Unverified law rules
   *  keep the "do weryfikacji w WT 2026" label. */
  verified?: boolean;
  kind: RuleKind;
  severity: RuleSeverity;
  confidence: RuleConfidence;
  params: Record<string, number>;
}

const WT = 'WT 2026';
const wt = (id: string, title: [string, string], ref: string, severity: RuleSeverity, confidence: RuleConfidence, params: Record<string, number> = {}, ref02?: string, verified = true): RuleMeta =>
  ({ id, pack: 'pl-wt2026', title: { pl: title[0], en: title[1] }, act: WT, ref, ...(ref02 ? { ref02 } : {}), kind: 'law', severity, confidence, params, ...(verified ? { verified: true } : {}) });

export const RULES = {
  hHabitable: wt('wt26.spaces.h-habitable', ['Wysokość pokoju', 'Habitable room clear height'], '§67 ust. 1', 'error', 'high', { min_m: 2.5 }, '§72 ust. 1'),
  daylightRatio: wt('wt26.spaces.daylight-ratio', ['Oświetlenie dzienne – stosunek okien do podłogi', 'Daylight – window-to-floor ratio'], '§53 ust. 2', 'error', 'high', { min_ratio: 0.125 }, '§57 ust. 2'),
  daylightDirect: wt('wt26.spaces.daylight-direct', ['Pokoje i kuchnia – bezpośrednie światło dzienne', 'Habitable rooms and kitchen – direct daylight'], '§87 ust. 1', 'warning', 'high', {}, '§93 ust. 1'),
  doorHabitable: wt('wt26.openings.door-habitable', ['Drzwi do pokoju i kuchni – wymiary w świetle', 'Door to habitable room and kitchen – clear size'], '§70 ust. 1', 'error', 'high', { w_m: 0.8, h_m: 2.0 }, '§75 ust. 1'),
  doorEntrance: wt('wt26.openings.door-entrance', ['Drzwi wejściowe do budynku – wymiary w świetle', 'Building entrance door – clear size'], '§58 ust. 1', 'error', 'high', { w_m: 0.9, h_m: 2.0 }, '§62 ust. 1'),
  doorSanitary: wt('wt26.openings.door-sanitary', ['Drzwi do łazienki/WC – wymiary i kierunek', 'Bathroom/WC door – size and swing'], '§74 ust. 1–2', 'error', 'high', { w_m: 0.8, h_m: 2.0 }, '§79 ust. 1–2'),
  // owner decision (acceptance-5): the 2.60 m clear width stays – an owner-confirmed requirement beside the WT citation
  garageDoor: { ...wt('wt26.openings.garage-door', ['Brama garażowa – wymiary w świetle', 'Garage door – clear size'], '§100 pkt 2', 'error', 'high', { w_m: 2.6, h_m: 2.0 }, '§102 pkt 2'), ownerConfirmed: true },
  garageSeparation: wt('wt26.fire.fire-garage-separation', ['Garaż w domu – oddzielenie REI 60 / EI 30', 'Integral garage – REI 60 / EI 30 separation'], '§287 ust. 5', 'error', 'high', { rei: 60, ei: 30 }),
  // kitchens, bathrooms and WCs need ventilation: §146 ust. 2 (ventilation in rooms for people and rooms without a window),
  // §149 ust. 2 (air flows from the rooms into the kitchen and the sanitary rooms – the extract side). Was misnamed
  // 'vent-flow-direction' (that pack rule – the flow direction itself – stays in the YAML, cited §149 ust. 2).
  ventWetRooms: wt('wt26.ventilation.vent-wet-rooms', ['Wentylacja kuchni, łazienki i WC', 'Ventilation of kitchen, bathroom and WC'], '§146 ust. 2; §149 ust. 2', 'warning', 'medium', {}, '§147 ust. 2; §150 ust. 2'),
  garageDoorPractice: {
    id: 'prac.fire.garage-door-ei30', pack: 'installations-practice', title: { pl: 'Drzwi garaż–dom EI 30 samozamykające (praktyka WT2002)', en: 'Garage-to-house door EI 30 self-closing (WT2002 practice)' },
    act: 'praktyka', ref: 'practice', kind: 'practice', severity: 'info', confidence: 'medium', params: {},
  } as RuleMeta,
} satisfies Record<string, RuleMeta>;

/** Checks derived by the app on top of a pack rule (not pack rules themselves): their own thresholds, cited to the pack rule. */
const door80 = DEFAULT_OPENING_TYPES.find(o => o.id === 'DRZWI-80');
export const DERIVED = {
  /** An exterior garage door counts as the vehicle entrance from this width as drawn (narrower: a pedestrian door); the
   *  vehicle entrance itself must then meet WT 2026 §100 pkt 2 (≥ 2,60 × 2,00 m in the clear). Same threshold as the
   *  3D model's garage-door recognition (types/model/scene3d.ts). */
  vehicleDoorMin_mm: 2200,
  /** Plan openings are wall openings (otwór w murze); the door's clear width (światło ościeżnicy) is narrower by the
   *  frame allowance of the opening library (kernel/library.ts: structural − nominal; 'Drzwi wewnętrzne 70' = 800 → 700). */
  doorFrameAllowance_mm: door80 ? door80.structural.width_mm - door80.nominal.width_mm : 100,
};

/** Citation shown in Problems. Verified: "WT 2026 §74 ust. 1–2 (dawniej WT 2002 §79 ust. 1–2) · wt26.openings.door-sanitary".
 *  Not verified: "WT 2002 §… (WT 2026 §…) – do weryfikacji w WT 2026 · id" (the WT 2002 paragraph is the provisional number). */
export function citation(r: RuleMeta, locale: 'pl' | 'en' = 'pl'): string {
  const c = citationOf(r, locale);
  if (!r.ownerConfirmed) return c;
  const owner = locale === 'pl' ? 'wymaganie potwierdzone przez inwestora' : 'owner-confirmed requirement';
  const i = c.lastIndexOf(' · ');
  return i > 0 ? `${c.slice(0, i)} · ${owner}${c.slice(i)}` : `${c} · ${owner}`;
}
function citationOf(r: RuleMeta, locale: 'pl' | 'en'): string {
  if (r.kind === 'practice') return `${locale === 'pl' ? 'Dobra praktyka' : 'Good practice'} · ${r.id}`;
  if (r.verified) {
    const was = r.ref02 ? ` (${locale === 'pl' ? 'dawniej' : 'formerly'} WT 2002 ${r.ref02})` : '';
    return `${r.act} ${r.ref}${was} · ${r.id}`;
  }
  const verify = locale === 'pl' ? 'do weryfikacji w WT 2026' : 'verify in WT 2026';
  const head = r.ref02 ? `WT 2002 ${r.ref02} (${r.act} ${r.ref})` : `${r.act} ${r.ref}`;
  return `${head} – ${verify} · ${r.id}`;
}
/** Law citations not yet checked against the WT 2026 text carry the verify label; practice rules never do. */
export const needsVerify = (r: RuleMeta) => r.kind !== 'practice' && !r.verified;
