// Commands of the debugger (issues #42, #43), offered by the command palette and run by the
// keys of the keymap preset (F5, Shift+F5, F10, F11… in Baku's and Visual Studio's; F9, F8, F7
// in Rider's). They act on the focused session of the active main tab; stop and restart on all
// of its sessions (a compound one).
import {
  ArrowDownToDot,
  ArrowUpFromDot,
  CircleDot,
  CircleOff,
  Pause,
  Play,
  Plug,
  RedoDot,
  RotateCcw,
  Settings2,
  Square,
} from 'lucide-react';
import { createElement } from 'react';
import type { Translate } from '../i18n';
import { startupProjects } from './debug/launch';
import { registerCommands, type Command } from './commands';
import { shortcutText } from './shortcuts';
import { useBreakpoints } from '../store/breakpoints';
import { activeSession, activeSessions, useDebug } from '../store/debug';
import { useLaunchConfigs } from '../store/launchConfigs';
import { useDotnet } from '../store/dotnet';
import { useCursorStatus } from '../store/editors';
import { useWorkspace } from '../store/workspace';

const icon = (component: typeof Play) => createElement(component, { size: 15 });
const group = (t: Translate) => t('debug.group');
const activeId = () => useWorkspace.getState().activeId;
const activeWorkspace = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId)?.workspace ?? null;
};
const status = () => activeSession()?.status;

/**
 * F5 (with any modifier) reloads the page in a WebView: the application would lose its state.
 * A key press that no enabled command took (a disabled "continue", a preset without F5) is
 * consumed here. Registered after the shortcuts' listener (App), so it never hides a command.
 */
function keepPage(e: KeyboardEvent) {
  if (e.key === 'F5') e.preventDefault();
}

/** Registers the debugging commands; returns the function that unregisters them. */
export function registerDebugCommands(): () => void {
  window.addEventListener('keydown', keepPage);
  const unregister = registerDebugCommandList();
  return () => {
    window.removeEventListener('keydown', keepPage);
    unregister();
  };
}

function registerDebugCommandList(): () => void {
  const debug = () => useDebug.getState();
  const steps: [
    string,
    'next' | 'stepIn' | 'stepOut',
    'stepOver' | 'stepInto' | 'stepOut',
    typeof Play,
  ][] = [
    ['debug.stepOver', 'next', 'stepOver', RedoDot],
    ['debug.stepInto', 'stepIn', 'stepInto', ArrowDownToDot],
    ['debug.stepOut', 'stepOut', 'stepOut', ArrowUpFromDot],
  ];
  return registerCommands(
    {
      id: 'debug.start',
      label: (t) => t(status() === 'stopped' ? 'debug.continue' : 'debug.start'),
      group,
      icon: icon(Play),
      shortcut: 'debugStart',
      enabled: () => {
        const sessions = activeSessions();
        if (sessions.length) return sessions.some((s) => s.status === 'stopped');
        const tabId = activeId();
        const workspace = activeWorkspace();
        const file = workspace && useLaunchConfigs.getState().files[workspace.root];
        return (
          startupProjects(workspace, useDotnet.getState().tabs[tabId]?.projects).length > 0 ||
          !!file?.configurations.length
        );
      },
      run: () => debug().start(activeId()),
    },
    {
      id: 'debug.attach',
      label: (t) => t('debug.attach.title'),
      group,
      icon: icon(Plug),
      enabled: () => !!activeWorkspace() && !activeSession(),
      run: () => debug().showAttach(activeId()),
    },
    {
      id: 'debug.editLaunch',
      label: (t) => t('debug.launch.edit'),
      group,
      icon: icon(Settings2),
      enabled: () => !!activeWorkspace(),
      run: () => {
        const workspace = activeWorkspace();
        if (workspace)
          useLaunchConfigs.getState().edit({ tabId: activeId(), root: workspace.root });
      },
    },
    {
      id: 'debug.stop',
      label: (t) => t(activeSession()?.attach ? 'debug.detach' : 'debug.stop'),
      group,
      icon: icon(Square),
      shortcut: 'debugStop',
      enabled: () => !!activeSession(),
      run: () => debug().stop(activeId()),
    },
    {
      id: 'debug.restart',
      label: (t) => t('debug.restart'),
      group,
      icon: icon(RotateCcw),
      shortcut: 'debugRestart',
      enabled: () => !!activeSession() && !activeSession()?.attach,
      run: () => debug().restart(activeId()),
    },
    {
      id: 'debug.pause',
      label: (t) => t('debug.pause'),
      group,
      icon: icon(Pause),
      shortcut: 'debugPause',
      enabled: () => status() === 'running',
      run: () => debug().pause(activeId()),
    },
    ...steps.map(([id, kind, shortcut, Icon]): Command => ({
      id,
      label: (t) => t(id as 'debug.stepOver'),
      group,
      icon: icon(Icon),
      shortcut,
      enabled: () => status() === 'stopped',
      run: () => debug().step(activeId(), kind),
    })),
    {
      // In the editor, the key is Monaco's (src/editor/debug.ts); here, the line of the cursor.
      id: 'debug.toggleBreakpoint',
      label: (t) => t('debug.breakpoints.toggle'),
      hint: (t) => shortcutText('toggleBreakpoint', t),
      group,
      icon: icon(CircleDot),
      enabled: () => useCursorStatus.getState().status?.tabId === activeId() && !!activeWorkspace(),
      run: () => {
        const cursor = useCursorStatus.getState().status;
        const workspace = activeWorkspace();
        if (cursor && workspace)
          useBreakpoints.getState().toggle(workspace.path, cursor.path, cursor.line);
      },
    },
    {
      id: 'debug.removeAllBreakpoints',
      label: (t) => t('debug.breakpoints.removeAll'),
      group,
      icon: icon(CircleOff),
      enabled: () => {
        const workspace = activeWorkspace();
        return (
          !!workspace && !!useBreakpoints.getState().workspaces[workspace.path]?.breakpoints.length
        );
      },
      run: () => {
        const workspace = activeWorkspace();
        if (workspace) useBreakpoints.getState().removeAll(workspace.path);
      },
    },
  );
}
