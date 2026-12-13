// "New workspace" (owner request 2026-12-10, Fabric / Power BI style): a name and an optional description create an
// EMPTY workspace and open its page, where "New item" adds the plot, floor plans, the 3D model and the rest one by one.
// The ready-made starts (New house from scratch, …) stay on Home.
// Workflows (2026-12-12): the dialog asks what the workspace is for. The choice is an entry preset – a few ready-made
// items for some (shell/workflows.ts) and which kinds New item offers first – never a different model.
import { useState } from 'react';
import { Button, Dialog, Input } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import { notify } from '../notify/notify';
import { WORKFLOWS, WORKFLOW_KEY, type WorkflowId } from '../workflows';
import { planTemplate } from '../templates';

export function NewWorkspaceDialog({ onClose }: { onClose(): void }) {
  const { t, runtime, navigate, registry, locale } = useShell();
  const [flow, setFlow] = useState<WorkflowId>('house');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const ws = await runtime.createWorkspace({ name: name.trim(), kind: 'house', description: desc.trim() || undefined });
      const wf = WORKFLOWS.find(w => w.id === flow)!;
      let focus: string | undefined;
      if (wf.id !== 'house') {
        if (runtime.getSnapshot().current?.workspace.id !== ws) await runtime.openWorkspace(ws);
        const cur = runtime.getSnapshot().current!;
        const settings = { ...(cur.workspace.settings ?? {}), [WORKFLOW_KEY]: wf.id };
        // the template writes the starting point over these settings, so it starts from them (the workflow is kept)
        const state = { ...cur, workspace: { ...cur.workspace, settings } };
        const plan = wf.template ? planTemplate(wf.template, state, registry, locale) : null;
        runtime.transact(t(`nws.flow.${wf.id}` as never), [{ type: 'core.updateWorkspace', target: `${ws}/`, payload: { patch: { settings } } }, ...(plan?.commands ?? [])] as never);
        focus = plan?.focus;
      }
      onClose();
      navigate(focus ? R.component(ws, focus) : R.ws(ws));
    } catch (e) { notify({ kind: 'error', text: t('nws.failed'), details: String((e as Error)?.message ?? e) }); setBusy(false); }
  };
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={t('nws.title')} closeLabel={t('c.close')}
      footer={<><Button disabled={busy} onClick={onClose}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void create()} data-testid="nws-create">{t('nws.create')}</Button></>}>
      <form className="sh-details" onSubmit={e => { e.preventDefault(); void create(); }}>
        <p className="ds-hint" style={{ margin: 0 }}>{t('nws.lead')}</p>
        <Input label={t('nws.name')} value={name} placeholder={t('nws.namePh')} onChange={e => setName(e.target.value)} data-autofocus data-testid="nws-name" />
        <Input label={t('nws.desc')} value={desc} onChange={e => setDesc(e.target.value)} />
        <fieldset className="sh-nws-flows" data-testid="nws-flows">
          <legend className="ds-label">{t('nws.flows')}</legend>
          {WORKFLOWS.map(w => <label key={w.id} className="sh-nws-flow">
            <input type="radio" name="nws-flow" value={w.id} checked={flow === w.id} onChange={() => setFlow(w.id)} data-testid={`nws-flow-${w.id}`} />
            <span><strong>{t(`nws.flow.${w.id}` as never)}</strong><span className="ds-hint">{t(`nws.flow.${w.id}.lead` as never)}</span></span>
          </label>)}
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
