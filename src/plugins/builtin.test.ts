// The built-in CodeQL and SonarQube plugins (issue #52): their texts in the three languages, and
// their logic against a fake `baku` (no worker, no engine): which services and programs they
// call, in which order, what they publish. The end-to-end run in demo mode is demo.test.ts.
import { ANALYSIS_ERROR_CODES } from '@bestiaire/analysis';
import { describe, expect, it } from 'vitest';
import type { FindingsBatch, PluginManifest } from '@baku/plugin-api';
import { translate, type MessageKey } from '../i18n';
import { ANALYSIS_PLUGINS } from '../lib/backend/demoAnalysis';

/* ── Texts ───────────────────────────────────────────────────────────────── */

const keysOfManifest = (manifest: PluginManifest) =>
  [...JSON.stringify(manifest).matchAll(/"%([^%"]+)%"/g)].map((m) => m[1]);
const keysOfCode = (code: string) => [...code.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]);

describe('texts of the built-in analysis plugins', () => {
  for (const plugin of ANALYSIS_PLUGINS)
    it(`${plugin.manifest.id}: same keys in fr, en, sr, and every key used exists`, () => {
      const en = Object.keys(plugin.locales.en).sort();
      expect(Object.keys(plugin.locales.fr).sort()).toEqual(en);
      expect(Object.keys(plugin.locales.sr).sort()).toEqual(en);
      for (const key of [...keysOfManifest(plugin.manifest), ...keysOfCode(plugin.code)])
        expect(plugin.locales.en[key], key).toBeTruthy();
      for (const language of ['fr', 'sr'])
        for (const [key, text] of Object.entries(plugin.locales.en)) {
          const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
          expect(vars(plugin.locales[language][key]), `${language}: ${key}`).toBe(vars(text));
        }
    });

  it('the keys built at run time exist', () => {
    const sonar = ANALYSIS_PLUGINS[1].locales.en;
    for (const status of ['ok', 'warn', 'error', 'none'])
      expect(sonar[`gate.${status}`]).toBeTruthy();
    const codeql = ANALYSIS_PLUGINS[0].locales.en;
    for (const key of [
      'language.csharp',
      'language.javascript-typescript',
      'via.setting',
      'via.path',
      'via.gh',
      'action.false-positive',
      'action.wont-fix',
      'action.used-in-tests',
    ])
      expect(codeql[key], key).toBeTruthy();
  });

  it('Baku translates every error code of the kit’s analyses', () => {
    for (const language of ['fr', 'en', 'sr'] as const)
      for (const code of ANALYSIS_ERROR_CODES) {
        const key = `errors.${code}` as MessageKey;
        expect(translate(language, key), `${language}: ${code}`).not.toBe(key);
      }
  });

  it('the permissions of the built-in plugins have their own texts', () => {
    for (const service of ['sarif', 'codeql', 'sonar', 'github'])
      for (const language of ['fr', 'en', 'sr'] as const) {
        const key = `plugins.permissions.service.${service}` as MessageKey;
        expect(translate(language, key)).not.toBe(key);
      }
  });
});

/* ── Logic, against a fake `baku` ─────────────────────────────────────────── */

type Handler = (...args: never[]) => unknown;
interface Fake {
  calls: string[];
  processes: { program: string; args: string[]; cwd?: string; secretEnv?: object }[];
  findings: Record<string, FindingsBatch>;
  messages: [string, string][];
  status: Record<string, { text: string; tone?: string } | null>;
  commands: Record<string, Handler>;
  actions: Record<string, Handler>;
  events: Record<string, Handler>;
}

