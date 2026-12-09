// Generic YAML tab of every editor (authoring mode "YAML", docs/design/AUTHORING-MODES.md): the component's parts as
// canonical YAML, live validation with the part's zod schema, field docs + key completion from its JSON Schema
// (sdk/schemaDoc.ts; Ctrl Space or the field list), a line diff preview, and Apply = ONE undoable changeset of
// core.replacePart with mode 'yaml'. Read-only on past versions (?at=).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LoadedComponent } from '../../core/model';
import type { ComponentTypePlugin } from '../../sdk/plugin';
import { parseYaml, toCanonicalYaml } from '../../store/yaml';
import { fieldDocs, keysAt, toJsonSchema } from '../../sdk/schemaDoc';
import { Button, Select } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { ext } from '../rt';

/** Keys from the document root to the line at `pos` (by indentation), e.g. ['walls', 'layers']. */
export function pathAtCursor(text: string, pos: number): string[] {
  const lines = text.slice(0, pos).split('\n');
  const cur = lines.pop() ?? '';
  let indent = cur.match(/^(\s*)(- )?/)?.[0].length ?? 0;
  const path: string[] = [];
  for (let i = lines.length - 1; i >= 0 && indent > 0; i--) {
    const m = lines[i].match(/^(\s*)(- )?([\w.-]+):/);
    if (!m) continue;
    const ind = m[1].length + (m[2] ? 2 : 0);
    if (ind < indent) { path.unshift(m[3]); indent = m[1].length; }
  }
  return path;
}

