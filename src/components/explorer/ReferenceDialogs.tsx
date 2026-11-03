// Windows that add references to a project (issue #65), loaded on their first opening
// (ReferenceHost.tsx): projects of the solution, ticked several at a time, each refusal with its
// reason (circular dependency, incompatible target frameworks); assembly files, suggested from
// the workspace or browsed on the disk, written with a path relative to the project. The host
// writes the project file, then the packages are restored (lib/referenceActions.ts).
import { FileBox, FolderKanban, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { baseName, dirOf } from '../../lib/explorerTree';
import { insideRoot } from '../../lib/projectProperties';
import { addAssemblyReferences, addProjectReferences } from '../../lib/referenceActions';
import { projectName, referenceCandidates, relativePath } from '../../lib/references';
import type { Workspace } from '../../lib/types';
import { evaluableProjects, useDotnet } from '../../store/dotnet';
import { useReferenceDialogs, type ReferenceDialog } from '../../store/referenceDialogs';
import { useWorkspace } from '../../store/workspace';
import '../../styles/references.css';
import { Modal } from '../Modal';
import { Combobox } from '../Select';
import { Field } from '../ui';

const FORM_ID = 'reference-dialog-form';
const ASSEMBLY = /\.(dll|exe|winmd)$/i;

export default function ReferenceDialogs() {
  const t = useT();
  const dialog = useReferenceDialogs((s) => s.dialog);
  const [shown, setShown] = useState<ReferenceDialog | null>(dialog);
  if (dialog && dialog !== shown) setShown(dialog);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  const workspace = useWorkspace(
    (s) => s.tabs.find((tab) => tab.id === shown?.tabId)?.workspace ?? null,
  );
  if (!shown) return null;
  const close = () => useReferenceDialogs.getState().close();
  const assembly = shown.kind === 'assembly';
  const add = assembly ? 'references.assembly.add' : 'references.project.add';

  return (
    <Modal
      open={!!dialog}
      onClose={close}
      title={`${t(assembly ? 'references.assembly.title' : 'references.project.title')} · ${projectName(shown.project)}`}
      icon={assembly ? <FileBox size={18} /> : <FolderKanban size={18} />}
      width={600}
      className="reference-dialog"
      footer={
        <>
          <button type="button" className="btn ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            form={FORM_ID}
            className="btn primary"
            disabled={busy || count === 0}
          >
            {count ? t(add, { count: String(count) }) : t('dotnet.solution.addExisting.add')}
          </button>
        </>
      }
    >
      {workspace &&
        // React tip: keyed by the dialog, so each opening starts from a fresh state.
        (assembly ? (
          <AssemblyForm
            key={JSON.stringify(shown)}
            dialog={shown}
            workspace={workspace}
            busy={busy}
            setBusy={setBusy}
            onCount={setCount}
          />
        ) : (
          <ProjectForm
            key={JSON.stringify(shown)}
            dialog={shown}
            workspace={workspace}
            busy={busy}
            setBusy={setBusy}
            onCount={setCount}
          />
        ))}
    </Modal>
  );
}

interface FormProps {
  dialog: ReferenceDialog;
  workspace: Workspace;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** Number of references the window would add (the label of its button). */
  onCount: (count: number) => void;
}

function ProjectForm({ dialog, workspace, busy, setBusy, onCount }: FormProps) {
  const t = useT();
  const { tabId, project } = dialog;
  // React tip: narrow selectors, this tab's evaluations only.
  const evaluated = useDotnet((s) => s.tabs[tabId]?.projects);
  const running = useDotnet((s) => s.tabs[tabId]?.running ?? false);
  const [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const candidates = useMemo(
    () =>
      referenceCandidates(project, evaluableProjects(workspace.solution.nodes), evaluated ?? {}),
    [project, workspace, evaluated],
  );
  const query = filter.trim().toLowerCase();
  const shownCandidates = query
    ? candidates.filter((c) => c.name.toLowerCase().includes(query))
    : candidates;
  // A project that became impossible (evaluation arrived meanwhile) is no longer counted.
  const valid = candidates.filter((c) => c.state === 'ok' && chosen.has(c.path));
  useEffect(() => {
    onCount(valid.length);
  }, [valid.length, onCount]);

  const frameworks = evaluated?.[project]?.targetFrameworks ?? [];
  const toggle = (path: string, on: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid.length || busy) return;
    setBusy(true);
    const ok = await addProjectReferences(
      tabId,
      project,
      valid.map((c) => c.path),
    );
    setBusy(false);
    if (ok) useReferenceDialogs.getState().close();
  };

  const reason = (c: (typeof candidates)[number]) =>
    c.state === 'referenced'
      ? t('references.project.referenced')
      : c.state === 'cycle'
        ? t('references.project.cycle', { chain: c.detail ?? '' })
        : c.state === 'framework'
          ? t('references.project.framework', { framework: c.detail ?? '' })
          : null;

  return (
    <form id={FORM_ID} className="reference-form" onSubmit={(e) => void submit(e)}>
      <p className="faint">
        {t('references.project.intro', {
          name: projectName(project),
          frameworks: frameworks.join(', ') || '…',
        })}
      </p>
      {!evaluated?.[project] && running && (
        <p className="reference-note" role="status">
          {t('references.project.pending')}
        </p>
      )}
      {candidates.length > 6 && (
        <input
          type="search"
          className="input"
          data-autofocus
          value={filter}
          aria-label={t('references.project.filter')}
          placeholder={t('references.project.filter')}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      {!candidates.length ? (
        <p className="faint">{t('references.project.none')}</p>
      ) : !shownCandidates.length ? (
        <p className="faint">{t('references.project.noMatch')}</p>
      ) : (
        <ul className="reference-list">
          {shownCandidates.map((c) => {
            const id = `reference-${c.path}`;
            const why = reason(c);
            return (
              <li key={c.path} className={c.state === 'ok' ? undefined : 'idle'}>
                <input
                  id={id}
                  type="checkbox"
                  checked={c.state === 'referenced' || (c.state === 'ok' && chosen.has(c.path))}
                  disabled={c.state !== 'ok' || busy}
                  aria-describedby={why ? `${id}-why` : undefined}
                  onChange={(e) => toggle(c.path, e.target.checked)}
                />
                <label htmlFor={id} className="reference-name ellipsis" title={c.path}>
                  {c.name}
                </label>
                <span className="reference-frameworks mono faint ellipsis">
                  {c.frameworks.join(', ')}
                </span>
                {why && (
                  <span id={`${id}-why`} className="reference-why">
                    {why}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );
}

function AssemblyForm({ dialog, workspace, busy, setBusy, onCount }: FormProps) {
  const t = useT();
  const { tabId, project } = dialog;
  const legacy = useDotnet((s) => {
    const evaluated = s.tabs[tabId]?.projects[project];
    return !!evaluated && !evaluated.error && !evaluated.sdk;
  });
  const [path, setPath] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [found, setFound] = useState<string[]>([]);
  const [error, setError] = useState(false);

  // Suggestions from the engine's index of the workspace (as "Go to file"): its assemblies.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      backend.findFiles([workspace.root], path.trim() || 'dll', 200).then(
        (result) => {
          if (!cancelled)
            setFound(
              result.matches
                .map((m) => m.path)
                .filter((p) => ASSEMBLY.test(p) && !files.includes(p)),
            );
        },
        () => {},
      );
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path, workspace.root, files]);

  /** A file of the workspace relative to its root, else absolute (outside the workspace). */
  const normalise = (file: string) => insideRoot(workspace.root, file.trim()) ?? file.trim();
  const typed = path.trim() && ASSEMBLY.test(path.trim()) ? normalise(path) : null;
  const all = typed && !files.includes(typed) ? [...files, typed] : files;
  useEffect(() => {
    onCount(all.length);
  }, [all.length, onCount]);

  const add = (file: string) => {
    if (!file.trim()) return;
    if (!ASSEMBLY.test(file.trim())) {
      setError(true);
      return;
    }
    setError(false);
    const value = normalise(file);
    setFiles((current) => (current.includes(value) ? current : [...current, value]));
    setPath('');
  };

  const browse = async () => {
    const picked = await backend.pickFiles(workspace.root, 'assembly');
    for (const file of picked ?? []) add(file);
  };

  /** What the project file will hold (`..\..\lib\Vendor.dll`), as the host writes it. */
  const hintPath = (file: string) =>
    (/^([a-z]:)?[\\/]/i.test(file) ? file : relativePath(dirOf(project), file)).replace(
      /\//g,
      '\\',
    );

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (path.trim() && !typed) {
      setError(true);
      return;
    }
    if (!all.length || busy) return;
    setBusy(true);
    const ok = await addAssemblyReferences(tabId, project, all);
    setBusy(false);
    if (ok) useReferenceDialogs.getState().close();
  };

  return (
    <form id={FORM_ID} className="reference-form" onSubmit={(e) => void submit(e)}>
      <p className="faint">{t('references.assembly.intro', { name: projectName(project) })}</p>
      <Field
        label={t('references.assembly.path')}
        help={error ? <span role="alert">{t('references.assembly.invalid')}</span> : undefined}
      >
        <div className="reference-path">
          <Combobox
            className="input mono"
            data-autofocus
            value={path}
            spellCheck={false}
            style={{ flex: 1 }}
            placeholder={t('references.assembly.placeholder')}
            aria-invalid={error || undefined}
            suggestions={found}
            onChange={(value) => {
              setPath(value);
              setError(false);
            }}
            onPick={add}
          />
          <button type="button" className="btn" disabled={!path.trim()} onClick={() => add(path)}>
            {t('references.assembly.addToList')}
          </button>
          <button type="button" className="btn" onClick={() => void browse()}>
            {t('references.assembly.browse')}
          </button>
        </div>
      </Field>
      <div className="field">
        <span className="field-label">{t('references.assembly.list')}</span>
        {files.length ? (
          <ul className="reference-list">
            {files.map((file) => (
              <li key={file}>
                <span className="reference-name ellipsis" title={file}>
                  {baseName(file)}
                </span>
                <span className="reference-frameworks mono faint ellipsis" title={hintPath(file)}>
                  {hintPath(file)}
                </span>
                <button
                  type="button"
                  className="icon-btn small"
                  aria-label={t('references.assembly.removeFromList', { name: baseName(file) })}
                  data-tip={t('references.assembly.removeFromList', { name: baseName(file) })}
                  onClick={() => setFiles((current) => current.filter((f) => f !== file))}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <span className="faint">{t('references.assembly.empty')}</span>
        )}
      </div>
      {legacy && <p className="faint">{t('references.assembly.com')}</p>}
    </form>
  );
}
