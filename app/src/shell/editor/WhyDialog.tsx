// "Why is this value what it is?" dialog (E06-F02-S10). Opened through `whyStore.open({ urn, field })` – editors call
// it via the host extra `explain` (EditorHost), the floor plan inspector and any WhyButton. Shows the chain of records
// (engine/why.ts) with values, provenance glyphs and sources; each link opens its owning component focused on it.
import { useSyncExternalStore } from 'react';
import { Button, Dialog, EmptyState, I } from '../../ds';
import { useShell } from '../context';
import { R } from '../router';
import { whyChain, type WhyLink } from '../../engine/why';
import { contracts } from '../../contracts/index';
import { STATUS_GLYPH, STATUS_HINT } from '../../sdk/ui/ProvenanceGlyph';

type Req = { urn: string; field?: string } | null;
let current: Req = null;
const subs = new Set<() => void>();
export const whyStore = {
  open(r: { urn: string; field?: string }) { current = r; subs.forEach(f => f()); },
  close() { current = null; subs.forEach(f => f()); },
  get: () => current,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};

export function WhyDialogHost() {
  const req = useSyncExternalStore(whyStore.subscribe, whyStore.get);
  const { snap, registry, navigate, locale } = useShell();
  if (!req || !snap.current) return null;
  const chain = whyChain({ state: snap.current, outputs: snap.outputs, registry, contracts }, req);
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const fmt = (v: WhyLink['value']) => (typeof v === 'number' ? v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 3 }) : v ?? '—');
  const open = (l: WhyLink) => { whyStore.close(); navigate(R.component(snap.current!.workspace.id, l.component, { sel: [l.urn] })); };
  return (
    <Dialog open onClose={() => whyStore.close()} width={720} title={t('Dlaczego ta wartość?', 'Why is this value what it is?')} subtitle={req.urn + (req.field ? ` · ${req.field}` : '')}>
      {!chain.length ? <EmptyState icon={I.info} compact text={t('Nie znaleziono tej wartości w wynikach obliczeń – składnik mógł nie zostać jeszcze przeliczony.', 'This value was not found in the computed outputs – the component may not be computed yet.')} /> : (
        <ol className="sh-why" aria-label={t('Łańcuch zależności', 'Dependency chain')}>
          {chain.map((l, i) => (
            <li key={i} className="sh-why__link" style={{ marginLeft: l.depth * 20 }}>
              {l.depth > 0 && <span className="sh-why__arrow" aria-hidden="true">←</span>}
              <div className="sh-why__body">
                <div><strong>{l.componentName}</strong> <span className="ds-muted">› {l.port} › {l.record}{l.field ? `.${l.field}` : ''}</span></div>
                <div className="ds-num">
                  {fmt(l.value)}{l.unit ? ` ${l.unit}` : ''}
                  {l.status && <span className="sh-why__status" title={STATUS_HINT[l.status as 'measured']?.[locale] ?? l.status}> <span aria-hidden="true">{STATUS_GLYPH[l.status as 'measured'] ?? ''}</span> {STATUS_HINT[l.status as 'measured']?.[locale] ?? l.status}</span>}
                </div>
                {l.derivation && <div className="ds-hint">= {l.derivation}</div>}
                {l.source && <div className="ds-hint">{t('Źródło', 'Source')}: <code>{l.source}</code></div>}
              </div>
              <Button size="sm" variant="ghost" icon={I.chevronRight} onClick={() => open(l)}>{t('Otwórz', 'Open')}</Button>
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
