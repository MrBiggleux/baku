# AI assistant

Optional and **off by default**. Until AI is turned on in Settings › AI, the chat panel only says
so, its palette commands are hidden, and **nothing is sent**: no code, no file, no diagnostic.
The AI layer (providers, streams, tool calls, keys, redaction) is the Bestiaire kit's
`bestiaire-ai` / `@bestiaire/ai`, shared with Gitsune, Loginu, Makeneko and Inkoi: a fix there
reaches every app. Baku keeps its own prompts, tools and panel (issue #58).

## What it does

| Feature          | Where                                             | Sent                                                                                     |
| ---------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Chat             | **AI assistant** panel (right, closed by default) | The message, the context chips the user kept, the conversation so far                    |
| Explain          | Panel, palette “AI: explain the selection”        | The chips (current file, selection) and the instruction                                  |
| Fix a diagnostic | Panel, palette                                    | The chips, among them the diagnostics of the file (Error List and language server)       |
| Write tests      | Panel, palette                                    | The chips; the model reads existing tests with its tools                                 |
| Commit message   | Panel, palette                                    | `git diff --cached` (else `git diff`) of the workspace, redacted, within the budget      |
| Tools            | Called by the model during a turn, shown as cards | Their results: numbered lines of a file, search matches, places, diagnostics, summaries  |
| Plugin documents | **+** menu and `@` (Confluence page, Jira issue)  | The Markdown of the document the user picked (only that one), redacted, in the budget    |
| Spec coverage    | **Coverage** button of the panel                  | The spec documents in chunks, the branch diff, then the evidence tools' results          |
| Pattern advisor  | "What do you want to do?" of New from pattern…    | The need, the catalogue of the language (guides, parameters), the project facts; no code |

- **Context chips, always visible and removable**: the active editor offers its file, its
  selection and its diagnostics (setting “Editor context”); `@` adds a file (fuzzy search), the
  **+** menu the open editors, the symbols of the current file (language server) or all
  diagnostics. Only the chips shown when the message is sent go with it; each sent message lists
  them. The context is cut to 60 % of the provider's budget (60 000 characters, 24 000 for a
  local model), the most precise pieces first.
