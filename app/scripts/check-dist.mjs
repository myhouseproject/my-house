// Build guard (E37-F01-S01): fail when house data would be published with the app.
// Usage: node scripts/check-dist.mjs [dir]   (default: dist)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL(`../${process.argv[2] ?? 'dist'}/`, import.meta.url).pathname;
if (!existsSync(root)) { console.error(`check-dist: ${root} does not exist`); process.exit(2); }
const FORBIDDEN = [
  [/(^|\/)project\//, 'project folder'],
  [/(^|\/)sources\//, 'sources folder'],
  [/_manifest\.ya?ml$|(^|\/)manifest\.ya?ml$/, 'source manifest'],
  [/\.ya?ml$/i, 'YAML data file'],
  [/\.myhouse\.json$/i, 'project bundle'],
  [/\.(pdf|dwg|dxf|ifc|heic)$/i, 'document'],
  [/\.(jpe?g|png|webp|tiff?)$/i, 'image (app images must be SVG or inlined; photos are house data)'],
  [/(^|\/)blobs\//, 'blob store'],
];
// The one exception (owner decision 2026-12-08): the owner's house encrypted (myhouse.sealed/1, AES-GCM). It must be
// ciphertext only: no bundle fields, nothing readable.
const SEALED = 'house.sealed.json';
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const bytes = s => (typeof s === 'string' && B64.test(s) ? Buffer.from(s, 'base64') : null);
const sealedOk = f => {
  try {
    const v = JSON.parse(readFileSync(f, 'utf8'));
    if (Object.keys(v).sort().join(',') !== 'data,format,iv,kdf,rev,sealedAt' || v.format !== 'myhouse.sealed/1') return false;
    const k = v.kdf ?? {};
    if (Object.keys(k).sort().join(',') !== 'hash,iterations,name,salt' || k.name !== 'PBKDF2' || k.hash !== 'SHA-256' || !(k.iterations >= 600000)) return false;
    if (!/^[0-9a-f]{16}$/.test(v.rev) || Number.isNaN(Date.parse(v.sealedAt)) || !/^\d{4}-\d\d-\d\dT/.test(v.sealedAt)) return false;
    if (bytes(v.iv)?.length !== 12 || !((bytes(k.salt)?.length ?? 0) >= 16)) return false;
    const d = bytes(v.data);
    if (!d || d.length < 64 || d[0] === 0x7b || d[0] === 0x5b || (d[0] === 0x1f && d[1] === 0x8b)) return false;   // not JSON, not plain gzip
    // ciphertext is close to 8 bits of entropy per byte; text, JSON or base64 inside stays far below
    const n = new Array(256).fill(0); for (const b of d) n[b]++;
    const h = -n.reduce((t, c) => (c ? t + (c / d.length) * Math.log2(c / d.length) : t), 0);
    return h > 7.5;
  } catch { return false; }
};
const hits = [];
const walk = dir => { for (const n of readdirSync(dir)) { const f = join(dir, n); if (statSync(f).isDirectory()) walk(f); else { const rel = relative(root, f);
  if (n === SEALED) { if (!sealedOk(f)) hits.push(`${rel} (not a valid encrypted house file)`); continue; } for (const [re, why] of FORBIDDEN) if (re.test(rel)) { hits.push(`${rel} (${why})`); break; } } } };
walk(root);
if (hits.length) { console.error(`check-dist: house data must not be published (owner decision 2026-12-01):\n  ${hits.join('\n  ')}`); process.exit(1); }
console.log(`check-dist: ok – no house data in ${relative(process.cwd(), root) || root}`);
