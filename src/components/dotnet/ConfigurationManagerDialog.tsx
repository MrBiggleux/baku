// Configuration manager of a solution, as Visual Studio's: the active solution configuration
// and platform (with New, Rename, Remove), and for each project the configuration and platform
// it builds with there, and whether it builds or deploys. Each change is written at once by the
// workspace host (ConfigurationManager.cs: the .sln / .slnx, and the projects when a new one is
// created in them); the logic is in lib/configurations.ts.
import { Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  PLATFORM_SUGGESTIONS,
  cellOf,
  joinConfiguration,
  nameProblem,
  samePlatform,
  splitConfiguration,
} from '../../lib/configurations';
import { askConfirm } from '../../lib/confirm';
import type {
  ConfigurationOperation,
  ProjectConfigurations,
  SolutionConfigurations,
} from '../../lib/types';
import { configurationOf, useBuild } from '../../store/build';
import { useProjectDialogs } from '../../store/projectDialogs';
import { errorText, notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Combobox, Select } from '../Select';
import { Spinner } from '../ui';

type Dimension = 'buildType' | 'platform';

/** The small form of a new or renamed build type or platform. */
interface NameForm {
  dimension: Dimension;
  mode: 'add' | 'rename';
  name: string;
  copyFrom: string;
  createInProjects: boolean;
}