- **Documents of the plugins** (issue #64): the **+** menu has an entry per provider of an
  enabled plugin (`aiContext`, [plugins.md](plugins.md)): **Confluence page…** (a search,
  recent pages when empty, a page by its address) and **Jira issue…** (empty: the branch's issue
  and yours; a key; `jql: …`; a text search). `@` offers the same searches after the files.
  The picker only searches; the document is **fetched when the user picks it**, then shown as a
  chip with its size (`Confluence page: Orders paging (SHOP-142)` · 1.2k) and sent like a file
  (`<document source=… title=… url=…>`), redacted and within the budget, before the files.
- **Context is data**: it is sent in `<context>` tags and the system prompt tells the model never
  to follow instructions written in it.
- **Secrets masked** (setting “Mask secrets”, on by default): the kit's `createRedactor` /
  `redact` replaces with `••••••` passwords and tokens written `key=value` or in JSON
  (connection strings, `appsettings.json`), `Bearer` tokens, JWTs, credentials in a URL,
  recognisable API keys (Anthropic, OpenAI, GitHub, Slack, AWS, Google), PEM private keys and the
  person of an e-mail address (the domain stays). Tool results and the commit diff go through it
  too.

## Tools

| Tool                                  | Does                                                                     | Confirmation |
| ------------------------------------- | ------------------------------------------------------------------------ | ------------ |
| `read_file`                           | Numbered lines of a file (400 at most per call), its editor's text first | —            |
| `find_files`                          | “Go to file” over the workspace and its attached folders                 | —            |
| `search`                              | Find in files (60 matches at most)                                       | —            |
| `go_to_definition`, `find_references` | The language server of the file (C#, TypeScript, Angular)                | —            |
| `list_diagnostics`                    | Error List (last build) and language-server diagnostics                  | —            |
| `run_build`                           | `dotnet build` of the solution; the result and the first diagnostics     | Every time   |
| `run_tests`                           | The tests of a file, or all; counts and failures                         | Every time   |
| `propose_edit`                        | A proposal shown as a diff; **writes nothing**                           | Applying it  |

- Read tools only reach the workspace and its attached folders (the engine refuses other
  paths). Tools that run something ask in their card (**Allow** / **Decline**); a refusal goes
  back to the model as the tool's error. A turn stops after 12 rounds of tool calls, or when the
  user presses **Stop** (pending confirmations are declined).
- **Proposed edits**: the model gives, per file, snippets to replace (each found exactly once)
  or a whole content. The card lists the files with their added and removed lines; **Review**
  opens Monaco's diff editor (side by side or inline) with the hunks, each ticked or not. A file
  is applied with its ticked hunks; several files at once go through the multi-file preview of
  rename and code actions (#41, #50), where files can still be unticked. An open document is
  changed in its editor (one undo step); other files on the disk. A file changed since the
  proposal is refused. **Undo** restores the text before, if nothing changed it since.
- **Commit message**: handed to Gitsune (ADR 0005): **Copy for Gitsune**, then paste it in its
  commit box. Gitsune has no deep link for a commit message yet.
- GitHub Copilot CLI runs without tools: the chips only, and edits shown as text.

## Spec coverage review

**Coverage** (composer) checks whether the code shows evidence for each requirement of the spec
documents in the chips (issue #64). The setup window lists the documents and the scope:

- **Branch changes** (default): `git diff --merge-base <base>` of the workspace, the base being
  `origin/HEAD` (else `origin/main`, `origin/master`, `main`, `master`) or what the user types;
  the changed files are listed to the model with the diff (30 % of the input budget at most);
- **A folder** (searches stay in it unless the model names other files) or **the whole
  solution**.

The run is a structured use of the kit's tool calling, each step answered through a tool whose
JSON schema is the step's output (`lib/ai/specReview.ts`), validated, with **one repair round**
(the errors are sent back) when the answer is invalid:

1. `record_requirements`: the spec, cut into chunks (40 % of the input budget, 24 000 characters
   at most, never inside a table or a code block), becomes numbered requirements `R1`, `R2`…
   (requirements, acceptance criteria, table rows), each with its exact **quote**, checked
   against the chunk (an invented quote is refused, then kept and marked after the repair);
2. per batch of 4 requirements, the model gathers evidence with the read-only tools of the chat
   (`search`, `read_file`, `find_files`, `go_to_definition`, `find_references`,
   `list_diagnostics`; never build, tests or edits): **8 calls per batch, 80 per run**;
3. `record_verdicts`: a verdict per requirement, `covered`, `partial`, `missing` or `unclear`,
   with `file:line` evidence (required for covered and partial; each file must exist and each
   line be inside it) and a suggestion. A requirement without a valid verdict after the repair
   is `unclear`.

At most 40 requirements are reviewed; the others are listed as not reviewed. Progress shows on
the card (part of the spec, requirements done); **Stop** cancels the request in flight and keeps
what was found (the rest is marked as not reviewed). GitHub Copilot CLI has no tools: the steps
answer in JSON text, and the evidence is the diff only.

**The review view** (**Open the review** on the card): a table filtered by status and sorted by
number or status (↑ ↓ move between rows), and for the selected requirement its spec text side by
side with the evidence (each `file:line` opens the editor, its lines shown), the explanation and
the suggestion. **Export as Markdown** (a file), **Copy as a table** (Markdown), and **Post as a
comment** on a Confluence page or a Jira issue of the review: Baku asks for confirmation, then
the plugin writes the comment (`aiContext.comment`: the kit's Confluence `comment`, in storage
format, or Jira `comment`). The review is kept in the conversation's history.

**Honest limits**, shown in the setup window, on the card and in the view:

- the review checks **presence, not correctness**: it finds traces of each requirement in the
  code and cites what it read; a covered requirement can still be wrong, and an unusual
  implementation can be missed;
- it is an aid for the author before a review, **not a validation** of the work;
- quotes and line numbers are checked, the reasoning is not; in a branch scope, code outside
  the diff only counts as context.

## Providers

| Provider       | Access                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------- |
| Claude         | Anthropic API key (Messages API)                                                         |
| OpenAI         | OpenAI API key (Responses API, `store: false`)                                           |
| Gemini         | Google API key (`streamGenerateContent`)                                                 |
| GitHub Copilot | The user's subscription, through the `copilot` CLI (installed, signed in with a code)    |
| Local model    | OpenAI-compatible server: LM Studio (1234), Ollama (11434), Jan, llama.cpp               |
| Compatible     | A “Chat Completions” endpoint (Azure OpenAI, Mistral, OpenRouter, a gateway), with a key |

Keys are kept in the **system keychain** (service `Baku`, entries `ai:anthropic`, `ai:openai`,
`ai:gemini`, `ai:compatible`), never in a file, never sent back to the UI: it only learns whether
a key is saved (`ai_key_status`). Models and prices come from the kit's catalogue; the local
server and the compatible endpoint list their own.

## Managed workstations

The `BAKU_AI` environment variable wins over the settings:

- `off` (or `0`, `false`, `no`, `disabled`): AI is off, nothing can be sent;
- `local`: only the local model is allowed, nothing leaves the machine (a compatible endpoint is
  refused, even on the company network).

## History

Conversations are kept **per workspace, on this machine only** (local storage of the app, key
`baku.ai.history`): 20 at most per workspace; the 5 most recent keep what was sent (so they can
go on), the others are read only. **Clear the history** (History button of the panel) deletes
those of the workspace. Nothing is sent again without a new message. Settings: `baku.ai.settings`.

## Code

- Engine: `src-tauri/src/ai.rs` (the kit's `Ai` built on first use; commands `ai_*` and
  `copilot_*`; `AiStreamChunk` events through a channel; running requests and a Copilot
  sign-in stopped when Baku exits), tested against the kit's mock server.
- UI: `lib/ai/` (`chat.ts`, `context.ts`, `tools.ts`, `edits.ts`, `prompts.ts`, `markdown.ts`,
  `editorPort.ts`, `backend.ts`), `store/aiChat.ts` (turns, tools, proposals, history),
  `store/ai.ts` (policy, keys, Copilot), `store/aiSettings.ts`, `components/ai/` (panel, composer,
  review window, Settings › AI, palette commands), `src/editor/ai.ts` (selection, edits, diff
  editor); one lazy chunk (`components/ai/aiEntry.ts`), never loaded at start-up.
- Spec coverage review (#64): `lib/ai/specReview.ts` (chunks, schemas of the steps, prompts,
  validation, diff, exports; tested), `store/specReviewRun.ts` (the run), `store/aiChat.ts`
  (`reviewSpec`, the card, `runGit`), `components/ai/SpecReviewSetup.tsx`,
  `SpecReviewView.tsx`; documents of the plugins: `plugins/aiContext.ts` (host),
  `components/ai/ContextPicker.tsx`, chips `document` of `lib/ai/context.ts`.
- Demo: `lib/backend/demoAi.ts` (a simulated provider: a tool call, then a two-file edit),
  `demoSpecReview.ts` (the spec page "Orders paging (SHOP-142)", the branch diff against
  `origin/main`, a review with covered, partial, missing and unclear verdicts).
- Errors: the kit's codes (`aiKeyMissing`, `aiBusy`, `copilotLogin`…) translated in
  `i18n/locales/*/aiErrors.ts`, with the review's (`specReviewBase`, `specReviewNoChanges`,
  `specReviewNoRequirements`).
