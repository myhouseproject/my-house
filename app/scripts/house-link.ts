// Make the private link that opens the owner's house in any browser (owner decision 2026-12-08). The bundle travels
// in the URL fragment (`#/house/…`), which browsers never send to a server, so nothing is published or committed.
// Run it outside the repo's data rules: the bundle and the printed link stay in the owner's private files and chat.
// Usage: npm run house-link -- <bundle.myhouse.json> [site=https://myhouseproject.github.io/my-house/]
import { readFileSync } from 'node:fs';
import { parseBundle } from '../src/store/bundle';
import { encodeHouse, HOUSE_PREFIX } from '../src/shell/owner/house';

const [input, site = 'https://myhouseproject.github.io/my-house/'] = process.argv.slice(2).filter(a => a !== '--');
if (!input) { console.error('usage: house-link <bundle.myhouse.json> [site]'); process.exit(2); }
const text = readFileSync(input, 'utf8');
parseBundle(text);                                   // refuse anything that is not a project bundle
const base = site.replace(/#.*$/, '').replace(/([^/])$/, '$1/');
const link = `${base}${HOUSE_PREFIX}${await encodeHouse(text)}`;
console.error(`house-link: ${Math.round(link.length / 1024)} KB link`);
console.log(link);
