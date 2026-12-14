// "New workspace" (owner request 2026-12-10, Fabric / Power BI style): a name and an optional description create an
// EMPTY workspace and open its page, where "New item" adds the plot, floor plans, the 3D model and the rest one by one.
// Owner decision 2026-12-14 (#749): no intermediate step – the workspace is a sandbox and the user decides its
// structure. The optional task flows (ready sets of empty items) are on Home, next to New workspace (#750).
import { useState } from 'react';
import { Button, Dialog, Input } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import { notify } from '../notify/notify';

export function NewWorkspaceDialog({ onClose }: { onClose(): void }) {
  const { t, runtime, navigate } = useShell();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const ws = await runtime.createWorkspace({ name: name.trim(), kind: 'house', description: desc.trim() || undefined });
      onClose();
      navigate(R.ws(ws));
    } catch (e) { notify({ kind: 'error', text: t('nws.failed'), details: String((e as Error)?.message ?? e) }); setBusy(false); }
  };
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={t('nws.title')} closeLabel={t('c.close')}
      footer={<><Button disabled={busy} onClick={onClose}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void create()} data-testid="nws-create">{t('nws.create')}</Button></>}>
      <form className="sh-details" onSubmit={e => { e.preventDefault(); void create(); }}>
        <p className="ds-hint" style={{ margin: 0 }}>{t('nws.lead')}</p>
        <Input label={t('nws.name')} value={name} placeholder={t('nws.namePh')} onChange={e => setName(e.target.value)} data-autofocus data-testid="nws-name" />
        <Input label={t('nws.desc')} value={desc} onChange={e => setDesc(e.target.value)} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
