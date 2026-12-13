// Plumbing commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { bodies, addTo, read, write } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'plumbing.addPoint': body<P<'addPoint'>>({ update: (_c, parts, p) => write(parts, addTo(read(parts), p)) }),
  'plumbing.resolveRequest': body<P<'resolveRequest'>>({ update: (_c, parts, p) => write(parts, addTo(read(parts), p)) }),
};
bodies.install(impl);
