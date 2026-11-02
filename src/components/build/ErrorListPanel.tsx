// Error List panel (issue #23): errors, warnings and messages of the last .NET build of the active
// main tab, as in Visual Studio: toggles with their counts, columns code, description, project,
// file and line; a click (or Enter) opens the place in the editor. Virtualised: a solution with
// thousands of warnings stays fluid.
import { useVirtualizer } from '@tanstack/react-virtual';
import { CircleAlert, CircleX, Hammer, Info, Loader2, TriangleAlert } from 'lucide-react';
import { memo, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT, type Translate } from '../../i18n';
import type { Diagnostic, Severity } from '../../lib/diagnostics';
import { openLocation } from '../../lib/navigation';
import { shortcutText } from '../../lib/shortcuts';
import { useTabBuild } from '../../store/build';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import { BuildResultText } from './BuildResultText';
import '../../styles/output.css';

const ROW_HEIGHT = 24;

const SEVERITY_ICONS: Record<Severity, typeof CircleX> = {
  error: CircleX,
  warning: TriangleAlert,
  message: Info,
};

/** Opens the place of a diagnostic, or says why it cannot be opened. */
function open(tabId: string, d: Diagnostic, t: Translate) {
  if (d.file) openLocation(tabId, d.file, Math.max(1, d.line), Math.max(1, d.column));
  else if (d.printedFile) notify.info(t('output.outside', { path: d.printedFile }));
}

export function ErrorListPanel() {
  const tab = useActiveTab();
  // React tip: `key` gives each main tab its own filters, selection and scrolling.
  return <TabErrorList key={tab.id} tabId={tab.id} />;
}

