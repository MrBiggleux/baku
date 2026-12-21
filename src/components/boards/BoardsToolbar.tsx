// Title bar of a workspace with sketches (ADR 0019, E-M1): the sketch (when there are several),
// the board (the boards of the installed cores, grouped by core; the sketch's own board first
// when no core has it), the port (the boards detected on each, from the engine's watch),
// Verify and Upload with their stop, Debug through a probe (E-M4: not for AVR boards), and
// arduino-cli's download the first time. Choices go to the sketch's `sketch.yaml`
// (store/boards.ts).
import {
  Bug,
  Cable,
  CircleCheck,
  Download,
  Loader2,
  RefreshCw,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import type { Board, BoardPort } from '../../lib/boards/backend';
import {
  activeSketch,
  debuggable,
  fqbnOf,
  openSerialMonitor,
  platformOf,
  portOf,
  useBoards,
  useBoardsChoice,
  useTabBoards,
} from '../../store/boards';
import { useDebug } from '../../store/debug';
import { useActiveTab } from '../../store/workspace';
import { Select, type SelectItem } from '../Select';
import '../../styles/boards.css';

/** Options of the board selector: by core, the sketch's board added when no core has it. */
function boardOptions(boards: readonly Board[], current: string | null, unknown: string) {
  const items: SelectItem<string>[] = [];
  if (current && !boards.some((b) => b.fqbn === current))
    items.push({ value: current, label: current, hint: unknown });
  let platform: string | null = null;
  for (const board of [...boards].sort(
    (a, b) => a.platformName.localeCompare(b.platformName) || a.name.localeCompare(b.name),
  )) {
    if (board.platform !== platform) {
      platform = board.platform;
      items.push(`#${board.platformName || board.platform}`);
    }
    items.push({ value: board.fqbn, label: board.name, hint: board.fqbn });
  }
  return items;
}

/** Options of the port selector: the board detected, else the USB product, else the protocol. */
function portOptions(ports: readonly BoardPort[], protocol: (p: BoardPort) => string) {
  return ports.map((port): SelectItem<string> => ({
    value: port.address,
    label: port.label,
    hint: port.boards[0]?.name ?? port.product ?? protocol(port),
  }));
}

export function BoardsToolbar() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace;
  const state = useTabBoards(tab.id);
  const choice = useBoardsChoice(workspace?.path);
  const debugging = useDebug((s) => !!s.tabs[tab.id]?.sessions.length);
  const root = workspace?.root;
  useEffect(() => {
    if (root) void useBoards.getState().load(tab.id);
  }, [root, tab.id]);
  const sketch = activeSketch(state, choice);
  const fqbn = fqbnOf(sketch, choice);
  const port = portOf(sketch, choice, state.ports, fqbn);
  // React tip: no `useMemo` here: the React Compiler (ESLint `react-hooks`) memoises these
  // derivations itself, and a hand-written memo whose inputs it cannot prove is an error.
  const boards = boardOptions(state.boards, fqbn, t('boards.unknownBoard'));
  const ports = portOptions(state.ports, (p) => t('boards.protocol', { protocol: p.protocol }));
  if (!workspace || !state.listed || !state.sketches.length) return null;
  const store = useBoards.getState();
  const installing = state.installing;
  const cli = state.status?.installed ?? false;
  const running = state.running;

  return (
    <div className="boards-toolbar" role="toolbar" aria-label={t('boards.toolbar')}>
      {state.sketches.length > 1 && (
        <Select
          className="boards-sketch"
          aria-label={t('boards.sketch')}
          title={t('boards.sketch')}
          value={sketch?.dir ?? ''}
          options={state.sketches.map((s) => ({ value: s.dir, label: s.name, hint: s.dir }))}
          onChange={(dir) => store.chooseSketch(tab.id, dir)}
        />
      )}
      {cli ? (
        <Select
          className="boards-board"
          aria-label={t('boards.board')}
          title={t('boards.board')}
          value={fqbn ?? ''}
          placeholder={t('boards.chooseBoard')}
          options={boards}
          onChange={(next) => void store.chooseBoard(tab.id, next)}
        />
      ) : (
        <button
          type="button"
          className="icon-btn boards-install"
          aria-label={installing ? t('boards.cancelInstall') : t('boards.installCli')}
          data-tip={
            installing
              ? installing.progress?.total
                ? t('boards.installingPercent', {
                    percent: Math.round(
                      (installing.progress.received / installing.progress.total) * 100,
                    ),
                  })
                : t('boards.installing')
              : t('boards.installCliTip')
          }
          onClick={() => (installing ? store.cancelInstall(tab.id) : void store.install(tab.id))}
        >
          {installing ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
          <span className="boards-install-label">
            {installing ? t('boards.installing') : t('boards.installCli')}
          </span>
        </button>
      )}
      <Select
        className="boards-port"
        aria-label={t('boards.port')}
        title={t('boards.port')}
        value={port?.address ?? ''}
        placeholder={t('boards.noPortShort')}
        options={ports}
        onChange={(next) => void store.chooseExtra(tab.id, next)}
      />
      <button
        type="button"
        className="icon-btn boards-refresh"
        aria-label={t('boards.refreshPorts')}
        data-tip={state.watchStopped ? t('boards.watchStopped') : t('boards.refreshPorts')}
        onClick={() => void store.refreshPorts(tab.id)}
      >
        <RefreshCw size={14} className={state.watchStopped ? 'boards-stale' : undefined} />
      </button>
      {running ? (
        <button
          type="button"
          className="icon-btn boards-stop"
          aria-label={t('boards.stop')}
          data-tip={t(running === 'compile' ? 'boards.verifyRunning' : 'boards.uploadRunning')}
          onClick={() => store.stop(tab.id)}
        >
          <Square size={14} />
        </button>
      ) : (
        <>
          <button
            type="button"
            className="icon-btn boards-verify"
            aria-label={t('boards.verify')}
            data-tip={t('boards.verifyTip')}
            disabled={!cli || !fqbn}
            onClick={() => void store.verify(tab.id)}
          >
            <CircleCheck size={15} />
          </button>
          <button
            type="button"
            className="icon-btn boards-upload"
            aria-label={t('boards.upload')}
            data-tip={port ? t('boards.uploadTip', { port: port.address }) : t('boards.noPort')}
            disabled={!cli || !fqbn || !port}
            onClick={() => void store.upload(tab.id)}
          >
            <Upload size={15} />
          </button>
          <button
            type="button"
            className="icon-btn boards-debug"
            aria-label={t('boards.debug')}
            data-tip={
              fqbn && !debuggable(fqbn)
                ? t('boards.notDebuggable', { board: fqbn })
                : t('boards.debugTip')
            }
            disabled={!cli || !fqbn || !debuggable(fqbn) || debugging}
            onClick={() => void useDebug.getState().startLaunch(tab.id, 'sketch')}
          >
            <Bug size={15} />
          </button>
        </>
      )}
      <button
        type="button"
        className="icon-btn boards-serial"
        aria-label={t('serial.commands.open')}
        data-tip={t('serial.commands.open')}
        onClick={() => void openSerialMonitor(tab.id)}
      >
        <Cable size={15} />
      </button>
      {fqbn &&
      cli &&
      state.boards.length &&
      !state.boards.some((b) => b.platform === platformOf(fqbn)) ? (
        <button
          type="button"
          className="icon-btn boards-core"
          aria-label={t('boards.installCore', { core: platformOf(fqbn) })}
          data-tip={t('boards.coreMissing', { core: platformOf(fqbn) })}
          onClick={() => void store.installCore(tab.id, platformOf(fqbn))}
        >
          <X size={14} />
          <span className="boards-install-label">{platformOf(fqbn)}</span>
        </button>
      ) : null}
    </div>
  );
}
