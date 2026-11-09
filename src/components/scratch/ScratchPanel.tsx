// Scratch panel: the results of the C# scratch (`.csx`) or the SQL query (`.sql`) shown in the
// editor (the last one shown when another document has the focus): what it runs in (a project
// of the solution, its DbContext, a connection string), Run / Stop, and the dumps, console
// output, result sets and errors of the last run. Loaded with `React.lazy` when first shown.
import {
  Braces,
  Database,
  Eraser,
  FileCode2,
  Loader2,
  Play,
  RotateCw,
  Square,
  TerminalSquare,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { describeError, useT } from '../../i18n';
import { editorPort } from '../../lib/ai/editorPort';
import { startupProjects } from '../../lib/debug/launch';
import { toWorkspacePath } from '../../lib/diagnostics';
import { openLocation } from '../../lib/navigation';
import { joinPath } from '../../lib/tasks';
import { useDotnet } from '../../store/dotnet';
import { useEditors } from '../../store/editors';
import { notify } from '../../store/toasts';
import {
  contextOf,
  isScratch,
  newScratch,
  scratchMode,
  useScratch,
  type ScratchEntry,
} from '../../store/scratch';
import { useActiveTab } from '../../store/workspace';
import type { PanelProps } from '../dock/panels';
import { Select } from '../Select';
import { Empty } from '../ui';
import { DumpView, type DumpContext } from './DumpView';
import '../../styles/scratch.css';

/** The scratch shown last in each tab, while another document has the focus. */
const shown = new Map<string, string>();

export default function ScratchPanel(_: PanelProps) {
  const t = useT();
  const tab = useActiveTab();
  const active = useEditors((s) => s.tabs[tab.id]?.active ?? null);
  if (active && isScratch(active)) shown.set(tab.id, active);
  const path = shown.get(tab.id) ?? null;
  const root = tab.workspace?.root;
  if (!root) return <Empty icon={<Braces size={28} />} title={t('scratch.noWorkspace')} />;
  if (!path)
    return (
      <Empty icon={<Braces size={28} />} title={t('scratch.empty')}>
        <p>{t('scratch.emptyHint')}</p>
        <div className="scratch-new">
          <button
            type="button"
            className="btn"
            onClick={() => void newScratch(tab.id, root, 'csharp')}
          >
            <FileCode2 size={14} aria-hidden /> {t('scratch.newCsharp')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void newScratch(tab.id, root, 'sql')}
          >
            <Database size={14} aria-hidden /> {t('scratch.newSql')}
          </button>
        </div>
      </Empty>
    );
  // React tip: `key` gives each document its own view state (scroll, elapsed timer).
  return <ScratchView key={`${tab.id}|${path}`} tabId={tab.id} path={path} root={root} />;
}

function ScratchView({ tabId, path, root }: { tabId: string; path: string; root: string }) {
  const t = useT();
  const mode = scratchMode(path);
  const doc = useScratch((s) => s.docs[`${tabId}|${path}`]);
  const choice = useScratch((s) => s.choice(tabId, path));
  const workspace = useActiveTab().workspace;
  const evaluations = useDotnet((s) => s.tabs[tabId]?.projects);
  const projects = useMemo(
    () =>
      startupProjects(workspace, evaluations).filter(
        (p) => p.kind !== 'legacy-web' && p.kind !== 'web-site',
      ),
    [workspace, evaluations],
  );
  const store = useScratch.getState();
  const status = doc?.status ?? 'idle';
  const busy = status === 'building' || status === 'starting' || status === 'running';
  const info = doc?.info ?? null;
  const context = contextOf(choice, info);
  const end = useRef<HTMLDivElement>(null);

  // The elapsed time of a run, every 100 ms.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!doc?.startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [doc?.startedAt]);

  // The newest output stays in view while a run writes.
  useEffect(() => {
    if (status === 'running') end.current?.scrollIntoView({ block: 'nearest' });
  }, [doc?.entries, status]);

  const run = async () => {
    const port = await editorPort();
    const code = port?.documentText(tabId, path);
    if (code !== undefined) void store.run(tabId, path, code);
  };

  const frames: DumpContext = {
    openFrame(file, line) {
      const project = choice.project ? joinPath(root, choice.project) : root;
      const target = toWorkspacePath(
        root,
        project.replace(/[\\/][^\\/]*$/, ''),
        file,
        workspace?.attached ?? [],
      );
      if (target) openLocation(tabId, target, line, 1);
      else notify.info(t('output.outside', { path: file }));
    },
  };

  const projectOptions = [
    { value: '', label: t('scratch.noProject') },
    ...projects.map((p) => ({ value: p.path, label: p.name })),
  ];
  const contextOptions = [
    { value: '', label: t('scratch.noContext') },
    ...(info?.contexts ?? []).map((c) => ({ value: c.fullName, label: c.name })),
  ];
  const connectionOptions = [
    { value: '', label: t('scratch.contextConnection') },
    ...(info?.connections ?? []).map((name) => ({ value: name, label: name })),
  ];
  const result = doc?.result;

  return (
    <div className="scratch-panel">
      <div className="scratch-toolbar" role="toolbar" aria-label={t('scratch.title')}>
        <span className="scratch-name" title={path}>
          {mode === 'sql' ? (
            <Database size={14} aria-hidden />
          ) : (
            <FileCode2 size={14} aria-hidden />
          )}
          {path.split('/').pop()}
        </span>
        <Select
          className="scratch-project"
          aria-label={t('scratch.project')}
          value={choice.project ?? ''}
          options={projectOptions}
          disabled={busy}
          onChange={(value) => store.setChoice(tabId, path, { project: value || null })}
        />
        {choice.project && (
          <Select
            className="scratch-context"
            aria-label={t('scratch.context')}
            value={context ?? ''}
            options={contextOptions}
            disabled={busy || !info}
            onChange={(value) => store.setChoice(tabId, path, { context: value || null })}
          />
        )}
        {mode === 'sql' && choice.project && (
          <Select
            className="scratch-connection"
            aria-label={t('scratch.connection')}
            value={choice.connection ?? ''}
            options={connectionOptions}
            disabled={busy || !info}
            onChange={(value) => store.setChoice(tabId, path, { connection: value || null })}
          />
        )}
        <span className="grow" />
        {busy ? (
          <button
            type="button"
            className="btn small scratch-stop"
            onClick={() => store.stop(tabId, path)}
          >
            <Square size={13} aria-hidden /> {t('scratch.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="btn small primary scratch-run"
            data-tip={t('scratch.runTip')}
            onClick={() => void run()}
          >
            <Play size={13} aria-hidden /> {t('scratch.run')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('scratch.restart')}
          data-tip={t('scratch.restartTip')}
          disabled={busy}
          onClick={() => void store.restart(tabId, path)}
        >
          <RotateCw size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('scratch.clear')}
          data-tip={t('scratch.clear')}
          disabled={busy || !doc?.entries.length}
          onClick={() => store.clear(tabId, path)}
        >
          <Eraser size={14} />
        </button>
      </div>
      <div className="scratch-status" role="status">
        {busy && <Loader2 size={13} className="spin" aria-hidden />}
        <span>
          {status === 'building'
            ? t('scratch.status.building')
            : status === 'starting'
              ? t('scratch.status.starting')
              : status === 'running'
                ? t('scratch.status.running', {
                    seconds: (((now - (doc?.startedAt ?? now)) / 1000) | 0) + 's',
                  })
                : result?.kind === 'csharp' && result.value.success
                  ? t(result.value.failed ? 'scratch.status.failed' : 'scratch.status.done', {
                      ms: result.value.durationMs ?? 0,
                      compile: result.value.compileMs ?? 0,
                    })
                  : result?.kind === 'csharp'
                    ? t('scratch.status.compileErrors', {
                        count:
                          result.value.diagnostics?.filter((d) => d.severity === 'error').length ??
                          0,
                      })
                    : result?.kind === 'sql'
                      ? t('scratch.status.sql', {
                          sets: result.value.resultSets,
                          ms: result.value.durationMs,
                          database: result.value.database,
                        })
                      : t('scratch.status.idle')}
        </span>
        {info && (
          <span className="faint scratch-runtime">
            {[info.runtime, info.app, info.efVersion && `EF ${info.efVersion}`]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </div>
      <div className="scratch-results" aria-live="polite">
        {doc?.error != null && (
          <p className="scratch-error" role="alert">
            {describeError(doc.error, t)}
          </p>
        )}
        {info?.contextError && choice.project && (
          <p className="scratch-warning">
            {t('scratch.contextError', { error: info.contextError })}
          </p>
        )}
        {result?.kind === 'csharp' && !result.value.success && (
          <ul className="scratch-diagnostics">
            {(result.value.diagnostics ?? []).map((d, i) => (
              <li key={i} className={d.severity}>
                <span className="scratch-diagnostic-place">
                  {d.line ? t('scratch.line', { line: d.line, column: d.column }) : ''}
                </span>{' '}
                <code>{d.id}</code> {d.message}
              </li>
            ))}
          </ul>
        )}
        {(doc?.entries ?? []).map((entry) => (
          <Entry key={entry.id} entry={entry} context={frames} />
        ))}
        {result?.kind === 'sql' && result.value.resultSets === 0 && (
          <p className="faint">
            {t('scratch.recordsAffected', { count: Math.max(0, result.value.recordsAffected) })}
          </p>
        )}
        <div ref={end} />
      </div>
    </div>
  );
}

function Entry({ entry, context }: { entry: ScratchEntry; context: DumpContext }) {
  if (entry.kind === 'console')
    return (
      <pre className={`scratch-console${entry.stderr ? ' stderr' : ''}`}>
        <TerminalSquare size={12} aria-hidden className="scratch-console-icon" />
        {entry.text}
      </pre>
    );
  return (
    <section className="scratch-dump">
      {entry.title && <h4 className="scratch-dump-title">{entry.title}</h4>}
      <DumpView node={entry.node} context={context} />
    </section>
  );
}
