import { MotionConfig } from 'motion/react';
import { lazy, Suspense, useEffect } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmHost } from './components/ConfirmHost';
import { DragGhost } from './components/DragGhost';
import { ContextMenu } from './components/Menu';
import { Toasts } from './components/Toasts';
import { SeasonalLayer } from './components/seasons/SeasonalLayer';
import { TooltipLayer } from './components/TooltipLayer';
import { Dock } from './components/dock/Dock';
import { WorkspaceCenter } from './components/editor/WorkspaceCenter';
import { StatusBar } from './components/shell/StatusBar';
import { TrustHost } from './components/shell/TrustHost';
import { TitleBar } from './components/shell/TitleBar';
import { startHelp } from './help/commands';
import { useCommandShortcuts } from './hooks/useCommandShortcuts';
import { useAnimations, useTheme } from './hooks/useTheme';
import { registerShellCommands } from './lib/appCommands';
import { registerDebugCommands } from './lib/debugCommands';
import { registerProjectCommands } from './lib/projectCommands';
import { registerTestCommands } from './lib/tests/commands';
import { useBreakpoints } from './store/breakpoints';
import { useDebug } from './store/debug';
import { useLaunchConfigs } from './store/launchConfigs';
import { useArgumentSets } from './store/argumentSets';
import { useHelp } from './store/help';
import { useNewFile } from './store/newFile';
import { useProjectDialogs } from './store/projectDialogs';
import { useRename } from './store/rename';
import { useSettings } from './store/settings';
import { useSettingsDialog } from './store/settingsDialog';
import { useSettingsImport } from './store/settingsImport';
import { startAspireWatch } from './store/aspireWatch';
import { useStackTrace } from './store/stackTrace';
import { useTransformPreview } from './store/transformPreview';
import { startLaunchPaths } from './store/launchPaths';
import { useLocalHistory } from './store/localHistory';
import { useActiveTab, useWorkspace } from './store/workspace';
// NuGet package manager (issue #35): commands, and its window on first use.
import { NuGetHost } from './components/nuget/NuGetHost';
import { DiagramHost } from './components/diagrams/DiagramHost';
import { EfHost } from './components/ef/EfHost';
import { RetargetHost } from './components/retarget/RetargetHost';
import { ReferenceHost } from './components/explorer/ReferenceHost';
// Plugins (issue #53): host loaded once idle, workers on their activation events.
import { PluginsHost } from './plugins/PluginsHost';
import { SearchEverywhereHost } from './components/search/SearchEverywhereHost';
// Design pattern templates (issue #55): palette command, dialog on first use.
import { PatternHost } from './components/templates/PatternHost';
import { Wf3Host } from './components/wf3/Wf3Host';
// AI chat (issue #58): palette commands once AI is on; the panel itself is lazy.
import { AiHost } from './components/ai/AiHost';
import { GitHost } from './components/git/GitHost';
import { DevToolsHost } from './components/devtools/DevToolsHost';

// Heavy views, rarely opened: loaded on first use (React tip: `lazy` + `Suspense`).
const SettingsDialog = lazy(() => import('./components/settings/SettingsDialog'));
// React tip: `lazy` loads the help (dialog and texts) on its first opening, not at start-up.
// "New file" of the explorer (issue #31): templates and their dialog, on first use.
const NewFileDialog = lazy(() => import('./components/explorer/NewFileDialog'));
// Rename symbol (issue #41): its preview dialog, on the first rename.
// Project properties and solution editing (issues #33, #34): their windows, on first use.
const ProjectDialogs = lazy(() => import('./components/dotnet/ProjectDialogs'));
const RenameDialog = lazy(() => import('./components/editor/RenameDialog'));
// Debugging (issue #42): the breakpoint editor and the process picker, on first use.
const BreakpointDialog = lazy(() => import('./components/debug/BreakpointDialog'));
const AttachDialog = lazy(() => import('./components/debug/AttachDialog'));
const ExceptionSettingsDialog = lazy(() => import('./components/debug/ExceptionSettingsDialog'));
const LaunchConfigDialog = lazy(() => import('./components/debug/LaunchConfigDialog'));
const ArgumentSetsDialog = lazy(() => import('./components/debug/ArgumentSetsDialog'));
// Import of another IDE's settings: loaded when it is first opened.
const ImportSettingsDialog = lazy(() => import('./components/settings/ImportSettingsDialog'));
// Local history of a file: loaded when it is first opened.
const LocalHistoryDialog = lazy(() => import('./components/editor/LocalHistoryDialog'));
const StackTraceDialog = lazy(() => import('./components/stack/StackTraceDialog'));
const TransformPreviewDialog = lazy(() => import('./components/editor/TransformPreviewDialog'));
const HelpDialog = lazy(() =>
  import('./components/help/HelpDialog').then((m) => ({ default: m.HelpDialog })),
);

