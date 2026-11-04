// Findings panel (ADR 0010, issues #52, #53): findings published by the plugins (CodeQL,
// SonarQube… SARIF-shaped) for the workspace of the active tab. Toggles by severity with their
// counts, filter by provider and text, groups by severity, rule or file, virtualised as the
// Error List (rows in `memo`, stable props); the detail of the selected finding shows the
// rule's help, the code flows (source → sink steps, each one opens its place), the actions of
// its plugin and the local dismissal with a reason (`.baku/analysis.json`). Loaded on first
// display (`React.lazy`); showing it activates the plugins waiting for `onView:findings`.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openLocation } from '../../lib/navigation';
import { useSettings } from '../../store/settings';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../../components/Select';
import { Empty } from '../../components/ui';
import { notify } from '../../store/toasts';
import {
  countBySeverity,
  findingRows,
  itemsOf,
  plainMessage,
  GROUP_BY,
  SEVERITIES,
  type Filters,
  type GroupBy,
  type Item,
  type Row,
  type Severity,
} from '../findings/model';
import { useFindings, useRootFindings } from '../findings/store';
import { usePlugins } from '../store';
import { manifestText } from '../model';
import type { DismissReason } from '../types';
import { PluginMarkdown } from './Markdown';
import './plugins.css';

const ROW_HEIGHT = 24;
const REASONS: DismissReason[] = ['false-positive', 'wont-fix', 'used-in-tests', 'other'];
const DEFAULT_SHOWN: ReadonlySet<Severity> = new Set(SEVERITIES);

export default function FindingsPanel() {
  const tab = useActiveTab();
  // Showing the panel activates the plugins that wait for it.
  useEffect(() => {
    void import('../manager').then((m) => m.trigger('onView:findings'));
  }, []);
  const root = tab.workspace?.root;
  if (!root) return <NoWorkspace />;
  // React tip: `key` gives each workspace its own filters and selection.
  return <WorkspaceFindings key={`${tab.id}:${root}`} tabId={tab.id} root={root} />;
}

function NoWorkspace() {
  const t = useT();
  return <Empty icon={<ShieldCheck size={28} />} title={t('plugins.findings.noWorkspace')} />;
}

function WorkspaceFindings({ tabId, root }: { tabId: string; root: string }) {
  const t = useT();
  const findings = useRootFindings(root);
  const selectedKey = useFindings((s) => s.selected[root] ?? null);
  const [shown, setShown] = useState<ReadonlySet<Severity>>(DEFAULT_SHOWN);
  const [provider, setProvider] = useState('all');
  const [query, setQuery] = useState('');
  const [groupBy, setGroupBy] = useState<GroupBy>('severity');
  const [showDismissed, setShowDismissed] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const scroller = useRef<HTMLDivElement>(null);

  const collections = useMemo(() => Object.values(findings.collections), [findings.collections]);
  const items = useMemo(
    () => itemsOf(collections, findings.dismissed),
    [collections, findings.dismissed],
  );
  const counts = useMemo(() => countBySeverity(items), [items]);
  const dismissedCount = useMemo(() => items.filter((i) => i.dismissed).length, [items]);
  const filters: Filters = useMemo(
    () => ({ severities: shown, provider, query, showDismissed }),
    [shown, provider, query, showDismissed],
  );
  const rows = useMemo(
    () => findingRows(items, filters, groupBy, collapsed),
    [items, filters, groupBy, collapsed],
  );
  const selected = useMemo(
    () => items.find((i) => i.key === selectedKey) ?? null,
    [items, selectedKey],
  );
  const found = selectedKey === null ? -1 : rows.findIndex((r) => r.key === selectedKey);
  const current = found >= 0 ? found : 0;

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  // React tip: stable callbacks, so that the `memo` rows do not render again.
  const select = useCallback((key: string) => useFindings.getState().select(root, key), [root]);
  const toggle = useCallback(
    (key: string, open?: boolean) =>
      setCollapsed((c) => {
        const next = new Set(c);
        const expand = open ?? next.has(key);
        if (expand) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );
  const openItem = useCallback(
    (item: Item) => {
      if (item.path)
        openLocation(tabId, item.path, Math.max(1, item.line), Math.max(1, item.column));
    },
    [tabId],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[current];
    const go = (index: number) => {
      const next = Math.max(0, Math.min(rows.length - 1, index));
      if (!rows[next]) return;
      select(rows[next].key);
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
      case 'ArrowRight':
        if (row?.kind !== 'group') return;
        if (row.expanded) go(current + 1);
        else toggle(row.key, true);
        break;
      case 'ArrowLeft':
        if (row?.kind === 'group') toggle(row.key, false);
        else
          for (let i = current - 1; i >= 0; i--)
            if (rows[i].kind === 'group') {
              go(i);
              break;
            }
        break;
      case 'Enter':
        if (row?.kind === 'group') toggle(row.key);
        else if (row) openItem(row.item);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const providers = useMemo(
    () => [
      { value: 'all', label: t('plugins.findings.allProviders') },
      ...collections.map((c) => ({ value: c.key, label: c.label })),
    ],
    [collections, t],
  );

  let body;
  if (!items.length)
    body = (
      <Empty icon={<ShieldCheck size={28} />} title={t('plugins.findings.empty')}>
        <p className="faint">{t('plugins.findings.emptyHint')}</p>
      </Empty>
    );
  else if (!rows.length) body = <Empty title={t('plugins.findings.hidden')} />;
  else
    body = (
      <div
        ref={scroller}
        className="findings-scroll"
        tabIndex={0}
        role={groupBy === 'none' ? 'listbox' : 'tree'}
        aria-label={t('plugins.findings.list')}
        aria-activedescendant={`finding-${current}`}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index];
            return (
              <FindingRow
                key={row.key}
                id={`finding-${v.index}`}
                row={row}
                top={v.start}
                selected={v.index === current}
                groupBy={groupBy}
                onSelect={select}
                onToggle={toggle}
                onOpen={openItem}
              />
            );
          })}
        </div>
      </div>
    );

  return (
    <div className="findings-panel">
      <div className="error-list-toolbar">
        {SEVERITIES.filter((s) => counts[s] > 0).map((severity) => (
          <button
            key={severity}
            type="button"
            className="error-toggle"
            aria-pressed={shown.has(severity)}
            onClick={() =>
              setShown((s) => {
                const next = new Set(s);
                if (next.has(severity)) next.delete(severity);
                else next.add(severity);
                return next;
              })
            }
          >
            <span className={`finding-dot sev-${severity}`} aria-hidden />
            {t(`plugins.findings.severities.${severity}`)} {counts[severity]}
          </button>
        ))}
        <input
          className="input error-list-filter"
          type="search"
          placeholder={t('plugins.findings.filter')}
          aria-label={t('plugins.findings.filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {collections.length > 1 && (
          <Select<string>
            className="error-list-group"
            aria-label={t('plugins.findings.provider')}
            value={provider}
            options={providers}
            onChange={setProvider}
          />
        )}
        <Select<GroupBy>
          className="error-list-group"
          aria-label={t('plugins.findings.groupBy')}
          value={groupBy}
          options={GROUP_BY.map((value) => ({
            value,
            label: t(`plugins.findings.groups.${value}`),
          }))}
          onChange={setGroupBy}
        />
        <button
          type="button"
          className="error-toggle"
          aria-pressed={showDismissed}
          disabled={!dismissedCount}
          onClick={() => setShowDismissed((v) => !v)}
        >
          {showDismissed ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden />}
          {t('plugins.findings.dismissedCount', { count: dismissedCount })}
        </button>
      </div>
      <div className="findings-body">
        <div className="findings-list">{body}</div>
        {selected && <FindingDetail tabId={tabId} root={root} item={selected} />}
      </div>
    </div>
  );
}

