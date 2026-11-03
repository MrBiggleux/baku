// Demo engine: the built-in CodeQL and SonarQube plugins (issue #52), with their real manifests,
// workers and texts (src-tauri/resources/plugins/), and simulated tools behind them: the core
// services `codeql`, `sonar` and `github` (answers shaped as the Rust services give them), the
// CodeQL CLI, git, the SonarQube scanners and server. No real tool runs in the demo.
import type { FindingsBatch, PluginManifest } from '@baku/plugin-api';
import codeqlManifest from '../../../src-tauri/resources/plugins/codeql/baku-plugin.json?raw';
import codeqlSource from '../../../src-tauri/resources/plugins/codeql/main.js?raw';
import codeqlEn from '../../../src-tauri/resources/plugins/codeql/locales/en.json?raw';
import codeqlFr from '../../../src-tauri/resources/plugins/codeql/locales/fr.json?raw';
import codeqlSr from '../../../src-tauri/resources/plugins/codeql/locales/sr.json?raw';
import sonarManifest from '../../../src-tauri/resources/plugins/sonarqube/baku-plugin.json?raw';
import sonarSource from '../../../src-tauri/resources/plugins/sonarqube/main.js?raw';
import sonarEn from '../../../src-tauri/resources/plugins/sonarqube/locales/en.json?raw';
import sonarFr from '../../../src-tauri/resources/plugins/sonarqube/locales/fr.json?raw';
import sonarSr from '../../../src-tauri/resources/plugins/sonarqube/locales/sr.json?raw';
import { addDemoSimulation, demoLine, type DemoSimulation } from './demoProcess';

export interface DemoBuiltin {
  manifest: PluginManifest;
  code: string;
  locales: Record<string, Record<string, string>>;
}

const locales = (en: string, fr: string, sr: string) => ({
  en: JSON.parse(en) as Record<string, string>,
  fr: JSON.parse(fr) as Record<string, string>,
  sr: JSON.parse(sr) as Record<string, string>,
});

/** The built-in analysis plugins, as the app bundles them. */
export const ANALYSIS_PLUGINS: DemoBuiltin[] = [
  {
    manifest: JSON.parse(codeqlManifest) as PluginManifest,
    code: codeqlSource,
    locales: locales(codeqlEn, codeqlFr, codeqlSr),
  },
  {
    manifest: JSON.parse(sonarManifest) as PluginManifest,
    code: sonarSource,
    locales: locales(sonarEn, sonarFr, sonarSr),
  },
];

const SHOP = '/demo/contoso-shop';
const CACHE = '/demo/.cache/plugins/baku.codeql';
const ORDERS = 'src/Contoso.Shop.Api/Controllers/OrdersController.cs';
const PRODUCTS = 'src/Contoso.Shop.Api/Controllers/ProductsController.cs';

/* ── CodeQL: SARIF of the simulated analyses, as `sarif.read` gives it ──── */

