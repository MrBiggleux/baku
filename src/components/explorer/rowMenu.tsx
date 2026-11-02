// Context menu of the explorer rows (issue #31), by kind of node: solution, solution folder,
// project, folder, file, dependency, attached folder (issue #38); and of the empty area of the
// Files view (the root).
import {
  Brush,
  ClipboardPaste,
  Copy,
  ExternalLink,
  FilePlus,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderSymlink,
  Hammer,
  Link,
  Pencil,
  RotateCw,
  Scissors,
  Search,
  Settings2,
  SquareTerminal,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { Translate } from '../../i18n';
import { attachFolder, detachFolder } from '../../lib/attachActions';
import type { MenuItem } from '../../lib/contextMenu';
import {
  canPaste,
  copyPath,
  copyText,
  deleteEntry,
  findInFolder,
  newFolder,
  openTerminal,
  paste,
  putInClipboard,
  revealEntry,
  revealLabel,
} from '../../lib/fileActions';
import { dirOf, isEvaluable, type ExplorerRow } from '../../lib/explorerTree';
import { markedId } from '../../lib/locations';
import type { BuildAction } from '../../lib/types';
import { useBuild } from '../../store/build';
import { useEditors } from '../../store/editors';
import { recordNavigation } from '../../store/navigationHistory';
import { useExplorer } from '../../store/explorer';
import { useNewFile } from '../../store/newFile';
import { useProjectDialogs } from '../../store/projectDialogs';

const BUILD_ICONS: Record<BuildAction, typeof Hammer> = {
  build: Hammer,
  rebuild: RotateCw,
  clean: Brush,
};

const ICON = 14;

/** Build, rebuild and clean the solution or a .NET project (issue #23). */
function buildEntries(
  tabId: string,
  t: Translate,
  scope: 'solution' | 'project',
  path?: string,
): MenuItem[] {
  return (['build', 'rebuild', 'clean'] as const).map((action) => {
    const Icon = BUILD_ICONS[action];
    return {
      label: t(`build.${scope}.${action}`),
      icon: <Icon size={ICON} />,
      shortcut: action === 'build' && scope === 'solution' ? 'build' : undefined,
      onClick: () => void useBuild.getState().build(tabId, action, path),
    };
  });
}

/** Rows that can be renamed, deleted, cut and copied: real files and folders. */
export const isEditable = (row: ExplorerRow) =>
  (row.kind === 'file' || row.kind === 'folder') && !!row.path;

/** Folder a row creates into and pastes into: itself, its project's folder, or its parent. */
export function targetDir(row: ExplorerRow): string | null {
  if (row.kind === 'root') return '';
  if (!row.path) return null;
  if (row.kind === 'folder' || row.kind === 'attached') return row.path;
  if (row.kind === 'project' || row.kind === 'file') return dirOf(row.path);
  return null;
}

/** Entries of the menu of a row. `null` row: the empty area of the Files view (the root). */
export function rowMenu(tabId: string, row: ExplorerRow | null, t: Translate): MenuItem[] {
  // Creating or pasting into a project expands it, so that the new entry shows.
  const expand = () => {
    if (row?.kind === 'project') useExplorer.getState().toggle(tabId, row.key, true);
  };
  const newEntries = (dir: string): MenuItem[] => [
    {
      label: t('explorer.menu.newFile'),
      icon: <FilePlus size={ICON} />,
      onClick: () => {
        expand();
        useNewFile.getState().open({ tabId, dir });
      },
    },
    {
      label: t('explorer.menu.newFolder'),
      icon: <FolderPlus size={ICON} />,
      onClick: () => {
        expand();
        void newFolder(tabId, dir);
      },
    },
  ];
  const pasteEntry = (dir: string): MenuItem => ({
    label: t('explorer.menu.paste'),
    icon: <ClipboardPaste size={ICON} />,
    shortcut: 'pasteFile',
    disabled: !canPaste(tabId),
    onClick: () => {
      expand();
      void paste(tabId, dir);
    },
  });
  const placeEntries = (dir: string): MenuItem[] => [
    {
      label: t('explorer.menu.openInTerminal'),
      icon: <SquareTerminal size={ICON} />,
      onClick: () => openTerminal(tabId, dir),
    },
    {
      label: t('explorer.menu.findInFolder'),
      icon: <Search size={ICON} />,
      onClick: () => findInFolder(tabId, dir),
    },
  ];
  const reveal = (path: string): MenuItem => ({
    label: revealLabel(),
    icon: <ExternalLink size={ICON} />,
    onClick: () => revealEntry(tabId, path),
  });
  const paths = (path: string): MenuItem[] => [
    {
      label: t('explorer.menu.copyPath'),
      icon: <Copy size={ICON} />,
      onClick: () => copyPath(tabId, path, false),
    },
    {
      label: t('explorer.menu.copyRelativePath'),
      icon: <Link size={ICON} />,
      onClick: () => copyPath(tabId, path, true),
    },
  ];
  const copyName = (name: string): MenuItem[] => [
    {
      label: t('explorer.menu.copyName'),
      icon: <Copy size={ICON} />,
      onClick: () => copyText(name, t('explorer.nameCopied')),
    },
  ];
  const editing = (row: ExplorerRow, path: string): MenuItem[] => [
    {
      label: t('explorer.menu.cut'),
      icon: <Scissors size={ICON} />,
      shortcut: 'cutFile',
      onClick: () => putInClipboard(tabId, path, true),
    },
    {
      label: t('explorer.menu.copy'),
      icon: <Copy size={ICON} />,
      shortcut: 'copyFile',
      onClick: () => putInClipboard(tabId, path, false),
    },
    pasteEntry(row.kind === 'folder' ? path : dirOf(path)),
    '-',
    {
      label: t('explorer.menu.rename'),
      icon: <Pencil size={ICON} />,
      shortcut: 'renameFile',
      onClick: () => useExplorer.getState().setRenaming(tabId, row.key),
    },
    {
      label: t('explorer.menu.delete'),
      icon: <Trash2 size={ICON} />,
      shortcut: 'deleteFile',
      danger: true,
      onClick: () => void deleteEntry(tabId, path, row.kind === 'folder'),
    },
  ];

  const attach: MenuItem = {
    label: t('explorer.attached.attach'),
    icon: <FolderSymlink size={ICON} />,
    onClick: () => void attachFolder(tabId),
  };

  if (!row || row.kind === 'root')
    return [
      ...newEntries(''),
      pasteEntry(''),
      '-',
      ...placeEntries(''),
      reveal(''),
      '-',
      ...paths(''),
      '-',
      attach,
    ];
  const path = row.path ?? '';
  switch (row.kind) {
    case 'solution':
      return [
        ...buildEntries(tabId, t, 'solution'),
        '-',
        {
          label: t('explorer.menu.openInTerminal'),
          icon: <SquareTerminal size={ICON} />,
          onClick: () => openTerminal(tabId, ''),
        },
        reveal(path),
        '-',
        ...paths(path),
        '-',
        attach,
      ];
    case 'attached': {
      const id = markedId(path) ?? '';
      return [
        ...newEntries(path),
        pasteEntry(path),
        '-',
        ...placeEntries(path),
        reveal(path),
        '-',
        ...paths(path),
        '-',
        {
          label: t('explorer.attached.rename'),
          icon: <Pencil size={ICON} />,
          shortcut: 'renameFile',
          onClick: () => useExplorer.getState().setRenaming(tabId, row.key),
        },
        {
          label: t('explorer.attached.detach'),
          icon: <Unlink size={ICON} />,
          onClick: () => void detachFolder(tabId, id),
        },
      ];
    }
    case 'solution-folder':
    case 'dep-framework':
    case 'dep-package':
    case 'dep-project':
      return copyName(row.label);
    case 'project': {
      const dir = dirOf(path);
      return [
        ...(row.projectKind && isEvaluable(row.projectKind)
          ? [...buildEntries(tabId, t, 'project', path), '-' as const]
          : []),
        ...newEntries(dir),
        pasteEntry(dir),
        '-',
        ...placeEntries(dir),
        reveal(path),
        '-',
        ...paths(path),
        '-',
        row.projectKind &&
          isEvaluable(row.projectKind) && {
            label: t('explorer.menu.properties'),
            icon: <Settings2 size={ICON} />,
            onClick: () => useProjectDialogs.getState().openProperties({ tabId, project: path }),
          },
      ];
    }
    case 'folder':
      return [
        ...newEntries(path),
        '-',
        ...editing(row, path),
        '-',
        ...placeEntries(path),
        reveal(path),
        '-',
        ...paths(path),
      ];
    case 'file':
      return [
        {
          label: t('explorer.menu.open'),
          icon: <FileText size={ICON} />,
          onClick: () => {
            recordNavigation(tabId);
            useEditors.getState().open(tabId, path, { pin: true, focus: true });
          },
        },
        '-',
        ...editing(row, path),
        '-',
        reveal(path),
        {
          label: t('explorer.menu.openInTerminal'),
          icon: <FolderOpen size={ICON} />,
          onClick: () => openTerminal(tabId, dirOf(path)),
        },
        '-',
        ...paths(path),
      ];
    default:
      return [];
  }
}
