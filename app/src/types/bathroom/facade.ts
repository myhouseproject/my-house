// What the bathroom façade editor dispatches and offers: member command names, the fixture palette and the main
// product of a finish. Editor-only (editor.tsx, edits.ts), so it is not part of model.ts, which the boot chunk imports.
import type { FinishLoose } from './model';

/** Command names of the member types this façade dispatches to. Furniture/plumbing/lighting are ours (agent D);
 *  the cladding names are agreed with agent A in INTERFACE_REQUESTS (D-R2-06) – pending confirmation. */
export const CMD = {
  furnishing: { place: 'furnishing.place', move: 'furnishing.move', setOffset: 'furnishing.setOffset', rotate: 'furnishing.rotate', remove: 'furnishing.remove', setHeight: 'furnishing.setHeight' },
  plumbing: { add: 'plumbing.addPoint', move: 'plumbing.movePoint', set: 'plumbing.setPoint', remove: 'plumbing.removePoint', resolve: 'plumbing.resolveRequest' },
  lighting: { add: 'lighting.addPoint', move: 'lighting.movePoint', set: 'lighting.setPoint', remove: 'lighting.removePoint', resolve: 'lighting.resolveRequest', connect: 'lighting.connectSwitch' },
  cladding: { assign: 'cladding.assignProduct', setOrigin: 'cladding.setOrigin' },
} as const;

/** Bathroom fixtures offered in the façade (generic type defaults of the Furniture component's catalogue). */
export const FIXTURES: { key: string; pl: string; en: string; w: number; d: number }[] = [
  { key: 'generic:wc', pl: 'WC', en: 'WC', w: 360, d: 540 }, { key: 'generic:basin', pl: 'Umywalka', en: 'Basin', w: 600, d: 450 },
  { key: 'generic:vanity', pl: 'Szafka z umywalką', en: 'Vanity', w: 800, d: 460 }, { key: 'generic:bath', pl: 'Wanna', en: 'Bathtub', w: 1700, d: 750 },
  { key: 'generic:shower', pl: 'Brodzik', en: 'Shower tray', w: 900, d: 900 }, { key: 'generic:washer', pl: 'Pralka', en: 'Washer', w: 600, d: 600 },
  { key: 'generic:mirror', pl: 'Lustro', en: 'Mirror', w: 800, d: 30 }, { key: 'generic:towel-rail', pl: 'Grzejnik łazienkowy', en: 'Towel radiator', w: 500, d: 100 },
];

/** Main product of a finish: the first band with a product, else the first quantity line. */
export const finishProduct = (f: FinishLoose | undefined): string | undefined => f?.bands?.find(b => b.product && b.kind !== 'none')?.product ?? f?.quantities?.[0]?.product;