const CODEQL_CSHARP: FindingsBatch = {
  rules: [
    {
      id: 'cs/sql-injection',
      name: 'SqlInjection',
      shortDescription: 'SQL query built from user-controlled sources',
      securitySeverity: 8.8,
      level: 'error',
      tags: ['security', 'external/cwe/cwe-089'],
      helpUri: 'https://codeql.github.com/codeql-query-help/csharp/cs-sql-injection/',
      helpMarkdown:
        '# SQL query built from user-controlled sources\n\nIf a SQL query is built from user-provided data without sufficient sanitization, a malicious user may be able to run commands that exfiltrate, tamper with, or destroy data.\n\n## Recommendation\n\nUse a parameterised query, or the query builder of Entity Framework:\n\n```csharp\nvar products = db.Products.Where(p => EF.Functions.Like(p.Name, pattern));\n```\n\n## References\n\n- OWASP: SQL Injection Prevention Cheat Sheet\n- CWE-89',
    },
    {
      id: 'cs/log-forging',
      name: 'LogForging',
      shortDescription: 'Log entries created from user input',
      securitySeverity: 7.8,
      level: 'error',
      tags: ['security', 'external/cwe/cwe-117'],
      helpMarkdown:
        '# Log entries created from user input\n\nForged log entries can mislead whoever reads them. Remove the line breaks of user input before logging it, or log it as a structured property.',
    },
    {
      id: 'cs/web/missing-token-validation',
      name: 'MissingAntiForgeryTokenValidation',
      shortDescription: 'Missing cross-site request forgery token validation',
      securitySeverity: 8.8,
      level: 'error',
      tags: ['security', 'external/cwe/cwe-352'],
      helpMarkdown:
        '# Missing CSRF token validation\n\nA `POST` action without `[ValidateAntiForgeryToken]` can be triggered by another site in the user’s browser.',
    },
    {
      id: 'cs/useless-assignment-to-local',
      name: 'UselessAssignmentToLocal',
      shortDescription: 'Useless assignment to local variable',
      level: 'warning',
      tags: ['maintainability', 'external/cwe/cwe-563'],
      helpMarkdown: '# Useless assignment to local variable\n\nThe value is never read.',
    },
  ],
  findings: [
    {
      id: '0:0',
      ruleId: 'cs/sql-injection',
      level: 'error',
      message: 'This query depends on this ASP.NET Core MVC action method parameter.',
      securitySeverity: 8.8,
      locations: [{ path: PRODUCTS, startLine: 15, startColumn: 20, endColumn: 80 }],
      codeFlows: [
        {
          steps: [
            {
              path: PRODUCTS,
              startLine: 13,
              startColumn: 53,
              endColumn: 66,
              message: 'query : String',
            },
            {
              path: PRODUCTS,
              startLine: 15,
              startColumn: 61,
              endColumn: 72,
              message: '$"..." : String',
            },
            {
              path: PRODUCTS,
              startLine: 15,
              startColumn: 20,
              endColumn: 80,
              message: 'call to method Like',
            },
          ],
        },
      ],
      fingerprints: { primaryLocationLineHash: '5f2a9c1e7d3b4a60:1' },
    },
    {
      id: '0:1',
      ruleId: 'cs/log-forging',
      level: 'error',
      message: 'This log entry depends on a user-provided value.',
      securitySeverity: 7.8,
      locations: [{ path: ORDERS, startLine: 48, startColumn: 9, endColumn: 104 }],
      codeFlows: [
        {
          steps: [
            {
              path: ORDERS,
              startLine: 40,
              startColumn: 9,
              endColumn: 34,
              message: 'request : CreateOrderRequest',
            },
            {
              path: ORDERS,
              startLine: 43,
              startColumn: 21,
              endColumn: 54,
              message: 'call to method Create : Order',
            },
            {
              path: ORDERS,
              startLine: 48,
              startColumn: 70,
              endColumn: 78,
              message: 'access to property Id',
            },
          ],
        },
      ],
      fingerprints: { primaryLocationLineHash: '13be44c0aa21f9e8:1' },
    },
    {
      id: '0:2',
      ruleId: 'cs/web/missing-token-validation',
      level: 'error',
      message: 'Method `Create` handles a POST request without performing CSRF token validation.',
      securitySeverity: 8.8,
      locations: [{ path: ORDERS, startLine: 39, startColumn: 5 }],
      fingerprints: { primaryLocationLineHash: '77f0aa13be5c0d42:1' },
    },
    {
      id: '0:3',
      ruleId: 'cs/useless-assignment-to-local',
      level: 'warning',
      message: 'This assignment to order is useless, since its value is never read.',
      locations: [{ path: ORDERS, startLine: 55, startColumn: 13, endColumn: 18 }],
      fingerprints: { primaryLocationLineHash: '0c9e11f2a3b4c5d6:1' },
    },
  ],
};

const CODEQL_JS: FindingsBatch = {
  rules: [
    {
      id: 'js/xss-through-dom',
      name: 'XssThroughDom',
      shortDescription: 'DOM text reinterpreted as HTML',
      securitySeverity: 6.1,
      level: 'warning',
      tags: ['security', 'external/cwe/cwe-079'],
      helpMarkdown:
        '# DOM text reinterpreted as HTML\n\nBind text with interpolation, never with `innerHTML`.',
    },
  ],
  findings: [
    {
      id: '0:0',
      ruleId: 'js/xss-through-dom',
      level: 'warning',
      message: 'DOM text is reinterpreted as HTML without escaping meta-characters.',
      securitySeverity: 6.1,
      locations: [
        { path: 'src/shop-web/src/app/orders/orders.component.ts', startLine: 12, startColumn: 3 },
      ],
      fingerprints: { primaryLocationLineHash: 'c0ffee42d00d1e55:1' },
    },
  ],
};

