// Rename in place of an explorer row (F2 or the menu, issue #31): Enter renames, Escape cancels,
// leaving the field renames when the name is valid (as in VS Code). The name is checked while
// typing: characters refused by a system, reserved names, a name taken in the folder. The label
// of an attached folder (issue #38) is renamed the same way, only checked as not empty. The
// solution file is renamed without its extension, which stays (`renameSolution`).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { renameAttached } from '../../lib/attachActions';
import { renameEntry, siblingsOf } from '../../lib/fileActions';
import { renameSolution } from '../../lib/solutionActions';
import { parentOf, validateName } from '../../lib/fileOps';
import { markedId } from '../../lib/locations';
import { useExplorer } from '../../store/explorer';

interface RenameInputProps {
  tabId: string;
  path: string;
  name: string;
  isDir: boolean;
  /** The label of an attached folder (`path` is `@<id>`), not a name on disk. */
  label?: boolean;
  /** The workspace's solution file: `name` is edited without its extension. */
  solution?: boolean;
}

/** Gives the keyboard back to the tree of the tab once the rename ends. */
const focusTree = (tabId: string) =>
  document.getElementById(`explorer-tree-${tabId}`)?.focus({ preventScroll: true });

export function RenameInput({
  tabId,
  path,
  name: fileName,
  isDir,
  label = false,
  solution = false,
}: RenameInputProps) {
  const t = useT();
  // A solution keeps its extension: only the rest of its name is edited.
  const extension = solution ? fileName.slice(fileName.lastIndexOf('.')) : '';
  const name = solution ? fileName.slice(0, fileName.length - extension.length) : fileName;
  const [value, setValue] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  // Set once the rename is sent or cancelled: the blur that follows does nothing.
  const finished = useRef(false);
  const siblings = useMemo(
    () => siblingsOf(tabId, parentOf(path)).filter((s) => s !== fileName),
    [tabId, path, fileName],
  );
  const error =
    value === name
      ? null
      : label
        ? value.trim()
          ? null
          : 'empty'
        : validateName(value + extension, siblings, fileName);

  // Selects the name without its extension, as file managers do (`Order` of `Order.cs`).
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    field.focus();
    const dot = isDir || solution ? -1 : name.lastIndexOf('.');
    field.setSelectionRange(0, dot > 0 ? dot : name.length);
  }, [name, isDir, solution]);

  const end = () => {
    finished.current = true;
    useExplorer.getState().setRenaming(tabId, null);
    focusTree(tabId);
  };
  const commit = () => {
    if (finished.current) return;
    if (error || value === name) return end();
    finished.current = true;
    const renamed = label
      ? renameAttached(tabId, markedId(path) ?? '', value)
      : solution
        ? renameSolution(tabId, value)
        : renameEntry(tabId, path, value);
    void renamed.then(() => {
      useExplorer.getState().setRenaming(tabId, null);
      focusTree(tabId);
    });
  };

  return (
    <span className="tree-rename">
      <input
        ref={input}
        className="tree-rename-input"
        value={value}
        aria-label={t('explorer.renameLabel', { name: fileName })}
        aria-invalid={!!error}
        aria-describedby={error ? `rename-error-${tabId}` : undefined}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        // React tip: the row and the tree also listen to these events; stopping them here keeps
        // the arrows, Enter and clicks in the field.
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            if (!error) commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            end();
          }
        }}
        onBlur={commit}
      />
      {error && (
        <span id={`rename-error-${tabId}`} className="tree-rename-error" role="alert">
          {t(`explorer.nameErrors.${error}`, { name: value + extension })}
        </span>
      )}
    </span>
  );
}
