# Additional permissions

Baku is free software under the GNU General Public License, version 3 or later
([LICENSE](LICENSE)). An IDE writes code into other people's projects: these additional
permissions, granted by the copyright holder under section 7 of the GPL, make sure that Baku's
licence never reaches them.

## 1. What Baku writes in your projects is yours

"Output" means any file or text that Baku generates for, inserts in or writes into a user's
project or workspace, including the parts of Baku itself that end up there: design pattern
templates (`src/templates/`), new file templates, editor snippets, code actions, workflows
converted from Windows Workflow Foundation 3 with their support classes (`dotnet/Baku.Wf3`),
generated designer classes, project, MSBuild, task and launch files, component preview pages.

You may use, copy, modify and distribute Output under the terms of your choice, proprietary ones
included, without any condition of the GPL, attribution included, even when Output contains
portions of Baku.

This permission does not cover Baku itself: a version of Baku that you distribute, its templates
included, stays under the GPL. It does not change the licence of third-party material either (a
NuGet or npm package added to your project keeps its own).

## 2. Plugins choose their licence

A plugin that works with Baku only through its plugin API ([docs/plugins.md](docs/plugins.md):
manifest, worker messages, JSON-RPC of the native side) may be distributed under the terms of
your choice, with or without Baku, even if it is considered to form a combined work with it.

## Parts under the MIT licence

- [`packages/plugin-api`](packages/plugin-api) (`@baku/plugin-api`), which plugins bundle:
  [MIT](packages/plugin-api/LICENSE).
- [`examples/`](examples), made to be copied: [MIT](examples/LICENSE).

## What needs no permission

Editing, building, running, testing, debugging or profiling an application with Baku has no effect
on that application's licence: the GPL covers Baku, not the work done with it.
