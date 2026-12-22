// Context menu of the explorer rows (issue #31), by kind of node: solution, solution folder,
// project, folder, file, dependency, attached folder (issue #38), and of the root of the Files
// view; references of a project (issue #65) in referenceMenu.tsx, the empty area of the
// explorer (issue #66) in emptyMenu.tsx.
import {
  Brush,
  ListOrdered,
  ClipboardPaste,
  FileInput,
  FileMinus,
  FolderInput,
  FolderMinus,
  PackagePlus,
  Repeat,
  Copy,
  ExternalLink,
  FilePlus,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderSymlink,
  Hammer,
  Link,
  PackageMinus,
  PackageCheck,
  Pencil,
  RotateCw,
  Scissors,
  Search,
  Settings2,
  Shapes,
  SquareTerminal,
  Trash2,
  Unlink,
  Package,
  Palette,
  Play,
  FileCode2,
  Binary,
} from 'lucide-react';
import type { Translate } from '../../i18n';
import { filePropertiesTarget } from '../../lib/filePropertiesTarget';
import { attachFolder, detachFolder } from '../../lib/attachActions';
import type { MenuItem } from '../../lib/contextMenu';
import {
  addExisting,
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
  isWorkspaceFile,
  openAsWorkspace,
  absolutePathOf,
} from '../../lib/fileActions';
import { isAssemblyFile, queueAssemblies } from '../../lib/assemblyQueue';
import { useLayout } from '../../store/layout';
import { dirOf, isEvaluable, type ExplorerRow } from '../../lib/explorerTree';
import { markedId } from '../../lib/locations';
import {
  migrateSolution,
  removeFolder,
  removeItem,
  removeProject,
} from '../../lib/solutionActions';
import { hasSolutionFile } from '../../lib/solutionEdit';
import type { BuildAction } from '../../lib/types';
import { useBuild } from '../../store/build';
import { useEditors } from '../../store/editors';
import { recordNavigation } from '../../store/navigationHistory';
import { useExplorer } from '../../store/explorer';
import { useNewFile } from '../../store/newFile';
import { useNpmPackages } from '../../store/npmPackages';
import { usePatterns } from '../../store/patterns';
import { useProjectDialogs } from '../../store/projectDialogs';
import { nugetMenuItems } from '../nuget/nugetMenu';
import { referenceMenuItems } from './referenceMenu';
import { retargetMenuItem } from '../retarget/retargetMenu';
import { diagramMenuItems } from '../diagrams/diagramMenu';
import { gitMenuItems } from '../git/gitMenu';
import { devToolsMenuItems } from '../devtools/devToolsMenu';
import { useWorkspace } from '../../store/workspace';
import { isUnloaded, unloadedOf, useProjectLoad } from '../../store/projectLoad';

/** "Unload project" / "Reload project" (issue #73): kept in `.baku/projects.json`. */
function loadEntry(tabId: string, t: Translate, path: string): MenuItem {
  const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root;
  const unloaded = isUnloaded(unloadedOf(root), path);
  return {
    label: t(unloaded ? 'explorer.projectLoad.reload' : 'explorer.projectLoad.unload'),
    icon: unloaded ? <PackageCheck size={ICON} /> : <PackageMinus size={ICON} />,
    onClick: () => void useProjectLoad.getState().setUnloaded(tabId, path, !unloaded),
  };
}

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

/** "Add existing" submenu of a folder on disk: files or a folder copied into it. */
export function existingEntries(
  tabId: string,
  t: Translate,
  dir: string,
  before?: () => void,
): MenuItem {
  const add = (kind: 'files' | 'folder') => () => {
    before?.();
    void addExisting(tabId, dir, kind);
  };
  return {
    label: t('explorer.menu.addExisting'),
    icon: <FileInput size={ICON} />,
    children: [
      {
        label: t('explorer.menu.existingFiles'),
        icon: <FileInput size={ICON} />,
        onClick: add('files'),
      },
      {
        label: t('explorer.menu.existingFolder'),
        icon: <FolderInput size={ICON} />,
        onClick: add('folder'),
      },
    ],
  };
}

/** Properties of the selected row (Alt+Enter): a project's, or a file's; false without any. */
export function openRowProperties(tabId: string, row: ExplorerRow): boolean {
  const { openProperties, openFileProperties } = useProjectDialogs.getState();
  if (row.kind === 'project' && row.path && row.projectKind && isEvaluable(row.projectKind)) {
    openProperties({ tabId, project: row.path });
    return true;
  }
  const target = row.kind === 'file' && row.path && filePropertiesTarget(tabId, row.path);
  if (target) openFileProperties(target);
  return !!target;
}

