// Documents commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { sameName, type FileEntry } from './model';
import { asVersion, bodies, drop, edit, files, need, put } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'documents.addFiles': body<P<'addFiles'>>({ update: (ctx, parts, p) => {
    let list = [...files(parts)];
    for (const raw of p.files) {
      const inc: FileEntry = { ...raw, added: raw.added ?? ctx.at.slice(0, 10) };
      const samePath = list.findIndex(f => f.path === inc.path);
      if (samePath >= 0) { list = [...list.slice(0, samePath), ...list.slice(samePath + 1), inc]; continue; }
      const i = list.findIndex(f => sameName(f.name, inc.name));
      if (i < 0) { list.push(inc); continue; }
      const cur = list[i];
      if (cur.sha256 === inc.sha256) continue;
      const history = [asVersion(cur), ...(cur.history ?? [])];
      const next: FileEntry = {
        ...drop(inc, 'history'), history,
        ...(inc.tags ?? cur.tags ? { tags: inc.tags ?? cur.tags } : {}), ...(inc.kind ?? cur.kind ? { kind: inc.kind ?? cur.kind } : {}),
        ...(inc.status ?? cur.status ? { status: inc.status ?? cur.status } : {}), ...(cur.source && !inc.source ? { source: cur.source } : {}),
      };
      list[i] = next;
    }
    return put(parts, list);
  } }),
  'documents.removeFile': body<P<'removeFile'>>({ update: (_ctx, parts, p) => { need(parts, p.path); return put(parts, files(parts).filter(f => f.path !== p.path)); } }),
  'documents.setFileNote': body<P<'setFileNote'>>({ update: (_ctx, parts, p) => edit(parts, p.path, f => (p.note ? { ...f, note: p.note } : drop(f, 'note'))) }),
  'documents.setTags': body<P<'setTags'>>({ update: (_ctx, parts, p) => { const tags = [...new Set(p.tags.map(t => t.trim()))].sort((a, b) => a.localeCompare(b, 'pl')); return edit(parts, p.path, f => (tags.length ? { ...f, tags } : drop(f, 'tags'))); } }),
  'documents.setKind': body<P<'setKind'>>({ update: (_ctx, parts, p) => edit(parts, p.path, f => (p.kind ? { ...f, kind: p.kind } : drop(f, 'kind'))) }),
  'documents.setPages': body<P<'setPages'>>({ update: (_ctx, parts, p) => edit(parts, p.path, f => ({ ...f, pages: p.pages })) }),
  'documents.restoreVersion': body<P<'restoreVersion'>>({ update: (_ctx, parts, p) => edit(parts, p.path, f => {
    const v = f.history?.find(h => h.path === p.version);
    if (!v) throw new Error(`Brak wersji ${p.version}`);
    const history = [asVersion(f), ...(f.history ?? []).filter(h => h.path !== p.version)];
    const base = drop(f, 'note', 'pages', 'added');
    return { ...base, path: v.path, name: v.name, mime: v.mime, size: v.size, sha256: v.sha256, ...(v.added ? { added: v.added } : {}), ...(v.pages ? { pages: v.pages } : {}), ...(v.note ? { note: v.note } : {}), history };
  }) }),
  'documents.removeVersion': body<P<'removeVersion'>>({ update: (_ctx, parts, p) => edit(parts, p.path, f => {
    if (!f.history?.some(h => h.path === p.version)) throw new Error(`Brak wersji ${p.version}`);
    const history = f.history.filter(h => h.path !== p.version);
    return history.length ? { ...f, history } : drop(f, 'history');
  }) }),
};

bodies.install(impl);
