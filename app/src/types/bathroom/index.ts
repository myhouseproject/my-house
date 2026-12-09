// Bathroom design (E21-F01): composite façade over Furniture, Plumbing, Lighting and Cladding scoped to one room –
// owns no data, dispatches edits to the members – plus the "Bathroom fit-out" template that creates and wires
// the member components in one changeset (`templates` below, for the shell).
import type { ComponentTypePlugin } from '../../sdk';
import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { checks, outputs } from './compute';
import { BathroomPart, ICON, PART, TYPE_ID, emptyPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: TYPE_ID, version: '2.1.0',
    name: { pl: 'Łazienka', en: 'Bathroom' },
    description: { pl: 'Jedno okno dla łazienki: wyposażenie, wod-kan, elektryka i okładziny jednego pomieszczenia we wspólnej wstążce; dane zostają w składnikach zestawu.', en: 'One window for a bathroom: fixtures, plumbing, electrics and cladding of one room in one ribbon; everything is kept in the parts it belongs to.' },
    category: 'interiors', icon: ICON,
    ports: {
      inputs: [
        input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenie', en: 'Room' }, { filter: 'elements' }),
        input('level', 'Geometry.Level', '0..1', { pl: 'Rzut kondygnacji', en: 'Floor plan level' }),
        input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }, { filter: 'elements' }),
        input('placements', 'PlacementSet', '0..1', { pl: 'Wyposażenie', en: 'Fixtures' }),
        input('points', 'ServicePointSet', '0..n', { pl: 'Punkty instalacji', en: 'Service points' }),
        input('requests', 'ServicePointSet', '0..1', { pl: 'Zapotrzebowanie', en: 'Requests' }),
        input('layout', 'FinishLayout', '0..1', { pl: 'Układ okładzin', en: 'Finish layout' }),
      ],
      outputs: [
        output('summary', 'Table', { pl: 'Stan łazienki', en: 'Bathroom status' }),
        output('view', 'Drawing2D', { pl: 'Rzut łazienki', en: 'Bathroom plan' }),
        output('checks', 'Table', { pl: 'Kontrole', en: 'Checks' }),
      ],
    },
    suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }, { port: 'placements', fromType: 'myhouse.furnishing', fromPort: 'placements' }, { port: 'points', fromType: 'myhouse.plumbing', fromPort: 'points' }, { port: 'layout', fromType: 'myhouse.cladding', fromPort: 'layout' }],
    capabilities: ['editor2d'], maturity: 'basic',
  },
  definition: { parts: { [PART]: definePart(BathroomPart, 1) }, create: () => ({ [PART]: emptyPart() }) },
  outputs, commands, checks,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

/** Templates this type contributes (requested in INTERFACE_REQUESTS D-R2-05: the shell lists them under
 *  "Start from" / Create → Templates and runs plan.commands through runtime.transact). */
export const templates = [{
  id: 'bathroom-fit-out',
  title: { pl: 'Łazienka – wykończenie', en: 'Bathroom fit-out' },
  lead: { pl: 'Karta pomieszczenia, okładziny, wyposażenie, wod-kan, elektryka i okno łazienki – połączone.', en: 'Room sheet, cladding, fixtures, plumbing, electrics and the bathroom window – wired.' },
  // loaded on demand: the plan is only needed when the template runs (boot bundle)
  plan: async (...a: Parameters<typeof import('./template').planBathroomFitOut>) => (await import('./template')).planBathroomFitOut(...a),
}];
(plugin as ComponentTypePlugin & { templates?: typeof templates }).templates = templates;

export default plugin;