/** `sarif.read` of the CodeQL plugin's results; `null`: not one of them. */
export function demoCodeqlSarif(
  path: string,
  onlyPaths?: string[],
): (FindingsBatch & { truncated: boolean; suppressed: number }) | null {
  const batch =
    path === 'results/csharp.sarif'
      ? CODEQL_CSHARP
      : path === 'results/javascript.sarif'
        ? CODEQL_JS
        : null;
  if (!batch) return null;
  const copy = structuredClone(batch);
  if (onlyPaths) {
    copy.findings = copy.findings.filter((f) => onlyPaths.includes(f.locations[0]?.path ?? ''));
    const cited = new Set(copy.findings.map((f) => f.ruleId));
    copy.rules = copy.rules.filter((r) => cited.has(r.id));
  }
  return { ...copy, truncated: false, suppressed: 0 };
}

/* ── GitHub code scanning alerts ─────────────────────────────────────────── */

const alertStates = new Map<number, string>([
  [12, 'open'],
  [14, 'open'],
  [9, 'dismissed'],
]);

function githubAlerts() {
  const alert = (
    number: number,
    ruleId: string,
    level: 'error' | 'warning',
    score: number,
    message: string,
    path: string,
    line: number,
  ) => {
    const state = alertStates.get(number) ?? 'open';
    return {
      id: `gh-${number}`,
      ruleId,
      level,
      message,
      securitySeverity: score,
      locations: [{ path, startLine: line }],
      fingerprints: { githubAlert: String(number) },
      url: `https://github.com/contoso/shop/security/code-scanning/${number}`,
      status: state,
      actions:
        state === 'open'
          ? ['dismissFalsePositive', 'dismissWontFix', 'dismissUsedInTests']
          : ['reopen'],
    };
  };
  return {
    rules: [
      {
        id: 'cs/sql-injection',
        shortDescription: 'SQL query built from user-controlled sources',
        securitySeverity: 7.5,
        tags: ['security'],
      },
      {
        id: 'cs/web/missing-token-validation',
        shortDescription: 'Missing cross-site request forgery token validation',
        securitySeverity: 7.5,
        tags: ['security'],
      },
      {
        id: 'js/xss-through-dom',
        shortDescription: 'DOM text reinterpreted as HTML',
        securitySeverity: 5,
        tags: ['security'],
      },
    ],
    findings: [
      alert(
        12,
        'cs/sql-injection',
        'error',
        7.5,
        'This query depends on this ASP.NET Core MVC action method parameter.',
        PRODUCTS,
        15,
      ),
      alert(
        14,
        'cs/web/missing-token-validation',
        'error',
        7.5,
        'Method `Create` handles a POST request without performing CSRF token validation.',
        ORDERS,
        39,
      ),
      alert(
        9,
        'js/xss-through-dom',
        'warning',
        5,
        'DOM text is reinterpreted as HTML without escaping meta-characters.',
        'src/shop-web/src/app/orders/orders.component.ts',
        12,
      ),
    ],
    repo: 'contoso/shop',
    host: 'github.com',
    ref: 'refs/heads/main',
    truncated: false,
    via: 'integration',
  };
}

/* ── SonarQube: issues, hotspots and gate of the simulated server ───────── */

const sonarDone = new Set<string>();

