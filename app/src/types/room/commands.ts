import { z } from 'zod';
import { defineCommand, withPart } from '../../sdk';
import { ROOM } from './model';

export const selectRoom = defineCommand<{ room: string | null }>({
  type: 'room.selectRoom',
  schema: z.object({ room: z.string().min(1).nullable() }),
  update: (_ctx, parts, p) => withPart(parts, ROOM, { room: p.room }),
  describe: (p, l) => (p.room ? (l === 'pl' ? 'Pomieszczenie: ' : 'Room: ') + p.room.split('#').pop() : l === 'pl' ? 'Pierwsze pomieszczenie' : 'First room'),
  examples: () => [{ room: 'R02' }, { room: null }],
});

export const commands = [selectRoom];
