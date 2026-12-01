// Friendly editor for 'planned' types: what the type will do, its ports, and free notes the owner can keep.
import { useState } from 'react';
import type { ComponentTypeManifest, EditorProps, Localized } from '../types';
import { Icon } from './Icon';
import { L } from './i18n';

export function plannedEditorFor(manifest: ComponentTypeManifest, coming?: Localized) {
  const short = manifest.id.split('.').slice(1).join('.');
  function PlannedEditor({ component, locale, dispatch }: EditorProps) {
    const t = L(locale);
    const notesPart = component.parts['notes.yaml'] as { notes?: string } | undefined;
    const [notes, setNotes] = useState(notesPart?.notes ?? '');
    const canNote = notesPart !== undefined;
    return (
      <div className="page"><section className="card planned-card">
        <div className="row-head"><span className="ticon lg"><Icon d={manifest.icon} size={28} /></span>
          <div className="grow"><h2>{manifest.name[locale]}</h2>
            <span className="meta">{t('W przygotowaniu', 'Planned')}{coming ? ` · ${coming[locale]}` : ''}</span></div></div>
        <p>{manifest.description[locale]}</p>
        <p className="muted">{t(
          'Element już istnieje w projekcie: ma nazwę, powiązania i ustawienia. Gdy edytor powstanie, element otworzy się w nim bez przenoszenia danych.',
          'The component already exists in the project with its name, connections and settings. When the editor ships it opens there without moving data.')}</p>
        {(manifest.ports.inputs.length > 0 || manifest.ports.outputs.length > 0) && (
          <table className="items"><thead><tr><th>{t('Port', 'Port')}</th><th>{t('Kierunek', 'Direction')}</th><th>{t('Kontrakt', 'Contract')}</th></tr></thead>
            <tbody>
              {manifest.ports.inputs.map(p => <tr key={'i' + p.name}><td>{p.label[locale]}</td><td>{t('wejście', 'input')} {p.cardinality}</td><td className="meta">{p.contract}</td></tr>)}
              {manifest.ports.outputs.map(p => <tr key={'o' + p.name}><td>{p.label[locale]}</td><td>{t('wyjście', 'output')}</td><td className="meta">{p.contract}</td></tr>)}
            </tbody></table>)}
        {canNote && (
          <form onSubmit={e => { e.preventDefault(); dispatch(`${short}.setNotes`, { notes }); }}>
            <label className="caps" htmlFor="planned-notes">{t('Notatki', 'Notes')}</label>
            <textarea id="planned-notes" rows={5} value={notes} onChange={e => setNotes(e.target.value)}
              placeholder={t('Co ma tu powstać? Wymiary, produkty, decyzje…', 'What should this become? Sizes, products, decisions…')} />
            <button className="btn">{t('Zapisz notatki', 'Save notes')}</button>
          </form>)}
      </section></div>);
  }
  return PlannedEditor;
}
