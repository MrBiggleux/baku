// Properties window of a project (issue #33, like Rider's): Application, Build, Package and
// References sections; every value read from MSBuild by the workspace host with where it is
// defined (badge), written back by the host with MSBuild's construction API where it is
// defined, or in the project file. Save → host writes → evaluations refreshed (store/dotnet.ts).
import { Crosshair, ExternalLink, FileCode2, KeyRound, Plus, Settings2, X } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useT, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import { askConfirm } from '../../lib/confirm';
import { baseName, isEvaluable } from '../../lib/explorerTree';
import {
  commonValue,
  editable,
  FIELDS,
  fileName,
  FRAMEWORKS,
  initialValues,
  insideRoot,
  projectEdit,
  propertyOf,
  referenceCandidates,
  sectionsOf,
  setValue,
  splitList,
  valueKey,
  type ConfigurationScope,
  type FieldSection,
  type PropertyField,
  type PropertySection,
} from '../../lib/projectProperties';
import {
  LAUNCH_SETTINGS,
  launchProblems,
  parseLaunchSettings,
  serializeLaunchSettings,
  type LaunchDraft,
} from '../../lib/launchSettings';
import { allProjects } from '../../lib/solutionEdit';
import type { ProjectProperties, PropertyValue, Workspace } from '../../lib/types';
import { useDotnet } from '../../store/dotnet';
import { useEditors } from '../../store/editors';
import { useNuget } from '../../store/nuget';
import { useProjectDialogs, type PropertiesTarget } from '../../store/projectDialogs';
import { useRetarget } from '../../store/retarget';
import { attempt, errorText, notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Combobox, Select } from '../Select';
import { Segmented, Spinner, Switch } from '../ui';
import { IisSettingsEditor, LaunchProfilesEditor } from './LaunchProfilesEditor';

/** `Properties/launchSettings.json` of the project, as read and as edited. */
interface LaunchState {
  /** Relative to the workspace root. */
  path: string;
  exists: boolean;
  /** The draft as first written (unchanged: nothing to save). */
  initial: string;
  draft: LaunchDraft;
  /** Not JSON: shown, not edited. */
  invalid: string | null;
}

async function readLaunch(root: string, path: string): Promise<LaunchState> {
  try {
    const { text } = await backend.readFile(root, path);
    const draft = parseLaunchSettings(text);
    return { path, exists: true, initial: serializeLaunchSettings(draft), draft, invalid: null };
  } catch (error) {
    const missing = (error as { code?: string })?.code === 'not-found';
    const draft = parseLaunchSettings(null);
    return {
      path,
      exists: !missing,
      initial: serializeLaunchSettings(draft),
      draft,
      invalid: missing ? null : errorText(error),
    };
  }
}

const nameOfProject = (path: string) => baseName(path).replace(/\.\w+proj$/, '');

export function ProjectPropertiesDialog() {
  const target = useProjectDialogs((s) => s.properties);
  // The last target stays shown during the closing animation.
  const [shown, setShown] = useState<PropertiesTarget | null>(target);
  if (target && target !== shown) setShown(target);
  if (!shown) return null;
  return (
    <PropertiesWindow key={`${shown.tabId}\n${shown.project}`} target={shown} open={!!target} />
  );
}

