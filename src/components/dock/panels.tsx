// From Loginu d1cbe0a `src/components/dock/panels.tsx` (registry pattern); differences: English
// comments, Baku panels, `component` optional (a placeholder until each panel is built).
import {
  CircleDot,
  CircleX,
  Eye,
  FlaskConical,
  Layers,
  SquareChevronRight,
  Variable,
  BookOpen,
  GitPullRequest,
  Ticket,
  FolderTree,
  ListTodo,
  Puzzle,
  ShieldAlert,
  ListTree,
  ScrollText,
  Search,
  SquareTerminal,
  type LucideIcon,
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

// Tests panel (issue #45), loaded when first shown.
const TestsPanel = lazyPanel(() =>
  import('../tests/TestsPanel').then((m) => ({ default: m.TestsPanel })),
);

// Plugins (issue #53): findings and the plugins' views, loaded when first shown.
const FindingsPanel = lazyPanel(() => import('../../plugins/ui/FindingsPanel'));
const PluginViewsPanel = lazyPanel(() => import('../../plugins/ui/PluginViewsPanel'));
// Integrations (issue #49): Jira, GitHub, Confluence, loaded when first shown.
const JiraPanel = lazyPanel(() =>
  import('../connectors/JiraPanel').then((m) => ({ default: m.JiraPanel })),
);
const GitHubPanel = lazyPanel(() =>
  import('../connectors/GitHubPanel').then((m) => ({ default: m.GitHubPanel })),
);
const ConfluencePanel = lazyPanel(() =>
  import('../connectors/ConfluencePanel').then((m) => ({ default: m.ConfluencePanel })),
);

/** Props of a panel component. */
export interface PanelProps {
  id: PanelId;
  /** Docking zone, to adapt the layout (in width on the sides, in height at the bottom). */
  zone: Zone;
}

export interface PanelDefinition {
  titleKey: MessageKey;
  icon: LucideIcon;
  /** Content of the panel; absent: `PlaceholderPanel` (not built yet). */
  component?: ComponentType<PanelProps>;
  /** Milestone of the specification that brings the panel (shown by the placeholder). */
  milestone?: string;
}

/**
 * Registry of the panels. Adding one: its id in `PANEL_IDS` and its default place in
 * `DEFAULT_DOCKING` (lib/panels.ts), its entry here, its title in the `dock` locale zone. Heavy
 * panels load their heavy part with `React.lazy` (terminal: xterm.js).
 */
export const PANELS: Record<PanelId, PanelDefinition> = {
  explorer: { titleKey: 'dock.panels.explorer', icon: FolderTree, component: ExplorerPanel },
  search: { titleKey: 'dock.panels.search', icon: Search, component: SearchPanel },
  outline: { titleKey: 'dock.panels.outline', icon: ListTree, milestone: 'M3' },
  // Output of the tasks and builds, rendered by the Bestiaire kit (`@bestiaire/log-render`).
  output: { titleKey: 'dock.panels.output', icon: ScrollText, component: OutputPanel },
  errors: { titleKey: 'dock.panels.errors', icon: CircleX, component: ErrorListPanel },
  // Light shell: xterm.js is only loaded with the first terminal (TerminalView, `React.lazy`).
  terminal: { titleKey: 'dock.panels.terminal', icon: SquareTerminal, component: TerminalPanel },
  tasks: { titleKey: 'dock.panels.tasks', icon: ListTodo, component: TasksPanel },
  tests: { titleKey: 'dock.panels.tests', icon: FlaskConical, component: TestsPanel },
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
  jira: { titleKey: 'dock.panels.jira', icon: Ticket, component: JiraPanel },
  github: { titleKey: 'dock.panels.github', icon: GitPullRequest, component: GitHubPanel },
  confluence: { titleKey: 'dock.panels.confluence', icon: BookOpen, component: ConfluencePanel },
};
