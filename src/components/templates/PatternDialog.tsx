// "New from pattern" (issue #55): the catalogue of the design pattern templates (built-in,
// plugins', user's, workspace's), grouped by category with a diagram of each, its guide (issue
// #97: when to use it, when not) and its parameters, then a preview of the generated files and
// of the dependency injection registration (applied only when ticked), and the creation. Above
// the catalogue, "What do you want to do?" suggests patterns for a need (PatternAdvisor.tsx);
// after the creation, the AI assistant can be asked to adapt the code to that need. Loaded on
// the first opening (PatternHost.tsx).
import { motion } from 'motion/react';
import { AlertTriangle, ChevronDown, ChevronRight, Shapes, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useThemeKind } from '../../hooks/useTheme';
import { useT, type Translate } from '../../i18n';
import { createFiles } from '../../lib/fileActions';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import { joinName } from '../../lib/fileOps';
import { namespaceFor, projectOf } from '../../lib/fileTemplates';
import { displayPath, onDisk } from '../../lib/locations';
import { backend } from '../../lib/backend';
import { applyEdits } from '../../lib/rename';
import { csharpFacts, csharpValues, typescriptValues } from '../../lib/templates/context';
import { renderTemplate, TemplateError, type TemplateValues } from '../../lib/templates/engine';
import {
  checkParameters,
  defaultInputs,
  generate,
  visibleParameters,
  type Generation,
  type ParameterInput,
} from '../../lib/templates/generate';
import { implementPrompt, MAX_NEED, type Suggestion } from '../../lib/templates/advisor';
import { chipId } from '../../lib/ai/context';
import { CATEGORIES, guideText, textIn, type TemplateLanguage } from '../../lib/templates/manifest';
import { registrationEdit, type RegistrationSite } from '../../lib/templates/registration';
import type { RegisteredTemplate, TemplateProblem } from '../../lib/templates/registry';
import {
  existingPaths,
  findRegistrationSites,
  folderFacts,
  loadCatalogue,
  styleOf,
  type FolderFacts,
} from '../../lib/templates/workspace';
import { useDotnet } from '../../store/dotnet';
import { useAiSettings } from '../../store/aiSettings';
import { useEditors } from '../../store/editors';
import { useLayout } from '../../store/layout';
import { usePatternAdvisor } from '../../store/patternAdvisor';
import { usePatterns, type PatternTarget } from '../../store/patterns';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Field, Segmented, Spinner, Switch } from '../ui';
import { PatternAdvisor } from './PatternAdvisor';
import { PatternDiagram } from './PatternDiagram';
import { PatternGuide } from './PatternGuide';
import '../../styles/editor.css';
import '../../styles/patterns.css';

/** The C# version the built-in templates are written for. */
const CSHARP_MIN = 9;

export default function PatternDialog() {
  const t = useT();
  const target = usePatterns((s) => s.target);
  const serial = usePatterns((s) => s.serial);
  return (
    <Modal
      open={target !== null}
      onClose={usePatterns.getState().close}
      title={t('patterns.title')}
      icon={<Shapes size={16} />}
      width={1080}
      resizable="patterns"
      className="pattern-dialog"
    >
      {/* React tip: a key per opening gives each one a fresh state. */}
      {target && <PatternForm key={serial} target={target} />}
    </Modal>
  );
}

type Step = 'configure' | 'preview' | 'creating';
type Tab = 'guide' | 'settings';

/** Why a template cannot be used in this folder (`null`: it can). */
function unavailable(template: RegisteredTemplate, facts: FolderFacts, t: Translate) {
  const { framework, requires } = template.manifest;
  if (framework === 'angular' && !facts.angular) return t('patterns.needsAngular');
  if (requires?.angular && (facts.angular?.version ?? 0) < requires.angular)
    return t('patterns.needsAngularVersion', { version: requires.angular });
  return null;
}

