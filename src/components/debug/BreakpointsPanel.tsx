// Breakpoints panel (issue #42): the line breakpoints of the workspace (enabled or not, their
// condition, hit count or log message, verified by the running session), the function
// breakpoints, and where the program stops on exceptions (thrown, not handled by the user's
// code). A click opens the line; Enter or a double click edits; Space enables / disables;
// Delete removes.
import { CircleDot, Diamond, SquareFunction, Pencil, Plus, ShieldAlert, X } from 'lucide-react';
import { memo, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { shortcutText } from '../../lib/shortcuts';
import { openMenu } from '../../lib/contextMenu';
import {
  breakpointLabel,
  lookOf,
  type Breakpoint,
  type BreakpointRuntime,
} from '../../lib/debug/breakpoints';
import { openLocation } from '../../lib/navigation';
import { useBreakpoints, useWorkspaceBreakpoints } from '../../store/breakpoints';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import '../../styles/debug.css';

const BreakpointLine = memo(function BreakpointLine({
  breakpoint,
  runtime,
  id,
  selected,
  workspace,
  onOpen,
  onSelect,
}: {
  breakpoint: Breakpoint;
  runtime: BreakpointRuntime | undefined;
  id: string;
  selected: boolean;
  workspace: string;
  onOpen: (breakpoint: Breakpoint) => void;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const store = useBreakpoints.getState();
  const look = lookOf(breakpoint, runtime);
  const details = [
    breakpoint.condition && t('debug.breakpoints.when', { condition: breakpoint.condition }),
    breakpoint.hitCondition && t('debug.breakpoints.hits', { hits: breakpoint.hitCondition }),
    breakpoint.logMessage && t('debug.breakpoints.logs', { message: breakpoint.logMessage }),
  ].filter(Boolean);
  const folder = breakpoint.path.split('/').slice(0, -1).join('/');
  const edit = () =>
    store.edit({ workspace, id: breakpoint.id, path: breakpoint.path, line: breakpoint.line });
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      className={`bp-row${selected ? ' selected' : ''}`}
      onClick={() => {
        onSelect(breakpoint.id);
        onOpen(breakpoint);
      }}
      onDoubleClick={edit}
      onContextMenu={(e) => {
        onSelect(breakpoint.id);
        openMenu(e, [
          { label: t('debug.breakpoints.edit'), onClick: edit },
          {
            label: t(breakpoint.enabled ? 'debug.breakpoints.disable' : 'debug.breakpoints.enable'),
            onClick: () => store.update(workspace, breakpoint.id, { enabled: !breakpoint.enabled }),
          },
          '-',
          {
            label: t('debug.breakpoints.remove'),
            danger: true,
            onClick: () => store.remove(workspace, [breakpoint.id]),
          },
        ]);
      }}
    >
      <input
        type="checkbox"
        checked={breakpoint.enabled}
        aria-label={t('debug.breakpoints.enabled', { name: breakpointLabel(breakpoint) })}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => store.update(workspace, breakpoint.id, { enabled: e.target.checked })}
      />
      <span className={`bp-glyph inline bp-${look}`} aria-hidden />
      <span className="bp-label">{breakpointLabel(breakpoint)}</span>
      {details.length > 0 && <span className="bp-details">{details.join(' · ')}</span>}
      <span className="bp-folder" data-tip={runtime?.message}>
        {runtime && !runtime.verified ? t('debug.breakpoints.looks.unverified') : folder}
      </span>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('debug.breakpoints.edit')}
        data-tip={t('debug.breakpoints.edit')}
        onClick={(e) => {
          e.stopPropagation();
          edit();
        }}
      >
        <Pencil size={12} />
      </button>
    </div>
  );
});

