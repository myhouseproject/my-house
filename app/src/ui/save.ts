// Zapis szkicu jako JEDEN commit na nowej gałęzi + Pull Request (GitHub REST, git data API).
// Przesłane pliki trafiają do repo jako bloby (base64); usunięte z elementów – są usuwane z drzewa.
import type { Doc } from '../doc/schema';
import { toFiles } from '../doc/yaml';
import { REPOSITORY } from '../config';
import { base64, blobs } from './blobs';

const UPLOADS = 'sources/uploads/';
const filePaths = (d: Doc) => new Set(d.items.flatMap(i => (i.files ?? []).map(f => f.path)));

export async function saveAsPullRequest(token: string, base: Doc, doc: Doc, changes: string[]): Promise<{ number: number; url: string }> {
  if (!token) throw new Error('Brak tokenu');
  const api = `https://api.github.com/repos/${REPOSITORY.owner}/${REPOSITORY.name}`;
  const gh = async <T,>(path: string, body?: unknown): Promise<T> => {
    const r = await fetch(api + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${r.status} ${(data as { message?: string }).message ?? ''}`);
    return data as T;
  };
  const before = toFiles(base), after = toFiles(doc);
  const changed = Object.keys(after).filter(k => before[k as keyof typeof before] !== after[k as keyof typeof after]) as (keyof typeof after)[];
  const was = filePaths(base), now = filePaths(doc);
  const added = [...now].filter(p => !was.has(p));
  const removed = [...was].filter(p => !now.has(p) && p.startsWith(UPLOADS));
  const missing = added.filter(p => !blobs.has(p));
  if (missing.length) throw new Error(`Brak plików w tej przeglądarce: ${missing.map(p => p.split('/').pop()).join(', ')} – prześlij je ponownie`);
  if (!changed.length && !added.length && !removed.length) throw new Error('Brak zmian do zapisania');

  const ref = await gh<{ object: { sha: string } }>(`/git/ref/heads/${REPOSITORY.base}`);
  const commit = await gh<{ tree: { sha: string } }>(`/git/commits/${ref.object.sha}`);
  const uploads: { path: string; mode: string; type: string; sha: string | null }[] = [];
  for (const path of added) {
    const blob = await gh<{ sha: string }>('/git/blobs', { content: await base64(blobs.get(path)!), encoding: 'base64' });
    uploads.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (const path of removed) uploads.push({ path, mode: '100644', type: 'blob', sha: null });
  const tree = await gh<{ sha: string }>('/git/trees', {
    base_tree: commit.tree.sha,
    tree: [...changed.map(name => ({ path: `${REPOSITORY.projectDir}/${name}`, mode: '100644', type: 'blob', content: after[name] })), ...uploads],
  });
  const message = `aplikacja: ${changes.length} zmian w projekcie\n\n${changes.map(c => '- ' + c).join('\n')}`;
  const created = await gh<{ sha: string }>('/git/commits', { message, tree: tree.sha, parents: [ref.object.sha] });
  const branch = `editor/${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
  await gh('/git/refs', { ref: `refs/heads/${branch}`, sha: created.sha });
  const files = [...changed.map(c => '`project/' + c + '`'), ...added.map(p => '`' + p + '` (nowy)'), ...removed.map(p => '`' + p + '` (usunięty)')];
  const pr = await gh<{ number: number; html_url: string }>('/pulls', {
    title: `my-house: ${changes[0]}${changes.length > 1 ? ` (+${changes.length - 1})` : ''}`, head: branch, base: REPOSITORY.base,
    body: `Zmiany z aplikacji my-house:\n\n${changes.map(c => '- ' + c).join('\n')}\n\nPliki: ${files.join(', ')}`,
  });
  return { number: pr.number, url: pr.html_url };
}
