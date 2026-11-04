// Demo engine: plugins (issue #53). The sample "hello" plugin (examples/plugins/hello), installed
// as a user plugin, a built-in fake analysis plugin (demoAnalysis.plugin.js) that publishes
// SARIF-shaped findings on Contoso.Shop, the real built-in CodeQL and SonarQube plugins
// (issue #52) on simulated tools (demoAnalysis.ts), and the built-in connector plugins (Jira,
// Confluence, GitHub, webhooks, issue #56: their real bundles of src-tauri/resources/plugins/,
// their services simulated by demoConnectors.ts). All disabled until enabled in
// Settings › Plugins, as in the app; their workers are real Web Workers. The permission checks
// of the engine (`baku_core::plugins::Permissions`) are mirrored here in a simple form.
import type { FindingsBatch, Permissions, PluginManifest } from '@baku/plugin-api';
import type {
  DeviceState,
  Dismissal,
  PluginBackend,
  PluginCall,
  PluginInfo,
  SarifBatch,
} from '../../plugins/types';
import helloManifest from '../../../examples/plugins/hello/baku-plugin.json?raw';
import helloSource from '../../../examples/plugins/hello/main.js?raw';
import helloEn from '../../../examples/plugins/hello/locales/en.json?raw';
import helloFr from '../../../examples/plugins/hello/locales/fr.json?raw';
import helloSr from '../../../examples/plugins/hello/locales/sr.json?raw';
import analysisSource from './demoAnalysis.plugin.js?raw';
import jiraManifest from '../../../src-tauri/resources/plugins/jira/baku-plugin.json?raw';
import jiraSource from '../../../src-tauri/resources/plugins/jira/main.js?raw';
import jiraEn from '../../../src-tauri/resources/plugins/jira/locales/en.json?raw';
import jiraFr from '../../../src-tauri/resources/plugins/jira/locales/fr.json?raw';
import jiraSr from '../../../src-tauri/resources/plugins/jira/locales/sr.json?raw';
import confluenceManifest from '../../../src-tauri/resources/plugins/confluence/baku-plugin.json?raw';
import confluenceSource from '../../../src-tauri/resources/plugins/confluence/main.js?raw';
import confluenceEn from '../../../src-tauri/resources/plugins/confluence/locales/en.json?raw';
import confluenceFr from '../../../src-tauri/resources/plugins/confluence/locales/fr.json?raw';
import confluenceSr from '../../../src-tauri/resources/plugins/confluence/locales/sr.json?raw';
import githubManifest from '../../../src-tauri/resources/plugins/github/baku-plugin.json?raw';
import githubSource from '../../../src-tauri/resources/plugins/github/main.js?raw';
import githubEn from '../../../src-tauri/resources/plugins/github/locales/en.json?raw';
import githubFr from '../../../src-tauri/resources/plugins/github/locales/fr.json?raw';
import githubSr from '../../../src-tauri/resources/plugins/github/locales/sr.json?raw';
import webhooksManifest from '../../../src-tauri/resources/plugins/webhooks/baku-plugin.json?raw';
import webhooksSource from '../../../src-tauri/resources/plugins/webhooks/main.js?raw';
import webhooksEn from '../../../src-tauri/resources/plugins/webhooks/locales/en.json?raw';
import webhooksFr from '../../../src-tauri/resources/plugins/webhooks/locales/fr.json?raw';
import webhooksSr from '../../../src-tauri/resources/plugins/webhooks/locales/sr.json?raw';
import {
  DEMO_CONNECTOR_SECRETS,
  DEMO_CONNECTOR_SETTINGS,
  demoConnectorService,
  demoRepository,
  hasDemoConnectorMethod,
} from './demoConnectors';
import { ANALYSIS_PLUGINS, demoAnalysisService, demoCodeqlSarif } from './demoAnalysis';
import { DEMO_FILES } from './demoData';
import { demoContent } from './demoFs';
import { addDemoSimulation, demoLine, demoProcess } from './demoProcess';

