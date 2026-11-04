// `.editorconfig` of the open documents (issue #63): each folder's file is read once per root
// and kept, each document's properties resolved once (lib/editorconfig.ts) and kept; a change
// of an `.editorconfig` reported by the file watcher forgets them, and the listeners (the
// facade, index.ts) apply the rules again. Nothing here runs on a keystroke.
import { backend } from '../lib/backend';
import {
  configLocations,
  propertiesFor,
  withinRoot,
  type EditorConfigFile,
  type EditorConfigProps,
} from '../lib/editorconfig';
import { joinName } from '../lib/fileOps';
import { onDisk } from '../lib/locations';
import { indentLanguageOf, resolveRules, type TextRules } from '../lib/textRules';
import { onFilesChanged } from '../store/fsWatch';
import { useSettings } from '../store/settings';

const CONFIG = '.editorconfig';

/** Text of the `.editorconfig` of a folder (`null`: none), by root and folder location. */
const files = new Map<string, Promise<string | null>>();
/** Properties of a document, by root and location. */
const resolved = new Map<string, Promise<EditorConfigProps>>();
const keyOf = (root: string, location: string) => `${root}\n${location}`;

function configText(root: string, dir: string): Promise<string | null> {
  const key = keyOf(root, dir);
  let text = files.get(key);
  if (!text) {
    text = backend.readFile(...onDisk(root, joinName(dir, CONFIG))).then(
      (file) => file.text,
      () => null,
    );
    files.set(key, text);
  }
  return text;
}

/** Folder of a location (`src/app/a.ts` → `src/app`, `a.ts` → ``). */
const folderOf = (location: string) =>
  location.includes('/') ? location.slice(0, location.lastIndexOf('/')) : '';

/** `.editorconfig` properties of a document of `root` (`path`: a location). */
export function editorConfigOf(root: string, path: string): Promise<EditorConfigProps> {
  const key = keyOf(root, path);
  let props = resolved.get(key);
  if (!props) {
    props = (async () => {
      const dirs = configLocations(folderOf(path));
      const texts = await Promise.all(dirs.map((dir) => configText(root, dir)));
      const found: EditorConfigFile[] = [];
      dirs.forEach((dir, i) => {
        const text = texts[i];
        if (text !== null) found.push({ dir: withinRoot(dir), text });
      });
      return propertiesFor(found, withinRoot(path));
    })();
    resolved.set(key, props);
  }
  return props;
}

/** Rules of a document of a language, from the settings and its `.editorconfig` properties. */
export function rulesOf(languageId: string, config: EditorConfigProps): TextRules {
  const { indentation, indentOverrides } = useSettings.getState();
  const language = indentLanguageOf(languageId);
  return resolveRules(indentation, language && indentOverrides[language], config);
}

type ConfigListener = (root: string) => void;
const listeners = new Set<ConfigListener>();

/** Follows the changes of the `.editorconfig` files of a root (already forgotten). */
export function onEditorConfigChange(listener: ConfigListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const isConfig = (location: string) => location === CONFIG || location.endsWith(`/${CONFIG}`);

onFilesChanged((_tabId, root, changed) => {
  const configs = changed === null ? null : changed.filter(isConfig);
  if (configs && !configs.length) return;
  for (const key of [...files.keys()])
    if (
      key.startsWith(`${root}\n`) &&
      (!configs || configs.some((c) => keyOf(root, folderOf(c)) === key))
    )
      files.delete(key);
  // Any document of the root may be under a changed folder: all resolved again.
  for (const key of [...resolved.keys()]) if (key.startsWith(`${root}\n`)) resolved.delete(key);
  for (const listener of listeners) listener(root);
});
