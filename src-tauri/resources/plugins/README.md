# Built-in plugins

Plugins shipped with Baku (ADR 0010), bundled into the application resources as `plugins/`
(`tauri.conf.json`), one folder per plugin with its `baku-plugin.json`. They use exactly the
same API as third-party plugins and are **disabled** until the user enables them in
Settings › Plugins. CodeQL and SonarQube (issue #52) are the first ones; Jira, Confluence,
GitHub and webhooks (issue #56) follow. Authoring guide: [docs/plugins.md](../../../docs/plugins.md).

The `main.js` of `jira`, `confluence`, `github` and `webhooks` are generated from
`src/plugins/builtin/<name>/` by `npm run plugins:build`: never edit them by hand.