/** Activates a plugin's worker module with a fake API; `services` answers the core services. */
function activate(
  index: number,
  services: (service: string, method: string, params: Record<string, unknown>) => unknown,
  options: {
    settings?: Record<string, unknown>;
    exit?: (program: string, args: string[]) => number;
    output?: (program: string, args: string[]) => string;
  } = {},
): Fake {
  const plugin = ANALYSIS_PLUGINS[index];
  const fake: Fake = {
    calls: [],
    processes: [],
    findings: {},
    messages: [],
    status: {},
    commands: {},
    actions: {},
    events: {},
  };
  const t = (key: string, params: Record<string, string | number> = {}) =>
    (plugin.locales.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));
  const dispose = { dispose() {} };
  const token = () => {
    let cancelled = false;
    const listeners: (() => void)[] = [];
    return {
      token: {
        get cancelled() {
          return cancelled;
        },
        onCancelled: (l: () => void) => (listeners.push(l), dispose),
      },
      cancel() {
        cancelled = true;
        listeners.forEach((l) => l());
      },
    };
  };
  const baku = {
    l10n: { language: 'en', t },
    cancellation: { source: token },
    commands: { register: (id: string, h: Handler) => ((fake.commands[id] = h), dispose) },
    window: {
      showMessage: async (level: string, text: string) => void fake.messages.push([level, text]),
      openUrl: async () => true,
      confirm: async () => true,
    },
    output: { append() {}, clear() {}, show() {} },
    status: {
      set: (id: string, item: { text: string; tone?: string } | null) => (fake.status[id] = item),
    },
    settings: {
      get: (key: string) => options.settings?.[key],
      all: () => ({}),
      onChange: () => dispose,
    },
    services: {
      call: async (service: string, method: string, params: Record<string, unknown>) => {
        fake.calls.push(`${service}.${method}`);
        return structuredClone(services(service, method, params ?? {}));
      },
    },
    processes: {
      run: async (request: {
        program: string;
        args: string[];
        cwd?: string;
        secretEnv?: object;
      }) => {
        fake.processes.push(request);
        return {
          exitCode: options.exit?.(request.program, request.args) ?? 0,
          killed: false,
          durationMs: 10,
          output: options.output?.(request.program, request.args) ?? '',
        };
      },
    },
    findings: {
      set: async (id: string, batch: FindingsBatch) => void (fake.findings[id] = batch),
      clear: async () => {},
      onAction: (id: string, h: Handler) => ((fake.actions[id] = h), dispose),
    },
    views: { register: () => dispose, refresh() {} },
    events: { on: (name: string, h: Handler) => ((fake.events[name] = h), dispose) },
  };
  let definition: { activate(b: unknown): void } | null = null;
  new Function('definePlugin', plugin.code)((d: { activate(b: unknown): void }) => {
    definition = d;
  });
  definition!.activate(baku);
  return fake;
}

const finding = (id: string, path: string) => ({
  id,
  ruleId: 'cs/sql-injection',
  message: 'm',
  locations: [{ path, startLine: 1 }],
});

/** Answers of the `codeql` service: no database yet for C#. */
function codeqlServices(log: { onlyPaths?: unknown }) {
  const databases = new Set<string>();
  return (service: string, method: string, params: Record<string, unknown>): unknown => {
    if (service === 'codeql')
      switch (method) {
        case 'locate':
          return { program: 'gh', prefix: ['codeql'], path: '/usr/bin/gh', via: 'gh' };
        case 'version':
          return { program: 'gh', args: ['codeql', 'version', '--format=json'] };
        case 'parseVersion':
          return { major: 2, minor: 19, patch: 3, text: '2.19.3' };
        case 'detectLanguages':
          return ['csharp', 'javascript-typescript'];
        case 'createDatabase':
          databases.add(String(params.language));
          return { program: 'gh', args: ['codeql', 'database', 'create', String(params.language)] };
        case 'analyze':
          if (!databases.has(String(params.language)) && params.language === 'csharp')
            throw { code: 'not-found', subject: 'databases/csharp' };
          return {
            program: 'gh',
            args: ['codeql', 'database', 'analyze', String(params.language)],
            sarif: `results/${params.language}.sarif`,
          };
      }
    if (service === 'sarif') {
      log.onlyPaths = params.onlyPaths;
      return {
        rules: [{ id: 'cs/sql-injection' }],
        findings: [finding('0:0', 'src/A.cs')],
        truncated: false,
      };
    }
    if (service === 'github' && method === 'alerts')
      return {
        rules: [],
        findings: [finding('gh-7', 'src/A.cs')],
        repo: 'acme/shop',
        ref: null,
      };
    if (service === 'github' && method === 'update')
      return { number: params.number, state: params.state };
    throw { code: 'not-found', subject: `${service}.${method}` };
  };
}

