// Editor for 'planned' types (ux-v2 S6e stubs: assistant, costs, decision, garden): an honest empty state – what the
// part will do and that it opens in the real editor without moving data – plus free notes the owner can keep. Shown
// only for parts that already exist; planned types are not offered in "New part". The host shows its own fallback for
// planned parts, so this view has no chrome of its own (it renders in tests, conformance and type previews).
import { useState } from 'react';
import type { ComponentTypeManifest, EditorProps, Localized } from '../types';
import { Button, StateView, TextArea } from './kit';

export function plannedEditorFor(manifest: ComponentTypeManifest, coming?: Localized) {
  const short = manifest.id.split('.').slice(1).join('.');
  function PlannedEditor({ component, dispatch }: EditorProps) {
    const notesPart = component.parts['notes.yaml'] as { notes?: string } | undefined;
    const [notes, setNotes] = useState(notesPart?.notes ?? '');
    const canNote = notesPart !== undefined;
    const name = manifest.name.en, when = coming?.en;
    const save = () => dispatch(`${short}.setNotes`, { notes });
    return (
      <div className="planned-part" data-canvas-focus tabIndex={-1} aria-label={name}>
        <StateView kind="empty" icon={manifest.icon} title={`${name} – coming later`}
          text={`${manifest.description.en} The part already exists in the project with its name and settings; when its editor ships it opens there without moving any data.${when ? ` Planned: ${when}.` : ''}`}>
          {canNote && (
            <form className="planned-part__notes" onSubmit={e => { e.preventDefault(); save(); }}>
              <TextArea label="Notes" rows={5} value={notes} onChange={e => setNotes(e.target.value)} placeholder="What should this become? Sizes, products, decisions…" />
              <div><Button type="submit" disabled={notes === (notesPart?.notes ?? '')}>Save notes</Button></div>
            </form>
          )}
        </StateView>
      </div>
    );
  }
  return PlannedEditor;
}