/** Application shell: title bar, dock panels around the centre (start page until the editor), status bar. */
export function App() {
  // Applies the theme, accessibility settings and text size on <html>.
  useTheme();
  // Keyboard shortcuts of the registered commands (lib/commands.ts).
  useCommandShortcuts();
  const animations = useAnimations();
  const language = useSettings((s) => s.language);
  const tab = useActiveTab();
  const settingsOpened = useSettingsDialog((s) => s.open);
  const helpLoaded = useHelp((s) => s.loaded);
  const newFileLoaded = useNewFile((s) => s.loaded);
  const renameLoaded = useRename((s) => s.loaded);
  const projectDialogsLoaded = useProjectDialogs((s) => s.loaded);
  const editingBreakpoint = useBreakpoints((s) => s.editing !== null);
  const attaching = useDebug((s) => s.attachTab !== null);
  const editingExceptions = useBreakpoints((s) => s.exceptionsOf !== null);
  const editingLaunch = useLaunchConfigs((s) => s.editing !== null);
  const editingArguments = useArgumentSets((s) => s.editing !== null);
  const importingSettings = useSettingsImport((s) => s.open);
  const showingHistory = useLocalHistory((s) => s.target !== null);
  const showingStack = useStackTrace((s) => s.open);
  const showingTransform = useTransformPreview((s) => s.target !== null);

  // React tip: the effect returns the unregister function, called when the shell unmounts.
  useEffect(registerShellCommands, []);
  // Debugging commands: start, stop, steps, breakpoints (F5, F9, F10… of the keymap).
  useEffect(registerDebugCommands, []);
  // .NET projects and solutions: properties, new / existing project, folders, .slnx.
  useEffect(registerProjectCommands, []);
  // Unit tests: run all, failed, current file (issue #45).
  useEffect(registerTestCommands, []);
  // Help commands (F1), and the release notes after an update.
  useEffect(startHelp, []);
  // `baku .`, a solution opened from the file manager, a second launch (store/launchPaths.ts).
  useEffect(startLaunchPaths, []);
  useEffect(startAspireWatch, []);
  // Notes: the list, and "Notes: open …" in the palette for each (store/notes.ts, a lazy chunk:
  // loaded after start-up).
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    void import('./store/notes').then(({ startNotes }) => {
      if (!gone) stop = startNotes(() => useWorkspace.getState().activeId);
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  // The document language follows the UI language (screen readers, hyphenation).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    // React tip: `MotionConfig` sets every `motion` animation of the tree below: none when the
    // animations are off (setting, or "reduce motion" of the system).
    <MotionConfig reducedMotion={animations ? 'never' : 'always'}>
      <div className="shell">
        <TitleBar />
        <div className="shell-body">
          <Dock center={<WorkspaceCenter key={tab.id} tab={tab} />} />
        </div>
        <StatusBar />
      </div>
      <DragGhost />
      {/* Sky of the "Seasons" themes and wishes of the day (@bestiaire/seasons). */}
      <SeasonalLayer />
      {/* Hosts of the UI kit: invisible until something shows a toast, a menu, a confirmation,
          a tooltip or the command palette. */}
      <Toasts />
      <TrustHost />
      <ConfirmHost />
      <ContextMenu />
      <CommandPalette />
      <TooltipLayer />
      {settingsOpened && (
        <Suspense fallback={null}>
          <SettingsDialog />
        </Suspense>
      )}
      {newFileLoaded && (
        <Suspense fallback={null}>
          <NewFileDialog />
        </Suspense>
      )}
      {projectDialogsLoaded && (
        <Suspense fallback={null}>
          <ProjectDialogs />
        </Suspense>
      )}
      <NuGetHost />
      <DiagramHost />
      <EfHost />
      <RetargetHost />
      <ReferenceHost />
      <PluginsHost />
      <SearchEverywhereHost />
      <PatternHost />
      <Wf3Host />
      <AiHost />
      <GitHost />
      <DevToolsHost />
      {renameLoaded && (
        <Suspense fallback={null}>
          <RenameDialog />
        </Suspense>
      )}
      {editingBreakpoint && (
        <Suspense fallback={null}>
          <BreakpointDialog />
        </Suspense>
      )}
      {attaching && (
        <Suspense fallback={null}>
          <AttachDialog />
        </Suspense>
      )}
      {editingExceptions && (
        <Suspense fallback={null}>
          <ExceptionSettingsDialog />
        </Suspense>
      )}
      {editingLaunch && (
        <Suspense fallback={null}>
          <LaunchConfigDialog />
        </Suspense>
      )}
      {editingArguments && (
        <Suspense fallback={null}>
          <ArgumentSetsDialog />
        </Suspense>
      )}
      {showingHistory && (
        <Suspense fallback={null}>
          <LocalHistoryDialog />
        </Suspense>
      )}
      {showingTransform && (
        <Suspense fallback={null}>
          <TransformPreviewDialog />
        </Suspense>
      )}
      {showingStack && (
        <Suspense fallback={null}>
          <StackTraceDialog />
        </Suspense>
      )}
      {importingSettings && (
        <Suspense fallback={null}>
          <ImportSettingsDialog />
        </Suspense>
      )}
      {helpLoaded && (
        <Suspense fallback={null}>
          <HelpDialog />
        </Suspense>
      )}
    </MotionConfig>
  );
}