const SHOP = '/demo/contoso-shop';

const ANALYSIS: PluginManifest = {
  id: 'baku.demo-analysis',
  name: '%name%',
  version: '1.0.0',
  publisher: 'Baku',
  description: '%description%',
  license: 'MIT',
  engines: { baku: '>=0.1.0', api: '^1.0.0' },
  main: 'main.js',
  activationEvents: ['onCommand:analyze', 'onView:findings'],
  contributes: {
    commands: [{ id: 'analyze', title: '%command.analyze%', icon: 'shield' }],
    settings: [
      {
        key: 'server',
        type: 'url',
        title: '%setting.server%',
        default: 'https://contoso.atlassian.net',
      },
      { key: 'token', type: 'secret', title: '%setting.token%' },
    ],
    statusItems: [{ id: 'findings', title: '%command.analyze%' }],
    outputChannels: [{ id: 'main', title: '%output%' }],
    findings: [{ id: 'analysis', title: '%collection%' }],
    findingActions: [{ id: 'report', title: '%action.report%', collections: ['analysis'] }],
    editorPatterns: [{ id: 'ticket', regex: '\\bSHOP-\\d+\\b', hover: true, link: true }],
  },
  permissions: {
    processes: ['demo-analyzer'],
    network: ['*.atlassian.net', 'setting:server'],
    workspace: 'read',
    secrets: ['token'],
    services: ['sarif'],
    findings: true,
    decorations: true,
  },
};

const ANALYSIS_LOCALES: Record<string, Record<string, string>> = {
  en: {
    name: 'Code analysis (demo)',
    description:
      'Fake analyzer of the demo: SARIF findings, an action on them, issue keys in the editor.',
    'command.analyze': 'Analyze the workspace',
    'setting.server': 'Issue tracker',
    'setting.token': 'Access token',
    output: 'Analysis',
    collection: 'Security and quality',
    'action.report': 'Report as a false positive',
    status: 'Analysis · {count}',
    run: 'demo-analyzer analyze',
    failed: 'The analysis failed.',
    done: '{count} findings.',
    reported: 'Reported {rule} ({id}) to the server.',
    'ticket.title': 'Contoso Shop issue',
    'ticket.body': 'Orders list is slow with large pages. *In progress*, assigned to Ana.',
  },
  fr: {
    name: 'Analyse de code (démo)',
    description:
      'Analyseur factice de la démo : résultats SARIF, une action sur eux, clés de tickets dans l’éditeur.',
    'command.analyze': 'Analyser l’espace de travail',
    'setting.server': 'Suivi des tickets',
    'setting.token': 'Jeton d’accès',
    output: 'Analyse',
    collection: 'Sécurité et qualité',
    'action.report': 'Signaler comme faux positif',
    status: 'Analyse · {count}',
    run: 'demo-analyzer analyze',
    failed: 'L’analyse a échoué.',
    done: '{count} résultats.',
    reported: '{rule} ({id}) signalé au serveur.',
    'ticket.title': 'Ticket Contoso Shop',
    'ticket.body':
      'La liste des commandes est lente avec de grandes pages. *En cours*, attribué à Ana.',
  },
  sr: {
    name: 'Analiza koda (demo)',
    description:
      'Lažni analizator demo režima: SARIF nalazi, radnja nad njima, ključevi zadataka u editoru.',
    'command.analyze': 'Analiziraj radni prostor',
    'setting.server': 'Praćenje zadataka',
    'setting.token': 'Pristupni token',
    output: 'Analiza',
    collection: 'Bezbednost i kvalitet',
    'action.report': 'Prijavi kao lažno pozitivan',
    status: 'Analiza · {count}',
    run: 'demo-analyzer analyze',
    failed: 'Analiza nije uspela.',
    done: 'Nalaza: {count}.',
    reported: '{rule} ({id}) prijavljen serveru.',
    'ticket.title': 'Zadatak Contoso Shop',
    'ticket.body': 'Lista porudžbina je spora sa velikim stranicama. *U toku*, dodeljeno Ani.',
  },
};

