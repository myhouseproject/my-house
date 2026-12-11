// Phone detection for the 3D quality tier: Chrome's "Desktop site" widens the window on a phone, the screen stays small.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceTier, isPhone } from './viewer';

const env = (o: { coarse: boolean; w: number; h: number; sw: number; sh: number; ua?: string; mobile?: boolean }) => {
  vi.stubGlobal('window', { innerWidth: o.w, innerHeight: o.h, matchMedia: (q: string) => ({ matches: q.includes('coarse') ? o.coarse : false }) });
  vi.stubGlobal('screen', { width: o.sw, height: o.sh });
  vi.stubGlobal('navigator', { userAgent: o.ua ?? 'Mozilla/5.0 (X11; Linux x86_64)', ...(o.mobile !== undefined ? { userAgentData: { mobile: o.mobile } } : {}) });
};
afterEach(() => vi.unstubAllGlobals());

describe('deviceTier', () => {
  it('a phone is a phone, also with "Desktop site" on (980 px window, 393 px screen)', () => {
    env({ coarse: true, w: 393, h: 800, sw: 393, sh: 873 });
    expect(deviceTier()).toBe('low');
    env({ coarse: true, w: 980, h: 1990, sw: 393, sh: 873, ua: 'Mozilla/5.0 (X11; Linux x86_64)' });
    expect(deviceTier()).toBe('low');
  });
  it('a phone browser that says it is mobile counts, whatever it reports for the pointer', () => {
    env({ coarse: false, w: 980, h: 1990, sw: 980, sh: 1990, mobile: true });
    expect(isPhone()).toBe(true);
  });
  it('a desktop or a tablet keeps the full quality', () => {
    env({ coarse: false, w: 1440, h: 900, sw: 1440, sh: 900 });
    expect(deviceTier()).toBe('high');
    env({ coarse: true, w: 1024, h: 1366, sw: 1024, sh: 1366, ua: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' });
    expect(deviceTier()).toBe('high');
  });
});
