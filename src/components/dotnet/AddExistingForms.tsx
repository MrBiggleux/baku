// "Add existing" windows of the solution and of its folders: projects or solution items, several
// at a time (typed with suggestions, taken from those found in the workspace, or browsed), and a
// whole folder, mirrored as solution folders with its projects and, if wanted, its other files.
// Nothing moves on disk: the solution refers to the files where they are.
import { FileText, FolderKanban, Plus, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { baseName, dirOf } from '../../lib/explorerTree';
import { insideRoot } from '../../lib/projectProperties';
import { editSolution, expandFolder } from '../../lib/solutionActions';
import { allProjects, folderOperations, itemsFolder } from '../../lib/solutionEdit';
import type { FolderScan, SolutionOperation, Workspace } from '../../lib/types';
import { useProjectDialogs } from '../../store/projectDialogs';
import { errorText } from '../../store/toasts';
import { Combobox } from '../Select';
import { Field, Spinner, Switch } from '../ui';
import { FolderSelect } from './FolderSelect';
import { FORM_ID, folderLabel, type BodyProps } from './solutionDialog';

/** Extensions of the project files offered by "Existing project". */
const PROJECT_FILE = /\.(cs|fs|vb|es|sql)?proj$/i;

/** Projects already in the solution, compared as Windows compares paths. */
function useProjectsOf(workspace: Workspace) {
  return useMemo(
    () => new Set(allProjects(workspace.solution.nodes).map((p) => p.path.toLowerCase())),
    [workspace],
  );
}

/** Search of the engine's index (as "Go to file"), a moment after the last key. */
function useFound(root: string, query: string): string[] {
  const [found, setFound] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const search = query
        ? backend.findFiles([root], query, 200)
        : Promise.resolve({ matches: [], indexing: false });
      search.then(
        (result) => !cancelled && setFound(result.matches.map((f) => f.path)),
        () => {},
      );
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [root, query]);
  return found;
}

/** Applies the operations, opens the folder they fill and closes the window. */
async function apply(
  { dialog, setBusy }: Pick<BodyProps, 'dialog' | 'setBusy'>,
  operations: SolutionOperation[],
  failure: string,
) {
  const last = operations.at(-1);
  const reveal = last?.op === 'addProject' ? `p:${last.project}` : undefined;
  setBusy(true);
  const ok = await editSolution(dialog.tabId, operations, failure, reveal);
  setBusy(false);
  if (!ok) return;
  for (const operation of operations) {
    const folder =
      operation.op === 'addProject'
        ? operation.to
        : operation.op === 'addFile'
          ? operation.folder
          : undefined;
    if (folder) expandFolder(dialog.tabId, folder);
  }
  useProjectDialogs.getState().close();
}

