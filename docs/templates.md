# Design pattern templates

**New from pattern…** (explorer menu of a project or folder, palette) creates the files of a
design pattern in C# or TypeScript / Angular, written with the conventions of the project
(issue #55). Templates are **data**: a folder with a manifest, `template.json`, and the files
it renders. Baku ships 31 of them (`src/templates/patterns/`); a workspace, the user and plugins
add their own in the same format.

![The catalogue, the Strategy pattern and its diagram](screenshots/patterns.png)

## Guide and advisor

Each pattern has a **Guide** tab (issue #97), next to **Settings**: what it is for, when to use
it, when to avoid it (with the simpler alternative), an example in an application's vocabulary,
common pitfalls, and related patterns (links that select them). The search also reads the
guides.

![The Guide tab of the Strategy](screenshots/patterns-guide.png)

**What do you want to do?**, above the catalogue, takes a need in plain words ("accept several
payment methods", "undo and redo") and suggests up to three patterns of the language shown:

- **AI on** (Settings › AI, [AI.md](AI.md)): one request with a `suggest_patterns` tool. Sent:
  the need, the catalogue of the language (ids, titles, descriptions, guides, parameters, in
  English) and the project facts (C# version, nullable, Angular version). **No code, no path.**
  Each suggestion has its reason and values for the parameters it names; unknown templates,
  unknown parameters and values that do not fit (an identifier with a space, a choice that does
  not exist) are dropped. The advice ("what to do next") is shown under the suggestions.
- **AI off**, not ready (no key, no model), or the request fails: **local suggestions** from
  the guides (words of the need, accents folded, matched against the titles, keywords, guides
  and descriptions, in the UI language and in English); nothing is sent.

Picking a suggestion selects its template and fills in its parameters; the template is marked
in the list. With AI on and a need typed, the preview offers **Then ask the AI assistant to adapt
the code to my need** (ticked): after the creation, the AI panel opens with the need and the
created files as context chips, and the model proposes edits as usual.

![Suggestions of the AI for a payment need, the Strategy picked](screenshots/patterns-advisor.png)

## Where templates come from

| Source    | Folder                                                                          | Shown as     |
| --------- | ------------------------------------------------------------------------------- | ------------ |
| Built-in  | `src/templates/patterns/<csharp\|typescript>/<pattern>/`                        | (no badge)   |
| Plugin    | a folder of the plugin, `contributes.templates[].path`                          | Plugin _id_  |
| User      | `templates/` in Baku's configuration folder, one sub-folder per template        | My templates |
| Workspace | `.baku/templates/<template>/` of the workspace (checked in, shared by the team) | Workspace    |

A template whose `id` is already known **replaces** the earlier one, in this order: built-in,
plugin, user, workspace. A folder that cannot be read (bad JSON, unknown field, missing file,
wrong condition) is listed in the dialog with the field at fault; the others still load.

A plugin declares its templates in its manifest (it needs no permission: Baku reads the files,
the plugin's code does not run):

```json
"contributes": {
  "templates": [{ "id": "repository", "title": "%repository%", "path": "templates/repository" }]
}
```

Texts of a plugin's `template.json` may be `%key%` of its locales.

## `template.json`

```json
{
  "format": 1,
  "id": "csharp.strategy",
  "language": "csharp",
  "category": "behavioural",
  "title": { "en": "Strategy (with a resolver)", "fr": "Stratégie (avec un résolveur)", "sr": "…" },
  "description": { "en": "Interchangeable algorithms…", "fr": "…", "sr": "…" },
  "keywords": "strategy policy algorithm resolver",
  "diagram": "classDiagram\n  class I{{name}}Strategy {\n    <<interface>>\n  }\n{{#each strategies}}\n  I{{name}}Strategy <|.. {{this}}{{name}}Strategy\n{{/each}}",
  "parameters": [
    { "id": "name", "type": "identifier", "title": { "en": "Name" }, "default": "Payment" },
    {
      "id": "strategies",
      "type": "list",
      "title": { "en": "Strategies" },
      "default": ["Card", "PayPal"],
      "min": 1
    }
  ],
  "files": [
    { "path": "I{{name}}Strategy.cs", "template": "IStrategy.cs.tpl" },
    { "path": "{{item}}{{name}}Strategy.cs", "template": "Strategy.cs.tpl", "each": "strategies" }
  ],
  "registration": {
    "lines": [
      "{{#each strategies}}{{services}}.AddScoped<I{{name}}Strategy, {{this}}{{name}}Strategy>();\n{{/each}}"
    ],
    "usings": ["{{namespace}}"]
  },
  "packages": [{ "id": "MediatR", "version": "12.4.1", "when": "mediatr" }]
}
```

| Field                  | Meaning                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`               | `1`.                                                                                                                                                                                       |
| `id`                   | Unique; `language.name` by convention. The same id in a later source replaces the template.                                                                                                |
| `language`             | `csharp` or `typescript`.                                                                                                                                                                  |
| `framework`            | `angular`: offered only in an Angular workspace (an `angular.json` above the folder).                                                                                                      |
| `category`             | `creational`, `structural`, `behavioural` or `architecture` (the groups of the catalogue).                                                                                                 |
| `title`, `description` | A text, or `{ "en", "fr", "sr" }` (English is the fallback).                                                                                                                               |
| `keywords`             | Extra words for the search.                                                                                                                                                                |
| `guide`                | When to use the pattern (below): the **Guide** tab, the search and the advisor read it.                                                                                                    |
| `diagram`              | Mermaid source (`classDiagram`, `stateDiagram-v2`, `flowchart`…), rendered with the values typed: the preview of the structure.                                                            |
| `folder`               | Suggested sub-folder (`{{name\|kebab}}` for an Angular component); the user can change or empty it.                                                                                        |
| `indent`               | Spaces per level in the template files: 4 for C#, 2 for TypeScript by default (see "Style").                                                                                               |
| `requires`             | `{ "csharp": 10, "angular": 16 }`: minimum versions. Below the Angular one the template is disabled; below the C# one the dialog warns.                                                    |
| `parameters`           | What the dialog asks, below.                                                                                                                                                               |
| `files`                | `path` (placeholders allowed, relative, no `..`), `template` (a file of the folder), `when` (a condition), `each` (one file per item of a list parameter), `raw` (C#: no namespace added). |
| `registration`         | `lines` added where the services are registered (`{{services}}` is the receiver there; a line may give several with `\n`), `usings` the edited file needs, `when`.                         |
| `packages`             | NuGet or npm packages the code needs (`id`, `version`, `when`), shown in the dialog.                                                                                                       |

Unknown fields are refused, never ignored. A template folder holds at most 64 files of 256 KiB.

### Guide

```json
"guide": {
  "intent": { "en": "Puts interchangeable ways of doing the same job behind one interface…", "fr": "…", "sr": "…" },
  "useWhen": [{ "en": "Several payment providers do the same job differently", "fr": "…", "sr": "…" }],
  "avoidWhen": [{ "en": "Only one implementation: a plain method is enough", "fr": "…", "sr": "…" }],
  "example": { "en": "Checkout pays by card, PayPal or bank transfer…", "fr": "…", "sr": "…" },
  "pitfalls": [{ "en": "Two strategies with the same key", "fr": "…", "sr": "…" }],
  "related": ["csharp.state", "csharp.options"]
}
```

`intent` and `example` are texts, `useWhen` and `avoidWhen` lists of at least one text,
`pitfalls` an optional list, `related` optional template ids. Texts may hold `` `code` ``.
Built-in templates have a guide in the three languages, with two to four uses, at most three
cases to avoid and three pitfalls, texts of 300 characters at most, and related ids of their own
language (checked by `catalogue.test.ts`). Write uses with the words a developer would type to
describe a need: the local suggestions match them.

### Parameters

| `type`       | Input                                                                               | Value in the templates                |
| ------------ | ----------------------------------------------------------------------------------- | ------------------------------------- |
| `identifier` | a name, checked (letters, digits, `_`, not a C# or TypeScript keyword)              | the text                              |
| `text`       | any text (a type such as `IReadOnlyList<OrderDto>`, a section name)                 | the text, trimmed                     |
| `list`       | names separated by commas, each checked; `min`, `max` items                         | a list (for `#each`, `first`, `last`) |
| `boolean`    | a switch                                                                            | `true` / `false`                      |
| `choice`     | `options: [{ "value", "title" }]`, a segmented control (a list above three options) | the chosen `value`                    |

Every parameter has an `id` (not one of the context names below), a `title`, and may have a
`description`, a `default` and `when` (shown only when the condition holds).

## Template files

The files are text with placeholders (any extension; built-ins use `.tpl` so that tools leave
them alone):

| Syntax                                         | Result                                                                                                                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{{name}}`                                     | the value (a list: its items joined by `, `)                                                                                                                     |
| `{{name \| camel}}`                            | filters, chained: `pascal`, `camel`, `kebab`, `snake`, `upper`, `lower`, `plural`, `arg` (camelCase, `@` before a C# keyword); on a list first `first` or `last` |
| `{{#if cond}}…{{#elif cond}}…{{else}}…{{/if}}` | conditions                                                                                                                                                       |
| `{{#each list}}…{{this}}…{{/each}}`            | one copy per item: `this`, `@index`, `@first`, `@last`, `@next`, `@previous`                                                                                     |
| `{{?}}`, `{{!}}`                               | `?` and `!` when nullable reference types are enabled (`string{{?}}`, `default{{!}}`)                                                                            |
| `{{-- note --}}`                               | a comment, removed                                                                                                                                               |
| `\{{`                                          | a literal `{{` (Angular interpolation `\{{ item.label }}`)                                                                                                       |

A line holding only block tags (`{{#if …}}`, `{{else}}`, `{{/each}}`…) disappears with its line
break, so templates stay readable. In a file of `each`, `item` (and `this`, `@next`…) is its item.

**Conditions**: names, `"text"` and numbers, `!`, `&&`, `||`, parentheses, `==`, `!=`, `<`, `<=`,
`>`, `>=` (`angularVersion >= 17 && !mediatr`). A list is true when it has items, a text when not
empty. An unknown name, filter or an unclosed block is an error with its line, shown in the
dialog (and found by the tests of the built-ins).

### Context

Besides the parameters, every template sees:

| C#                                                                        | TypeScript / Angular                                                                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `namespace`: `RootNamespace` + folders                                    | `angular`: in an Angular workspace; `angularVersion`: major version of `@angular/core`                                                |
| `fileScoped`: C# 10 or later                                              | `standalone`; `standaloneProperty`: `standalone: true,` before v19, `standalone: false,` for NgModule components from v19, else empty |
| `nullable`: `Nullable` enabled (C# 8+)                                    | `signals` (v16+), `inject` (v14+), `functionalInterceptors` (v15+)                                                                    |
| `records`: C# 9+ and the switch "Use records"                             | `componentSuffix` / `componentType`, `serviceSuffix` / `serviceType`: `.component` / `Component`… or empty (Angular 20 file names)    |
| `langVersion`, `framework`                                                | `interceptorSuffix` (`.interceptor` or `-interceptor`), `prefix` (selectors), `style` (`scss`, `css`…)                                |
| `services`: receiver of the registration (`services`, `builder.Services`) | `nullable` is false                                                                                                                   |

**C# files** are written without a namespace: Baku keeps the `using` lines on top and wraps the
rest in the namespace of the folder, `namespace X;` from C# 10 or a block (indented one level)
before. `"raw": true` writes a `.cs` file as it is.

**Where the facts come from**: the MSBuild evaluation of the project (`RootNamespace`,
`LangVersion`, `Nullable`, target frameworks; the language version is the default of the
framework when `LangVersion` is not set: C# 12 for .NET 8, 7.3 for .NET Framework), and for
Angular `angular.json` (the project whose `root` holds the folder: `prefix`, the schematics'
`standalone`, `type` and `style`, the global styles) and `package.json`. Angular 20 dropped the
`.component` / `.service` suffixes of the generated names: a v20 workspace keeps them when its
schematics set `type` or when `.component.ts` files are already there.

### Style

The template files are indented by `indent` spaces per level. Baku writes each generated file
with the `.editorconfig` files above the folder (nearest wins, up to `root = true`):
`indent_style`, `indent_size` (or `tab_width`), `end_of_line`, `insert_final_newline`. Trailing
spaces go, and blank lines are never doubled, nor left right after `{` or before `}` (so that a
condition never leaves a gap).

## Dependency injection registration

When `registration` gives lines, the preview looks for where the services are registered: an
`IServiceCollection` extension method (`this IServiceCollection services`, before its last
`return services;`), a `ConfigureServices(IServiceCollection services)`, or the top-level
statements of a `Program.cs` (after the last `builder.Services…;` statement), in the project of
the folder first, then in the other projects (a list to choose from). The edit, with the `using`
of the new namespace when the file lacks it (its own namespace and its parents need none), is
previewed line by line; **the file changes only if "Register the services in" is ticked**, and
not at all while it has unsaved changes in the editor.

![The preview: files, and the registration in Program.cs](screenshots/patterns-preview.png)

## Snippets

Small cases need no dialog: `singleton`, `strategy`, `factory`, `builder`, `decorator`,
`observer`, `command`, `result` (C#) and `singleton`, `strategy`, `factory`, `decorator`,
`observer`, `store` (TypeScript, Angular) typed at the start of a line are Monaco snippets
(`src/templates/snippets.ts`, registered by `src/editor/snippets.ts`).

## Tests

- `src/lib/templates/engine.test.ts`: the engine, names, project facts, generation, manifests,
  registration sites and edits, loading of folders; `src/lib/editorconfig.test.ts`: `.editorconfig`
  (shared with the editor, issue #63).
- `src/lib/templates/advisor.test.ts`: the advisor (stems, local suggestions, the prompt, the
  checks of the AI's answer, the guide's validation), and typical needs found without AI among
  the built-ins.
- `src/lib/templates/catalogue.test.ts`: every built-in manifest is valid and translated, with its guide; every
  template, in every variant (defaults, each boolean flipped, each other choice), generates in a
  C# 12 / nullable / file-scoped context and a C# 9 / block / no-nullable / classes context; the
  TypeScript output of plain TypeScript and Angular 20, 18, 15 and 14 workspaces type-checks with
  the TypeScript compiler API (`strict`, `noImplicitOverride`, `noUnusedLocals`…), Angular and
  RxJS declared by stubs (`fixtures/angularStubs.ts`).
- `src/lib/templates/compile.test.ts`, **ignored by default**:
  `BAKU_TEMPLATES_DOTNET=1 npx vitest run src/lib/templates/compile.test.ts` generates every C#
  template and variant into two `dotnet new classlib` projects (C# 12 with `Nullable` enabled,
  C# 9 without; implicit usings off; warnings as errors), applies each registration edit to an
  `IServiceCollection` extension method, and builds them. Last run (.NET SDK 8.0.133, 3 November
  2026): 269 files and 22 registrations per project, both built with no warning.
- The TypeScript output was also checked once against the real packages: Angular 20 + RxJS 7
  (every context, 168 files), Angular 15 and Angular 14 (their contexts), all without error.
