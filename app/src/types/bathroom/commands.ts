// Bathroom façade – the only commands it owns change its scope (room, member ids); everything else is
// dispatched to the member components.
import { z } from 'zod';
import { defineCommand, readPart, withPart } from '../../sdk';
import { BathroomPart, MEMBER_ROLES, PART } from './model';

const Members = z.object(Object.fromEntries(MEMBER_ROLES.map(r => [r, z.string().min(1).nullable().optional()])) as Record<string, z.ZodOptional<z.ZodNullable<z.ZodString>>>);

export const setScope = defineCommand({
  type: 'bathroom.setScope', schema: z.object({ room: z.string().min(1).nullable().optional(), members: Members.optional() }),
  describe: (p, l) => (l === 'pl' ? `Zakres łazienki${p.room ? ` ${p.room}` : ''}` : `Bathroom scope${p.room ? ` ${p.room}` : ''}`),
  update(_c, parts, p) {
    const cur = readPart<BathroomPart>(parts, PART);
    const members: Record<string, string> = { ...cur.members } as Record<string, string>;
    for (const [k, v] of Object.entries(p.members ?? {})) { if (v === null) delete members[k]; else if (v) members[k] = v; }
    return withPart(parts, PART, BathroomPart.parse({ room: p.room === undefined ? cur.room : p.room, members }));
  },
  examples: () => [{ room: 'R01' }, { members: { furnishing: 'furniture', plumbing: 'plumbing' } }, { room: null, members: { plumbing: null } }],
  fuzz: (_p, rng) => [{ room: rng.pick(['R01', 'R02', null]), members: { [rng.pick(MEMBER_ROLES)]: rng.pick(['a', 'b', null]) } }],
});

export const commands = [setScope];
