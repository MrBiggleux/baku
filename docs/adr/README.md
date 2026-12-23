# Architecture decision records

| #                                            | Decision                                                          | Status                               |
| -------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------ |
| [0001](0001-editor-monaco.md)                | Editor component: Monaco                                          | Accepted (2026-11-02)                |
| [0002](0002-highlighting-textmate.md)        | Lexical highlighting: TextMate grammars, semantic tokens from LSP | Accepted (2026-11-02)                |
| [0003](0003-language-servers-on-demand.md)   | Language servers and debug adapters downloaded on first use       | Accepted (2026-11-02)                |
| [0004](0004-shared-packages-in-bestiaire.md) | Shared Bestiaire packages live in the `bestiaire` repository      | Accepted (2026-11-02)                |
| [0005](0005-github-split-with-gitsune.md)    | GitHub features: what Baku shows, what it hands off to Gitsune    | Accepted (2026-11-02)                |
| [0006](0006-markdown-confluence-fidelity.md) | Markdown ↔ Confluence fidelity policy                             | Accepted (2026-11-02; built at v1.x) |
| [0007](0007-external-runtimes.md)            | .NET SDK and Node.js used from the machine, never bundled         | Accepted (2026-11-02)                |
| [0008](0008-performance-in-ci.md)            | How performance targets are measured                              | Accepted (2026-11-02)                |
| [0009](0009-workspaces-in-main-tabs.md)      | Workspaces in main tabs (like Rider on macOS)                     | Accepted (2026-11-02)                |
| [0010](0010-plugins.md)                      | Third-party plugins with Baku's own API                           | Accepted (2026-11-03)                |
| [0011](0011-dotnet-code-in-the-kit.md)       | .NET code in the Bestiaire kit                                    | Accepted (2026-11-03; part 2)        |
| [0012](0012-diagnostics-host.md)             | Diagnostics host and profiling                                    | Accepted (2026-11-03; part 2)        |
| [0013](0013-captures.md)                     | Captures: documents, storage and secrets                          | Accepted (2026-11-03; part 2)        |
| [0014](0014-code-coverage.md)                | Code coverage                                                     | Accepted (2026-11-03; part 2)        |
| [0015](0015-decompilation.md)                | Decompilation                                                     | Accepted (2026-11-03; part 2)        |
| [0016](0016-telemetry-of-runs.md)            | Telemetry of runs                                                 | Accepted (2026-11-03; part 2)        |
| [0017](0017-endpoint-tester.md)              | Endpoint tester: Kodama's engine in the kit                       | Accepted (2026-11-03; part 2)        |
| [0018](0018-ef-manager.md)                   | Entity Framework manager                                          | Accepted (2026-11-03; part 2)        |
| [0019](0019-embedded-boards.md)              | Boards of the Arduino ecosystem: sketches, serial, USB, debugging | Accepted (2026-11-04; part 3)        |
| [0020](0020-wf3-migration.md)                | Windows Workflow Foundation 3 migration assistant                 | Accepted (2026-11-06)                |
| [0021](0021-rust-and-cpp.md)                 | Rust and C/C++ projects                                           | Accepted (2026-11-07)                |
| [0022](0022-licence-gpl.md)                  | GPL-3.0-or-later, with an exception for what Baku writes          | Superseded by 0024                   |
| [0023](0023-workspace-trust.md)              | Workspace trust and restricted mode                               | Accepted (2026-12-22)                |
| [0024](0024-licence-mit.md)                  | Back to the MIT licence, with a waiver for what Baku writes       | Accepted (2026-12-22)                |
| [0025](0025-updates-from-github.md)          | Updates from the GitHub releases                                  | Accepted (2026-12-23)                |

A proposed decision is not implemented before it is accepted.

ADRs 0011 to 0018 record the 24 decisions of the [part 2 plan](../part2-plan.md) (section 10),
accepted by the author on 2026-11-03. Decision 1 (order of the milestones P2-M1 to P2-M8) is
recorded in the specification's roadmap (§12); decision 24 amends specification §1 and is also
part of ADR 0012.

ADR 0019 records the nine decisions of the [embedded boards plan](../embedded-plan.md)
(section 9, part 3), accepted by the author on 2026-11-04.

ADR 0020 records the nine decisions (W1 to W9) of the Windows Workflow Foundation 3 migration
assistant, accepted by the author on 2026-11-06.
