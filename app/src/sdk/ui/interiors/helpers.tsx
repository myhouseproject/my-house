// Small shared pieces of the interiors adapters.
import type { ReactNode } from 'react';
import type { IkCaps } from './chrome';
import type { IkResult } from './InteriorsEditor';

export const ALL_CAPS: IkCaps = { move: true, rotate: true, mirror: true, replace: true, duplicate: true };
/** Service points (sockets, outlets): no direction, no hand – wall points always face the room. */
export const POINT_CAPS: IkCaps = { move: true, rotate: 'Points have no direction – wall points always face the room.', mirror: 'Points have no left or right hand.', replace: true, duplicate: true };
export const ok = (text?: string, select?: string): IkResult => ({ ok: true, ...(text ? { text } : {}), ...(select ? { select } : {}) });
export const fail = (text: string): IkResult => ({ ok: false, text });
/** Marks the Properties field that Enter on the drawing focuses. */
export function FocusMark({ children }: { children: ReactNode }) { return <div data-ik-focus="">{children}</div>; }
