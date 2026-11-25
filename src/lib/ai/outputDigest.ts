// What the AI is sent to explain an Output channel ("Explain with AI", store/aiChat.ts
// `explainOutput`): not the raw lines (a build prints thousands, the same warning once per
// project) but a digest within a budget: what ran and how it ended, the unique errors, the
// warnings grouped by code, the failing tests with their message, and the last lines. Pure and
// tested (outputDigest.test.ts).
import type { OutputEntry } from '../types';

/** What kind of run the output comes from: it picks the instructions (prompts.ts). */
export type OutputKind = 'build' | 'restore' | 'tests' | 'npm' | 'generic';

export interface OutputSource {
  label: string;
  /** Channel kind (store/output.ts). */
  channel: 'task' | 'build' | 'debug';
  status: 'starting' | 'running' | 'succeeded' | 'failed' | 'stopped';
  exitCode?: number | null;
  durationMs?: number;
  cwd: string;
  lines: readonly OutputEntry[];
}

export interface OutputDigest {
  kind: OutputKind;
  failed: boolean;
  errors: number;
  warnings: number;
  /** The digest, in sections (sent inside an `<output>` tag). */
  text: string;
}

const isError = (e: OutputEntry) => e.level === 'ERROR' || e.level === 'FATAL';
const isWarning = (e: OutputEntry) => e.level === 'WARN';
const COMPILER = /^(CS|BC|FS|MSB|NETSDK|TS|NG|CA|IDE|RZ|BL)\d+$/i;
const NUGET = /^NU\d{4}$/i;

/** Failing tests in the output of `dotnet test` (VSTest, MTP), xUnit, Jest / Vitest. */
const TEST_FAILED = [
  /^\s*Failed\s+(\S.*?)(?:\s+\[[^\]]*\])?\s*$/, // VSTest: `  Failed Shop.Tests.OrderTests.Total [12 ms]`
  /^\s*failed\s+(\S.*?)\s+\(\d/, // MTP: `failed Shop.Tests.OrderTests.Total (12ms)`
  /^\s*\[xUnit\.net [^\]]*\]\s+(\S.*?)\s+\[FAIL\]\s*$/,
  /^\s*(?:×|✕|✗)\s+(\S.*?)(?:\s+\d+\s*ms)?\s*$/, // Vitest / Jest
  /^\s*●\s+(\S.*?)\s*$/, // Jest: `● OrderService › computes the total`
];
const TEST_MARKERS =
  /Total tests:|Test Run Failed|Failed!\s+-\s+Failed:|Passed!\s+-\s+Failed:|Tests?\s+(?:run|summary)|\bTest Files\b|\bTests:\s+\d|\[FAIL\]|\bvitest\b|\bjest\b/i;
const NPM = /npm ERR!|npm error|ERR_PNPM|\byarn (?:error|run v)|ELIFECYCLE/;
const RESTORE =
  /error NU\d{4}|Unable to load the service index|Unable to find package|Restore failed|Échec de la restauration/i;

/** The kind of run, from the channel and what it printed. */
export function outputKind(source: Pick<OutputSource, 'channel' | 'lines'>): OutputKind {
  const errors = source.lines.filter(isError);
  if (errors.some((e) => e.code && NUGET.test(e.code)) || errors.some((e) => RESTORE.test(e.text)))
    return 'restore';
  if (errors.some((e) => e.code && COMPILER.test(e.code))) return 'build';
  const text = (e: OutputEntry) => e.text;
  if (source.lines.some((e) => TEST_MARKERS.test(text(e)))) return 'tests';
  if (source.lines.some((e) => NPM.test(text(e)))) return 'npm';
  if (source.channel === 'build') return 'build';
  return 'generic';
}

/** A diagnostic in one line: `Data/Order.cs(12,5): error CS0103: …  [Shop.Data]`. */
function diagnosticLine(e: OutputEntry, severity: string): string {
  const where = e.file
    ? `${e.file}${e.line ? `(${e.line}${e.column ? `,${e.column}` : ''})` : ''}: `
    : '';
  const code = e.code ? ` ${e.code}` : '';
  const project = e.project ? `  [${projectName(e.project)}]` : '';
  return `${where}${severity}${code}: ${(e.message ?? e.text).trim()}${project}`;
}

const projectName = (path: string) =>
  path
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/\.(cs|vb|fs)proj$/i, '');

/** The unique errors (the same one printed by several targets or passes counts once). */
function errorSection(lines: readonly OutputEntry[], max: number): string[] {
  const seen = new Map<string, { line: string; count: number }>();
  for (const e of lines) {
    if (!isError(e)) continue;
    const key = `${e.code}|${e.file}|${e.line}|${(e.message ?? e.text).trim()}`;
    const known = seen.get(key);
    if (known) known.count++;
    else seen.set(key, { line: diagnosticLine(e, 'error'), count: 1 });
  }
  const all = [...seen.values()];
  const shown = all.slice(0, max).map((e) => (e.count > 1 ? `${e.line}  (×${e.count})` : e.line));
  if (all.length > max) shown.push(`[… ${all.length - max} other errors]`);
  return shown;
}