interface Installed {
  manifest: PluginManifest;
  source: 'builtin' | 'user';
  code: string;
  locales: Record<string, Record<string, string>>;
}

/** A built-in plugin of the app's resources, from its files. */
const resource = (
  manifest: string,
  code: string,
  en: string,
  fr: string,
  sr: string,
): Installed => ({
  manifest: JSON.parse(manifest) as PluginManifest,
  source: 'builtin',
  code,
  locales: { en: JSON.parse(en), fr: JSON.parse(fr), sr: JSON.parse(sr) },
});

const INSTALLED: Installed[] = [
  resource(jiraManifest, jiraSource, jiraEn, jiraFr, jiraSr),
  resource(confluenceManifest, confluenceSource, confluenceEn, confluenceFr, confluenceSr),
  resource(githubManifest, githubSource, githubEn, githubFr, githubSr),
  resource(webhooksManifest, webhooksSource, webhooksEn, webhooksFr, webhooksSr),
  ...ANALYSIS_PLUGINS.map((p) => ({ ...p, source: 'builtin' as const })),
  { manifest: ANALYSIS, source: 'builtin', code: analysisSource, locales: ANALYSIS_LOCALES },
  {
    manifest: JSON.parse(helloManifest) as PluginManifest,
    source: 'user',
    code: helloSource,
    locales: { en: JSON.parse(helloEn), fr: JSON.parse(helloFr), sr: JSON.parse(helloSr) },
  },
];