/** "Add" submenu of the solution and of its folders (issue #34): projects, folders, items. */
export function addEntries(tabId: string, t: Translate, folder: string): MenuItem {
  const open = useProjectDialogs.getState().openSolution;
  return {
    label: t('dotnet.solution.menu.add'),
    icon: <PackagePlus size={ICON} />,
    children: [
      {
        label: t('dotnet.solution.menu.newProject'),
        icon: <PackagePlus size={ICON} />,
        onClick: () => open({ kind: 'newProject', tabId, folder }),
      },
      {
        label: t('dotnet.solution.menu.existingProject'),
        icon: <FileInput size={ICON} />,
        onClick: () => open({ kind: 'addExisting', tabId, folder, items: 'project' }),
      },
      {
        label: t('dotnet.solution.menu.existingFolder'),
        icon: <FolderInput size={ICON} />,
        onClick: () => open({ kind: 'addExisting', tabId, folder, items: 'folder' }),
      },
      // At the root they go in "Solution Items": the formats have no other place for them.
      {
        label: t('dotnet.solution.menu.existingItem'),
        icon: <FilePlus size={ICON} />,
        onClick: () => open({ kind: 'addExisting', tabId, folder, items: 'file' }),
      },
      '-',
      {
        label: t('dotnet.solution.menu.newFolder'),
        icon: <FolderPlus size={ICON} />,
        onClick: () => open({ kind: 'newFolder', tabId, folder }),
      },
    ],
  };
}

/** The tab shows a `.sln` / `.slnx` that can be edited. */
const editable = (tabId: string) =>
  hasSolutionFile(useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace);

/** The solution row can be renamed (F2, menu): its workspace is a `.sln` / `.slnx`. */
export const canRenameSolution = editable;

