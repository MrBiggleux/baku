// Windows of the solution editing (issue #34): new project from a `dotnet new` template,
// existing projects, solution items or folder (AddExistingForms.tsx), new or renamed solution
// folder. The host writes the
// solution (lib/solutionActions.ts); the workspace is then read again.
import { FileInput, FolderInput, FolderPlus, PackagePlus, Pencil } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { FRONTEND_TEMPLATES, isFrontendTemplate } from '../../lib/frontendTemplates';
import {
  createFrontendProject,
  createProject,
  editSolution,
  expandFolder,
} from '../../lib/solutionActions';
import {
  allProjects,
  childFolder,
  defaultProjectDir,
  folderNameError,
  folderNames,
  languageOption,
  parentFolder,
  projectNameError,
  subfolderNames,
} from '../../lib/solutionEdit';
import { groupTemplates, templateCategory, templateKind } from '../../lib/templateIcons';
import type { ProjectTemplate } from '../../lib/types';
import { useProjectDialogs, type SolutionDialog } from '../../store/projectDialogs';
import { errorText } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Field, Spinner } from '../ui';
import { AddExistingFolderForm, AddExistingForm } from './AddExistingForms';
import { FolderSelect } from './FolderSelect';
import { FORM_ID, folderLabel, type BodyProps } from './solutionDialog';
import { TemplateIcon } from './TemplateIcon';

export function SolutionDialogs() {
  const t = useT();
  const dialog = useProjectDialogs((s) => s.solution);
  const [shown, setShown] = useState<SolutionDialog | null>(dialog);
  const [busy, setBusy] = useState(false);
  /** Something to add (the windows "Add existing"). */
  const [ready, setReady] = useState(true);
  if (dialog && dialog !== shown) {
    setShown(dialog);
    setReady(dialog.kind !== 'addExisting');
  }
  const close = () => useProjectDialogs.getState().close();
  const workspace = useWorkspace(
    (s) => s.tabs.find((tab) => tab.id === shown?.tabId)?.workspace ?? null,
  );
  if (!shown) return null;

  const title = {
    newProject: t('dotnet.solution.newProject.title'),
    addExisting:
      shown.kind === 'addExisting' && shown.items !== 'project'
        ? t(`dotnet.solution.addExisting.${shown.items}Title`)
        : t('dotnet.solution.addExisting.projectTitle'),
    newFolder: t('dotnet.solution.folderDialog.newTitle'),
    renameFolder: t('dotnet.solution.folderDialog.renameTitle'),
  }[shown.kind];
  const icon = {
    newProject: <PackagePlus size={18} />,
    addExisting:
      shown.kind === 'addExisting' && shown.items === 'folder' ? (
        <FolderInput size={18} />
      ) : (
        <FileInput size={18} />
      ),
    newFolder: <FolderPlus size={18} />,
    renameFolder: <Pencil size={18} />,
  }[shown.kind];
  const submit = {
    newProject: busy
      ? t('dotnet.solution.newProject.creating')
      : t('dotnet.solution.newProject.create'),
    addExisting: t('dotnet.solution.addExisting.add'),
    newFolder: t('dotnet.solution.folderDialog.create'),
    renameFolder: t('dotnet.solution.folderDialog.rename'),
  }[shown.kind];

  return (
    <Modal
      open={!!dialog}
      onClose={close}
      title={title}
      icon={icon}
      width={{ newProject: 720, addExisting: 600, newFolder: 520, renameFolder: 520 }[shown.kind]}
      className="solution-dialog"
      footer={
        <>
          <button type="button" className="btn ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="submit" form={FORM_ID} className="btn primary" disabled={busy || !ready}>
            {submit}
          </button>
        </>
      }
    >
      {workspace && (
        // React tip: keyed by the dialog, so each opening starts from a fresh state.
        <DialogBody
          key={JSON.stringify(shown)}
          dialog={shown}
          workspace={workspace}
          busy={busy}
          setBusy={setBusy}
          setReady={setReady}
        />
      )}
    </Modal>
  );
}

