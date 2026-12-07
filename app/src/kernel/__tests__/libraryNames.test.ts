import { describe, expect, it } from 'vitest';
import { englishLibraryName } from '../library';

describe('English names for stored default-library names (acceptance-5 review #8)', () => {
  it('maps exact default names only; a user label is never touched', () => {
    expect(englishLibraryName('Okno 90 × 150')).toBe('Window 90 × 150');
    expect(englishLibraryName('Brama garażowa 260 × 212')).toBe('Garage door 260 × 212');
    expect(englishLibraryName('Ściana działowa 12 cm (cegła/silikat) (odwrócona)')).toBe('Partition 12 cm (brick/sand-lime) (mirrored)');
    expect(englishLibraryName('Drzwi do łazienki')).toBe('Drzwi do łazienki');
    expect(englishLibraryName('Okno w kuchni')).toBe('Okno w kuchni');
    expect(englishLibraryName('Moja ściana (odwrócona)')).toBe('Moja ściana (odwrócona)');
  });
});
