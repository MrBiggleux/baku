import { dockGroup, type Docking } from './docking';

/**
 * Tool panels of Baku and their default place (the docking model itself, `lib/docking.ts`, knows
 * no panel). Adding a panel: its id here, its place in `DEFAULT_DOCKING`, then its entry in
 * `components/dock/panels.tsx` (title, icon, component) and its title in the `dock` locale zone.
 */
export const PANEL_IDS = [
  'explorer',
  'search',
  'outline',
  'output',
  'errors',
  'terminal',
  'tasks',
  // Unit tests (issue #45), and the coverage of their runs (issue #77).
  'tests',
  'coverage',
  // Entity Framework manager (ADR 0018).
  'ef',
  // Windows Workflow Foundation 3 migration assistant (ADR 0020): the WF3 projects.
  'wf3',
  // Boards manager of the Arduino ecosystem (ADR 0019): the cores.
  'boards',
  // Library manager of the boards (ADR 0019, E-M3): libraries, examples, includes.
  'libraries',
  // Serial Monitor and Plotter of the boards (ADR 0019, E-M2).
  'serial',
  // USB devices with their serial ports, updated on hotplug (E-M2).
  'devices',
  // Live component preview (React, Angular, AngularJS), beside the editor.
  'preview',
  // C# scratches and the SQL console: the results of the scratch shown.
  'scratch',
  // .NET Aspire: the AppHost's resources, its dashboard, attach to a service.
  'aspire',
  // Profiler (ADR 0012): live counters, CPU flame graph, GC heap snapshots, AI analysis.
  'profiler',
  // Assembly explorer (ADR 0015): types and members of assemblies, decompiled to C# or IL.
  'assemblies',
  // Debugging (issue #42).
  'variables',
  'watch',
  'callStack',
  'breakpoints',
  'debugConsole',
  // Plugins (issue #53): findings (CodeQL, SonarQube…) and the plugins' views.
  'findings',
  'pluginViews',
  // Log sources: files, folders, network streams and traces (issue #60).
  'logs',
  // AI chat (issue #58): closed until asked for, off until AI is turned on.
  'ai',
] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const isPanelId = (value: unknown): value is PanelId =>
  typeof value === 'string' && (PANEL_IDS as readonly string[]).includes(value);

export const DEFAULT_DOCKING: Docking<PanelId> = {
  zones: {
    left: [
      dockGroup('left', [
        'explorer',
        'search',
        'ef',
        'wf3',
        'boards',
        'libraries',
        'devices',
        'aspire',
        'assemblies',
      ]),
    ],
    right: [dockGroup('right', ['outline', 'pluginViews', 'ai', 'preview'])],
    bottom: [
      dockGroup('bottom', [
        'output',
        'errors',
        'terminal',
        'tasks',
        'tests',
        'coverage',
        'debugConsole',
        'findings',
        'logs',
        'scratch',
        'profiler',
        'serial',
      ]),
      // As Visual Studio: Locals and Watch on the left, Call Stack and Breakpoints on the
      // right, next to the output (closed until a session needs them).
      dockGroup('debug-values', ['variables', 'watch']),
      dockGroup('debug-stack', ['callStack', 'breakpoints']),
    ],
    footer: [],
  },
  // Outline and the debugging panels: closed until they are asked for (the right zone stays
  // hidden; the debug groups appear when the program first stops).
  hidden: [
    'outline',
    // Shown by the first run with coverage.
    'coverage',
    // Shown from the palette ("Entity Framework: show the panel").
    'ef',
    // Shown from the palette, or by a WF3 project's menu.
    'wf3',
    // Shown from the palette ("Boards: manage the cores").
    'boards',
    // Shown from the palette ("Boards: manage the libraries").
    'libraries',
    // Shown by "Serial Monitor: open the board's port" (palette, boards toolbar).
    'serial',
    // Shown from the palette or the Serial Monitor ("USB Devices: show the list").
    'devices',
    // Shown from the palette ("Preview: show the component preview").
    'preview',
    // Shown by the first run of a scratch.
    'scratch',
    // Shown from the palette ("Aspire: show the panel").
    'aspire',
    // Shown from the palette or the title bar ("Profiler: open the profiler").
    'profiler',
    // Shown from the palette or the explorer ("Open in the assembly explorer").
    'assemblies',
    'variables',
    'watch',
    'callStack',
    'breakpoints',
    'debugConsole',
    'findings',
    'pluginViews',
    'logs',
    'ai',
  ],
  collapsed: [],
};