export function AddExistingForm({
  workspace,
  folder: initialFolder,
  items,
  busy,
  setBusy,
  setReady,
  dialog,
}: BodyProps & { folder: string; items: 'project' | 'file' }) {
  const t = useT();
  const project = items === 'project';
  const [path, setPath] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [folder, setFolder] = useState(initialFolder);
  const inSolution = useProjectsOf(workspace);
  const matches = useFound(workspace.root, path.trim() || (project ? 'proj' : ''));
  const found = matches.filter(
    (p) =>
      !chosen.includes(p) &&
      (!project || (PROJECT_FILE.test(p) && !inSolution.has(p.toLowerCase()))),
  );

  /** A file of the workspace relative to its root, else absolute (outside the workspace). */
  const normalise = (file: string) =>
    insideRoot(workspace.root, file.trim()) ?? file.trim().replace(/\\/g, '/');
  const refusal = (file: string) =>
    project && !PROJECT_FILE.test(file)
      ? t('dotnet.solution.addExisting.notProject')
      : project && inSolution.has(file.toLowerCase())
        ? t('dotnet.solution.addExisting.already')
        : null;
  const typed = path.trim() ? normalise(path) : null;
  const typedRefusal = typed && refusal(typed);
  // A path typed and not yet added to the list counts: Enter adds it with the others.
  const all = typed && !typedRefusal && !chosen.includes(typed) ? [...chosen, typed] : chosen;
  useEffect(() => {
    setReady(all.length > 0);
  }, [all.length, setReady]);

  const add = (files: readonly string[]) => {
    const values = files.map(normalise).filter((file) => file && !refusal(file));
    if (!values.length) return;
    // React tip: the function form of the setter reads the latest list, even when several calls
    // are made before the next render.
    setChosen((current) => [...current, ...values.filter((v) => !current.includes(v))]);
    setPath('');
  };

  const browse = async () => {
    const picked = await backend.pickFiles(workspace.root, project ? 'project' : 'any');
    if (picked) add(picked);
  };

  const target = project ? folder : folder || itemsFolder(workspace.solution.nodes);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!all.length || busy) return;
    await apply(
      { dialog, setBusy },
      all.map((file) =>
        project
          ? { op: 'addProject', project: file, ...(folder ? { to: folder } : {}) }
          : { op: 'addFile', folder: target, file },
      ),
      t('dotnet.solution.failed.add'),
    );
  };

  return (
    <form id={FORM_ID} className="add-existing" onSubmit={(e) => void submit(e)}>
      {!project && (
        <p className="faint">
          {t('dotnet.solution.addExisting.into', {
            folder: folderLabel(target, t('dotnet.solution.root')),
          })}
        </p>
      )}
      <Field
        label={t('dotnet.solution.addExisting.path')}
        help={
          typedRefusal &&
          !found.length && (
            <span className="new-file-error" role="alert">
              {typedRefusal}
            </span>
          )
        }
      >
        <div className="add-existing-path">
          <Combobox
            className="input mono"
            data-autofocus
            value={path}
            spellCheck={false}
            style={{ flex: 1 }}
            placeholder={t(
              project
                ? 'dotnet.solution.addExisting.projectPlaceholder'
                : 'dotnet.solution.addExisting.itemPlaceholder',
            )}
            suggestions={found}
            onChange={setPath}
            onPick={(file) => add([file])}
          />
          <button type="button" className="btn" onClick={() => void browse()}>
            {t('dotnet.solution.addExisting.browse')}
          </button>
        </div>
      </Field>
      {project && (
        <div className="field">
          <span className="field-label">{t('dotnet.solution.newProject.folder')}</span>
          <FolderSelect
            workspace={workspace}
            value={folder}
            aria-label={t('dotnet.solution.newProject.folder')}
            onChange={setFolder}
          />
        </div>
      )}
      {chosen.length > 0 && (
        <div className="field">
          <span className="field-label">{t('dotnet.solution.addExisting.chosen')}</span>
          <ul className="props-list candidates">
            <AnimatePresence initial={false}>
              {chosen.map((file) => (
                <motion.li
                  key={file}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  <span className="add-existing-name">
                    <span className="strong">{baseName(file)}</span>
                    <span className="faint mono ellipsis" title={file}>
                      {file}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={t('dotnet.solution.addExisting.drop', { name: baseName(file) })}
                    data-tip={t('dotnet.solution.addExisting.drop', { name: baseName(file) })}
                    onClick={() => setChosen((current) => current.filter((f) => f !== file))}
                  >
                    <X size={13} />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </div>
      )}
      {project && (
        <div className="field">
          <span className="field-label">{t('dotnet.solution.addExisting.candidates')}</span>
          {found.length ? (
            <ul className="props-list candidates">
              {found.slice(0, 8).map((p) => (
                <li key={p}>
                  <button type="button" className="link-btn" onClick={() => add([p])}>
                    <Plus size={13} aria-hidden />
                    <span className="strong">{baseName(p)}</span>
                    <span className="faint mono ellipsis">{p}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <span className="faint">{t('dotnet.solution.addExisting.noCandidates')}</span>
          )}
        </div>
      )}
    </form>
  );
}

/** What the engine found in the folder typed or chosen. */
type ScanState =
  | { folder: string; scan: FolderScan; failure?: undefined }
  | { folder: string; scan?: undefined; failure: unknown };

export function AddExistingFolderForm({
  workspace,
  folder: initialFolder,
  busy,
  setBusy,
  setReady,
  dialog,
}: BodyProps & { folder: string }) {
  const t = useT();
  const filesId = useId();
  const [path, setPath] = useState('');
  const [into, setInto] = useState(initialFolder);
  const [state, setState] = useState<ScanState | null>(null);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [withFiles, setWithFiles] = useState<boolean | null>(null);
  const inSolution = useProjectsOf(workspace);
  const typed = path.trim();

  // Folders of the files found, for the suggestions.
  const matches = useFound(workspace.root, typed);
  const folders = useMemo(() => {
    const query = typed.toLowerCase();
    const out = new Set<string>();
    for (const file of matches)
      for (let dir = dirOf(file); dir; dir = dirOf(dir))
        if (dir.toLowerCase().includes(query)) out.add(dir);
    return [...out].sort().slice(0, 50);
  }, [matches, typed]);

  useEffect(() => {
    if (!typed) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      backend.scanFolder(workspace.root, typed).then(
        (scan) => {
          if (cancelled) return;
          setState({ folder: typed, scan });
          setLeft(new Set());
          setWithFiles(null);
        },
        (failure: unknown) => !cancelled && setState({ folder: typed, failure }),
      );
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspace.root, typed]);

  // React tip: the result carries the folder it is about, so an older one is never shown for the
  // path being typed, without an effect to clear it.
  const current = typed && state?.folder === typed ? state : null;
  const scan = current?.scan;
  const isIn = (project: string) =>
    inSolution.has((scan?.base ? `${scan.base}/${project}` : project).toLowerCase());
  const fresh = scan ? scan.projects.filter((p) => !isIn(p)) : [];
  const projects = fresh.filter((p) => !left.has(p));
  // A folder of projects brings them alone, a folder without any its files, unless told otherwise.
  const files = scan && (withFiles ?? scan.projects.length === 0) ? scan.files : [];
  const count = projects.length + files.length;
  useEffect(() => {
    setReady(count > 0);
  }, [count, setReady]);

  const operations = useMemo(
    () => (scan ? folderOperations(workspace.solution.nodes, scan, into, { projects, files }) : []),
    // The lists are derived from these values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspace, scan, into, left, withFiles],
  );
  const targets = [
    ...new Set(
      operations.map((o) =>
        o.op === 'addProject' ? (o.to ?? '') : o.op === 'addFile' ? o.folder : '',
      ),
    ),
  ].sort();

  const browse = async () => {
    const picked = await backend.pickWorkspace('folder');
    if (picked) setPath(insideRoot(workspace.root, picked) ?? picked.replace(/\\/g, '/'));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!operations.length || busy) return;
    await apply({ dialog, setBusy }, operations, t('dotnet.solution.failed.add'));
  };

  return (
    <form
      id={FORM_ID}
      className="add-existing add-existing-folder"
      onSubmit={(e) => void submit(e)}
    >
      <p className="faint">{t('dotnet.solution.addExisting.folderIntro')}</p>
      <Field label={t('dotnet.solution.addExisting.folderPath')}>
        <div className="add-existing-path">
          <Combobox
            className="input mono"
            data-autofocus
            value={path}
            spellCheck={false}
            style={{ flex: 1 }}
            placeholder="tools"
            suggestions={folders}
            onChange={setPath}
          />
          <button type="button" className="btn" onClick={() => void browse()}>
            {t('dotnet.solution.addExisting.browse')}
          </button>
        </div>
      </Field>
      <div className="field">
        <span className="field-label">{t('dotnet.solution.addExisting.parent')}</span>
        <FolderSelect
          workspace={workspace}
          value={into}
          aria-label={t('dotnet.solution.addExisting.parent')}
          onChange={setInto}
        />
      </div>
      {typed && !current && (
        <p className="faint">
          <Spinner /> {t('dotnet.solution.addExisting.scanning')}
        </p>
      )}
      {current?.failure !== undefined && (
        <p className="new-file-error" role="alert">
          {errorText(current.failure)}
        </p>
      )}
      {scan && (
        <motion.div
          key={current.folder}
          className="add-existing-found"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
        >
          <div className="field">
            <span className="field-label">
              {t('dotnet.solution.addExisting.projects', { count: scan.projects.length })}
            </span>
            {scan.projects.length > 0 && (
              <ul className="props-list candidates">
                {scan.projects.map((p) => (
                  <li key={p} className={isIn(p) ? 'ignored' : undefined}>
                    <label className="add-existing-choice">
                      <input
                        type="checkbox"
                        checked={!isIn(p) && !left.has(p)}
                        disabled={isIn(p)}
                        onChange={(e) => {
                          const next = new Set(left);
                          if (e.target.checked) next.delete(p);
                          else next.add(p);
                          setLeft(next);
                        }}
                      />
                      <FolderKanban size={14} aria-hidden />
                      <span className="strong">{baseName(p)}</span>
                      <span className="faint mono ellipsis" title={p}>
                        {isIn(p) ? t('dotnet.solution.addExisting.already') : p}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {scan.files.length > 0 && (
            <div className="add-existing-files">
              <FileText size={14} aria-hidden />
              <label htmlFor={filesId}>
                {t(
                  scan.truncated
                    ? 'dotnet.solution.addExisting.filesTruncated'
                    : 'dotnet.solution.addExisting.files',
                  { count: scan.files.length },
                )}
              </label>
              <Switch id={filesId} on={files.length > 0} onChange={setWithFiles} />
            </div>
          )}
          {targets.length > 0 && (
            <p className="faint">
              {t('dotnet.solution.addExisting.goesTo')}{' '}
              {targets.slice(0, 6).map((folder, i) => (
                <span key={folder}>
                  {i > 0 && ', '}
                  <span className="mono">{folderLabel(folder, t('dotnet.solution.root'))}</span>
                </span>
              ))}
              {targets.length > 6 && ', …'}
            </p>
          )}
          {count === 0 && <p className="faint">{t('dotnet.solution.addExisting.nothing')}</p>}
        </motion.div>
      )}
    </form>
  );
}
