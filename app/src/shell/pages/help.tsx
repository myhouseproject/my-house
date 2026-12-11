// Help (usability round 1, 2026-12-11): the page was a placeholder, and first-time testers who looked for help found
// nothing. It now says how the screen is organised (the one navigation rule), how to find anything, and where the
// common jobs live. Plain words, no jargon; the full keyboard list stays in the drawing's View options.
import { I, Icon } from '../../sdk/ui/kit';
import { useShell } from '../context';
import type { StringKey } from '../i18n';

const LAYOUT: [string, StringKey, StringKey][] = [
  [I.list, 'help2.leftTitle', 'help2.leftText'],
  [I.edit, 'help2.topTitle', 'help2.topText'],
  [I.settings, 'help2.rightTitle', 'help2.rightText'],
  [I.search, 'help2.searchTitle', 'help2.searchText'],
];
const JOBS: [StringKey, StringKey][] = [
  ['help2.job3d', 'help2.job3dHow'], ['help2.jobRoom', 'help2.jobRoomHow'], ['help2.jobSize', 'help2.jobSizeHow'],
  ['help2.jobFurniture', 'help2.jobFurnitureHow'], ['help2.jobTiles', 'help2.jobTilesHow'], ['help2.jobPrint', 'help2.jobPrintHow'],
  ['help2.jobArea', 'help2.jobAreaHow'], ['help2.jobUndo', 'help2.jobUndoHow'],
];

export default function HelpPage() {
  const { t } = useShell();
  return (
    <div className="sh-page" data-testid="help-page">
      <header className="sh-pagehead"><h1 className="ds-h1">{t('shell.help')}</h1></header>
      <section className="ds-card sh-section">
        <h2 className="ds-h3">{t('help2.layoutTitle')}</h2>
        <ul className="sh-help__list">
          {LAYOUT.map(([icon, title, text]) => (
            <li key={title}><span className="sh-help__icon" aria-hidden="true"><Icon d={icon} size={18} /></span><div><strong>{t(title)}</strong><p className="ds-hint">{t(text)}</p></div></li>
          ))}
        </ul>
      </section>
      <section className="ds-card sh-section">
        <h2 className="ds-h3">{t('help2.jobsTitle')}</h2>
        <dl className="sh-help__jobs">
          {JOBS.map(([q, a]) => <div key={q}><dt>{t(q)}</dt><dd>{t(a)}</dd></div>)}
        </dl>
      </section>
      <section className="ds-card sh-section">
        <h2 className="ds-h3">{t('help2.keysTitle')}</h2>
        <p className="ds-hint">{t('help.lead')}</p>
      </section>
    </div>
  );
}
