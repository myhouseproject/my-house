// Share by link without an account (room planner feature 9): one workspace travels as a gzip + base64url bundle in
// the URL fragment (`#/open/<payload>`). A fragment never reaches a server, so nothing is uploaded or stored anywhere.
// The receiver gets a copy marked as shared (workspace.settings.shared: from, at, readOnly); a view-only copy opens
// read-only until "Make it my own". Text only: photos and PDFs stay with the sender (they would not fit a link).
// Pure (plus CompressionStream through house.ts); lazy chunk.
import type { ProjectBundle } from '../../store/types';
import { WS_PREFIX } from '../../store/layout';
import { parseYaml, toCanonicalYaml } from '../../store/yaml';
import { bundleWorkspaces, parseBundle } from '../../store/bundle';
import { decodeHouse, encodeHouse } from '../owner/house';
import type { SharedMark } from './mark';
export { sharedOf } from './mark';

export const OPEN_PREFIX = '#/open/';
/** Links longer than this are cut by some chat and mail apps: the dialog offers the file instead. */
export const LONG_LINK = 60_000;

/** The bundle of ONE workspace, without binary files, with the shared mark in its workspace.yaml. */
export function shareBundle(all: ProjectBundle, ws: string, mark: SharedMark): { bundle: ProjectBundle; dropped: number } {
  const dir = `${WS_PREFIX}${ws}/`;
  const files: Record<string, string> = {};
  for (const [p, text] of Object.entries(all.files)) if (p.startsWith(dir)) files[p] = text;
  const wsFile = `${dir}workspace.yaml`;
  if (!files[wsFile]) throw new Error('This workspace is not in the export.');
  const doc = parseYaml(files[wsFile]) as Record<string, unknown>;
  const settings = { ...((doc.settings as Record<string, unknown> | undefined) ?? {}), shared: { ...(mark.from ? { from: mark.from } : {}), at: mark.at, ...(mark.readOnly ? { readOnly: true } : {}) } };
  files[wsFile] = toCanonicalYaml({ ...doc, settings });
  return { bundle: { format: all.format, exportedAt: all.exportedAt, files, blobs: {} }, dropped: Object.keys(all.blobs).length };
}

export async function shareLink(base: string, bundle: ProjectBundle): Promise<string> {
  return `${base.replace(/#.*$/, '')}${OPEN_PREFIX}${await encodeHouse(JSON.stringify(bundle))}`;
}
export const readShared = (payload: string) => decodeHouse(payload);

/** Shared links come from other people: the payload is capped, and it must hold exactly ONE workspace, only files
 *  under that workspace and no binaries, so a crafted link cannot replace other workspaces or project files. */
export async function readSharedBundle(payload: string): Promise<{ text: string; ws: string }> {
  if (payload.length > 4_000_000) throw new Error('The link is too large.');
  const { text } = await decodeHouse(payload, 20 * 1024 * 1024);
  const b = parseBundle(text), ids = bundleWorkspaces(b);
  if (ids.length !== 1 || Object.keys(b.blobs).length || Object.keys(b.files).some(p => !p.startsWith(`${WS_PREFIX}${ids[0]}/`)))
    throw new Error('The link does not hold one shared workspace.');
  return { text, ws: ids[0] };
}