export function ConfigurationManagerDialog() {
  const t = useT();
  const target = useProjectDialogs((s) => s.configurations);
  // React tip: the last target is kept while the dialog closes (its closing animation).
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  const tabId = shown?.tabId ?? '';
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace ?? null);
  const build = useBuild((s) => s.tabs[tabId]);
  const [view, setView] = useState<SolutionConfigurations | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<NameForm | null>(null);
  const close = () => useProjectDialogs.getState().close();

  // React tip: state reset while rendering when the target changes (rather than in an effect,
  // which would render twice); the effect only loads.
  const [openedFor, setOpenedFor] = useState(target);
  if (target !== openedFor) {
    setOpenedFor(target);
    setView(null);
    setError(null);
    setForm(null);
  }
  useEffect(() => {
    if (!target || !workspace) return;
    let live = true;
    backend
      .solutionConfigurations(target.tabId, workspace.path)
      .then((v) => live && setView(v))
      .catch((e: unknown) => live && setError(e));
    return () => {
      live = false;
    };
  }, [target, workspace]);

  if (!shown) return null;
  const [activeType, activePlatform] = splitConfiguration(
    workspace ? configurationOf(build, workspace) : 'Debug|Any CPU',
  );
  const buildType = view?.buildTypes.includes(activeType)
    ? activeType
    : (view?.buildTypes[0] ?? '');
  const platform = view?.platforms.includes(activePlatform)
    ? activePlatform
    : (view?.platforms[0] ?? '');
  const choose = (nextType: string, nextPlatform: string) =>
    useBuild.getState().setConfiguration(tabId, joinConfiguration(nextType, nextPlatform));

  /** Writes operations, then shows the host's new view (the solution is read again by its watcher). */
  const apply = async (operations: ConfigurationOperation[]) => {
    if (!workspace) return false;
    setBusy(true);
    try {
      setView(await backend.editConfigurations(tabId, workspace.path, operations));
      return true;
    } catch (e) {
      notify.error(t('dotnet.configurations.failed'), e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const remove = async (dimension: Dimension) => {
    const name = dimension === 'buildType' ? buildType : platform;
    const ok = await askConfirm({
      title: t('dotnet.configurations.removeTitle', { name }),
      message: t('dotnet.configurations.removeMessage', { name }),
      confirmLabel: t('dotnet.configurations.remove'),
      danger: true,
    });
    if (!ok) return;
    if (
      await apply([{ op: dimension === 'buildType' ? 'removeBuildType' : 'removePlatform', name }])
    ) {
      const rest = (dimension === 'buildType' ? view?.buildTypes : view?.platforms)?.filter(
        (n) => n !== name,
      );
      if (rest?.length)
        choose(
          dimension === 'buildType' ? rest[0] : buildType,
          dimension === 'platform' ? rest[0] : platform,
        );
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || !view) return;
    const name = form.name.trim();
    const isType = form.dimension === 'buildType';
    const operation: ConfigurationOperation =
      form.mode === 'add'
        ? {
            op: isType ? 'addBuildType' : 'addPlatform',
            name,
            copyFrom: form.copyFrom || null,
            createInProjects: form.createInProjects,
          }
        : {
            op: isType ? 'renameBuildType' : 'renamePlatform',
            name: isType ? buildType : platform,
            to: name,
          };
    if (await apply([operation])) {
      setForm(null);
      choose(isType ? name : buildType, isType ? platform : name);
    }
  };

  const toolbar = (dimension: Dimension) => {
    const isType = dimension === 'buildType';
    const list = (isType ? view?.buildTypes : view?.platforms) ?? [];
    const value = isType ? buildType : platform;
    const label = isType
      ? t('dotnet.configurations.buildType')
      : t('dotnet.configurations.platform');
    return (
      <div className="config-picker">
        <span className="field-label">{label}</span>
        <Select
          aria-label={label}
          value={value}
          options={list.map((n) => ({ value: n, label: n }))}
          onChange={(next) => choose(isType ? next : buildType, isType ? platform : next)}
        />
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('dotnet.configurations.new', { what: label })}
          data-tip={t('dotnet.configurations.new', { what: label })}
          disabled={busy || !view}
          onClick={() =>
            setForm({
              dimension,
              mode: 'add',
              name: '',
              copyFrom: value,
              createInProjects: true,
            })
          }
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('dotnet.configurations.rename', { name: value })}
          data-tip={t('dotnet.configurations.rename', { name: value })}
          disabled={busy || !value}
          onClick={() =>
            setForm({
              dimension,
              mode: 'rename',
              name: value,
              copyFrom: '',
              createInProjects: false,
            })
          }
        >
          <Pencil size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('dotnet.configurations.removeTitle', { name: value })}
          data-tip={t('dotnet.configurations.removeTitle', { name: value })}
          disabled={busy || list.length <= 1}
          onClick={() => void remove(dimension)}
        >
          <Trash2 size={14} />
        </button>
      </div>
    );
  };

  const existing = form
    ? ((form.dimension === 'buildType' ? view?.buildTypes : view?.platforms) ?? [])
    : [];
  const problem = form
    ? nameProblem(
        form.name,
        existing.filter(
          (n) =>
            form.mode === 'add' || n !== (form.dimension === 'buildType' ? buildType : platform),
        ),
      )
    : null;

  return (
    <Modal
      open={!!target}
      onClose={close}
      title={t('dotnet.configurations.title')}
      icon={<SlidersHorizontal size={18} />}
      width={880}
      resizable="configurations"
      footer={
        <button type="button" className="btn primary" onClick={close}>
          {t('common.close')}
        </button>
      }
    >
      {error != null ? (
        <p className="props-error" role="alert">
          {errorText(error)}
        </p>
      ) : !view ? (
        <Spinner size={16} />
      ) : (
        <div className="config-manager">
          <div className="config-top">
            {toolbar('buildType')}
            {toolbar('platform')}
            {busy && <Spinner size={14} />}
          </div>
          {form && (
            <form className="config-form" onSubmit={(e) => void submit(e)}>
              <label className="field">
                <span className="field-label">
                  {form.mode === 'add'
                    ? t(`dotnet.configurations.newName.${form.dimension}`)
                    : t('dotnet.configurations.newNameFor', {
                        name: form.dimension === 'buildType' ? buildType : platform,
                      })}
                </span>
                {form.dimension === 'platform' ? (
                  <Combobox
                    autoFocus
                    value={form.name}
                    suggestions={PLATFORM_SUGGESTIONS.filter((p) => !existing.includes(p))}
                    onChange={(name) => setForm({ ...form, name })}
                  />
                ) : (
                  <input
                    className="input"
                    autoFocus
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                )}
              </label>
              {form.mode === 'add' && (
                <>
                  <label className="field">
                    <span className="field-label">{t('dotnet.configurations.copyFrom')}</span>
                    <Select
                      aria-label={t('dotnet.configurations.copyFrom')}
                      value={form.copyFrom}
                      options={[
                        { value: '', label: t('dotnet.configurations.empty') },
                        ...existing.map((n) => ({ value: n, label: n })),
                      ]}
                      onChange={(copyFrom) => setForm({ ...form, copyFrom })}
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={form.createInProjects}
                      onChange={(e) => setForm({ ...form, createInProjects: e.target.checked })}
                    />
                    {t(`dotnet.configurations.createInProjects.${form.dimension}`)}
                  </label>
                </>
              )}
              {form.name.trim() && problem && (
                <p className="new-file-error" role="alert">
                  {t(`dotnet.configurations.problems.${problem}`)}
                </p>
              )}
              <div className="config-form-buttons">
                <button type="button" className="btn ghost" onClick={() => setForm(null)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn primary" disabled={busy || !!problem}>
                  {form.mode === 'add'
                    ? t('dotnet.configurations.create')
                    : t('dotnet.configurations.renameButton')}
                </button>
              </div>
            </form>
          )}
          <p className="faint config-hint">
            {t('dotnet.configurations.hint', {
              configuration: joinConfiguration(buildType, platform),
            })}
          </p>
          <div
            className="config-grid"
            role="table"
            aria-label={t('dotnet.configurations.projects')}
          >
            <div className="config-row config-head" role="row">
              <span role="columnheader">{t('dotnet.configurations.project')}</span>
              <span role="columnheader">{t('dotnet.configurations.projectBuildType')}</span>
              <span role="columnheader">{t('dotnet.configurations.projectPlatform')}</span>
              <span role="columnheader">{t('dotnet.configurations.build')}</span>
              <span role="columnheader">{t('dotnet.configurations.deploy')}</span>
            </div>
            {view.projects.map((project) => (
              <ProjectRow
                key={project.path}
                project={project}
                buildType={buildType}
                platform={platform}
                disabled={busy}
                onChange={(change) =>
                  void apply([
                    { op: 'setProject', project: project.path, buildType, platform, ...change },
                  ])
                }
              />
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

type CellChange = {
  projectBuildType?: string;
  projectPlatform?: string;
  build?: boolean;
  deploy?: boolean;
};

/** One project in the active solution configuration. */
function ProjectRow({
  project,
  buildType,
  platform,
  disabled,
  onChange,
}: {
  project: ProjectConfigurations;
  buildType: string;
  platform: string;
  disabled: boolean;
  onChange: (change: CellChange) => void;
}) {
  const t = useT();
  const cell = cellOf(project, buildType, platform);
  const projectType = cell.projectBuildType ?? buildType;
  const projectPlatform = cell.projectPlatform ?? platform;
  // The project's platforms as the solution writes the one it uses (`Any CPU` / `AnyCPU`).
  const platforms = project.platforms.map((p) =>
    samePlatform(p, projectPlatform) ? projectPlatform : p,
  );
  if (!platforms.includes(projectPlatform)) platforms.push(projectPlatform);
  const types = project.buildTypes.includes(projectType)
    ? project.buildTypes
    : [...project.buildTypes, projectType];
  return (
    <div className={`config-row${cell.build ? '' : ' skipped'}`} role="row">
      <span role="cell" className="ellipsis" title={project.path}>
        {project.name}
      </span>
      <span role="cell">
        <Select
          aria-label={t('dotnet.configurations.projectBuildTypeOf', { project: project.name })}
          value={projectType}
          disabled={disabled}
          options={types.map((n) => ({ value: n, label: n }))}
          onChange={(value) => onChange({ projectBuildType: value })}
        />
      </span>
      <span role="cell">
        <Select
          aria-label={t('dotnet.configurations.projectPlatformOf', { project: project.name })}
          value={projectPlatform}
          disabled={disabled}
          options={platforms.map((n) => ({ value: n, label: n }))}
          onChange={(value) => onChange({ projectPlatform: value })}
        />
      </span>
      <span role="cell" className="config-check">
        <input
          type="checkbox"
          aria-label={t('dotnet.configurations.buildOf', { project: project.name })}
          checked={cell.build}
          disabled={disabled}
          onChange={(e) => onChange({ build: e.target.checked })}
        />
      </span>
      <span role="cell" className="config-check">
        <input
          type="checkbox"
          aria-label={t('dotnet.configurations.deployOf', { project: project.name })}
          checked={cell.deploy}
          disabled={disabled}
          onChange={(e) => onChange({ deploy: e.target.checked })}
        />
      </span>
    </div>
  );
}
