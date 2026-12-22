# 0010. Third-party plugins with Baku's own API

- Status: **accepted** (2026-11-03, requested by the author)
- Specification: §12 (v1: plugin API; the CodeQL and SonarQube integrations, #52, are its first
  plugins)

## Context

The author wants code analysis tools (CodeQL, SonarQube) enabled on demand, as plugins or
connectors, and more generally a way to extend Baku without changing its core. Two models were
considered:

- **VS Code extension compatibility** (Open VSX; the Microsoft Marketplace is reserved to
  Microsoft products): a huge API surface to emulate (Eclipse Theia's approach), months of work,
  and an extension host that runs arbitrary Node code with full access to the machine.
- **Baku's own API**: small, typed, capability-based, designed for what Baku needs.

## Decision

Baku has **its own plugin API**, part of v1. VS Code compatibility is not planned.

- **Package**: a folder (or a `.bakuplugin` zip) with a manifest `baku-plugin.json`: id,
  name, version, licence, minimum Baku version, **activation events** (a language, a file
  pattern such as `sonar-project.properties`, a command, a setting), contributions (commands,
  panels, settings, status items, file icons, output channels) and **permissions**.
- **Code**:
  - **UI side**: an ES module run in a **dedicated Web Worker** (no DOM, no Tauri `invoke`),
    talking to Baku through a typed message API (`@baku/plugin-api`, versioned with semver).
    Panels are declared views rendered by Baku from data (trees, tables, Markdown, SARIF
    findings), so plugins inherit the themes, accessibility and translations of the app
    instead of shipping their own HTML.
  - **Native side** (optional): an executable or a `dotnet`/`node` script started by the Rust
    core, speaking JSON-RPC over stdio (as the workspace host and the language servers).
- **Permissions** declared in the manifest and approved by the user when the plugin is enabled:
  run processes (with the programs named), network (with the hosts named), read or write the
  workspace, a secret in the OS keychain under the plugin's own namespace (never another
  plugin's, never Baku's), diagnostics and findings, editor decorations. Nothing is granted
  implicitly; a plugin update that asks for more is approved again. `processes` is **not a
  sandbox**: a program runs with the user's rights. The core checks the arguments of a few known
  programs; the others, and native sides, are approved as a full access to the computer.
- **Lifecycle**: plugins are installed per user, enabled per user or per workspace, **disabled
  by default**, activated lazily on their activation events, never on the start-up path
  (ADR 0008), and a crashed or hung worker is stopped without affecting the app.
- **Built-in plugins** use exactly the same API: CodeQL and SonarQube (#52) are the first ones,
  bundled with Baku but disabled until the user turns them on. They shape the API and prove it.
  Jira, Confluence, GitHub and webhooks (#49, first built as core connectors) become built-in
  plugins too (decided 2026-11-03): they reach the kit's Rust connectors through core
  **services**, a permission like the others, rather than re-implementing the HTTP clients.
- **Distribution**: from a local folder or file in v1; a catalogue on the Bestiaire website
  (signed, like the app updates) later.
- **Licences**: a plugin states its licence in its manifest, and chooses it freely
  ([ADR 0022](0022-licence-gpl.md)); a built-in plugin follows
  `docs/licenses.md` like the app, and drives only tools installed and licensed by the user.

## Consequences

- New packages: `@baku/plugin-api` (types and client, published from this repository), the
  plugin host in the UI (workers, message router, contribution registry) and in the core
  (native processes, permissions, keychain namespaces).
- Contribution points are added when a real plugin needs them, starting with what #52 needs:
  commands, settings, a findings panel (SARIF), diagnostics and decorations, processes, network,
  secrets, output channels, status items.
- Translations: a plugin ships its own `fr`, `en`, `sr` texts; Baku falls back to English.