/** Findings of the fake analyzer (its SARIF report, as the `sarif` service reads it). */
export const DEMO_FINDINGS: FindingsBatch = {
  rules: [
    {
      id: 'cs/sql-injection',
      name: 'SqlInjection',
      shortDescription: 'SQL query built from user-controlled sources',
      securitySeverity: 8.8,
      level: 'error',
      tags: ['security', 'external/cwe/cwe-089'],
      helpUri: 'https://cwe.mitre.org/data/definitions/89.html',
      helpMarkdown:
        '# SQL query built from user-controlled sources\n\nBuilding a SQL query from user input lets an attacker change its meaning.\n\n## Recommendation\n\nUse **parameterised** queries, or the query builder of Entity Framework.\n\n```csharp\nvar orders = db.Orders.Where(o => o.CustomerId == id);\n```',
    },
    {
      id: 'cs/web/missing-token-validation',
      shortDescription: 'Missing cross-site request forgery token validation',
      securitySeverity: 8.8,
      level: 'error',
      tags: ['security', 'external/cwe/cwe-352'],
      helpMarkdown:
        '# Missing CSRF token validation\n\nA `POST` action without `[ValidateAntiForgeryToken]` can be triggered by another site in the user’s browser.',
    },
    {
      id: 'cs/log-forging',
      shortDescription: 'Log entries created from user input',
      securitySeverity: 7.8,
      level: 'error',
      tags: ['security', 'external/cwe/cwe-117'],
      helpMarkdown: '# Log forging\n\nRemove the line breaks of user input before logging it.',
    },
    {
      id: 'js/xss-through-dom',
      shortDescription: 'DOM text reinterpreted as HTML',
      securitySeverity: 6.1,
      level: 'warning',
      tags: ['security', 'external/cwe/cwe-079'],
      helpMarkdown:
        '# DOM text reinterpreted as HTML\n\nBind text with interpolation, never with `innerHTML`.',
    },
    {
      id: 'cs/useless-assignment-to-local',
      shortDescription: 'Useless assignment to local variable',
      level: 'warning',
      tags: ['maintainability'],
      helpMarkdown: '# Useless assignment\n\nThe value is never read: remove the assignment.',
    },
    {
      id: 'S1135',
      name: 'Track uses of "TODO" tags',
      shortDescription: 'Track uses of "TODO" tags',
      level: 'note',
      tags: ['cwe'],
      helpMarkdown: 'Complete the task, then remove the `TODO`. Tracked in SHOP-42.',
    },
  ],
  findings: [
    {
      id: 'f1',
      ruleId: 'cs/sql-injection',
      message: 'This query depends on a [user-provided value](1).',
      locations: [
        {
          path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
          startLine: 27,
          startColumn: 28,
          endColumn: 77,
        },
      ],
      codeFlows: [
        {
          steps: [
            {
              path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
              startLine: 20,
              startColumn: 9,
              message: 'pageSize : Int32 (query string)',
            },
            {
              path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
              startLine: 27,
              startColumn: 47,
              message: 'call to ListAsync',
            },
            {
              path: 'src/Contoso.Shop.Infrastructure/ShopDbContext.cs',
              startLine: 12,
              message: 'FromSqlRaw(…)',
            },
          ],
        },
      ],
      fingerprints: { primaryLocationLineHash: '9a8c1d2e:1' },
    },
    {
      id: 'f2',
      ruleId: 'cs/web/missing-token-validation',
      message: 'Method `Create` handles a POST request without validating the anti-forgery token.',
      locations: [
        {
          path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
          startLine: 39,
          startColumn: 5,
        },
      ],
      fingerprints: { primaryLocationLineHash: '77f0aa13:1' },
    },
    {
      id: 'f3',
      ruleId: 'cs/log-forging',
      message: 'This log entry depends on a [user-provided value](1).',
      locations: [
        {
          path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
          startLine: 48,
          startColumn: 9,
        },
      ],
      fingerprints: { primaryLocationLineHash: '13be44c0:1' },
    },
    {
      id: 'f4',
      ruleId: 'js/xss-through-dom',
      message: 'DOM text is reinterpreted as HTML without escaping meta-characters.',
      locations: [
        { path: 'src/shop-web/src/app/orders/orders.component.ts', startLine: 12, startColumn: 3 },
      ],
      fingerprints: { primaryLocationLineHash: 'c0ffee42:1' },
    },
    {
      id: 'f5',
      ruleId: 'cs/useless-assignment-to-local',
      message: 'This assignment to `total` is useless, since its value is never read.',
      locations: [
        { path: 'src/Contoso.Shop.Domain/Orders/Order.cs', startLine: 20, startColumn: 9 },
      ],
    },
    {
      id: 'f6',
      ruleId: 'S1135',
      message: 'Complete the task associated to this "TODO" comment.',
      locations: [
        { path: 'src/Contoso.Shop.Api/Controllers/ProductsController.cs', startLine: 15 },
      ],
      status: 'open',
      url: 'https://sonarcloud.io/project/issues?id=contoso-shop',
    },
  ],
};

/** The fake analyzer's run in the Output panel. */
addDemoSimulation((spec) =>
  spec.program === 'demo-analyzer'
    ? () => ({
        steps: [
          {
            lines: [demoLine([{ text: 'demo-analyzer', bold: true }, ' 1.0 · Contoso.Shop'])],
            wait: 250,
          },
          { lines: [demoLine(['Extracting C# (build mode: none)… 7 files'])], wait: 350 },
          { lines: [demoLine(['Extracting TypeScript… 9 files'])], wait: 350 },
          {
            lines: [demoLine(['Running 312 queries of the security-and-quality suite…'])],
            wait: 600,
          },
          {
            lines: [demoLine([{ text: '6 results', fg: 3, bold: true }, ' → results.sarif'])],
            wait: 100,
          },
        ],
        exit: 0,
      })
    : null,
);

/* ── State of the plugins (as plugins.json), kept in localStorage ───────── */

