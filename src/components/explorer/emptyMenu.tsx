// Menu of the empty area of the explorer (issue #66): right click below the rows, or Shift+F10 /
// the Menu key with no selection. Solution view: add to the solution, attach a folder, Files
// view, collapse, sort, refresh; Files view: create at the root, paste, attach, refresh.
import {
  ArrowDownAZ,
  ChevronsDownUp,
  ClipboardPaste,
  FilePlus,
  FolderPlus,
  FolderSymlink,
  FolderTree,
  ListOrdered,
  RefreshCw,
  Shapes,
} from 'lucide-react';
import type { Translate } from '../../i18n';
import { attachFolder } from '../../lib/attachActions';
import type { MenuItem } from '../../lib/contextMenu';
import type { ExplorerView } from '../../lib/explorerTree';
import { canPaste, newFolder, paste } from '../../lib/fileActions';
import { hasSolutionFile } from '../../lib/solutionEdit';
import type { Workspace } from '../../lib/types';
import { useDotnet } from '../../store/dotnet';
import { ROOT_KEYS, useExplorer } from '../../store/explorer';
import { useNewFile } from '../../store/newFile';
import { usePatterns } from '../../store/patterns';
import { useSettings } from '../../store/settings';
import { useWorkspace } from '../../store/workspace';
import { addEntries, existingEntries } from './rowMenu';

const ICON = 14;

/** Collapses every row but the roots (toolbar button, menu of the empty area). */
export function collapseAll(tabId: string) {
  useExplorer.setState((s) => ({
    tabs: { ...s.tabs, [tabId]: { ...s.of(tabId), expanded: new Set(ROOT_KEYS) } },
  }));
}

/** Reads the listings and the MSBuild evaluations again (toolbar button, menu). */
export function refreshExplorer(tabId: string, workspace: Workspace) {
  useExplorer.getState().refresh(tabId);
  useDotnet.getState().evaluate(tabId, workspace, true);
}

/** Entries of the menu of the empty area, for the view shown. */
export function emptyMenu(tabId: string, view: ExplorerView, t: Translate): MenuItem[] {
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace) return [];
  const attach: MenuItem = {
    label: t('explorer.attached.attach'),
    icon: <FolderSymlink size={ICON} />,
    onClick: () => void attachFolder(tabId),
  };
  const refresh: MenuItem = {
    label: t('explorer.refresh'),
    icon: <RefreshCw size={ICON} />,
    onClick: () => refreshExplorer(tabId, workspace),
  };
  if (view === 'files' || workspace.kind === 'folder')
    return [
      {
        label: t('explorer.menu.newFile'),
        icon: <FilePlus size={ICON} />,
        onClick: () => useNewFile.getState().open({ tabId, dir: '' }),
      },
      {
        label: t('patterns.menu'),
        icon: <Shapes size={ICON} />,
        onClick: () => usePatterns.getState().open({ tabId, dir: '' }),
      },
      {
        label: t('explorer.menu.newFolder'),
        icon: <FolderPlus size={ICON} />,
        onClick: () => void newFolder(tabId, ''),
      },
      existingEntries(tabId, t, ''),
      {
        label: t('explorer.menu.paste'),
        icon: <ClipboardPaste size={ICON} />,
        shortcut: 'pasteFile',
        disabled: !canPaste(tabId),
        onClick: () => void paste(tabId, ''),
      },
      '-',
      attach,
      refresh,
    ];
  const byName = useSettings.getState().solutionSort === 'name';
  return [
    hasSolutionFile(workspace) && addEntries(tabId, t, ''),
    attach,
    '-',
    {
      label: t('explorer.menu.openFilesView'),
      icon: <FolderTree size={ICON} />,
      onClick: () => useExplorer.getState().setView(tabId, 'files'),
    },
    {
      label: t('explorer.collapseAll'),
      icon: <ChevronsDownUp size={ICON} />,
      onClick: () => collapseAll(tabId),
    },
    {
      label: byName ? t('explorer.menu.sortAsFile') : t('explorer.sortByName'),
      icon: byName ? <ListOrdered size={ICON} /> : <ArrowDownAZ size={ICON} />,
      onClick: () => useSettings.getState().set({ solutionSort: byName ? 'file' : 'name' }),
    },
    refresh,
  ];
}
