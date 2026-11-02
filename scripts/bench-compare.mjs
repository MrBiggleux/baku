// Compares benchmark results (scripts/bench.mjs) with the committed baseline (ADR 0008): a
// metric more than 20 % slower than the baseline fails, unless the difference stays within
// its noise (small values: a 0.5 ms engine case or a 17 ms frame jitter by a few ms).
//
//   node scripts/bench-compare.mjs                          # bench-results.json vs the baseline
//   node scripts/bench-compare.mjs results.json --baseline other.json
//   node scripts/bench-compare.mjs --update                 # the results become the baseline
//
// Every metric is "lower is better". Noise: `noise` of the baseline by metric (`ui.x_ms`), or
// by default 1 ms for the engine, 5 ms for the UI, 5 points for a percentage, 2 for a count.
// The logic is in scripts/lib/benchCompare.mjs (tested).
import { readFileSync, writeFileSync } from 'node:fs';
import { compare, formatReport, TARGETS } from './lib/benchCompare.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const update = args.includes('--update');
const baselinePath = option('--baseline') ?? 'docs/bench-baseline.json';
const resultsPath = args.find((a) => !a.startsWith('--')) ?? 'bench-results.json';

const results = JSON.parse(readFileSync(resultsPath, 'utf8'));

if (update) {
  let noise = {};
  try {
    noise = JSON.parse(readFileSync(baselinePath, 'utf8')).noise ?? {};
  } catch {
    // New baseline.
  }
  const { date, machine, browser, ui, engine } = results;
  writeFileSync(
    baselinePath,
    `${JSON.stringify({ date, machine, browser, ui, engine, noise }, null, 2)}\n`,
  );
  console.log(`Baseline ${baselinePath} updated from ${resultsPath}.`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const report = compare(baseline, results);
console.log(formatReport(report, baseline, results));
console.log('\nTargets of specification §11 (checked by hand on Windows before a release):');
for (const target of TARGETS) {
  const value = report.rows.find((r) => r.metric === target.metric)?.current;
  if (value === undefined) continue;
  console.log(
    `  ${value <= target.max ? 'ok  ' : 'over'} ${target.label}: ${value} ms (target < ${target.max} ms)`,
  );
}
if (report.regressions.length) {
  console.error(
    `\n${report.regressions.length} regression(s) of more than ${report.threshold * 100} %: ${report.regressions.join(', ')}`,
  );
  process.exit(1);
}
