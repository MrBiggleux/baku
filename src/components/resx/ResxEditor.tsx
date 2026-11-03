// `.resx` editor (issue #62): a table with one row per key and one value column per culture
// (`X.resx`, `X.fr.resx`, `X.sr-Latn.resx`… side by side), the comment last. Missing translations
// are highlighted (filter "missing only"); the table is virtualised, searchable and sortable.
// Editing: values (multi-line), keys renamed, added or deleted in every culture at once, a culture
// added, rows copied and pasted as TSV (Excel), undo and redo. Images and files are shown with a
// preview and kept as they are; a linked file can be replaced. Nothing is written before a save
// (store/resx.ts). Keyboard: arrows, Enter or F2 edits, Escape cancels, Delete removes, Insert
// adds a key, Ctrl+C / Ctrl+V copy and paste rows, Ctrl+Z / Ctrl+Y undo and redo.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownAZ,
  Clipboard,
  ClipboardPaste,
  Copy,
  FileInput,
  Globe,
  Pencil,
  Plus,
  Redo2,
  Search,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { describeError, useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { askConfirm } from '../../lib/confirm';
import { isMenuKey, openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { onDisk } from '../../lib/locations';
import {
  addRow,
  deleteRows,
  hasMissing,
  isMissing,
  nameTaken,
  pasteRows,
  renameRow,
  rowFields,
  setComment,
  setValue,
  type ResxRow,
  type ResxTable,
} from '../../lib/resx/grid';
import { fileRefValue } from '../../lib/resx/resx';
import { parseTsv, toTsv } from '../../lib/resx/tsv';
import { isMac } from '../../lib/shortcuts';
import { useEditors } from '../../store/editors';
import { useResx } from '../../store/resx';
import { notify } from '../../store/toasts';
import { Select } from '../Select';
import { cultureLabel } from './culture';
import { CulturePicker } from './CulturePicker';
import { ResourcePreview } from './ResourcePreview';
import { findUsages } from './usages';
import '../../styles/resx.css';

const ROW_HEIGHT = 28;
type Sort = 'file' | 'asc' | 'desc';
/** Column of the focused cell: -1 the name, 0… the cultures, -2 the comment. */
const NAME = -1;
const COMMENT = -2;

/** One-line text of a value in its cell: line breaks shown as `⏎`. */
const oneLine = (value: string) => value.replace(/\r?\n/g, ' ⏎ ');

export default function ResxEditor({
  tabId,
  root,
  path,
}: {
  tabId: string;
  root: string;
  path: string;
}) {
  const t = useT();
  const locale = useLocale();
  // React tip: a narrow selector, this document's session only.
  const session = useResx((s) => s.sessions[`${tabId}\n${path}`]);
  useEffect(() => {
    void useResx.getState().open(tabId, root, path);
  }, [tabId, root, path]);

  const [query, setQuery] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const [sort, setSort] = useState<Sort>('file');
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [focus, setFocus] = useState<{ id: number; column: number } | null>(null);
  const [editing, setEditing] = useState<{ id: number; column: number } | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);

  const table = session?.table;
  const columns = table?.cultures.length ?? 0;
  const edit = useCallback(
    (change: (table: ResxTable) => ResxTable) => useResx.getState().edit(tabId, path, change),
    [tabId, path],
  );

  // Rows shown: searched (name, values, comment), missing only, sorted.
  const rows = useMemo(() => {
    if (!table) return [];
    const needle = query.trim().toLowerCase();
    let out = table.rows.filter(
      (r) =>
        (!missingOnly || hasMissing(r, columns)) &&
        (!needle ||
          r.name.toLowerCase().includes(needle) ||
          r.comment.toLowerCase().includes(needle) ||
          r.values.some((v) => r.kind === 'string' && v?.toLowerCase().includes(needle))),
    );
    if (sort !== 'file') {
      const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
      out = [...out].sort((a, b) => collator.compare(a.name, b.name) * (sort === 'asc' ? 1 : -1));
    }
    return out;
  }, [table, query, missingOnly, sort, columns]);
  const missingCount = useMemo(
    () => table?.rows.filter((r) => hasMissing(r, columns)).length ?? 0,
    [table, columns],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  const indexOf = (id: number) => rows.findIndex((r) => r.id === id);
  const focusRow = (index: number, column: number, extend = false) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, index))];
    if (!row) return;
    setFocus({ id: row.id, column });
    if (extend && anchor !== null) {
      const from = indexOf(anchor);
      const to = indexOf(row.id);
      const [a, b] = from < to ? [from, to] : [to, from];
      setSelected(new Set(rows.slice(a, b + 1).map((r) => r.id)));
    } else {
      setSelected(new Set([row.id]));
      setAnchor(row.id);
    }
    virtualizer.scrollToIndex(indexOf(row.id) >= 0 ? indexOf(row.id) : index);
  };
  const giveFocusBack = () => requestAnimationFrame(() => grid.current?.focus());

  // Editing a cell of a non-string resource is not possible: its value stays as written.
  const canEdit = (row: ResxRow, column: number) => column === NAME || row.kind === 'string';
  const startEdit = (id: number, column: number) => {
    const row = table?.rows.find((r) => r.id === id);
    if (row && canEdit(row, column)) setEditing({ id, column });
  };
  const commitEdit = (id: number, column: number, value: string) => {
    setEditing(null);
    if (column === NAME) {
      const name = value.trim();
      if (!name || (table && nameTaken(table, name, id))) {
        notify.error(t(name ? 'resx.nameTaken' : 'resx.nameEmpty', { name }));
        return;
      }
      edit((tb) => renameRow(tb, id, name));
    } else if (column === COMMENT) edit((tb) => setComment(tb, id, value));
    else edit((tb) => setValue(tb, id, column, value));
    giveFocusBack();
  };

  const selectedRows = () => table?.rows.filter((r) => selected.has(r.id)) ?? [];
  const addKey = () => {
    if (!table) return;
    let name = 'NewKey';
    for (let n = 2; nameTaken(table, name); n++) name = `NewKey${n}`;
    // Shown even when filtered out: the filters are cleared.
    setQuery('');
    setMissingOnly(false);
    let added = 0;
    edit((tb) => {
      const result = addRow(tb, name, focus?.id);
      added = result.id;
      return result.table;
    });
    setSelected(new Set([added]));
    setAnchor(added);
    setFocus({ id: added, column: NAME });
    setEditing({ id: added, column: NAME });
  };
  const removeSelected = async () => {
    const victims = selectedRows();
    if (!victims.length) return;
    const ok = await askConfirm({
      title: t('resx.delete.title'),
      message:
        victims.length === 1
          ? t('resx.delete.single', { name: victims[0].name })
          : t('resx.delete.many', { count: victims.length }),
      confirmLabel: t('resx.delete.confirm'),
      danger: true,
    });
    if (!ok) return;
    edit((tb) => deleteRows(tb, new Set(victims.map((r) => r.id))));
    setSelected(new Set());
    giveFocusBack();
  };
  const copy = () => {
    if (!table) return;
    const text = toTsv(selectedRows().map((r) => rowFields(table, r)));
    if (text)
      void navigator.clipboard?.writeText(text).then(
        () => notify.flash(t('resx.copied', { count: selected.size })),
        () => {},
      );
  };
  const paste = async () => {
    const text = await navigator.clipboard?.readText().catch(() => '');
    if (!text) return;
    let ids: number[] = [];
    edit((tb) => {
      const result = pasteRows(tb, parseTsv(text), focus?.id);
      ids = result.ids;
      return result.table;
    });
    if (ids.length) {
      setSelected(new Set(ids));
      notify.flash(t('resx.pasted', { count: ids.length }));
    }
  };
  const replaceFile = async (row: ResxRow, column: number) => {
    const resource = row.resources[column];
    if (!resource || resource.kind !== 'file') return;
    const picked = await backend.pickFiles(root, 'any');
    const chosen = picked?.[0];
    if (!chosen) return;
    // Relative to the folder of the .resx, as Visual Studio writes it.
    const dir = onDisk(root, path)[1].split('/').slice(0, -1);
    const target = chosen.replace(/\\/g, '/');
    const base = `${onDisk(root, '')[0].replace(/\\/g, '/').replace(/\/$/, '')}/`;
    if (!target.startsWith(base)) {
      notify.error(t('resx.outsideWorkspace'));
      return;
    }
    const parts = target.slice(base.length).split('/');
    let common = 0;
    while (common < dir.length && dir[common] === parts[common]) common++;
    const relative = [...dir.slice(common).map(() => '..'), ...parts.slice(common)].join('/');
    edit((tb) => setValue(tb, row.id, column, fileRefValue(resource, relative)));
  };

  const rowMenu = (row: ResxRow, column: number): MenuItem[] => [
    {
      label: t('resx.menu.edit'),
      icon: <Pencil size={14} />,
      shortcut: 'F2',
      disabled: !canEdit(row, column),
      onClick: () => startEdit(row.id, column),
    },
    { label: t('resx.menu.rename'), onClick: () => startEdit(row.id, NAME) },
    row.kind === 'file' &&
      column >= 0 && {
        label: t('resx.menu.replaceFile'),
        icon: <FileInput size={14} />,
        onClick: () => void replaceFile(row, column),
      },
    '-',
    {
      label: t('resx.menu.copy'),
      icon: <Copy size={14} />,
      shortcut: isMac ? '⌘C' : 'Ctrl+C',
      onClick: copy,
    },
    {
      label: t('resx.menu.paste'),
      icon: <ClipboardPaste size={14} />,
      shortcut: isMac ? '⌘V' : 'Ctrl+V',
      onClick: () => void paste(),
    },
    '-',
    {
      label: t('resx.menu.findUsages'),
      icon: <Search size={14} />,
      onClick: () => void findUsages(tabId, root, session?.paths[0] ?? path, row.name),
    },
    '-',
    {
      label: t('resx.menu.delete'),
      icon: <Trash2 size={14} />,
      shortcut: 'Delete',
      danger: true,
      onClick: () => void removeSelected(),
    },
  ];

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing || !table) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const index = focus ? indexOf(focus.id) : -1;
    const column = focus?.column ?? 0;
    const order = [NAME, ...table.cultures.map((_, i) => i), COMMENT];
    const at = order.indexOf(column);
    const row = index >= 0 ? rows[index] : undefined;
    if (isMenuKey(e)) {
      const element = row && document.getElementById(cellId(row.id, column));
      if (row && element) openMenuFrom(element, rowMenu(row, column), grid.current ?? element);
    } else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey)
      useResx.getState().undo(tabId, path);
    else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)))
      useResx.getState().redo(tabId, path);
    else if (mod && e.key.toLowerCase() === 'c') copy();
    else if (mod && e.key.toLowerCase() === 'v') void paste();
    else if (mod && e.key.toLowerCase() === 'a') setSelected(new Set(rows.map((r) => r.id)));
    else if (e.key === 'ArrowDown') focusRow(index + 1, column, e.shiftKey);
    else if (e.key === 'ArrowUp') focusRow(Math.max(0, index - 1), column, e.shiftKey);
    else if (e.key === 'PageDown') focusRow(index + 15, column, e.shiftKey);
    else if (e.key === 'PageUp') focusRow(Math.max(0, index - 15), column, e.shiftKey);
    else if (e.key === 'Home' && mod) focusRow(0, column);
    else if (e.key === 'End' && mod) focusRow(rows.length - 1, column);
    else if (e.key === 'ArrowRight' && row)
      setFocus({ id: row.id, column: order[Math.min(order.length - 1, at + 1)] });
    else if (e.key === 'ArrowLeft' && row)
      setFocus({ id: row.id, column: order[Math.max(0, at - 1)] });
    else if ((e.key === 'Enter' || e.key === 'F2') && row)
      startEdit(row.id, e.key === 'F2' && column === NAME ? NAME : column);
    else if (e.key === 'Delete') void removeSelected();
    else if (e.key === 'Insert') addKey();
    else return;
    e.preventDefault();
  };

  const onRowClick = useCallback(
    (e: MouseEvent, id: number, column: number) => {
      setFocus({ id, column });
      if (e.shiftKey && anchor !== null) {
        const from = rows.findIndex((r) => r.id === anchor);
        const to = rows.findIndex((r) => r.id === id);
        const [a, b] = from < to ? [from, to] : [to, from];
        setSelected(new Set(rows.slice(a, b + 1).map((r) => r.id)));
      } else if (isMac ? e.metaKey : e.ctrlKey) {
        setSelected((s) => {
          const next = new Set(s);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        setAnchor(id);
      } else {
        setSelected(new Set([id]));
        setAnchor(id);
      }
    },
    [anchor, rows],
  );
  // React tip: refs give the memoised rows stable callbacks that always see the latest state.
  const latest = useRef({ startEdit, rowMenu });
  useEffect(() => {
    latest.current = { startEdit, rowMenu };
  });
  const onDoubleClick = useCallback(
    (id: number, column: number) => latest.current.startEdit(id, column),
    [],
  );
  const onContextMenu = useCallback((e: MouseEvent, row: ResxRow, column: number) => {
    setFocus({ id: row.id, column });
    setSelected((s) => (s.has(row.id) ? s : new Set([row.id])));
    openMenu(e, latest.current.rowMenu(row, column));
  }, []);
  const commitRef = useRef(commitEdit);
  useEffect(() => {
    commitRef.current = commitEdit;
  });
  const onCommit = useCallback(
    (id: number, column: number, value: string) => commitRef.current(id, column, value),
    [],
  );
  const onCancel = useCallback(() => {
    setEditing(null);
    giveFocusBack();
  }, []);

  if (!session || session.status === 'loading')
    return <p className="resx-status faint">{t('resx.loading')}</p>;
  if (session.status === 'error' || !table)
    return (
      <div className="resx-status" role="alert">
        <p className="strong">{t('resx.openFailed')}</p>
        <p className="faint">{describeError(session.error, t)}</p>
      </div>
    );

  const template: CSSProperties = {
    gridTemplateColumns: `minmax(160px, 1.1fr) repeat(${columns}, minmax(160px, 1.4fr)) minmax(120px, 1fr)`,
  };
  const dir = path.split('/').slice(0, -1).join('/');
  const activeId = focus ? cellId(focus.id, focus.column) : undefined;

  return (
    <div className="resx-editor">
      <div className="resx-toolbar">
        <span className="resx-search">
          <Search size={13} aria-hidden />
          <input
            className="input"
            type="search"
            value={query}
            placeholder={t('resx.search')}
            aria-label={t('resx.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <button
          type="button"
          className={`btn small${missingOnly ? ' active' : ''}`}
          aria-pressed={missingOnly}
          data-tip={t('resx.missingOnlyTip')}
          onClick={() => setMissingOnly((m) => !m)}
        >
          <TriangleAlert size={13} aria-hidden />
          {t('resx.missingOnly', { count: missingCount })}
        </button>
        <Select<Sort>
          value={sort}
          onChange={setSort}
          aria-label={t('resx.sort.label')}
          options={[
            { value: 'file', label: t('resx.sort.file') },
            { value: 'asc', label: t('resx.sort.asc'), icon: <ArrowDownAZ size={13} /> },
            { value: 'desc', label: t('resx.sort.desc') },
          ]}
        />
        <span className="grow" />
        <button type="button" className="btn small" onClick={addKey} data-tip={t('resx.addKeyTip')}>
          <Plus size={13} aria-hidden />
          {t('resx.addKey')}
        </button>
        <button type="button" className="btn small" onClick={() => setPicking(true)}>
          <Globe size={13} aria-hidden />
          {t('resx.addCulture')}
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('resx.delete.title')}
          data-tip={t('resx.delete.title')}
          disabled={!selected.size}
          onClick={() => void removeSelected()}
        >
          <Trash2 size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('resx.copyRows')}
          data-tip={t('resx.copyRows')}
          disabled={!selected.size}
          onClick={copy}
        >
          <Clipboard size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('resx.undo')}
          data-tip={t('resx.undo')}
          disabled={!session.undo.length}
          onClick={() => useResx.getState().undo(tabId, path)}
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('resx.redo')}
          data-tip={t('resx.redo')}
          disabled={!session.redo.length}
          onClick={() => useResx.getState().redo(tabId, path)}
        >
          <Redo2 size={14} />
        </button>
      </div>
      {session.diskChanged && (
        <p className="editor-banner" role="status">
          {t('resx.diskChanged')}{' '}
          <button
            type="button"
            className="btn small"
            onClick={() => void useResx.getState().open(tabId, root, path, true)}
          >
            {t('resx.reload')}
          </button>
        </p>
      )}
      <div
        ref={grid}
        className="resx-grid"
        role="grid"
        aria-label={t('resx.gridLabel', { name: path.split('/').pop() ?? path })}
        aria-rowcount={rows.length + 1}
        aria-colcount={columns + 2}
        aria-activedescendant={activeId}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={() => {
          if (!focus && rows[0]) setFocus({ id: rows[0].id, column: 0 });
        }}
      >
        <div className="resx-row resx-head" role="row" style={template}>
          <div role="columnheader" className="resx-cell">
            {t('resx.name')}
          </div>
          {table.cultures.map((culture, i) => (
            <div role="columnheader" className="resx-cell" key={culture || 'neutral'}>
              <span className="ellipsis">{cultureLabel(culture, locale, t)}</span>
              {i > 0 && (
                <span className="resx-count faint">
                  {table.rows.filter((r) => isMissing(r, i)).length || ''}
                </span>
              )}
            </div>
          ))}
          <div role="columnheader" className="resx-cell">
            {t('resx.comment')}
          </div>
        </div>
        <div ref={scroller} className="resx-body">
          {rows.length === 0 ? (
            <p className="resx-empty faint">
              {t(table.rows.length ? 'resx.noMatch' : 'resx.empty')}
            </p>
          ) : (
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((item) => {
                const row = rows[item.index];
                return (
                  <Row
                    key={row.id}
                    row={row}
                    index={item.index}
                    top={item.start}
                    template={template}
                    columns={columns}
                    selected={selected.has(row.id)}
                    focusColumn={focus?.id === row.id ? focus.column : null}
                    editColumn={editing?.id === row.id ? editing.column : null}
                    root={root}
                    dir={dir}
                    onClick={onRowClick}
                    onDoubleClick={onDoubleClick}
                    onContextMenu={onContextMenu}
                    onCommit={onCommit}
                    onCancel={onCancel}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
      <p className="resx-footer faint" aria-live="polite">
        {t('resx.summary', { count: table.rows.length, cultures: columns, missing: missingCount })}
        {session.saving && ` · ${t('resx.saving')}`}
      </p>
      {picking && (
        <CulturePicker
          taken={table.cultures}
          onClose={() => {
            setPicking(false);
            giveFocusBack();
          }}
          onPick={(culture) => {
            setPicking(false);
            useResx.getState().addCulture(tabId, path, culture);
            useEditors.getState().pin(tabId, path);
            giveFocusBack();
          }}
        />
      )}
    </div>
  );
}

const cellId = (id: number, column: number) => `resx-cell-${id}-${column}`;

interface RowProps {
  row: ResxRow;
  index: number;
  top: number;
  template: CSSProperties;
  columns: number;
  selected: boolean;
  focusColumn: number | null;
  editColumn: number | null;
  root: string;
  dir: string;
  onClick: (e: MouseEvent, id: number, column: number) => void;
  onDoubleClick: (id: number, column: number) => void;
  onContextMenu: (e: MouseEvent, row: ResxRow, column: number) => void;
  onCommit: (id: number, column: number, value: string) => void;
  onCancel: () => void;
}

// React tip: `memo` with a row object that keeps its identity while it does not change, and
// callbacks made stable by the parent: typing in a cell re-renders that row only.
const Row = memo(function Row(props: RowProps) {
  const { row, index, top, template, columns, selected, focusColumn, editColumn } = props;
  const t = useT();
  const cell = (column: number, content: ReactNode, className = '', label?: string) => (
    <div
      key={column}
      id={cellId(row.id, column)}
      role="gridcell"
      aria-selected={selected}
      aria-label={label}
      className={`resx-cell${focusColumn === column ? ' focused' : ''}${className}`}
      onClick={(e) => props.onClick(e, row.id, column)}
      onDoubleClick={() => props.onDoubleClick(row.id, column)}
      onContextMenu={(e) => props.onContextMenu(e, row, column)}
    >
      {editColumn === column ? (
        <CellEditor
          initial={
            column === NAME
              ? row.name
              : column === COMMENT
                ? row.comment
                : (row.values[column] ?? '')
          }
          multiline={column !== NAME}
          label={
            column === NAME ? t('resx.name') : column === COMMENT ? t('resx.comment') : row.name
          }
          onCommit={(value) => props.onCommit(row.id, column, value)}
          onCancel={props.onCancel}
        />
      ) : (
        content
      )}
    </div>
  );
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      className={`resx-row${selected ? ' selected' : ''}${index % 2 ? ' odd' : ''}${editColumn !== null ? ' editing' : ''}`}
      style={{ ...template, transform: `translateY(${top}px)`, height: ROW_HEIGHT }}
    >
      {cell(NAME, <span className="ellipsis resx-name">{row.name}</span>)}
      {Array.from({ length: columns }, (_, column) => {
        const value = row.values[column];
        const missing = isMissing(row, column);
        const resource = row.resources[column];
        if (row.kind !== 'string')
          return cell(
            column,
            value === undefined ? (
              <span className="faint">—</span>
            ) : (
              <ResourcePreview
                root={props.root}
                dir={props.dir}
                resource={resource ?? row.resources.find((r) => r)!}
                value={value}
              />
            ),
            ' resx-object',
          );
        return cell(
          column,
          missing ? (
            <span className="resx-missing-label">{t('resx.missing')}</span>
          ) : (
            <span className="ellipsis" title={value}>
              {oneLine(value ?? '')}
            </span>
          ),
          missing ? ' missing' : '',
          missing ? `${t('resx.missing')}` : undefined,
        );
      })}
      {cell(COMMENT, <span className="ellipsis faint">{oneLine(row.comment)}</span>)}
    </div>
  );
});

/**
 * Editor of a cell: a text area (Enter validates, Shift+Enter or Alt+Enter adds a line, Escape
 * cancels, Tab validates), or a one-line field for a name.
 */
function CellEditor({
  initial,
  multiline,
  label,
  onCommit,
  onCancel,
}: {
  initial: string;
  multiline: boolean;
  label: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);
  const lines = Math.min(8, value.split('\n').length);
  return (
    <textarea
      ref={field}
      className={`resx-cell-editor${multiline ? ' multiline' : ''}`}
      value={value}
      rows={lines}
      aria-label={label}
      spellCheck={multiline}
      style={{ height: lines > 1 ? `${lines * 18 + 8}px` : undefined }}
      onChange={(e) => setValue(multiline ? e.target.value : e.target.value.replace(/\n/g, ''))}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          done.current = true;
          onCancel();
        } else if ((e.key === 'Enter' && !e.shiftKey && !e.altKey) || e.key === 'Tab') {
          e.preventDefault();
          done.current = true;
          onCommit(value);
        } else if (e.key === 'Enter' && multiline) {
          e.preventDefault();
          const el = e.currentTarget;
          const start = el.selectionStart;
          const next = `${value.slice(0, start)}\n${value.slice(el.selectionEnd)}`;
          setValue(next);
          requestAnimationFrame(() => el.setSelectionRange(start + 1, start + 1));
        }
      }}
      onBlur={() => {
        if (!done.current) {
          done.current = true;
          onCommit(value);
        }
      }}
    />
  );
}
