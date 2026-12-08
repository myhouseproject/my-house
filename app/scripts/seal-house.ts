// Seal the owner's house for publishing (owner decision 2026-12-08): encrypt a .myhouse.json bundle into
// public/house.sealed.json. The passphrase comes from HOUSE_PASSPHRASE and is never written anywhere. A new version
// sealed with the same passphrase keeps the published salt, so unlocked browsers import it without asking again.
// Usage: HOUSE_PASSPHRASE=… npm run seal-house -- <bundle.myhouse.json> [out=public/house.sealed.json]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseBundle } from '../src/store/bundle';
import { keepKeyOf, seal } from '../src/shell/owner/seal';

const [input, out = 'public/house.sealed.json'] = process.argv.slice(2).filter(a => a !== '--');
const pass = process.env.HOUSE_PASSPHRASE ?? '';
if (!input) { console.error('usage: seal-house <bundle.myhouse.json> [out]'); process.exit(2); }
if (pass.trim().length < 20) { console.error('seal-house: HOUSE_PASSPHRASE must be at least 20 characters'); process.exit(2); }
const text = readFileSync(input, 'utf8');
parseBundle(text);                                   // refuse anything that is not a project bundle
// same passphrase as the published file → same salt and key, so browsers that unlocked it load this version by themselves
const keep = existsSync(out) ? await keepKeyOf(JSON.parse(readFileSync(out, 'utf8')) as unknown, pass) : {};
const s = await seal(text, pass, keep);
if (!keep.salt) console.log('seal-house: new key (no published file opens with this passphrase) – every browser asks for the passphrase once');
writeFileSync(out, JSON.stringify(s) + '\n');
console.log(`seal-house: ${out} rev ${s.rev} (${Math.round(s.data.length / 1024)} KB)`);
