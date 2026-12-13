// Render (Wizualizacja) – R2 real type: still images from the saved cameras of a Scene3D (building model), desktop
// lighting tier, chosen resolution, option per group; downloadable PNG; one shot published as Image@1.
import { definePart, definePlugin, input, output, NotesPart } from '../../sdk';
import { bodies, commands } from './commands';
import { outputs } from './compute';
import { ICON, NOTES, RENDER, RenderPart, emptyRender } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.render', version: '1.0.0',
    name: { pl: 'Wizualizacja', en: 'Render' },
    description: { pl: 'Zdjęciowe ujęcia sceny 3D z zapisanych kamer: rozdzielczość, wariant wykończenia, obraz PNG do pobrania i do tablic.', en: 'Photo-like stills of the 3D scene from saved cameras: resolution, finish option, PNG image to download and for boards.' },
    category: 'deliverables', icon: ICON,
    ports: {
      inputs: [input('scene', 'Scene3D', '1..n', { pl: 'Sceny 3D', en: '3D scenes' })],
      outputs: [output('image', 'Image', { pl: 'Obraz', en: 'Image' }, 'job')],
    },
    suggestedSources: [{ port: 'scene', fromType: 'myhouse.model', fromPort: 'scene' }],
    capabilities: ['editor3d', 'export'], maturity: 'preview',
  },
  definition: {
    parts: { [RENDER]: definePart(RenderPart), [NOTES]: definePart(NotesPart) },
    create: () => ({ [RENDER]: emptyRender(), [NOTES]: { notes: '' } }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts)
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the shell bundle
});

export default plugin;
