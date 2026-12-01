// Turns nightly findings into GitHub issues, one per fingerprint ("[nightly] <fingerprint>"), deduplicated:
// an open issue with the same fingerprint gets a comment instead of a new issue. Uses the gh CLI (GH_TOKEN).
// Inputs: /tmp/findings.json (nightly.test.ts), /tmp/cli-validate.json, /tmp/cli-compute.json, step outcomes in env.
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const read = p => { try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined; } catch { return undefined; } };
const findings = [];
for (const f of read('/tmp/findings.json')?.findings ?? []) if (f.severity === 'error') findings.push({ fp: f.id, body: `${f.workspace}${f.component ? ' › ' + f.component : ''}: ${f.message}` });
const cliFindings = v => (Array.isArray(v) ? v : v?.findings ?? []);
for (const f of cliFindings(read('/tmp/cli-validate.json'))) if (f.severity === 'error') findings.push({ fp: `cli-validate:${(f.message ?? '').replace(/[0-9a-f]{8,}/g, '…').slice(0, 80)}`, body: JSON.stringify(f) });
for (const [step, outcome] of [['nightly validation test', process.env.SYNTH], ['CLI validate', process.env.VALIDATE], ['CLI compute', process.env.COMPUTE], ['command fuzz', process.env.FUZZ]])
  if (outcome === 'failure' && !findings.some(f => f.fp.startsWith(step))) findings.push({ fp: `${step} failed`, body: `The step "${step}" failed – see the run log.` });

const gh = args => execFileSync('gh', args, { encoding: 'utf8' });
const seen = new Set();
if (process.env.GH_TOKEN && findings.length) { try { gh(['label', 'create', 'nightly', '--color', 'B45309', '--description', 'Nightly synthetic validation', '--force']); } catch { /* label exists or no rights */ } }
for (const f of findings) {
  if (seen.has(f.fp)) continue;
  seen.add(f.fp);
  const title = `[nightly] ${f.fp}`.slice(0, 200);
  const body = `${f.body}\n\nRun: ${process.env.RUN_URL ?? ''}\n\n_Synthetic workspaces only – no house data._`;
  if (!process.env.GH_TOKEN) { console.log(`would report: ${title}\n  ${f.body}`); continue; }
  const open = JSON.parse(gh(['issue', 'list', '--state', 'open', '--search', `"${title.replace(/"/g, '')}" in:title`, '--json', 'number,title']))
    .find(i => i.title === title);
  if (open) gh(['issue', 'comment', String(open.number), '--body', `Still failing.\n\n${body}`]);
  else gh(['issue', 'create', '--title', title, '--body', body, '--label', 'nightly']).toString();
  console.log(`${open ? 'updated' : 'opened'}: ${title}`);
}
console.log(`${findings.length} finding(s), ${seen.size} fingerprint(s)`);
if (findings.length) process.exitCode = 1;
