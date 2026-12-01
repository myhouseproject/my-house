// Renders the notification service (notify.ts): the single message slot (bottom centre, polite live region) and the
// page-level error banner. Mounted once by shell/main.tsx.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { I, Icon, cx } from '../../sdk/ui/kit';
import { msg } from '../../sdk/i18n';
import { useShell } from '../context';
import { messageDuration, notifier } from './notify';

export const useNotices = () => useSyncExternalStore(notifier.subscribe, notifier.get, notifier.get);

/** The single message (one at a time, replaced not stacked; spec §7). Hover or focus pauses the timer. */
export function MessageSlot() {
  const { t, locale } = useShell();
  const { message } = useNotices();
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (!message || hold) return;
    const seq = message.seq;
    const h = setTimeout(() => notifier.dismissMessage(seq), messageDuration(message));
    return () => clearTimeout(h);
  }, [message, hold]);
  return (
    <div className="sh-message-region" role="status" aria-live="polite" data-testid="notice-slot"
      onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
      {message && (
        <div key={message.seq} className={cx('sh-message', `is-${message.kind}`)} data-testid="notice-message">
          <span className="ds-grow">{msg(locale, message.text)}{message.count > 1 && <span className="sh-message__count"> {t('notice.repeat', { n: message.count })}</span>}</span>
          {message.action && (
            <button type="button" className="sh-message__action" aria-keyshortcuts={message.undo ? 'Control+Z' : undefined}
              onClick={() => { message.action!.run(); notifier.dismissMessage(message.seq); }}>{msg(locale, message.action.label)}</button>
          )}
          <button type="button" className="sh-message__x" aria-label={t('notice.dismiss')} onClick={() => notifier.dismissMessage(message.seq)}><Icon d={I.close} size={14} /></button>
        </div>
      )}
    </div>
  );
}

/** A failure that blocks the page (spec §7/§8): a human sentence, one action, the technical text under "Details". */
export function ErrorNotice() {
  const { t, locale } = useShell();
  const { error } = useNotices();
  const ref = useRef<HTMLDivElement>(null);
  if (!error) return null;
  return (
    <div ref={ref} className="sh-errbanner sh-errnotice" role="alert" data-testid="notice-error">
      <div className="sh-errnotice__row">
        <span className="ds-grow">{msg(locale, error.text)}</span>
        {error.action && <button type="button" className="sh-link" onClick={() => { error.action!.run(); notifier.dismissError(); }}>{msg(locale, error.action.label)}</button>}
        <button type="button" className="sh-message__x" aria-label={t('notice.dismiss')} onClick={() => notifier.dismissError()}><Icon d={I.close} size={14} /></button>
      </div>
      {error.details && <details><summary>{t('notice.details')}</summary><code>{error.details}</code></details>}
    </div>
  );
}
