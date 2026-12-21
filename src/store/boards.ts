// Boards of the Arduino ecosystem (ADR 0019, E-M1), per main tab: the sketches of the
// workspace, arduino-cli (downloaded on first use, progress in the toolbar), the boards of the
// installed cores, the ports (followed by the engine while a tab shows the toolbar), the
// choices (sketch, board, port: remembered per workspace and written to the sketch's
// `sketch.yaml`, the file Arduino IDE 2 reads too), and the Verify / Upload runs: an Output
// channel like a build's, the compiler's diagnostics in the Error List (store/build.ts), the
// memory use and the result in the notification centre.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isEngineError, t } from '../i18n';
import { backend } from '../lib/backend';
import type {
  ArduinoCore,
  ArduinoRunResult,
  ArduinoStatus,
  Board,
  BoardPort,
  CoreAction,
  Sketch,
} from '../lib/boards/backend';
import { toDiagnostic, type Diagnostic } from '../lib/diagnostics';
import { sketchOfServerKey, sketchServerKey } from '../lib/locations';
import { releasePort } from '../lib/serial/release';
import { commandLine } from '../lib/shellCommand';
import { joinPath } from '../lib/tasks';
import type { ExitInfo, InstallProgress } from '../lib/types';
import { reportBuild } from './build';
import { onFilesChanged } from './fsWatch';
import { useLayout } from './layout';
import { useLsp } from './lsp';
import { useOutput } from './output';
import { useSettings } from './settings';
import { runInTerminal } from './terminal';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

/** Output channel of the Verify / Upload runs (one per tab, like the builds). */
export const BOARDS_CHANNEL = 'boards';

/** What a workspace remembers (persisted): the sketch, and per sketch the board and port. */
export interface BoardsChoice {
  sketch: string | null;
  /** By sketch folder (relative): the last choices, when the `sketch.yaml` has none. */
  fqbn: Record<string, string>;
  port: Record<string, string>;
}

export interface TabBoards {
  sketches: readonly Sketch[];
  /** The sketches were listed (none: the toolbar stays hidden). */
  listed: boolean;
  status: ArduinoStatus | null;
  /** arduino-cli being downloaded (`progress` null at the start). */
  installing: { progress: InstallProgress | null } | null;
  boards: readonly Board[];
  ports: readonly BoardPort[];
  running: 'compile' | 'upload' | null;
  result: ArduinoRunResult | null;
  /** Ports no longer followed by the engine (its watch stopped): refresh by hand. */
  watchStopped: boolean;
  /** Cores of the package indexes (the Boards manager), installed ones first. */
  cores: readonly ArduinoCore[];
  coresLoading: boolean;
  /** Core being installed, upgraded or removed. */
  coreBusy: string | null;
}

const NO_CHOICE: BoardsChoice = { sketch: null, fqbn: {}, port: {} };
const EMPTY: TabBoards = {
  sketches: [],
  listed: false,
  status: null,
  installing: null,
  boards: [],
  ports: [],
  running: null,
  result: null,
  watchStopped: false,
  cores: [],
  coresLoading: false,
  coreBusy: null,
};