function DialogBody(props: BodyProps) {
  switch (props.dialog.kind) {
    case 'newProject':
      return <NewProjectForm {...props} folder={props.dialog.folder} />;
    case 'addExisting':
      return props.dialog.items === 'folder' ? (
        <AddExistingFolderForm {...props} folder={props.dialog.folder} />
      ) : (
        <AddExistingForm {...props} folder={props.dialog.folder} items={props.dialog.items} />
      );
    default:
      return <FolderForm {...props} />;
  }
}

function NewProjectForm({
  workspace,
  folder: initialFolder,
  busy,
  setBusy,
  dialog,
}: BodyProps & { folder: string }) {
  const t = useT();
  const [templates, setTemplates] = useState<ProjectTemplate[] | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState('classlib');
  const [name, setName] = useState('');
  const [folder, setFolder] = useState(initialFolder);
  const [directory, setDirectory] = useState<string | null>(null);
  const [language, setLanguage] = useState('');
  const [tried, setTried] = useState(false);

  useEffect(() => {
    let cancelled = false;
    backend.projectTemplates(workspace.path).then(
      // React with Vite beside the .NET templates (lib/frontendTemplates.ts).
      (list) => !cancelled && setTemplates([...list, ...FRONTEND_TEMPLATES]),
      (error: unknown) => !cancelled && setFailure(error),
    );
    return () => {
      cancelled = true;
    };
  }, [workspace.path]);

  // Grouped by category (Web, Desktop, Tests…); `shown` is the display order, for the arrows.
  const groups = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return groupTemplates(
      (templates ?? []).filter(
        (tp) =>
          !query ||
          tp.name.toLowerCase().includes(query) ||
          tp.shortName.includes(query) ||
          tp.tags.some((tag) => tag.toLowerCase().includes(query)),
      ),
    );
  }, [templates, filter]);
  const shown = useMemo(() => groups.flatMap((g) => g.templates), [groups]);
  const groupId = useId();
  const template = templates?.find((tp) => tp.shortName === chosen);
  const taken = useMemo(
    () => allProjects(workspace.solution.nodes).map((p) => p.name),
    [workspace],
  );
  const error = projectNameError(name, taken);
  const shownError = error && (tried || error !== 'empty') ? error : null;
  const dir =
    directory ?? defaultProjectDir(workspace.solution.nodes, folder, name.trim() || 'Project');

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (error || busy || !template) return;
    setBusy(true);
    const create = isFrontendTemplate(template.shortName) ? createFrontendProject : createProject;
    const ok = await create(dialog.tabId, {
      template: template.shortName,
      name: name.trim(),
      directory: dir,
      language: languageOption(template.languages, language),
      ...(folder ? { folder } : {}),
    });
    setBusy(false);
    if (ok) useProjectDialogs.getState().close();
  };

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !shown.length) return;
    e.preventDefault();
    const index = shown.findIndex((tp) => tp.shortName === chosen);
    const next = shown[(index + step + shown.length) % shown.length];
    setChosen(next.shortName);
    e.currentTarget.querySelector<HTMLElement>(`[data-template="${next.shortName}"]`)?.focus();
  };

  return (
    <form id={FORM_ID} className="new-project" onSubmit={(e) => void submit(e)}>
      <div className="new-project-templates">
        <input
          className="input"
          type="search"
          value={filter}
          placeholder={t('dotnet.solution.newProject.search')}
          aria-label={t('dotnet.solution.newProject.search')}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div
          className="template-list"
          role="radiogroup"
          aria-label={t('dotnet.solution.newProject.templates')}
          onKeyDown={onListKey}
        >
          {!templates ? (
            failure ? (
              <p role="alert" className="faint">
                {t('dotnet.solution.failed.templates')} — {errorText(failure)}
              </p>
            ) : (
              <p className="faint">
                <Spinner /> {t('dotnet.solution.newProject.loading')}
              </p>
            )
          ) : shown.length === 0 ? (
            <p className="faint">{t('dotnet.solution.newProject.none')}</p>
          ) : (
            groups.map((group) => (
              <div
                key={group.category}
                role="group"
                className="template-group"
                aria-labelledby={`${groupId}-${group.category}`}
              >
                <div id={`${groupId}-${group.category}`} className="template-group-title">
                  {t(`dotnet.solution.newProject.groups.${group.category}`)}
                </div>
                {group.templates.map((tp) => {
                  const selected = tp.shortName === chosen;
                  const kind = templateKind(tp);
                  return (
                    <button
                      key={tp.shortName}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      data-template={tp.shortName}
                      className={`template-item${selected ? ' selected' : ''}`}
                      onClick={() => {
                        setChosen(tp.shortName);
                        setLanguage('');
                      }}
                      onDoubleClick={() => void submit()}
                    >
                      <TemplateIcon
                        kind={kind}
                        category={templateCategory(tp, kind)}
                        language={(selected && language) || tp.languages[0]}
                      />
                      <span className="strong">{tp.name}</span>
                      <span className="faint mono">{tp.shortName}</span>
                      <span className="faint template-tags">
                        {[tp.languages.join(', '), ...tp.tags].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
      <div className="new-project-fields">
        <Field
          label={t('dotnet.solution.newProject.name')}
          help={
            shownError && (
              <span className="new-file-error" role="alert">
                {t(
                  shownError === 'chars'
                    ? 'dotnet.solution.nameErrors.projectChars'
                    : `dotnet.solution.nameErrors.${shownError}`,
                  { name: name.trim() },
                )}
              </span>
            )
          }
        >
          <input
            className="input mono"
            data-autofocus
            value={name}
            spellCheck={false}
            aria-invalid={!!shownError}
            placeholder="Contoso.Shop.Billing"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label={t('dotnet.solution.newProject.directory')}>
          <input
            className="input mono"
            value={dir}
            spellCheck={false}
            onChange={(e) => setDirectory(e.target.value)}
          />
        </Field>
        <div className="field">
          <span className="field-label">{t('dotnet.solution.newProject.folder')}</span>
          <FolderSelect workspace={workspace} value={folder} onChange={setFolder} />
        </div>
        {template && template.languages.length > 1 && (
          <div className="field">
            <span className="field-label">{t('dotnet.solution.newProject.language')}</span>
            <Select
              value={language || template.languages[0]}
              aria-label={t('dotnet.solution.newProject.language')}
              onChange={setLanguage}
              options={template.languages.map((l) => ({ value: l, label: l }))}
            />
          </div>
        )}
      </div>
    </form>
  );
}

function FolderForm({ dialog, workspace, busy, setBusy }: BodyProps) {
  const t = useT();
  const renaming = dialog.kind === 'renameFolder';
  const parent = renaming ? parentFolder(dialog.folder) : dialog.folder;
  const current = renaming ? folderNames(dialog.folder).at(-1) : undefined;
  const [name, setName] = useState(current ?? t('dotnet.solution.folderDialog.defaultName'));
  const [tried, setTried] = useState(false);
  const siblings = useMemo(
    () => subfolderNames(workspace.solution.nodes, parent),
    [workspace, parent],
  );
  const error = folderNameError(name, siblings, current);
  const shownError = error && (tried || error !== 'empty') ? error : null;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (error || busy) return;
    if (renaming && name.trim() === current) {
      useProjectDialogs.getState().close();
      return;
    }
    setBusy(true);
    const target = childFolder(parent, name);
    if (parent) expandFolder(dialog.tabId, parent);
    const ok = await editSolution(
      dialog.tabId,
      [
        renaming
          ? { op: 'renameFolder', folder: dialog.folder, name: name.trim() }
          : { op: 'addFolder', folder: target },
      ],
      t('dotnet.solution.failed.folder'),
      `sf:${target.replace(/\/$/, '')}`,
    );
    setBusy(false);
    if (ok) useProjectDialogs.getState().close();
  };

  return (
    <form id={FORM_ID} onSubmit={(e) => void submit(e)}>
      <p className="faint">
        {t('dotnet.solution.folderDialog.inside', {
          folder: folderLabel(parent, t('dotnet.solution.root')),
        })}
      </p>
      <Field
        label={t('dotnet.solution.folderDialog.name')}
        help={
          shownError && (
            <span className="new-file-error" role="alert">
              {t(`dotnet.solution.nameErrors.${shownError}`, { name: name.trim() })}
            </span>
          )
        }
      >
        <input
          className="input"
          data-autofocus
          value={name}
          aria-invalid={!!shownError}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
    </form>
  );
}
