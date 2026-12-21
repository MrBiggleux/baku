// Debug toolbar of the title bar (issues #42, #43). Without a session: what to debug,
// remembered per workspace (a startup project and its launch profile, or a configuration of
// `.baku/launch.json`, a compound one included), "start debugging", the launch configuration
// editor and "attach to a process". While sessions run: the state of the focused one (build,
// download of the adapter, running, paused and why) and how many there are, continue / pause,
// step over / into / out (on the focused session), restart and stop (all of them).
// Issue #73: the framework of a multi-targeted startup project, "Build" (a split button), "Run
// without debugging" and "Just My Code" (RunBuildButtons.tsx).
import { ConfigurationSelect } from '../build/ConfigurationSelect';
import {
  ArrowDownToDot,
  ArrowUpFromDot,
  Bug,
  Loader2,
  Pause,
  Play,
  Plug,
  RedoDot,
  RotateCcw,
  Settings2,
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { compoundKey, configKey, type LaunchKey } from '../../lib/debug/configurations';
import {
  onWindows,
  profileOf,
  startupBlocker,
  startupOf,
  startupProjects,
} from '../../lib/debug/launch';
import { withShortcut, type ShortcutId } from '../../lib/shortcuts';
import { joinPath } from '../../lib/tasks';
import type { LaunchProfile } from '../../lib/types';
import {
  useDebug,
  useDebugChoice,
  useDebugSession,
  useDebugSessions,
  type DebugSession,
} from '../../store/debug';
import { useDotnet } from '../../store/dotnet';
import { onFilesChanged } from '../../store/fsWatch';
import { isBuildable } from '../../store/build';
import { useLaunchConfigs, useLaunchFile } from '../../store/launchConfigs';
import { useProjectLoad, useUnloaded } from '../../store/projectLoad';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { ArgumentsSelect } from './ArgumentsSelect';
import { profileOptions } from './profileOptions';
import {
  BuildButton,
  FrameworkSelect,
  JustMyCodeToggle,
  ProfileSessionButton,
  RunButtons,
  StartButton,
} from './RunBuildButtons';
import '../../styles/debug.css';

/**
 * Launch profiles read once per project file, read again once its `launchSettings.json` changes
 * on disk (the Debug section of the properties, the editor, another program).
 */
const profileCache = new Map<string, Promise<LaunchProfile[]>>();
let profilesVersion = 0;
const versionListeners = new Set<() => void>();
const settingsOf = (projectFile: string) =>
  `${projectFile.replace(/[\\/][^\\/]*$/, '')}/Properties/launchSettings.json`.replace(/\\/g, '/');
onFilesChanged((_tabId, root, files) => {
  const changed =
    files === null
      ? [...profileCache.keys()]
      : [...profileCache.keys()].filter((key) =>
          files.some((file) => `${root}/${file}`.replace(/\\/g, '/') === settingsOf(key)),
        );
  if (!changed.length) return;
  for (const key of changed) profileCache.delete(key);
  profilesVersion++;
  for (const listener of versionListeners) listener();
});
const subscribeVersion = (listener: () => void) => {
  versionListeners.add(listener);
  return () => void versionListeners.delete(listener);
};

function useLaunchProfiles(projectFile: string | null): LaunchProfile[] {
  const [profiles, setProfiles] = useState<LaunchProfile[]>([]);
  // React tip: useSyncExternalStore follows a value kept outside React (here a counter bumped
  // when files change) and re-renders the component when it moves.
  const version = useSyncExternalStore(subscribeVersion, () => profilesVersion);
  useEffect(() => {
    if (!projectFile) return;
    let alive = true;
    let pending = profileCache.get(projectFile);
    if (!pending) {
      pending = backend.launchProfiles(projectFile).catch(() => []);
      profileCache.set(projectFile, pending);
    }
    void pending.then((list) => {
      if (alive) setProfiles(list);
    });
    return () => {
      alive = false;
    };
  }, [projectFile, version]);
  return projectFile ? profiles : NO_PROFILES;
}
const NO_PROFILES: LaunchProfile[] = [];

/** A button of the toolbar: its label with the shortcut in its tooltip. */
function ToolButton({
  label,
  shortcut,
  icon,
  onClick,
  disabled,
  className = '',
}: {
  label: string;
  shortcut?: ShortcutId;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className={`icon-btn ${className}`}
      aria-label={label}
      data-tip={shortcut ? withShortcut(label, shortcut, t) : label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

function SessionStatus({ session, count }: { session: DebugSession; count: number }) {
  const t = useT();
  let text: string;
  switch (session.status) {
    case 'downloading': {
      const progress = session.download;
      text = progress?.total
        ? t('debug.status.downloadingPercent', {
            percent: Math.round((progress.received / progress.total) * 100),
          })
        : t('debug.status.downloading');
      break;
    }
    case 'stopped':
      text = t('debug.status.paused', {
        reason: t(
          `debug.reasons.${(['breakpoint', 'step', 'exception', 'pause', 'entry'] as const).find((r) => r === session.stop?.reason) ?? 'other'}`,
        ),
      });
      break;
    default:
      text = t(`debug.status.${session.status}`);
  }
  const busy = ['building', 'downloading', 'starting', 'stopping'].includes(session.status);
  return (
    <span
      className={`debug-status debug-status-${session.status}`}
      role="status"
      data-tip={session.stop?.text}
    >
      {busy ? <Loader2 size={13} className="spin" aria-hidden /> : <Bug size={13} aria-hidden />}
      <span className="debug-status-target">{session.target}</span>
      <span className="debug-status-text">{text}</span>
      {count > 1 && (
        <span className="debug-status-count">{t('debug.sessions.count', { count })}</span>
      )}
    </span>
  );
}

export function DebugToolbar() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace;
  const session = useDebugSession(tab.id);
  const sessions = useDebugSessions(tab.id);
  const evaluations = useDotnet((s) => s.tabs[tab.id]?.projects);
  const choice = useDebugChoice(workspace?.path);
  const launchFile = useLaunchFile(workspace?.root);
  const root = workspace?.root;
  useEffect(() => {
    if (!root) return;
    void useLaunchConfigs.getState().load(root);
    void useProjectLoad.getState().load(root);
  }, [root]);
  // React tip: `useMemo` walks the solution again only when it or the evaluations change.
  const unloaded = useUnloaded(root);
  const projects = useMemo(
    () => startupProjects(workspace, evaluations, unloaded),
    [workspace, evaluations, unloaded],
  );
  const startup = startupOf(projects, choice.project);
  const entries = launchFile.configurations.length + launchFile.compounds.length;
  // The chosen entry, while it exists; else the startup project, else the first entry.
  const exists = (key: LaunchKey) =>
    key.startsWith('config:')
      ? launchFile.configurations.some((c) => configKey(c.name) === key)
      : launchFile.compounds.some((c) => compoundKey(c.name) === key);
  const chosen: LaunchKey =
    choice.launch && choice.launch !== 'startup' && exists(choice.launch)
      ? choice.launch
      : startup || !entries
        ? 'startup'
        : launchFile.compounds[0]
          ? compoundKey(launchFile.compounds[0].name)
          : configKey(launchFile.configurations[0].name);
  const projectFile =
    workspace && startup && chosen === 'startup' ? joinPath(workspace.root, startup.path) : null;
  const profiles = useLaunchProfiles(session ? null : projectFile);
  const debug = useDebug.getState();

  if (!workspace || (!projects.length && !entries && !session && !isBuildable(workspace)))
    return null;

  if (!session) {
    const profile = profileOf(profiles, choice.profile);
    const windows = onWindows();
    const value = chosen === 'startup' ? `project:${startup?.path ?? ''}` : chosen;
    const options = [
      ...(projects.length && entries ? [`#${t('debug.launch.startupGroup')}` as const] : []),
      ...projects.map((p) => {
        // A legacy ASP.NET application is listed with why Baku does not start it (issue #67).
        const blocker = startupBlocker(p, windows);
        return {
          value: `project:${p.path}`,
          label: p.name,
          hint: blocker
            ? `${t(`debug.startupKinds.${p.kind}`)} · ${t(`debug.blockers.${blocker}`)}`
            : t(`debug.startupKinds.${p.kind}`),
        };
      }),
      ...(entries
        ? [
            `#${t('debug.launch.configurationsGroup')}` as const,
            ...launchFile.compounds.map((c) => ({
              value: compoundKey(c.name) as string,
              label: c.name,
              hint: t('debug.launch.compound'),
            })),
            ...launchFile.configurations.map((c) => ({
              value: configKey(c.name) as string,
              label: c.name,
              hint: t(`debug.types.${c.type}`),
            })),
          ]
        : []),
    ];
    const edit = () =>
      useLaunchConfigs.getState().edit({
        tabId: tab.id,
        root: workspace.root,
        ...(chosen !== 'startup' ? { select: chosen.replace(/^\w+:/, '') } : {}),
      });
    return (
      <div className="debug-toolbar" role="toolbar" aria-label={t('debug.toolbar')}>
        <ConfigurationSelect tabId={tab.id} workspace={workspace} />
        {(startup || entries > 0) && (
          <Select
            className="debug-startup"
            aria-label={t('debug.launch.choose')}
            title={t('debug.launch.choose')}
            value={value}
            options={options}
            onChange={(next) => {
              if (next.startsWith('project:'))
                debug.setChoice(workspace.path, {
                  project: next.slice('project:'.length),
                  profile: next === value ? choice.profile : null,
                  launch: 'startup',
                });
              else debug.setChoice(workspace.path, { launch: next as LaunchKey });
            }}
          />
        )}
        {chosen === 'startup' && profiles.length > 1 && profile && (
          <Select
            className="debug-profile"
            aria-label={t('debug.profile')}
            title={t('debug.profile')}
            value={profile.name}
            options={profileOptions(profiles, t)}
            onChange={(name) => debug.setChoice(workspace.path, { profile: name })}
          />
        )}
        {chosen === 'startup' && startup && !startupBlocker(startup, windows) && (
          <ArgumentsSelect
            tabId={tab.id}
            workspace={workspace}
            startup={startup}
            profile={profile}
          />
        )}
        {chosen === 'startup' && (
          <FrameworkSelect tabId={tab.id} workspace={workspace} startup={startup} />
        )}
        <BuildButton tabId={tab.id} workspace={workspace} startup={startup} />
        {(startup || entries > 0) && <RunButtons tabId={tab.id} />}
        <StartButton tabId={tab.id} disabled={!startup && !entries} />
        <JustMyCodeToggle tabId={tab.id} />
        <ToolButton label={t('debug.launch.edit')} icon={<Settings2 size={15} />} onClick={edit} />
        <ToolButton
          label={t('debug.attach.title')}
          icon={<Plug size={15} />}
          onClick={() => debug.showAttach(tab.id)}
        />
      </div>
    );
  }

  const stopped = session.status === 'stopped';
  const running = session.status === 'running';
  return (
    <div className="debug-toolbar active" role="toolbar" aria-label={t('debug.toolbar')}>
      <SessionStatus session={session} count={sessions.filter((s) => !s.parentId).length} />
      {stopped ? (
        <ToolButton
          label={t('debug.continue')}
          shortcut="debugStart"
          icon={<Play size={15} />}
          className="debug-start"
          onClick={() => debug.resume(tab.id)}
        />
      ) : (
        <ToolButton
          label={t('debug.pause')}
          shortcut="debugPause"
          icon={<Pause size={15} />}
          disabled={!running}
          onClick={() => debug.pause(tab.id)}
        />
      )}
      <ToolButton
        label={t('debug.stepOver')}
        shortcut="stepOver"
        icon={<RedoDot size={15} />}
        disabled={!stopped}
        onClick={() => debug.step(tab.id, 'next')}
      />
      <ToolButton
        label={t('debug.stepInto')}
        shortcut="stepInto"
        icon={<ArrowDownToDot size={15} />}
        disabled={!stopped}
        onClick={() => debug.step(tab.id, 'stepIn')}
      />
      <ToolButton
        label={t('debug.stepOut')}
        shortcut="stepOut"
        icon={<ArrowUpFromDot size={15} />}
        disabled={!stopped}
        onClick={() => debug.step(tab.id, 'stepOut')}
      />
      {!session.attach && (
        <ToolButton
          label={t('debug.restart')}
          shortcut="debugRestart"
          icon={<RotateCcw size={15} />}
          disabled={session.status === 'stopping'}
          onClick={() => debug.restart(tab.id)}
        />
      )}
      <ToolButton
        label={t(session.attach ? 'debug.detach' : 'debug.stop')}
        shortcut="debugStop"
        icon={<Square size={14} />}
        className="debug-stop"
        disabled={sessions.every((s) => s.status === 'stopping')}
        onClick={() => debug.stop(tab.id)}
      />
      {session.type === 'dotnet' && <ProfileSessionButton pid={session.pid} />}
      <JustMyCodeToggle tabId={tab.id} />
    </div>
  );
}