interface BoardsState {
  tabs: Record<string, TabBoards>;
  choices: Record<string, BoardsChoice>;
  /** Lists the sketches of a tab's workspace, then the boards and ports when there are some. */
  load(tabId: string, force?: boolean): Promise<void>;
  /** Downloads arduino-cli (and the package indexes), then lists the boards. */
  install(tabId: string): Promise<void>;
  cancelInstall(tabId: string): void;
  refreshPorts(tabId: string): Promise<void>;
  chooseSketch(tabId: string, dir: string): void;
  /** The board of the active sketch, written to its `sketch.yaml`. */
  chooseBoard(tabId: string, fqbn: string): Promise<void>;
  chooseExtra(tabId: string, port: string): Promise<void>;
  /** Installs the core of a board (`arduino:avr`) as a task of the tab. */
  installCore(tabId: string, core: string): Promise<void>;
  /** Lists the cores of the package indexes (the Boards manager); again with `force`. */
  loadCores(tabId: string, force?: boolean): Promise<void>;
  /** Installs, upgrades or removes a core as a task of the tab, then lists again. */
  coreAction(tabId: string, action: CoreAction, core: string): Promise<void>;
  /** Downloads the package indexes again, then lists the cores again. */
  updateIndex(tabId: string): Promise<void>;
  verify(tabId: string): Promise<void>;
  upload(tabId: string): Promise<void>;
  /**
   * What a debug session of a sketch needs (E-M4): the sketch (a folder relative to the root,
   * the title bar's when absent) and its board (the title bar's when absent); `null`, said,
   * when one is missing or the board cannot be debugged (AVR).
   */
  sketchTarget(tabId: string, sketchDir?: string, fqbn?: string): Promise<DebugTarget | null>;
  /** Compiles a sketch for a debug session (`--optimize-for-debug`); false when it failed. */
  compileForDebug(tabId: string, target: DebugTarget): Promise<boolean>;
  /**
   * The fallback of a board probe-rs cannot debug (E-M4b): the sketch compiled for debugging,
   * then `arduino-cli debug` (GDB over the core's OpenOCD) typed in a new integrated terminal.
   */
  debugInTerminal(tabId: string, sketchDir?: string, fqbn?: string): Promise<void>;
  stop(tabId: string): void;
  /** A tab was closed: its runs are stopped, its share of the watch released. */
  forget(tabId: string): void;
}

const tabOf = (tabId: string) => useWorkspace.getState().tabs.find((tab) => tab.id === tabId);
const workspaceOf = (tabId: string) => tabOf(tabId)?.workspace ?? null;

/**
 * Restarts the Arduino language servers of a tab that exist (E-M3): one sketch's after a board
 * change, all of them after a core changed. The editor opens their documents again.
 */
export function restartSketchServers(tabId: string, dir?: string) {
  const servers = useLsp.getState().tabs[tabId] ?? {};
  for (const key of Object.keys(servers))
    if (sketchOfServerKey(key) !== null && (dir === undefined || key === sketchServerKey(dir)))
      void backend.lspRestart(tabId, key).catch(() => {});
}

/** Core of a board (`arduino:avr:uno` → `arduino:avr`). */
export const platformOf = (fqbn: string) => fqbn.split(':').slice(0, 2).join(':');

/** A sketch and its board for a debug session (E-M4). */
export interface DebugTarget {
  /** The sketch folder (absolute). */
  dir: string;
  name: string;
  fqbn: string;
}

/**
 * Whether a board can be debugged through a probe: not the AVR boards (Uno, Mega, Nano, Nano
 * Every), whose cores have no debugger. Other cores without one are told by the engine.
 */
export const debuggable = (fqbn: string) => !/^[^:]+:(avr|megaavr):/i.test(fqbn);

/** The active sketch of a tab: the chosen one while it exists, else the first. */
export function activeSketch(state: TabBoards, choice: BoardsChoice): Sketch | null {
  return (
    state.sketches.find((s) => s.dir === choice.sketch) ??
    state.sketches.find((s) => s.dir === '') ??
    state.sketches[0] ??
    null
  );
}

/** Board of a sketch: its `sketch.yaml`, else the last choice for it. */
export const fqbnOf = (sketch: Sketch | null, choice: BoardsChoice) =>
  sketch ? (sketch.defaults.fqbn ?? choice.fqbn[sketch.dir] ?? null) : null;

/**
 * Port of a sketch: its `sketch.yaml` or the last choice while that port is plugged, else the
 * first port where a board of the chosen kind is detected, else the first port with a board.
 */
