# Security

Only the latest released version of Baku is maintained.

## Reporting a vulnerability

**Do not open a public issue.** Use GitHub's private reporting instead: **Security › Report a
vulnerability** in this repository. Describe the problem, the version concerned (Settings ›
About) and, if you can, the steps to reproduce it. Leave out anything sensitive (private code,
host names, tokens).

Reports are read by the author only; the fix is published with a release note once available.

## Known limit: open only workspaces you trust

Baku has no restricted mode yet. As in any IDE, opening a solution or a source file can run code
of the workspace: MSBuild targets, build scripts and procedural macros of Rust crates, the
TypeScript or Angular version installed in the workspace. Do not open a repository or an archive
you do not trust.

## Scope

Baku is a desktop application: workspaces and settings stay on the computer, tokens and API keys
in the system keychain. Reports about these are especially welcome:

- a token or API key leaving the keychain or the engine, or sent to another host than its own;
- workspace content sent to an AI provider beyond what the settings allow;
- a plugin doing more than the permissions the user approved;
- a file read or written outside the workspace without the user's choice;
- log reception (HTTP, UDP, syslog, OTLP) reachable from outside the machine when it should only
  listen locally;
- a downloaded tool or an update installed without its digest (or signature) being checked.