/** Opens a solution or project file in the text editor (its XML or text, not its tree). */
const editAsText = (tabId: string, path: string, t: Translate): MenuItem => ({
  label: t('explorer.menu.editAsText', { name: path.split('/').pop() ?? path }),
  icon: <FileCode2 size={ICON} />,
  onClick: () => {
    recordNavigation(tabId);
    useEditors.getState().open(tabId, path, { pin: true, focus: true });
  },
});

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
    // Design pattern templates (issue #55).
    {
      label: t('patterns.menu'),
      icon: <Shapes size={ICON} />,
      onClick: () => {
        expand();
        usePatterns.getState().open({ tabId, dir });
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
    existingEntries(tabId, t, dir, expand),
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
      ...gitMenuItems(tabId, { kind: 'root' }, t),
    ];
  const path = row.path ?? '';
  switch (row.kind) {
    case 'solution': {
      const kind = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.kind;
      return [
        ...buildEntries(tabId, t, 'solution'),
        '-',
        editable(tabId) && addEntries(tabId, t, ''),
        ...nugetMenuItems(tabId, row, t),
        ...retargetMenuItem(tabId, t),
        editable(tabId) && {
          label: t('dotnet.dependencies.command'),
          icon: <ListOrdered size={ICON} />,
          onClick: () => useProjectDialogs.getState().openDependencies(tabId),
        },
        // Diagrams (issue #54).
        ...diagramMenuItems(tabId, row, t),
        kind === 'sln' && {
          label: t('dotnet.solution.menu.migrate'),
          icon: <Repeat size={ICON} />,
          onClick: () => void migrateSolution(tabId),
        },
        editable(tabId) && '-',
        editAsText(tabId, path, t),
        editable(tabId) && {
          label: t('dotnet.solution.menu.rename'),
          icon: <Pencil size={ICON} />,
          shortcut: 'renameFile',
          onClick: () => useExplorer.getState().setRenaming(tabId, row.key),
        },
        // The solution's folder alone: front-end work without the solution's projects.
        {
          label: t('explorer.menu.openAsFolder'),
          icon: <FolderOpen size={ICON} />,
          onClick: () => openAsWorkspace(tabId, ''),
        },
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
        ...gitMenuItems(tabId, { kind: 'solution', path }, t),
      ];
    }
    case 'attached': {
      const id = markedId(path) ?? '';
      return [
        ...newEntries(path),
        pasteEntry(path),
        '-',
        ...placeEntries(path),
        ...diagramMenuItems(tabId, row, t),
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
    case 'solution-folder': {
      const folder = row.solutionFolder ?? '';
      if (!editable(tabId) || !folder) return copyName(row.label);
      return [
        addEntries(tabId, t, folder),
        '-',
        {
          label: t('dotnet.solution.menu.renameFolder'),
          icon: <Pencil size={ICON} />,
          onClick: () =>
            useProjectDialogs.getState().openSolution({ kind: 'renameFolder', tabId, folder }),
        },
        {
          label: t('dotnet.solution.menu.remove'),
          icon: <FolderMinus size={ICON} />,
          danger: true,
          onClick: () => void removeFolder(tabId, folder, row.label),
        },
        '-',
        ...copyName(row.label),
      ];
    }
    case 'dependencies':
      return referenceMenuItems(tabId, row, t);
    case 'dep-package':
    case 'dep-group':
    case 'dep-project':
    case 'dep-assembly':
      // NuGet package manager (issue #35), references (issue #65).
      return [
        ...nugetMenuItems(tabId, row, t),
        ...referenceMenuItems(tabId, row, t),
        '-',
        ...copyName(row.label),
      ];
    case 'dep-framework':
      return copyName(row.label);
    case 'project': {
      const dir = dirOf(path);
      return [
        ...(row.projectKind && isEvaluable(row.projectKind)
          ? [...buildEntries(tabId, t, 'project', path), loadEntry(tabId, t, path), '-' as const]
          : []),
        ...newEntries(dir),
        pasteEntry(dir),
        '-',
        ...placeEntries(dir),
        editAsText(tabId, path, t),
        reveal(path),
        '-',
        ...paths(path),
        '-',
        ...(editable(tabId) && row.solutionFolder !== undefined
          ? [
              {
                label: t('dotnet.solution.menu.remove'),
                icon: <FileMinus size={ICON} />,
                danger: true,
                onClick: () => void removeProject(tabId, path, row.label),
              },
              '-' as const,
            ]
          : []),
        ...(row.projectKind && isEvaluable(row.projectKind)
          ? [
              ...nugetMenuItems(tabId, row, t),
              ...referenceMenuItems(tabId, row, t),
              ...retargetMenuItem(tabId, t, path),
            ]
          : []),
        ...diagramMenuItems(tabId, row, t),
        editable(tabId) &&
          row.projectKind &&
          isEvaluable(row.projectKind) && {
            label: t('dotnet.dependencies.command'),
            icon: <ListOrdered size={ICON} />,
            onClick: () => useProjectDialogs.getState().openDependencies(tabId, path),
          },
        row.projectKind &&
          isEvaluable(row.projectKind) && {
            label: t('explorer.menu.properties'),
            icon: <Settings2 size={ICON} />,
            shortcut: 'itemProperties',
            onClick: () => useProjectDialogs.getState().openProperties({ tabId, project: path }),
          },
        // The project file's history, blame and comparison (issue #75).
        ...gitMenuItems(tabId, { kind: 'file', path }, t),
      ];
    }
    case 'folder':
      return [
        ...newEntries(path),
        '-',
        ...editing(row, path),
        '-',
        ...placeEntries(path),
        ...diagramMenuItems(tabId, row, t),
        reveal(path),
        '-',
        ...paths(path),
      ];
    case 'file': {
      const target = filePropertiesTarget(tabId, path);
      return [
        {
          label: t('explorer.menu.open'),
          icon: <FileText size={ICON} />,
          onClick: () => {
            recordNavigation(tabId);
            useEditors.getState().open(tabId, path, { pin: true, focus: true });
          },
        },
        // An assembly: its types and members in the assembly explorer (ADR 0015).
        ...(isAssemblyFile(path)
          ? [
              {
                label: t('assemblies.explorerMenu'),
                icon: <Binary size={ICON} />,
                onClick: () => {
                  useLayout.getState().show('assemblies');
                  queueAssemblies([absolutePathOf(tabId, path)]);
                },
              },
            ]
          : []),
        // A solution or a project found in a folder: opened as a workspace of its own.
        ...(isWorkspaceFile(path)
          ? [
              {
                label: t('explorer.menu.openAsWorkspace'),
                icon: <FileCode2 size={ICON} />,
                onClick: () => openAsWorkspace(tabId, path),
              },
            ]
          : []),
        ...diagramMenuItems(tabId, row, t),
        // npm packages of a package.json, in the window of the NuGet manager.
        ...(path === 'package.json' || path.endsWith('/package.json')
          ? [
              {
                label: t('npm.menu'),
                icon: <Package size={ICON} />,
                onClick: () =>
                  useNpmPackages.getState().open({ tabId, project: path, view: 'installed' }),
              },
            ]
          : []),
        // T4 templates: Visual Studio's "Run Custom Tool".
        ...(/\.tt$/i.test(path)
          ? [
              {
                label: t('t4.runTool'),
                icon: <Play size={ICON} />,
                onClick: () => void import('../../store/t4').then((m) => m.transform(tabId, path)),
              },
            ]
          : []),
        // Sass and Less sheets: compiled by a compilerconfig.json (Web Compiler).
        ...(/\.(scss|sass|less)$/i.test(path)
          ? [
              {
                label: t('styles.add'),
                icon: <Palette size={ICON} />,
                onClick: () =>
                  void import('../../store/styleCompile').then((m) =>
                    m.addToCompilation(tabId, path),
                  ),
              },
            ]
          : []),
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
        ...devToolsMenuItems(tabId, path, t),
        '-',
        ...paths(path),
        // Build action, copy to the output…: a file of a .NET project.
        !!target && {
          label: t('explorer.menu.properties'),
          icon: <Settings2 size={ICON} />,
          shortcut: 'itemProperties',
          onClick: () => useProjectDialogs.getState().openFileProperties(target),
        },
        ...gitMenuItems(tabId, { kind: 'file', path }, t),
        // A solution item (Solution view, in a solution folder).
        ...(row.solutionFolder && editable(tabId)
          ? [
              '-' as const,
              {
                label: t('dotnet.solution.menu.removeItem'),
                icon: <FileMinus size={ICON} />,
                onClick: () => void removeItem(tabId, row.solutionFolder!, path),
              },
            ]
          : []),
      ];
    }
    default:
      return [];
  }
}
