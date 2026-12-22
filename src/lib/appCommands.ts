// Commands of the shell (workspace, panels), offered by the command palette and run by their
// shortcuts. Features register their own commands where they are mounted.
import {
  ArrowLeft,
  ArrowRight,
  Brush,
  Cable,
  CircleCheck,
  CircleX,
  Cpu,
  LibraryBig,
  Download,
  FolderOpen,
  FolderSymlink,
  Hammer,
  Import,
  Pilcrow,
  RotateCw,
  FileCode2,
  LayoutTemplate,
  PackageOpen,
  Plus,
  RotateCcw,
  Settings,
  ShieldCheck,
  Square,
  SquareTerminal,
  Upload,
  Usb,
  X,
  Boxes,
  Braces,
  Eye,
  Package,
  Bug,
  Database,
  Palette,
  Activity,
  Binary,
  StickyNote,
  Pencil,
} from 'lucide-react';
import { createElement } from 'react';
import { t, type Translate } from '../i18n';
import { openWorkspaceWithDialog } from '../components/shell/openWorkspace';
import { openAsWorkspace } from './fileActions';
import { queueAssemblies } from './assemblyQueue';
import { requestProfiledRun } from './profilerQueue';
import { attachFolder } from './attachActions';
import { useAiSettings } from '../store/aiSettings';
import { activeSketch, openSerialMonitor, useBoards } from '../store/boards';
import { buildActive, isBuildable, useBuild } from '../store/build';
import { useDebug } from '../store/debug';
import { useLayout } from '../store/layout';
import { useLsp } from '../store/lsp';
import { canStep, stepHistory } from '../store/navigationHistory';
import { focusSearch } from '../store/search';
import { toggleWhitespace, useSettings } from '../store/settings';
import { useSettingsDialog } from '../store/settingsDialog';
import { useSettingsImport } from '../store/settingsImport';
import { importVscodeWorkspace } from '../store/vscodeImport';
import { useUpdates } from '../store/updates';
import { attempt, notify } from '../store/toasts';
import { newTerminal } from '../store/terminal';
import { useEditors } from '../store/editors';
import { useNpmPackages } from '../store/npmPackages';
import { useTrust } from '../store/trust';
import { useWorkspace } from '../store/workspace';
import type { BuildAction } from './types';
import { backend } from './backend';
import { registerCommands, type Command } from './commands';
import { PANEL_IDS, type PanelId } from './panels';
import { shortcutText, type ShortcutId } from './shortcuts';

const icon = (component: typeof X) => createElement(component, { size: 15 });

/** Shortcut of the panels that have one (VS Code / Rider habits). */
/** The active tab shows a solution or a project (`dotnet build` has a target). */
const canBuild = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return isBuildable(tabs.find((tab) => tab.id === activeId)?.workspace);
};
const building = () => !!useBuild.getState().tabs[useWorkspace.getState().activeId]?.running;

const BUILD_ICONS: Record<BuildAction, typeof X> = {
  build: Hammer,
  rebuild: RotateCw,
  clean: Brush,
};

const PANEL_SHORTCUTS: Partial<Record<PanelId, ShortcutId>> = {
  explorer: 'toggleSidebar',
  output: 'togglePanel',
  search: 'findInFiles',
};

/** Registers the shell commands; returns the function that unregisters them. */
const activeWorkspace = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId)?.workspace ?? null;
};

