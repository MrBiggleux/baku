// Views of the plugins (ADR 0010): trees, tables and Markdown declared in `contributes.views`,
// drawn by Baku from the data the plugin gives (`view.data`), so that they follow the theme,
// the keyboard and the translations; the bar of a view (its choices and search, API 1.1); the
// selected item's Markdown detail with its buttons (issues, pull requests and pages of the
// built-in Jira, GitHub and Confluence plugins, rules of an analyzer); `views.reveal` selects a
// view and an item. The list and the detail are split by a handle (pointer or arrow keys), and the
// list can be hidden to give the detail the whole panel (previous / next item from the detail),
// both remembered per view (`viewLayout.ts`). Loaded on first display.
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  LayoutList,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type {
  ItemAction,
  ItemDetail,
  ItemTarget,
  TableRow,
  ViewData,
  ViewItem,
  ViewQuery,
  ViewToolbar,
} from '@baku/plugin-api';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openLocation } from '../../lib/navigation';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../../components/Select';
import { Splitter } from '../../components/Splitter';
import { Empty } from '../../components/ui';
import { usePlugins } from '../store';
import { activeViews, type PluginViewRef } from '../views';
import { PluginIcon } from './icons';
import { PluginMarkdown } from './Markdown';
import { detailSize, neighbour, STACKED_BELOW, useViewLayout } from './viewLayout';
import './plugins.css';

type ViewRef = PluginViewRef;

async function ask<T>(
  pluginId: string,
  view: string,
  call: (r: import('../runtime').PluginRuntime) => Promise<T>,
) {
  const manager = await import('../manager');
  return manager.pluginRequest(pluginId, `onView:${view}`, call);
}