const SONAR_RULES = [
  {
    id: 'csharpsquid:S3649',
    name: 'Database queries should not be vulnerable to injection attacks',
    shortDescription: 'Database queries should not be vulnerable to injection attacks',
    tags: ['cwe', 'sql'],
    helpUri: 'https://sonarcloud.io/organizations/contoso/rules?open=csharpsquid%3AS3649',
    helpMarkdown:
      '# Database queries should not be vulnerable to injection attacks\n\n### Why is this an issue?\n\nUser input in a query lets an attacker change its meaning.\n\n### How to fix it\n\nUse parameters, or the query methods of Entity Framework.',
  },
  {
    id: 'csharpsquid:S2259',
    name: 'Null pointers should not be dereferenced',
    shortDescription: 'Null pointers should not be dereferenced',
    tags: ['cwe'],
    helpMarkdown:
      '# Null pointers should not be dereferenced\n\n### Why is this an issue?\n\nA reference to `null` should never be dereferenced: it throws a `NullReferenceException`.',
  },
  {
    id: 'csharpsquid:S1135',
    name: 'Track uses of "TODO" tags',
    shortDescription: 'Track uses of "TODO" tags',
    tags: ['cwe'],
    helpMarkdown: '# Track uses of "TODO" tags\n\nComplete the task, then remove the comment.',
  },
  {
    id: 'csharpsquid:S1481',
    name: 'Unused local variables should be removed',
    shortDescription: 'Unused local variables should be removed',
    tags: ['unused'],
    helpMarkdown: '# Unused local variables should be removed\n\nRemove the variable.',
  },
  {
    id: 'typescript:S6481',
    name: 'React Context Provider values should have stable identities',
    shortDescription: 'Values should have stable identities',
    tags: ['performance'],
    helpMarkdown: '# Values should have stable identities\n\nMemoise the value.',
  },
];

const issue = (
  key: string,
  ruleId: string,
  level: 'error' | 'warning' | 'note',
  score: number | undefined,
  message: string,
  path: string,
  line: number,
  status = 'open',
  extra: object = {},
) => ({
  id: key,
  ruleId,
  level,
  message,
  ...(score ? { securitySeverity: score } : {}),
  locations: [{ path, startLine: line }],
  fingerprints: { sonarKey: key },
  url: `https://sonarcloud.io/project/issues?id=contoso_shop&open=${key}&branch=main`,
  status,
  actions: ['accept', 'falsePositive', 'assign'],
  ...extra,
});

function sonarFindings() {
  const issues = [
    issue(
      'AZK1v0Q3',
      'csharpsquid:S3649',
      'error',
      9.5,
      'Change this code to not construct SQL queries directly from user-controlled data.',
      PRODUCTS,
      15,
      'open',
      {
        codeFlows: [
          {
            steps: [
              { path: PRODUCTS, startLine: 13, message: 'Source: query' },
              { path: PRODUCTS, startLine: 15, message: 'Sink: SQL LIKE pattern' },
            ],
          },
        ],
      },
    ),
    issue(
      'AZK1v0Q4',
      'csharpsquid:S2259',
      'error',
      7.5,
      "'order' is null on at least one execution path.",
      ORDERS,
      57,
      'confirmed',
    ),
    issue(
      'AZK1v0Q5',
      'csharpsquid:S1135',
      'note',
      2.5,
      'Complete the task associated to this "TODO" comment.',
      'src/Contoso.Shop.Domain/Orders/Order.cs',
      20,
    ),
    issue(
      'AZK1v0Q6',
      'csharpsquid:S1481',
      'note',
      2.5,
      "Remove the unused local variable 'total'.",
      'src/Contoso.Shop.Domain/Orders/Order.cs',
      21,
    ),
    issue(
      'AZK1v0Q7',
      'typescript:S6481',
      'warning',
      5,
      'The object passed as the value prop to the Context provider changes every render.',
      'src/shop-web/src/app/orders/orders.component.ts',
      14,
    ),
  ].filter((i) => !sonarDone.has(i.id));
  const hotspots = [
    {
      id: 'AZK1h7W1',
      ruleId: 'csharpsquid:S2077',
      level: 'warning' as const,
      message: 'Make sure using a dynamically formatted SQL query is safe here.',
      securitySeverity: 8,
      locations: [{ path: 'src/Contoso.Shop.Infrastructure/ShopDbContext.cs', startLine: 12 }],
      fingerprints: { sonarKey: 'AZK1h7W1' },
      url: 'https://sonarcloud.io/security_hotspots?id=contoso_shop&hotspots=AZK1h7W1&branch=main',
      status: 'to review',
      actions: ['hotspotSafe', 'hotspotFixed', 'hotspotAcknowledged'],
    },
  ].filter((h) => !sonarDone.has(h.id));
  return {
    project: 'contoso_shop',
    server: 'https://sonarcloud.io',
    flavor: 'sonarcloud',
    target: { branch: 'main' },
    fallback: false,
    gate: {
      status: 'error',
      ignoredConditions: false,
      conditions: [
        {
          status: 'error',
          metricKey: 'new_coverage',
          comparator: 'LT',
          errorThreshold: '80',
          actualValue: '62.5',
        },
        {
          status: 'ok',
          metricKey: 'new_duplicated_lines_density',
          comparator: 'GT',
          errorThreshold: '3',
          actualValue: '0.8',
        },
        {
          status: 'error',
          metricKey: 'new_security_hotspots_reviewed',
          comparator: 'LT',
          errorThreshold: '100',
          actualValue: '0.0',
        },
        {
          status: 'error',
          metricKey: 'new_violations',
          comparator: 'GT',
          errorThreshold: '0',
          actualValue: String(issues.length),
        },
      ],
    },
    dashboard: 'https://sonarcloud.io/dashboard?id=contoso_shop&branch=main',
    issues: {
      rules: SONAR_RULES.filter((r) => issues.some((i) => i.ruleId === r.id)),
      findings: issues,
      total: issues.length,
      truncated: false,
    },
    hotspots: {
      rules: [
        {
          id: 'csharpsquid:S2077',
          name: 'Formatting SQL queries is security-sensitive',
          shortDescription: 'Formatting SQL queries is security-sensitive',
          helpMarkdown:
            '# Formatting SQL queries is security-sensitive\n\n### Ask yourself whether\n\n- Some parts of the query come from untrusted values.',
        },
      ],
      findings: hotspots,
      total: hotspots.length,
      truncated: false,
    },
  };
}

