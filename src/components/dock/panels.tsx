// From Loginu d1cbe0a `src/components/dock/panels.tsx` (registry pattern); differences: English
// comments, Baku panels.
import {
  Activity,
  Cpu,
  LibraryBig,
  CircleDot,
  CircleX,
  Eye,
  FlaskConical,
  ChartPie,
  Database,
  Workflow,
  Layers,
  SquareChevronRight,
  Variable,
  FolderTree,
  ListTodo,
  Puzzle,
  Radio,
  ShieldAlert,
  Sparkles,
  ListTree,
  ScrollText,
  Search,
  SquareTerminal,
  type LucideIcon,
  Boxes,
  Cable,
  Usb,
  Braces,
  Binary,
} from 'lucide-react';
import { lazy, Suspense, type ComponentType } from 'react';
import type { MessageKey } from '../../i18n';
import type { Zone } from '../../lib/docking';
import type { PanelId } from '../../lib/panels';
import { ExplorerPanel } from '../explorer/ExplorerPanel';
import { TerminalPanel } from '../terminal/TerminalPanel';
import { SearchPanel } from '../search/SearchPanel';
import { OutputPanel } from '../output/OutputPanel';
import { ErrorListPanel } from '../build/ErrorListPanel';
import { TasksPanel } from '../tasks/TasksPanel';

/** A panel loaded on first display (React tip: `lazy` + `Suspense`: not on the start-up path). */
function lazyPanel(
  load: () => Promise<{ default: ComponentType<PanelProps> }>,
): ComponentType<PanelProps> {
  const Panel = lazy(load);
  return function LazyPanel(props: PanelProps) {
    return (
      <Suspense fallback={null}>
        <Panel {...props} />
      </Suspense>
    );
  };
}

// Debugging panels (issue #42), loaded with the first one shown.
const VariablesPanel = lazyPanel(() =>
  import('../debug/VariablesPanel').then((m) => ({ default: m.VariablesPanel })),
);
const WatchPanel = lazyPanel(() =>
  import('../debug/WatchPanel').then((m) => ({ default: m.WatchPanel })),
);
const CallStackPanel = lazyPanel(() =>
  import('../debug/CallStackPanel').then((m) => ({ default: m.CallStackPanel })),
);
const BreakpointsPanel = lazyPanel(() =>
  import('../debug/BreakpointsPanel').then((m) => ({ default: m.BreakpointsPanel })),
);
const DebugConsolePanel = lazyPanel(() =>
  import('../debug/DebugConsolePanel').then((m) => ({ default: m.DebugConsolePanel })),
);

// Entity Framework panel (ADR 0018), loaded when first shown.
const EfPanel = lazyPanel(() => import('../ef/EfPanel'));
// WF3 migration assistant (ADR 0020), loaded when first shown.
const Wf3Panel = lazyPanel(() => import('../wf3/Wf3Panel'));
// Boards manager (ADR 0019), loaded when first shown.
const BoardsPanel = lazyPanel(() => import('../boards/BoardsPanel'));
// Library manager (ADR 0019, E-M3), loaded when first shown.
const LibrariesPanel = lazyPanel(() => import('../boards/LibrariesPanel'));
// Serial Monitor and Plotter (ADR 0019, E-M2), loaded when first shown.
const SerialPanel = lazyPanel(() => import('../serial/SerialPanel'));
// USB devices (E-M2), loaded when first shown.
const DevicesPanel = lazyPanel(() => import('../serial/DevicesPanel'));
// Profiler (ADR 0012): loaded when first shown, with the kit's flame graph.
const ProfilerPanel = lazyPanel(() => import('../profiler/ProfilerPanel'));
const AssembliesPanel = lazyPanel(() => import('../assemblies/AssembliesPanel'));
// Live component preview, loaded when first shown.
const PreviewPanel = lazyPanel(() => import('../preview/PreviewPanel'));
// Results of the C# scratches and SQL queries, loaded when first shown.
const ScratchPanel = lazyPanel(() => import('../scratch/ScratchPanel'));
// .NET Aspire panel, loaded when first shown.
const AspirePanel = lazyPanel(() => import('../aspire/AspirePanel'));
// Coverage panel (issue #77), loaded when first shown.
const CoveragePanel = lazyPanel(() => import('../coverage/CoveragePanel'));
// Tests panel (issue #45), loaded when first shown.
const TestsPanel = lazyPanel(() =>
  import('../tests/TestsPanel').then((m) => ({ default: m.TestsPanel })),
);

// Log sources and traces (issue #60), loaded when first shown.
const LogsPanel = lazyPanel(() => import('../logs/LogsPanel'));

