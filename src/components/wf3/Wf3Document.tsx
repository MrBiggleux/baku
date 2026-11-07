// Workflow view (ADR 0020, WF-M1, decision W9): a WF3 workflow opened as a document. Its header
// (kind, source files, complexity, recommended target and why), its activity tree (a keyboard
// tree: arrows, Home / End, Enter goes to the source) with the properties of the selected
// activity, then its data, rules, declarative conditions, custom activities and the items the
// conversion cannot do alone (decision W8). The diagram comes with the kit's canvas (ADR 0018).
// Loaded with `React.lazy`.
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleCheck,
  FileCode2,
  Info,
  Loader2,
  Wand2,
  Workflow,
} from 'lucide-react';
import {
  lazy,
  memo,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useT } from '../../i18n';
import { openLocation } from '../../lib/navigation';
import { parseWf3Document, toLocation } from '../../lib/wf3/documents';
import { isWf3Report } from '../../lib/wf3/report';
import {
  activityAt,
  activityRows,
  activitySummary,
  parentKeys,
  sortedFindings,
  type ActivityRow,
} from '../../lib/wf3/tree';
import type { Wf3Activity, Wf3CustomActivity, Wf3Finding, Wf3Workflow } from '../../lib/wf3/types';
import { useSettings } from '../../store/settings';
import { useWf3 } from '../../store/wf3';
import { useWorkspace } from '../../store/workspace';
import { withCode } from '../templates/withCode';
import { Empty } from '../ui';
import { ComplexityMeter } from './parts';
import '../../styles/wf3.css';

const EMPTY: ReadonlySet<string> = new Set();

const Wf3Report = lazy(() => import('./Wf3Report'));

export default function Wf3Document({ tabId, path }: { tabId: string; path: string }) {
  // The migration report of the solution is a `wf3:` document too (WF-M4).
  if (isWf3Report(path))
    return (
      <Suspense fallback={null}>
        <Wf3Report tabId={tabId} />
      </Suspense>
    );
  return <WorkflowDocument tabId={tabId} path={path} />;
}

function WorkflowDocument({ tabId, path }: { tabId: string; path: string }) {
  const t = useT();
  const doc = parseWf3Document(path);
  const read = useWf3((s) => (doc ? s.tabs[tabId]?.[doc.project] : undefined));
  const root = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? '');
  useEffect(() => {
    if (doc && !read) void useWf3.getState().read(tabId, doc.project);
  }, [doc, read, tabId]);
  if (!doc) return null;
  const workflow = read?.result?.workflows.find((w) => w.fullName === doc.fullName);
  if (!workflow)
    return read?.status === 'reading' || !read ? (
      <p className="faint wf3-status wf3-doc-wait" role="status">
        <Loader2 size={14} className="spin" /> {t('wf3.reading')}
      </p>
    ) : (
      <Empty icon={<Workflow size={28} />} title={t('wf3.view.notRead')} />
    );
  const custom = (read?.result?.customActivities ?? []).filter((c) =>
    usesType(workflow.root, c.fullName),
  );
  return (
    <WorkflowView
      tabId={tabId}
      project={doc.project}
      root={root}
      workflow={workflow}
      custom={custom}
      reading={read?.status === 'reading'}
    />
  );
}

/** Whether the tree uses a type (its full name, or its short name). */
function usesType(activity: Wf3Activity, fullName: string): boolean {
  const short = fullName.slice(fullName.lastIndexOf('.') + 1);
  return (
    activity.fullType === fullName ||
    activity.type === short ||
    activity.children.some((c) => usesType(c, fullName))
  );
}

