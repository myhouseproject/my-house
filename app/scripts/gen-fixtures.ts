// Regenerates the cross-plugin JSON fixtures from the synthetic floor plan (producer → consumer fixtures).
// Usage: cd app && npx vite-node scripts/gen-fixtures.ts
import { writeFileSync } from 'node:fs';
import { pipelineFixtures } from '../src/sdk/pipeline';

const out = await pipelineFixtures();
for (const [path, value] of Object.entries(out)) {
  writeFileSync(new URL('../src/' + path, import.meta.url), JSON.stringify(value, null, 1) + '\n');
  console.log('wrote src/' + path);
}