interface RowProps {
  id: string;
  row: Row;
  top: number;
  selected: boolean;
  groupBy: GroupBy;
  onSelect(key: string): void;
  onToggle(key: string, open?: boolean): void;
  onOpen(item: Item): void;
}

const FindingRow = memo(function FindingRow({
  id,
  row,
  top,
  selected,
  groupBy,
  onSelect,
  onToggle,
  onOpen,
}: RowProps) {
  const t = useT();
  const style = { transform: `translateY(${top}px)`, height: ROW_HEIGHT };
  if (row.kind === 'group')
    return (
      <div
        id={id}
        role="treeitem"
        aria-expanded={row.expanded}
        aria-selected={selected}
        className={`finding-row finding-group${selected ? ' selected' : ''}`}
        style={style}
        onClick={() => {
          onSelect(row.key);
          onToggle(row.key);
        }}
      >
        <ChevronRight size={14} className={`chevron${row.expanded ? ' open' : ''}`} aria-hidden />
        <span className={`finding-dot sev-${row.severity}`} aria-hidden />
        <span className="finding-text">
          {groupBy === 'severity'
            ? t(`plugins.findings.severities.${row.label as Severity}`)
            : row.label}
        </span>
        <span className="finding-count">{row.count}</span>
      </div>
    );
  const { item } = row;
  return (
    <div
      id={id}
      role={row.grouped ? 'treeitem' : 'option'}
      aria-selected={selected}
      className={`finding-row${row.grouped ? ' grouped' : ''}${selected ? ' selected' : ''}${item.dismissed ? ' dismissed' : ''}`}
      style={style}
      onClick={() => onSelect(row.key)}
      onDoubleClick={() => onOpen(item)}
    >
      <span
        className={`finding-dot sev-${item.severity}`}
        aria-label={t(`plugins.findings.severities.${item.severity}`)}
      />
      <span className="finding-rule">{item.finding.ruleId}</span>
      <span className="finding-text">{plainMessage(item.finding.message)}</span>
      <span className="finding-file">
        {item.path.split('/').pop()}
        {item.line ? `:${item.line}` : ''}
      </span>
    </div>
  );
});

