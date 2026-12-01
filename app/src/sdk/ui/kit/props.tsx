// Properties pane tiers (ux-v2 spec §5, plan S2 – added by S2 next to the kit). An editor's Properties slot is built
// from three tiers:
//   <PropsSection tier="main">       ≤ 6 fields, always visible (conformance counts the fields in Basic)
//   <PropsSection tier="more" kind="room">   "More settings ▾" – closed by default, open state remembered per kind
//   <PropsSection tier="technical" mode={ctx.mode}>   "Technical data" – Pro only, shown expanded
// Fields inside are kit Field / NumberField / Select / Checkbox / FieldList. A read-only fact block or an inline
// RemarkCard may follow the main tier.
import { useState, type ReactNode } from 'react';
import { cx } from './components';
import { Disclosure } from './form';
import { kitStrings } from './strings';

const KEY = 'myhouse.kit.more.';
const remembered = (kind: string | undefined): boolean => {
  if (!kind || typeof localStorage === 'undefined') return false;
  try { return localStorage.getItem(KEY + kind) === '1'; } catch { return false; }
};
const remember = (kind: string | undefined, open: boolean) => {
  if (!kind || typeof localStorage === 'undefined') return;
  try { localStorage.setItem(KEY + kind, open ? '1' : '0'); } catch { /* quota */ }
};

export interface PropsSectionProps {
  tier: 'main' | 'more' | 'technical';
  children: ReactNode;
  /** Optional heading (main tier: e.g. a group name; technical: defaults to "Technical data"). */
  title?: ReactNode;
  /** 'more': element kind whose open state is remembered ("room", "window"). */
  kind?: string;
  /** 'more': a field under the disclosure holds a non-default value → dot on the disclosure (spec §5 rule 2). */
  marked?: boolean;
  /** 'technical': rendered only in Pro. */
  mode?: 'basic' | 'pro';
  className?: string;
}

export function PropsSection({ tier, children, title, kind, marked, mode = 'basic', className }: PropsSectionProps) {
  const S = kitStrings();
  const [open, setOpen] = useState(() => remembered(kind));
  if (tier === 'technical') {
    if (mode !== 'pro') return null;
    return (
      <section className={cx('ds-props', 'ds-props--technical', className)} data-props-tier="technical">
        <h3 className="ds-props__title">{title ?? S.technicalData}</h3>
        {children}
      </section>
    );
  }
  if (tier === 'more') {
    return (
      <section className={cx('ds-props', 'ds-props--more', className)} data-props-tier="more">
        <Disclosure label={title ?? S.moreSettings} open={open} marked={marked} onToggle={v => { setOpen(v); remember(kind, v); }}>
          <div className="ds-props__fields">{children}</div>
        </Disclosure>
      </section>
    );
  }
  return (
    <section className={cx('ds-props', 'ds-props--main', className)} data-props-tier="main">
      {title && <h3 className="ds-props__title">{title}</h3>}
      <div className="ds-props__fields">{children}</div>
    </section>
  );
}
