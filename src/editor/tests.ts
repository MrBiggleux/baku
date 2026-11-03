// "Run | Debug | Coverage" lenses over the tests in the editor (issues #45, #77): C# and F#
// test methods, JavaScript and TypeScript `it` / `test` calls, as discovered by the engine
// (store/tests.ts); "Coverage" runs the test with coverage when its project has a collector
// (lib/coverage/collectors.ts); a last lens shows the last result. Monaco asks for the lenses after its own debounce (never
// on a keystroke); the lookup is a few line reads per test of the file (lib/tests/lenses.ts).
import { t } from '../i18n';
import { coverageBlocker } from '../lib/coverage/collectors';
import { debugBlocker } from '../lib/tests/debug';
import { debugUnavailableText, formatDuration } from '../lib/tests/format';
import { locateTests } from '../lib/tests/lenses';
import { selectionOf, testKeyOf } from '../lib/tests/tree';
import { useLayout } from '../store/layout';
import { notify } from '../store/toasts';
import { testsOfFile, useTests } from '../store/tests';
import { monaco } from './monaco';

const LANGUAGES = [
  'csharp',
  'fsharp',
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
];

const RUN = 'baku.tests.run';
const DEBUG = 'baku.tests.debug';
const SHOW = 'baku.tests.show';
const COVER = 'baku.tests.cover';

type Model = monaco.editor.ITextModel;

/** Tab and location of a document's model (`baku://<tab id>/<path>`, editor/index.ts). */
function docOf(model: Model): { tabId: string; path: string } | null {
  if (model.uri.scheme !== 'baku') return null;
  return { tabId: model.uri.authority, path: model.uri.path.slice(1) };
}

function run(tabId: string, key: string, debug: boolean, coverage = false) {
  const selection = selectionOf(useTests.getState().tabs[tabId]?.views ?? [], key);
  if (!selection) return;
  const blocked = debug ? debugUnavailableText(debugBlocker(selection.view.project), t) : null;
  if (blocked) {
    notify.info(blocked);
    return;
  }
  void useTests.getState().run(tabId, [selection], { debug, coverage });
}

const NONE: monaco.languages.CodeLensList = { lenses: [], dispose() {} };

function lensesOf(model: Model): monaco.languages.CodeLensList {
  const doc = docOf(model);
  if (!doc) return NONE;
  const tab = useTests.getState().tabs[doc.tabId];
  if (!tab?.loaded) {
    // First test-like file of the tab: the discovery starts (the lenses follow its answer).
    void useTests.getState().load(doc.tabId);
    return NONE;
  }
  const found = testsOfFile(doc.tabId, doc.path);
  if (!found.length) return NONE;
  const dotnet = found[0].view.project.platform !== 'node';
  const located = locateTests(
    found.map((f) => f.test),
    model.getLineCount(),
    (line) => model.getLineContent(line),
    dotnet,
  );
  const lenses: monaco.languages.CodeLens[] = [];
  for (const { test, line } of located) {
    const item = found.find((f) => f.test === test);
    if (!item) continue;
    const range = { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 };
    const key = testKeyOf(item.view.key, test.id);
    const args = [doc.tabId, key];
    lenses.push({
      range,
      command: {
        id: RUN,
        title: `$(play) ${t('tests.lens.run')}`,
        tooltip: t('tests.lens.runTip'),
        arguments: args,
      },
    });
    const blocked = debugUnavailableText(debugBlocker(item.view.project), t);
    lenses.push({
      range,
      command: {
        id: DEBUG,
        title: `$(debug-alt-small) ${t('tests.lens.debug')}`,
        tooltip: blocked ?? t('tests.lens.debugTip'),
        arguments: args,
      },
    });
    if (!coverageBlocker(item.view.project))
      lenses.push({
        range,
        command: {
          id: COVER,
          title: `$(coverage) ${t('tests.lens.coverage')}`,
          tooltip: t('tests.lens.coverageTip'),
          arguments: args,
        },
      });
    const status = item.state?.status;
    if (status === 'passed' || status === 'failed' || status === 'skipped') {
      const duration = item.state?.durationMs ?? 0;
      const title =
        status === 'passed'
          ? `$(pass) ${t('tests.lens.passed', { duration: formatDuration(duration, t) })}`
          : status === 'failed'
            ? `$(error) ${t('tests.lens.failed')}`
            : `$(circle-slash) ${t('tests.lens.skipped')}`;
      lenses.push({ range, command: { id: SHOW, title, arguments: args } });
    }
  }
  return { lenses, dispose() {} };
}

let installed = false;

/** Registers the lenses and their commands, once. */
export function installTestLenses() {
  if (installed) return;
  installed = true;
  monaco.editor.registerCommand(RUN, (_accessor, tabId: string, key: string) =>
    run(tabId, key, false),
  );
  monaco.editor.registerCommand(DEBUG, (_accessor, tabId: string, key: string) =>
    run(tabId, key, true),
  );
  monaco.editor.registerCommand(COVER, (_accessor, tabId: string, key: string) =>
    run(tabId, key, false, true),
  );
  monaco.editor.registerCommand(SHOW, (_accessor, tabId: string, key: string) => {
    useTests.getState().select(tabId, key);
    useLayout.getState().show('tests');
  });
  const changed = new monaco.Emitter<monaco.languages.CodeLensProvider>();
  const provider: monaco.languages.CodeLensProvider = {
    onDidChange: changed.event,
    provideCodeLenses: (model) => lensesOf(model),
  };
  for (const language of LANGUAGES) monaco.languages.registerCodeLensProvider(language, provider);
  // New tests or results: the lenses again, at most every 150 ms during a run.
  let timer: ReturnType<typeof setTimeout> | null = null;
  useTests.subscribe((state, previous) => {
    if (state.tabs === previous.tabs || timer) return;
    timer = setTimeout(() => {
      timer = null;
      changed.fire(provider);
    }, 150);
  });
}