function FindingDetail({ tabId, root, item }: { tabId: string; root: string; item: Item }) {
  const t = useT();
  const { finding, rule } = item;
  const [reason, setReason] = useState<DismissReason>('false-positive');
  const [comment, setComment] = useState('');
  const plugin = usePlugins((s) =>
    s.list.plugins.find((p) => item.collection.startsWith(`${p.manifest.id}/`)),
  );
  const language = useSettings((s) => s.language);
  const collection = item.collection.slice(item.collection.indexOf('/') + 1);
  const actions = (plugin?.manifest.contributes?.findingActions ?? []).filter(
    (a) =>
      (!a.collections?.length || a.collections.includes(collection)) &&
      (!finding.actions || finding.actions.includes(a.id)),
  );
  const go = (path: string, line: number, column = 1) =>
    openLocation(tabId, path, Math.max(1, line), Math.max(1, column));
  const runAction = async (action: string) => {
    if (!plugin) return;
    const manager = await import('../manager');
    try {
      await manager.pluginRequest(plugin.manifest.id, 'onView:findings', (r) =>
        r.request('findings.action', { action, collection, finding }, { timeoutMs: 0 }),
      );
    } catch (e) {
      notify.error(t('plugins.findings.actionFailed'), e);
    }
  };
  return (
    <aside className="finding-detail" aria-label={t('plugins.findings.detail')}>
      <h3>
        <ShieldAlert size={15} className={`sev-${item.severity}`} aria-hidden />
        {rule?.shortDescription ?? rule?.name ?? finding.ruleId}
      </h3>
      <p className="finding-meta">
        <span className={`finding-badge sev-${item.severity}`}>
          {t(`plugins.findings.severities.${item.severity}`)}
        </span>
        <code>{finding.ruleId}</code>
        <span className="faint">{item.provider}</span>
        {finding.status && <span className="finding-badge">{finding.status}</span>}
      </p>
      <PluginMarkdown text={plainMessage(finding.message)} tabId={tabId} />
      {item.path && (
        <button
          type="button"
          className="plugin-link"
          onClick={() => go(item.path, item.line, item.column)}
        >
          {item.path}:{item.line}
        </button>
      )}
      {finding.codeFlows?.map((flow, f) => (
        <section key={f} className="finding-flow">
          <h4>{flow.message ?? t('plugins.findings.flow', { n: f + 1 })}</h4>
          <ol>
            {flow.steps.map((step, s) => (
              <li key={s}>
                <button
                  type="button"
                  className="plugin-link"
                  onClick={() => go(step.path, step.startLine, step.startColumn)}
                >
                  {step.path.split('/').pop()}:{step.startLine}
                </button>
                {step.message && <span className="faint"> {step.message}</span>}
              </li>
            ))}
          </ol>
        </section>
      ))}
      <div className="finding-actions">
        {finding.url && (
          <button
            type="button"
            className="btn small"
            onClick={() => void backend.openUrl(finding.url!)}
          >
            <ExternalLink size={13} aria-hidden /> {t('plugins.findings.openOnServer')}
          </button>
        )}
        {plugin &&
          actions.map((a) => (
            <button
              key={a.id}
              type="button"
              className="btn small"
              onClick={() => void runAction(a.id)}
            >
              {manifestText(plugin, a.title, language)}
            </button>
          ))}
      </div>
      {item.dismissed ? (
        <div className="finding-dismissal">
          <p>
            {t('plugins.findings.dismissedAs', {
              reason: t(`plugins.findings.reasons.${item.dismissed.reason}`),
              date: item.dismissed.date,
            })}
            {item.dismissed.comment ? ` — ${item.dismissed.comment}` : ''}
          </p>
          <button
            type="button"
            className="btn small"
            onClick={() => void useFindings.getState().restore(root, [item])}
          >
            <RotateCcw size={13} aria-hidden /> {t('plugins.findings.restore')}
          </button>
        </div>
      ) : (
        <div className="finding-dismissal">
          <Select<DismissReason>
            aria-label={t('plugins.findings.reason')}
            value={reason}
            options={REASONS.map((value) => ({
              value,
              label: t(`plugins.findings.reasons.${value}`),
            }))}
            onChange={setReason}
          />
          <input
            className="input"
            placeholder={t('plugins.findings.comment')}
            aria-label={t('plugins.findings.comment')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button
            type="button"
            className="btn small"
            onClick={() =>
              void useFindings
                .getState()
                .dismiss(root, [item], reason, comment.trim() || undefined)
                .catch((e) => notify.error(t('plugins.findings.dismissFailed'), e))
            }
          >
            <EyeOff size={13} aria-hidden /> {t('plugins.findings.dismiss')}
          </button>
        </div>
      )}
      {(rule?.helpMarkdown || rule?.helpUri) && (
        <section className="finding-help">
          <h4>{t('plugins.findings.help')}</h4>
          {rule.helpMarkdown && <PluginMarkdown text={rule.helpMarkdown} tabId={tabId} />}
          {rule.helpUri && /^https:\/\//.test(rule.helpUri) && (
            <button
              type="button"
              className="plugin-link"
              onClick={() => void backend.openUrl(rule.helpUri!)}
            >
              {rule.helpUri}
            </button>
          )}
        </section>
      )}
    </aside>
  );
}
