import { describe, it, expect } from 'vitest';
import { roomCode, roomTitle } from './roomCode';

describe('roomCode', () => {
  it('follows the number for R-ids and keeps other ids', () => {
    expect(roomCode({ id: 'R01', number: 7 })).toBe('R07');
    expect(roomCode({ id: 'R101', number: 101 })).toBe('R101');
    expect(roomCode({ id: 'LAZ', number: 7 })).toBe('LAZ');
    expect(roomCode({ id: 'R03' })).toBe('R03');
    expect(roomCode({ number: 4 })).toBeUndefined();
  });
  it('roomTitle reads code then name', () => {
    expect(roomTitle({ id: 'R01', number: 7, name: 'Bathroom' })).toBe('R07 Bathroom');
    expect(roomTitle({ id: 'R01', number: 7 })).toBe('R07');
    expect(roomTitle({ name: 'Bathroom' })).toBe('Bathroom');
    expect(roomTitle({ id: 'LAZ', name: 'LAZ' })).toBe('LAZ');
  });
});
