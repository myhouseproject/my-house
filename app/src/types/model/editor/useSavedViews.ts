// Saved views store: in the model component (model.yaml `views`, commands model.saveView/model.deleteView – requested
// from agent B) when the part supports it; otherwise in this browser's localStorage (clearly labelled in the UI).
import { useCallback, useEffect, useState } from 'react';
import type { EditorProps, Json } from '../../../sdk';
import { MODEL } from '../model';
import { localViewsKey, parseStoredViews, viewsInPart, type SavedView } from '../scene/views';

export function useSavedViews(props: Pick<EditorProps, 'component' | 'dispatch'>) {
  const c = props.component.component;
  const inPart = viewsInPart(props.component.parts[MODEL]);
  const key = localViewsKey(c.workspace, c.id);
  const [local, setLocal] = useState<SavedView[]>(() => { try { return parseStoredViews(globalThis.localStorage?.getItem(key) ?? null); } catch { return []; } });
  useEffect(() => { try { setLocal(parseStoredViews(globalThis.localStorage?.getItem(key) ?? null)); } catch { /* storage blocked */ } }, [key]);
  const persist = useCallback((v: SavedView[]) => { setLocal(v); try { globalThis.localStorage?.setItem(key, JSON.stringify(v)); } catch { /* storage blocked */ } }, [key]);
  const mode: 'component' | 'local' = inPart ? 'component' : 'local';
  const views = inPart ?? local;
  const save = (v: SavedView) => {
    if (inPart) props.dispatch('model.saveView', { view: v } as unknown as Json, { label: v.name });
    else persist([...local.filter(x => x.id !== v.id), v]);
  };
  const remove = (id: string) => {
    if (inPart) props.dispatch('model.deleteView', { id });
    else persist(local.filter(x => x.id !== id));
  };
  return { views, mode, save, remove };
}
