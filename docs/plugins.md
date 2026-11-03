# Writing a Baku plugin

Baku has its own small plugin API ([ADR 0010](adr/0010-plugins.md)). A plugin is a folder (or
a `.bakuplugin` zip of it) with a manifest, `baku-plugin.json`, an ES module run in a Web
Worker, its own translations, and optionally a native side started by the core. Baku draws
everything a plugin shows (commands, settings, panels, findings, editor hovers) with its own
components, so plugins follow the themes, the keyboard and the languages of the app.

The sample plugin [`examples/plugins/hello`](../examples/plugins/hello) shows a command, a
setting, a status item, an output channel, a tree view and an event. It is used by the tests
(`src/plugins/demo.test.ts`, `crates/baku-core/src/plugins/registry.rs`) and by the demo engine.

## Quick start

```
my-plugin/
  baku-plugin.json      manifest (schema: packages/plugin-api/baku-plugin.schema.json)
  main.js               worker module (one file: bundle it if it has dependencies)
  locales/en.json       its texts ("key": "text"), also fr.json and sr.json
```

```js
// main.js, without a build step: `definePlugin` is a global of the worker.
definePlugin({
  activate(baku) {
    baku.commands.register('greet', () => baku.window.showMessage('info', baku.l10n.t('hello')));
  },
});
```

With a bundler (esbuild, Rollup), import the types and `definePlugin` from `@baku/plugin-api`
(`packages/plugin-api`, versioned with semver) and bundle into one ES module with no imports:

```ts
import { definePlugin } from '@baku/plugin-api';
export default definePlugin({
  async activate(baku) {
    /* … */
  },
});
```

Install it in **Settings › Plugins › Install from a folder**, enable it (Baku shows the
permissions it asks for), then run its command from the palette. The worker's errors and
`baku.output.append` lines go to its channel of the Output panel.

## Manifest reference

| Field              | Meaning                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `id`               | Lower case, at least two dot-separated parts (`acme.lint`), 64 characters at most.                               |
| `name`             | Text or `%key%` of its locales (also `description` and every `title`).                                           |
| `version`          | Semantic version. An update that asks for more permissions is approved again.                                    |
| `license`          | SPDX identifier.                                                                                                 |
| `engines.baku`     | Range of Baku versions (`>=0.2.0`).                                                                              |
| `engines.api`      | Range of the plugin API (`^1.0.0`); the API is `1.0.0` (`API_VERSION`).                                          |
| `main`             | Worker module, relative to the folder.                                                                           |
| `native`           | `{ command, args }`: a program of the folder (`bin/server`) or a runtime of `permissions.processes`.             |
| `activationEvents` | When the plugin starts (never at start-up), see below.                                                           |
| `contributes`      | Commands, settings, status items, output channels, views, findings, finding actions, editor patterns, templates. |
| `permissions`      | What it may do, see below. Unknown fields are refused, never ignored.                                            |

Validation (core, `baku_core::plugins::manifest`) gives coded errors: `plugin-invalid` with the
field as subject (`settings.token`, `activationEvents`…), `plugin-incompatible` for the
versions.

**Activation events**: `onLanguage:<language>` (`csharp`, `typescript`…), `workspaceContains:<glob>`
(a name without `/` matches at any depth), `onCommand:<command>`, `onView:<view>` (and
`onView:findings` for the Findings panel), `onEvent:<event>`, `onSetting:<key>` (the user gave
it a value).

**Contributions**:

- `commands`: `{ id, title, icon? }`, in the palette as `<plugin>: <title>`; the handler is
  `baku.commands.register(id, fn)`.
- `settings`: `{ key, type, title, description?, default?, options? }`, types `string`, `url`,
  `boolean`, `number`, `enum`, `secret`. Drawn in Settings › Plugins; **only the user changes
  them** (they can grant a host or a program, see `setting:` below). A `secret` goes to the OS
  keychain and needs its key in `permissions.secrets`.
- `statusItems`, `outputChannels`: `{ id, title }`.
- `views`: `{ id, title, kind }` with `tree`, `table` or `markdown`, shown in the **Plugin
  views** panel.
- `findings`: collections `{ id, title }` (needs `permissions.findings`); `findingActions`:
  `{ id, title, collections? }`, buttons of a finding's detail.
- `editorPatterns`: `{ id, regex, languages?, hover?, link? }` (needs `permissions.decorations`):
  issue keys, ticket numbers… Baku finds the matches, the plugin answers hovers and links.