export function portOf(
  sketch: Sketch | null,
  choice: BoardsChoice,
  ports: readonly BoardPort[],
  fqbn: string | null,
): BoardPort | null {
  if (!sketch) return null;
  const wanted = sketch.defaults.port ?? choice.port[sketch.dir] ?? null;
  const chosen = wanted ? ports.find((p) => p.address === wanted) : undefined;
  if (chosen) return chosen;
  return (
    (fqbn ? ports.find((p) => p.boards.some((b) => b.fqbn === fqbn)) : undefined) ??
    ports.find((p) => p.boards.length) ??
    null
  );
}

let listening = false;
/** The private data folder setting given to the engine once (and again when it changes). */
let configured = false;
/** Tabs that follow the ports (the engine's watch runs while there is one). */
const watching = new Set<string>();

export const useBoards = create<BoardsState>()(
  persist(
    (set, get) => {
      const update = (tabId: string, change: (b: TabBoards) => Partial<TabBoards>) =>
        set((s) => {
          // A closed tab is not brought back by a late event.
          if (!useWorkspace.getState().tabs.some((tab) => tab.id === tabId)) return s;
          const current = s.tabs[tabId] ?? EMPTY;
          return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
        });
      const choiceOf = (tabId: string) =>
        get().choices[workspaceOf(tabId)?.path ?? ''] ?? NO_CHOICE;
      const setChoice = (tabId: string, change: (c: BoardsChoice) => Partial<BoardsChoice>) => {
        const path = workspaceOf(tabId)?.path;
        if (!path) return;
        set((s) => {
          const current = s.choices[path] ?? NO_CHOICE;
          return { choices: { ...s.choices, [path]: { ...current, ...change(current) } } };
        });
      };

      function listen() {
        if (listening) return;
        listening = true;
        backend.boards.onEvent((event) => {
          switch (event.kind) {
            case 'download':
              update(event.tabId, (b) =>
                b.installing ? { installing: { progress: event.progress } } : {},
              );
              break;
            case 'ports':
              for (const tabId of watching)
                update(tabId, () => ({ ports: event.ports, watchStopped: false }));
              break;
            case 'watch-stopped':
              for (const tabId of watching) update(tabId, () => ({ watchStopped: true }));
              watching.clear();
              break;
            case 'run-result':
              for (const [tabId, tab] of Object.entries(get().tabs))
                if (tab.running) update(tabId, () => ({ result: event.result }));
              break;
          }
        });
      }

      /** Boards of the installed cores, when arduino-cli is there. */
      async function loadBoards(tabId: string) {
        try {
          const boards = await backend.boards.boards();
          update(tabId, () => ({ boards }));
        } catch (error) {
          if (!(isEngineError(error) && error.code === 'arduino-cli-missing'))
            notify.error(t('boards.loadFailed'), error);
        }
      }

      async function watch(tabId: string) {
        if (watching.has(tabId)) return;
        watching.add(tabId);
        try {
          await backend.boards.watch(tabId);
        } catch {
          // No arduino-cli yet: the ports listed on demand stay.
          watching.delete(tabId);
        }
      }

      /** Runs Verify or Upload in the tab's channel; `null` when nothing could start. */
      async function run(
        tabId: string,
        kind: 'compile' | 'upload',
        start: () => Promise<string>,
        sketch: Sketch,
        onDone: (exit: ExitInfo | null, result: ArduinoRunResult | null) => void,
      ) {
        const workspace = workspaceOf(tabId);
        if (!workspace) return;
        const cwd = joinPath(workspace.root, sketch.dir);
        const seen = new Set<string>();
        const diagnostics: Diagnostic[] = [];
        update(tabId, () => ({ running: kind, result: null }));
        const error = await useOutput.getState().run({
          tabId,
          key: BOARDS_CHANNEL,
          kind: 'build',
          label: t(kind === 'compile' ? 'boards.channel.verify' : 'boards.channel.upload', {
            sketch: sketch.name,
          }),
          cwd,
          start,
          stop: () => {
            const id = useOutput
              .getState()
              .tabs[tabId]?.channels.find((c) => c.key === BOARDS_CHANNEL)?.engineId;
            if (id) void backend.boards.stopRun(id).catch(() => {});
          },
          onEntries(entries) {
            for (const entry of entries) {
              // gcc gives errors no code (warnings have their `-W` flag): the Error List
              // keys its rows on one, so the severity stands in.
              const coded = entry.file
                ? { ...entry, code: entry.code ?? entry.level?.toLowerCase() }
                : entry;
              const diagnostic = toDiagnostic(coded, workspace.root, cwd, workspace.attached);
              if (diagnostic && !seen.has(diagnostic.key)) {
                seen.add(diagnostic.key);
                diagnostics.push(diagnostic);
              }
            }
            if (kind === 'compile') reportBuild(tabId, { diagnostics: [...diagnostics] });
          },
          onExit(exit) {
            // The structured result comes with the exit event (just before it from the engine,
            // just after it from the demo): a short wait when it is not there yet.
            void resultOf(tabId).then((result) => {
              update(tabId, () => ({ running: null }));
              onDone(exit, result);
            });
          },
        });
        if (error) {
          update(tabId, () => ({ running: null }));
          notify.error(
            t(kind === 'compile' ? 'boards.verifyFailed' : 'boards.uploadFailed'),
            error,
          );
          if (isEngineError(error) && error.code === 'arduino-cli-missing')
            void get().install(tabId);
        }
      }

      /** What a compile needs: the sketch and its board, said when missing. */
      function target(tabId: string) {
        const state = get().tabs[tabId] ?? EMPTY;
        const choice = choiceOf(tabId);
        const sketch = activeSketch(state, choice);
        const fqbn = fqbnOf(sketch, choice);
        if (!sketch) {
          notify.info(t('boards.noSketch'));
          return null;
        }
        if (!fqbn) {
          notify.info(t('boards.noBoard'));
          return null;
        }
        if (state.running) {
          notify.info(t('boards.busy'));
          return null;
        }
        return { state, choice, sketch, fqbn };
      }

      const verified =
        (tabId: string, sketch: Sketch) =>
        (exit: ExitInfo | null, result: ArduinoRunResult | null) => {
          if (!exit) return;
          const errors = result?.errors ?? (exit.code === 0 ? 0 : 1);
          const warnings = result?.warnings ?? 0;
          const success = result ? result.success : exit.code === 0;
          const status = exit.killed ? 'cancelled' : success ? 'succeeded' : 'failed';
          reportBuild(tabId, {
            result: {
              action: 'build',
              target: sketch.name,
              status,
              errors,
              warnings,
              durationMs: exit.durationMs,
            },
          });
          if (status === 'failed' && errors) useLayout.getState().show('errors');
          const flash = result?.sections.find((s) => s.name === 'text');
          notify.event(
            status === 'cancelled' ? 'info' : status === 'failed' ? 'error' : 'success',
            t(
              status === 'cancelled'
                ? 'boards.verifyCancelled'
                : status === 'failed'
                  ? 'boards.verifyFailed'
                  : 'boards.verified',
            ),
            {
              detail:
                status === 'cancelled'
                  ? undefined
                  : flash && flash.maxSize
                    ? t('boards.summaryMemory', {
                        errors,
                        warnings,
                        percent: Math.round((flash.size * 100) / flash.maxSize),
                      })
                    : t('boards.summary', { errors, warnings }),
              source: sketch.name,
              toast: status === 'failed',
              action:
                status === 'failed'
                  ? { label: t('ui.notifications.actions.errors'), panel: 'errors' }
                  : { label: t('ui.notifications.actions.output'), panel: 'output' },
            },
          );
        };

      return {
        tabs: {},
        choices: {},
        async load(tabId, force) {
          const workspace = workspaceOf(tabId);
          if (!workspace) return;
          const current = get().tabs[tabId];
          if (current?.listed && !force) return;
          listen();
          if (!configured) {
            configured = true;
            const { arduinoPrivateData, arduinoAdditionalUrls } = useSettings.getState();
            await backend.boards
              .configure(arduinoPrivateData, arduinoAdditionalUrls)
              .catch(() => {});
          }
          let sketches: Sketch[];
          try {
            sketches = await backend.boards.sketches(workspace.root);
          } catch {
            sketches = [];
          }
          update(tabId, () => ({ sketches, listed: true }));
          if (!sketches.length) return;
          const status = await backend.boards.status().catch(() => null);
          update(tabId, () => ({ status }));
          const [ports] = await Promise.all([
            backend.boards.ports().catch(() => [] as BoardPort[]),
            status?.installed ? loadBoards(tabId) : Promise.resolve(),
          ]);
          update(tabId, (b) => (b.ports.length && !force ? {} : { ports }));
          if (status?.installed) void watch(tabId);
        },
        async install(tabId) {
          if (get().tabs[tabId]?.installing) return;
          update(tabId, () => ({ installing: { progress: null } }));
          try {
            const status = await backend.boards.install(tabId);
            update(tabId, () => ({ status, installing: null }));
            notify.success(t('boards.cliInstalled', { version: status.version ?? '' }));
            await loadBoards(tabId);
            await get().refreshPorts(tabId);
            void watch(tabId);
          } catch (error) {
            update(tabId, () => ({ installing: null }));
            if (!(isEngineError(error) && error.code === 'cancelled'))
              notify.error(t('boards.installFailed'), error);
          }
        },
        cancelInstall(tabId) {
          void backend.boards.cancelInstall(tabId).catch(() => {});
        },
        async refreshPorts(tabId) {
          try {
            const ports = await backend.boards.ports();
            update(tabId, () => ({ ports, watchStopped: false }));
            if (get().tabs[tabId]?.status?.installed) void watch(tabId);
          } catch (error) {
            notify.error(t('boards.loadFailed'), error);
          }
        },
        chooseSketch: (tabId, dir) => setChoice(tabId, () => ({ sketch: dir })),
        async chooseBoard(tabId, fqbn) {
          const workspace = workspaceOf(tabId);
          const state = get().tabs[tabId] ?? EMPTY;
          const sketch = activeSketch(state, choiceOf(tabId));
          if (!workspace || !sketch) return;
          setChoice(tabId, (c) => ({ fqbn: { ...c.fqbn, [sketch.dir]: fqbn } }));
          update(tabId, (b) => ({
            sketches: b.sketches.map((s) =>
              s.dir === sketch.dir ? { ...s, defaults: { ...s.defaults, fqbn } } : s,
            ),
          }));
          try {
            await backend.boards.setDefaults(joinPath(workspace.root, sketch.dir), { fqbn });
            // Its language server reads the board from sketch.yaml: started again with it.
            restartSketchServers(tabId, sketch.dir);
          } catch (error) {
            notify.error(t('boards.saveFailed'), error);
          }
          // A board whose core is missing: offered at once.
          const platform = platformOf(fqbn);
          if (state.boards.length && !state.boards.some((b) => b.platform === platform))
            notify.action(t('boards.coreMissing', { core: platform }), undefined, {
              label: t('boards.installCore', { core: platform }),
              run: () => void get().installCore(tabId, platform),
            });
        },
        async chooseExtra(tabId, port) {
          const workspace = workspaceOf(tabId);
          const state = get().tabs[tabId] ?? EMPTY;
          const sketch = activeSketch(state, choiceOf(tabId));
          if (!workspace || !sketch) return;
          const found = state.ports.find((p) => p.address === port);
          const protocol = found?.protocol ?? 'serial';
          setChoice(tabId, (c) => ({ port: { ...c.port, [sketch.dir]: port } }));
          update(tabId, (b) => ({
            sketches: b.sketches.map((s) =>
              s.dir === sketch.dir ? { ...s, defaults: { ...s.defaults, port, protocol } } : s,
            ),
          }));
          try {
            await backend.boards.setDefaults(joinPath(workspace.root, sketch.dir), {
              port,
              protocol,
            });
          } catch (error) {
            notify.error(t('boards.saveFailed'), error);
          }
        },
        installCore: (tabId, core) => get().coreAction(tabId, 'install', core),
        async loadCores(tabId, force) {
          const state = get().tabs[tabId];
          if (!state || (state.cores.length && !force) || state.coresLoading) return;
          update(tabId, () => ({ coresLoading: true }));
          try {
            const cores = await backend.boards.coreSearch();
            update(tabId, () => ({ cores, coresLoading: false }));
          } catch (error) {
            update(tabId, () => ({ coresLoading: false }));
            if (!(isEngineError(error) && error.code === 'arduino-cli-missing'))
              notify.error(t('boards.loadFailed'), error);
          }
        },
        async coreAction(tabId, action, core) {
          const workspace = workspaceOf(tabId);
          if (!workspace || get().tabs[tabId]?.coreBusy) return;
          update(tabId, () => ({ coreBusy: core }));
          const error = await useOutput.getState().run({
            tabId,
            key: `boards:core:${core}`,
            kind: 'task',
            label: t(`boards.channel.${action}`, { core }),
            cwd: workspace.root,
            start: () => backend.boards.coreRun(tabId, action, core, workspace.root),
            onExit: (exit) => {
              update(tabId, () => ({ coreBusy: null }));
              if (!exit) return;
              if (exit.code === 0) notify.success(t(`boards.core.${action}Done`, { core }));
              else if (!exit.killed) notify.error(t(`boards.core.${action}Failed`, { core }));
              // The cores and the boards changed either way (a partial install counts).
              void loadBoards(tabId);
              restartSketchServers(tabId);
              void get().loadCores(tabId, true);
            },
          });
          if (error) {
            update(tabId, () => ({ coreBusy: null }));
            notify.error(t(`boards.core.${action}Failed`, { core }), error);
          }
        },
        async updateIndex(tabId) {
          update(tabId, () => ({ coresLoading: true }));
          try {
            await backend.boards.updateIndex();
            update(tabId, () => ({ coresLoading: false }));
            await get().loadCores(tabId, true);
            await loadBoards(tabId);
          } catch (error) {
            update(tabId, () => ({ coresLoading: false }));
            notify.error(t('boards.loadFailed'), error);
          }
        },
        async verify(tabId) {
          const found = target(tabId);
          const workspace = workspaceOf(tabId);
          if (!found || !workspace) return;
          const { sketch, fqbn } = found;
          const dir = joinPath(workspace.root, sketch.dir);
          reportBuild(tabId, { diagnostics: [], result: null });
          await run(
            tabId,
            'compile',
            () =>
              backend.boards.compile(
                tabId,
                dir,
                { fqbn, warnings: useSettings.getState().arduinoWarnings },
                t('boards.compiling', { sketch: sketch.name, board: fqbn }),
              ),
            sketch,
            verified(tabId, sketch),
          );
        },
        async upload(tabId) {
          const found = target(tabId);
          const workspace = workspaceOf(tabId);
          if (!found || !workspace) return;
          const { state, choice, sketch, fqbn } = found;
          const port = portOf(sketch, choice, state.ports, fqbn);
          if (!port) {
            notify.info(t('boards.noPort'));
            return;
          }
          const dir = joinPath(workspace.root, sketch.dir);
          reportBuild(tabId, { diagnostics: [], result: null });
          // Compile first, in the same channel; the upload follows a success.
          let compiled: ArduinoRunResult | null = null;
          await run(
            tabId,
            'compile',
            () =>
              backend.boards.compile(
                tabId,
                dir,
                { fqbn, warnings: useSettings.getState().arduinoWarnings },
                t('boards.compiling', { sketch: sketch.name, board: fqbn }),
              ),
            sketch,
            (exit, result) => {
              compiled = result;
              verified(tabId, sketch)(exit, result);
            },
          );
          // `run` resolves once started: the end comes through the channel's exit.
          const done = await waitRun(tabId);
          if (!done || !(compiled as ArduinoRunResult | null)?.success) return;
          // The Serial Monitor lets the port go for the upload, then opens it again (E-M2).
          const reopen = await releasePort(port.address);
          await run(
            tabId,
            'upload',
            () =>
              backend.boards.upload(
                tabId,
                dir,
                { fqbn, port: port.address, protocol: port.protocol },
                t('boards.uploading', { sketch: sketch.name, port: port.address }),
              ),
            sketch,
            (exit, result) => {
              const ok = !!exit && (result ? result.success : exit.code === 0) && !exit.killed;
              reopen(ok ? result?.updatedPort?.address : undefined);
              if (!exit) return;
              notify.event(
                exit.killed ? 'info' : ok ? 'success' : 'error',
                t(
                  exit.killed
                    ? 'boards.uploadCancelled'
                    : ok
                      ? 'boards.uploaded'
                      : 'boards.uploadFailed',
                ),
                {
                  detail: ok ? t('boards.uploadedTo', { port: port.address }) : result?.error,
                  source: sketch.name,
                  toast: !ok && !exit.killed,
                  action: { label: t('ui.notifications.actions.output'), panel: 'output' },
                },
              );
              // A native USB board comes back on another port after its reset.
              const moved = result?.updatedPort?.address;
              if (ok && moved && moved !== port.address) {
                void get().chooseExtra(tabId, moved);
                notify.info(t('boards.portChanged', { port: moved }));
              }
            },
          );
        },
        async sketchTarget(tabId, sketchDir, fqbn) {
          const workspace = workspaceOf(tabId);
          if (!workspace) return null;
          if (!get().tabs[tabId]?.listed) await get().load(tabId);
          const state = get().tabs[tabId] ?? EMPTY;
          const choice = choiceOf(tabId);
          const sketch =
            sketchDir !== undefined
              ? (state.sketches.find(
                  (s) => s.dir === sketchDir.replace(/\\/g, '/').replace(/\/$/, ''),
                ) ?? null)
              : activeSketch(state, choice);
          if (!sketch) {
            notify.info(t('boards.noSketch'));
            return null;
          }
          const board = fqbn?.trim() || fqbnOf(sketch, choice);
          if (!board) {
            notify.info(t('boards.noBoard'));
            return null;
          }
          if (!debuggable(board)) {
            notify.info(t('boards.notDebuggable', { board }), t('boards.notDebuggableDetail'));
            return null;
          }
          return { dir: joinPath(workspace.root, sketch.dir), name: sketch.name, fqbn: board };
        },
        async compileForDebug(tabId, target) {
          const sketch = (get().tabs[tabId] ?? EMPTY).sketches.find((s) => s.name === target.name);
          if (!sketch) return false;
          if (get().tabs[tabId]?.running) {
            notify.info(t('boards.busy'));
            return false;
          }
          reportBuild(tabId, { diagnostics: [], result: null });
          let compiled: ArduinoRunResult | null = null;
          let ended = false;
          await run(
            tabId,
            'compile',
            () =>
              backend.boards.compile(
                tabId,
                target.dir,
                {
                  fqbn: target.fqbn,
                  warnings: useSettings.getState().arduinoWarnings,
                  optimizeForDebug: true,
                },
                t('boards.compilingForDebug', { sketch: sketch.name, board: target.fqbn }),
              ),
            sketch,
            (exit, result) => {
              ended = !!exit && !exit.killed;
              compiled = result;
              verified(tabId, sketch)(exit, result);
            },
          );
          await waitRun(tabId);
          return ended && !!(compiled as ArduinoRunResult | null)?.success;
        },
        async debugInTerminal(tabId, sketchDir, fqbn) {
          const target = await get().sketchTarget(tabId, sketchDir, fqbn);
          if (!target || !(await get().compileForDebug(tabId, target))) return;
          try {
            const spec = await backend.boards.debugCommand(target.dir, target.fqbn);
            await runInTerminal(tabId, spec.cwd, (shell) =>
              commandLine(shell?.kind ?? 'other', spec.program, spec.args),
            );
          } catch (error) {
            notify.error(t('boards.debugTerminalFailed'), error);
          }
        },
        stop(tabId) {
          if (get().tabs[tabId]?.running) useOutput.getState().stop(tabId, BOARDS_CHANNEL);
        },
        forget(tabId) {
          watching.delete(tabId);
          void backend.boards.stopTab(tabId).catch(() => {});
          set((s) => {
            const { [tabId]: _gone, ...tabs } = s.tabs;
            return { tabs };
          });
        },
      };
    },
    {
      name: 'baku.boards',
      version: 1,
      // Only the choices are saved; the tabs' state is rebuilt at start-up.
      partialize: (state) => ({ choices: state.choices }),
    },
  ),
);