/** Minimal line diff (LCS) → rows marked ' ', '+', '-'. */
export function lineDiff(a: string, b: string): { op: ' ' | '+' | '-'; text: string }[] {
  const x = a.split('\n'), y = b.split('\n');
  if (x.length * y.length > 4e6) return [...x.map(text => ({ op: '-' as const, text })), ...y.map(text => ({ op: '+' as const, text }))];
  const n = x.length, m = y.length, L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: { op: ' ' | '+' | '-'; text: string }[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) { if (x[i] === y[j]) { out.push({ op: ' ', text: x[i] }); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', text: x[i++] }); else out.push({ op: '+', text: y[j++] }); }
  while (i < n) out.push({ op: '-', text: x[i++] });
  while (j < m) out.push({ op: '+', text: y[j++] });
  return out;
}

export function YamlPanel({ lc, plugin, readOnly }: { lc: LoadedComponent; plugin: ComponentTypePlugin; readOnly: boolean }) {
  const { runtime, locale } = useShell();
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const paths = Object.keys(plugin.definition.parts);
  const [path, setPath] = useState(paths[0] ?? '');
  const original = useMemo(() => (path in lc.parts ? toCanonicalYaml(lc.parts[path]) : ''), [lc.parts, path]);
  const [text, setText] = useState(original);
  const [showDiff, setShowDiff] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [cursorKeys, setCursorKeys] = useState<string[]>([]);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setText(original); setShowDiff(false); setMsg(null); }, [original]);
  const schema = useMemo(() => (plugin.definition.parts[path] ? toJsonSchema(plugin.definition.parts[path].schema) : {}), [plugin, path]);
  const docs = useMemo(() => fieldDocs(schema), [schema]);
  const check = useMemo(() => {
    try {
      const v = parseYaml(text);
      const r = plugin.definition.parts[path]?.schema.safeParse(v);
      if (r && !r.success) return { ok: false as const, issues: r.error.issues.slice(0, 8).map(i => `${i.path.join('.') || '(root)'}: ${i.message}`) };
      return { ok: true as const, value: r?.success ? r.data : v };
    } catch (e) { return { ok: false as const, issues: [(e as Error).message.split('\n')[0]] }; }
  }, [text, path, plugin]);
  const dirty = text !== original;
  const refreshKeys = () => { const el = ta.current; if (el) setCursorKeys(keysAt(schema, pathAtCursor(el.value, el.selectionStart))); };
  const insertKey = (k: string) => {
    const el = ta.current; if (!el || readOnly) return;
    const s = el.selectionStart, line = el.value.slice(0, s).split('\n').pop() ?? '';
    const ins = (line.trim() ? '\n' + (line.match(/^\s*/)?.[0] ?? '') : '') + `${k}: `;
    const next = el.value.slice(0, s) + ins + el.value.slice(el.selectionEnd);
    setText(next);
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = s + ins.length; });
  };
  const apply = () => {
    if (!check.ok || !dirty || readOnly) return;
    try {
      const rx = ext(runtime) as { transact?: (l: string, c: unknown[], m?: unknown) => string };
      const cmd = [{ type: 'core.replacePart', target: `${lc.component.workspace}/${lc.component.id}`, payload: { path, value: check.value } }];
      if (rx.transact) rx.transact(`YAML: ${path}`, cmd, { mode: 'yaml', source: path });
      else runtime.transact(`YAML: ${path}`, cmd as never);
      setMsg(t('Zastosowano – jedna zmiana (Cofnij: Ctrl Z).', 'Applied – one change (Undo: Ctrl Z).'));
      requestAnimationFrame(() => ta.current?.focus());   // the Apply button turns disabled: keep focus in the dialog
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="sh-yaml">
      <div className="sh-yaml__bar">
        <Select label={t('Część', 'Part')} value={path} onChange={setPath} options={paths.map(p => ({ value: p, label: p }))} />
        <span className={check.ok ? 'sh-yaml__ok' : 'sh-yaml__bad'} role="status">{check.ok ? t('✓ zgodne ze schematem', '✓ matches the schema') : t('✕ błędy schematu', '✕ schema errors')}</span>
      </div>
      <textarea ref={ta} className="sh-yaml__text" spellCheck={false} value={text} readOnly={readOnly} aria-label={t(`YAML części ${path}`, `YAML of part ${path}`)}
        aria-invalid={!check.ok} onChange={e => setText(e.target.value)} onClick={refreshKeys} onKeyUp={refreshKeys}
        onKeyDown={e => {
          if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); refreshKeys(); }
          if (e.key === 'Tab') { e.preventDefault(); const el = e.currentTarget, s = el.selectionStart; setText(el.value.slice(0, s) + '  ' + el.value.slice(el.selectionEnd)); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 2; }); }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); }
        }} />
      {!check.ok && <ul className="sh-inline-err" role="alert">{check.issues.map(i => <li key={i}>{i}</li>)}</ul>}
      {cursorKeys.length > 0 && !readOnly && (
        <div className="sh-yaml__keys" aria-label={t('Pola w tym miejscu', 'Fields here')}>
          {cursorKeys.map(k => { const d = docs.find(x => x.path.endsWith(k)); return <button key={k} type="button" className="sh-yaml__key" title={d ? `${d.type}${d.required ? ' · wymagane' : ''}${d.description ? ` – ${d.description}` : ''}` : k} onClick={() => insertKey(k)}>{k}</button>; })}
        </div>
      )}
      {showDiff && dirty && (
        <pre className="sh-yaml__diff" aria-label={t('Różnice', 'Differences')}>{lineDiff(original, text).filter((r, i, all) => r.op !== ' ' || all.slice(Math.max(0, i - 2), i + 3).some(x => x.op !== ' ')).map((r, i) => <div key={i} className={`is-${r.op === '+' ? 'add' : r.op === '-' ? 'del' : 'same'}`}>{r.op} {r.text}</div>)}</pre>
      )}
      <div className="sh-yaml__foot">
        <Button size="sm" onClick={() => setShowDiff(v => !v)} disabled={!dirty}>{showDiff ? t('Ukryj różnice', 'Hide diff') : t('Pokaż różnice', 'Show diff')}</Button>
        <Button size="sm" onClick={() => setText(original)} disabled={!dirty || readOnly}>{t('Przywróć', 'Revert')}</Button>
        <span className="ds-grow" />
        <Button size="sm" variant="primary" onClick={apply} disabled={readOnly || !dirty || !check.ok}>{t('Zastosuj (Ctrl Enter)', 'Apply (Ctrl Enter)')}</Button>
      </div>
      {msg && <p className="ds-hint" role="status">{msg}</p>}
      <details className="sh-yaml__docs"><summary>{t(`Schemat części (${docs.length} pól)`, `Part schema (${docs.length} fields)`)}</summary>
        <table className="ds-table ds-table--dense"><tbody>{docs.slice(0, 200).map(d => <tr key={d.path}><td><code>{d.path}</code>{d.required ? ' *' : ''}</td><td>{d.type}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}
