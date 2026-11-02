// "Attach to a process" (issue #42): the processes of the machine (the .NET ones only by
// default), filtered by name, pid or command line; Enter or a double click attaches the
// debugger of the active tab to the selected one. The list is virtualised (hundreds of
// processes).
import { useVirtualizer } from '@tanstack/react-virtual';
import { Plug, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { ProcessInfo } from '../../lib/types';
import { useDebug } from '../../store/debug';
import { Modal } from '../Modal';
import { Empty, Switch } from '../ui';
import '../../styles/debug.css';

const ROW_HEIGHT = 40;

function Picker({ tabId }: { tabId: string }) {
  const t = useT();
  const [processes, setProcesses] = useState<ProcessInfo[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState('');
  const [dotnetOnly, setDotnetOnly] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const close = () => useDebug.getState().showAttach(null);

  const load = useCallback(() => {
    setProcesses(null);
    setError(null);
    backend.listProcesses().then(setProcesses, setError);
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (processes ?? []).filter(
      (p) =>
        (!dotnetOnly || p.dotnet) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          String(p.pid).includes(q) ||
          p.commandLine.toLowerCase().includes(q)),
    );
  }, [processes, query, dotnetOnly]);
  const index = Math.max(
    0,
    shown.findIndex((p) => p.pid === selected),
  );
  const current = shown[index] ?? null;
  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const attach = (process: ProcessInfo | null) => {
    if (!process) return;
    close();
    void useDebug.getState().attach(tabId, process);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (step) {
      const next = Math.max(0, Math.min(shown.length - 1, index + step));
      if (shown[next]) {
        setSelected(shown[next].pid);
        virtualizer.scrollToIndex(next);
      }
    } else if (e.key === 'Enter') attach(current);
    else return;
    e.preventDefault();
  };

  return (
    <Modal
      open
      onClose={close}
      title={t('debug.attach.title')}
      icon={<Plug size={16} />}
      width={640}
      resizable="attach-process"
      footer={
        <>
          <button type="button" className="btn ghost" onClick={load}>
            <RefreshCw size={13} /> {t('debug.attach.refresh')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!current}
            onClick={() => attach(current)}
          >
            {t('debug.attach.attach')}
          </button>
        </>
      }
    >
      <div className="attach-picker" onKeyDown={onKeyDown}>
        <div className="attach-filters">
          <input
            className="input"
            type="search"
            placeholder={t('debug.attach.filter')}
            aria-label={t('debug.attach.filter')}
            value={query}
            data-autofocus
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="attach-dotnet">
            <Switch on={dotnetOnly} onChange={setDotnetOnly} label={t('debug.attach.dotnetOnly')} />
            {t('debug.attach.dotnetOnly')}
          </label>
        </div>
        {error !== null ? (
          <p className="output-notice error" role="alert">
            {describeError(error, t)}
          </p>
        ) : processes === null ? (
          <Empty title={t('common.loading')} />
        ) : !shown.length ? (
          <Empty title={t('debug.attach.none')} />
        ) : (
          <div
            ref={scroller}
            className="attach-list"
            role="listbox"
            aria-label={t('debug.attach.processes')}
            tabIndex={-1}
            aria-activedescendant={current ? `proc-${current.pid}` : undefined}
          >
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((item) => {
                const process = shown[item.index];
                return (
                  <div
                    key={process.pid}
                    id={`proc-${process.pid}`}
                    role="option"
                    aria-selected={item.index === index}
                    className={`attach-row${item.index === index ? ' selected' : ''}`}
                    style={{ top: item.start, height: ROW_HEIGHT }}
                    onClick={() => setSelected(process.pid)}
                    onDoubleClick={() => attach(process)}
                  >
                    <span className="attach-name">
                      {process.name}
                      <span className="faint"> · {process.pid}</span>
                    </span>
                    <span className="attach-command" data-tip={process.commandLine}>
                      {process.commandLine}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function AttachDialog() {
  const tabId = useDebug((s) => s.attachTab);
  return tabId ? <Picker tabId={tabId} /> : null;
}
