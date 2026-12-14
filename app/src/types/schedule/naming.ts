// The schedule item's name follows its template (backlog OUT-SCHED-009, usability round 8b): an item still called by a
// default name ("Schedule", "Room schedule 2", a template title) is renamed with the template; a name the user typed
// is never touched. Editor only (kept out of the boot chunk).
import { TEMPLATE_DEFS } from './compute';
import type { Template } from './model';

/** Names the app gives a schedule: the type name, every template's title (English and the older Polish ones). */
const DEFAULT_NAMES = new Set<string>([
  'Schedule', 'Zestawienie', 'Zestawienie pomieszczeń', 'Room schedule',
  ...Object.values(TEMPLATE_DEFS).flatMap(t => [t.title.en, t.title.pl]),
]);

/** The new item name when the template changes, or null when the name is the user's own (or already right). A
 *  numbered default keeps its number: "Room schedule 2" → "Door schedule 2". */
export function nameForTemplate(name: string, template: Template): string | null {
  const m = name.trim().match(/^(.*?)(?:\s+(\d+))?$/);
  const base = m?.[1] ?? name, n = m?.[2];
  if (!DEFAULT_NAMES.has(base) && !DEFAULT_NAMES.has(name.trim())) return null;
  const next = `${TEMPLATE_DEFS[template].title.en}${DEFAULT_NAMES.has(base) && n ? ` ${n}` : ''}`;
  return next === name ? null : next;
}
