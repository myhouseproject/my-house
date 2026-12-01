// Building rules (backlog E40, first set): the rules of the agreed rule packs that the building checks evaluate today.
// Every entry mirrors one rule of docs/design/standards/rules/*.yaml (id, legal reference, kind, severity, confidence,
// params) – pack.test.ts compares them with the YAML, so a pack change fails the build until this table follows.
// WT 2026 = Rozporządzenie MFiG z 20.11.2026 w sprawie warunków technicznych (Dz.U. 2026 poz. 1579), in force 2026-12-01.
// Policy: law rules report errors, practice rules warnings or info – and no problem ever blocks work.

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
  /** The same rule's paragraph in WT 2002 (pl-wt2002t.yaml, 'equivalent'), cited as the provisional number until the
   *  WT 2026 numbering is verified – every law citation is labelled "do weryfikacji w WT 2026". */
  ref02?: string;
  kind: RuleKind;
  severity: RuleSeverity;
  confidence: RuleConfidence;
  params: Record<string, number>;
}

const WT = 'WT 2026';
const wt = (id: string, title: [string, string], ref: string, severity: RuleSeverity, confidence: RuleConfidence, params: Record<string, number> = {}, ref02?: string): RuleMeta =>
  ({ id, pack: 'pl-wt2026', title: { pl: title[0], en: title[1] }, act: WT, ref, ...(ref02 ? { ref02 } : {}), kind: 'law', severity, confidence, params });

export const RULES = {
  hHabitable: wt('wt26.spaces.h-habitable', ['Wysokość pokoju', 'Habitable room clear height'], '§67 ust. 1', 'error', 'high', { min_m: 2.5 }, '§72 ust. 1'),
  daylightRatio: wt('wt26.spaces.daylight-ratio', ['Oświetlenie dzienne – stosunek okien do podłogi', 'Daylight – window-to-floor ratio'], '§53 ust. 2', 'error', 'high', { min_ratio: 0.125 }, '§57 ust. 1'),
  daylightDirect: wt('wt26.spaces.daylight-direct', ['Pokoje i kuchnia – bezpośrednie światło dzienne', 'Habitable rooms and kitchen – direct daylight'], '§87 ust. 1', 'warning', 'medium', {}, '§57 / §94 (verify)'),
  doorHabitable: wt('wt26.openings.door-habitable', ['Drzwi do pokoju i kuchni – wymiary w świetle', 'Door to habitable room and kitchen – clear size'], '§70 ust. 1', 'error', 'high', { w_m: 0.8, h_m: 2.0 }, '§75 ust. 1'),
  doorEntrance: wt('wt26.openings.door-entrance', ['Drzwi wejściowe do budynku – wymiary w świetle', 'Building entrance door – clear size'], '§58 ust. 1', 'error', 'high', { w_m: 0.9, h_m: 2.0 }, '§62 ust. 1'),
  doorSanitary: wt('wt26.openings.door-sanitary', ['Drzwi do łazienki/WC – wymiary i kierunek', 'Bathroom/WC door – size and swing'], '§74 ust. 1–2', 'error', 'high', { w_m: 0.8, h_m: 2.0 }, '§79 ust. 1–2'),
  garageDoor: wt('wt26.openings.garage-door', ['Brama garażowa – wymiary w świetle', 'Garage door – clear size'], '§100 ust. 2', 'warning', 'verify', { w_m: 2.6, h_m: 2.0 }, '§102'),
  garageSeparation: wt('wt26.fire.fire-garage-separation', ['Garaż w domu – oddzielenie REI 60 / EI 30', 'Integral garage – REI 60 / EI 30 separation'], '§287 ust. 5', 'error', 'high', { rei: 60, ei: 30 }),
  ventFlow: wt('wt26.ventilation.vent-flow-direction', ['Przepływ powietrza z pokoi do kuchni i łazienek', 'Air flows from living rooms to kitchen and wet rooms'], '§148', 'warning', 'high', {}, '§150 ust. 1–2'),
  garageDoorPractice: {
    id: 'prac.fire.garage-door-ei30', pack: 'installations-practice', title: { pl: 'Drzwi garaż–dom EI 30 samozamykające (praktyka WT2002)', en: 'Garage-to-house door EI 30 self-closing (WT2002 practice)' },
    act: 'praktyka', ref: 'practice', kind: 'practice', severity: 'info', confidence: 'medium', params: {},
  } as RuleMeta,
} satisfies Record<string, RuleMeta>;

/** Checks derived by the app on top of a pack rule (not pack rules themselves): their own thresholds, cited to the pack rule. */
const door80 = DEFAULT_OPENING_TYPES.find(o => o.id === 'DRZWI-80');
export const DERIVED = {
  /** A garage door counts as a vehicle door from this width as drawn (narrower: a pedestrian door). */
  vehicleDoorMin_mm: 2300,
  /** Plan openings are wall openings (otwór w murze); the door's clear width (światło ościeżnicy) is narrower by the
   *  frame allowance of the opening library (kernel/library.ts: structural − nominal; 'Drzwi wewnętrzne 70' = 800 → 700). */
  doorFrameAllowance_mm: door80 ? door80.structural.width_mm - door80.nominal.width_mm : 100,
};

/** Citation shown in Problems, e.g. "WT 2002 §79 ust. 1–2 (WT 2026 §74 ust. 1–2) – do weryfikacji w WT 2026 · wt26.openings.door-sanitary".
 *  The WT 2002 paragraph is the provisional number; every law citation carries the verify label. */
export function citation(r: RuleMeta, locale: 'pl' | 'en' = 'pl'): string {
  if (r.kind === 'practice') return `${locale === 'pl' ? 'Dobra praktyka' : 'Good practice'} · ${r.id}`;
  const verify = locale === 'pl' ? 'do weryfikacji w WT 2026' : 'verify in WT 2026';
  const head = r.ref02 ? `WT 2002 ${r.ref02} (${r.act} ${r.ref})` : `${r.act} ${r.ref}`;
  return `${head} – ${verify} · ${r.id}`;
}
/** Law citations are provisional (verify in WT 2026); practice rules are not. */
export const needsVerify = (r: RuleMeta) => r.kind !== 'practice';