function TabErrorList({ tabId }: { tabId: string }) {
  const t = useT();
  const build = useTabBuild(tabId);
  const [shown, setShown] = useState<Record<Severity, boolean>>({
    error: true,
    warning: true,
    message: false,
  });
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    const out: Record<Severity, number> = { error: 0, warning: 0, message: 0 };
    for (const d of build.diagnostics) out[d.severity]++;
    return out;
  }, [build.diagnostics]);
  // Errors first, then warnings, then messages; each in order of appearance (stable sort).
  const rows = useMemo(() => {
    const text = query.trim().toLowerCase();
    const rank: Record<Severity, number> = { error: 0, warning: 1, message: 2 };
    return build.diagnostics
      .filter(
        (d) =>
          shown[d.severity] &&
          (!text ||
            `${d.code} ${d.message} ${d.projectName} ${d.file ?? d.printedFile ?? ''}`
              .toLowerCase()
              .includes(text)),
      )
      .sort((a, b) => rank[a.severity] - rank[b.severity]);
  }, [build.diagnostics, shown, query]);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });
  const current = Math.min(selected, rows.length - 1);

  // Keyboard, as a grid of an IDE: ↑ ↓ Home End move, Enter opens.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const go = (index: number) => {
      const next = Math.max(0, Math.min(rows.length - 1, index));
      setSelected(next);
      virtualizer.scrollToIndex(next);
    };
    switch (e.key) {
      case 'ArrowDown':
        go(current + 1);
        break;
      case 'ArrowUp':
        go(current - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(rows.length - 1);
        break;
      case 'Enter':
        if (rows[current]) open(tabId, rows[current], t);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const toggle = (severity: Severity) => setShown((s) => ({ ...s, [severity]: !s[severity] }));
  const toggles: [Severity, string][] = [
    ['error', t('build.errors.errors', { count: counts.error })],
    ['warning', t('build.errors.warnings', { count: counts.warning })],
    ['message', t('build.errors.messages', { count: counts.message })],
  ];

  let body;
  if (!build.diagnostics.length)
    body = build.running ? (
      <Empty icon={<Loader2 size={24} className="spin" />} title={t('build.errors.running')} />
    ) : (
      <Empty icon={<CircleAlert size={28} />} title={t('build.errors.empty')}>
        <p className="faint">{t('build.errors.emptyHint', { key: shortcutText('build', t) })}</p>
      </Empty>
    );
  else if (!rows.length) body = <Empty title={t('build.errors.hidden')} />;
  else
    body = (
      <div
        ref={scroller}
        className="error-grid-scroll"
        tabIndex={0}
        role="rowgroup"
        aria-activedescendant={`err-${tabId}-${current}`}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => (
            <ErrorRow
              key={rows[item.index].key}
              id={`err-${tabId}-${item.index}`}
              index={item.index}
              diagnostic={rows[item.index]}
              top={item.start}
              selected={item.index === current}
              tabId={tabId}
              onSelect={setSelected}
            />
          ))}
        </div>
      </div>
    );

  return (
    <div className="error-list">
      <div className="error-list-toolbar">
        {toggles.map(([severity, label]) => {
          const Icon = SEVERITY_ICONS[severity];
          return (
            <button
              key={severity}
              type="button"
              className="error-toggle"
              aria-pressed={shown[severity]}
              onClick={() => toggle(severity)}
            >
              <Icon size={14} className={`sev-${severity}`} aria-hidden />
              {label}
            </button>
          );
        })}
        <input
          className="input error-list-filter"
          type="search"
          placeholder={t('build.errors.filter')}
          aria-label={t('build.errors.filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="grow" />
        <span className="error-list-result">
          {build.running ? (
            <>
              <Loader2 size={13} className="spin" aria-hidden />
              {t('build.running', {
                action: t(`build.actions.${build.running.action}`),
                target: build.running.target,
              })}
            </>
          ) : (
            build.result && (
              <>
                <Hammer size={13} aria-hidden />
                <BuildResultText result={build.result} />
              </>
            )
          )}
        </span>
      </div>
      <div
        className="error-grid"
        role="grid"
        aria-label={t('build.errors.list')}
        aria-rowcount={rows.length + 1}
      >
        <div className="error-row error-head" role="row" aria-rowindex={1}>
          <span role="columnheader" aria-label={t('build.errors.severity.error')} />
          <span role="columnheader">{t('build.errors.columns.code')}</span>
          <span role="columnheader">{t('build.errors.columns.description')}</span>
          <span role="columnheader">{t('build.errors.columns.project')}</span>
          <span role="columnheader">{t('build.errors.columns.file')}</span>
          <span role="columnheader" className="error-line">
            {t('build.errors.columns.line')}
          </span>
        </div>
        {body}
      </div>
    </div>
  );
}

interface ErrorRowProps {
  id: string;
  index: number;
  diagnostic: Diagnostic;
  top: number;
  selected: boolean;
  tabId: string;
  onSelect: (index: number) => void;
}

// React tip: `memo` with a diagnostic object that keeps its identity: scrolling only renders the
// rows that come into view.
const ErrorRow = memo(function ErrorRow({
  id,
  index,
  diagnostic: d,
  top,
  selected,
  tabId,
  onSelect,
}: ErrorRowProps) {
  const t = useT();
  const Icon = SEVERITY_ICONS[d.severity];
  const file = d.file ?? d.printedFile ?? '';
  const name = file.split('/').pop() ?? '';
  return (
    <div
      id={id}
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selected}
      className={`error-row${selected ? ' selected' : ''}`}
      style={{ transform: `translateY(${top}px)`, height: ROW_HEIGHT }}
      onClick={() => {
        onSelect(index);
        open(tabId, d, t);
      }}
    >
      <span role="gridcell">
        <Icon
          size={14}
          className={`sev-${d.severity}`}
          aria-label={t(`build.errors.severity.${d.severity}`)}
        />
      </span>
      <span role="gridcell" className="error-code">
        {d.code}
      </span>
      <span role="gridcell" data-tip={d.message}>
        {d.message}
      </span>
      <span role="gridcell" className="error-project" data-tip={d.project ?? undefined}>
        {d.projectName}
      </span>
      <span role="gridcell" className="error-file" data-tip={file || undefined}>
        {name}
      </span>
      <span role="gridcell" className="error-line">
        {d.line || ''}
      </span>
    </div>
  );
});
