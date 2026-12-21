// Title bar, next to the startup project (issue #73): the target framework of a multi-targeted
// startup project, a split "Build" button (the startup project; its menu builds, rebuilds or
// cleans the project or the solution), "Run without debugging" with its stop button, and the
// "Just My Code" toggle. Keys follow the keymap preset (Ctrl+F5 / Ctrl+Shift+B in Visual
// Studio's, Shift+F10 / Ctrl+F9 in Rider's).
import {
  Activity,
  Brush,
  ChevronDown,
  CirclePlay,
  Hammer,
  ListVideo,
  Loader2,
  Play,
  RotateCw,
  Square,
  UserCheck,
  X,
} from 'lucide-react';
import { useT } from '../../i18n';
import { openMenuBelow, type MenuItem } from '../../lib/contextMenu';
import { frameworkOf, frameworksOf, type StartupProject } from '../../lib/debug/launch';
import { withShortcut } from '../../lib/shortcuts';
import type { BuildAction, Workspace } from '../../lib/types';
import { isBuildable, useBuild, useTabBuild } from '../../store/build';
import { useDebug, useDebugChoice } from '../../store/debug';
import { useDotnet } from '../../store/dotnet';
import { useRun, useRuns } from '../../store/run';
import { useSettings } from '../../store/settings';
import { Select } from '../Select';

const BUILD_ICONS: Record<BuildAction, typeof Hammer> = {
  build: Hammer,
  rebuild: RotateCw,
  clean: Brush,
};

/** Framework of a multi-targeted startup project (shown only then). */
export function FrameworkSelect({
  tabId,
  workspace,
  startup,
}: {
  tabId: string;
  workspace: Workspace;
  startup: StartupProject | null;
}) {
  const t = useT();
  const choice = useDebugChoice(workspace.path);
  const evaluation = useDotnet((s) =>
    startup ? s.tabs[tabId]?.projects[startup.path] : undefined,
  );
  const frameworks = frameworksOf(evaluation);
  const value = frameworkOf(evaluation, choice.framework);
  if (!frameworks.length || !value) return null;
  return (
    <Select
      className="debug-framework"
      aria-label={t('debug.framework')}
      title={t('debug.framework')}
      value={value}
      options={frameworks.map((f) => ({ value: f, label: f }))}
      onChange={(framework) => useDebug.getState().setChoice(workspace.path, { framework })}
    />
  );
}

/** Split button: builds the startup project (or the solution); the menu has the rest. */
export function BuildButton({
  tabId,
  workspace,
  startup,
}: {
  tabId: string;
  workspace: Workspace;
  startup: StartupProject | null;
}) {
  const t = useT();
  const running = useTabBuild(tabId).running;
  const choice = useDebugChoice(workspace.path);
  const evaluation = useDotnet((s) =>
    startup ? s.tabs[tabId]?.projects[startup.path] : undefined,
  );
  if (!isBuildable(workspace)) return null;
  const framework = frameworkOf(evaluation, choice.framework);
  const build = (action: BuildAction, project?: string) =>
    void useBuild
      .getState()
      .build(tabId, action, project, project && framework ? { framework } : undefined);
  const main = startup
    ? t('debug.buildButton.project', { name: startup.name })
    : t('build.solution.build');
  const menu = (): MenuItem[] => [
    ...(startup
      ? [
          `#${startup.name}` as const,
          ...(['build', 'rebuild', 'clean'] as const).map((action): MenuItem => {
            const Icon = BUILD_ICONS[action];
            return {
              label: t(`build.project.${action}`),
              icon: <Icon size={14} />,
              onClick: () => build(action, startup.path),
            };
          }),
          `#${t('debug.buildButton.solution')}` as const,
        ]
      : []),
    ...(['build', 'rebuild', 'clean'] as const).map((action): MenuItem => {
      const Icon = BUILD_ICONS[action];
      return {
        label: t(`build.solution.${action}`),
        icon: <Icon size={14} />,
        shortcut: action === 'build' ? 'build' : undefined,
        onClick: () => build(action),
      };
    }),
    running && '-',
    running && {
      label: t('build.cancel'),
      icon: <X size={14} />,
      onClick: () => useBuild.getState().cancel(tabId),
    },
  ];
  return (
    <span className="split-btn debug-build">
      <button
        type="button"
        className="icon-btn"
        aria-label={running ? t('build.cancel') : main}
        data-tip={running ? t('build.cancel') : startup ? main : withShortcut(main, 'build', t)}
        onClick={() =>
          running ? useBuild.getState().cancel(tabId) : build('build', startup?.path)
        }
      >
        {running ? <Loader2 size={15} className="spin" /> : <Hammer size={15} />}
      </button>
      <button
        type="button"
        className="icon-btn split-btn-arrow"
        aria-label={t('debug.buildButton.more')}
        aria-haspopup="menu"
        data-tip={t('debug.buildButton.more')}
        onClick={(e) => openMenuBelow(e.currentTarget, menu(), e.detail === 0)}
      >
        <ChevronDown size={14} />
      </button>
    </span>
  );
}

