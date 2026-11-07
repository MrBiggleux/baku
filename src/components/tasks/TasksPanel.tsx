// Tasks panel (issue #22): the scripts of every package.json of the active tab's workspace
// (npm, pnpm or yarn, from the lock file), grouped by package, and the custom tasks of the
// workspace, then cargo's and CMake's commands of the Rust and C/C++ projects (ADR 0020). Run,
// stop, restart; the output goes to the task's channel of the Output panel.
import {
  Blocks,
  Boxes,
  FileJson,
  Import,
  ListTodo,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  ScrollText,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { memo, useCallback, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { describeError, useT } from '../../i18n';
import { askConfirm } from '../../lib/confirm';
import { openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { displayPath } from '../../lib/locations';
import type { NativeTask } from '../../lib/nativeTasks';
import { customKey, formatArgs, scriptKey } from '../../lib/tasks';
import type { CustomTask, PackageTasks } from '../../lib/types';
import { useLayout } from '../../store/layout';
import { isActive, useOutput, useRunStatuses, type RunStatus } from '../../store/output';
import { useTabTasks, useTasks } from '../../store/tasks';
import { useActiveTab, useWorkspace } from '../../store/workspace';
import { importVscodeWorkspace, readVscodeFiles } from '../../store/vscodeImport';
import { VSCODE_TASKS } from '../../lib/import/vscodeWorkspace';
import { Empty } from '../ui';
import { TaskDialog } from './TaskDialog';
import '../../styles/output.css';

export function TasksPanel() {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace)
    return (
      <Empty icon={<ListTodo size={28} />} title={t('tasks.noWorkspace')}>
        {null}
      </Empty>
    );
  // React tip: `key` gives each main tab its own panel state (editor dialog).
  return <TabTasksView key={tab.id} tabId={tab.id} />;
}

function TabTasksView({ tabId }: { tabId: string }) {
  const t = useT();
  const tasks = useTabTasks(tabId);
  const statuses = useRunStatuses(tabId);
  // `null`: closed; `'new'`: a new task; otherwise the task edited.
  const [editing, setEditing] = useState<CustomTask | 'new' | null>(null);
  const store = useTasks.getState();

  useEffect(() => {
    void useTasks.getState().load(tabId);
  }, [tabId]);
  // `.vscode/tasks.json` of the workspace: offered to the custom tasks.
  const root = useWorkspace((st) => st.tabs.find((tab) => tab.id === tabId)?.workspace?.root);
  const [vscode, setVscode] = useState(false);
  useEffect(() => {
    let alive = true;
    if (root) void readVscodeFiles(root).then((files) => alive && setVscode(files.tasks !== null));
    return () => {
      alive = false;
    };
  }, [root, tasks.custom]);
  const importButton = vscode && (
    <button
      type="button"
      className="icon-btn small"
      aria-label={t('imports.workspace.button')}
      data-tip={t('imports.workspace.buttonTip', { file: VSCODE_TASKS })}
      onClick={() => void importVscodeWorkspace(tabId, 'tasks')}
    >
      <Import size={14} />
    </button>
  );

  const save = async (task: CustomTask) => {
    const list = tasks.custom.some((c) => c.id === task.id)
      ? tasks.custom.map((c) => (c.id === task.id ? task : c))
      : [...tasks.custom, task];
    if (await store.saveCustom(tabId, list)) setEditing(null);
  };
  // Stable between renders while the list is unchanged (props of the memoised rows).
  const custom = tasks.custom;
  const remove = useCallback(
    async (task: CustomTask) => {
      const ok = await askConfirm({
        title: t('tasks.removeConfirm', { name: task.name }),
        message: t('tasks.removeDetail'),
        confirmLabel: t('tasks.remove'),
        danger: true,
      });
      if (ok)
        await useTasks.getState().saveCustom(
          tabId,
          custom.filter((c) => c.id !== task.id),
        );
    },
    [custom, tabId, t],
  );

  const empty =
    !tasks.loading && !tasks.packages.length && !tasks.custom.length && !tasks.native.length;
  return (
    <div className="tasks-panel">
      <div className="tasks-toolbar">
        {tasks.loading ? (
          <Loader2 size={13} className="spin faint" aria-label={t('tasks.loading')} />
        ) : (
          <span className="tasks-summary">
            {t('tasks.summary', {
              scripts: tasks.packages.reduce((n, p) => n + p.scripts.length, 0),
              custom: tasks.custom.length,
            })}
          </span>
        )}
        <span className="grow" />
        {importButton}
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('tasks.add')}
          data-tip={t('tasks.add')}
          onClick={() => setEditing('new')}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('tasks.refresh')}
          data-tip={t('tasks.refresh')}
          onClick={() => void store.load(tabId, true)}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {tasks.error != null && (
        <p className="output-notice error" role="alert">
          {describeError(tasks.error, t)}
        </p>
      )}
      {tasks.nativeError != null && (
        <p className="output-notice" role="status">
          {describeError(tasks.nativeError, t)}
        </p>
      )}
      {empty ? (
        <Empty icon={<ListTodo size={28} />} title={t('tasks.empty')}>
          <p className="faint">{t('tasks.emptyHint')}</p>
          <button type="button" className="btn small" onClick={() => setEditing('new')}>
            <Plus size={14} />
            {t('tasks.add')}
          </button>
        </Empty>
      ) : (
        <div className="tasks-list" role="list" aria-label={t('dock.panels.tasks')}>
          {tasks.packages.map((pkg) => (
            <section key={pkg.path} role="group" aria-label={pkg.name ?? pkg.path}>
              <div className="tasks-group-head">
                <FileJson size={14} aria-hidden />
                <span>{pkg.name ?? (displayPath(pkg.dir) || pkg.path)}</span>
                <span className="faint ellipsis">{displayPath(pkg.path)}</span>
                <span
                  className="tasks-badge"
                  data-tip={t('tasks.manager', { manager: pkg.manager })}
                >
                  {pkg.manager}
                </span>
              </div>
              {pkg.scripts.map((script) => (
                <TaskRow
                  key={script.name}
                  tabId={tabId}
                  runKey={scriptKey(pkg, script.name)}
                  name={script.name}
                  command={script.command}
                  status={statuses[scriptKey(pkg, script.name)]}
                  pkg={pkg}
                />
              ))}
            </section>
          ))}
          {tasks.native.map((group) => (
            <section key={group.key} role="group" aria-label={group.title}>
              <div className="tasks-group-head">
                {group.kind === 'cargo' ? (
                  <Boxes size={14} aria-hidden />
                ) : (
                  <Blocks size={14} aria-hidden />
                )}
                <span>{group.title}</span>
                <span className="faint ellipsis">{displayPath(group.path)}</span>
                <span className="tasks-badge">{group.kind === 'cargo' ? 'cargo' : 'CMake'}</span>
              </div>
              {group.tasks.map((task) => (
                <TaskRow
                  key={task.key}
                  tabId={tabId}
                  runKey={task.key}
                  name={task.name}
                  command={task.command}
                  status={statuses[task.key]}
                  native={task}
                />
              ))}
            </section>
          ))}
          {tasks.custom.length > 0 && (
            <section role="group" aria-label={t('tasks.custom')}>
              <div className="tasks-group-head">
                <Wrench size={14} aria-hidden />
                <span>{t('tasks.custom')}</span>
                <span className="faint ellipsis">{t('tasks.customHint')}</span>
              </div>
              {tasks.custom.map((task) => (
                <TaskRow
                  key={task.id}
                  tabId={tabId}
                  runKey={customKey(task)}
                  name={task.name}
                  command={[task.command, formatArgs(task.args)].filter(Boolean).join(' ')}
                  status={statuses[customKey(task)]}
                  custom={task}
                  onEdit={setEditing}
                  onRemove={remove}
                />
              ))}
            </section>
          )}
        </div>
      )}
      {editing && (
        <TaskDialog
          task={editing === 'new' ? null : editing}
          tasks={tasks.custom}
          onSave={(task) => void save(task)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

interface TaskRowProps {
  tabId: string;
  runKey: string;
  name: string;
  command: string;
  status: RunStatus | undefined;
  pkg?: PackageTasks;
  custom?: CustomTask;
  /** A cargo or CMake command (a build: its diagnostics go to the Error List). */
  native?: NativeTask;
  onEdit?: (task: CustomTask) => void;
  onRemove?: (task: CustomTask) => void;
}

// React tip: `memo`: a row re-renders only when its own state changes (the statuses of the other
// tasks, or new output lines, leave it alone).
const TaskRow = memo(function TaskRow({
  tabId,
  runKey,
  name,
  command,
  status,
  pkg,
  custom,
  native,
  onEdit,
  onRemove,
}: TaskRowProps) {
  const t = useT();
  const running = isActive(status);
  const run = () => {
    if (pkg) useTasks.getState().runScript(tabId, pkg, name);
    else if (custom) useTasks.getState().runCustom(tabId, custom);
    else if (native) useTasks.getState().runNative(tabId, native);
  };
  const stop = () => useOutput.getState().stop(tabId, runKey);
  const restart = () => void useOutput.getState().restart(tabId, runKey);
  const showOutput = () => {
    useOutput.getState().activate(tabId, runKey);
    useLayout.getState().show('output');
  };

  const menu: MenuItem[] = [
    running
      ? { label: t('tasks.stop'), icon: <Square size={14} />, onClick: stop }
      : { label: t('tasks.run'), icon: <Play size={14} />, onClick: run },
    running && { label: t('tasks.restart'), icon: <RotateCw size={14} />, onClick: restart },
    status && { label: t('tasks.showOutput'), icon: <ScrollText size={14} />, onClick: showOutput },
    custom && '-',
    custom &&
      onEdit && {
        label: t('tasks.edit'),
        icon: <Pencil size={14} />,
        onClick: () => onEdit(custom),
      },
    custom &&
      onRemove && {
        label: t('tasks.remove'),
        icon: <Trash2 size={14} />,
        danger: true,
        onClick: () => onRemove(custom),
      },
  ];

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') (running ? showOutput : run)();
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))
      openMenuFrom(e.currentTarget, menu);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = [
        ...(e.currentTarget.closest('.tasks-list')?.querySelectorAll<HTMLElement>('.task-row') ??
          []),
      ];
      rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    } else return;
    e.preventDefault();
  };

  let state: ReactNode = null;
  if (status)
    state = (
      <span className={`task-state ${status === 'starting' ? 'running' : status}`}>
        {running && <Loader2 size={12} className="spin" aria-hidden />}
        {t(`tasks.state.${status}`)}
      </span>
    );

  return (
    <div
      role="listitem"
      tabIndex={0}
      className="task-row"
      aria-label={name}
      aria-description={command}
      onDoubleClick={running ? showOutput : run}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => openMenu(e, menu)}
    >
      <span
        className={`task-dot ${status === 'starting' ? 'running' : (status ?? '')}`}
        aria-hidden
      />
      <span className="task-name ellipsis">{name}</span>
      <span className="task-command ellipsis" data-tip={command}>
        {command}
      </span>
      {state ?? <span />}
      <span className="task-actions">
        {running ? (
          <>
            <IconButton label={t('tasks.restart')} onClick={restart}>
              <RotateCw size={13} />
            </IconButton>
            <IconButton label={t('tasks.stop')} onClick={stop}>
              <Square size={13} />
            </IconButton>
          </>
        ) : (
          <IconButton label={t('tasks.run')} onClick={run}>
            <Play size={13} />
          </IconButton>
        )}
        {status && (
          <IconButton label={t('tasks.showOutput')} onClick={showOutput}>
            <ScrollText size={13} />
          </IconButton>
        )}
        {custom && onEdit && (
          <IconButton label={t('tasks.edit')} onClick={() => onEdit(custom)}>
            <Pencil size={13} />
          </IconButton>
        )}
      </span>
    </div>
  );
});

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-btn small"
      aria-label={label}
      data-tip={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
