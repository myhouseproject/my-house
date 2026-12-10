// AI brief (room planner feature 5, AI mode): the same design draft as the offline parser, written by Claude from a
// free-text brief. Runs from this browser with the OWNER'S OWN Anthropic API key, kept only in this browser
// (localStorage), never in the project, a bundle or a share link. The answer is a JSON draft (structured output),
// checked with DraftSchema before anything is shown, so the model can only propose facts our commands understand.
// Lazy chunk: the SDK loads only when someone asks the AI.
import { DRAFT_ITEMS, DraftSchema, type Draft } from './brief';
import { STYLES } from '../../kernel/interiors/styles';
import type { RoomKindId } from './kinds';

import { aiKey } from './aiKey';

export const AI_MODEL = 'claude-opus-5-5';

/** JSON schema of the draft for structured output (limits are checked again by DraftSchema). */
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['shape', 'items', 'notes'],
  properties: {
    shape: { type: 'string', enum: ['rect', 'L', 'U', 'T', 'cut'] },
    width: { type: 'integer', description: 'interior width in mm (x, wall A)' },
    length: { type: 'integer', description: 'interior length in mm (y)' },
    ceiling: { type: 'integer', description: 'ceiling height in mm' },
    style: { type: 'string', enum: STYLES.map(s => s.id) },
    items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['item'], properties: {
      item: { type: 'string', enum: [...DRAFT_ITEMS] }, wall: { type: 'integer', description: '0 = wall A (top), then clockwise' } } } },
    kitchen: { type: 'string', enum: ['one-wall', 'two-wall', 'L'] },
    notes: { type: 'array', items: { type: 'string' }, description: 'short notes on wishes that cannot be expressed with these fields' },
  },
} as const;

const SYSTEM = `You turn a short room brief into a design draft for a home planner. Use only the schema's fields and values.
Sizes are interior sizes in millimetres. Walls are lettered A, B, C... clockwise from the top-left; wall A is the top wall
(0 in the "wall" field). Leave "wall" out unless the brief says where an item goes. For kitchens, set "kitchen" and leave
items empty. Put wishes the schema cannot hold into "notes", in the brief's language, one short sentence each.`;

/** Brief → draft through Claude. Throws a readable error (no key, refused, invalid answer). */
export async function aiDraft(brief: string, o: { kind?: RoomKindId; size: [number, number]; key?: string }): Promise<Draft> {
  const apiKey = o.key ?? aiKey();
  if (!apiKey) throw new Error('room.brief.noKey');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // the owner's own key, used from their own browser – the SDK asks for this flag to allow that on purpose
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const res = await client.beta.messages.create({
    model: AI_MODEL, max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
    system: SYSTEM,
    messages: [{ role: 'user', content: `Room type: ${o.kind ?? 'room'}. Default size if the brief gives none: ${o.size[0]} x ${o.size[1]} mm.\nBrief: ${brief}` }],
  });
  if (res.stop_reason === 'refusal') throw new Error('room.brief.aiRefused');
  const text = res.content.map(b => (b.type === 'text' ? b.text : '')).join('');
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error('room.brief.aiInvalid'); }
  const d = DraftSchema.safeParse(json);
  if (!d.success) throw new Error('room.brief.aiInvalid');
  return d.data;
}
