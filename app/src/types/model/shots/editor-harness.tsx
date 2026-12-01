// Dev harness (never bundled): the real ModelEditor on the synthetic bathroom with a local command bus
// (applyCommand + recompute) – for screenshots of the desktop and phone layouts. Textures are synthetic.
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { EditorProps, Json, LoadedComponent } from '../../../sdk';
import { applyCommand, computeOutput } from '../../../sdk';
import model from '../index';
import ModelEditor from '../editor/ModelEditor';
import { syntheticTexture } from './textures';

const c = (await model.fixtures!()).cases[3];
function App() {
  const [comp, setComp] = useState<LoadedComponent>(c.component);
  const [selection, select] = useState<string[]>([]);
  const outputs = useMemo(() => Object.fromEntries(model.manifest.ports.outputs.map(o => [o.name, computeOutput(model, comp, o.name, c.inputs)])), [comp]);
  const props: EditorProps = {
    component: comp, status: undefined, inputs: c.inputs, outputs, locale: 'pl', selection, select,
    dispatch: (type: string, payload: Json) => setComp(x => ({ ...x, parts: applyCommand(model, x, type, payload) })),
    project: { components: {} } as unknown as EditorProps['project'],
    blobUrl: p => syntheticTexture(p) ?? '',
  };
  (window as unknown as { __parts: () => unknown }).__parts = () => comp.parts;
  (window as unknown as { __select: typeof select }).__select = select;
  return <ModelEditor {...props} />;
}
createRoot(document.getElementById('root')!).render(<App />);
(window as unknown as { __ready: boolean }).__ready = true;
