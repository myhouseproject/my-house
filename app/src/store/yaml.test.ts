// The canonical reader must give exactly what js-yaml (core schema) gives for everything toCanonicalYaml writes:
// commit hashes and history replay depend on it. Checked on every built-in type's fixtures (parts, inputs, expected
// outputs, component envelopes) and on random values with awkward strings.
import { describe, expect, it } from 'vitest';
import yaml from 'js-yaml';
import { BUILTIN_TYPES } from '../sdk/catalog';
import { parseCanonical, parseYaml, toCanonicalYaml, yamlReady, type Quantize } from './yaml';

const viaJsYaml = (text: string) => yaml.load(text, { schema: yaml.CORE_SCHEMA }) ?? null;
function same(value: unknown, quantize: Quantize = 'mm-keys') {
  const text = toCanonicalYaml(value, { quantize, header: 'header line\nsecond' });
  expect(parseCanonical(text)).toEqual(viaJsYaml(text));
}

describe('canonical YAML reader', () => {
  it('agrees with js-yaml on every built-in fixture', async () => {
    let n = 0;
    for (const p of BUILTIN_TYPES) {
      const set = await p.fixtures?.();
      for (const c of set?.cases ?? []) {
        for (const q of ['mm-keys', 'all'] as const) {
          same(c.component.parts, q); same(c.component.component, q); same(c.inputs, q); same(c.expected ?? null, q);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(20);
  }, 60_000);

  it('agrees with js-yaml on random values with awkward strings', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const words = ['', ' ', 'a b', 'yes', 'No', 'null', '~', '1.5', '0x1F', '-', '- a', 'a: b', '#x', 'a#b', '"q"', "it's", 'a, b',
      'Ściana – zewn.', '2026-12-09', 'line\nbreak', 'tab\there', '[x]', '{y}', '.inf', 'e5', '1e5', '_k', 'Z', '✓', '\\'];
    const val = (d: number): unknown => {
      const r = rnd();
      if (d > 3 || r < 0.35) {
        const s = rnd();
        if (s < 0.3) return words[Math.floor(rnd() * words.length)];
        if (s < 0.6) return (rnd() - 0.5) * 10 ** Math.floor(rnd() * 12 - 4);
        if (s < 0.7) return Math.floor(rnd() * 100);
        if (s < 0.8) return rnd() < 0.5;
        return null;
      }
      if (r < 0.65) return Array.from({ length: Math.floor(rnd() * 4) }, () => val(d + 1));
      const o: Record<string, unknown> = {};
      for (let k = Math.floor(rnd() * 4); k > 0; k--) o[rnd() < 0.3 ? words[Math.floor(rnd() * words.length)] : `k${Math.floor(rnd() * 9)}_mm`] = val(d + 1);
      return o;
    };
    for (let t = 0; t < 2000; t++) same(val(0), t % 2 ? 'all' : 'mm-keys');
  });

  it('hands non-canonical YAML to js-yaml', async () => {
    await yamlReady();
    expect(parseYaml('a:\n- 1\n- 2\n')).toEqual({ a: [1, 2] });
    expect(parseYaml("{a: 'x', b: [1, {c: 2}]}")).toEqual({ a: 'x', b: [1, { c: 2 }] });
    expect(parseYaml('a: 0o17\nb: yes\n')).toEqual({ a: 15, b: 'yes' });
    expect(() => parseCanonical('a:\n- 1\n')).toThrow();
    // review: non-canonical spellings js-yaml reads differently must not be accepted
    for (const t of ['a:\n\u00A0b: 1\n', 'NULL: 1\n', 'True: 1\n', 'a: -0\n', 'a:\n  \u3000\n'])
      expect(() => parseCanonical(t), JSON.stringify(t)).toThrow();
    expect(parseYaml('a:\n\u00A0b: 1\n')).toEqual({ a: null, '\u00A0b': 1 });
  });
});
