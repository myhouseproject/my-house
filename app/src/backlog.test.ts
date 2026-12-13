// Feature backlog guard (docs/backlog): every item is valid (unique stable id, status, acceptance criteria, evidence
// that exists for done/partial, known dependencies), and the generated CSV and overview are up to date.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – plain node script without types
import { DIR, generated, loadModules, validate } from '../scripts/backlog.mjs';

describe('feature backlog', () => {
  const mods = loadModules();
  it('every module file and item is valid', () => {
    expect(validate(mods)).toEqual([]);
  });
  it('backlog.csv and OVERVIEW.md are regenerated (node scripts/backlog.mjs in app/)', () => {
    for (const [file, text] of Object.entries(generated(mods) as Record<string, string>)) {
      const path = join(DIR, file);
      expect(existsSync(path), `${file} missing`).toBe(true);
      expect(readFileSync(path, 'utf8') === text, `${file} is out of date`).toBe(true);
    }
  });
});