export default function PluginViewsPanel() {
  const t = useT();
  const language = useSettings((s) => s.language);
  const plugins = usePlugins((s) => s.list.plugins);
  const views: ViewRef[] = useMemo(() => activeViews(plugins, language), [plugins, language]);
  const [chosen, setChosen] = useState<string | null>(null);
  // `views.reveal` of a plugin: that view, its item selected (the request's `n` changes).
  const reveal = usePlugins((s) => s.reveal);
  const revealKey = reveal ? `${reveal.pluginId}\n${reveal.view}` : null;
  const [revealed, setRevealed] = useState(0);
  if (reveal && reveal.n !== revealed && views.some((v) => v.key === revealKey)) {
    // React tip: state adjusted while rendering (no effect, no extra paint).
    setRevealed(reveal.n);
    setChosen(revealKey);
  }
  const current = views.find((v) => v.key === chosen) ?? views[0];
  const kind = useViewLayout((s) => (current ? s.kinds[current.key] : undefined));
  const listHidden = useViewLayout((s) => !!(current && s.views[current.key]?.listHidden));
  if (!current) return <Empty icon={<LayoutList size={28} />} title={t('plugins.views.empty')} />;
  return (
    <div className="plugin-views">
      <div className="plugin-views-toolbar">
        <Select<string>
          aria-label={t('plugins.views.choose')}
          value={current.key}
          options={views.map((v) => ({ value: v.key, label: v.label }))}
          onChange={setChosen}
        />
        <span className="grow" />
        {(kind === 'tree' || kind === 'table') && (
          <button
            type="button"
            className="icon-btn small"
            aria-pressed={listHidden}
            aria-label={t('plugins.views.hideList')}
            data-tip={t(listHidden ? 'plugins.views.showList' : 'plugins.views.hideList')}
            onClick={() => useViewLayout.getState().set(current.key, { listHidden: !listHidden })}
          >
            {listHidden ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('plugins.views.refresh')}
          data-tip={t('plugins.views.refresh')}
          onClick={() => usePlugins.getState().bumpView(current.pluginId, current.view)}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {/* React tip: `key` resets the content (data, selection) when another view is chosen. */}
      <ViewContent
        key={current.key}
        view={current}
        reveal={reveal && revealKey === current.key ? reveal : null}
      />
    </div>
  );
}

/** A detail as Markdown and buttons. */
function detailOf(d: ItemDetail | null): { text: string | null; actions: ItemAction[] } {
  if (d === null || d === undefined) return { text: null, actions: [] };
  if (typeof d === 'string') return { text: d, actions: [] };
  return { text: d.markdown ?? '', actions: Array.isArray(d.actions) ? d.actions : [] };
}

const SEARCH_DELAY = 300;

function ViewContent({
  view,
  reveal,
}: {
  view: ViewRef;
  reveal: { item: string; n: number } | null;
}) {
  const t = useT();
  const tab = useActiveTab();
  const version = usePlugins((s) => s.viewVersions[view.key] ?? 0);
  const [data, setData] = useState<ViewData | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [selected, setSelected] = useState<{ id: string; detail: boolean } | null>(null);
  // The detail of an item, kept with its id: shown only while that item is selected.
  const [detail, setDetail] = useState<{
    id: string;
    text: string | null;
    actions: ItemAction[];
  } | null>(null);
  // The bar: the user's choices and search (debounced), sent with every `view.data`.
  const [query, setQuery] = useState<ViewQuery>({ choices: {}, search: '' });
  const [typed, setTyped] = useState('');
  const [toolbar, setToolbar] = useState<ViewToolbar | undefined>(undefined);
  const [revealed, setRevealed] = useState(0);
  if (reveal && reveal.n !== revealed) {
    setRevealed(reveal.n);
    // An empty item only shows the view (palette command).
    if (reveal.item) setSelected({ id: reveal.item, detail: true });
  }
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchKind = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const timer = searchTimer;
    return () => clearTimeout(timer.current ?? undefined);
  }, []);

  useEffect(() => {
    let live = true;
    ask(view.pluginId, view.view, (r) => r.request('view.data', { view: view.view, query }))
      .then((d) => {
        if (!live) return;
        setData(d);
        setFailed(null);
        if (d) useViewLayout.getState().setKind(view.key, d.kind);
        if (d && d.kind !== 'markdown') {
          setToolbar(d.toolbar);
          // Another kind of search (a text, then a JQL query): the field starts again from
          // the plugin's value.
          const kind = d.toolbar?.search ? (d.toolbar.search.placeholder ?? '') : null;
          if (kind !== searchKind.current) {
            searchKind.current = kind;
            setTyped(d.toolbar?.search?.value ?? '');
            if (query.search) setQuery((q) => ({ ...q, search: '' }));
          }
        }
      })
      .catch((e) => live && setFailed(e));
    return () => {
      live = false;
    };
  }, [view, version, query]);

  // The list hidden: the detail takes the panel, and an item is always shown (the first one with a
  // detail until the user moves); previous / next from the detail.
  const layout = useViewLayout((s) => s.views[view.key]);
  const listHidden = !!layout?.listHidden && !!data && data.kind !== 'markdown';
  const withDetail = useMemo(
    () =>
      !data || data.kind === 'markdown'
        ? []
        : data.kind === 'table'
          ? data.rows.filter((r) => r.detail).map((r) => r.id)
          : data.items.filter((i) => i.detail).map((i) => i.id),
    [data],
  );
  const shown =
    selected ?? (listHidden && withDetail.length ? { id: withDetail[0], detail: true } : null);
  // The body's size: the detail beside the list, or under it in a narrow panel.
  const [box, setBox] = useState({ width: 0, height: 0 });
  const observer = useRef<ResizeObserver | null>(null);
  const measure = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element || typeof ResizeObserver === 'undefined') return;
    // React tip: a callback ref follows the element as it mounts and unmounts.
    observer.current = new ResizeObserver(([entry]) =>
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.current.observe(element);
  }, []);
  const stacked = box.width > 0 && box.width < STACKED_BELOW;
  const split = detailSize(
    stacked ? box.height : box.width,
    stacked,
    stacked ? layout?.height : layout?.width,
  );

  useEffect(() => {
    let live = true;
    if (!shown?.detail) return;
    const id = shown.id;
    ask(view.pluginId, view.view, (r) => r.request('view.detail', { view: view.view, item: id }))
      .then((d) => live && setDetail({ id, ...detailOf(d) }))
      .catch(() => live && setDetail({ id, text: null, actions: [] }));
    return () => {
      live = false;
    };
  }, [view, shown?.id, shown?.detail, version]);

  const choose = (choice: string, value: string) =>
    setQuery((q) => ({ ...q, choices: { ...q.choices, [choice]: value } }));
  const search = (text: string) => {
    setTyped(text);
    clearTimeout(searchTimer.current ?? undefined);
    searchTimer.current = setTimeout(
      () => setQuery((q) => ({ ...q, search: text.trim() })),
      SEARCH_DELAY,
    );
  };
  const bar = toolbar && (toolbar.choices?.length || toolbar.search) && (
    <div className="plugin-view-bar">
      {toolbar.choices?.map((choice) => (
        <Select<string>
          key={choice.id}
          aria-label={choice.title}
          value={query.choices[choice.id] ?? choice.value}
          options={choice.options.map((o) => ({ value: o.value, label: o.title }))}
          onChange={(value) => choose(choice.id, value)}
        />
      ))}
      {toolbar.search && (
        <label className="plugin-view-search">
          <Search size={13} aria-hidden />
          <input
            className="input"
            type="search"
            aria-label={toolbar.search.placeholder ?? t('plugins.views.search')}
            placeholder={toolbar.search.placeholder ?? t('plugins.views.search')}
            value={typed}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              clearTimeout(searchTimer.current ?? undefined);
              setQuery((q) => ({ ...q, search: typed.trim() }));
            }}
          />
        </label>
      )}
    </div>
  );

  const open = useCallback(
    (target: ItemTarget) => {
      if (target.location)
        openLocation(
          tab.id,
          target.location.path,
          target.location.line ?? 1,
          target.location.column ?? 1,
        );
      else if (target.url && /^https?:\/\//.test(target.url)) void backend.openUrl(target.url);
      else if (target.command)
        void import('../manager').then((m) =>
          m.runPluginCommand(view.pluginId, target.command!, target.args),
        );
    },
    [tab.id, view.pluginId],
  );
  const action = useCallback(
    (item: string, id: string) =>
      void ask(view.pluginId, view.view, (r) =>
        r.request('view.action', { view: view.view, item, action: id }, { timeoutMs: 0 }),
      ).catch((e) => notify.error(t('plugins.views.actionFailed'), e)),
    [view, t],
  );

  if (failed)
    return (
      <>
        {bar}
        <Empty title={t('plugins.views.failed')}>{describeError(failed, t)}</Empty>
      </>
    );
  if (!data)
    return (
      <>
        {bar}
        <div className="plugin-view-message">{t('common.loading')}</div>
      </>
    );
  let content;
  if (data.kind === 'markdown')
    content = (
      <div className="plugin-view-items">
        <div style={{ padding: 10 }}>
          <PluginMarkdown text={data.markdown} tabId={tab.id} />
        </div>
      </div>
    );
  else if (data.kind === 'table')
    content = (
      <div className="plugin-view-items">
        {data.message && <div className="plugin-view-message">{data.message}</div>}
        <table className="plugin-table">
          <thead>
            <tr>
              {data.columns.map((c) => (
                <th key={c.id} style={c.width ? { width: c.width } : undefined}>
                  {c.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <TableLine
                key={row.id}
                row={row}
                columns={data.columns.map((c) => c.id)}
                selected={selected?.id === row.id}
                onSelect={setSelected}
                onOpen={open}
              />
            ))}
          </tbody>
        </table>
      </div>
    );
  else
    content = (
      <ul className="plugin-view-items" role="tree" aria-label={view.label}>
        {data.message && <li className="plugin-view-message">{data.message}</li>}
        {data.items.map((item) => (
          <TreeItem
            key={item.id}
            view={view}
            item={item}
            selected={selected?.id ?? null}
            onSelect={setSelected}
            onOpen={open}
            onAction={action}
          />
        ))}
      </ul>
    );
  const hasDetail =
    !!detail && detail.id === shown?.id && (!!detail.text || detail.actions.length > 0);
  const step = (direction: 1 | -1) => {
    const next = neighbour(withDetail, shown?.id ?? null, direction);
    if (next) setSelected({ id: next, detail: true });
  };
  const at = shown ? withDetail.indexOf(shown.id) : -1;
  return (
    <>
      {bar}
      <div
        ref={measure}
        className={`plugin-view-body${stacked ? ' stacked' : ''}${listHidden ? ' list-hidden' : ''}`}
      >
        {!listHidden && content}
        {hasDetail && !listHidden && (
          <Splitter
            size={split.size}
            min={split.min}
            max={split.max}
            edge="start"
            orientation={stacked ? 'horizontal' : 'vertical'}
            label={t('plugins.views.detail')}
            onResize={(size) =>
              useViewLayout.getState().set(view.key, stacked ? { height: size } : { width: size })
            }
            onReset={() =>
              useViewLayout
                .getState()
                .set(view.key, stacked ? { height: undefined } : { width: undefined })
            }
          />
        )}
        {listHidden && (
          <div className="plugin-view-nav" role="group" aria-label={t('plugins.views.navigation')}>
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('plugins.views.previous')}
              data-tip={t('plugins.views.previous')}
              disabled={at <= 0}
              onClick={() => step(-1)}
            >
              <ChevronUp size={14} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('plugins.views.next')}
              data-tip={t('plugins.views.next')}
              disabled={at >= withDetail.length - 1}
              onClick={() => step(1)}
            >
              <ChevronDown size={14} />
            </button>
            <span className="faint">
              {at >= 0
                ? t('plugins.views.position', { at: at + 1, total: withDetail.length })
                : t('plugins.views.noItem')}
            </span>
          </div>
        )}
        {hasDetail && detail && (
          <aside
            className="plugin-view-detail"
            aria-label={t('plugins.views.detail')}
            style={listHidden ? undefined : { flexBasis: split.size }}
            onKeyDown={(e) => {
              // Alt+↑ / Alt+↓: the previous or next item, the list shown or not.
              if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
              e.preventDefault();
              step(e.key === 'ArrowDown' ? 1 : -1);
            }}
          >
            {detail.actions.length > 0 && (
              <div className="plugin-detail-actions">
                {detail.actions.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="btn small"
                    onClick={() => action(detail.id, a.id)}
                  >
                    {a.icon && <PluginIcon name={a.icon} size={13} />} {a.title}
                  </button>
                ))}
              </div>
            )}
            {detail.text && <PluginMarkdown text={detail.text} tabId={tab.id} />}
          </aside>
        )}
      </div>
    </>
  );
}

