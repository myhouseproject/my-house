// Host side of `hostExtras(props).decide` (ux-v2 §7, S4c – additive): an editor raises a decision about its own part
// ("This sheet changed together with the floor plan … Show what changed · Reviewed"). It goes to the notification
// service as a `decision` notice tagged with the part, so it shows in Notifications and as the part's banner
// (PartBanner). Ids are scoped by part; raising the same text again does not re-order or re-render anything.
import type { ComponentId } from '../../../core/model';
import type { PartDecision } from '../../../sdk/host';
import { msg, type Text } from '../../../sdk/i18n';
import type { Notifier } from '../../notify/notify';

export const partDecisionId = (part: ComponentId, id: string) => `part:${part}:${id}`;

export function decidePart(n: Pick<Notifier, 'notify' | 'dismiss' | 'get'>, part: ComponentId, d: PartDecision | { id: string; dismiss: true }): void {
  const id = partDecisionId(part, d.id);
  if ('dismiss' in d) { n.dismiss(id); return; }
  const open = n.get().decisions.find(x => x.id === id);
  const same = (a: Text, b: Text) => msg('en', a) === msg('en', b);
  if (open && same(open.title, d.title) && same(open.body, d.body) && open.actions.length === d.actions.length) {
    // same notice: keep it in place, but run the latest handlers
    open.actions.forEach((a, i) => { a.run = d.actions[i].run; });
    return;
  }
  n.notify({ kind: 'decision', id, part, title: d.title, body: d.body, actions: d.actions.map(a => ({ label: a.label, run: a.run, ...(a.primary ? { primary: true } : {}) })) });
}
