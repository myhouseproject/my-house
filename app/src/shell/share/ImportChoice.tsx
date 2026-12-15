// #857: a .myhouse.json with several workspaces (a full backup) asks which to import – one of them, or all – and
// never imports or opens the others on its own. A file with one workspace imports straight away.
import { useState } from 'react';
import { Button, Dialog, Select } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { bundleWorkspaces, parseBundle } from '../../store/bundle';
import { parseYaml } from '../../store/yaml';

const ALL = '*';

export function useBundleImport(onDone: (workspaces: string[]) => void, onError: (e: unknown) => void) {
  const { t, runtime } = useShell();
  const [ask, setAsk] = useState<{ file: File; list: { id: string; name: string }[] } | null>(null);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (file: File, workspaces?: string[]) => {
    setBusy(true);
    try { const r = await runtime.importBundle(file, workspaces ? { workspaces } : {}); setAsk(null); onDone(r.workspaces); }
    catch (e) { onError(e); }
    finally { setBusy(false); }
  };
  const start = async (file: File) => {
    let list: { id: string; name: string }[];
    try {
      const b = parseBundle(await file.text());
      list = bundleWorkspaces(b).map(id => ({ id, name: String((parseYaml(b.files[`workspaces/${id}/workspace.yaml`] ?? '') as { name?: string } | null)?.name ?? id) }));
    } catch (e) { onError(e); return; }
    if (list.length <= 1) { await run(file); return; }
    setPick(list[0].id); setAsk({ file, list });
  };
  const dialog = ask && (
    <Dialog open onClose={() => setAsk(null)} title={t('imp2.title', { n: ask.list.length })} closeLabel={t('c.close')}
      footer={<><span className="ds-grow" /><Button onClick={() => setAsk(null)}>{t('c.cancel')}</Button>
        <Button variant="primary" loading={busy} data-testid="import-pick" onClick={() => void run(ask.file, pick === ALL ? undefined : [pick])}>{t('imp2.import')}</Button></>}>
      <p className="ds-hint">{t('imp2.lead')}</p>
      <Select label={t('imp2.which')} value={pick} onChange={setPick}
        options={[...ask.list.map(w => ({ value: w.id, label: w.name })), { value: ALL, label: t('imp2.all', { n: ask.list.length }) }]} />
    </Dialog>
  );
  return { start, dialog };
}
