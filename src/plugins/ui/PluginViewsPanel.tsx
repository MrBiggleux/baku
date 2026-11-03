// Views of the plugins (ADR 0010): trees, tables and Markdown declared in `contributes.views`,
// drawn by Baku from the data the plugin gives (`view.data`), so that they follow the theme,
// the keyboard and the translations; the selected item's Markdown detail on the side (issues,
// pull requests of the connectors, rules of an analyzer). Loaded on first display.
import { ChevronRight, LayoutList, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import type { ItemTarget, TableRow, ViewData, ViewItem } from '@baku/plugin-api';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openLocation } from '../../lib/navigation';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../../components/Select';
import { Empty } from '../../components/ui';
import { manifestText } from '../model';
import { usePlugins } from '../store';
import { PluginIcon } from './icons';
import { PluginMarkdown } from './Markdown';
import './plugins.css';

interface ViewRef {
  key: string;
  pluginId: string;
  view: string;
  label: string;
}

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
  const views: ViewRef[] = useMemo(
    () =>
      plugins
        .filter((p) => p.active)
        .flatMap((p) =>
          (p.manifest.contributes?.views ?? []).map((v) => ({
            key: `${p.manifest.id}\n${v.id}`,
            pluginId: p.manifest.id,
            view: v.id,
            label: `${manifestText(p, p.manifest.name, language)} · ${manifestText(p, v.title, language)}`,
          })),
        ),
    [plugins, language],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const current = views.find((v) => v.key === chosen) ?? views[0];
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
      <ViewContent key={current.key} view={current} />
    </div>
  );
}

function ViewContent({ view }: { view: ViewRef }) {
  const t = useT();
  const tab = useActiveTab();
  const version = usePlugins((s) => s.viewVersions[view.key] ?? 0);
  const [data, setData] = useState<ViewData | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [selected, setSelected] = useState<{ id: string; detail: boolean } | null>(null);
  // The detail of an item, kept with its id: shown only while that item is selected.
  const [detail, setDetail] = useState<{ id: string; text: string | null } | null>(null);

  useEffect(() => {
    let live = true;
    ask(view.pluginId, view.view, (r) => r.request('view.data', { view: view.view }))
      .then((d) => {
        if (live) {
          setData(d);
          setFailed(null);
        }
      })
      .catch((e) => live && setFailed(e));
    return () => {
      live = false;
    };
  }, [view, version]);

  useEffect(() => {
    let live = true;
    if (!selected?.detail) return;
    const id = selected.id;
    ask(view.pluginId, view.view, (r) => r.request('view.detail', { view: view.view, item: id }))
      .then((d) => live && setDetail({ id, text: d ?? null }))
      .catch(() => live && setDetail({ id, text: null }));
    return () => {
      live = false;
    };
  }, [view, selected, version]);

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

  if (failed) return <Empty title={t('plugins.views.failed')} />;
  if (!data) return <div className="plugin-view-message">{t('common.loading')}</div>;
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
  return (
    <div className="plugin-view-body">
      {content}
      {detail?.text && detail.id === selected?.id && (
        <aside className="plugin-view-detail">
          <PluginMarkdown text={detail.text} tabId={tab.id} />
        </aside>
      )}
    </div>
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
        <span>{item.label}</span>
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
