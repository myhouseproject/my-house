// Saved views store (E16-F02-S02, E30-F01-S02): model.yaml `views` through `model.saveView` / `model.deleteView`
// (one undo stack with every other edit). Views kept in this browser by R1 builds (localStorage) are offered for a
// one-click move into the model.
import { useCallback, useEffect, useState } from 'react';
import type { EditorProps, Json } from '../../../sdk';
import { MODEL } from '../model';
import { localViewsKey, parseStoredViews, viewsInPart, type SavedView } from '../scene/views';

export function useSavedViews(props: Pick<EditorProps, 'component' | 'dispatch'>) {
  const c = props.component.component;
  const views = viewsInPart(props.component.parts[MODEL]) ?? [];
  const key = localViewsKey(c.workspace, c.id);
  const [legacy, setLegacy] = useState<SavedView[]>(() => { try { return parseStoredViews(globalThis.localStorage?.getItem(key) ?? null); } catch { return []; } });
  useEffect(() => { try { setLegacy(parseStoredViews(globalThis.localStorage?.getItem(key) ?? null)); } catch { /* storage blocked */ } }, [key]);
  const save = (v: SavedView) => props.dispatch('model.saveView', { view: v } as unknown as Json, { label: v.name });
  const remove = (id: string) => props.dispatch('model.deleteView', { id });
  const importLegacy = useCallback(() => {
    for (const v of legacy) if (!views.some(x => x.id === v.id)) props.dispatch('model.saveView', { view: v } as unknown as Json, { label: v.name });
    try { globalThis.localStorage?.removeItem(key); } catch { /* storage blocked */ }
    setLegacy([]);
  }, [legacy, views, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { views, save, remove, legacy: legacy.length, importLegacy };
}
