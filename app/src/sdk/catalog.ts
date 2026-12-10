// Built-in component types. The ONLY place in the app that imports types/* (besides tests); the shell and the
// engine reach types through the registry. `scripts/new-type.ts` inserts new types at the @scaffold markers.
import type { ComponentTypePlugin } from './types';
import { createRegistry } from './define';
import documents from '../types/documents';
import survey from '../types/survey';
import underlay from '../types/underlay';
import photos from '../types/photos';
import floorplan from '../types/floorplan';
import model from '../types/model';
import section from '../types/section';
import room from '../types/room';
import cladding from '../types/cladding';
import furnishing from '../types/furnishing';
import kitchen from '../types/kitchen';
import bathroom from '../types/bathroom';
import lighting from '../types/lighting';
import plumbing from '../types/plumbing';
import site, { garden, map, surroundings, terrain } from '../types/site';
import schedule from '../types/schedule';
import costs from '../types/costs';
import sheet from '../types/sheet';
import decision from '../types/decision';
import render from '../types/render';
import assistant from '../types/assistant';
import library from '../types/library';
// @scaffold:imports

/** Catalogue order (Create hub, Browse): sources → building → interiors → services → site → money → deliverables. */
export const BUILTIN_TYPES: ComponentTypePlugin[] = [
  documents, survey, underlay, photos,
  floorplan, model, section,
  room, cladding, furnishing, kitchen, bathroom,
  lighting, plumbing,
  site, map, terrain, surroundings, garden,
  costs,
  schedule, sheet, decision, render,
  assistant, library,
  // @scaffold:plugins
];

/** A registry with every built-in type registered. */
export function createBuiltinRegistry() {
  return createRegistry(BUILTIN_TYPES);
}
