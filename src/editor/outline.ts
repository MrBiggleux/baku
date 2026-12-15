// Structural outlines of the editor (Outline panel, issue #70): JSON and XML documents (.json,
// .csproj, .props, .resx, .config, XAML…) without a language server get the tree of their keys
// or elements, plain texts (text files, notes) the tree of their titles, from a light scan
// (lib/outlineStructure.ts), published in store/outline.ts for the
// active document of each tab while the panel is open: when it becomes active, when the panel
// opens, and 400 ms after the last edit (never on the keystroke path). The language servers'
// symbols are published by lsp.ts, the Markdown headings by the preview.
//
// The scan is linear and capped (`MAX_NODES`): a 1 MB file takes a few milliseconds, so it runs
// here rather than in a worker; larger documents are not scanned.
import { jsonOutline, textOutline, xmlOutline } from '../lib/outlineStructure';
import { useEditors } from '../store/editors';
import { onOutlineWanted, outlineWanted, useOutline } from '../store/outline';
import { isServed, uriOf } from './lsp';
import { monaco } from './monaco';

/** Monaco languages with a structural outline. */
const STRUCTURES: Record<string, 'json' | 'xml' | 'text'> = {
  json: 'json',
  jsonc: 'json',
  xml: 'xml',
  plaintext: 'text',
};
const STRUCTURAL = new Set<string>(Object.values(STRUCTURES));
const SCANS = { json: jsonOutline, xml: xmlOutline, text: textOutline };

const DELAY = 400;
/** Largest document scanned (characters). */
const MAX_LENGTH = 4_000_000;

const timers = new Map<string, number>();

/** Main tab and path of a model of the editor (`baku://<tab>/<path>`). */
const placeOf = (model: monaco.editor.ITextModel) =>
  model.uri.scheme === 'baku'
    ? { tabId: model.uri.authority, path: model.uri.path.slice(1) }
    : null;

function refresh(tabId: string, path: string) {
  if (!outlineWanted() || useEditors.getState().of(tabId).active !== path) return;
  const model = monaco.editor.getModel(uriOf(tabId, path));
  const source = model && STRUCTURES[model.getLanguageId()];
  if (!model || !source || isServed(model)) return;
  if (model.getValueLength() > MAX_LENGTH) {
    useOutline.getState().publish(tabId, { path, source, symbols: [], truncated: true });
    return;
  }
  const text = model.getValue();
  const { symbols, truncated } = SCANS[source](text);
  useOutline.getState().publish(tabId, { path, source, symbols, truncated });
}

function schedule(tabId: string, path: string, delay = DELAY) {
  const key = `${tabId}\n${path}`;
  clearTimeout(timers.get(key));
  timers.set(
    key,
    window.setTimeout(() => {
      timers.delete(key);
      refresh(tabId, path);
    }, delay),
  );
}

// Models of the structured languages: refreshed after an edit, forgotten when closed (the
// listeners go with the model).
const watch = (model: monaco.editor.ITextModel) => {
  const place = placeOf(model);
  if (!place) return;
  const { tabId, path } = place;
  model.onDidChangeContent(() => {
    if (STRUCTURES[model.getLanguageId()] && outlineWanted()) schedule(tabId, path);
  });
  // A note whose language changes (JSON detected, chosen by hand): its outline follows.
  model.onDidChangeLanguage(() => {
    if (STRUCTURES[model.getLanguageId()]) schedule(tabId, path, 0);
    else if (STRUCTURAL.has(useOutline.getState().byTab[tabId]?.source ?? ''))
      useOutline.getState().clear(tabId, path);
  });
  model.onWillDispose(() => {
    clearTimeout(timers.get(`${tabId}\n${path}`));
    timers.delete(`${tabId}\n${path}`);
    if (STRUCTURES[model.getLanguageId()]) useOutline.getState().clear(tabId, path);
  });
  // Loaded after it became active (the store says so first, the model comes with the file).
  if (STRUCTURES[model.getLanguageId()]) schedule(tabId, path, 0);
};
monaco.editor.getModels().forEach(watch);
monaco.editor.onDidCreateModel(watch);

/** Active documents of every main tab. */
const actives = () =>
  Object.entries(useEditors.getState().tabs).flatMap(([tabId, tab]) =>
    tab.active ? [{ tabId, path: tab.active }] : [],
  );

// The outline follows the active document, and is built when the panel opens.
useEditors.subscribe((state, previous) => {
  for (const [tabId, tab] of Object.entries(state.tabs))
    if (tab.active && tab.active !== previous.tabs[tabId]?.active) schedule(tabId, tab.active, 0);
});
onOutlineWanted(() => actives().forEach(({ tabId, path }) => schedule(tabId, path, 0)));
