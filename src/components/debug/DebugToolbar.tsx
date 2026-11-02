// Debug toolbar of the title bar (issue #42). Without a session: the startup project of the
// tab and its launch profile (remembered per workspace), "start debugging" and "attach to a
// process". While a session runs: its state (build, download of the adapter, running, paused
// and why), continue / pause, step over / into / out, restart and stop.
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
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { launchable, startupOf, startupProjects } from '../../lib/debug/launch';
import { withShortcut, type ShortcutId } from '../../lib/shortcuts';
import { joinPath } from '../../lib/tasks';
import type { LaunchProfile } from '../../lib/types';
import { useDebug, useDebugChoice, useDebugSession, type DebugSession } from '../../store/debug';
import { useDotnet } from '../../store/dotnet';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import '../../styles/debug.css';

/** Launch profiles read once per project file (they rarely change during a session of Baku). */
const profileCache = new Map<string, Promise<LaunchProfile[]>>();

function useLaunchProfiles(projectFile: string | null): LaunchProfile[] {
  const [profiles, setProfiles] = useState<LaunchProfile[]>([]);
  useEffect(() => {
    if (!projectFile) return;
    let alive = true;
    let pending = profileCache.get(projectFile);
    if (!pending) {
      pending = backend.launchProfiles(projectFile).catch(() => []);
      profileCache.set(projectFile, pending);
    }
    void pending.then((list) => {
      if (alive) setProfiles(list.filter(launchable));
    });
    return () => {
      alive = false;
    };
  }, [projectFile]);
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

function SessionStatus({ session }: { session: DebugSession }) {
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
    </span>
  );
}

export function DebugToolbar() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace;
  const session = useDebugSession(tab.id);
  const evaluations = useDotnet((s) => s.tabs[tab.id]?.projects);
  const choice = useDebugChoice(workspace?.path);
  // React tip: `useMemo` walks the solution again only when it or the evaluations change.
  const projects = useMemo(() => startupProjects(workspace, evaluations), [workspace, evaluations]);
  const startup = startupOf(projects, choice.project);
  const projectFile = workspace && startup ? joinPath(workspace.root, startup.path) : null;
  const profiles = useLaunchProfiles(session ? null : projectFile);
  const debug = useDebug.getState();

  if (!workspace || (!projects.length && !session)) return null;

  if (!session) {
    const profile = profiles.find((p) => p.name === choice.profile) ?? profiles[0];
    return (
      <div className="debug-toolbar" role="toolbar" aria-label={t('debug.toolbar')}>
        {startup && (
          <Select
            className="debug-startup"
            aria-label={t('debug.startup')}
            title={t('debug.startup')}
            value={startup.path}
            options={projects.map((p) => ({ value: p.path, label: p.name }))}
            onChange={(project) => debug.setChoice(workspace.path, { project, profile: null })}
          />
        )}
        {profiles.length > 1 && profile && (
          <Select
            className="debug-profile"
            aria-label={t('debug.profile')}
            title={t('debug.profile')}
            value={profile.name}
            options={profiles.map((p) => ({
              value: p.name,
              label: p.name,
              hint: p.applicationUrl?.split(';')[0],
            }))}
            onChange={(name) => debug.setChoice(workspace.path, { profile: name })}
          />
        )}
        <ToolButton
          label={t('debug.start')}
          shortcut="debugStart"
          className="debug-start"
          icon={<Play size={15} />}
          onClick={() => void debug.start(tab.id)}
        />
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
      <SessionStatus session={session} />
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
        disabled={session.status === 'stopping'}
        onClick={() => debug.stop(tab.id)}
      />
    </div>
  );
}
