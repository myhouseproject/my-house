import { describe, expect, it } from 'vitest';
import { typesForWords } from './searchWords';

describe('trade words in search (usability round 1)', () => {
  it('maps the words first-time testers typed to the item that does the job', () => {
    expect(typesForWords('3D')[0]).toBe('myhouse.model');
    expect(typesForWords('roof')[0]).toBe('myhouse.model');
    expect(typesForWords('bathtub')[0]).toBe('myhouse.bathroom');
    expect(typesForWords('bed')[0]).toBe('myhouse.furnishing');
    expect(typesForWords('tiles')[0]).toBe('myhouse.cladding');
    expect(typesForWords('print')[0]).toBe('myhouse.sheet');
    expect(typesForWords('PDF')[0]).toBe('myhouse.sheet');
    expect(typesForWords('area')[0]).toBe('myhouse.schedule');
    expect(typesForWords('section')[0]).toBe('myhouse.section');
    expect(typesForWords('wanna')[0]).toBe('myhouse.bathroom');
    expect(typesForWords('płytki')[0]).toBe('myhouse.cladding');
  });
  it('matches word starts from three letters, nothing for one letter', () => {
    expect(typesForWords('wardr')).toContain('myhouse.furnishing');
    expect(typesForWords('b')).toEqual([]);
  });
});
