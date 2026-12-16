// Git integration (issue #75): starts following the tabs' repositories (after the first render,
// on idle: nothing on the start-up path), registers the Git commands of the palette, and hosts
// the blame view, the file history and the branch picker, each loaded on its first opening
// (React tip: `lazy` + `Suspense`).
import { GitBranch, GitCommitHorizontal, GitCompare, History, ScanLine } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { handOff } from '../../lib/git/handoff';
import { useCursorStatus } from '../../store/editors';
import {
  documentTextOf,
  gitTab,
  openBlameView,
  openBranchPicker,
  openFileHistory,
  startGit,
  useGit,
} from '../../store/git';
import { compareWithHead } from './gitActions';
import { useSettings } from '../../store/settings';
import { useWorkspace } from '../../store/workspace';

const BlameDialog = lazy(() => import('./BlameDialog'));
const FileHistoryDialog = lazy(() => import('./FileHistoryDialog'));
const BranchPicker = lazy(() => import('./BranchPicker'));

/** Active main tab, when its workspace is a repository. */
const activeRepository = () => {
  const tabId = useWorkspace.getState().activeId;
  return tabId && gitTab(tabId)?.info ? tabId : null;
};

/** Cursor of the active editor, in a document of the active repository. */
const activePlace = () => {
  const tabId = activeRepository();
  const status = useCursorStatus.getState().status;
  return tabId && status?.tabId === tabId && !status.path.startsWith('@') ? status : null;
};

function registerGitCommands() {
  const group = (t: Translate) => t('git.commands.group');
  const icon = (type: typeof GitBranch) => createElement(type, { size: 15 });
  return registerCommands(
    {
      id: 'git.openInGitsune',
      label: (t) => t('git.commands.open'),
      group,
      icon: icon(GitBranch),
      enabled: () => !!activeRepository(),
      run: () => {
        const tabId = activeRepository();
        if (tabId) void handOff(tabId, { action: 'open' });
      },
    },
    {
      id: 'git.switchBranch',
      label: (t) => t('git.commands.switchBranch'),
      group,
      icon: icon(GitBranch),
      enabled: () => !!activeRepository(),
      run: () => {
        const tabId = activeRepository();
        if (tabId) openBranchPicker(tabId);
      },
    },
    {
      id: 'git.fileHistory',
      label: (t) => t('git.commands.fileHistory'),
      group,
      icon: icon(History),
      enabled: () => !!activePlace(),
      run: () => {
        const place = activePlace();
        if (place) void openFileHistory(place.tabId, place.path);
      },
    },
    {
      id: 'git.compareWithHead',
      label: (t) => t('git.commands.compareWithHead'),
      group,
      icon: icon(GitCompare),
      enabled: () => !!activePlace(),
      run: () => {
        const place = activePlace();
        if (place) compareWithHead(place.tabId, place.path);
      },
    },
    {
      id: 'git.fileHistoryInGitsune',
      label: (t) => t('git.commands.history'),
      group,
      icon: icon(History),
      enabled: () => !!activePlace(),
      run: () => {
        const place = activePlace();
        if (place) void handOff(place.tabId, { action: 'history', path: place.path });
      },
    },
    {
      id: 'git.lineBlame',
      label: (t) => t('git.commands.lineBlame'),
      group,
      icon: icon(GitCommitHorizontal),
      enabled: () => !!activePlace(),
      run: () => {
        const place = activePlace();
        if (place)
          void handOff(place.tabId, { action: 'blame', path: place.path, line: place.line });
      },
    },
    {
      id: 'git.blameView',
      label: (t) => t('git.commands.blameView'),
      group,
      icon: icon(ScanLine),
      enabled: () => !!activePlace(),
      run: async () => {
        const place = activePlace();
        if (!place) return;
        // The editor is loaded (a document is open): its text, through the port of editor/git.ts.
        const text = documentTextOf(place.tabId, place.path);
        if (text !== undefined) void openBlameView(place.tabId, place.path, place.line, text);
      },
    },
    {
      id: 'git.toggleBlameLine',
      label: (t) => t('git.commands.toggleBlameLine'),
      group,
      icon: icon(GitCommitHorizontal),
      enabled: () => useSettings.getState().gitEnabled,
      run: () => useSettings.getState().set({ gitBlameLine: !useSettings.getState().gitBlameLine }),
    },
    {
      // The whole integration (Settings › Editor › Git): off, no repository is opened.
      id: 'git.toggleIntegration',
      label: (t) =>
        t(useSettings.getState().gitEnabled ? 'git.commands.disable' : 'git.commands.enable'),
      group,
      icon: icon(GitBranch),
      run: () => useSettings.getState().set({ gitEnabled: !useSettings.getState().gitEnabled }),
    },
  );
}

export function GitHost() {
  const blame = useGit((s) => !!s.blameView);
  const history = useGit((s) => !!s.historyView);
  const branches = useGit((s) => !!s.branchPicker);
  useEffect(() => {
    startGit();
    return registerGitCommands();
  }, []);
  if (!blame && !history && !branches) return null;
  return (
    <Suspense fallback={null}>
      {blame && <BlameDialog />}
      {history && <FileHistoryDialog />}
      {branches && <BranchPicker />}
    </Suspense>
  );
}