export function registerShellCommands(): () => void {
  const workspace = (t: Translate) => t('shell.groups.workspace');
  const view = (t: Translate) => t('shell.groups.view');
  return registerCommands(
    {
      id: 'workspace.openFolder',
      label: (t) => t('shell.title.openFolder'),
      group: workspace,
      icon: icon(FolderOpen),
      run: () => openWorkspaceWithDialog('folder'),
    },
    {
      id: 'workspace.openSolution',
      label: (t) => t('shell.title.openSolution'),
      group: workspace,
      icon: icon(FileCode2),
      run: () => openWorkspaceWithDialog('solution'),
    },
    {
      id: 'workspace.trust',
      label: (t) => t('trust.command'),
      group: workspace,
      icon: icon(ShieldCheck),
      enabled: () => !!activeWorkspace(),
      run: () => useTrust.getState().review(),
    },
    {
      id: 'workspace.openAsFolder',
      label: (t) => t('explorer.menu.openAsFolder'),
      group: workspace,
      icon: icon(FolderOpen),
      // A solution or a project open: its folder alone, in a workspace of its own.
      enabled: () => {
        const kind = activeWorkspace()?.kind;
        return !!kind && kind !== 'folder';
      },
      run: () => openAsWorkspace(useWorkspace.getState().activeId, ''),
    },
    {
      id: 'workspace.attachFolder',
      label: (t) => t('explorer.attached.attach'),
      group: workspace,
      icon: icon(FolderSymlink),
      enabled: () => {
        const { tabs, activeId } = useWorkspace.getState();
        return !!tabs.find((tab) => tab.id === activeId)?.workspace;
      },
      run: () => attachFolder(useWorkspace.getState().activeId),
    },
    {
      id: 'workspace.newTab',
      label: (t) => t('shell.tabs.newTab'),
      group: workspace,
      icon: icon(Plus),
      shortcut: 'newWorkspaceTab',
      enabled: () => useSettings.getState().workspaceTabs,
      run: () => useWorkspace.getState().newTab(),
    },
    {
      // Notes (store/notes.ts): in the active main tab, the start page's included.
      id: 'notes.new',
      label: (t) => t('notes.commands.new'),
      group: (t) => t('notes.group'),
      icon: icon(StickyNote),
      shortcut: 'newNote',
      // The notes are a lazy chunk (vite.config.ts): loaded with the first one.
      run: async () => {
        const { useNotes } = await import('../store/notes');
        useNotes.getState().create(useWorkspace.getState().activeId);
      },
    },
    {
      id: 'workspace.closeTab',
      label: (t) => t('shell.tabs.close'),
      group: workspace,
      icon: icon(X),
      shortcut: 'closeWorkspaceTab',
      run: () => {
        const { activeId, close } = useWorkspace.getState();
        close(activeId);
      },
    },
    {
      // A name given in Baku (store/workspace.ts `aliases`), edited in place on the main tab.
      id: 'workspace.rename',
      label: (t) => t('shell.tabs.rename'),
      group: workspace,
      icon: icon(Pencil),
      enabled: () => {
        const { tabs, activeId } = useWorkspace.getState();
        return !!tabs.find((tab) => tab.id === activeId)?.path;
      },
      run: () => {
        const { activeId, setRenaming } = useWorkspace.getState();
        // After the palette closes (it gives the focus back on unmount).
        setTimeout(() => setRenaming(activeId), 0);
      },
    },
    {
      id: 'workspace.nextTab',
      label: (t) => t('shell.tabs.next'),
      group: workspace,
      shortcut: 'nextWorkspaceTab',
      enabled: () => useWorkspace.getState().tabs.length > 1,
      run: () => useWorkspace.getState().cycle(1),
    },
    {
      id: 'workspace.previousTab',
      label: (t) => t('shell.tabs.previous'),
      group: workspace,
      shortcut: 'previousWorkspaceTab',
      enabled: () => useWorkspace.getState().tabs.length > 1,
      run: () => useWorkspace.getState().cycle(-1),
    },
    ...PANEL_IDS.map((panel): Command => ({
      id: `view.${panel}`,
      label: (t) => t('shell.showPanel', { panel: t(`dock.panels.${panel}`) }),
      group: view,
      shortcut: PANEL_SHORTCUTS[panel],
      // The AI chat only once AI is turned on (issue #58).
      enabled: panel === 'ai' ? () => useAiSettings.getState().enabled : undefined,
      // A shortcut toggles its panel (shown, or closed when on screen); the palette shows it.
      // Find in files always shows its panel and focuses its query field (as in VS Code).
      run: panel === 'search' ? focusSearch : () => useLayout.getState().toggle(panel),
    })),
    // Navigation history across files (issue #41): Alt+← / Alt+→ (Visual Studio: Ctrl+- /
    // Ctrl+Shift+-), from the editor or anywhere else in the window.
    ...([-1, 1] as const).map((direction): Command => ({
      id: direction < 0 ? 'navigation.back' : 'navigation.forward',
      label: (t) => t(direction < 0 ? 'shell.navigation.back' : 'shell.navigation.forward'),
      group: (t) => t('shell.groups.go'),
      icon: icon(direction < 0 ? ArrowLeft : ArrowRight),
      shortcut: direction < 0 ? 'navigateBack' : 'navigateForward',
      enabled: () => canStep(useWorkspace.getState().activeId, direction),
      run: () => stepHistory(useWorkspace.getState().activeId, direction),
    })),
    {
      // Integrated terminal: a new one in the active tab, panel shown (store/terminal.ts).
      id: 'terminal.new',
      label: (t) => t('terminal.new'),
      group: view,
      icon: icon(SquareTerminal),
      shortcut: 'newTerminal',
      run: () => void newTerminal(),
    },
    // .NET build of the active tab (issue #23, store/build.ts).
    ...(['build', 'rebuild', 'clean'] as const).map((action): Command => ({
      id: `build.${action}`,
      label: (t) => t(`build.solution.${action}`),
      group: (t) => t('build.group'),
      icon: icon(BUILD_ICONS[action]),
      shortcut: action === 'build' ? 'build' : undefined,
      enabled: canBuild,
      run: () => void buildActive(action),
    })),
    {
      id: 'build.cancel',
      label: (t) => t('build.cancel'),
      group: (t) => t('build.group'),
      icon: icon(Square),
      enabled: building,
      run: () => useBuild.getState().cancel(useWorkspace.getState().activeId),
    },
    {
      // Reference assemblies and packages.config packages of .NET Framework projects.
      id: 'build.restoreNetfx',
      label: (t) => t('netfx.restore.action'),
      group: (t) => t('build.group'),
      icon: icon(PackageOpen),
      enabled: canBuild,
      run: async () => {
        const { restore } = await import('../store/netfx');
        await restore(useWorkspace.getState().activeId);
      },
    },
    {
      id: 'build.errors',
      label: (t) => t('build.showErrors'),
      group: (t) => t('build.group'),
      icon: icon(CircleX),
      run: () => useLayout.getState().show('errors'),
    },
    {
      // Settings of VS Code, Rider or Visual Studio (store/settingsImport.ts).
      id: 'app.importSettings',
      label: (t) => t('imports.settings.command'),
      icon: icon(Import),
      run: () => useSettingsImport.getState().show(),
    },
    {
      // `.vscode/launch.json` and `.vscode/tasks.json` of the active workspace.
      id: 'workspace.importVscode',
      label: (t) => t('imports.workspace.command'),
      group: workspace,
      icon: icon(Import),
      enabled: () =>
        !!useWorkspace.getState().tabs.find((tab) => tab.id === useWorkspace.getState().activeId)
          ?.workspace,
      run: () => importVscodeWorkspace(useWorkspace.getState().activeId),
    },
    {
      id: 'app.settings',
      label: (t) => t('shell.title.settings'),
      icon: icon(Settings),
      shortcut: 'settings',
      run: () => useSettingsDialog.getState().show(),
    },
    // Hidden symbols of the editor (issue #63); the editor's own shortcut toggles whitespace.
    {
      id: 'view.toggleWhitespace',
      label: (t) => t('editor.whitespace.toggle'),
      group: view,
      icon: icon(Pilcrow),
      hint: (t) => shortcutText('toggleWhitespace', t),
      run: toggleWhitespace,
    },
    {
      id: 'view.toggleInvisibleCharacters',
      label: (t) => t('editor.whitespace.toggleInvisible'),
      group: view,
      run: () =>
        useSettings
          .getState()
          .set({ invisibleCharacters: !useSettings.getState().invisibleCharacters }),
    },
    {
      // Action of the "new version" notification (issue #68): the update window.
      id: 'updates.show',
      label: (t) => t('updates.title'),
      icon: icon(Download),
      enabled: () => !!useUpdates.getState().info,
      run: () => useUpdates.getState().set({ dialog: true }),
    },
    {
      id: 'view.resetLayout',
      label: (t) => t('dock.reset'),
      group: view,
      icon: icon(LayoutTemplate),
      run: () => useLayout.getState().resetLayout(),
    },
    {
      // Language servers (issues #24–#26): the C# server of the active tab, started again.
      id: 'lsp.restart',
      label: (t) => t('editor.lsp.restart'),
      icon: icon(RotateCcw),
      run: () => {
        const { activeId } = useWorkspace.getState();
        for (const language of Object.keys(useLsp.getState().tabs[activeId] ?? { csharp: 0 }))
          void backend.lspRestart(activeId, language);
      },
    },
    {
      // Offline bundle of the language servers (`npm run tools:bundle`, ADR 0003).
      id: 'tools.import',
      label: (t) => t('editor.lsp.importBundle'),
      icon: icon(PackageOpen),
      run: async () => {
        const path = await backend.pickToolsBundle();
        if (!path) return;
        const names = await attempt(t('editor.lsp.importFailed'), () => backend.importTools(path));
        if (names) notify.success(t('editor.lsp.imported', { names: names.join(', ') }));
      },
    },
    // Boards of the Arduino ecosystem (ADR 0019): the sketch of the active tab.
    {
      id: 'boards.verify',
      label: (t) => t('boards.commands.verify'),
      group: (t) => t('boards.group'),
      icon: icon(CircleCheck),
      enabled: hasSketch,
      run: () => void useBoards.getState().verify(useWorkspace.getState().activeId),
    },
    {
      id: 'boards.upload',
      label: (t) => t('boards.commands.upload'),
      group: (t) => t('boards.group'),
      icon: icon(Upload),
      enabled: hasSketch,
      run: () => void useBoards.getState().upload(useWorkspace.getState().activeId),
    },
    {
      id: 'boards.debug',
      label: (t) => t('boards.commands.debug'),
      group: (t) => t('boards.group'),
      icon: icon(Bug),
      enabled: hasSketch,
      run: () => void useDebug.getState().startLaunch(useWorkspace.getState().activeId, 'sketch'),
    },
    {
      id: 'boards.debugTerminal',
      label: (t) => t('boards.commands.debugTerminal'),
      group: (t) => t('boards.group'),
      icon: icon(SquareTerminal),
      enabled: hasSketch,
      run: () => void useBoards.getState().debugInTerminal(useWorkspace.getState().activeId),
    },
    {
      id: 'boards.refreshPorts',
      label: (t) => t('boards.commands.refreshPorts'),
      group: (t) => t('boards.group'),
      icon: icon(RotateCw),
      enabled: hasSketch,
      run: () => void useBoards.getState().refreshPorts(useWorkspace.getState().activeId),
    },
    // Serial Monitor (ADR 0019, E-M2): any port, a sketch or not.
    {
      id: 'serial.open',
      label: (t) => t('serial.commands.open'),
      group: (t) => t('serial.group'),
      icon: icon(Cable),
      run: () => void openSerialMonitor(useWorkspace.getState().activeId),
    },
    {
      id: 'serial.show',
      label: (t) => t('serial.commands.show'),
      group: (t) => t('serial.group'),
      icon: icon(Cable),
      run: () => useLayout.getState().show('serial'),
    },
    {
      id: 'devices.show',
      label: (t) => t('devices.commands.show'),
      group: (t) => t('serial.group'),
      icon: icon(Usb),
      run: () => useLayout.getState().show('devices'),
    },
    {
      id: 'boards.installCli',
      label: (t) => t('boards.commands.installCli'),
      group: (t) => t('boards.group'),
      icon: icon(Cpu),
      enabled: () => hasSketch() && !boardsOf().status?.installed,
      run: () => void useBoards.getState().install(useWorkspace.getState().activeId),
    },
    {
      id: 'preview.show',
      label: (t) => t('preview.command'),
      group: (t) => t('preview.group'),
      icon: icon(Eye),
      enabled: () => !!activeWorkspace(),
      run: () => useLayout.getState().show('preview'),
    },
    {
      id: 't4.transform',
      label: (t) => t('t4.transform'),
      group: (t) => t('t4.group'),
      icon: icon(FileCode2),
      enabled: () => {
        const { activeId } = useWorkspace.getState();
        return /\.tt$/i.test(useEditors.getState().tabs[activeId]?.active ?? '');
      },
      run: async () => {
        const { activeId } = useWorkspace.getState();
        const active = useEditors.getState().tabs[activeId]?.active;
        if (!active) return;
        const { transform } = await import('../store/t4');
        await transform(activeId, active);
      },
    },
    {
      id: 't4.transformAll',
      label: (t) => t('t4.transformAll'),
      group: (t) => t('t4.group'),
      icon: icon(FileCode2),
      enabled: () => !!activeWorkspace(),
      run: async () => {
        const { transformAll } = await import('../store/t4');
        await transformAll(useWorkspace.getState().activeId);
      },
    },
    {
      id: 'styles.compileAll',
      label: (t) => t('styles.compileAll'),
      group: (t) => t('styles.group'),
      icon: icon(Palette),
      enabled: () => !!activeWorkspace(),
      run: async () => {
        const { compileAll } = await import('../store/styleCompile');
        await compileAll(useWorkspace.getState().activeId);
      },
    },
    {
      id: 'styles.add',
      label: (t) => t('styles.addCommand'),
      group: (t) => t('styles.group'),
      icon: icon(Palette),
      enabled: () => {
        const { activeId } = useWorkspace.getState();
        return /\.(scss|sass|less)$/i.test(useEditors.getState().tabs[activeId]?.active ?? '');
      },
      run: async () => {
        const { activeId } = useWorkspace.getState();
        const active = useEditors.getState().tabs[activeId]?.active;
        if (!active) return;
        const { addToCompilation } = await import('../store/styleCompile');
        await addToCompilation(activeId, active);
      },
    },
    {
      id: 'npm.manage',
      label: (t) => t('npm.command'),
      group: (t) => t('npm.group'),
      icon: icon(Package),
      enabled: () => !!activeWorkspace(),
      run: () => {
        const { activeId } = useWorkspace.getState();
        const active = useEditors.getState().tabs[activeId]?.active ?? undefined;
        useNpmPackages.getState().open({
          tabId: activeId,
          view: 'installed',
          project: active?.endsWith('package.json') ? active : undefined,
        });
      },
    },
    {
      id: 'stack.analyze',
      label: (t) => t('stack.command'),
      group: (t) => t('stack.group'),
      icon: icon(Bug),
      run: async () => {
        const { useStackTrace } = await import('../store/stackTrace');
        const { looksLikeStackTrace } = await import('./stackTrace');
        // A trace in the clipboard is analysed at once.
        const clip = await navigator.clipboard.readText().catch(() => '');
        useStackTrace.getState().show(looksLikeStackTrace(clip) ? clip : undefined);
      },
    },
    {
      id: 'scratch.newCsharp',
      label: (t) => t('scratch.commands.newCsharp'),
      group: (t) => t('scratch.group'),
      icon: icon(Braces),
      enabled: () => !!activeWorkspace(),
      run: async () => {
        const { newScratch } = await import('../store/scratch');
        const workspace = activeWorkspace();
        if (workspace) void newScratch(useWorkspace.getState().activeId, workspace.root, 'csharp');
      },
    },
    {
      id: 'scratch.newSql',
      label: (t) => t('scratch.commands.newSql'),
      group: (t) => t('scratch.group'),
      icon: icon(Database),
      enabled: () => !!activeWorkspace(),
      run: async () => {
        const { newScratch } = await import('../store/scratch');
        const workspace = activeWorkspace();
        if (workspace) void newScratch(useWorkspace.getState().activeId, workspace.root, 'sql');
      },
    },
    {
      id: 'scratch.show',
      label: (t) => t('scratch.commands.show'),
      group: (t) => t('scratch.group'),
      icon: icon(Braces),
      run: () => useLayout.getState().show('scratch'),
    },
    {
      id: 'aspire.show',
      label: (t) => t('aspire.commands.show'),
      group: (t) => t('aspire.group'),
      icon: icon(Boxes),
      enabled: () =>
        !!useWorkspace.getState().tabs.find((tab) => tab.id === useWorkspace.getState().activeId)
          ?.workspace,
      run: () => useLayout.getState().show('aspire'),
    },
    {
      id: 'profiler.show',
      label: (t) => t('profiler.command'),
      group: (t) => t('profiler.group'),
      icon: icon(Activity),
      // The panel (lazy) loads its store and the process list: nothing of it at start-up.
      run: () => useLayout.getState().show('profiler'),
    },
    {
      id: 'profiler.run',
      label: (t) => t('profiler.commandRun'),
      group: (t) => t('profiler.group'),
      icon: icon(Activity),
      enabled: () => !!activeWorkspace()?.solution.nodes.length,
      // The panel (lazy) takes the request (lib/profilerQueue.ts) and follows the process.
      run: () => {
        useLayout.getState().show('profiler');
        requestProfiledRun(useWorkspace.getState().activeId);
      },
    },
    {
      id: 'assemblies.show',
      label: (t) => t('assemblies.command'),
      group: (t) => t('assemblies.group'),
      icon: icon(Binary),
      run: () => useLayout.getState().show('assemblies'),
    },
    {
      id: 'assemblies.open',
      label: (t) => t('assemblies.openCommand'),
      group: (t) => t('assemblies.group'),
      icon: icon(Binary),
      run: async () => {
        const picked = await backend.pickFiles(activeWorkspace()?.root ?? '', 'assembly');
        if (!picked?.length) return;
        useLayout.getState().show('assemblies');
        queueAssemblies(picked);
      },
    },
    {
      id: 'boards.manager',
      label: (t) => t('boards.commands.manager'),
      group: (t) => t('boards.group'),
      icon: icon(Cpu),
      run: () => {
        useLayout.getState().show('boards');
        void useBoards.getState().loadCores(useWorkspace.getState().activeId);
      },
    },
    {
      id: 'boards.libraries',
      label: (t) => t('boards.commands.libraries'),
      group: (t) => t('boards.group'),
      icon: icon(LibraryBig),
      run: () => useLayout.getState().show('libraries'),
    },
    {
      id: 'boards.updateIndex',
      label: (t) => t('boards.commands.updateIndex'),
      group: (t) => t('boards.group'),
      icon: icon(Cpu),
      enabled: () => hasSketch() && !!boardsOf().status?.installed,
      run: () => attempt(t('boards.loadFailed'), () => backend.boards.updateIndex()),
    },
  );
}

/** Boards state of the active tab. */
const boardsOf = () => useBoards.getState().tabs[useWorkspace.getState().activeId];
/** The active tab's workspace has a sketch (ADR 0019). */
const hasSketch = () => {
  const state = boardsOf();
  const path = useWorkspace.getState().tabs.find((t) => t.id === useWorkspace.getState().activeId)
    ?.workspace?.path;
  return !!state && !!activeSketch(state, useBoards.getState().choices[path ?? ''] ?? NO_CHOICE);
};
const NO_CHOICE = { sketch: null, fqbn: {}, port: {} };
