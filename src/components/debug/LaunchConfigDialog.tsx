// Launch configuration editor (issue #43): the configurations of `.baku/launch.json` (a .NET
// project and its launch profile, a Node.js program or npm script, an attach to an inspector,
// a browser on a dev server) and the compound ones that start several together. A list on the
// left, the selected entry's fields on the right; the file is written when saved, after the
// checks of lib/debug/configurations.ts (names, required fields, members that exist).
import { Cpu, Globe, Hexagon, Import, Layers, Plus, Server, Trash2, Workflow } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  argsText,
  cleaned,
  DEBUG_TYPES,
  envText,
  isBrowser,
  isJs,
  newConfiguration,
  parseArgsText,
  parseEnv,
  problemsOf,
  renameConfiguration,
  retyped,
  uniqueName,
  type LaunchProblem,
} from '../../lib/debug/configurations';
import { startupProjects, type StartupProject } from '../../lib/debug/launch';
import { VSCODE_LAUNCH, withImported } from '../../lib/import/vscodeWorkspace';
import { joinPath } from '../../lib/tasks';
import type {
  BrowserInfo,
  CompoundConfiguration,
  DebugType,
  LaunchConfiguration,
  LaunchFile,
  LaunchProfile,
  PackageTasks,
} from '../../lib/types';
import { useBoards } from '../../store/boards';
import { useDebug } from '../../store/debug';
import { useDotnet } from '../../store/dotnet';
import { useLaunchConfigs, type LaunchEditRequest } from '../../store/launchConfigs';
import { notify } from '../../store/toasts';
import { convertLaunch, importDetail, readVscodeFiles } from '../../store/vscodeImport';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Combobox, Select } from '../Select';
import { Field } from '../ui';
import { profileOptions } from './profileOptions';
import '../../styles/debug.css';

const FILE = '.baku/launch.json';

const TYPE_ICONS: Record<DebugType, ReactNode> = {
  dotnet: <Server size={14} aria-hidden />,
  node: <Hexagon size={14} aria-hidden />,
  chrome: <Globe size={14} aria-hidden />,
  msedge: <Globe size={14} aria-hidden />,
  arduino: <Cpu size={14} aria-hidden />,
};

type Selection = { kind: 'configuration' | 'compound'; index: number } | null;

function problemText(problem: LaunchProblem, t: Translate): string {
  switch (problem.kind) {
    case 'noName':
      return t('debug.launch.problems.noName');
    case 'duplicate':
      return t('debug.launch.problems.duplicate', { name: problem.name });
    case 'missing':
      return t('debug.launch.problems.missing', {
        name: problem.name,
        field: t(
          `debug.launch.${problem.field === 'program' ? 'program' : problem.field === 'project' ? 'project' : problem.field === 'url' ? 'url' : 'port'}`,
        ),
      });
    case 'emptyCompound':
      return t('debug.launch.problems.emptyCompound', { name: problem.name });
    case 'unknownMember':
      return t('debug.launch.problems.unknownMember', {
        name: problem.name,
        member: problem.member,
      });
  }
}

/** Launch profiles of a project file, read when it changes. */
function useProfiles(projectFile: string | null): LaunchProfile[] {
  const [profiles, setProfiles] = useState<LaunchProfile[]>([]);
  useEffect(() => {
    let alive = true;
    if (projectFile)
      void backend
        .launchProfiles(projectFile)
        .catch(() => [])
        .then((list) => alive && setProfiles(list));
    return () => {
      alive = false;
    };
  }, [projectFile]);
  return projectFile ? profiles : [];
}

