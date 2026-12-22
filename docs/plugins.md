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

| Field              | Meaning                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `id`               | Lower case, at least two dot-separated parts (`acme.lint`), 64 characters at most.                                           |
| `name`             | Text or `%key%` of its locales (also `description` and every `title`).                                                       |
| `version`          | Semantic version. An update that asks for more permissions is approved again.                                                |
| `license`          | SPDX identifier, of your choice ([EXCEPTIONS.md](../EXCEPTIONS.md)).                                                         |
| `engines.baku`     | Range of Baku versions (`>=0.2.0`).                                                                                          |
| `engines.api`      | Range of the plugin API (`^1.3.0`); the API is `1.3.0` (`API_VERSION`, additions of 1.1 to 1.3 below).                       |
| `main`             | Worker module, relative to the folder.                                                                                       |
| `native`           | `{ command, args }`: a program of the folder (`bin/server`) or a runtime of `permissions.processes`.                         |
| `activationEvents` | When the plugin starts (never at start-up), see below.                                                                       |
| `contributes`      | Commands, settings, status items, output channels, views, findings, finding actions, editor patterns, templates, AI context. |
| `permissions`      | What it may do, see below. Unknown fields are refused, never ignored.                                                        |

Validation (core, `baku_core::plugins::manifest`) gives coded errors: `plugin-invalid` with the
field as subject (`settings.token`, `activationEvents`…), `plugin-incompatible` for the
versions.

**Activation events**: `onLanguage:<language>` (`csharp`, `typescript`…), `workspaceContains:<glob>`
(a name without `/` matches at any depth), `onCommand:<command>`, `onView:<view>` (and
`onView:findings` for the Findings panel), `onEvent:<event>`, `onSetting:<key>` (the user gave
it a value).

**Contributions**:

- `commands`: `{ id, title, icon? }`, in the palette as `<plugin>: <title>`; the handler is
  `baku.commands.register(id, fn)`. Run from the palette, it receives `{ editor }` (issue #74):
  the `EditorContext` of the active document (`path`, `line`, `lineText`, `selection`), or
  `null` without one; a command run by a link or a status item receives its own `args`.
- `settings`: `{ key, type, title, description?, default?, options?, fields? }`, types
  `string`, `url`, `boolean`, `number`, `enum`, `secret`, `list`. Drawn in Settings › Plugins;
  **only the user changes them** (they can grant a host or a program, see `setting:` below). A
  `secret` goes to the OS keychain and needs its key in `permissions.secrets`.
- `list` settings (API 1.1): items the user adds, edits and removes (Jira sites, GitHub
  accounts, webhooks), each an object of the setting's `fields` (any type but `list`) and an
  `id` given by Baku (`[a-z0-9][a-z0-9_-]{0,31}`), saved together with **Save**. A `secret`
  field of item `x` is the keychain entry `<key>.x.<field>`, allowed by `<key>.*.<field>` in
  `permissions.secrets`, deleted with its item; a text field grants hosts with
  `setting:<key>.<field>` in `permissions.network` (the address of every item).
- `statusItems`, `outputChannels`: `{ id, title }`.
- `views`: `{ id, title, kind }` with `tree`, `table` or `markdown`, shown in the **Plugin
  views** panel (and in the palette: **View: <plugin> · <view>**).
- `findings`: collections `{ id, title }` (needs `permissions.findings`); `findingActions`:
  `{ id, title, collections? }`, buttons of a finding's detail.
- `editorPatterns`: `{ id, regex, languages?, hover?, link?, verify? }` (needs
  `permissions.decorations`): issue keys, ticket numbers… Baku finds the matches, the plugin
  answers hovers and links; with `verify` (API 1.1), Baku asks once per document which of its
  distinct matches are real (`editor.onVerify`) and links only those (the issues that exist).
  The patterns with `link` also link the **Output** panel, the **logs** and the **Markdown
  preview** (issue #74, `src/plugins/textLinks.ts`): the same `verify` (batched, answers kept
  five minutes) and `onLink`, without hovers.
- `templates`: `{ id, title, path }`: design pattern templates (issue #55), folders of the
  plugin holding a `template.json` and its files ([templates.md](templates.md)), listed with the
  built-in, user and workspace templates in **New from pattern…** while the plugin is active.
  They need no permission: Baku reads the files, the plugin's code does not run.
- `aiContext` (API 1.2, issue #64): `{ id, title, icon?, placeholder?, comment? }`, providers of
  documents for the AI panel (Confluence pages, Jira issues), answered by
  `baku.aiContext.register(id, { search, fetch, comment? })` (below). They need no permission
  of their own: what the plugin reads goes through its other permissions (its services).

## Permissions

Declared in the manifest, shown when the plugin is enabled, approved by the user, and checked
by the core for every request (`baku_core::plugins::Permissions`):

| Permission                     | Grants                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `processes: ["codeql"]`        | Starting these programs by name (`codeql` = `codeql.exe` on Windows), or `setting:<key>`: the exact path the user typed.                                                                               |
| `network: ["api.github.com"]`  | `https` to these hosts (default port), `*.atlassian.net` for sub-domains, `host:8443` for a port, or `setting:<key>`: the host of a URL the user typed (local network and `http` allowed for it only). |
| `workspace: "read" \| "write"` | Reading (and writing) the files of the open workspace.                                                                                                                                                 |
| `secrets: ["token"]`           | Keychain entries `plugin:<id>:<name>` (service `Baku`): written and deleted, used in requests, never read back. `sites.*.token`: the secret field of every item of a `list` setting.                   |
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

| Namespace   | Members                                                                                                                                                                                                                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `l10n`      | `language`, `t(key, params)` (the plugin's locales, English then the key as fallbacks).                                                                                                                                                                                                                |
| `commands`  | `register(id, handler)`.                                                                                                                                                                                                                                                                               |
| `window`    | `showMessage(level, text, detail?)`, `openUrl(url)` (asks the user unless the host is allowed), `confirm(title, message, label)`; API 1.1: `pick(items, { title, placeholder? })` → id or `null`, `input({ title, prompt?, value?, multiline?, confirmLabel? })` → text or `null`, `copyText(text)`.   |
| `output`    | `append(lines, channel?)`, `clear(channel?)`, `show(channel?)`; a line may be an `OutputLine` (API 1.1: `text`, `level`, `file`, `line`, `column`, `code`), a log already decoded (levels, locations opened by a click).                                                                               |
| `status`    | `set(id, { text, tooltip?, icon?, tone?, command? } \| null)`.                                                                                                                                                                                                                                         |
| `settings`  | `get(key)`, `all()`, `onChange(listener)`.                                                                                                                                                                                                                                                             |
| `secrets`   | `has(name)`, `set(name, value)`, `delete(name)`.                                                                                                                                                                                                                                                       |
| `network`   | `fetch({ method, url, headers, body, timeoutMs }, token?)`: header values may hold `{secret:<name>}`, filled by the core. Redirects are not followed (3xx returned).                                                                                                                                   |
| `auth`      | `deviceFlow({ deviceUrl, tokenUrl, clientId, scope, secret }, token?)`: OAuth device flow (RFC 8628); Baku shows the code, the core polls and keeps the token in the keychain.                                                                                                                         |
| `processes` | `run({ program, args, cwd, env, secretEnv, profile, channel, label, capture, keepOutput }, token?)` → `{ exitCode, killed, durationMs, output? }`, in the Output panel, stopped with its process tree; `keepOutput` keeps the lines of the previous steps in the channel.                              |
| `native`    | `request(method, params, token?)`, `notify(method, params)`, `onNotification(method, listener)`: JSON-RPC to the native side (`Content-Length` framing on stdio).                                                                                                                                      |
| `services`  | `call(service, method, params, token?)`; cancelling the token stops the call in the core (a SonarQube task, a list of alerts).                                                                                                                                                                         |
| `workspace` | `current()` → `{ name, kind, root, path, cacheDir, repository }` (`root`, `path` and, API 1.1, `repository`: branch, remotes, prefix, with the `workspace` permission), `readFile(path, area?)`, `writeFile(path, text, area?)`, `listFiles(dir)`.                                                     |
| `findings`  | `set(collection, { rules, findings })`, `clear(collection)`, `onAction(action, handler)`.                                                                                                                                                                                                              |
| `views`     | `register(view, { data(parent, token, query), detail?(item, token), action?(item, action) })`, `refresh(view)`, `reveal(view, item)` (API 1.1: shows the view with the item and its detail). `query`: the choices and search of the view's bar (API 1.1).                                              |
| `editor`    | `onHover(pattern, handler)`, `onLink(pattern, handler)`, `setDecorations(key, decorations)`, `setCommentThreads(threads)`, `onReply(handler)`; API 1.1: `onResolve(handler)` (threads with `canResolve`), `onVerify(pattern, handler)`.                                                                |
| `aiContext` | API 1.2: `register(provider, { search(query, token), fetch(item, token), comment?(item, markdown, token) })`: `search` → `AiContextItem[]` (`id`, `title`, `description?`, `icon?`, `url?`; 50 at most), `fetch` → `AiContextDocument` (`title`, `markdown`, `url?`, `size?`), `comment` → `{ url? }`. |
| `events`    | `on(name, listener)`: `workspace.opened`, `file.saved`, `build.finished`, `tests.finished`, `debug.finished`, `task.finished`; the ends of runs carry `workspacePath` (API 1.1, with the `workspace` permission).                                                                                      |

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

**Additions of API 1.1** (issue #56, for the built-in Jira, Confluence and GitHub plugins; a
plugin asking for `^1.1.0` needs Baku with this API):

- A tree or a table may carry a `toolbar`: `choices` (`{ id, title, options, value }`, drawn as
  lists: _My open issues_, _Pull requests_…) and a `search` field (`{ placeholder, value }`).
  What the user picks or types comes back as the third argument of `data`,
  `{ choices: { id: value }, search }` (searches debounced, 300 ms); a search of another kind
  (another `placeholder`) starts again from its `value`.
- `detail` may answer `{ markdown, actions }`: buttons above the detail (_Change status…_,
  _Comment…_), run by the provider's `action` like the item's own.
- `window.pick`, `window.input`, `window.copyText`, `views.reveal`, `editor.onResolve`,
  `editor.onVerify`, `OutputLine`, `WorkspaceInfo.path` / `repository`, `workspacePath` of
  the events, and the `list` settings above.

**Additions of API 1.2** (issue #64, for the spec coverage review of the AI panel; a plugin
asking for `^1.2.0` needs Baku with this API):

- `contributes.aiContext` and `baku.aiContext.register`. The AI panel lists the providers of
  the enabled plugins in its **+** menu and after the files of `@`. Baku asks `search` as the
  user types in the picker (debounced, the previous search cancelled; an empty query asks for
  recent or suggested documents), `fetch` **only for the document the user picks**, and
  `comment` only for a provider declared with `comment: true`, after the user confirmed it
  (**Post as a comment** of a review). The host checks that the provider is declared by an
  active plugin, keeps well-formed items only and cuts a document at 400 000 characters; the
  Markdown is then context like any other: visible as a chip with its size, removable,
  redacted, budgeted, sent as data. Messages `aiContext.search`, `aiContext.fetch`,
  `aiContext.comment` (`PluginMethods`).

**Additions of API 1.3** (issue #75, Gitsune hand-off, ADR 0005): `baku.git.gitsune()` says
whether Gitsune is installed; `baku.git.createBranch(name)` hands a branch for the active
workspace's repository to Gitsune (`gitsune://branch?…&create=1`: Gitsune shows its creation
dialog, nothing is created without the user), or copies the name when Gitsune is not installed
(Baku says so, the plugin shows nothing more). Returns `'gitsune'` or `'copied'`. The Jira
plugin's **Create the branch in Gitsune** uses it.

A plugin written in TypeScript with dependencies is bundled into one module, as the built-in
connector plugins are: `src/plugins/builtin/<name>/main.ts` (importing `@baku/plugin-api` and the
kit's `@bestiaire/connectors`) → `src-tauri/resources/plugins/<name>/main.js` by
`npm run plugins:build` (`scripts/build-plugins.mjs`, Vite in library mode; the bundles are
committed and checked against their sources by `build-plugins.test.mjs`).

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
- `github` (registered by the Tauri layer, `src-tauri/src/connectors/services.rs`): the kit's
  actions with the calling plugin's own `accounts` (below), and the code scanning of the CodeQL
  plugin: `repository`, `alerts { state?, ref? }` (code scanning alerts of the workspace's
  repository as findings), `update { number, state, reason?, comment? }`.

**The code scanning and the GitHub plugin.** The alerts use the account of the built-in
**GitHub** plugin (its `accounts` setting; Settings › Integrations before issue #56) whose host
is the repository's, through the kit's connector: the token stays in the connector, neither the
plugin nor the service read it. Approving `services: ["github"]` for a built-in plugin is what
grants that use; the approval dialog says it ("reach GitHub with the accounts of the GitHub
plugin"). Each request is still checked against the calling plugin's `network` permission
(`api.github.com`, or the GitHub Enterprise Server typed in its `githubServer` setting), and the
account against the GitHub plugin's own. Without an account of that host, the plugin's own
keychain entry `github-token` is used (a token typed in its settings), or the call fails with
`noSite`.

**The connectors' services** (issue #56, `src-tauri/src/connectors/`): `jira`, `confluence`,
`github` and `webhooks` wrap the kit's connectors (`bestiaire-connectors`). Each call builds the
connector's settings from the **calling plugin's** `list` settings and keychain entries, keeps
only the sites and accounts its `network` permission grants (`setting:sites.baseUrl`,
`api.github.com`, `setting:accounts.server`), and lets the kit's client keep its own
protections (public internet only unless the user declared the site on the local network). The
methods are the kit's actions:

| Service      | Methods (the kit's actions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jira`       | `test`, `my_issues`, `query { jql \| filterId }`, `search { query }`, `get_issue`, `get_issues { keys }`, `resolve`, `filters`, `issue_detail { key }`, `comments`, `transitions`, `transition { key, transitionId }`, `comment { key, body }`, `assignable_users`, `assign { key, accountId \| null }`, `projects`, `issue_types { project }`, `create_issue { project, issueTypeId, summary, description?, parent? }`, `log_work { key, timeSpent, comment? }`, `boards { project }`, `board { boardId }` (active sprint) |
| `confluence` | `test`, `search { query, after? }` (excerpts on Cloud), `favourites`, `watched`, `get_pages`, `resolve`, `page_body { id }` (Markdown), `comment { id, body }` (Markdown written in storage format, issue #64), `spaces`, `page_tree { space \| parentId }` (one level, `hasChildren`), `recent`                                                                                                                                                                                                                            |
| `github`     | `test`, `repositories`, `issues`, `issue`, `issue_titles { repo, numbers }`, `create_issue`, `comment_issue`, `pull_requests`, `pull_request`, `reply_thread`, `resolve_thread`, `comment_pull_request`, `workflow_runs`, `run_jobs`, `job_log`, `job_entries` (Baku's: the log decoded by the log engine)                                                                                                                                                                                                                  |
| `webhooks`   | `send { hook, message }`: the kit's `WebhookMessage` to the webhook `hook` of the `hooks` setting, its address read from `hooks.<id>.url` (needs `setting:hooks.url`), `source: "Baku"`                                                                                                                                                                                                                                                                                                                                     |

A Jira transition whose screen asks for fields the kit does not fill answers `invalidInput` with
the subject `fields` (the plugin offers to open the issue in Jira).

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
- **Jira** (`baku.jira`, #56; sources `src/plugins/builtin/jira/`): `sites` list setting,
  `network: ["setting:sites.baseUrl"]`, `secrets: ["sites.*.token"]`, `services: ["jira"]`,
  `workspace: "read"` (the branch), `decorations`. The **Issues** view (my open issues, a search,
  a JQL query, the saved filters; the issue of the branch first), the detail with its
  description and comments and the buttons _Change status…_ (`window.pick`; a screen with
  fields offers to open Jira), _Assign…_, _Comment…_ (`window.input`), _Copy a branch name_
  (created in Gitsune, ADR 0005), _Open in Jira_; issue keys of the editor (`editorPatterns` with
  `verify`: one batched and cached lookup per document; a hover is a card, a click reveals the
  issue). The `issues` provider of `aiContext`: the branch's issue and yours when empty, a key,
  `jql: …`, a text search; the issue's detail in Markdown; a comment after confirmation. Issue
  #74: the **Active sprint** (`boards`, then `board` of the first Scrum board), the open issues
  of the bound projects (below), _Log work_ and _Create a sub-task…_ in the detail with the
  parent, sub-tasks, linked issues and attachments; _Create an issue from the selection or the
  TODO…_ (its `{ editor }` argument), _Log work…_ and the branch's issue as the status item
  `issue` (activated by `onSetting:sites`, read again every two minutes).
- **Workspace binding** (issue #74): `.baku/integrations.json` of the workspace,
  `{ "jira": { "site"?, "projects": [] }, "confluence": { "site"?, "spaces": [] } }`, read by
  the Jira and Confluence plugins with `workspace.readFile` (`parseBinding` of
  `src/plugins/builtin/shared.ts`, lenient: an invalid file binds nothing); `site` is the id,
  name or address of a site of their settings.
- **Confluence** (`baku.confluence`): `sites`, `services: ["confluence"]`, `workspace: "read"`
  (the branch, the binding) and `decorations` (issue #74). The **Pages** view (a search with the
  excerpts of Confluence Cloud, in the first bound space by default; the page tree of a space,
  one level per expansion; the pages viewed lately; the favourites), the body of a page in
  Markdown, read-only; _Open the spec of the branch's issue_ (the pages naming its key, those
  titled with it first); links to the pages of its sites (`pageLink`: verified with `resolve`,
  only for the configured hosts) hovered and opened in the view. The `pages` provider of `aiContext` (search, recent pages, a page by its address;
  its body; a comment on it after confirmation).
- **GitHub** (`baku.github`): `accounts` list setting (github.com or Enterprise Server, a
  personal access token), `repository` setting (when there is no GitHub remote),
  `network: ["api.github.com", "setting:accounts.server"]`, `services: ["github"]`,
  `workspace: "read"`, `decorations`. The **GitHub** view: pull requests with their checks and
  reviews, issues (state, search, comment, _New issue…_), Actions runs and their jobs; the review
  threads of a pull request as editor comment threads (reply, resolve); a job's log in its
  **Actions** output channel as decoded lines. Its accounts also serve the code scanning of the
  CodeQL plugin (above). References `#12` and `owner/repo#12` (`issueRef`, issue #74, in the
  languages where `#12` is not a colour) verified with `issue_titles` (one request per
  repository), hovered with their title and state, opened on GitHub.
- **Webhooks** (`baku.webhooks`): `hooks` list setting (service, address as a secret field,
  build / tests / debug / tasks (issue #74: failed on a non-zero exit code), failures only, on,
  workspace path or every workspace),
  `network: ["setting:hooks.url"]`, `services: ["webhooks"]`, `workspace: "read"` (to know the
  workspace of an event). Activated by `onEvent:build.finished`, `tests.finished`,
  `debug.finished`, `task.finished`; _Send a test message…_ in the palette.

The connectors were integrations of the core in #49: their settings (`connectors.json`,
`webhooks.json` and their keychain entries) are moved once to these plugins' settings and
keychain namespaces (`src-tauri/src/connectors/migrate.rs`, the old files kept as
`*.json.migrated`), and an integration that was turned on becomes an enabled plugin
(`src/plugins/migrate.ts`). GitHub's sign-in by code is not offered yet (Baku has no OAuth app);
a personal access token is.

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
  rights. The arguments of `git`, `codeql` and `sonar-scanner` are checked (`plugin-denied` for
  those that start another program: `git -c`, `codeql --command`…); any other program
  (`dotnet`, `node`, `make`…) can run any code, and the approval says "full access to your
  computer". Approve it only for plugins you trust; prefer built-in or reviewed plugins.
- Nothing starts for a workspace in restricted mode ([ADR 0023](adr/0023-workspace-trust.md)).
- Native sides and processes are stopped with their process tree when the plugin is disabled
  or uninstalled and when Baku exits; a worker that hangs is stopped by the heartbeat.
- There is no catalogue or signature check yet (v1: folders and files only); a signed catalogue
  on the Bestiaire website comes later (ADR 0010).
