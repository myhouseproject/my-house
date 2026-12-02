// Phone bottom navigation (spec §11, E27-F01-S01): exactly four labelled destinations – Project · Measure ·
// 3D walkthrough · Comments. Links (real hrefs), 56 px high, the current one marked with aria-current="page".
import { Icon, cx } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R, href } from '../router';
import type { StringKey } from '../i18n';
import { PHONE_NAV, RPh, navKey, type PhoneNavKey } from './routes';

/** Icons drawn as in Phone.dc.html (24 × 24, stroke). */
export const PH_ICON: Record<PhoneNavKey, string> = {
  project: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  measure: 'M3 17L17 3l4 4L7 21H3zM12 8l2 2M9 11l1 1M15 5l2 2',
  walk: 'M12 3.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM10 21l2-6-3-2 1-5 4 1 3 3M14 15l2 6',
  comments: 'M4 5h16v11H9l-5 4z',
};

export function PhoneNav() {
  const { t, route, snap } = useShell();
  const typeOf = (id: string) => snap.current?.components[id]?.component.type.id;
  const active = navKey(route, typeOf);
  const ws = snap.current?.workspace.id;
  const to: Record<PhoneNavKey, string> = {
    project: href(ws ? R.ws(ws) : R.projects()),
    measure: href(R.capture()),
    walk: href(RPh.walk()),
    comments: href(RPh.comments()),
  };
  return (
    <nav className="sh-pnav" aria-label={t('ph.nav')} data-testid="phone-nav">
      {PHONE_NAV.map(k => (
        <a key={k} href={to[k]} className={cx('sh-pnav__item', active === k && 'is-active')} aria-current={active === k ? 'page' : undefined} data-testid={`phone-nav-${k}`}>
          <Icon d={PH_ICON[k]} size={22} />
          <span>{t(`ph.nav.${k}` as StringKey)}</span>
        </a>
      ))}
    </nav>
  );
}
