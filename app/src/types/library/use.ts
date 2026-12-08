// What a wall type is used as (H1-M8): the shared rule in contracts/catalog.ts (wallUseOf), for catalog assemblies.
import { wallUseOf, type WallUse } from '../../contracts/catalog';
import type { Assembly } from './model';
/** Stated or guessed use of a wall type; `guessed` = the owner has not set "Used as". */
export const assemblyUseOf = (a: Pick<Assembly, 'layers'> & Partial<Pick<Assembly, 'use' | 'id' | 'name'>>): { use: WallUse; guessed: boolean } => wallUseOf(a);
export const assemblyUse = (a: Pick<Assembly, 'layers'> & Partial<Pick<Assembly, 'use' | 'id' | 'name'>>): WallUse => wallUseOf(a).use;