/** The result of the tab's run, waited for up to 500 ms after its exit. */
function resultOf(tabId: string): Promise<ArduinoRunResult | null> {
  return new Promise((resolve) => {
    const deadline = Date.now() + 500;
    const check = () => {
      const result = useBoards.getState().tabs[tabId]?.result ?? null;
      if (result || Date.now() > deadline) {
        unsubscribe();
        clearTimeout(timer);
        resolve(result);
      }
    };
    const unsubscribe = useBoards.subscribe(check);
    const timer = setTimeout(check, 500);
    check();
  });
}

/** Resolves when the tab's channel has no running process any more. */
function waitRun(tabId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const check = () => {
      const running = useBoards.getState().tabs[tabId]?.running;
      if (running) return;
      unsubscribe();
      resolve(true);
    };
    const unsubscribe = useBoards.subscribe(check);
    check();
  });
}

export const useTabBoards = (tabId: string) => useBoards((s) => s.tabs[tabId] ?? EMPTY);
export const useBoardsChoice = (workspace: string | null | undefined) =>
  useBoards((s) => (workspace && s.choices[workspace]) || NO_CHOICE);

// A closed tab forgets its boards (its runs are stopped, the watch released).
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((tab) => tab.id));
  for (const id of Object.keys(useBoards.getState().tabs))
    if (!open.has(id)) useBoards.getState().forget(id);
});