export function BreakpointsPanel() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace?.path ?? null;
  const { breakpoints, functions, exceptions } = useWorkspaceBreakpoints(workspace);
  const runtime = useBreakpoints((s) => s.runtime);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState('');
  if (!workspace) return <Empty title={t('debug.breakpoints.noWorkspace')} />;

  const store = useBreakpoints.getState();
  const sorted = [...breakpoints].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  const index = Math.max(
    0,
    sorted.findIndex((b) => b.id === selected),
  );
  const open = (breakpoint: Breakpoint) =>
    openLocation(tab.id, breakpoint.path, breakpoint.line, 1);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = sorted[index];
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step)
      setSelected(sorted[Math.max(0, Math.min(sorted.length - 1, index + step))]?.id ?? null);
    else if (!current) return;
    else if (e.key === 'Enter')
      store.edit({ workspace, id: current.id, path: current.path, line: current.line });
    else if (e.key === ' ') store.update(workspace, current.id, { enabled: !current.enabled });
    else if (e.key === 'Delete') store.remove(workspace, [current.id]);
    else if (e.key === 'o' || e.key === 'O') open(current);
    else return;
    e.preventDefault();
  };
  const allEnabled = breakpoints.every((b) => b.enabled) && functions.every((f) => f.enabled);

  return (
    <div className="debug-panel">
      <div className="debug-panel-toolbar">
        {/* Per type, and JavaScript's (issue #73): the "Exception Settings" window. */}
        <button
          type="button"
          className="btn small ghost"
          onClick={() => store.editExceptions(workspace)}
        >
          <ShieldAlert size={13} />
          {t('debug.exceptions.open')}
        </button>
        <label className="debug-check">
          <input
            type="checkbox"
            checked={exceptions.userUnhandled}
            onChange={(e) => store.setExceptions(workspace, { userUnhandled: e.target.checked })}
          />
          {t('debug.exceptions.userUnhandled')}
        </label>
        <span className="grow" />
        <button
          type="button"
          className="btn small ghost"
          disabled={!breakpoints.length && !functions.length}
          onClick={() => store.setAllEnabled(workspace, !allEnabled)}
        >
          {t(allEnabled ? 'debug.breakpoints.disableAll' : 'debug.breakpoints.enableAll')}
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('debug.breakpoints.removeAll')}
          data-tip={t('debug.breakpoints.removeAll')}
          disabled={!breakpoints.length && !functions.length}
          onClick={() => store.removeAll(workspace)}
        >
          <X size={14} />
        </button>
      </div>
      {sorted.length === 0 && functions.length === 0 ? (
        <Empty icon={<CircleDot size={28} />} title={t('debug.breakpoints.empty')}>
          <p className="faint">
            {t('debug.breakpoints.emptyHint', { key: shortcutText('toggleBreakpoint', t) })}
          </p>
        </Empty>
      ) : (
        <div
          className="bp-list"
          role="listbox"
          aria-label={t('dock.panels.breakpoints')}
          tabIndex={0}
          aria-activedescendant={sorted.length ? `bp-${tab.id}-${index}` : undefined}
          onKeyDown={onKeyDown}
        >
          {sorted.map((breakpoint, i) => (
            <BreakpointLine
              key={breakpoint.id}
              id={`bp-${tab.id}-${i}`}
              breakpoint={breakpoint}
              runtime={runtime[breakpoint.id]}
              selected={i === index}
              workspace={workspace}
              onOpen={open}
              onSelect={setSelected}
            />
          ))}
          {functions.map((f) => (
            <div key={f.id} className="bp-row" role="option" aria-selected={false}>
              <input
                type="checkbox"
                checked={f.enabled}
                aria-label={t('debug.breakpoints.enabled', { name: f.name })}
                onChange={(e) =>
                  store.updateFunction(workspace, f.id, { enabled: e.target.checked })
                }
              />
              <SquareFunction size={13} className="bp-function" aria-hidden />
              <span className="bp-label">{f.name}</span>
              <span className="bp-folder">{t('debug.breakpoints.function')}</span>
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('debug.breakpoints.remove')}
                data-tip={t('debug.breakpoints.remove')}
                onClick={() => store.removeFunction(workspace, f.id)}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      <form
        className="debug-add"
        onSubmit={(e) => {
          e.preventDefault();
          store.addFunction(workspace, name);
          setName('');
        }}
      >
        <Diamond size={12} aria-hidden className="faint" />
        <input
          className="input debug-input"
          placeholder={t('debug.breakpoints.functionPlaceholder')}
          aria-label={t('debug.breakpoints.addFunction')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="submit"
          className="icon-btn small"
          aria-label={t('debug.breakpoints.addFunction')}
          data-tip={t('debug.breakpoints.addFunction')}
          disabled={!name.trim()}
        >
          <Plus size={14} />
        </button>
      </form>
    </div>
  );
}
