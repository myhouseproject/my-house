// Survey capture view for the shell's Capture ⊕ hook (sdk/capture.ts, IR-F-02). The shell passes the frozen
// CaptureProps plus the optional extras `runtime`, `registry` and `review` (plan geometry, one-change commit and the
// jump to the mapping dialog). Without the runtime the flow cannot read the plan, so it says so.
import type { CaptureProps as ShellCaptureProps } from '../../../sdk/capture';
import type { CaptureProps } from './api';
import CaptureFlow from './index';

export type HookedCaptureProps = ShellCaptureProps & {
  runtime?: CaptureProps['runtime'];
  registry?: CaptureProps['registry'];
  review?(target: string, connectorId: string): void;
};

export default function SurveyCapture(p: HookedCaptureProps) {
  if (!p.runtime) return <p style={{ padding: 16 }}>{p.locale === 'pl' ? 'Pomiar wymaga środowiska aplikacji (runtime).' : 'Capture needs the app runtime.'}</p>;
  return <CaptureFlow runtime={p.runtime} registry={p.registry} locale={p.locale} initial={{ ws: p.workspace }} onClose={p.done}
    {...(p.review ? { onReview: ({ target, connectorId }: { target: string; connectorId: string }) => p.review!(target, connectorId) } : {})} />;
}