- `templates`: `{ id, title, path }`: design pattern templates (issue #55), folders of the
  plugin holding a `template.json` and its files ([templates.md](templates.md)), listed with the
  built-in, user and workspace templates in **New from pattern…** while the plugin is active.
  They need no permission: Baku reads the files, the plugin's code does not run.

## Permissions

Declared in the manifest, shown when the plugin is enabled, approved by the user, and checked
by the core for every request (`baku_core::plugins::Permissions`):

| Permission                     | Grants                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `processes: ["codeql"]`        | Starting these programs by name (`codeql` = `codeql.exe` on Windows), or `setting:<key>`: the exact path the user typed.                                                                               |
| `network: ["api.github.com"]`  | `https` to these hosts (default port), `*.atlassian.net` for sub-domains, `host:8443` for a port, or `setting:<key>`: the host of a URL the user typed (local network and `http` allowed for it only). |
| `workspace: "read" \| "write"` | Reading (and writing) the files of the open workspace.                                                                                                                                                 |
| `secrets: ["token"]`           | Keychain entries `plugin:<id>:<name>` (service `Baku`): written and deleted, used in requests, never read back.                                                                                        |
| `services: ["sarif"]`          | Core services (below).                                                                                                                                                                                 |
| `findings: true`               | Publishing findings.                                                                                                                                                                                   |
| `decorations: true`            | Editor decorations, hovers, links and comment threads.                                                                                                                                                 |

A plugin always has its own cache folder (`workspace.current().cacheDir`, `area: 'cache'`) for
databases and reports; `processes.run` can start in it with `cwd: '${cache}'`.

## API reference (`baku`, given to `activate`)

Every call goes through Baku as a message; rejections are coded errors (`code`, `subject`,
`detail`): `plugin-denied` (permission), `plugin-disabled`, `timeout`, `cancelled`, `not-found`…
Calls that may take long take a `CancellationToken` (`baku.cancellation.source()`); requests of
Baku to the plugin (hovers, views) get one too.

| Namespace   | Members                                                                                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `l10n`      | `language`, `t(key, params)` (the plugin's locales, English then the key as fallbacks).                                                                                                                                                                                   |
| `commands`  | `register(id, handler)`.                                                                                                                                                                                                                                                  |
| `window`    | `showMessage(level, text, detail?)`, `openUrl(url)` (asks the user unless the host is allowed), `confirm(title, message, label)`.                                                                                                                                         |
| `output`    | `append(lines, channel?)`, `clear(channel?)`, `show(channel?)`.                                                                                                                                                                                                           |
| `status`    | `set(id, { text, tooltip?, icon?, tone?, command? } \| null)`.                                                                                                                                                                                                            |
| `settings`  | `get(key)`, `all()`, `onChange(listener)`.                                                                                                                                                                                                                                |
| `secrets`   | `has(name)`, `set(name, value)`, `delete(name)`.                                                                                                                                                                                                                          |
| `network`   | `fetch({ method, url, headers, body, timeoutMs }, token?)`: header values may hold `{secret:<name>}`, filled by the core. Redirects are not followed (3xx returned).                                                                                                      |
| `auth`      | `deviceFlow({ deviceUrl, tokenUrl, clientId, scope, secret }, token?)`: OAuth device flow (RFC 8628); Baku shows the code, the core polls and keeps the token in the keychain.                                                                                            |
| `processes` | `run({ program, args, cwd, env, secretEnv, profile, channel, label, capture, keepOutput }, token?)` → `{ exitCode, killed, durationMs, output? }`, in the Output panel, stopped with its process tree; `keepOutput` keeps the lines of the previous steps in the channel. |
| `native`    | `request(method, params, token?)`, `notify(method, params)`, `onNotification(method, listener)`: JSON-RPC to the native side (`Content-Length` framing on stdio).                                                                                                         |
| `services`  | `call(service, method, params, token?)`; cancelling the token stops the call in the core (a SonarQube task, a list of alerts).                                                                                                                                            |
| `workspace` | `current()` → `{ name, kind, root, cacheDir }`, `readFile(path, area?)`, `writeFile(path, text, area?)`, `listFiles(dir)`.                                                                                                                                                |
| `findings`  | `set(collection, { rules, findings })`, `clear(collection)`, `onAction(action, handler)`.                                                                                                                                                                                 |
| `views`     | `register(view, { data(parent, token), detail?(item, token), action?(item, action) })`, `refresh(view)`.                                                                                                                                                                  |
| `editor`    | `onHover(pattern, handler)`, `onLink(pattern, handler)`, `setDecorations(key, decorations)`, `setCommentThreads(threads)`, `onReply(handler)`.                                                                                                                            |
| `events`    | `on(name, listener)`: `workspace.opened`, `file.saved`, `build.finished`, `tests.finished`, `debug.finished`, `task.finished`.                                                                                                                                            |

Data shapes are in `packages/plugin-api/src/data.ts`. **Findings** are SARIF-shaped: rules
(`id`, `shortDescription`, `helpMarkdown`, `helpUri`, `tags`, `securitySeverity`, `level`) and
results (`ruleId`, `level`, `message`, `securitySeverity`, `locations` relative to the workspace
root, `codeFlows` of steps, `fingerprints`, `url`, `status`, `actions`). Baku derives the
severity (critical ≥ 9, high ≥ 7, medium ≥ 4, low; else error, warning, note), groups and
filters them in the Findings panel, underlines them in the editor, and keeps local dismissals
in `.baku/analysis.json` by fingerprint (`primaryLocationLineHash` when the tool gives one).
**Views** are trees (`ViewItem`: label, description, icon, badge, children or `true` for lazy
children, `detail` for a Markdown detail, `actions`, and a target: `location`, `url` or
`command`), tables (`columns`, `rows`) or Markdown. Plugin Markdown is rendered without raw HTML
and without images.

### Protocol

`packages/plugin-api/src/protocol.ts`: the worker sends `ready` (protocol and API versions:
a plugin built for another major version of the API is refused), Baku sends `activate`, then
requests `{ t: 'req', id, method, params }` go both ways, answered by `{ t: 'res', id, ok,
result | error }`, cancelled by `{ t: 'cancel', id }`; notifications `{ t: 'note', … }` have no
answer. Baku pings an active worker every 5 s: two pings without an answer and the worker is
stopped (hung), as when it fails to start or to define itself within 10 s. Requests time out
after 30 s by default (hovers 3 s, commands never).

## Core services

`services.call(service, method, params)` runs work the core already does in Rust, as the
plugin, within its permissions:

- `sarif.read { path, area, onlyPaths? }` (public): reads a SARIF 2.1.0 log of the workspace
  (`workspace` permission) or of the cache with the Bestiaire kit (`bestiaire-analysis`) and
  returns `{ rules, findings, truncated, suppressed }` (100 000 results at most), paths made
  relative to the workspace root; results suppressed in the code are left out, `onlyPaths`
  keeps the findings of these files only. CodeQL and Roslyn analyzers write SARIF.

The services of the kit below are **private**: only built-in plugins reach them
(`crates/baku-core/src/plugins/codeql.rs`, `sonar.rs`, `src-tauri/src/code_scanning.rs`). They
build command lines and call servers; the plugin still runs every program itself with
`processes.run`, so its `processes` permission and the Output panel apply.

- `codeql`: `locate` (the `cliPath` setting, else `codeql` of the `PATH`, else `gh codeql`;
  only a program the plugin may start) → `cli`; `version`, `parseVersion`, `resolveLanguages`,
  `parseLanguages`, `detectLanguages`; `createDatabase { cli, language, buildMode, command? }`
  and `analyze { cli, language, suite, packs?, threads? }` → `{ program, args, … }`, the
  database and the SARIF in the plugin's cache (`databases/<language>`,
  `results/<language>.sarif`).
- `sonar`: the server of the `server` setting (SonarCloud by default) with the plugin's
  keychain entry `token`, checked against `network`; `binding`, `test`, `findings` (issues,
  hotspots and quality gate of the branch or pull request, as findings batches with the help of
  their rules), `transition`, `assign`, `reviewHotspot`, `begin` / `build` / `end` / `cli`
  (scanner command lines; the token as `secretEnv: { SONAR_TOKEN: "token" }`, never in the
  arguments), `waitTask` (the server's task of the last analysis, `report-task.txt`).
- `github` (registered by the Tauri layer): `repository`, `alerts { state?, ref? }` (code
  scanning alerts of the workspace's repository as findings), `update { number, state,
reason?, comment? }`.

**The `github` service and the GitHub integration.** It uses the account of Settings ›
Integrations (issue #49) whose host is the repository's, through the kit's connector: the token
stays in the connector, neither the plugin nor the service read it. Approving
`services: ["github"]` for a built-in plugin is what grants that use; the approval dialog says it
("read and update the code scanning alerts of the repository with your GitHub account of
Settings › Integrations"). Each request is still checked against the plugin's `network`
permission (`api.github.com`, or the GitHub Enterprise Server typed in its `githubServer`
setting). Without an account of that host, the plugin's own keychain entry `github-token` is
used (a token typed in its settings), or the call fails with `noSite`.

Errors of the kit keep their code (`tokenRejected`, `projectNotFound`, `taskTimeout`…, the
`Kit` code of `baku_core::ErrorCode`), translated by Baku (`errors` locale zone).

A service is reached only if `permissions.services` names it, and a non-public service only by
a built-in plugin. It acts as the plugin: it must check every host against the plugin's
`network` permission, use only the plugin's keychain entries and the workspace only with its
`workspace` permission (`crates/baku-core/src/plugins/services.rs`). So moving the HTTP client
of a connector into the core never widens what the user approved.

## Built-in plugins

Folders of `src-tauri/resources/plugins/`, bundled as `plugins/` in the app resources, listed
first in Settings › Plugins and **disabled by default**, like any plugin; they cannot be
uninstalled. They use exactly the same API.

- **CodeQL** (`src-tauri/resources/plugins/codeql`, #52): `processes: ["codeql", "gh", "git",
"setting:cliPath"]`, `network: ["api.github.com", "setting:githubServer"]`,
  `workspace: "read"`, `secrets: ["github-token"]`, `services: ["sarif", "codeql", "github"]`,
  `findings`. Commands: create or refresh the databases, analyze, analyze the changed files
  (`git diff` / `git ls-files`, then `sarif.read` with `onlyPaths`), show the GitHub alerts,
  cancel; findings collections `local` and `github` (dismiss, reopen); a status item.
- **SonarQube** (`src-tauri/resources/plugins/sonarqube`, #52): `processes: ["dotnet",
"sonar-scanner"]`, `network: ["sonarcloud.io", "setting:server"]`, `workspace: "read"`,
  `secrets: ["token"]`, `services: ["sonar"]`, `findings`. Commands: refresh, run an analysis
  (`dotnet sonarscanner begin`, `dotnet build --no-incremental`, `dotnet sonarscanner end` for a
  solution, else `sonar-scanner`, then `waitTask` and a refresh), test the connection, open the
  dashboard; collections `issues` (accept, false positive, assign) and `hotspots` (review); the
  quality gate as a status item and a Markdown view. The plugin API cannot start Baku's own
  build, so the .NET scanner wraps a `dotnet build` process.
- **Jira, Confluence, GitHub, webhooks** (#49, today built-in integrations in
  `src-tauri/src/connectors/`): private services `jira`, `confluence`, `github`, `webhooks`
  wrapping the kit's connectors, with the hosts in `network` (`*.atlassian.net`,
  `api.github.com`, `setting:server` for Data Center or Enterprise Server), tokens in the
  plugin's keychain namespace, the GitHub sign-in through `auth.deviceFlow`, lists and details
  as views, issue keys as `editorPatterns` (batch the lookups in the plugin: a hover is one
  request), review threads through `setCommentThreads` and `onReply`, webhooks on `events`.

## Limits (honest)

- A **Web Worker is not a full security boundary.** It has no DOM and no Tauri globals, and
  before the plugin's code runs Baku removes `fetch`, `XMLHttpRequest`, `WebSocket`,
  `EventSource`, `WebTransport`, `importScripts`, nested workers, `BroadcastChannel`,
  `indexedDB`, `caches`, `navigator.storage` and the raw message channel
  (`packages/plugin-api/src/worker.ts`). But the plugin still runs JavaScript in Baku's origin:
  a browser bug, a global missed by the list, or CPU and memory use are not prevented by this.
  In the app the content security policy (`connect-src ipc: http://ipc.localhost`,
  `script-src 'self'`) also blocks network requests and dynamic imports from the worker; in
  the browser demo there is no CSP.
- What protects the machine is the **core**: a plugin reaches processes, the network, files and
  secrets only through Tauri commands that check its approved permissions, and the UI host
  names the plugin it routes for (a worker cannot act as another plugin). What only the UI
  draws (findings, decorations) is checked by the host.
- `processes` is a strong permission: a program started by a plugin runs with the user's
  rights, and `dotnet` or `node` with any argument can run any code. Approve it only for
  plugins you trust; prefer built-in or reviewed plugins.
- Native sides and processes are stopped with their process tree when the plugin is disabled
  or uninstalled and when Baku exits; a worker that hangs is stopped by the heartbeat.
- There is no catalogue or signature check yet (v1: folders and files only); a signed catalogue
  on the Bestiaire website comes later (ADR 0010).