/** The profiler's store, loaded with its panel (off the start-up path). */
const profiler = () => import('../../store/profiler').then((m) => m.useProfiler.getState());

/**
 * Split button: "Start debugging"; its menu starts with the profiler following the program,
 * or without debugging (with or without the profiler).
 */
export function StartButton({ tabId, disabled }: { tabId: string; disabled: boolean }) {
  const t = useT();
  const label = t('debug.start');
  const menu = (): MenuItem[] => [
    {
      label,
      icon: <Play size={14} />,
      shortcut: 'debugStart',
      onClick: () => void useDebug.getState().start(tabId),
    },
    {
      label: t('debug.startMenu.debugProfiler'),
      icon: <Activity size={14} />,
      onClick: () => void profiler().then((p) => p.profileDebug(tabId)),
    },
    '-',
    {
      label: t('debug.run.start'),
      icon: <CirclePlay size={14} />,
      shortcut: 'runWithoutDebugging',
      onClick: () => void useRun.getState().run(tabId),
    },
    {
      label: t('debug.startMenu.runProfiler'),
      icon: <Activity size={14} />,
      onClick: () => void profiler().then((p) => p.profileRun(tabId)),
    },
    '-',
    {
      // The startup project once per argument set, one after the other (store/run.ts).
      label: t('debug.args.runAll'),
      icon: <ListVideo size={14} />,
      onClick: () => void useRun.getState().runSets(tabId),
    },
  ];
  return (
    <span className="split-btn debug-start-split">
      <button
        type="button"
        className="icon-btn debug-start"
        aria-label={label}
        data-tip={withShortcut(label, 'debugStart', t)}
        disabled={disabled}
        onClick={() => void useDebug.getState().start(tabId)}
      >
        <Play size={15} />
      </button>
      <button
        type="button"
        className="icon-btn split-btn-arrow"
        aria-label={t('debug.startMenu.more')}
        aria-haspopup="menu"
        data-tip={t('debug.startMenu.more')}
        disabled={disabled}
        onClick={(e) => openMenuBelow(e.currentTarget, menu(), e.detail === 0)}
      >
        <ChevronDown size={14} />
      </button>
    </span>
  );
}

/** While debugging: the profiler follows the program (its process, once the debugger knows it). */
export function ProfileSessionButton({ pid }: { pid: number | null }) {
  const t = useT();
  if (pid === null) return null;
  const label = t('debug.startMenu.followProfiler');
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      data-tip={`${label} (${pid})`}
      onClick={() => void profiler().then((p) => p.follow(pid))}
    >
      <Activity size={15} />
    </button>
  );
}

/** "Run without debugging", and the stop of what runs. */
export function RunButtons({ tabId }: { tabId: string }) {
  const t = useT();
  const runs = useRuns(tabId);
  const building = runs.some((r) => r.status === 'building');
  return (
    <>
      <button
        type="button"
        className="icon-btn debug-run"
        aria-label={t('debug.run.start')}
        data-tip={withShortcut(t('debug.run.start'), 'runWithoutDebugging', t)}
        disabled={building}
        onClick={() => void useRun.getState().run(tabId)}
      >
        {building ? <Loader2 size={15} className="spin" /> : <CirclePlay size={15} />}
      </button>
      {runs.length > 0 && (
        <button
          type="button"
          className="icon-btn debug-stop"
          aria-label={t('debug.run.stop', { count: runs.length })}
          data-tip={t('debug.run.stopTip', { names: runs.map((r) => r.name).join(', ') })}
          onClick={() => useRun.getState().stop(tabId)}
        >
          <Square size={14} />
        </button>
      )}
    </>
  );
}

/** "Just My Code" (the settings' value; a running launched session restarts with it). */
export function JustMyCodeToggle({ tabId }: { tabId: string }) {
  const t = useT();
  const on = useSettings((s) => s.justMyCode);
  const label = t('debug.justMyCode.label');
  return (
    <button
      type="button"
      className={`icon-btn${on ? ' active' : ''}`}
      aria-label={label}
      aria-pressed={on}
      data-tip={`${label} · ${t(on ? 'debug.justMyCode.on' : 'debug.justMyCode.off')}`}
      onClick={() => useDebug.getState().setJustMyCode(tabId, !on)}
    >
      <UserCheck size={15} />
    </button>
  );
}