/* ── The services ────────────────────────────────────────────────────────── */

const databases = new Set<string>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const folderOf = (language: string) => (language === 'csharp' ? 'csharp' : 'javascript');

interface Cli {
  program: string;
  prefix: string[];
}

const deny = (subject: string) => ({ code: 'not-found', subject });

/**
 * Answers of the `codeql`, `sonar` and `github` services of the core for the demo; `undefined`:
 * not one of them.
 */
export async function demoAnalysisService(
  service: string,
  method: string,
  params: Record<string, unknown>,
  context: { root: string | null; settings: Record<string, unknown>; hasToken: boolean },
): Promise<unknown> {
  const root = context.root ?? SHOP;
  const cli = params.cli as Cli | undefined;
  const command = (args: string[]) => ({
    program: cli?.program ?? 'codeql',
    args: [...(cli?.prefix ?? []), ...args],
  });
  await sleep(60);
  if (service === 'codeql') {
    switch (method) {
      case 'locate': {
        const typed = context.settings.cliPath;
        if (typeof typed === 'string' && typed.trim())
          return { program: typed, prefix: [], path: typed, via: 'setting' };
        return { program: 'codeql', prefix: [], path: '/usr/local/bin/codeql', via: 'path' };
      }
      case 'version':
        return command(['version', '--format=json']);
      case 'parseVersion': {
        const text = String(params.output ?? '').match(/\d+\.\d+\.\d+/)?.[0] ?? '2.19.3';
        const [major, minor, patch] = text.split('.').map(Number);
        return { major, minor, patch, text };
      }
      case 'detectLanguages':
        return root === SHOP ? ['csharp', 'javascript-typescript'] : [];
      case 'createDatabase': {
        const language = String(params.language);
        const database = `${CACHE}/databases/${folderOf(language)}`;
        databases.add(language);
        const mode =
          language === 'csharp' && params.buildMode === 'traced'
            ? ['--build-mode=manual', '--command=dotnet build Contoso.Shop.sln --no-incremental']
            : ['--build-mode=none'];
        return {
          ...command([
            'database',
            'create',
            database,
            `--language=${language}`,
            ...mode,
            `--source-root=${root}`,
            '--overwrite',
          ]),
          database,
          language,
        };
      }
      case 'analyze': {
        const language = String(params.language);
        const folder = folderOf(language);
        if (!databases.has(language)) throw deny(`databases/${folder}`);
        const suite = String(params.suite ?? 'code-scanning');
        return {
          ...command([
            'database',
            'analyze',
            `${CACHE}/databases/${folder}`,
            `codeql/${folder}-queries:codeql-suites/${folder}-${suite}.qls`,
            '--format=sarif-latest',
            `--output=${CACHE}/results/${folder}.sarif`,
            `--sarif-category=/language:${folder}`,
            '--threads=0',
          ]),
          output: `${CACHE}/results/${folder}.sarif`,
          sarif: `results/${folder}.sarif`,
          language,
        };
      }
      case 'suites':
        return ['code-scanning', 'security-extended', 'security-and-quality'];
    }
  }
  if (service === 'github') {
    if (method === 'alerts') return githubAlerts();
    if (method === 'repository')
      return { host: 'github.com', repo: 'contoso/shop', branch: 'main', via: 'integration' };
    if (method === 'update') {
      alertStates.set(Number(params.number), String(params.state));
      return { number: params.number, state: params.state };
    }
  }
  if (service === 'sonar') {
    const secretEnv = context.hasToken ? { SONAR_TOKEN: 'token' } : {};
    const host = String(context.settings.server ?? 'https://sonarcloud.io');
    switch (method) {
      case 'scanner':
        return 'dotnet';
      case 'begin':
        return {
          program: 'dotnet',
          args: [
            'sonarscanner',
            'begin',
            '/k:contoso_shop',
            '/o:contoso',
            `/d:sonar.host.url=${host}`,
          ],
          secretEnv,
        };
      case 'build':
        return {
          program: 'dotnet',
          args: ['build', 'Contoso.Shop.sln', '--no-incremental'],
          secretEnv: {},
        };
      case 'end':
        return { program: 'dotnet', args: ['sonarscanner', 'end'], secretEnv };
      case 'cli':
        return {
          program: 'sonar-scanner',
          args: ['-Dsonar.projectKey=contoso_shop', `-Dsonar.host.url=${host}`],
          secretEnv,
        };
      case 'waitTask':
        await sleep(500);
        return {
          task: { id: 'AZK2t1', status: 'success', analysisId: 'AZK2a1' },
          gate: sonarFindings().gate,
          dashboard: 'https://sonarcloud.io/dashboard?id=contoso_shop&branch=main',
        };
      case 'findings':
        await sleep(250);
        return sonarFindings();
      case 'transition':
        sonarDone.add(String(params.issue));
        return { key: params.issue, status: 'ACCEPTED' };
      case 'assign':
        return { key: params.issue, assignee: 'ana' };
      case 'reviewHotspot':
        sonarDone.add(String(params.hotspot));
        return { key: params.hotspot, status: 'reviewed', resolution: params.resolution };
      case 'test':
        return {
          server: host,
          flavor: 'sonarcloud',
          version: '10.7.0.96327',
          valid: context.hasToken,
          project: 'contoso_shop',
        };
      case 'binding':
        return {
          binding: { projectKey: 'contoso_shop', organization: 'contoso' },
          target: { branch: 'main' },
          server: host,
          scanner: 'dotnet',
        };
    }
  }
  if (['codeql', 'github', 'sonar'].includes(service))
    throw { code: 'not-found', subject: `${service}.${method}` };
  return undefined;
}