// A `sketch.yaml` or `.ino` added, removed or changed on disk: the sketches are listed again.
onFilesChanged((tabId, _root, files) => {
  if (!useBoards.getState().tabs[tabId]?.listed) return;
  if (files === null || files.some((p) => /(^|\/)sketch\.ya?ml$|\.(ino|pde)$/i.test(p)))
    void useBoards.getState().load(tabId, true);
});

/**
 * Opens the Serial Monitor on the port of the active sketch (ADR 0019, E-M2), else shows the
 * panel to choose one. The monitor's store is loaded here (`import()`): off the start-up path.
 */
export async function openSerialMonitor(tabId: string) {
  const state = useBoards.getState();
  const tab = state.tabs[tabId] ?? EMPTY;
  const workspace = useWorkspace.getState().tabs.find((w) => w.id === tabId)?.workspace;
  const choice = state.choices[workspace?.path ?? ''] ?? NO_CHOICE;
  const sketch = activeSketch(tab, choice);
  const port = portOf(sketch, choice, tab.ports, fqbnOf(sketch, choice));
  const { useSerial } = await import('./serial');
  if (!port || port.protocol !== 'serial') {
    useLayout.getState().show('serial');
    return;
  }
  // The speed the sketch talks at (`Serial.begin(115200)`), for a port opened the first time.
  let baud: number | undefined;
  if (sketch && workspace)
    baud = await backend
      .readFile(workspace.root, sketch.main)
      .then((file) => sketchBaud(file.text))
      .catch(() => undefined);
  await useSerial.getState().open(tabId, port.address, port.boards[0]?.name ?? port.label, baud);
}

/** The speed of `Serial.begin(…)` in a sketch (the first one), if any. */
export function sketchBaud(source: string): number | undefined {
  const found = /\bSerial\w*\s*\.\s*begin\s*\(\s*(\d{3,7})\b/.exec(source);
  return found ? Number(found[1]) : undefined;
}