describe('CodeQL plugin', () => {
  it('finds the CLI, creates the missing database, analyses, publishes the findings', async () => {
    const log: { onlyPaths?: unknown } = {};
    const fake = activate(0, codeqlServices(log), {
      output: (_, args) => (args.includes('version') ? '{"version":"2.19.3"}' : ''),
    });
    await fake.commands.analyze();
    expect(fake.calls).toEqual([
      'codeql.locate',
      'codeql.version',
      'codeql.parseVersion',
      'codeql.detectLanguages',
      'codeql.analyze',
      'codeql.createDatabase',
      'codeql.analyze',
      'sarif.read',
      'codeql.analyze',
      'sarif.read',
    ]);
    // Every CodeQL run starts in the plugin's cache, with the `gh codeql` prefix.
    expect(fake.processes.map((p) => [p.program, p.args.slice(0, 3).join(' '), p.cwd])).toEqual([
      ['gh', 'codeql version --format=json', '${cache}'],
      ['gh', 'codeql database create', '${cache}'],
      ['gh', 'codeql database analyze', '${cache}'],
      ['gh', 'codeql database analyze', '${cache}'],
    ]);
    // Ids unique across the languages.
    expect(fake.findings.local.findings.map((f) => f.id)).toEqual([
      'csharp:0:0',
      'javascript-typescript:0:0',
    ]);
    expect(fake.status.codeql).toMatchObject({ text: 'CodeQL 2.19.3 · 2', tone: 'warning' });
  });

  it('analyses the changed files only', async () => {
    const log: { onlyPaths?: unknown } = {};
    const fake = activate(0, codeqlServices(log), {
      settings: { languages: 'csharp', baseRef: 'origin/main' },
      output: (program, args) =>
        program === 'git' && args[0] === 'diff' ? 'src/A.cs\nsrc/B.cs\n' : '',
    });
    await fake.commands.analyzeChanged();
    const git = fake.processes.filter((p) => p.program === 'git').map((p) => p.args.join(' '));
    expect(git).toEqual([
      'diff --name-only --relative HEAD',
      'ls-files --others --exclude-standard',
      'diff --name-only --relative origin/main...HEAD',
    ]);
    expect(log.onlyPaths).toEqual(['src/A.cs', 'src/B.cs']);
  });

  it('stops at a failed step and says so once', async () => {
    const fake = activate(0, codeqlServices({}), {
      settings: { languages: 'csharp' },
      exit: (_, args) => (args.includes('create') ? 2 : 0),
    });
    await fake.commands.createDatabase();
    expect(fake.messages.filter(([level]) => level === 'error')).toHaveLength(1);
    expect(fake.status.codeql).toMatchObject({ tone: 'danger' });
  });

  it('shows the GitHub alerts and dismisses one', async () => {
    const fake = activate(0, codeqlServices({}));
    await fake.commands.alerts();
    expect(fake.findings.github.findings).toHaveLength(1);
    await (fake.actions.dismissFalsePositive as (f: unknown) => Promise<void>)(
      finding('gh-7', 'x'),
    );
    expect(fake.calls).toContain('github.update');
  });
});

function sonarServices(task = 'success') {
  return (service: string, method: string): unknown => {
    switch (method) {
      case 'scanner':
        return 'dotnet';
      case 'begin':
        return {
          program: 'dotnet',
          args: ['sonarscanner', 'begin'],
          secretEnv: { SONAR_TOKEN: 'token' },
        };
      case 'build':
        return { program: 'dotnet', args: ['build', '--no-incremental'], secretEnv: {} };
      case 'end':
        return {
          program: 'dotnet',
          args: ['sonarscanner', 'end'],
          secretEnv: { SONAR_TOKEN: 'token' },
        };
      case 'waitTask':
        return { task: { status: task, errorMessage: 'boom' }, gate: { status: 'error' } };
      case 'findings':
        return {
          project: 'acme',
          target: { branch: 'main' },
          fallback: false,
          gate: { status: 'error', conditions: [] },
          issues: { rules: [], findings: [finding('I1', 'a.cs')], total: 1, truncated: false },
          hotspots: { rules: [], findings: [], total: 0, truncated: false },
        };
      case 'transition':
      case 'reviewHotspot':
        return {};
      case 'assign':
        return { assignee: 'ana' };
    }
    throw { code: 'not-found', subject: `${service}.${method}` };
  };
}

describe('SonarQube plugin', () => {
  it('runs begin, build and end with the token as SONAR_TOKEN, waits, refreshes', async () => {
    const fake = activate(1, sonarServices());
    await fake.commands.analyze();
    expect(fake.processes.map((p) => p.args.join(' '))).toEqual([
      'sonarscanner begin',
      'build --no-incremental',
      'sonarscanner end',
    ]);
    expect(fake.processes[0].secretEnv).toEqual({ SONAR_TOKEN: 'token' });
    expect(fake.calls).toEqual([
      'sonar.scanner',
      'sonar.begin',
      'sonar.build',
      'sonar.end',
      'sonar.waitTask',
      'sonar.findings',
    ]);
    expect(fake.findings.issues.findings).toHaveLength(1);
    expect(fake.status.gate).toMatchObject({ text: 'Quality gate: Failed', tone: 'danger' });
  });

  it('reports a task the server failed, without refreshing', async () => {
    const fake = activate(1, sonarServices('failed'));
    await fake.commands.analyze();
    expect(fake.calls).not.toContain('sonar.findings');
    expect(fake.messages[0][0]).toBe('error');
  });

  it('acts on an issue, then refreshes', async () => {
    const fake = activate(1, sonarServices());
    await (fake.actions.falsePositive as (f: unknown) => Promise<void>)(finding('I1', 'a.cs'));
    await (fake.actions.hotspotSafe as (f: unknown) => Promise<void>)(finding('H1', 'a.cs'));
    expect(fake.calls).toEqual([
      'sonar.transition',
      'sonar.findings',
      'sonar.reviewHotspot',
      'sonar.findings',
    ]);
  });
});
