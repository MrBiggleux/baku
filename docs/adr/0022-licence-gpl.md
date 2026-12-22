# 0022. GPL-3.0-or-later, with an exception for what Baku writes

- Status: **superseded** by [ADR 0024](0024-licence-mit.md) (accepted 2026-12-22, never published in a version)
- Specification: §9; replaces the MIT licence of the first versions
- Related: plugins ([ADR 0010](0010-plugins.md)), WF3 conversion ([ADR 0020](0020-wf3-migration.md)),
  [licenses.md](../licenses.md)

## Context

The repository goes public, as Gitsune, Datanuki and Loginu did, and takes the same licence as
them: a modified Baku that is distributed must stay free. An IDE raises one more question: can it
still be used to develop applications under another licence?

- **Using Baku** (editing, building, debugging) never affects the licence of the application: the
  GPL covers the program, not the work done with it.
- **Copying parts of Baku into the application** would. Baku does it: 31 design pattern
  templates, file templates, snippets, and whole support classes in the workflows converted from
  WF3 (hosts, an instance store). GCC and Bison have the same problem, solved by an exception.
- Baku's own processes that load the user's code (EF probe, scratch host) run on the developer's
  machine and are not distributed with the application: nothing to allow.

## Decision

- Baku is under **GPL-3.0-or-later** (`LICENSE`, Cargo workspace, `package.json`, built-in
  plugins).
- [`EXCEPTIONS.md`](../../EXCEPTIONS.md) grants two additional permissions (GPL, section 7): the
  code Baku writes in a project is the user's, under any licence and without attribution; a
  plugin that only uses the plugin API chooses its licence.
- `packages/plugin-api` (bundled by plugins) and `examples/` (made to be copied) stay **MIT**.
- The Bestiaire kit stays MPL-2.0, compatible with the GPL.

## Consequences

- Every component linked or bundled must be **compatible with GPL-3.0**. Checked on 2026-12-22 on
  the lockfiles and `licenses.md`: MIT, Apache-2.0, BSD, ISC, Zlib, Unicode-3.0, CC0-1.0,
  MPL-2.0, bzip2-1.0.6, CDLA-Permissive-2.0 (certificates, data), libgit2 (GPL-2.0 with its
  linking exception). EPL-2.0 (elkjs) and GPL-2.0-only code are out. Programs that Baku starts
  as separate processes (arduino-cli, arduino-language-server, CodeQL…) keep their own terms.
- A new feature that writes code of Baku into a project is covered by the exception; code of a
  third party that would end up there needs a permissive licence.
- An installer that is published needs its source: the public repository, at the tag of the version.
- Commits made before the change stay available under the MIT licence.
