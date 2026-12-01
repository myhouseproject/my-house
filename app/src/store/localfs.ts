// LocalFsStore: a plain folder in the project layout (CLI, agents, tests). Node only – never import from the app.
// It keeps the working tree only: head(branch) is the last recorded save in .myhouse/log.jsonl ('fs:working'
// when the folder was never saved through the store). read()/list() always read the working tree and reject
// any other commit id. Only branch 'main' exists. Optimistic concurrency: commit() requires base === head.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import type { CommitId, ProjectStore } from './types';
import { isBlobPath } from './layout';
import { checkPath, StoreConflictError, type BinaryReadable } from './versioned';
import { sha256Hex } from './bytes';

export const FS_WORKING = 'fs:working';
const META = '.myhouse';
const SKIP = new Set([META, '.git', 'node_modules']);

interface LogLine { id: CommitId; branch: string; message: string; at: string; changed: string[] }

export class LocalFsStore implements ProjectStore, BinaryReadable {
  readonly label: string;
  constructor(readonly root: string, private clock: () => string = () => new Date().toISOString()) {
    this.label = `local folder ${root}`;
  }

  private entries(): LogLine[] {
    const f = join(this.root, META, 'log.jsonl');
    if (!existsSync(f)) return [];
    return readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as LogLine);
  }
  private branchOnly(branch: string) { if (branch !== 'main') throw new Error(`LocalFsStore supports only branch 'main' (got ${branch})`); }
  private atHead(commit: CommitId) {
    const head = this.entries().at(-1)?.id ?? FS_WORKING;
    if (commit !== head && commit !== FS_WORKING) throw new Error(`LocalFsStore keeps only the working tree (asked ${commit}, head ${head})`);
  }

  async head(branch: string): Promise<CommitId> { this.branchOnly(branch); return this.entries().at(-1)?.id ?? FS_WORKING; }

  async read(commit: CommitId, paths: string[]): Promise<Record<string, string>> {
    this.atHead(commit);
    const out: Record<string, string> = {};
    for (const p of paths) {
      checkPath(p);
      if (isBlobPath(p)) continue;
      const f = join(this.root, p);
      if (existsSync(f) && statSync(f).isFile()) out[p] = readFileSync(f, 'utf8');
    }
    return out;
  }

  async readBinary(commit: CommitId, path: string): Promise<Uint8Array | undefined> {
    this.atHead(commit);
    checkPath(path);
    const f = join(this.root, path);
    return existsSync(f) && statSync(f).isFile() ? new Uint8Array(readFileSync(f)) : undefined;
  }

  async list(commit: CommitId, prefix: string): Promise<string[]> {
    this.atHead(commit);
    const out: string[] = [];
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const name of readdirSync(dir)) {
        if (SKIP.has(name)) continue;
        const f = join(dir, name);
        if (statSync(f).isDirectory()) walk(f);
        else out.push(relative(this.root, f).split(sep).join('/'));
      }
    };
    walk(this.root);
    return out.filter(p => p.startsWith(prefix)).sort();
  }

  async commit(branch: string, base: CommitId, files: Record<string, string | Uint8Array | null>, message: string): Promise<CommitId> {
    this.branchOnly(branch);
    const head = await this.head(branch);
    if (base !== head) throw new StoreConflictError(branch, base, head);
    const changed: string[] = [];
    for (const path of Object.keys(files).sort()) {
      checkPath(path);
      const v = files[path], f = join(this.root, path);
      if (v === null) {
        if (existsSync(f)) { rmSync(f); changed.push(path); pruneEmpty(dirname(f), this.root); }
        continue;
      }
      if (existsSync(f)) {
        const now = readFileSync(f);
        const same = typeof v === 'string' ? now.toString('utf8') === v : Buffer.compare(now, Buffer.from(v)) === 0;
        if (same) continue;
      }
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, v);
      changed.push(path);
    }
    if (!changed.length) return head;
    const at = this.clock();
    const id = 'v' + (await sha256Hex(JSON.stringify({ head, changed, message, at }))).slice(0, 20);
    mkdirSync(join(this.root, META), { recursive: true });
    appendFileSync(join(this.root, META, 'log.jsonl'), JSON.stringify({ id, branch, message, at, changed } satisfies LogLine) + '\n');
    return id;
  }

  async log(branch: string, limit = 50): Promise<{ id: CommitId; message: string; at: string }[]> {
    this.branchOnly(branch);
    return this.entries().reverse().slice(0, limit).map(({ id, message, at }) => ({ id, message, at }));
  }
}

function pruneEmpty(dir: string, root: string) {
  while (dir.startsWith(root) && dir !== root && existsSync(dir) && readdirSync(dir).length === 0) { rmdirSync(dir); dir = dirname(dir); }
}
