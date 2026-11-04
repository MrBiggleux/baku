// Code coverage in the editor (issue #77, ADR 0014): a band per instrumented line in Monaco's
// line decorations column (covered, partly covered with stripes, never run hollow; the glyph
// margin stays for the breakpoints), a tint of the line, and the hit counts in the band's
// tooltip. From the last run with coverage of the tab (store/coverage.ts), shown or hidden by
// the Coverage panel; drawn again when the coverage or the document of the view changes.
import { lineStatus, type LineCoverage, type LineStatus } from '@bestiaire/coverage';
import { t } from '../i18n';
import { coverageOf, useCoverage } from '../store/coverage';
import { monaco } from './monaco';
import '../styles/coverage.css';

type Editor = monaco.editor.IStandaloneCodeEditor;
type Model = monaco.editor.ITextModel;

/** Tab and location of a document's model (`baku://<tab id>/<path>`, editor/index.ts). */
function docOf(model: Model): { tabId: string; path: string } | null {
  if (model.uri.scheme !== 'baku') return null;
  return { tabId: model.uri.authority, path: model.uri.path.slice(1) };
}

/** Tooltip of a band: its state and its hits. */
export function coverageTip(line: LineCoverage, status: LineStatus): string {
  switch (status) {
    case 'uncovered':
      return t('coverage.hover.uncovered');
    case 'partial':
      return t('coverage.hover.partial', {
        count: line.hits,
        covered: line.coveredBranches ?? 0,
        total: line.branches ?? 0,
      });
    default:
      return line.branches
        ? t('coverage.hover.coveredBranches', { count: line.hits, total: line.branches })
        : t('coverage.hover.covered', { count: line.hits });
  }
}

/** Bands and tints of an editor view. */
export function installCoverage(editor: Editor) {
  const decorations = editor.createDecorationsCollection();
  let drawn: unknown = null;

  const draw = () => {
    const model = editor.getModel();
    const doc = model && docOf(model);
    const file = doc ? coverageOf(doc.tabId, doc.path) : null;
    if (file === drawn) return;
    drawn = file;
    if (!model || !file) {
      decorations.clear();
      return;
    }
    const count = model.getLineCount();
    decorations.set(
      file.lines
        .filter((line) => line.line <= count)
        .map((line) => {
          const status = lineStatus(line);
          return {
            range: new monaco.Range(line.line, 1, line.line, 1),
            options: {
              isWholeLine: true,
              linesDecorationsClassName: `cov-band ${status}`,
              linesDecorationsTooltip: coverageTip(line, status),
              className: `cov-line ${status}`,
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          };
        }),
    );
  };

  const model = editor.onDidChangeModel(() => {
    drawn = null;
    draw();
  });
  // React tip outside React: a zustand subscription, with a cheap check of what this view shows.
  const unsubscribe = useCoverage.subscribe((state, previous) => {
    const current = editor.getModel();
    const doc = current && docOf(current);
    if (doc && state.tabs[doc.tabId] !== previous.tabs[doc.tabId]) draw();
  });
  editor.onDidDispose(() => {
    unsubscribe();
    model.dispose();
  });
  draw();
}