/** Words of a template the search looks in, without accents. */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function PatternForm({ target }: { target: PatternTarget }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const light = useThemeKind() === 'light';
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === target.tabId)?.workspace);
  // The C# project of the folder and its MSBuild evaluation (narrow selector: this project only;
  // an evaluation that arrives while the dialog is open updates the facts).
  const project = useMemo(
    () => (workspace ? projectOf(workspace.solution.nodes, target.dir) : undefined),
    [workspace, target.dir],
  );
  const csharpProject = project?.kind === 'c-sharp' ? project : undefined;
  const evaluated = useDotnet((s) =>
    csharpProject ? s.tabs[target.tabId]?.projects[csharpProject.path] : undefined,
  );

  const [catalogue, setCatalogue] = useState<{
    templates: RegisteredTemplate[];
    problems: TemplateProblem[];
  } | null>(null);
  const [read, setRead] = useState<FolderFacts | null>(null);
  const facts = useMemo(
    () => read && { ...read, csharp: csharpFacts(csharpProject, evaluated, target.dir) },
    [read, csharpProject, evaluated, target.dir],
  );
  const [lang, setLang] = useState<TemplateLanguage | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inputs, setInputs] = useState<Record<string, ParameterInput>>({});
  const [folders, setFolders] = useState<Record<string, string>>({});
  const [records, setRecords] = useState(true);
  const [step, setStep] = useState<Step>('configure');
  const [existing, setExisting] = useState<ReadonlySet<string>>(new Set());
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [sites, setSites] = useState<RegistrationSite[] | null>(null);
  const [siteIndex, setSiteIndex] = useState(0);
  const [register, setRegister] = useState(false);
  const [siteFile, setSiteFile] = useState<{ path: string; text: string } | null>(null);
  const [tab, setTab] = useState<Tab>('guide');
  const [implement, setImplement] = useState(true);
  const aiEnabled = useAiSettings((s) => s.enabled);
  const need = usePatternAdvisor((s) => s.need);
  const suggestions = usePatternAdvisor((s) => s.advice?.suggestions);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const createRef = useRef<HTMLButtonElement>(null);

  // Every opening starts with an empty need.
  useEffect(() => {
    const { reset } = usePatternAdvisor.getState();
    reset();
    return reset;
  }, []);

  // The catalogue and the facts of the folder, once per opening.
  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    void Promise.all([loadCatalogue(workspace), folderFacts(workspace, target.dir)]).then(
      ([loaded, folder]) => {
        if (cancelled) return;
        setCatalogue(loaded);
        setRead(folder);
        const preferred: TemplateLanguage =
          folder.project || (!folder.angular && workspace.solution.nodes.length)
            ? 'csharp'
            : 'typescript';
        setLang(preferred);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspace, target.dir]);

  const ofLanguage = useMemo(
    () => (catalogue?.templates ?? []).filter((tp) => tp.manifest.language === lang),
    [catalogue, lang],
  );
  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return ofLanguage
      .filter((tp) => {
        const m = tp.manifest;
        const haystack = fold(
          `${textIn(m.title, language)} ${textIn(m.description, language)} ${m.keywords ?? ''} ${m.id} ${guideText(m.guide, language)}`,
        );
        return words.every((w) => haystack.includes(w));
      })
      .sort(
        (a, b) =>
          CATEGORIES.indexOf(a.manifest.category) - CATEGORIES.indexOf(b.manifest.category) ||
          textIn(a.manifest.title, language).localeCompare(textIn(b.manifest.title, language)),
      );
  }, [ofLanguage, query, language]);

  // The selection follows the language and the search: else the first shown that can be used.
  const selected =
    shown.find((tp) => tp.manifest.id === selectedId) ??
    (facts && shown.find((tp) => !unavailable(tp, facts, t))) ??
    shown[0] ??
    null;

  const manifest = selected?.manifest;
  const templateInputs = useMemo(
    () => (manifest ? { ...defaultInputs(manifest), ...inputs[manifest.id] } : {}),
    [manifest, inputs],
  );
  const site = sites?.[siteIndex];

  const subfolderOf = (values: TemplateValues) => {
    if (!manifest) return '';
    const typed = folders[manifest.id];
    if (typed !== undefined) return typed;
    try {
      return manifest.folder ? renderTemplate(manifest.folder, values) : '';
    } catch {
      return '';
    }
  };

  // Everything generated from the inputs: values, folder, files, registration.
  const plan = useMemo(() => {
    if (!manifest || !facts || !selected) return null;
    const baseValues: TemplateValues =
      manifest.language === 'csharp'
        ? csharpValues(facts.csharp, records)
        : typescriptValues(facts.angular);
    const subfolder = subfolderOf({ ...baseValues, ...templateInputs })
      .trim()
      .replace(/^\/+|\/+$/g, '');
    const dir = subfolder ? joinName(target.dir, subfolder) : target.dir;
    const values: TemplateValues =
      manifest.language === 'csharp'
        ? {
            ...baseValues,
            namespace: namespaceFor(facts.csharp.namespace, subfolder),
            services: site?.receiver ?? 'services',
          }
        : baseValues;
    const problems = checkParameters(manifest, templateInputs, values);
    let generation: Generation | null = null;
    let error: string | null = null;
    try {
      generation = generate(selected, templateInputs, values, (path) =>
        styleOf(facts, dir, path, manifest.language),
      );
    } catch (e) {
      error = e instanceof TemplateError || e instanceof Error ? e.message : String(e);
    }
    return { values, subfolder, dir, problems, generation, error };
    // `subfolderOf` reads `folders` and `manifest`, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, selected, facts, records, templateInputs, folders, target.dir, site]);

  const locationOf = (path: string) => joinName(plan?.dir ?? target.dir, path);
  const files = plan?.generation?.files ?? [];
  const registration = plan?.generation?.registration ?? null;

  // The preview: which files exist, where services are registered.
  useEffect(() => {
    if (step !== 'preview' || !workspace || !plan?.generation) return;
    let cancelled = false;
    const paths = plan.generation.files.map((f) => joinName(plan.dir, f.path));
    void existingPaths(workspace, paths).then((found) => {
      if (cancelled) return;
      setExisting(found);
      setExcluded((x) => new Set([...x, ...found]));
    });
    return () => {
      cancelled = true;
    };
    // Checked when the preview opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);
  useEffect(() => {
    if (step !== 'preview' || !workspace || !registration || sites) return;
    void findRegistrationSites(workspace, target.dir).then(setSites, () => setSites([]));
  }, [step, workspace, registration, sites, target.dir]);
  useEffect(() => {
    if (!site || !workspace) return;
    let cancelled = false;
    void backend.readFile(...onDisk(workspace.root, site.path)).then(
      (f) => !cancelled && setSiteFile({ path: site.path, text: f.text }),
      () => !cancelled && setSiteFile({ path: site.path, text: '' }),
    );
    return () => {
      cancelled = true;
    };
  }, [site, workspace]);
  const siteText = site && siteFile?.path === site.path ? siteFile.text : null;
  const siteDirty = useEditors(
    (s) => !!site && !!s.tabs[target.tabId]?.docs.find((d) => d.path === site.path)?.dirty,
  );
  const edit = useMemo(
    () =>
      site && siteText && registration
        ? registrationEdit(siteText, site, registration.lines, registration.usings)
        : null,
    [site, siteText, registration],
  );

  const kept = files.filter((f) => !excluded.has(locationOf(f.path)));
  const askAi = aiEnabled && implement && !!need.trim();
  const reason = selected && facts ? unavailable(selected, facts, t) : null;
  const ready = !!plan?.generation && !plan.problems.length && !reason && files.length > 0;

  // The focus follows the step: the search once the catalogue is read, then the Create button.
  const loadedAll = !!catalogue && !!facts && !!lang;
  useEffect(() => {
    if (step === 'preview') createRef.current?.focus();
    else if (loadedAll) searchRef.current?.focus();
  }, [step, loadedAll]);

  /** A suggestion of the advisor: its template is selected, the parameters it named filled in. */
  const pick = (suggestion: Suggestion) => {
    setSelectedId(suggestion.id);
    setQuery('');
    if (Object.keys(suggestion.inputs).length)
      setInputs((all) => ({
        ...all,
        [suggestion.id]: { ...all[suggestion.id], ...suggestion.inputs },
      }));
    listRef.current
      ?.querySelector(`[data-template="${CSS.escape(suggestion.id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  };
  const suggested = new Set((suggestions ?? []).map((s) => s.id));

  // Keyboard of the tab bar: arrows move between the two tabs.
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End')
      return;
    e.preventDefault();
    const next: Tab = tab === 'guide' ? 'settings' : 'guide';
    setTab(e.key === 'Home' ? 'guide' : e.key === 'End' ? 'settings' : next);
    (e.currentTarget.querySelector(`[data-tab="${next}"]`) as HTMLElement | null)?.focus();
  };

  const setInput = (id: string, value: string | boolean) => {
    if (!manifest) return;
    setInputs((all) => ({ ...all, [manifest.id]: { ...templateInputs, [id]: value } }));
  };

  const create = async () => {
    if (!workspace || !plan || !kept.length || step !== 'preview') return;
    setStep('creating');
    // Relative to the folder of the dialog: its listing shows a new sub-folder at once.
    const ok = await createFiles(
      target.tabId,
      target.dir,
      kept.map((f) => ({ path: joinName(plan.subfolder, f.path), text: f.text })),
    );
    if (ok && register && site && registration && !siteDirty) {
      const file = site.path.slice(site.path.lastIndexOf('/') + 1);
      try {
        const location = onDisk(workspace.root, site.path);
        const { text } = await backend.readFile(...location);
        const fresh = registrationEdit(text, site, registration.lines, registration.usings);
        await backend.writeFile(...location, applyEdits(text, fresh.edits));
        notify.success(t('patterns.registered', { file }));
      } catch (error) {
        notify.error(t('patterns.registerFailed', { file }), error);
      }
    }
    if (ok) {
      notify.success(t('patterns.created', { count: kept.length }), displayPath(plan.dir));
      usePatterns.getState().close();
      if (askAi && manifest) {
        // The AI assistant goes on from the need, with the created files as context chips
        // (its store and panel load here, never at start-up).
        const paths = kept.map((f) => locationOf(f.path));
        const { useAiChat } = await import('../../store/aiChat');
        useLayout.getState().show('ai');
        void useAiChat.getState().send(
          target.tabId,
          implementPrompt(
            t('patterns.advisor.implementIntro', {
              title: textIn(manifest.title, language),
              need: need.trim().slice(0, MAX_NEED),
            }),
            paths,
            t('patterns.advisor.implementAsk'),
          ),
          paths.map((path) => ({ id: chipId('file', path), kind: 'file', path, manual: true })),
        );
      }
    } else setStep('preview');
  };

  // Keyboard of the catalogue (a listbox): arrows, Home and End move the selection.
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!shown.length) return;
    const index = shown.findIndex((tp) => tp === selected);
    const next =
      e.key === 'ArrowDown'
        ? Math.min(shown.length - 1, index + 1)
        : e.key === 'ArrowUp'
          ? Math.max(0, index - 1)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? shown.length - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    setSelectedId(shown[next].manifest.id);
    listRef.current
      ?.querySelector(`[data-template="${CSS.escape(shown[next].manifest.id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  };

  if (!catalogue || !facts || !lang)
    return (
      <p className="pattern-loading faint" role="status">
        <Spinner /> {t('patterns.loading')}
      </p>
    );

  const sourceLabel = (tp: RegisteredTemplate) =>
    tp.source === 'builtin'
      ? null
      : tp.source === 'plugin'
        ? t('patterns.sources.plugin', { name: tp.plugin ?? '' })
        : t(`patterns.sources.${tp.source}`);

  const factChips: string[] = [];
  const mainStyle =
    manifest && files[0] ? styleOf(facts, plan?.dir ?? '', files[0].path, manifest.language) : null;
  if (manifest?.language === 'csharp') {
    const cs = facts.csharp;
    if (plan?.values.namespace)
      factChips.push(t('patterns.facts.namespace', { namespace: String(plan.values.namespace) }));
    factChips.push(t('patterns.facts.csharp', { version: cs.langVersion }));
    factChips.push(t(cs.fileScoped ? 'patterns.facts.fileScoped' : 'patterns.facts.block'));
    factChips.push(t(cs.nullable ? 'patterns.facts.nullable' : 'patterns.facts.notNullable'));
  } else if (facts.angular) {
    const a = facts.angular;
    factChips.push(t('patterns.facts.angular', { version: a.version }));
    factChips.push(t(a.standalone ? 'patterns.facts.standalone' : 'patterns.facts.modules'));
    if (a.version >= 16) factChips.push(t('patterns.facts.signals'));
    factChips.push(
      t('patterns.facts.fileNames', { example: a.suffixes ? 'x.component.ts' : 'x.ts' }),
    );
  }
  if (mainStyle)
    factChips.push(
      mainStyle.indent === 'tab'
        ? t('patterns.facts.tabs')
        : t('patterns.facts.spaces', { count: mainStyle.size }),
    );

  const packages = plan?.generation?.packages ?? [];
  // What the advisor tells the AI about the project (no code, no path).
  const advisorFacts =
    lang === 'csharp'
      ? `C# ${facts.csharp.langVersion}${facts.csharp.nullable ? ', nullable enabled' : ''}${facts.csharp.recordsAllowed ? ', records allowed' : ''}`
      : facts.angular
        ? `TypeScript, Angular ${facts.angular.version}${facts.angular.standalone ? ', standalone components' : ', NgModules'}`
        : 'TypeScript, no Angular';
  const templatesShown = ofLanguage.map((tp) => tp.manifest);
  const titleOf = (id: string) => {
    const found = ofLanguage.find((tp) => tp.manifest.id === id);
    return found ? textIn(found.manifest.title, language) : null;
  };
  // The switch is shown for the templates that write records when they can.
  const usesRecords =
    !!selected && Object.values(selected.files).some((f) => f.includes('records'));
  const listId = `pattern-list-${target.tabId}`;

  return (
    <div className="pattern-form">
      {step === 'configure' && (
        <PatternAdvisor
          templates={templatesShown}
          facts={advisorFacts}
          language={language}
          picked={selected?.manifest.id ?? null}
          onPick={pick}
        />
      )}
      {step === 'configure' ? (
        <div className="pattern-columns">
          <div className="pattern-catalogue">
            <Segmented
              aria-label={t('patterns.language')}
              value={lang}
              options={[
                { value: 'csharp', label: 'C#' },
                { value: 'typescript', label: 'TypeScript' },
              ]}
              onChange={(value) => {
                setLang(value);
                setSelectedId(null);
              }}
            />
            <input
              ref={searchRef}
              className="input"
              type="search"
              value={query}
              placeholder={t('patterns.search')}
              aria-label={t('patterns.search')}
              aria-controls={listId}
              data-autofocus
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  listRef.current?.focus();
                }
              }}
            />
            <div
              ref={listRef}
              id={listId}
              className="pattern-list"
              role="listbox"
              tabIndex={0}
              aria-label={t('patterns.list')}
              aria-activedescendant={selected ? `pattern-${selected.manifest.id}` : undefined}
              onKeyDown={onListKey}
            >
              {!shown.length && <p className="faint pattern-empty">{t('patterns.empty')}</p>}
              {CATEGORIES.map((category) => {
                const inCategory = shown.filter((tp) => tp.manifest.category === category);
                if (!inCategory.length) return null;
                return (
                  <div
                    key={category}
                    role="group"
                    aria-labelledby={`pattern-group-${category}`}
                    className="pattern-group"
                  >
                    <div id={`pattern-group-${category}`} className="pattern-group-title">
                      {t(`patterns.categories.${category}`)}
                    </div>
                    {inCategory.map((tp) => {
                      const id = tp.manifest.id;
                      const off = unavailable(tp, facts, t);
                      const source = sourceLabel(tp);
                      return (
                        <div
                          key={id}
                          id={`pattern-${id}`}
                          data-template={id}
                          role="option"
                          aria-selected={tp === selected}
                          aria-disabled={off ? true : undefined}
                          className={`pattern-option${tp === selected ? ' selected' : ''}${off ? ' off' : ''}`}
                          data-tip={off ?? undefined}
                          onClick={() => setSelectedId(id)}
                          onDoubleClick={() => !off && ready && setStep('preview')}
                        >
                          <span className="pattern-option-title">
                            {textIn(tp.manifest.title, language)}
                          </span>
                          {tp.manifest.framework === 'angular' && (
                            <span className="pattern-badge">{t('patterns.angular')}</span>
                          )}
                          {source && <span className="pattern-badge source">{source}</span>}
                          {suggested.has(id) && (
                            <span
                              className="pattern-badge suggested"
                              aria-label={t('patterns.advisor.suggested')}
                              data-tip={t('patterns.advisor.suggested')}
                            >
                              <Sparkles size={11} aria-hidden />
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {catalogue.problems.length > 0 && (
              <details className="pattern-broken">
                <summary>
                  <AlertTriangle size={13} />{' '}
                  {t('patterns.broken', { count: catalogue.problems.length })}
                </summary>
                <ul>
                  {catalogue.problems.map((p) => (
                    <li key={p.origin}>
                      <code>{p.origin}</code> {p.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          {manifest && plan && (
            <div className="pattern-details">
              <h3 className="pattern-title">{textIn(manifest.title, language)}</h3>
              <p className="pattern-description">{textIn(manifest.description, language)}</p>
              {reason && (
                <p className="pattern-warning" role="alert">
                  <AlertTriangle size={14} /> {reason}
                </p>
              )}
              {manifest.language === 'csharp' &&
                facts.csharp.langVersion < (manifest.requires?.csharp ?? CSHARP_MIN) && (
                  <p className="pattern-warning">
                    <AlertTriangle size={14} />{' '}
                    {t('patterns.oldCsharp', { version: facts.csharp.langVersion })}
                  </p>
                )}
              {plan.generation?.diagram && (
                <PatternDiagram
                  source={plan.generation.diagram}
                  label={t('patterns.diagram', { name: textIn(manifest.title, language) })}
                />
              )}
              <div
                className="pattern-tabs"
                role="tablist"
                aria-label={t('patterns.tabs.label')}
                onKeyDown={onTabKey}
              >
                {(['guide', 'settings'] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`pattern-tab-${id}`}
                    data-tab={id}
                    aria-selected={tab === id}
                    aria-controls={`pattern-panel-${id}`}
                    tabIndex={tab === id ? 0 : -1}
                    className={`pattern-tab${tab === id ? ' selected' : ''}`}
                    onClick={() => setTab(id)}
                  >
                    {t(`patterns.tabs.${id}`)}
                    {/* React tip: `layoutId` slides the same underline from one tab to the other. */}
                    {tab === id && (
                      <motion.span layoutId="pattern-tab-line" className="pattern-tab-line" />
                    )}
                  </button>
                ))}
              </div>
              {tab === 'guide' ? (
                <div
                  role="tabpanel"
                  id="pattern-panel-guide"
                  aria-labelledby="pattern-tab-guide"
                  className="pattern-panel"
                >
                  <PatternGuide
                    manifest={manifest}
                    language={language}
                    titleOf={titleOf}
                    onSelect={(id) => {
                      setQuery('');
                      setSelectedId(id);
                    }}
                  />
                </div>
              ) : (
                <div
                  role="tabpanel"
                  id="pattern-panel-settings"
                  aria-labelledby="pattern-tab-settings"
                  className="pattern-panel"
                >
                  <p className="pattern-where faint">
                    {t('patterns.where', {
                      folder: displayPath(plan.dir) || t('patterns.root'),
                    })}
                  </p>
                  <ul className="pattern-facts" aria-label={t('patterns.facts.title')}>
                    {factChips.map((chip) => (
                      <li key={chip}>{chip}</li>
                    ))}
                  </ul>
                  {packages.length > 0 && (
                    <p className="pattern-packages faint">
                      {t('patterns.packages', { list: packages.map((p) => p.id).join(', ') })}
                    </p>
                  )}
                  <fieldset className="pattern-parameters">
                    <legend>{t('patterns.parameters')}</legend>
                    {visibleParameters(manifest, templateInputs, plan.values).map((p) => {
                      const title = textIn(p.title, language);
                      const problem = plan.problems.find((x) => x.id === p.id)?.problem;
                      const help = problem ? (
                        <span className="pattern-error" role="alert">
                          {t(`patterns.problems.${problem}`)}
                        </span>
                      ) : p.type === 'list' ? (
                        `${textIn(p.description, language)} ${t('patterns.listHelp')}`.trim()
                      ) : (
                        textIn(p.description, language) || undefined
                      );
                      const value = templateInputs[p.id];
                      if (p.type === 'boolean')
                        return (
                          <div key={p.id} className="pattern-switch">
                            <Switch
                              on={value === true}
                              label={title}
                              onChange={(on) => setInput(p.id, on)}
                            />
                            <span aria-hidden>{title}</span>
                          </div>
                        );
                      if (p.type === 'choice') {
                        const options = p.options!.map((o) => ({
                          value: o.value,
                          label: textIn(o.title, language),
                        }));
                        return (
                          <div key={p.id} className="field">
                            <span className="field-label">{title}</span>
                            {options.length <= 3 ? (
                              <Segmented
                                aria-label={title}
                                value={String(value)}
                                options={options}
                                onChange={(v) => setInput(p.id, v)}
                              />
                            ) : (
                              <Select
                                aria-label={title}
                                value={String(value)}
                                options={options}
                                onChange={(v) => setInput(p.id, v)}
                              />
                            )}
                          </div>
                        );
                      }
                      return (
                        <Field key={p.id} label={title} help={help}>
                          <input
                            className="input mono"
                            value={String(value ?? '')}
                            spellCheck={false}
                            aria-invalid={!!problem}
                            onChange={(e) => setInput(p.id, e.target.value)}
                          />
                        </Field>
                      );
                    })}
                    {manifest.language === 'csharp' &&
                      facts.csharp.recordsAllowed &&
                      usesRecords && (
                        <div className="pattern-switch">
                          <Switch
                            on={records}
                            label={t('patterns.facts.records')}
                            onChange={setRecords}
                          />
                          <span aria-hidden>{t('patterns.facts.records')}</span>
                        </div>
                      )}
                    <Field label={t('patterns.folder')} help={t('patterns.folderHelp')}>
                      <input
                        className="input mono"
                        value={plan.subfolder}
                        spellCheck={false}
                        onChange={(e) =>
                          setFolders((all) => ({ ...all, [manifest.id]: e.target.value }))
                        }
                      />
                    </Field>
                  </fieldset>
                </div>
              )}
              {plan.error && (
                <p className="pattern-error" role="alert">
                  {t('patterns.templateError', { message: plan.error })}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <PreviewStep
          files={files}
          locationOf={locationOf}
          existing={existing}
          excluded={excluded}
          expanded={expanded}
          light={light}
          disabled={step === 'creating'}
          onToggle={(path) => setExcluded((x) => toggled(x, path))}
          onExpand={(path) => setExpanded((x) => toggled(x, path))}
        >
          {registration && (
            <section className="pattern-registration" aria-labelledby="pattern-registration">
              <h4 id="pattern-registration">{t('patterns.registration.title')}</h4>
              {sites === null ? (
                <p className="faint" role="status">
                  <Spinner /> {t('patterns.registration.searching')}
                </p>
              ) : !sites.length ? (
                <p className="faint">{t('patterns.registration.none')}</p>
              ) : (
                <>
                  <div className="pattern-registration-row">
                    <label className="rename-file-label pattern-tick">
                      <input
                        type="checkbox"
                        checked={register && !siteDirty}
                        disabled={siteDirty || step === 'creating'}
                        onChange={(e) => setRegister(e.target.checked)}
                      />
                      {t('patterns.registration.tick')}
                    </label>
                    <Select
                      aria-label={t('patterns.registration.tick')}
                      value={String(siteIndex)}
                      options={sites.map((s, i) => ({
                        value: String(i),
                        label: t('patterns.registration.site', {
                          name: s.name,
                          file: displayPath(s.path),
                        }),
                      }))}
                      onChange={(v) => setSiteIndex(Number(v))}
                    />
                  </div>
                  {siteDirty && (
                    <p className="pattern-warning">
                      <AlertTriangle size={14} /> {t('patterns.registration.dirty')}
                    </p>
                  )}
                  {edit && (
                    <ul className={`rename-lines pattern-edit${register ? '' : ' off'}`}>
                      {edit.preview.map((line) => (
                        <li key={`${line.line}-${line.added}`} className="rename-line">
                          <span className="rename-line-number">{line.line}</span>
                          <code className="rename-line-text">
                            {line.added ? <ins>{line.text}</ins> : line.text}
                          </code>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}
          {aiEnabled && need.trim() && (
            <label className="rename-file-label pattern-tick pattern-implement">
              <input
                type="checkbox"
                checked={implement}
                disabled={step === 'creating'}
                onChange={(e) => setImplement(e.target.checked)}
              />
              <Sparkles size={14} aria-hidden /> {t('patterns.advisor.implement')}
            </label>
          )}
        </PreviewStep>
      )}
      <div className="pattern-actions">
        {step !== 'configure' && (
          <button
            type="button"
            className="btn ghost"
            disabled={step === 'creating'}
            onClick={() => setStep('configure')}
          >
            {t('patterns.back')}
          </button>
        )}
        <button type="button" className="btn ghost" onClick={usePatterns.getState().close}>
          {t('common.cancel')}
        </button>
        {step === 'configure' ? (
          <button
            type="button"
            className="btn primary"
            disabled={!ready}
            onClick={() => {
              setExcluded(new Set());
              setExpanded(new Set(files[0] ? [locationOf(files[0].path)] : []));
              setStep('preview');
            }}
          >
            {t('patterns.preview')}
          </button>
        ) : (
          <button
            ref={createRef}
            type="button"
            className="btn primary"
            disabled={!kept.length || step === 'creating'}
            onClick={() => void create()}
          >
            {step === 'creating' && <Spinner />}
            {t('patterns.create', { count: kept.length })}
          </button>
        )}
      </div>
    </div>
  );
}

function toggled(set: ReadonlySet<string>, key: string) {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** The generated files (each can be left out, an existing one is), then the registration. */
function PreviewStep({
  files,
  locationOf,
  existing,
  excluded,
  expanded,
  light,
  disabled,
  onToggle,
  onExpand,
  children,
}: {
  files: { path: string; text: string }[];
  locationOf: (path: string) => string;
  existing: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  light: boolean;
  disabled: boolean;
  onToggle: (location: string) => void;
  onExpand: (location: string) => void;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="pattern-preview">
      <ul className="rename-files pattern-files" aria-label={t('patterns.files')}>
        {files.map((file) => {
          const location = locationOf(file.path);
          const name = file.path.slice(file.path.lastIndexOf('/') + 1);
          const open = expanded.has(location);
          const exists = existing.has(location);
          return (
            <li key={location} className="rename-file">
              <div className="rename-file-row">
                <button
                  type="button"
                  className="icon-btn small"
                  aria-expanded={open}
                  aria-label={t(open ? 'patterns.collapse' : 'patterns.expand')}
                  onClick={() => onExpand(location)}
                >
                  {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                <label className="rename-file-label">
                  <input
                    type="checkbox"
                    checked={!excluded.has(location)}
                    disabled={disabled || exists}
                    onChange={() => onToggle(location)}
                  />
                  <img src={fileIconUrl(fileIconName(name, false), light)} alt="" width={16} />
                  <span className="ellipsis">{displayPath(location)}</span>
                </label>
                {exists && <span className="pattern-badge warn">{t('patterns.exists')}</span>}
              </div>
              {open && <pre className="pattern-code">{file.text}</pre>}
            </li>
          );
        })}
      </ul>
      {children}
    </div>
  );
}