/** Warnings grouped by code: one sample, how many, in which projects. */
function warningSection(lines: readonly OutputEntry[], max: number): string[] {
  const groups = new Map<string, { sample: OutputEntry; count: number; projects: Set<string> }>();
  for (const e of lines) {
    if (!isWarning(e)) continue;
    const key = e.code ?? (e.message ?? e.text).trim().slice(0, 80);
    const group = groups.get(key) ?? { sample: e, count: 0, projects: new Set<string>() };
    group.count++;
    if (e.project) group.projects.add(projectName(e.project));
    groups.set(key, group);
  }
  const all = [...groups.values()].sort((a, b) => b.count - a.count);
  const shown = all.slice(0, max).map(({ sample, count, projects }) => {
    const names = [...projects];
    const where =
      names.length > 3
        ? ` in ${names.length} projects (${names.slice(0, 3).join(', ')}…)`
        : names.length
          ? ` in ${names.join(', ')}`
          : '';
    const line = diagnosticLine({ ...sample, project: undefined }, 'warning');
    return count > 1
      ? `${line}  (×${count}${where})`
      : `${line}${where ? ` (${where.trim()})` : ''}`;
  });
  if (all.length > max) shown.push(`[… ${all.length - max} other kinds of warnings]`);
  return shown;
}

/** Each failing test with the lines that follow it (message, expected / actual, stack). */
function testSection(lines: readonly OutputEntry[], maxTests: number, maxLines: number): string[] {
  const out: string[] = [];
  let tests = 0;
  for (let i = 0; i < lines.length && tests < maxTests; i++) {
    const text = lines[i].text;
    const name = TEST_FAILED.map((re) => re.exec(text)?.[1]).find(Boolean);
    if (!name || /^\d+$/.test(name) || /^Failed:\s/i.test(text.trim())) continue;
    tests++;
    out.push(`- ${name.trim()}`);
    for (let j = i + 1; j < lines.length && j <= i + maxLines; j++) {
      const next = lines[j].text;
      if (TEST_FAILED.some((re) => re.test(next)) || /^\s*(Passed|Skipped)\s/.test(next)) break;
      if (next.trim()) out.push(`    ${next.trimEnd()}`);
      i = j;
    }
  }
  return out;
}

/**
 * The text of the last lines (the summary of most tools), without the blank ones nor the coded
 * diagnostics already listed above (a build ends with each warning printed again).
 */
function tail(lines: readonly OutputEntry[], count: number): string[] {
  const kept: string[] = [];
  for (let i = lines.length - 1; i >= 0 && kept.length < count; i--) {
    const e = lines[i];
    if (e.text.trim() && !(e.code && (isError(e) || isWarning(e)))) kept.push(e.text.trimEnd());
  }
  return kept.reverse();
}

/** Lines around the first errors that carry no location (a script's stack, a tool's failure). */
function contextOfErrors(lines: readonly OutputEntry[], max: number): string[] {
  const out: string[] = [];
  const first = lines.findIndex((e) => isError(e) && !e.file);
  if (first < 0) return out;
  for (let i = Math.max(0, first - 5); i < lines.length && out.length < max; i++)
    if (lines[i].text.trim()) out.push(lines[i].text.trimEnd());
  return out;
}

/** Cuts a section to what is left of the budget. */
function fit(title: string, lines: string[], left: number): string {
  if (!lines.length || left <= title.length + 4) return '';
  let text = `## ${title}\n${lines.join('\n')}`;
  if (text.length > left) {
    const cut = text.length - left;
    text = `${text.slice(0, left)}\n[… ${cut} characters not sent]`;
  }
  return text;
}

/** The digest of a channel within `budget` characters (the context share of the model). */
export function outputDigest(source: OutputSource, budget = 24_000): OutputDigest {
  const { lines } = source;
  const kind = outputKind(source);
  const failed = source.status === 'failed';
  const errors = lines.filter(isError).length;
  const warnings = lines.filter(isWarning).length;
  const status =
    source.status === 'failed'
      ? `failed${source.exitCode != null ? ` (exit code ${source.exitCode})` : ''}`
      : source.status;
  const header = [
    `Run: ${source.label}`,
    `Kind: ${kind}`,
    `Status: ${status}${source.durationMs != null ? `, after ${(source.durationMs / 1000).toFixed(1)} s` : ''}`,
    `Working folder: ${source.cwd}`,
    `Lines: ${lines.length}, errors: ${errors}, warnings: ${warnings}`,
  ].join('\n');

  const sections: [string, string[]][] = [
    ['Errors (unique)', errorSection(lines, 40)],
    ...(kind === 'tests'
      ? [['Failing tests', testSection(lines, 8, 30)] as [string, string[]]]
      : []),
    ['Output around the first error', errors ? contextOfErrors(lines, 30) : []],
    ['Warnings (grouped by code)', warningSection(lines, 15)],
    ['Last lines', tail(lines, failed ? 40 : 25)],
  ];
  let left = budget - header.length;
  const parts = [header];
  for (const [title, body] of sections) {
    const text = fit(title, body, left);
    if (!text) continue;
    parts.push(text);
    left -= text.length + 2;
  }
  return { kind, failed, errors, warnings, text: parts.join('\n\n') };
}
