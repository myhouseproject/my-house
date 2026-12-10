// "Describe your room" (room planner feature 5): type a brief, see the design draft as a list, build it in one step.
// Offline reading is instant and always on; "Ask AI" sends the brief to Claude with the owner's own key (kept in this
// browser only) and shows the AI's draft the same way. Nothing is built before "Build this room".
import { useMemo, useState } from 'react';
import { Banner, Button, Input, TextArea } from '../../sdk/ui/kit';
import { useShell } from '../context';
import type { StringKey } from '../i18n';
import { BUILTIN as FURNITURE } from '../../types/furnishing/model';
import { styleById } from '../../kernel/interiors/styles';
import { draftLines, draftRoom, parseBrief, type Draft } from './brief';
import type { Inspiration } from './inspirations';
import type { RoomKindId } from './kinds';
import { aiKey, setAiKey } from './aiKey';

const sizes = Object.fromEntries(FURNITURE.map(c => [c.key, c.size]));

export function BriefRoom({ name, kind, size, busy, onBuild }: { name: string; kind?: string; size: [number, number]; busy: boolean; onBuild(x: Inspiration): void }) {
  const { t, locale } = useShell();
  const tt = (k: string, v?: Record<string, string | number>) => t(k as StringKey, v);
  const [text, setText] = useState('');
  const [ai, setAi] = useState<Draft | null>(null);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  const [key, setKey] = useState(aiKey);
  const [showKey, setShowKey] = useState(false);
  const k = kind as RoomKindId | undefined;
  const draft = useMemo(() => ai ?? (text.trim() ? parseBrief(text, k) : null), [ai, text, k]);
  const built = useMemo(() => (draft ? draftRoom(draft, { name, kind: k, size, sizes }) : null), [draft, name, k, size]);
  const itemName = (key: string) => FURNITURE.find(c => c.key === key)?.name[locale] ?? key;
  const ask = async () => {
    setAsking(true); setErr('');
    try { const { aiDraft } = await import('./assistantAi'); setAi(await aiDraft(text, { kind: k, size, key })); }
    catch (e) { const m = (e as Error).message; setErr(m.startsWith('room.') ? tt(m) : t('room.brief.aiFailed', { why: m })); }
    finally { setAsking(false); }
  };
  return (
    <div className="sh-rs-brief">
      <p className="ds-hint">{t('room.brief.lead')}</p>
      <TextArea label={t('room.brief.label')} rows={3} value={text} placeholder={kind === 'kitchen' ? t('room.brief.phKitchen') : t('room.brief.ph')}
        onChange={e => { setText(e.target.value); setAi(null); }} data-testid="room-brief-text" />
      <div className="ds-row">
        <Button size="sm" loading={asking} disabled={!text.trim() || !key} onClick={() => { void ask(); }} data-testid="room-brief-ai">{t('room.brief.ai')}</Button>
        <Button size="sm" variant="ghost" onClick={() => setShowKey(!showKey)}>{key ? t('room.brief.keySet') : t('room.brief.keyAdd')}</Button>
        {ai && <Button size="sm" variant="ghost" onClick={() => setAi(null)}>{t('room.brief.useOffline')}</Button>}
      </div>
      {showKey && (
        <div className="ds-row">
          <Input label={t('room.brief.key')} type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} data-testid="room-brief-key" />
          <Button size="sm" onClick={() => { setAiKey(key); setShowKey(false); }}>{t('c.save')}</Button>
          <span className="ds-hint">{t('room.brief.keyHint')}</span>
        </div>
      )}
      {err && <Banner tone="danger" glyph="!">{err}</Banner>}
      {built && draft && (
        <div className="sh-rs-brief__draft" data-testid="room-brief-draft">
          <strong>{ai ? t('room.brief.fromAi') : t('room.brief.fromText')}</strong>
          <ul>
            {draftLines(built.room, built.spec).map((l, i) => (
              <li key={i}>{tt(l.key, { ...l.vars, ...(l.vars.item ? { item: itemName(String(l.vars.item)) } : {}), ...(l.vars.style ? { style: styleById(String(l.vars.style))?.name[locale] ?? l.vars.style } : {}), ...(l.vars.shape ? { shape: tt(`room.shape.${l.vars.shape}`) } : {}) })}</li>
            ))}
          </ul>
          {built.skipped.length > 0 && <p className="ds-hint">{t('room.brief.skipped', { items: built.skipped.map(s => (kind === 'kitchen' ? tt(`room.brief.unit.${s}`) : itemName(`generic:${s}`))).join(', ') })}</p>}
          {draft.notes.map((n, i) => <p key={i} className="ds-hint">{n.startsWith('room.') ? tt(n) : n}</p>)}
          <Button variant="primary" loading={busy} onClick={() => onBuild(built.room)} data-testid="room-brief-build">{t('room.brief.build')}</Button>
        </div>
      )}
    </div>
  );
}
