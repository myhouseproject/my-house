// "Dlaczego ta wartość?" (E06-F02-S10) – a small inline button editors put next to any number (inspector rows,
// schedule cells, cost lines). It calls the host's `explain(urn, field)` (sdk/host.ts); hidden when the host has none.
export function WhyButton({ explain, urn, field, locale = 'en', label }: { explain?: (urn: string, field?: string) => void; urn: string; field?: string; locale?: 'pl' | 'en'; label?: string }) {
  if (!explain) return null;
  const text = label ?? (locale === 'pl' ? 'Dlaczego ta wartość?' : 'Why is this value what it is?');
  return (
    <button type="button" className="mh-why" title={text} aria-label={text} onClick={e => { e.stopPropagation(); explain(urn, field); }}>
      <span aria-hidden="true">?</span>
    </button>
  );
}
