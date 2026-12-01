// The banner on a project part for decisions raised about it (spec §7: "A decision is needed → Notifications and a
// banner on the affected part"). shell/main.tsx shows it above the editor; the S2 editor host may mount it itself.
import { Banner, Button } from '../../sdk/ui/kit';
import { msg } from '../../sdk/i18n';
import type { ComponentId } from '../../core/model';
import { useShell } from '../context';
import { notifier } from './notify';
import { useNotices } from './NoticeHost';

export function PartBanner({ part }: { part: ComponentId }) {
  const { locale } = useShell();
  const { decisions } = useNotices();
  const mine = decisions.filter(d => d.part === part);
  if (!mine.length) return null;
  return (
    <div className="sh-partbanner" data-testid="part-banner">
      {mine.map(d => (
        <Banner key={d.id} tone="warning" glyph="!" action={<span className="ds-row">{d.actions.map((a, i) => (
          <Button key={i} size="sm" variant={a.primary ? 'primary' : 'secondary'} onClick={() => { a.run(); notifier.dismiss(d.id); }}>{msg(locale, a.label)}</Button>
        ))}</span>}>
          <strong>{msg(locale, d.title)}</strong> {msg(locale, d.body)}
        </Banner>
      ))}
    </div>
  );
}
