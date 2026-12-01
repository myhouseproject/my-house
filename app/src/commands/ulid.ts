// ULID (https://github.com/ulid/spec): 48-bit ms time + 80-bit randomness, Crockford base32, monotonic per factory.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export interface UlidOptions { now?: () => number; random?: () => number }

export function createUlid(opts: UlidOptions = {}): () => string {
  const now = opts.now ?? Date.now;
  const random = opts.random ?? (() => {
    const b = new Uint8Array(1);
    crypto.getRandomValues(b);
    return b[0] / 256;
  });
  let lastTime = -1, lastRand: number[] = [];
  return () => {
    let t = now();
    if (t <= lastTime) {
      t = lastTime;
      // monotonic: increment the random part
      let i = lastRand.length - 1;
      while (i >= 0 && lastRand[i] === 31) { lastRand[i] = 0; i--; }
      if (i < 0) throw new Error('ULID overflow');
      lastRand[i]++;
    } else {
      lastTime = t;
      lastRand = Array.from({ length: 16 }, () => Math.floor(random() * 32) & 31);
    }
    let time = '', x = t;
    for (let i = 0; i < 10; i++) { time = ALPHABET[x % 32] + time; x = Math.floor(x / 32); }
    return time + lastRand.map(n => ALPHABET[n]).join('');
  };
}

export const ulid = createUlid();
export const isUlid = (s: string) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(s);
export function ulidTime(id: string): number {
  let t = 0;
  for (const ch of id.slice(0, 10)) t = t * 32 + ALPHABET.indexOf(ch);
  return t;
}
