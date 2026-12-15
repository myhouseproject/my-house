// Share dialog (feature 9): a link that carries a copy of this workspace, optionally view-only, with the sender's
// name. Nothing is uploaded; long links offer the file instead. Lazy.
import { useState } from 'react';
import { Banner, Button, Checkbox, Dialog, I, Input, useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { bundleFileName } from '../overlays';
import { parseBundle } from '../../store/bundle';
import { LONG_LINK, shareBundle, shareLink } from './share';

export default function ShareDialog({ ws, onClose }: { ws: string; onClose(): void }) {
  const { t, runtime } = useShell();
  const toast = useToast();
  const [readOnly, setReadOnly] = useState(true);
  const [from, setFrom] = useState('');
  const [link, setLink] = useState('');
  const [dropped, setDropped] = useState(0);
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const all = parseBundle(await (await runtime.exportBundle({ workspace: ws })).text());   // this workspace only (#857)
      const r = shareBundle(all, ws, { readOnly, ...(from.trim() ? { from: from.trim() } : {}), at: new Date().toISOString() });
      setDropped(r.dropped); setFile(JSON.stringify(r.bundle));
      setLink(await shareLink(location.href.replace(/#.*$/, ''), r.bundle));
    } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); }
    setBusy(false);
  };
  /** The same copy as a .myhouse.json file (for links too long for a chat app). */
  const download = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([file], { type: 'application/json' }));
    a.download = bundleFileName(runtime.getSnapshot().current?.workspace.name); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast({ text: t('slink.copied') }); } catch { toast({ text: t('slink.copyFailed'), tone: 'danger' }); } };
  return (
    <Dialog open onClose={onClose} width={480} title={t('slink.title')} closeLabel={t('c.close')}
      footer={<><span className="ds-grow" /><Button onClick={onClose}>{t('c.close')}</Button>{link ? <Button variant="primary" icon={I.link} onClick={() => void copy()} data-testid="share-copy">{t('slink.copy')}</Button> : <Button variant="primary" loading={busy} onClick={() => void make()} data-testid="share-make">{t('slink.make')}</Button>}</>}>
      <p className="ds-hint">{t('slink.lead')}</p>
      <Checkbox label={t('slink.readOnly')} checked={readOnly} onChange={v => { setReadOnly(v); setLink(''); }} />
      <Input label={t('slink.from')} value={from} onChange={e => { setFrom(e.target.value); setLink(''); }} maxLength={60} />
      {link && <>
        <Input label={t('slink.link')} value={link} readOnly onFocus={e => e.currentTarget.select()} data-testid="share-link" />
        <p className="ds-hint">{t('slink.size', { kb: Math.round(link.length / 1024) })}</p>
        {dropped > 0 && <Banner tone="accent" glyph="ℹ">{t('slink.dropped', { n: dropped })}</Banner>}
        {link.length > LONG_LINK && <Banner tone="warning" glyph="⚠" action={<Button size="sm" icon={I.download} onClick={download}>{t('slink.file')}</Button>}>{t('slink.long')}</Banner>}
      </>}
    </Dialog>
  );
}