/* ── Simulated programs: the CodeQL CLI, git, the SonarQube scanners ────── */

const plain = (text: string) => demoLine([text]);
const bold = (text: string, rest = '') => demoLine([{ text, bold: true }, rest]);

function codeqlRun(args: string[]): DemoSimulation | null {
  const [command, sub] = args[0] === 'codeql' ? args.slice(1) : args;
  if (command === 'version')
    return {
      steps: [
        {
          lines: [plain('{"productName":"CodeQL","vendor":"GitHub","version":"2.19.3"}')],
          wait: 80,
        },
      ],
      exit: 0,
    };
  if (command === 'database' && sub === 'create') {
    const language = args.find((a) => a.startsWith('--language='))?.slice(11) ?? 'csharp';
    const csharp = language === 'csharp';
    return {
      steps: [
        { lines: [plain(`Initializing database at ${args[args.indexOf('create') + 1]}.`)] },
        {
          lines: [
            plain(
              csharp
                ? 'Running build command: [] (build-mode: none)'
                : 'Running command in /demo/contoso-shop: [javascript autobuild]',
            ),
          ],
          wait: 300,
        },
        {
          lines: [
            plain(
              csharp
                ? '[build-stdout] Extracting 14 C# files without a build…'
                : '[build-stdout] Extracting 9 TypeScript files…',
            ),
          ],
          wait: 400,
        },
        { lines: [plain('Finalizing database…')], wait: 300 },
        { lines: [bold('Successfully created database', ` (${language}).`)] },
      ],
      exit: 0,
    };
  }
  if (command === 'database' && sub === 'analyze') {
    const csharp = args.some((a) => a.includes('csharp-queries'));
    return {
      steps: [
        { lines: [plain('Running queries.')], wait: 200 },
        {
          lines: [
            plain(
              csharp
                ? 'Compiling query plan for 74 queries of csharp-code-scanning.qls…'
                : 'Compiling query plan for 88 queries of javascript-code-scanning.qls…',
            ),
          ],
          wait: 500,
        },
        { lines: [plain('Evaluation done (3.1 s).')], wait: 300 },
        {
          lines: [
            demoLine([
              'Interpreting results: ',
              { text: csharp ? '4 results' : '1 result', fg: 3, bold: true },
            ]),
          ],
          wait: 100,
        },
      ],
      exit: 0,
    };
  }
  return null;
}