function PropertiesWindow({ target, open }: { target: PropertiesTarget; open: boolean }) {
  const t = useT();
  const { tabId, project } = target;
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace);
  const [props, setProps] = useState<ProjectProperties | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [initial, setInitial] = useState<Record<string, string>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<string[]>([]);
  const [inProject, setInProject] = useState<ReadonlySet<string>>(new Set());
  const [section, setSection] = useState<PropertySection>('application');
  const [scope, setScope] = useState<ConfigurationScope>('all');
  const [busy, setBusy] = useState(false);
  const [launch, setLaunch] = useState<LaunchState | null>(null);
  const name = nameOfProject(project);

  const accept = (loaded: ProjectProperties) => {
    const start = initialValues(loaded);
    setProps(loaded);
    setInitial(start);
    setValues(start);
    setReferences(loaded.projectReferences.map((r) => r.path));
    setInProject(new Set());
  };

  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    backend.projectProperties(tabId, workspace.path, project).then(
      (loaded) => !cancelled && accept(loaded),
      (error: unknown) => !cancelled && setFailure(error),
    );
    return () => {
      cancelled = true;
    };
    // React tip: only the project and the workspace file matter; a reloaded workspace object
    // (same path) does not read the properties again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, workspace?.path, project]);

  // The launch profiles of SDK projects (Debug and Web sections), read once the properties are.
  const launchFile =
    props?.sdkStyle && workspace
      ? insideRoot(workspace.root, `${props.path.replace(/[\\/][^\\/]*$/, '')}/${LAUNCH_SETTINGS}`)
      : null;
  useEffect(() => {
    if (!launchFile || !workspace) return;
    let cancelled = false;
    void readLaunch(workspace.root, launchFile).then((state) => !cancelled && setLaunch(state));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchFile, workspace?.root]);

  const edit = useMemo(
    () => (props ? projectEdit(props, initial, values, references, inProject) : null),
    [props, initial, values, references, inProject],
  );
  // React tip: derived values (is the draft changed? what is wrong in it?) are computed while
  // rendering, memoised, rather than kept in a state that would have to follow the draft.
  const launchText = useMemo(
    () => (launch && !launch.invalid ? serializeLaunchSettings(launch.draft) : null),
    [launch],
  );
  const launchChanged = !!launch && launchText !== null && launchText !== launch.initial;
  const problems = useMemo(() => (launch ? launchProblems(launch.draft) : []), [launch]);
  const dirty = !!edit || launchChanged;
  const sections = useMemo(() => (props ? sectionsOf(props) : []), [props]);
  const close = () => useProjectDialogs.getState().close();

  const save = async (andClose: boolean) => {
    if (!props || !workspace || busy) return;
    if (!dirty) {
      if (andClose) close();
      return;
    }
    if (launchChanged && problems.length) {
      // The profiles to fix are shown (Web: the SSL port).
      setSection(problems.some((p) => p.kind !== 'ssl-port') ? 'debug' : 'web');
      notify.error(t('dotnet.properties.launch.fixFirst'));
      return;
    }
    setBusy(true);
    try {
      if (edit) {
        const result = await attempt(t('dotnet.properties.saveFailed', { name }), () =>
          backend.setProjectProperties(tabId, workspace.path, project, edit),
        );
        if (!result) return;
        accept(result.properties);
        // Re-evaluation: frameworks and dependencies of the explorer follow; the Error List
        // keeps the last build's results.
        useDotnet.getState().evaluate(tabId, workspace, true);
      }
      if (launch && launchChanged && launchText !== null) {
        try {
          // A project without the file: created with its Properties folder.
          if (launch.exists) await backend.writeFile(workspace.root, launch.path, launchText);
          else await backend.createFile(workspace.root, launch.path, launchText);
        } catch (error) {
          notify.error(t('dotnet.properties.launch.saveFailed'), error);
          return;
        }
        setLaunch({ ...launch, exists: true, initial: launchText });
      }
      notify.flash(t('dotnet.properties.saved', { name }));
      if (andClose) close();
    } finally {
      setBusy(false);
    }
  };

  /** Opens a file of the workspace in the editor (after asking to drop unsaved changes). */
  const openFile = async (file: string | undefined) => {
    const relative = workspace ? insideRoot(workspace.root, file) : null;
    if (!relative) return;
    if (
      dirty &&
      !(await askConfirm({
        title: t('dotnet.properties.discardTitle', { name }),
        confirmLabel: t('dotnet.properties.discard'),
        danger: true,
      }))
    )
      return;
    close();
    useEditors.getState().open(tabId, relative, { pin: true, focus: true });
  };

  /**
   * A strong name key next to the project, named after it (`Shop.Api.snk`, never over a file):
   * the form then signs with it, saved with the other changes.
   */
  const createKey = async () => {
    if (!workspace) return;
    setBusy(true);
    try {
      const stem = baseName(project).replace(/\.[^.]+$/, '');
      const key = await backend.createKey(tabId, workspace.path, project, stem);
      setValues((v) => ({ ...v, SignAssembly: 'true', AssemblyOriginatorKeyFile: key.name }));
      notify.success(t('dotnet.properties.keyCreated', { name: key.name }));
    } catch (error) {
      notify.error(t('dotnet.properties.keyFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  /** The solution's retargeting (issue #36), this project ticked (after asking to drop changes). */
  const retarget = async () => {
    if (
      dirty &&
      !(await askConfirm({
        title: t('dotnet.properties.discardTitle', { name }),
        confirmLabel: t('dotnet.properties.discard'),
        danger: true,
      }))
    )
      return;
    close();
    useRetarget.getState().open({ tabId, projects: [project] });
  };

  const projects = useMemo(
    () => allProjects(workspace?.solution.nodes ?? []).filter((p) => isEvaluable(p.kind)),
    [workspace],
  );

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('dotnet.properties.title', { name })}
      icon={<Settings2 size={18} />}
      width={880}
      resizable="project-properties"
      className="project-properties"
      footer={
        <>
          <button
            type="button"
            className="btn ghost"
            onClick={() => void openFile(props?.path)}
            disabled={!props}
          >
            <FileCode2 size={14} />
            {t('dotnet.properties.openFile')}
          </button>
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!dirty || busy}
            onClick={() => void save(false)}
          >
            {t('dotnet.properties.apply')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!props || busy}
            onClick={() => void save(true)}
          >
            {t('dotnet.properties.save')}
          </button>
        </>
      }
    >
      <div className="props-top">
        <span className="field-label">{t('dotnet.properties.project')}</span>
        <Select
          value={project}
          aria-label={t('dotnet.properties.project')}
          disabled={dirty || busy}
          options={projects.map((p) => ({ value: p.path, label: p.name, hint: p.path }))}
          onChange={(path) => useProjectDialogs.getState().openProperties({ tabId, project: path })}
        />
        {props?.sdk && <span className="props-sdk faint mono">{props.sdk}</span>}
      </div>
      {props && !props.sdkStyle && (
        <p className="props-note faint">{t('dotnet.properties.legacy')}</p>
      )}
      {!props ? (
        <div className="props-loading">
          {failure ? (
            <p role="alert">
              {t('dotnet.properties.failed', { name })} — {errorText(failure)}
            </p>
          ) : (
            <>
              <Spinner />
              <span className="faint">{t('dotnet.properties.loading')}</span>
            </>
          )}
        </div>
      ) : (
        <div className="props-main">
          <SectionTabs sections={sections} section={section} onChange={setSection} t={t} />
          <div
            className="props-panel"
            role="tabpanel"
            id={`props-panel-${section}`}
            aria-labelledby={`props-tab-${section}`}
          >
            {section === 'references' ? (
              <ReferencesSection
                props={props}
                workspace={workspace}
                project={project}
                references={references}
                onChange={setReferences}
              />
            ) : section === 'debug' || (section === 'web' && props.sdkStyle) ? (
              !launch ? (
                <div className="props-loading">
                  <Spinner />
                </div>
              ) : section === 'debug' ? (
                <LaunchProfilesEditor
                  draft={launch.draft}
                  problems={problems}
                  invalid={launch.invalid}
                  onChange={(draft) => setLaunch({ ...launch, draft })}
                  onOpenFile={
                    launch.exists && workspace
                      ? () => void openFile(`${workspace.root}/${launch.path}`)
                      : null
                  }
                  t={t}
                />
              ) : (
                <IisSettingsEditor
                  iis={launch.draft.iis}
                  portError={problems.some((p) => p.kind === 'ssl-port')}
                  onChange={(iis) => setLaunch({ ...launch, draft: { ...launch.draft, iis } })}
                  t={t}
                />
              )
            ) : (
              <>
                {section === 'build' && (
                  <button
                    type="button"
                    className="btn ghost small props-retarget"
                    onClick={() => void retarget()}
                  >
                    <Crosshair size={13} />
                    {t('retarget.propertiesLink')}
                  </button>
                )}
                {section === 'build' && props.configurations.length > 1 && (
                  <div className="props-scope">
                    <span className="field-label">
                      {props.configurations.some((c) => c.includes('|'))
                        ? t('dotnet.properties.scopeLabel')
                        : t('dotnet.properties.configuration')}
                    </span>
                    {props.configurations.length > 3 ? (
                      // Configurations of several platforms (`Debug|x64`): too many for buttons.
                      <Select<ConfigurationScope>
                        aria-label={t('dotnet.properties.scopeLabel')}
                        value={scope}
                        onChange={setScope}
                        options={[
                          { value: 'all', label: t('dotnet.properties.allConfigurations') },
                          ...props.configurations.map((c) => ({ value: c, label: c })),
                        ]}
                      />
                    ) : (
                      <Segmented<ConfigurationScope>
                        aria-label={t('dotnet.properties.configuration')}
                        value={scope}
                        onChange={setScope}
                        options={[
                          { value: 'all', label: t('dotnet.properties.allConfigurations') },
                          ...props.configurations.map((c) => ({ value: c, label: c })),
                        ]}
                      />
                    )}
                  </div>
                )}
                {section === 'signing' && (
                  <p className="props-note faint">{t('dotnet.properties.signingNote')}</p>
                )}
                {section === 'web' && (
                  <p className="props-note faint">{t('dotnet.properties.webNote')}</p>
                )}
                {FIELDS[section as FieldSection].map((field, index, list) => (
                  <Fragment key={field.name}>
                    {field.group && field.group !== list[index - 1]?.group && (
                      <h4 className="props-group">
                        {t(`dotnet.properties.groups.${field.group}` as never)}
                      </h4>
                    )}
                    <PropertyRow
                      key={field.name}
                      field={field}
                      props={props}
                      values={values}
                      scope={scope}
                      inProject={inProject.has(field.name)}
                      onToggleProject={() => {
                        const next = new Set(inProject);
                        if (!next.delete(field.name)) next.add(field.name);
                        setInProject(next);
                      }}
                      onChange={(value) =>
                        setValues((v) =>
                          setValue(v, field.name, value, scope, props.configurations),
                        )
                      }
                      onOpen={(file) => void openFile(file)}
                      action={
                        field.name === 'AssemblyOriginatorKeyFile' ? (
                          <button
                            type="button"
                            className="btn small"
                            data-tip={t('dotnet.properties.createKeyTip')}
                            disabled={busy}
                            onClick={() => void createKey()}
                          >
                            <KeyRound size={13} aria-hidden /> {t('dotnet.properties.createKey')}
                          </button>
                        ) : undefined
                      }
                      t={t}
                    />
                  </Fragment>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Vertical tabs of the sections (↑ ↓ move, as a tab list). */
function SectionTabs({
  sections,
  section,
  onChange,
  t,
}: {
  sections: readonly PropertySection[];
  section: PropertySection;
  onChange: (s: PropertySection) => void;
  t: Translate;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = sections[(sections.indexOf(section) + step + sections.length) % sections.length];
    onChange(next);
    e.currentTarget.querySelector<HTMLElement>(`#props-tab-${next}`)?.focus();
  };
  return (
    <div
      className="props-tabs"
      role="tablist"
      aria-orientation="vertical"
      aria-label={t('dotnet.properties.sectionsLabel')}
      onKeyDown={onKeyDown}
    >
      {sections.map((s) => (
        <button
          key={s}
          id={`props-tab-${s}`}
          type="button"
          role="tab"
          aria-selected={s === section}
          aria-controls={`props-panel-${s}`}
          tabIndex={s === section ? 0 : -1}
          className={`props-tab${s === section ? ' selected' : ''}`}
          onClick={() => onChange(s)}
        >
          {t(`dotnet.properties.sections.${s}`)}
        </button>
      ))}
    </div>
  );
}

/** The value of a field in the scope shown (the frameworks: either of the two properties). */
function shownValue(
  props: ProjectProperties,
  field: PropertyField,
  scope: ConfigurationScope,
): PropertyValue | undefined {
  if (field.kind === 'frameworks') {
    const multi = propertyOf(props, 'TargetFrameworks');
    return multi?.value ? multi : propertyOf(props, 'TargetFramework');
  }
  const property = propertyOf(props, field.name);
  if (field.perConfiguration && scope !== 'all')
    return property?.configurations?.[scope] ?? property;
  return property;
}

function PropertyRow({
  field,
  props,
  values,
  scope,
  inProject,
  onToggleProject,
  onChange,
  onOpen,
  action,
  t,
}: {
  field: PropertyField;
  props: ProjectProperties;
  values: Record<string, string>;
  scope: ConfigurationScope;
  inProject: boolean;
  onToggleProject: () => void;
  onChange: (value: string) => void;
  onOpen: (file: string | undefined) => void;
  /** A button beside the control (the key file's "New key…"). */
  action?: ReactNode;
  t: Translate;
}) {
  const id = useId();
  const label = t(`dotnet.properties.labels.${field.name}` as never);
  const perConfiguration = field.perConfiguration && scope !== 'all';
  const common =
    field.perConfiguration && scope === 'all'
      ? commonValue(values, field.name, props.configurations)
      : undefined;
  const value =
    common === null
      ? ''
      : perConfiguration
        ? (values[valueKey(field.name, scope)] ?? '')
        : (common ?? values[field.name] ?? '');
  const shown = shownValue(props, field, scope);
  const origin = shown?.origin ?? { kind: 'none' as const };
  const hint = (t as (key: string) => string)(`dotnet.properties.hints.${field.name}`);
  const hasHint = !hint.startsWith('dotnet.');
  // The evaluated value, when the text written differs (`$(DefineConstants);FOO`).
  const evaluated =
    shown?.raw !== undefined && shown.value !== undefined && shown.value !== editable(shown)
      ? shown.value
      : undefined;

  let control;
  switch (field.kind) {
    case 'choice':
      control = (
        <Select
          id={id}
          value={value}
          onChange={onChange}
          options={field.options!.map((o) => ({
            value: o,
            label: o || t('dotnet.properties.choiceNone'),
          }))}
        />
      );
      break;
    case 'switch': {
      const [off, on] = field.switch!;
      control = (
        <Switch
          id={id}
          on={value.toLowerCase() === on}
          onChange={(checked) => onChange(checked ? on : off)}
        />
      );
      break;
    }
    case 'suggest':
      control = (
        <Combobox
          id={id}
          className="input"
          value={value}
          onChange={onChange}
          suggestions={field.options ?? []}
          placeholder={common === null ? t('dotnet.properties.differs') : undefined}
        />
      );
      break;
    case 'multiline':
      control = (
        <textarea
          id={id}
          className="input"
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    case 'frameworks':
      control = <FrameworksEditor id={id} value={value} onChange={onChange} t={t} />;
      break;
    default:
      control = (
        <input
          id={id}
          className="input mono"
          value={value}
          spellCheck={false}
          placeholder={common === null ? t('dotnet.properties.differs') : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }

  const file = fileName(origin.file);
  const tip = [
    t(`dotnet.properties.originTip.${origin.kind}`, {
      path: origin.file ?? '',
      line: String(origin.line ?? ''),
    }),
    origin.condition
      ? t('dotnet.properties.originTip.condition', { condition: origin.condition })
      : '',
  ]
    .filter(Boolean)
    .join('\n');
  const badge = t(`dotnet.properties.origin.${origin.kind}`, { file });
  const opensFile = origin.kind === 'import' || origin.kind === 'project';

  return (
    <div className="props-row">
      <label className="props-label" htmlFor={id}>
        {label}
        <span className="props-name mono faint">{field.name}</span>
      </label>
      <div className="props-control">
        {action ? (
          <div className="props-action">
            {control}
            {action}
          </div>
        ) : (
          control
        )}
        {common === null && field.kind === 'switch' && (
          <span className="props-hint faint">{t('dotnet.properties.differs')}</span>
        )}
        {evaluated && (
          <span className="props-hint faint mono">
            {t('dotnet.properties.evaluated', { value: evaluated })}
          </span>
        )}
        {hasHint && <span className="props-hint faint">{hint}</span>}
      </div>
      <div className="props-origin">
        {opensFile ? (
          <button
            type="button"
            className={`origin-badge ${origin.kind}`}
            data-tip={tip}
            onClick={() => onOpen(origin.file)}
          >
            {badge}
            <ExternalLink size={11} aria-hidden />
          </button>
        ) : (
          <span className={`origin-badge ${origin.kind}`} data-tip={tip} tabIndex={0}>
            {badge}
          </span>
        )}
        {origin.kind === 'import' && (
          <button
            type="button"
            className={`btn small ghost props-target${inProject ? ' active' : ''}`}
            aria-pressed={inProject}
            data-tip={t('dotnet.properties.inProjectTip', { file })}
            onClick={onToggleProject}
          >
            {inProject
              ? t('dotnet.properties.inProject')
              : t('dotnet.properties.inOrigin', { file })}
          </button>
        )}
      </div>
    </div>
  );
}

/** Target frameworks: one chip each (removable), a field to add one (multi-targeting). */
function FrameworksEditor({
  id,
  value,
  onChange,
  t,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  t: Translate;
}) {
  const list = splitList(value);
  const [text, setText] = useState('');
  const add = (framework: string) => {
    const name = framework.trim();
    if (!name) return;
    onChange(splitList([...list, name].join(';')).join(';'));
    setText('');
  };
  return (
    <div className="frameworks">
      <div className="frameworks-list">
        {list.length === 0 && (
          <span className="faint">{t('dotnet.properties.frameworks.none')}</span>
        )}
        {list.map((framework) => (
          <span key={framework} className="framework-chip mono">
            {framework}
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('dotnet.properties.frameworks.remove', { framework })}
              onClick={() => onChange(list.filter((f) => f !== framework).join(';'))}
            >
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
      <div className="frameworks-add">
        <Combobox
          id={id}
          className="input mono"
          value={text}
          aria-label={t('dotnet.properties.frameworks.add')}
          placeholder={t('dotnet.properties.frameworks.add')}
          suggestions={FRAMEWORKS.filter((f) => !list.includes(f))}
          onChange={setText}
          onPick={add}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && text.trim()) {
              e.preventDefault();
              add(text);
            }
          }}
        />
        <button
          type="button"
          className="btn small"
          disabled={!text.trim()}
          onClick={() => add(text)}
        >
          <Plus size={13} />
          {t('dotnet.properties.frameworks.addButton')}
        </button>
      </div>
    </div>
  );
}

function ReferencesSection({
  props,
  workspace,
  project,
  references,
  onChange,
}: {
  props: ProjectProperties;
  workspace: Workspace | null | undefined;
  project: string;
  references: string[];
  onChange: (references: string[]) => void;
}) {
  const t = useT();
  const candidates = useMemo(
    () => referenceCandidates(workspace?.solution.nodes ?? [], project, references),
    [workspace, project, references],
  );
  const [chosen, setChosen] = useState('');
  const fromImport = new Set(
    props.projectReferences.filter((r) => !r.inProject).map((r) => r.path),
  );
  return (
    <>
      <h3 className="props-heading">{t('dotnet.properties.references.projects')}</h3>
      {references.length === 0 ? (
        <p className="faint">{t('dotnet.properties.references.none')}</p>
      ) : (
        <ul className="props-list">
          {references.map((path) => {
            const name = nameOfProject(path);
            return (
              <li key={path}>
                <span className="strong">{name}</span>
                <span className="faint mono ellipsis">{path}</span>
                <span className="grow" />
                {fromImport.has(path) ? (
                  <span className="faint">{t('dotnet.properties.references.fromImport')}</span>
                ) : (
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={t('dotnet.properties.references.remove', { name })}
                    data-tip={t('dotnet.properties.references.remove', { name })}
                    onClick={() => onChange(references.filter((r) => r !== path))}
                  >
                    <X size={13} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="props-add">
        {candidates.length ? (
          <>
            <Select
              value={chosen}
              aria-label={t('dotnet.properties.references.addLabel')}
              placeholder={t('dotnet.properties.references.choose')}
              options={candidates.map((c) => ({ value: c.relative, label: c.name, hint: c.path }))}
              onChange={setChosen}
            />
            <button
              type="button"
              className="btn small"
              disabled={!chosen}
              onClick={() => {
                onChange([...references, chosen]);
                setChosen('');
              }}
            >
              <Plus size={13} />
              {t('dotnet.properties.references.add')}
            </button>
          </>
        ) : (
          <span className="faint">{t('dotnet.properties.references.noCandidates')}</span>
        )}
      </div>

      <h3 className="props-heading">
        {t('dotnet.properties.references.packages')}
        <span className="grow" />
        <button
          type="button"
          className="btn small ghost"
          onClick={() => {
            // NuGet package manager (issue #35), on this project.
            const tabId = useProjectDialogs.getState().properties?.tabId;
            useProjectDialogs.getState().close();
            if (tabId) useNuget.getState().open({ tabId, project, view: 'installed' });
          }}
        >
          {t('dotnet.properties.references.manage')}
        </button>
      </h3>
      {props.packagesConfig && (
        <p className="faint">{t('dotnet.properties.references.packagesConfig')}</p>
      )}
      {props.packages.length === 0 ? (
        <p className="faint">{t('dotnet.properties.references.packagesNone')}</p>
      ) : (
        <ul className="props-list">
          {props.packages.map((p) => (
            <li key={p.name} className={p.implicit ? 'ignored' : undefined}>
              <span className="strong">{p.name}</span>
              <span className="mono">{p.version}</span>
              <span className="grow" />
              {p.central && (
                <span className="faint">{t('dotnet.properties.references.central')}</span>
              )}
              {p.implicit && (
                <span className="faint">{t('dotnet.properties.references.implicit')}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
