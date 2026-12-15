// Generic Properties of a project part (moved from the old EditorHost PropsPanel). Used by the legacy adapter as the
// Properties slot, and by the host when nothing is selected in an editor without its own slot. Basic: what the part
// is, name, kind, folder, last change. Pro adds Technical data (id, type version, created, stored files).
import type { ReactNode } from 'react';
import type { LoadedComponent } from '../../../../core/model';
import { Banner, Button, FieldList, PropsSection, StateView } from '../../../../sdk/ui/kit';
import { useShell } from '../../../context';
import { folderPath } from '../../../common';
import { fmtDateTime } from '../../../format';
import { R } from '../../../router';

/** `past`: a past version is open (the banner says so); other read-only reasons (View mode, phone, shared copy) don't (#925). */
export function PartProps({ lc, owners, readOnly, past = readOnly, mode, selected }: { lc: LoadedComponent; owners: string[]; readOnly: boolean; past?: boolean; mode: 'basic' | 'pro'; selected: number }) {
  const { t, snap, locale, typeName, registry, L, navigate } = useShell();
  const c = lc.component;
  const m = registry.get(c.type.id)?.manifest;
  const ws = c.workspace;
  const main: [string, ReactNode][] = [
    [t('c.name'), c.name],
    [t('c.type'), typeName(c.type.id)],
    [t('c.folder'), c.folder ? folderPath(snap.current?.workspace.folders ?? [], c.folder) : t('c.noFolder')],
    [t('c.modified'), fmtDateTime(c.lifecycle.modified.at, locale)],
  ];
  const tech: [string, ReactNode][] = [
    [t('c.id'), <code key="id">{c.id}</code>],
    [t('c.version'), c.type.version],
    [t('c.created'), fmtDateTime(c.lifecycle.created.at, locale)],
    [t('ed2.props.files'), c.parts.length ? c.parts.map(p => p.path).join(', ') : '—'],
  ];
  return (
    <div className="ev2-partprops" data-testid="part-props">
      {owners.map(o => {
        const oc = snap.current?.components[o]?.component;
        return (
          <div key={o} className="ev2-pane__banner">
            <Banner tone="accent" glyph="↗" action={<Button size="sm" onClick={() => navigate(R.component(ws, o))}>{t('c.open')}</Button>}>
              {t('ed.ownedBy', { type: oc ? typeName(oc.type.id) : o, name: oc?.name ?? o })}
            </Banner>
          </div>
        );
      })}
      {past && <div className="ev2-pane__banner"><Banner tone="warning" glyph="🕑">{t('past.readOnly')}</Banner></div>}
      {selected === 0 && <StateView kind="nothing-selected" compact />}
      <PropsSection tier="main" title={m ? L(m.description) : undefined}>
        <FieldList className="ds-flist" rows={main} />
        {c.description && <p className="ev2-partprops__desc">{c.description}</p>}
        {c.lifecycle.locked && <Banner tone="warning" glyph="🔒">{c.lifecycle.locked.reason}</Banner>}
      </PropsSection>
      <PropsSection tier="technical" mode={mode}>
        <FieldList className="ds-flist" rows={tech} />
      </PropsSection>
    </div>
  );
}