interface DemoState {
  plugins: Record<
    string,
    { enabled?: boolean; approved?: Permissions; settings?: Record<string, unknown> }
  >;
  workspaces: Record<string, Record<string, boolean>>;
}

const KEY = 'baku.demo.plugins';
// The demo's sites, accounts and webhooks have their tokens (never shown).
const secrets = new Map<string, string>(DEMO_CONNECTOR_SECRETS.map((key) => [key, 'demo-secret']));
const dismissed = new Map<string, Dismissal[]>();

function read(): DemoState {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as DemoState | null;
    if (saved?.plugins) return saved;
  } catch {
    // Storage unavailable (tests): the defaults.
  }
  return memory;
}
let memory: DemoState = { plugins: {}, workspaces: {} };
function write(state: DemoState) {
  memory = state;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Kept for this page only.
  }
}

/** Same rule as `Permissions::covers`. */
function covers(approved: Permissions | undefined, requested: Permissions | undefined): boolean {
  if (!approved) return false;
  const r = requested ?? {};
  const all = (a: string[] | undefined, b: string[] | undefined) =>
    (b ?? []).every((x) => (a ?? []).includes(x));
  const rank = (w: string | undefined) => (w === 'write' ? 2 : w === 'read' ? 1 : 0);
  return (
    all(approved.processes, r.processes) &&
    all(approved.network, r.network) &&
    all(approved.secrets, r.secrets) &&
    all(approved.services, r.services) &&
    rank(r.workspace) <= rank(approved.workspace) &&
    (!r.findings || !!approved.findings) &&
    (!r.decorations || !!approved.decorations)
  );
}

function infoOf(plugin: Installed, state: DemoState, workspace: string | null): PluginInfo {
  const own = state.plugins[plugin.manifest.id] ?? {};
  const workspaceEnabled = workspace
    ? (state.workspaces[workspace]?.[plugin.manifest.id] ?? null)
    : null;
  const needsApproval = !covers(own.approved, plugin.manifest.permissions);
  return structuredClone({
    manifest: plugin.manifest,
    source: plugin.source,
    dir: `/demo/.baku/plugins/${plugin.manifest.id}`,
    enabled: !!own.enabled,
    workspaceEnabled,
    active: (workspaceEnabled ?? !!own.enabled) && !needsApproval,
    approved: own.approved ?? null,
    needsApproval,
    // The connector plugins come with the demo's sites (as if the user had added them).
    settings: { ...DEMO_CONNECTOR_SETTINGS[plugin.manifest.id], ...own.settings },
    locales: plugin.locales,
  });
}

const find = (id: string) => {
  const plugin = INSTALLED.find((p) => p.manifest.id === id);
  if (!plugin) throw { code: 'not-found', subject: id };
  return plugin;
};

/** `PluginRegistry::active`: enabled for the workspace, permissions approved. */
function active(call: PluginCall): {
  plugin: Installed;
  permissions: Permissions;
  settings: Record<string, unknown>;
} {
  const plugin = find(call.id);
  const info = infoOf(plugin, read(), call.workspace);
  const anywhere = info.enabled || Object.values(read().workspaces).some((w) => w[call.id]);
  if (info.needsApproval || !(call.workspace ? info.active : anywhere))
    throw { code: 'plugin-disabled', subject: call.id };
  return { plugin, permissions: info.approved!, settings: info.settings };
}

/** `Permissions::check_secret`: a name of `secrets`, or an item of a `<list>.*.<field>` entry. */
function secretAllowed(permissions: Permissions | undefined, name: string) {
  return (permissions?.secrets ?? []).some((entry) => {
    const star = entry.indexOf('.*.');
    if (star < 0) return entry === name;
    const prefix = `${entry.slice(0, star)}.`;
    const suffix = `.${entry.slice(star + 3)}`;
    return (
      name.startsWith(prefix) &&
      name.endsWith(suffix) &&
      /^[a-z0-9][a-z0-9_-]{0,31}$/.test(name.slice(prefix.length, name.length - suffix.length))
    );
  });
}