function ConfigurationForm({
  configuration,
  onChange,
  root,
  projects,
  packages,
  browsers,
  sketches,
  boards,
}: {
  configuration: LaunchConfiguration;
  onChange: (next: LaunchConfiguration) => void;
  root: string;
  projects: StartupProject[];
  packages: readonly PackageTasks[];
  browsers: readonly BrowserInfo[];
  /** Sketch folders and boards of the installed cores (E-M4). */
  sketches: readonly string[];
  boards: readonly string[];
}) {
  const t = useT();
  const c = configuration;
  const request = c.request ?? 'launch';
  const set = (patch: Partial<LaunchConfiguration>) => onChange({ ...c, ...patch });
  const profiles = useProfiles(c.type === 'dotnet' && c.project ? joinPath(root, c.project) : null);
  const scripts = useMemo(
    () => packages.find((p) => p.dir === (c.cwd ?? ''))?.scripts.map((s) => s.name) ?? [],
    [packages, c.cwd],
  );
  const folders = useMemo(() => packages.map((p) => p.dir).filter(Boolean), [packages]);
  const browser = browsers.find((b) => b.type === c.type);
  const runMode = c.npmScript !== undefined ? 'npm' : 'script';

  return (
    <div className="launch-form">
      <Field label={t('debug.launch.name')}>
        <input
          className="input"
          value={c.name}
          data-autofocus
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <div className="launch-row">
        <div className="field">
          <span className="field-label">{t('debug.launch.type')}</span>
          <Select<DebugType>
            aria-label={t('debug.launch.type')}
            value={c.type}
            options={DEBUG_TYPES.map((type) => ({
              value: type,
              label: t(`debug.types.${type}`),
              icon: TYPE_ICONS[type],
            }))}
            onChange={(type) => onChange(retyped(c, type, type === 'dotnet' ? 'launch' : request))}
          />
        </div>
        {(isJs(c.type) || c.type === 'arduino') && (
          <div className="field">
            <span className="field-label">{t('debug.launch.request')}</span>
            <Select<'launch' | 'attach'>
              aria-label={t('debug.launch.request')}
              value={request}
              options={(['launch', 'attach'] as const).map((r) => ({
                value: r,
                label: t(`debug.launch.requests.${r}`),
              }))}
              onChange={(next) => onChange(retyped(c, c.type, next))}
            />
          </div>
        )}
      </div>

      {c.type === 'dotnet' && (
        <>
          <div className="field">
            <span className="field-label">{t('debug.launch.project')}</span>
            <Select
              aria-label={t('debug.launch.project')}
              value={c.project ?? ''}
              placeholder={t('debug.launch.project')}
              options={projects.map((p) => ({
                value: p.path,
                label: p.name,
                hint: `${t(`debug.startupKinds.${p.kind}`)} · ${p.path}`,
              }))}
              onChange={(project) => set({ project, profile: undefined })}
            />
          </div>
          <div className="field">
            <span className="field-label">{t('debug.launch.profile')}</span>
            <Select
              aria-label={t('debug.launch.profile')}
              value={c.profile ?? ''}
              options={[
                { value: '', label: t('debug.launch.firstProfile') },
                ...profileOptions(profiles, t),
              ]}
              onChange={(profile) => set({ profile: profile || undefined })}
            />
          </div>
        </>
      )}

      {c.type === 'node' && request === 'launch' && (
        <>
          <div className="field">
            <span className="field-label">{t('debug.launch.run')}</span>
            <Select<'npm' | 'script'>
              aria-label={t('debug.launch.run')}
              value={runMode}
              options={(['npm', 'script'] as const).map((mode) => ({
                value: mode,
                label: t(`debug.launch.runs.${mode}`),
              }))}
              onChange={(mode) =>
                set(
                  mode === 'npm'
                    ? { npmScript: c.npmScript ?? 'start', program: undefined }
                    : { npmScript: undefined, program: c.program ?? '' },
                )
              }
            />
          </div>
          {runMode === 'npm' ? (
            <div className="field">
              <span className="field-label">{t('debug.launch.npmScript')}</span>
              <Combobox
                aria-label={t('debug.launch.npmScript')}
                className="code"
                value={c.npmScript ?? ''}
                suggestions={scripts}
                onChange={(npmScript) => set({ npmScript })}
              />
              <span className="field-help">{t('debug.launch.npmScriptHelp')}</span>
            </div>
          ) : (
            <Field label={t('debug.launch.program')} help={t('debug.launch.programHelp')}>
              <input
                className="input code"
                value={c.program ?? ''}
                placeholder="server.js"
                onChange={(e) => set({ program: e.target.value })}
              />
            </Field>
          )}
          <Field label={t('debug.launch.args')}>
            <input
              className="input code"
              value={argsText(c.args)}
              onChange={(e) => set({ args: parseArgsText(e.target.value) })}
            />
          </Field>
        </>
      )}

      {isBrowser(c.type) && (
        <Field label={t('debug.launch.url')} help={t('debug.launch.urlHelp')}>
          <input
            className="input code"
            value={c.url ?? ''}
            placeholder="http://localhost:4200"
            onChange={(e) => set({ url: e.target.value })}
          />
        </Field>
      )}

      {isJs(c.type) && request === 'attach' && (
        <div className="launch-row">
          <Field
            label={t('debug.launch.port')}
            help={t(`debug.launch.portHelp.${c.type === 'node' ? 'node' : 'browser'}`)}
          >
            <input
              className="input"
              type="number"
              min={1}
              max={65535}
              value={c.port ?? ''}
              onChange={(e) => set({ port: e.target.value ? Number(e.target.value) : undefined })}
            />
          </Field>
          <Field label={t('debug.launch.address')}>
            <input
              className="input code"
              value={c.address ?? ''}
              placeholder="localhost"
              onChange={(e) => set({ address: e.target.value || undefined })}
            />
          </Field>
        </div>
      )}

      {c.type === 'arduino' && (
        <>
          <span className="field-help">
            {t(request === 'launch' ? 'debug.launch.arduinoLaunch' : 'debug.launch.arduinoAttach')}
          </span>
          <div className="launch-row">
            <div className="field">
              <span className="field-label">{t('debug.launch.sketch')}</span>
              <Combobox
                aria-label={t('debug.launch.sketch')}
                className="code"
                value={c.sketch ?? ''}
                suggestions={sketches}
                onChange={(sketch) => set({ sketch: sketch || undefined })}
              />
            </div>
            <div className="field">
              <span className="field-label">{t('debug.launch.fqbn')}</span>
              <Combobox
                aria-label={t('debug.launch.fqbn')}
                className="code"
                value={c.fqbn ?? ''}
                suggestions={boards}
                onChange={(fqbn) => set({ fqbn: fqbn || undefined })}
              />
            </div>
          </div>
          <span className="field-help">{t('debug.launch.sketchHelp')}</span>
          <div className="launch-row">
            <Field label={t('debug.launch.chip')} help={t('debug.launch.chipHelp')}>
              <input
                className="input code"
                value={c.chip ?? ''}
                placeholder="RP2040"
                onChange={(e) => set({ chip: e.target.value || undefined })}
              />
            </Field>
            <Field label={t('debug.launch.probe')} help={t('debug.launch.probeHelp')}>
              <input
                className="input code"
                value={c.probe ?? ''}
                placeholder="2e8a:000c"
                onChange={(e) => set({ probe: e.target.value || undefined })}
              />
            </Field>
            <Field label={t('debug.launch.speed')}>
              <input
                className="input"
                type="number"
                min={1}
                value={c.speed ?? ''}
                onChange={(e) =>
                  set({ speed: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            </Field>
          </div>
          <label className="debug-check">
            <input
              type="checkbox"
              checked={!!c.connectUnderReset}
              onChange={(e) => set({ connectUnderReset: e.target.checked || undefined })}
            />
            {t('debug.launch.connectUnderReset')}
          </label>
          {request === 'launch' && (
            <label className="debug-check">
              <input
                type="checkbox"
                checked={!!c.stopAtEntry}
                onChange={(e) => set({ stopAtEntry: e.target.checked || undefined })}
              />
              {t('debug.launch.haltAfterReset')}
            </label>
          )}
        </>
      )}

      {c.type !== 'dotnet' && c.type !== 'arduino' && (
        <div className="field">
          <span className="field-label">{t('debug.launch.cwd')}</span>
          <Combobox
            aria-label={t('debug.launch.cwd')}
            className="code"
            value={c.cwd ?? ''}
            suggestions={folders}
            onChange={(cwd) => set({ cwd: cwd || undefined })}
          />
          <span className="field-help">{t('debug.launch.cwdHelp')}</span>
        </div>
      )}

      {isBrowser(c.type) && (
        <>
          <div className="field">
            <span className="field-label">{t('debug.launch.webRoot')}</span>
            <Combobox
              aria-label={t('debug.launch.webRoot')}
              className="code"
              value={c.webRoot ?? ''}
              suggestions={folders}
              onChange={(webRoot) => set({ webRoot: webRoot || undefined })}
            />
            <span className="field-help">{t('debug.launch.webRootHelp')}</span>
          </div>
          {request === 'launch' && (
            <Field
              label={t('debug.launch.browser')}
              help={
                c.runtimeExecutable ? (
                  t('debug.launch.browserHelp')
                ) : browser?.path ? (
                  t('debug.launch.browserFound', { path: browser.path })
                ) : (
                  <span className="launch-warning" role="status">
                    {t('debug.launch.browserMissing', { name: t(`debug.types.${c.type}`) })}
                  </span>
                )
              }
            >
              <input
                className="input code"
                value={c.runtimeExecutable ?? ''}
                placeholder={browser?.path ?? ''}
                onChange={(e) => set({ runtimeExecutable: e.target.value || undefined })}
              />
            </Field>
          )}
        </>
      )}

      {(c.type === 'dotnet' || (c.type === 'node' && request === 'launch') || isBrowser(c.type)) &&
        request === 'launch' && (
          <Field label={t('debug.launch.env')} help={t('debug.launch.envHelp')}>
            <textarea
              className="input code launch-env"
              rows={3}
              value={envText(c.env)}
              onChange={(e) => set({ env: parseEnv(e.target.value) })}
            />
          </Field>
        )}
    </div>
  );
}

function CompoundForm({
  compound,
  configurations,
  onChange,
}: {
  compound: CompoundConfiguration;
  configurations: readonly LaunchConfiguration[];
  onChange: (next: CompoundConfiguration) => void;
}) {
  const t = useT();
  const members = new Set(compound.configurations);
  const toggle = (name: string, on: boolean) =>
    onChange({
      ...compound,
      // The order of the list: the order they start in.
      configurations: configurations
        .map((c) => c.name)
        .filter((n) => (n === name ? on : members.has(n))),
    });
  return (
    <div className="launch-form">
      <Field label={t('debug.launch.name')}>
        <input
          className="input"
          value={compound.name}
          data-autofocus
          onChange={(e) => onChange({ ...compound, name: e.target.value })}
        />
      </Field>
      <fieldset className="launch-members">
        <legend className="field-label">{t('debug.launch.members')}</legend>
        {configurations.map((c) => (
          <label key={c.name} className="debug-check">
            <input
              type="checkbox"
              checked={members.has(c.name)}
              onChange={(e) => toggle(c.name, e.target.checked)}
            />
            {TYPE_ICONS[c.type]}
            {c.name}
          </label>
        ))}
        <span className="field-help">{t('debug.launch.membersHelp')}</span>
      </fieldset>
      <label className="debug-check">
        <input
          type="checkbox"
          checked={compound.stopAll !== false}
          onChange={(e) => onChange({ ...compound, stopAll: e.target.checked })}
        />
        {t('debug.launch.stopAll')}
      </label>
    </div>
  );
}

function Editor({ request, initial }: { request: LaunchEditRequest; initial: LaunchFile }) {
  const t = useT();
  const [file, setFile] = useState<LaunchFile>(initial);
  const [selection, setSelection] = useState<Selection>(() => {
    const configuration = initial.configurations.findIndex((c) => c.name === request.select);
    if (configuration >= 0) return { kind: 'configuration', index: configuration };
    const compound = initial.compounds.findIndex((c) => c.name === request.select);
    if (compound >= 0) return { kind: 'compound', index: compound };
    return initial.configurations.length ? { kind: 'configuration', index: 0 } : null;
  });
  const [saving, setSaving] = useState(false);
  const [packages, setPackages] = useState<readonly PackageTasks[]>([]);
  const sketchBoards = useBoards((s) => s.tabs[request.tabId]);
  const sketchDirs = useMemo(
    () => (sketchBoards?.sketches ?? []).map((s) => s.dir).filter(Boolean),
    [sketchBoards],
  );
  const boardIds = useMemo(() => (sketchBoards?.boards ?? []).map((b) => b.fqbn), [sketchBoards]);
  const [browsers, setBrowsers] = useState<readonly BrowserInfo[]>([]);
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === request.tabId)?.workspace);
  const evaluations = useDotnet((s) => s.tabs[request.tabId]?.projects);
  const projects = useMemo(() => startupProjects(workspace, evaluations), [workspace, evaluations]);
  // `.vscode/launch.json` of the workspace: its entries can be added to the draft.
  const [vscode, setVscode] = useState(false);
  useEffect(() => {
    let alive = true;
    void readVscodeFiles(request.root).then((files) => alive && setVscode(files.launch !== null));
    return () => {
      alive = false;
    };
  }, [request.root]);
  const importVscode = async () => {
    try {
      const imported = await convertLaunch(request.tabId, file);
      if (!imported) return;
      const added = imported.configurations.length + imported.compounds.length;
      const detail = importDetail(imported.skipped, imported.notes);
      if (!added) {
        notify.info(t('imports.workspace.nothing'), detail || undefined);
        return;
      }
      setFile((f) => withImported(f, imported));
      const first = imported.configurations.length
        ? { kind: 'configuration' as const, index: file.configurations.length }
        : { kind: 'compound' as const, index: file.compounds.length };
      setSelection(first);
      (detail ? notify.warning : notify.info)(
        `${t('imports.workspace.merged', { count: added })} ${t('imports.workspace.mergedHint')}`,
        detail || undefined,
      );
    } catch (error) {
      notify.error(t('imports.workspace.failed'), error);
    }
  };
  useEffect(() => {
    void backend
      .discoverTasks(request.root)
      .then(setPackages)
      .catch(() => {});
    void backend
      .listBrowsers()
      .then(setBrowsers)
      .catch(() => {});
  }, [request.root]);

  const close = () => useLaunchConfigs.getState().edit(null);
  const problems = problemsOf(file);
  const names = [...file.configurations.map((c) => c.name), ...file.compounds.map((c) => c.name)];
  const addConfiguration = (type: DebugType) => {
    const web = packages.find((p) => p.dir)?.dir;
    const configuration = newConfiguration(type, names, {
      project: projects[0]?.path,
      cwd: web,
      sketch: sketchDirs[0],
      sketchName: sketchBoards?.sketches[0]?.name,
    });
    setFile((f) => ({ ...f, configurations: [...f.configurations, configuration] }));
    setSelection({ kind: 'configuration', index: file.configurations.length });
  };
  const addCompound = () => {
    const compound: CompoundConfiguration = {
      name: uniqueName(t('debug.launch.newCompound'), names),
      configurations: file.configurations.map((c) => c.name),
    };
    setFile((f) => ({ ...f, compounds: [...f.compounds, compound] }));
    setSelection({ kind: 'compound', index: file.compounds.length });
  };
  const removeSelected = () => {
    if (!selection) return;
    if (selection.kind === 'configuration') {
      const name = file.configurations[selection.index].name;
      setFile((f) => ({
        ...f,
        configurations: f.configurations.filter((_, i) => i !== selection.index),
        compounds: f.compounds.map((c) => ({
          ...c,
          configurations: c.configurations.filter((n) => n !== name),
        })),
      }));
    } else
      setFile((f) => ({ ...f, compounds: f.compounds.filter((_, i) => i !== selection.index) }));
    setSelection(null);
  };
  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    try {
      const clean = cleaned(file);
      await useLaunchConfigs.getState().save(request.root, clean);
      // What F5 starts follows the entry shown, as Visual Studio's selected configuration.
      const shown =
        selection?.kind === 'compound'
          ? clean.compounds[selection.index]
          : selection
            ? clean.configurations[selection.index]
            : null;
      if (shown && workspace)
        useDebug.getState().setChoice(workspace.path, {
          launch: `${selection!.kind === 'compound' ? 'compound' : 'config'}:${shown.name}`,
        });
      notify.flash(t('debug.launch.saved'));
      close();
    } catch (error) {
      notify.error(t('debug.launch.saveFailed'), error);
    } finally {
      setSaving(false);
    }
  };

  const configuration =
    selection?.kind === 'configuration' ? file.configurations[selection.index] : undefined;
  const compound = selection?.kind === 'compound' ? file.compounds[selection.index] : undefined;
  const item = (
    kind: 'configuration' | 'compound',
    index: number,
    label: string,
    icon: ReactNode,
  ) => {
    const selected = selection?.kind === kind && selection.index === index;
    return (
      <button
        key={`${kind}${index}`}
        type="button"
        role="option"
        aria-selected={selected}
        className={`launch-item${selected ? ' selected' : ''}`}
        onClick={() => setSelection({ kind, index })}
      >
        {icon}
        <span className="launch-item-name">{label || '—'}</span>
      </button>
    );
  };

  return (
    <Modal
      open
      onClose={close}
      title={t('debug.launch.title')}
      icon={<Workflow size={16} />}
      width={820}
      resizable="launch-configurations"
      footer={
        <>
          <span className="launch-footer-note faint">
            {problems.length ? (
              <span className="launch-warning" role="alert">
                {problemText(problems[0], t)}
              </span>
            ) : (
              t('debug.launch.file', { file: FILE })
            )}
          </span>
          <span className="grow" />
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={saving || problems.length > 0}
            onClick={() => void save()}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      <div className="launch-editor">
        <div className="launch-list">
          <div className="launch-list-head">
            <span className="field-label">{t('debug.launch.configurations')}</span>
            <span className="grow" />
            <Select<DebugType | ''>
              className="launch-add"
              aria-label={t('debug.launch.addConfiguration')}
              title={t('debug.launch.addConfiguration')}
              value=""
              placeholder="+"
              options={DEBUG_TYPES.map((type) => ({
                value: type,
                label: t(`debug.types.${type}`),
                icon: TYPE_ICONS[type],
              }))}
              onChange={(type) => type && addConfiguration(type)}
            />
          </div>
          <div
            role="listbox"
            aria-label={t('debug.launch.configurations')}
            className="launch-items"
          >
            {file.configurations.map((c, i) =>
              item('configuration', i, c.name, TYPE_ICONS[c.type]),
            )}
          </div>
          <div className="launch-list-head">
            <span className="field-label">{t('debug.launch.compounds')}</span>
            <span className="grow" />
            <button
              type="button"
              className="icon-btn"
              aria-label={t('debug.launch.addCompound')}
              data-tip={t('debug.launch.addCompound')}
              disabled={!file.configurations.length}
              onClick={addCompound}
            >
              <Plus size={14} />
            </button>
          </div>
          <div role="listbox" aria-label={t('debug.launch.compounds')} className="launch-items">
            {file.compounds.map((c, i) =>
              item('compound', i, c.name, <Layers size={14} aria-hidden />),
            )}
          </div>
          {vscode && (
            <button
              type="button"
              className="btn small launch-import"
              data-tip={t('imports.workspace.buttonTip', { file: VSCODE_LAUNCH })}
              onClick={() => void importVscode()}
            >
              <Import size={13} aria-hidden />
              {t('imports.workspace.button')}
            </button>
          )}
        </div>
        <div className="launch-detail">
          {configuration ? (
            <ConfigurationForm
              key={`c${selection!.index}`}
              configuration={configuration}
              root={request.root}
              projects={projects}
              packages={packages}
              browsers={browsers}
              sketches={sketchDirs}
              boards={boardIds}
              onChange={(next) =>
                setFile((f) => {
                  const renamed =
                    next.name !== configuration.name
                      ? renameConfiguration(f, configuration.name, next.name)
                      : f;
                  return {
                    ...renamed,
                    configurations: renamed.configurations.map((c, i) =>
                      i === selection!.index ? next : c,
                    ),
                  };
                })
              }
            />
          ) : compound ? (
            <CompoundForm
              key={`k${selection!.index}`}
              compound={compound}
              configurations={file.configurations}
              onChange={(next) =>
                setFile((f) => ({
                  ...f,
                  compounds: f.compounds.map((c, i) => (i === selection!.index ? next : c)),
                }))
              }
            />
          ) : (
            <div className="empty">
              <div className="empty-title">{t('debug.launch.empty')}</div>
              <p className="faint">{t('debug.launch.emptyHint')}</p>
            </div>
          )}
          {selection && (
            <div className="launch-detail-foot">
              <button type="button" className="btn danger" onClick={removeSelected}>
                <Trash2 size={13} aria-hidden /> {t('debug.launch.remove')}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function LaunchConfigDialog() {
  const request = useLaunchConfigs((s) => s.editing);
  // The file as it is on disk when the editor opens (for that request only).
  const [loaded, setLoaded] = useState<{ request: LaunchEditRequest; file: LaunchFile } | null>(
    null,
  );
  useEffect(() => {
    if (!request) return;
    let alive = true;
    void useLaunchConfigs
      .getState()
      .load(request.root)
      .then((file) => alive && setLoaded({ request, file: structuredClone(file) }));
    return () => {
      alive = false;
    };
  }, [request]);
  // React tip: `key` gives each opening a fresh editor (its draft from the file as it is).
  return request && loaded?.request === request ? (
    <Editor
      key={`${request.root}\n${request.select ?? ''}`}
      request={request}
      initial={loaded.file}
    />
  ) : null;
}