function TableLine({
  row,
  columns,
  selected,
  onSelect,
  onOpen,
}: {
  row: TableRow;
  columns: string[];
  selected: boolean;
  onSelect(s: { id: string; detail: boolean }): void;
  onOpen(target: ItemTarget): void;
}) {
  return (
    <tr
      tabIndex={0}
      className={selected ? 'selected' : undefined}
      aria-selected={selected}
      onClick={() => onSelect({ id: row.id, detail: !!row.detail })}
      onDoubleClick={() => onOpen(row)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen(row);
        else if (e.key === ' ') onSelect({ id: row.id, detail: !!row.detail });
      }}
    >
      {columns.map((c) => (
        <td key={c}>{row.cells[c] ?? ''}</td>
      ))}
    </tr>
  );
}

function TreeItem({
  view,
  item,
  selected,
  onSelect,
  onOpen,
  onAction,
}: {
  view: ViewRef;
  item: ViewItem;
  selected: string | null;
  onSelect(s: { id: string; detail: boolean }): void;
  onOpen(target: ItemTarget): void;
  onAction(item: string, action: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<ViewItem[] | null>(
    Array.isArray(item.children) ? item.children : null,
  );
  const expandable = !!item.children;
  const expand = (next: boolean) => {
    setOpen(next);
    if (next && !children && item.children === true)
      void ask(view.pluginId, view.view, (r) =>
        r.request('view.data', { view: view.view, parent: item.id }),
      ).then((d) => setChildren(d && d.kind === 'tree' ? d.items : []));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter') onOpen(item);
    else if (e.key === 'ArrowRight' && expandable) expand(true);
    else if (e.key === 'ArrowLeft' && expandable) expand(false);
    else if (e.key === ' ') onSelect({ id: item.id, detail: !!item.detail });
    else return;
    e.preventDefault();
  };
  return (
    <li
      role="treeitem"
      aria-expanded={expandable ? open : undefined}
      aria-selected={selected === item.id}
    >
      <div
        className={`plugin-view-item${selected === item.id ? ' selected' : ''}`}
        tabIndex={0}
        data-tip={item.tooltip}
        onClick={() => {
          onSelect({ id: item.id, detail: !!item.detail });
          if (expandable) expand(!open);
        }}
        onDoubleClick={() => onOpen(item)}
        onKeyDown={onKeyDown}
      >
        {expandable ? (
          <ChevronRight size={13} className={`chevron${open ? ' open' : ''}`} aria-hidden />
        ) : (
          <span style={{ width: 13 }} />
        )}
        <PluginIcon name={item.icon} size={14} />
        <span className="plugin-view-label">{item.label}</span>
        {item.description && <span className="faint">{item.description}</span>}
        {item.badge && (
          <span className={`plugin-badge tone-${item.badge.tone ?? 'neutral'}`}>
            {item.badge.text}
          </span>
        )}
        {item.actions?.map((a) => {
          return (
            <button
              key={a.id}
              type="button"
              className="icon-btn small"
              aria-label={a.title}
              data-tip={a.title}
              onClick={(e) => {
                e.stopPropagation();
                onAction(item.id, a.id);
              }}
            >
              {a.icon ? <PluginIcon name={a.icon} size={13} /> : a.title}
            </button>
          );
        })}
      </div>
      {open && children && (
        <ul role="group">
          {children.map((child) => (
            <TreeItem
              key={child.id}
              view={view}
              item={child}
              selected={selected}
              onSelect={onSelect}
              onOpen={onOpen}
              onAction={onAction}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
