import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import './ds/tokens.css';
import './ds/ds.css';
import site from './types/site';
import { PLAN, SAMPLE, siteComponent } from './types/site/fixtures';
import { applyCommand, computeAll } from './sdk';
import { createExternalSources } from './external';
import { installExternalSources } from './contracts/external';
import SiteEditor from './types/site/editor';
import { SourcesPage } from './shell/sources';

const svc = createExternalSources({ storage: null, fetchImpl: async () => { throw new TypeError('offline'); } });
installExternalSources(svc);
function App() {
  const [c, setC] = useState(siteComponent(site, 'site', SAMPLE));
  const inputs = { plan: [{ connectorId: 'c-plan', payload: PLAN }] };
  if (location.hash === '#/sources') return <SourcesPage />;
  return <SiteEditor component={c} status={undefined} inputs={inputs as never} outputs={computeAll(site, c, inputs)} locale="pl"
    dispatch={(type, payload) => { try { setC(x => ({ ...x, parts: applyCommand(site, x, type, payload) })); } catch (e) { alert((e as Error).message); } }}
    selection={[]} select={() => {}} project={{} as never} blobUrl={p => p} />;
}
createRoot(document.getElementById('root')!).render(<App />);
