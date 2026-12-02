// Notifications (spec §3.1 item 5, §7): a top-bar button with a count badge and a non-modal panel listing what
// needs a decision – notices raised through notify({ kind: 'decision' }) and project parts that are "To review".
// Cross-user notifications need server support and are out of scope (plan S1b).
import { useEffect, useId, useRef, useState } from 'react';
import { Button, I, Icon, cx } from '../../sdk/ui/kit';
import { msg } from '../../sdk/i18n';
import { useShell } from '../context';
import { R } from '../router';
import { partState } from '../parts';
import { notifier, type Decision } from './notify';
import { useNotices } from './NoticeHost';

interface Item { id: string; title: string; body: string; actions: { label: string; run(): void; primary?: boolean }[] }

/** Start of this session: parts the user created since then are not announced (m-l, wave-2 acceptance). */
const SESSION_START = new Date().toISOString();

/** Decisions plus the derived "To review" parts of the open project. No notice for what the user just did: the part
 *  open in the editor shows its own state, and a part created in this session is not "news" to its author. */
export function useNotificationItems(): Item[] {
  const { t, locale, snap, navigate, route } = useShell();
  const openPart = route.page === 'component' ? route.id : undefined;
  const { decisions } = useNotices();
  const fromStore = decisions.map((d: Decision): Item => ({
    id: d.id, title: msg(locale, d.title), body: msg(locale, d.body),
    actions: d.actions.map(a => ({ label: msg(locale, a.label), primary: a.primary, run: () => { a.run(); notifier.dismiss(d.id); } })),
  }));
  const cur = snap.current;
  const review: Item[] = cur ? Object.values(cur.components)
    .filter(lc => !lc.component.lifecycle.deleted && lc.component.id !== openPart && !((lc.component.lifecycle.created?.at ?? '') >= SESSION_START) && partState(snap.statuses[lc.component.id], snap.problems, lc.component.id).state === 'to-review')
    .map(lc => ({
      id: `review:${lc.component.id}`, title: t('notif.reviewTitle', { part: lc.component.name }), body: t('notif.reviewBody'),
      actions: [{ label: t('notif.open'), primary: true, run: () => navigate(R.component(cur.workspace.id, lc.component.id)) }],
    })) : [];
  return [...fromStore, ...review];
}

export function NotificationsMenu({ compact }: { compact?: boolean }) {
  const { t } = useShell();
  const items = useNotificationItems();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const n = items.length;
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('button, [tabindex="-1"]')?.focus();
    const out = (e: MouseEvent) => { if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('mousedown', out); return () => removeEventListener('mousedown', out);
  }, [open]);
  const close = () => { setOpen(false); btn.current?.focus(); };
  const label = n ? t('notif.labelCount', { n }) : t('notif.label');
  return (
    <div className="sh-notif">
      <button ref={btn} type="button" className={cx('sh-topbtn', compact && 'is-icon')} aria-expanded={open} aria-controls={id} aria-haspopup="dialog"
        aria-label={compact ? label : undefined} data-testid="top-notifications" onClick={() => setOpen(o => !o)}>
        <Icon d={I.bell} size={16} />{!compact && <span>{t('notif.label')}</span>}
        {n > 0 && <span className="sh-topbtn__badge" aria-hidden={compact ? true : undefined}>{n}<span className="sh-sr">{' ' + t('notif.unread')}</span></span>}
      </button>
      {open && (
        <div ref={panel} id={id} className="sh-notif__panel" role="dialog" aria-label={t('notif.label')} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
          <h2 className="sh-notif__title" tabIndex={-1}>{t('notif.label')}</h2>
          {!n && <p className="sh-notif__empty">{t('notif.none')}</p>}
          <ul className="sh-notif__list">
            {items.map(it => (
              <li key={it.id} className="sh-notif__item" data-notice={it.id}>
                <p className="sh-strong">{it.title}</p>
                <p className="sh-notif__body">{it.body}</p>
                <div className="ds-row">
                  {it.actions.map((a, i) => <Button key={i} size="sm" variant={a.primary ? 'primary' : 'secondary'} onClick={() => { a.run(); setOpen(false); }}>{a.label}</Button>)}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