function WorkflowView({
  tabId,
  project,
  root,
  workflow,
  custom,
  reading,
}: {
  tabId: string;
  project: string;
  root: string;
  workflow: Wf3Workflow;
  custom: Wf3CustomActivity[];
  reading: boolean;
}) {
  const t = useT();
  const [folded, setFolded] = useState<ReadonlySet<string>>(EMPTY);
  const [selected, setSelected] = useState(workflow.root.name);
  const treeRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => activityRows(workflow, folded), [workflow, folded]);
  const current = activityAt(workflow, selected) ?? workflow.root;
  const findings = useMemo(() => sortedFindings(workflow.findings), [workflow]);

  const open = (file: string, line = 1, column = 1) =>
    openLocation(tabId, toLocation(root, file), line, column);
  const goTo = (activity: Wf3Activity) => {
    const at = activity.location;
    if (at) open(at.file, at.line, at.column ?? 1);
  };
  const toggle = (key: string, expand?: boolean) =>
    setFolded((f) => {
      const next = new Set(f);
      if (expand ?? next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Keyboard of the tree: ↑ ↓ Home End move, ← folds (or goes to the parent), → unfolds (or goes
  // to the first child), Enter goes to the source.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = rows.findIndex((r) => r.key === selected);
    const row = rows[index];
    if (!row) return;
    let next = -1;
    switch (e.key) {
      case 'ArrowDown':
        next = Math.min(rows.length - 1, index + 1);
        break;
      case 'ArrowUp':
        next = Math.max(0, index - 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = rows.length - 1;
        break;
      case 'ArrowLeft':
        if (row.hasChildren && row.expanded) toggle(row.key, false);
        else next = rows.findIndex((r) => r.key === row.key.slice(0, row.key.lastIndexOf('/')));
        break;
      case 'ArrowRight':
        if (row.hasChildren && !row.expanded) toggle(row.key, true);
        else if (row.hasChildren) next = index + 1;
        break;
      case 'Enter':
        goTo(row.activity);
        break;
      default:
        return;
    }
    e.preventDefault();
    if (next >= 0 && rows[next]) {
      setSelected(rows[next].key);
      treeRef.current
        ?.querySelector(`[data-key="${CSS.escape(rows[next].key)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    }
  };

  const treeId = `wf3-tree-${tabId}`;
  const fileName = (file: string) => file.replace(/\\/g, '/').split('/').pop() ?? file;

  return (
    <div className="wf3-doc">
      <header className="wf3-doc-head">
        <div className="wf3-doc-title">
          <Workflow size={18} aria-hidden />
          <h2>{workflow.name}</h2>
          <span className="wf3-chip">{t(`wf3.kinds.${workflow.kind}`)}</span>
          <span className="wf3-chip subtle">{t(`wf3.sources.${workflow.source}`)}</span>
          <span className="faint">
            {t('wf3.view.activityCount', { count: workflow.activityCount })}
          </span>
          {reading && <Loader2 size={14} className="spin" aria-label={t('wf3.reading')} />}
          <span className="wf3-spacer" />
          {workflow.kind !== 'activity' && (
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                useWf3.getState().openConvert({ tabId, project, workflows: [workflow.fullName] })
              }
            >
              <Wand2 size={14} aria-hidden /> {t('wf3.convert.action')}
            </button>
          )}
        </div>
        <p className="faint wf3-doc-fullname">{workflow.fullName}</p>
        <div className="wf3-doc-files">
          {[workflow.file, workflow.codeFile, workflow.rulesFile]
            .filter((f): f is string => !!f)
            .map((file) => (
              <button
                key={file}
                type="button"
                className="wf3-file"
                aria-label={t('wf3.view.openFile', { file: fileName(file) })}
                onClick={() => open(file)}
              >
                <FileCode2 size={13} aria-hidden /> {fileName(file)}
              </button>
            ))}
        </div>
        <div className={`wf3-recommend ${workflow.recommended}`}>
          <div className="wf3-recommend-head">
            <span className={`wf3-target ${workflow.recommended}`}>
              {t('wf3.recommended', { target: t(`wf3.targets.${workflow.recommended}`) })}
            </span>
            <ComplexityMeter value={workflow.complexity} />
          </div>
          {workflow.recommendedBecause.length > 0 && (
            <p className="wf3-recommend-why">
              <span className="faint">{t('wf3.view.why')} </span>
              {workflow.recommendedBecause.map((code, i) => (
                <span key={code}>
                  {i > 0 && ' · '}
                  {withCode(t(`wf3.because.${code as 'simple'}`))}
                </span>
              ))}
            </p>
          )}
        </div>
        <Converted tabId={tabId} root={root} project={project} workflow={workflow} />
      </header>

      <div className="wf3-doc-main">
        <section className="wf3-doc-tree" aria-labelledby={`${treeId}-title`}>
          <div className="wf3-section-head">
            <h3 id={`${treeId}-title`}>{t('wf3.view.activities')}</h3>
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('wf3.view.expandAll')}
              data-tip={t('wf3.view.expandAll')}
              onClick={() => setFolded(EMPTY)}
            >
              <ChevronsUpDown size={14} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('wf3.view.collapseAll')}
              data-tip={t('wf3.view.collapseAll')}
              onClick={() => setFolded(new Set(parentKeys(workflow).slice(1)))}
            >
              <ChevronsDownUp size={14} />
            </button>
          </div>
          <div
            ref={treeRef}
            id={treeId}
            className="wf3-tree"
            role="tree"
            tabIndex={0}
            aria-label={t('wf3.view.tree', { name: workflow.name })}
            aria-activedescendant={`${treeId}-${selected}`}
            onKeyDown={onKey}
          >
            {rows.map((row) => (
              <TreeRow
                key={row.key}
                id={`${treeId}-${row.key}`}
                row={row}
                selected={row.key === selected}
                onSelect={setSelected}
                onToggle={toggle}
                onOpen={goTo}
              />
            ))}
          </div>
        </section>

        <section className="wf3-doc-properties" aria-labelledby={`${treeId}-props`}>
          <div className="wf3-section-head">
            <h3 id={`${treeId}-props`}>
              {t('wf3.view.properties')} · <span className="wf3-mono">{current.name}</span>
            </h3>
            {current.location && (
              <button type="button" className="btn ghost small" onClick={() => goTo(current)}>
                {t('wf3.view.goToSource')}
              </button>
            )}
          </div>
          <p className="faint wf3-mono">{current.fullType ?? current.type}</p>
          {current.properties.length ? (
            <table className="wf3-props">
              <tbody>
                {current.properties.map((p) => (
                  <tr key={p.name}>
                    <th scope="row">{p.name}</th>
                    <td className="wf3-mono">{p.value}</td>
                    <td className="faint">{t(`wf3.propertyKinds.${p.kind}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="faint">{t('wf3.view.noProperties')}</p>
          )}
          <FindingList findings={findings.filter((f) => f.activity === current.name)} />
        </section>
      </div>

      <section className="wf3-doc-section" aria-labelledby={`${treeId}-findings`}>
        <h3 id={`${treeId}-findings`}>{t('wf3.view.findings')}</h3>
        {findings.length ? (
          <FindingList findings={findings} withActivity />
        ) : (
          <p className="wf3-ok">
            <CircleCheck size={14} aria-hidden /> {t('wf3.view.noFindings')}
          </p>
        )}
      </section>

      <section className="wf3-doc-section" aria-labelledby={`${treeId}-data`}>
        <h3 id={`${treeId}-data`}>{t('wf3.view.data')}</h3>
        {workflow.fields.length ? (
          <ul className="wf3-fields">
            {workflow.fields.map((f) => (
              <li key={f.name}>
                <code>
                  {f.type} {f.name}
                </code>
                {f.dependencyProperty && (
                  <span className="wf3-chip subtle">{t('wf3.view.dependencyProperty')}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="faint">{t('wf3.view.noData')}</p>
        )}
      </section>

      {workflow.ruleSets.length > 0 && (
        <section className="wf3-doc-section" aria-labelledby={`${treeId}-rules`}>
          <h3 id={`${treeId}-rules`}>{t('wf3.view.rules')}</h3>
          {workflow.ruleSets.map((set) => (
            <div key={set.name} className="wf3-ruleset">
              <h4>
                <span className="wf3-mono">{set.name}</span>{' '}
                <span className={`wf3-chip${set.chaining === 'full' ? ' warn' : ' subtle'}`}>
                  {t(`wf3.chaining.${set.chaining}`)}
                </span>
              </h4>
              <ol className="wf3-rules">
                {set.rules.map((rule) => (
                  <li key={rule.name} className={rule.active ? undefined : 'inactive'}>
                    <div className="wf3-rule-head">
                      <strong>{rule.name}</strong>
                      <span className="faint">
                        {t('wf3.rule.priority', { value: rule.priority })}
                      </span>
                      {!rule.active && (
                        <span className="wf3-chip subtle">{t('wf3.rule.inactive')}</span>
                      )}
                      {rule.reevaluation === 'never' && (
                        <span className="faint">{t('wf3.rule.reevaluationNever')}</span>
                      )}
                    </div>
                    <pre className="wf3-code">
                      <span className="wf3-kw">if</span> ({rule.condition})
                      {rule.then.map((s, i) => (
                        <span key={`t${i}`}>{`\n    ${s}`}</span>
                      ))}
                      {rule.else.length > 0 && (
                        <>
                          {'\n'}
                          <span className="wf3-kw">else</span>
                          {rule.else.map((s, i) => (
                            <span key={`e${i}`}>{`\n    ${s}`}</span>
                          ))}
                        </>
                      )}
                    </pre>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>
      )}

      {workflow.conditions.length > 0 && (
        <section className="wf3-doc-section" aria-labelledby={`${treeId}-conditions`}>
          <h3 id={`${treeId}-conditions`}>{t('wf3.view.conditions')}</h3>
          <dl className="wf3-conditions">
            {workflow.conditions.map((c) => (
              <div key={c.name}>
                <dt className="wf3-mono">{c.name}</dt>
                <dd>
                  <code>{c.expression}</code>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {custom.length > 0 && (
        <section className="wf3-doc-section" aria-labelledby={`${treeId}-custom`}>
          <h3 id={`${treeId}-custom`}>{t('wf3.view.customActivities')}</h3>
          <ul className="wf3-custom">
            {custom.map((c) => (
              <li key={c.fullName}>
                {c.file ? (
                  <button type="button" className="wf3-file" onClick={() => open(c.file!)}>
                    <FileCode2 size={13} aria-hidden /> {c.fullName}
                  </button>
                ) : (
                  <span className="wf3-mono">{c.fullName}</span>
                )}
                <span className="faint"> : {c.baseType}</span>
                {c.assembly && (
                  <span className="faint">
                    {' '}
                    · {t('wf3.view.fromAssembly', { assembly: c.assembly })}
                  </span>
                )}
                {c.overridesExecute && (
                  <span className="wf3-chip warn">{withCode(t('wf3.view.overridesExecute'))}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// React tip: `memo` with stable callbacks (setState and the toggle are stable enough here: the
// row only re-renders when its own props change).
const TreeRow = memo(function TreeRow({
  id,
  row,
  selected,
  onSelect,
  onToggle,
  onOpen,
}: {
  id: string;
  row: ActivityRow;
  selected: boolean;
  onSelect(key: string): void;
  onToggle(key: string): void;
  onOpen(activity: Wf3Activity): void;
}) {
  const { activity } = row;
  const summary = activitySummary(activity);
  const warning = row.findings.some((f) => f.severity === 'warning');
  return (
    <div
      id={id}
      data-key={row.key}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-expanded={row.hasChildren ? row.expanded : undefined}
      className={`wf3-tree-row kind-${activity.kind}${selected ? ' selected' : ''}`}
      style={{ paddingLeft: 6 + row.depth * 16 }}
      onClick={() => onSelect(row.key)}
      onDoubleClick={() => onOpen(activity)}
    >
      <span
        className="wf3-twisty"
        aria-hidden
        onClick={(e) => {
          e.stopPropagation();
          if (row.hasChildren) onToggle(row.key);
        }}
      >
        {row.hasChildren && (row.expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
      </span>
      <span className="wf3-kind-dot" aria-hidden />
      <span className="wf3-tree-name">{activity.name}</span>
      <span className="faint wf3-tree-type">{activity.type}</span>
      {summary && <span className="wf3-tree-summary wf3-mono">{summary}</span>}
      {row.findings.length > 0 &&
        (warning ? (
          <AlertTriangle size={12} className="wf3-warn-icon" aria-hidden />
        ) : (
          <Info size={12} className="faint" aria-hidden />
        ))}
    </div>
  );
});

function FindingList({
  findings,
  withActivity,
}: {
  findings: Wf3Finding[];
  withActivity?: boolean;
}) {
  const t = useT();
  if (!findings.length) return null;
  return (
    <ul className="wf3-findings">
      {findings.map((f, i) => (
        <li key={`${f.code}-${f.activity ?? ''}-${i}`} className={f.severity}>
          {f.severity === 'warning' ? (
            <AlertTriangle size={13} aria-label={t('wf3.severity.warning')} />
          ) : (
            <Info size={13} aria-label={t('wf3.severity.info')} />
          )}
          <span>
            {withActivity && f.activity && (
              <span className="wf3-mono wf3-finding-activity">{f.activity}</span>
            )}
            {withCode(t(`wf3.findings.${f.code}`, { detail: f.detail ?? '' }))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The conversion of a workflow, from the record of the workspace (`.baku/wf3/migration.json`):
 * when and where, its report, and the steps left when it was converted in this session.
 */
function Converted({
  tabId,
  root,
  project,
  workflow,
}: {
  tabId: string;
  root: string;
  project: string;
  workflow: Wf3Workflow;
}) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const record = useWf3((s) => s.records[tabId]);
  const applied = useWf3((s) => s.applied[tabId]?.[workflow.fullName]);
  useEffect(() => {
    if (record === undefined) void useWf3.getState().loadRecord(tabId);
  }, [record, tabId]);
  const entry = record?.conversions.find(
    (c) => c.project === project && c.workflow === workflow.fullName,
  );
  if (!entry) return null;
  const dir = entry.output.replace(/\/[^/]*$/, '');
  const todos = applied?.conversion.workflows.find((w) => w.fullName === workflow.fullName)?.todos;
  const open = (path: string, line = 1) => openLocation(tabId, path, line, 1);
  return (
    <div className="wf3-converted" role="status">
      <p>
        <CircleCheck size={14} aria-hidden />{' '}
        {t('wf3.convert.converted', {
          date: new Date(entry.convertedAt).toLocaleString(language),
          output: entry.output,
        })}
      </p>
      <div className="wf3-doc-files">
        {entry.files[0] && (
          <button type="button" className="wf3-file" onClick={() => open(entry.files[0])}>
            <FileCode2 size={13} aria-hidden /> {t('wf3.convert.openProject')}
          </button>
        )}
        <button type="button" className="wf3-file" onClick={() => open(`${dir}/MIGRATION.md`)}>
          <FileCode2 size={13} aria-hidden /> {t('wf3.convert.openReport')}
        </button>
      </div>
      {!!todos?.length && (
        <details className="wf3-converted-todos">
          <summary>
            {t('wf3.convert.todosTitle')} ({todos.length})
          </summary>
          <ul className="wf3-findings">
            {todos.map((todo, i) => (
              <li key={`${todo.file}-${todo.line}-${i}`} className="warning">
                <AlertTriangle size={13} aria-hidden />
                <span>
                  <button
                    type="button"
                    className="link-btn wf3-mono"
                    onClick={() => open(toLocation(root, todo.file), todo.line)}
                  >
                    {`${todo.file.replace(/^.*[\\/]/, '')}:${todo.line}`}
                  </button>{' '}
                  {withCode(
                    t(`wf3.todos.${todo.code}` as 'wf3.todos.host', { detail: todo.detail ?? '' }),
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