/** Values of `setting:<key>`: the setting, or a field of each item of a `list` setting. */
function settingValues(settings: Record<string, unknown>, key: string): string[] {
  if (key in settings) return typeof settings[key] === 'string' ? [settings[key] as string] : [];
  const [list, field] = key.split('.');
  const items = settings[list];
  return Array.isArray(items)
    ? items
        .map((item) => (item as Record<string, unknown>)[field])
        .filter((v) => typeof v === 'string')
    : [];
}

const denied = (subject: string, permission: string) => ({
  code: 'plugin-denied',
  subject,
  detail: permission,
});

function checkHost(permissions: Permissions, settings: Record<string, unknown>, url: string) {
  const host = new URL(url).hostname;
  const ok = (permissions.network ?? []).some((entry) => {
    if (entry.startsWith('setting:'))
      return settingValues(settings, entry.slice(8)).some((value) => {
        try {
          return new URL(value).hostname === host;
        } catch {
          return false;
        }
      });
    return entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : host === entry;
  });
  if (!ok) throw denied(host, 'network');
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let polls = 0;

export const demoPlugins: PluginBackend = {
  list: async (workspace) => {
    const state = read();
    return { plugins: INSTALLED.map((p) => infoOf(p, state, workspace)), broken: [] };
  },
  // No system dialog in the browser.
  pick: async () => null,
  install: async (path) => {
    throw { code: 'not-found', subject: path };
  },
  uninstall: async (id) => {
    const plugin = find(id);
    if (plugin.source === 'builtin') throw { code: 'permission-denied', subject: id };
    const state = read();
    delete state.plugins[id];
    write(state);
  },
  setEnabled: async (id, workspace, enabled, approve) => {
    const plugin = find(id);
    const state = read();
    const own = (state.plugins[id] ??= {});
    if (approve) own.approved = structuredClone(plugin.manifest.permissions ?? {});
    if (enabled && !covers(own.approved, plugin.manifest.permissions))
      throw { code: 'plugin-disabled', subject: id, detail: 'permissions not approved' };
    if (!workspace) own.enabled = !!enabled;
    else {
      const map = (state.workspaces[workspace] ??= {});
      if (enabled === null) delete map[id];
      else map[id] = enabled;
    }
    write(state);
    return infoOf(plugin, state, workspace);
  },
  setSettings: async (id, values) => {
    find(id);
    const state = read();
    const own = (state.plugins[id] ??= {});
    own.settings = { ...own.settings };
    for (const [key, value] of Object.entries(values))
      if (value === null) delete own.settings[key];
      else own.settings[key] = value;
    write(state);
  },
  secretSet: async (id, name, value) => {
    if (!secretAllowed(find(id).manifest.permissions, name)) throw denied(name, 'secrets');
    secrets.set(`plugin:${id}:${name}`, value);
  },
  secretHas: async (id, name) => secrets.has(`plugin:${id}:${name}`),
  secretDelete: async (id, name) => void secrets.delete(`plugin:${id}:${name}`),
  workspaceContains: async (root, patterns) =>
    patterns.filter((pattern) => {
      const name = pattern.split('/').pop() ?? pattern;
      return (DEMO_FILES[root] ?? []).some((f) => !name.includes('*') && f.path.endsWith(name));
    }),
  entry: async (call) => active(call).plugin.code,
  stop: async () => {},
  cacheDir: async (call) => {
    active(call);
    return `/demo/.cache/plugins/${call.id}`;
  },
  fetch: async (call, request) => {
    const { permissions, settings } = active(call);
    checkHost(permissions, settings, request.url);
    await sleep(150);
    return { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' };
  },
  deviceStart: async (call, request) => {
    const { permissions, settings } = active(call);
    checkHost(permissions, settings, request.deviceUrl);
    checkHost(permissions, settings, request.tokenUrl);
    if (!secretAllowed(permissions, request.secret)) throw denied(request.secret, 'secrets');
    polls = 0;
    return {
      flowId: 'demo-flow',
      userCode: 'BAKU-2026',
      verificationUri: 'https://github.com/login/device',
      interval: 1,
      expiresIn: 600,
    };
  },
  devicePoll: async (id): Promise<DeviceState> => {
    if (++polls < 3) return 'pending';
    secrets.set(`plugin:${id}:token`, 'demo-token');
    return 'done';
  },
  deviceCancel: async () => {},
  processStart: async (call, tabId, spec) => {
    const { permissions } = active(call);
    if (!(permissions.processes ?? []).includes(spec.program))
      throw denied(spec.program, 'processes');
    return demoProcess.start(tabId, {
      program: spec.program,
      args: spec.args,
      cwd: call.root ?? SHOP,
      env: spec.env,
      profile: spec.profile,
    });
  },
  nativeRequest: async (call) => {
    const { plugin } = active(call);
    if (!plugin.manifest.native) throw { code: 'not-found', subject: `${call.id}: native` };
    return null;
  },
  nativeNotify: async () => {},
  cancel: async () => {},
  serviceCall: async (call, service, method, params) => {
    const { plugin, permissions, settings } = active(call);
    if (!(permissions.services ?? []).includes(service)) throw denied(service, 'services');
    const p = (params ?? {}) as Record<string, unknown>;
    if (service !== 'sarif') {
      // Services of the kit: built-in plugins only (`PluginService::public`).
      if (plugin.source !== 'builtin') throw denied(service, 'services');
      // The connectors of the Jira, Confluence, GitHub and webhooks plugins (issue #56).
      if (hasDemoConnectorMethod(service, method)) return demoConnectorService(service, method, p);
      const hasToken = [...secrets.keys()].some((k) => k.startsWith(`plugin:${call.id}:`));
      const answer = await demoAnalysisService(service, method, p, {
        root: call.root,
        settings,
        hasToken,
      });
      if (answer === undefined) throw { code: 'not-found', subject: `${service}.${method}` };
      return answer;
    }
    if (method !== 'read') throw { code: 'not-found', subject: `${service}.${method}` };
    await sleep(120);
    const codeql = demoCodeqlSarif(String(p.path ?? ''), p.onlyPaths as string[] | undefined);
    if (codeql) return codeql;
    const batch: SarifBatch = { ...structuredClone(DEMO_FINDINGS), truncated: false };
    return batch;
  },
  readFile: async (call, area, path) => {
    const { permissions } = active(call);
    if (area === 'workspace' && !permissions.workspace) throw denied('read', 'workspace');
    const text = await demoContent(call.root ?? SHOP, path);
    if (text === undefined) throw { code: 'not-found', subject: path };
    return text;
  },
  writeFile: async (call, area) => {
    const { permissions } = active(call);
    if (area === 'workspace' && permissions.workspace !== 'write')
      throw denied('write', 'workspace');
  },
  listFiles: async (call, dir) => {
    const { permissions } = active(call);
    if (!permissions.workspace) throw denied('read', 'workspace');
    const prefix = dir ? `${dir}/` : '';
    const names = new Map<string, boolean>();
    for (const f of DEMO_FILES[call.root ?? SHOP] ?? []) {
      if (f.ignored || !f.path.startsWith(prefix)) continue;
      const [name, ...rest] = f.path.slice(prefix.length).split('/');
      names.set(name, (names.get(name) ?? false) || rest.length > 0);
    }
    return [...names].map(([name, isDir]) => ({ name, path: prefix + name, isDir }));
  },
  onEvent: () => () => {},
  dismissalsRead: async (root) => structuredClone(dismissed.get(root) ?? []),
  dismissalsWrite: async (root, list) => void dismissed.set(root, structuredClone(list)),
  repository: (root) => demoRepository(root),
};
