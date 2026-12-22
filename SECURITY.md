# Security

Only the latest released version of Baku is maintained.

## Reporting a vulnerability

**Do not open a public issue.** Use GitHub's private reporting instead: **Security › Report a
vulnerability** in this repository. Describe the problem, the version concerned (Settings ›
About) and, if you can, the steps to reproduce it. Leave out anything sensitive (private code,
host names, tokens).

Reports are read by the author only; the fix is published with a release note once available.

## Workspace trust

Baku asks before running anything of a folder ([ADR 0023](docs/adr/0023-workspace-trust.md)). Until
you trust it, the folder is in restricted mode: it can be read and edited, and none of its code
runs (MSBuild targets, build scripts, tasks, the TypeScript version installed in it). Once trusted,
its code has your rights, as in any IDE: trust only what you know.

## Scope

Baku is a desktop application: workspaces and settings stay on the computer, tokens and API keys
in the system keychain. Reports about these are especially welcome:

- a token or API key leaving the keychain or the engine, or sent to another host than its own;
- workspace content sent to an AI provider beyond what the settings allow;
- code of a folder in restricted mode that runs;
- a plugin doing more than the permissions the user approved;
- a file read or written outside the workspace without the user's choice;
- log reception (HTTP, UDP, syslog, OTLP) reachable from outside the machine when it should only
  listen locally;
- a downloaded tool or an update installed without its digest (or signature) being checked.