// Plugins (issue #53): findings and the plugins' views, loaded when first shown.
const FindingsPanel = lazyPanel(() => import('../../plugins/ui/FindingsPanel'));
const PluginViewsPanel = lazyPanel(() => import('../../plugins/ui/PluginViewsPanel'));

// Outline (issue #70), loaded when first shown.
const OutlinePanel = lazyPanel(() => import('../outline/OutlinePanel'));

// AI chat (issue #58): the panel, its store and the kit's AI layer, loaded when first shown.
const AiPanel = lazyPanel(() => import('../ai/aiEntry').then((m) => ({ default: m.AiPanel })));

/** Props of a panel component. */
export interface PanelProps {
  id: PanelId;
  /** Docking zone, to adapt the layout (in width on the sides, in height at the bottom). */
  zone: Zone;
}

export interface PanelDefinition {
  titleKey: MessageKey;
  icon: LucideIcon;
  component: ComponentType<PanelProps>;
}

/**
 * Registry of the panels. Adding one: its id in `PANEL_IDS` and its default place in
 * `DEFAULT_DOCKING` (lib/panels.ts), its entry here, its title in the `dock` locale zone. Heavy
 * panels load their heavy part with `React.lazy` (terminal: xterm.js).
 */
export const PANELS: Record<PanelId, PanelDefinition> = {
  explorer: { titleKey: 'dock.panels.explorer', icon: FolderTree, component: ExplorerPanel },
  search: { titleKey: 'dock.panels.search', icon: Search, component: SearchPanel },
  // Symbols of the active document (issue #70).
  outline: { titleKey: 'dock.panels.outline', icon: ListTree, component: OutlinePanel },
  // Output of the tasks and builds, rendered by the Bestiaire kit (`@bestiaire/log-render`).
  output: { titleKey: 'dock.panels.output', icon: ScrollText, component: OutputPanel },
  errors: { titleKey: 'dock.panels.errors', icon: CircleX, component: ErrorListPanel },
  // Light shell: xterm.js is only loaded with the first terminal (TerminalView, `React.lazy`).
  terminal: { titleKey: 'dock.panels.terminal', icon: SquareTerminal, component: TerminalPanel },
  tasks: { titleKey: 'dock.panels.tasks', icon: ListTodo, component: TasksPanel },
  tests: { titleKey: 'dock.panels.tests', icon: FlaskConical, component: TestsPanel },
  coverage: { titleKey: 'dock.panels.coverage', icon: ChartPie, component: CoveragePanel },
  ef: { titleKey: 'dock.panels.ef', icon: Database, component: EfPanel },
  wf3: { titleKey: 'dock.panels.wf3', icon: Workflow, component: Wf3Panel },
  boards: { titleKey: 'dock.panels.boards', icon: Cpu, component: BoardsPanel },
  libraries: {
    titleKey: 'dock.panels.libraries',
    icon: LibraryBig,
    component: LibrariesPanel,
  },
  serial: { titleKey: 'dock.panels.serial', icon: Cable, component: SerialPanel },
  devices: { titleKey: 'dock.panels.devices', icon: Usb, component: DevicesPanel },
  aspire: { titleKey: 'dock.panels.aspire', icon: Boxes, component: AspirePanel },
  scratch: { titleKey: 'dock.panels.scratch', icon: Braces, component: ScratchPanel },
  preview: { titleKey: 'dock.panels.preview', icon: Eye, component: PreviewPanel },
  profiler: { titleKey: 'dock.panels.profiler', icon: Activity, component: ProfilerPanel },
  assemblies: {
    titleKey: 'dock.panels.assemblies',
    icon: Binary,
    component: AssembliesPanel,
  },
  variables: { titleKey: 'dock.panels.variables', icon: Variable, component: VariablesPanel },
  watch: { titleKey: 'dock.panels.watch', icon: Eye, component: WatchPanel },
  callStack: { titleKey: 'dock.panels.callStack', icon: Layers, component: CallStackPanel },
  breakpoints: {
    titleKey: 'dock.panels.breakpoints',
    icon: CircleDot,
    component: BreakpointsPanel,
  },
  debugConsole: {
    titleKey: 'dock.panels.debugConsole',
    icon: SquareChevronRight,
    component: DebugConsolePanel,
  },
  findings: { titleKey: 'dock.panels.findings', icon: ShieldAlert, component: FindingsPanel },
  pluginViews: { titleKey: 'dock.panels.pluginViews', icon: Puzzle, component: PluginViewsPanel },
  logs: { titleKey: 'dock.panels.logs', icon: Radio, component: LogsPanel },
  ai: { titleKey: 'dock.panels.ai', icon: Sparkles, component: AiPanel },
};
