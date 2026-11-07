// WF3 panel (ADR 0020, WF-M1): the Windows Workflow Foundation 3 projects of the solution, as the
// compile check's plan found them, and their workflows read statically by `Baku.Wf3`: kind,
// source, complexity, recommended target and the number of items to handle. A workflow opens as
// a document. Arrows move between the rows. Loaded with `React.lazy`.
import {
  AlertTriangle,
  ClipboardList,
  FileCode2,
  Loader2,
  RefreshCw,
  Wand2,
  Workflow,
} from 'lucide-react';
import { memo, useEffect, useMemo, type KeyboardEvent } from 'react';
import { describeError } from '../../i18n/errors';
import { useT } from '../../i18n';
import type { Wf3Workflow } from '../../lib/wf3/types';
import { useCompileCheck } from '../../store/compileCheck';
import { projectLocation, useWf3, wf3Projects } from '../../store/wf3';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import { ComplexityMeter } from './parts';
import '../../styles/wf3.css';

export default function Wf3Panel() {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace) return <Empty icon={<Workflow size={28} />} title={t('wf3.noWorkspace')} />;
  // React tip: `key` gives each main tab its own panel state.
  return <TabWf3 key={tab.id} tabId={tab.id} />;
}

function TabWf3({ tabId }: { tabId: string }) {
  const t = useT();
  // The plan changes when the workspace is opened or built again: the projects follow it.
  const check = useCompileCheck((s) => s.tabs[tabId]);
  const projects = useMemo(
    () => (check ? wf3Projects(tabId) : []),
    // `wf3Projects` reads the same store: `check` is its version.
    [check, tabId],
  );
  const reads = useWf3((s) => s.tabs[tabId]);
  const reading = Object.values(reads ?? {}).some((r) => r.status === 'reading');

  useEffect(() => {
    if (projects.length) void useWf3.getState().readAll(tabId);
  }, [projects, tabId]);

  if (!projects.length)
    return (
      <Empty icon={<Workflow size={28} />} title={t('wf3.noProjects')}>
        <p className="faint">{t('wf3.noProjectsHint')}</p>
      </Empty>
    );

  // Arrows move the focus between the rows (each is a button).
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.wf3-row')];
    const index = rows.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? rows.length - 1
          : Math.max(0, Math.min(rows.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
    e.preventDefault();
    rows[next]?.focus();
  };

  return (
    <div className="wf3-panel">
      <div className="wf3-toolbar">
        <span className="wf3-toolbar-title">{t('wf3.projects')}</span>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('wf3.hosts.open')}
          data-tip={t('wf3.hosts.open')}
          onClick={() => useWf3.getState().openReport(tabId)}
        >
          <ClipboardList size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('wf3.refresh')}
          data-tip={t('wf3.refresh')}
          disabled={reading}
          onClick={() => void useWf3.getState().readAll(tabId, true)}
        >
          {reading ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
        </button>
      </div>
      <div className="wf3-projects" onKeyDown={onKey}>
        {projects.map((project) => {
          const location = projectLocation(tabId, project);
          const read = reads?.[location];
          const counts = project.wf3!;
          return (
            <section key={location} className="wf3-project" aria-label={project.name}>
              <header className="wf3-project-head">
                <FileCode2 size={14} aria-hidden />
                <span className="wf3-project-name">{project.name}</span>
                <span className="faint wf3-project-counts">{t('wf3.counts', { ...counts })}</span>
                {!!read?.result?.workflows.length && (
                  <button
                    type="button"
                    className="icon-btn small wf3-project-convert"
                    aria-label={t('wf3.convert.actionProject')}
                    data-tip={t('wf3.convert.actionProject')}
                    onClick={() =>
                      useWf3.getState().openConvert({
                        tabId,
                        project: location,
                        workflows: read
                          .result!.workflows.filter((w) => w.kind !== 'activity')
                          .map((w) => w.fullName),
                      })
                    }
                  >
                    <Wand2 size={14} />
                  </button>
                )}
              </header>
              {read?.status === 'reading' && !read.result && (
                <p className="faint wf3-status" role="status">
                  <Loader2 size={13} className="spin" /> {t('wf3.reading')}
                </p>
              )}
              {read?.status === 'failed' && (
                <p className="wf3-error" role="alert">
                  <AlertTriangle size={13} /> {t('wf3.readFailed')}{' '}
                  <span className="faint">{describeError(read.error, t)}</span>
                </p>
              )}
              {read?.result && !read.result.workflows.length && (
                <p className="faint wf3-status">{t('wf3.noWorkflow')}</p>
              )}
              {read?.result && read.result.problems.length > 0 && (
                <p
                  className="faint wf3-status"
                  data-tip={read.result.problems.map((p) => `${p.file}: ${p.message}`).join('\n')}
                >
                  <AlertTriangle size={13} />{' '}
                  {t('wf3.problems', { count: read.result.problems.length })}
                </p>
              )}
              <ul className="wf3-workflows">
                {read?.result?.workflows.map((workflow) => (
                  <li key={workflow.fullName}>
                    <WorkflowRow tabId={tabId} project={location} workflow={workflow} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// React tip: `memo` with stable props: a read of another project does not render this row.
const WorkflowRow = memo(function WorkflowRow({
  tabId,
  project,
  workflow,
}: {
  tabId: string;
  project: string;
  workflow: Wf3Workflow;
}) {
  const t = useT();
  const warnings = workflow.findings.filter((f) => f.severity === 'warning').length;
  return (
    <button
      type="button"
      className="wf3-row"
      aria-label={`${workflow.name}, ${t(`wf3.kinds.${workflow.kind}`)}, ${t('wf3.complexity', { value: workflow.complexity })}, ${t('wf3.recommended', { target: t(`wf3.targets.${workflow.recommended}`) })}`}
      onClick={() => useWf3.getState().openWorkflow(tabId, project, workflow.fullName)}
    >
      <span className="wf3-row-main">
        <span className="wf3-row-name">{workflow.name}</span>
        <span className="wf3-chip">{t(`wf3.kinds.${workflow.kind}`)}</span>
        <span className="wf3-chip subtle">{t(`wf3.sources.${workflow.source}`)}</span>
      </span>
      <span className="wf3-row-meta">
        <ComplexityMeter value={workflow.complexity} />
        <span className={`wf3-target ${workflow.recommended}`}>
          {t(`wf3.targets.${workflow.recommended}`)}
        </span>
        {warnings > 0 && (
          <span className="wf3-warnings" data-tip={t('wf3.findingsCount', { count: warnings })}>
            <AlertTriangle size={12} aria-hidden /> {warnings}
          </span>
        )}
      </span>
    </button>
  );
});
