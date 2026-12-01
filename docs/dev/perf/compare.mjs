// Compare benchmark results with the main-branch baseline (E38-F02-S01): fails when a metric exceeds its budget;
// warns (does not fail) when it regressed by more than 20 % – where the change is also more than 5 % of the budget (shared runners: browser timings vary ±25 %), so runner noise on tiny
// timings (a 14 ms median moving by 2 ms) does not fail a PR. Writes a Markdown table
// with the trend (baseline → current) to $GITHUB_STEP_SUMMARY when set.
// Usage: node docs/dev/perf/compare.mjs current.json [baseline.json]   (several current files may be merged first)
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const [curPath, basePath] = process.argv.slice(2);
const read = p => (p && existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).results ?? {} : {});
const cur = read(curPath), base = read(basePath);
const rows = [], failures = [], warnings = [];
for (const [k, m] of Object.entries(cur)) {
  const b = base[k]?.value;
  // higher-is-better metrics (fps): the budget is a minimum and a regression is a drop
  const up = m.higherIsBetter ?? /fps/i.test(k + ' ' + (m.unit ?? ''));
  const sign = up ? -1 : 1;
  const delta = b ? sign * (m.value - b) / b : 0;
  const overBudget = up ? m.value < m.budget : m.value > m.budget;
  const regressed = b !== undefined && delta > 0.20 && sign * (m.value - b) > 0.05 * m.budget;
  if (overBudget) failures.push(`${k}: ${m.value} ${m.unit} ${up ? '<' : '>'} budget ${m.budget}`);
  if (regressed) warnings.push(`${k}: ${b} → ${m.value} ${m.unit} (${up ? '−' : '+'}${(delta * 100).toFixed(0)} %)`);
  rows.push(`| ${k} | ${b ?? '—'} | ${m.value} | ${b ? `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)} %` : 'new'} | ${m.budget} ${m.unit} | ${overBudget ? '✗' : regressed ? '⚠' : '✓'} |`);
}
const md = ['### Benchmarks (synthetic fixtures)', '', '| Metric | main | this run | trend | budget | |', '|---|---|---|---|---|---|', ...rows, '',
  failures.length ? `**Failed:**\n${failures.map(f => `- ${f}`).join('\n')}` : 'All budgets met.',
  warnings.length ? `**Trend warnings** (not failing – shared runners vary ±60 %):\n${warnings.map(f => `- ${f}`).join('\n')}` : '', ''].join('\n');
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
if (failures.length) process.exitCode = 1;