const step = (lines: string[], wait = 250) => ({ lines: lines.map(plain), wait });

addDemoSimulation((spec) => {
  if (spec.program === 'codeql' || (spec.program === 'gh' && spec.args[0] === 'codeql')) {
    const run = codeqlRun(spec.args);
    return run ? () => run : null;
  }
  if (spec.program === 'git' && spec.args[0] === 'diff' && spec.args.includes('--name-only'))
    return () => ({ steps: [step([ORDERS, PRODUCTS], 80)], exit: 0 });
  if (spec.program === 'git' && spec.args[0] === 'ls-files') return () => ({ steps: [], exit: 0 });
  if (spec.program === 'dotnet' && spec.args[0] === 'sonarscanner')
    return spec.args[1] === 'begin'
      ? () => ({
          steps: [
            step(['SonarScanner for .NET 9.0', 'Pre-processing started.']),
            step(['Updating build integration targets…', 'Pre-processing succeeded.']),
          ],
          exit: 0,
        })
      : () => ({
          steps: [
            step(['SonarScanner for .NET 9.0', 'Post-processing started.'], 300),
            step(
              ['INFO: Sensor C# [csharp]', 'INFO: Sensor TypeScript analysis [javascript]'],
              500,
            ),
            step(['INFO: Analysis report uploaded in 412ms', 'INFO: ANALYSIS SUCCESSFUL'], 200),
            step(['Post-processing succeeded.']),
          ],
          exit: 0,
        });
  if (
    spec.program === 'dotnet' &&
    spec.args[0] === 'build' &&
    spec.args.includes('--no-incremental')
  )
    return () => ({
      steps: [
        step([
          '  Determining projects to restore...',
          '  All projects are up-to-date for restore.',
        ]),
        step(['  Contoso.Shop.Domain -> bin/Debug/net9.0/Contoso.Shop.Domain.dll'], 300),
        step(['  Contoso.Shop.Api -> bin/Debug/net9.0/Contoso.Shop.Api.dll'], 300),
        step(['', 'Build succeeded.', '    0 Warning(s)', '    0 Error(s)']),
      ],
      exit: 0,
    });
  if (spec.program === 'sonar-scanner')
    return () => ({
      steps: [
        step(['INFO: SonarScanner CLI 7.0', 'INFO: Project root configuration file: NONE'], 300),
        step(['INFO: Sensor JavaScript/TypeScript analysis [javascript]'], 500),
        step(['INFO: ANALYSIS SUCCESSFUL']),
      ],
      exit: 0,
    });
  return null;
});
