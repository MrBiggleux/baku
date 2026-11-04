// Entity Framework panel (ADR 0018, P2-M2): the DbContexts of the solution by project, with the
// startup project used to create them, their entity types and migrations (applied / pending
// once listed by `dotnet ef`), why a model could not be read (with the class diagram of #54 as
// a fallback), and the `.edmx` files. A keyboard tree (arrows, Enter, the context menu key);
// the toolbar acts on the selected project or context. Loaded with `React.lazy`.
import {
  AlertTriangle,
  ArrowUpFromLine,
  Box,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Database,
  FileCode,
  FileText,
  FolderOpen,
  Hammer,
  Loader2,
  Network,
  Plus,
  RefreshCw,
  ScrollText,
  Table2,
  Wrench,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { describeError } from '../../i18n/errors';
import { useT, type Translate } from '../../i18n';
import { openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { contextKey, efProjects, toolMismatch } from '../../lib/ef/documents';
import { efRows, rowScope, type EfRow } from '../../lib/ef/tree';
import { openLocation } from '../../lib/navigation';
import { useEf } from '../../store/ef';
import { problemText } from './text';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { Empty } from '../ui';
import '../../styles/ef.css';

const EMPTY_SET: ReadonlySet<string> = new Set();

export default function EfPanel() {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace) return <Empty icon={<Database size={28} />} title={t('ef.noWorkspace')} />;
  // React tip: `key` gives each main tab its own selection and folded rows.
  return <TabEfView key={tab.id} tabId={tab.id} />;
}

function TabEfView({ tabId }: { tabId: string }) {
  const t = useT();
  // React tip: one selector per field the view reads, so a change elsewhere does not render it.
  const discovery = useEf((s) => s.tabs[tabId]?.discovery ?? null);
  const loading = useEf((s) => !!s.tabs[tabId]?.loading);
  const error = useEf((s) => s.tabs[tabId]?.error ?? null);
  const models = useEf((s) => s.tabs[tabId]?.models);
  const migrations = useEf((s) => s.tabs[tabId]?.migrations);
  const probes = useEf((s) => s.tabs[tabId]?.probes);
  const startups = useEf((s) => s.tabs[tabId]?.startups);
  const running = useEf((s) => s.tabs[tabId]?.running ?? null);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(EMPTY_SET);
  const [selected, setSelected] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const store = useEf.getState();

  useEffect(() => {
    void useEf.getState().discover(tabId);
  }, [tabId]);

  const rows = useMemo(
    () =>
      discovery
        ? efRows(discovery, {
            models: models ?? {},
            migrations: migrations ?? {},
            probes: probes ?? {},
            toggled,
            viewLabel: t('ef.view'),
          })
        : [],
    [discovery, models, migrations, probes, toggled, t],
  );
  const found = selected === null ? -1 : rows.findIndex((r) => r.key === selected);
  const current = found >= 0 ? found : 0;
  const scope = rowScope(rows[current]);
  const project = scope ? discovery?.projects.find((p) => p.path === scope.project) : undefined;

  const toggle = useCallback(
    (row: EfRow, open?: boolean) => {
      if (!('expanded' in row)) return;
      if (open !== undefined && open === row.expanded) return;
      setToggled((s) => {
        const next = new Set(s);
        if (next.has(row.key)) next.delete(row.key);
        else next.add(row.key);
        return next;
      });
      // A migration list opened for the first time: asked to `dotnet ef`.
      if (row.kind === 'migrations' && !row.expanded) {
        const listed = useEf.getState().of(tabId).migrations[contextKey(row.project, row.context)];
        if (!listed?.list && !listed?.loading)
          void useEf.getState().loadMigrations(tabId, row.project, row.context);
      }
    },
    [tabId],
  );

  const activate = useCallback(
    (row: EfRow) => {
      const ef = useEf.getState();
      switch (row.kind) {
        case 'project':
        case 'edmx-group':
        case 'entities':
        case 'migrations':
          toggle(row);
          break;
        case 'context':
          ef.openContext(tabId, row.project, row.name);
          break;
        case 'entity':
          if (row.file) openLocation(tabId, row.file, row.line ?? 1, 1);
          else ef.openContext(tabId, row.project, row.context);
          break;
        case 'migration':
          if (row.file) openLocation(tabId, row.file, 1, 1);
          break;
        case 'problem':
          ef.classDiagram(tabId, row.project);
          break;
        case 'edmx':
          ef.openEdmx(tabId, row.path);
          break;
      }
    },
    [tabId, toggle],
  );

  const menu = useCallback((row: EfRow): MenuItem[] => rowMenu(t, tabId, row), [t, tabId]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[current];
    const go = (index: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
      if (!next) return;
      setSelected(next.key);
      requestAnimationFrame(() =>
        list.current
          ?.querySelector(`[data-key="${CSS.escape(next.key)}"]`)
          ?.scrollIntoView({ block: 'nearest' }),
      );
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
        if (!row || !('expanded' in row)) return;
        if (row.expanded) go(current + 1);
        else toggle(row, true);
        break;
      case 'ArrowLeft':
        if (row && 'expanded' in row && row.expanded) toggle(row, false);
        else
          for (let i = current - 1; i >= 0; i--)
            if (rows[i].depth < (row?.depth ?? 0)) {
              go(i);
              break;
            }
        break;
      case 'Enter':
        if (row) activate(row);
        break;
      case 'ContextMenu':
      case 'F10':
        if ((e.key === 'F10' && !e.shiftKey) || !row) return;
        openMenuFrom(
          (list.current?.querySelector('.ef-row.selected') as HTMLElement | null) ??
            e.currentTarget,
          menu(row),
          e.currentTarget,
        );
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const startupOptions = useMemo(
    () =>
      (discovery?.projects ?? [])
        .filter((p) => p.executable || p.path === scope?.project)
        .map((p) => ({ value: p.path, label: p.name })),
    [discovery, scope?.project],
  );
  const startup = scope ? store.startupOf(tabId, scope.project) : null;
  // React tip: `startups` is read so that a new choice renders the selector again.
  void startups;
  const probe = scope ? probes?.[scope.project] : undefined;
  const reading = probe?.status === 'building' || probe?.status === 'probing';
  const tool = discovery?.tool ?? null;
  const ef6 = project?.framework === 'ef6';

  let body: ReactNode;
  if (error && !discovery)
    body = <Empty title={t('ef.discoverFailed')}>{describeError(error, t)}</Empty>;
  else if (!discovery)
    body = <Empty icon={<Loader2 size={22} className="spin" />} title={t('ef.discovering')} />;
  else if (!efProjects(discovery).length && !discovery.edmx.length)
    body = (
      <Empty icon={<Database size={28} />} title={t('ef.empty')}>
        <p className="faint">{t('ef.emptyHint')}</p>
      </Empty>
    );
  else
    body = (
      <div
        ref={list}
        className="ef-tree"
        role="tree"
        tabIndex={0}
        aria-label={t('dock.panels.ef')}
        aria-activedescendant={rows[current] ? rowId(tabId, rows[current].key) : undefined}
        onKeyDown={onKeyDown}
      >
        {rows.map((row, index) => (
          <Row
            key={row.key}
            id={rowId(tabId, row.key)}
            row={row}
            selected={index === current}
            onSelect={setSelected}
            onToggle={toggle}
            onActivate={activate}
            menu={menu}
          />
        ))}
      </div>
    );

  return (
    <div className="ef-panel">
      <div className="tests-toolbar" role="toolbar" aria-label={t('ef.toolbar')}>
        <ToolButton
          label={t('ef.refresh')}
          disabled={loading}
          onClick={() => void store.discover(tabId, true)}
        >
          <RefreshCw size={14} className={loading ? 'spin' : undefined} />
        </ToolButton>
        <ToolButton
          label={t('ef.readModel')}
          disabled={!scope || reading}
          onClick={() => scope && void store.readModels(tabId, scope.project)}
        >
          {reading ? <Loader2 size={14} className="spin" /> : <Hammer size={14} />}
        </ToolButton>
        <ToolButton
          label={t('ef.showModel')}
          disabled={!scope?.context}
          onClick={() =>
            scope?.context && store.openContext(tabId, scope.project, scope.context, 'model')
          }
        >
          <FileText size={14} />
        </ToolButton>
        <ToolButton
          label={t('ef.showDiagram')}
          disabled={!scope?.context}
          onClick={() =>
            scope?.context && store.openContext(tabId, scope.project, scope.context, 'diagram')
          }
        >
          <Network size={14} />
        </ToolButton>
        <span className="tests-separator" aria-hidden />
        <ToolButton
          label={t('ef.addMigration')}
          disabled={!scope?.context || !!running}
          onClick={() =>
            scope?.context &&
            store.openDialog({
              kind: 'add-migration',
              project: scope.project,
              context: scope.context,
            })
          }
        >
          <Plus size={14} />
        </ToolButton>
        <ToolButton
          label={t('ef.updateDatabase')}
          disabled={!scope?.context || !!running}
          onClick={() =>
            scope?.context && void store.updateDatabase(tabId, scope.project, scope.context)
          }
        >
          <ArrowUpFromLine size={14} />
        </ToolButton>
        <ToolButton
          label={t('ef.script')}
          disabled={!scope?.context || !!running}
          onClick={() =>
            scope?.context &&
            store.openDialog({ kind: 'script', project: scope.project, context: scope.context })
          }
        >
          <ScrollText size={14} />
        </ToolButton>
        <ToolButton
          label={t('ef.scaffold')}
          disabled={!scope || ef6 || !!running}
          onClick={() => scope && store.openDialog({ kind: 'scaffold', project: scope.project })}
        >
          <Table2 size={14} />
        </ToolButton>
        {scope && project?.framework === 'core' && !tool && (
          <ToolButton
            label={t('ef.installTool')}
            onClick={() => store.openDialog({ kind: 'install-tool', project: scope.project })}
          >
            <Wrench size={14} />
          </ToolButton>
        )}
      </div>
      {scope && startupOptions.length > 0 && (
        <div className="ef-startup">
          <span className="faint">{t('ef.startup')}</span>
          <Select
            value={startup ?? ''}
            options={startupOptions}
            onChange={(value) => store.setStartup(tabId, scope.project, value)}
            aria-label={t('ef.startup')}
            className="ef-startup-select"
          />
        </div>
      )}
      {project?.framework === 'core' && tool && toolMismatch(tool.version, project.efVersion) && (
        <p className="ef-note" role="status">
          <AlertTriangle size={13} aria-hidden />{' '}
          {t('ef.toolMismatch', { tool: tool.version ?? '', ef: project.efVersion ?? '' })}
        </p>
      )}
      {running && (
        <p className="ef-note" role="status">
          <Loader2 size={13} className="spin" aria-hidden />{' '}
          {t('ef.running', { operation: running })}
        </p>
      )}
      {body}
    </div>
  );
}

const rowId = (tabId: string, key: string) => `ef-${tabId}-${key.replace(/[^\w-]/g, '_')}`;

/** Context menu of a row. */
function rowMenu(t: Translate, tabId: string, row: EfRow): MenuItem[] {
  const ef = useEf.getState();
  const scope = rowScope(row);
  const context = scope?.context ?? null;
  const project = scope?.project ?? '';
  const contextItems: MenuItem[] = context
    ? [
        {
          label: t('ef.showModel'),
          icon: <FileText size={14} />,
          onClick: () => ef.openContext(tabId, project, context, 'model'),
        },
        {
          label: t('ef.showDiagram'),
          icon: <Network size={14} />,
          onClick: () => ef.openContext(tabId, project, context, 'diagram'),
        },
        {
          label: t('ef.readModel'),
          icon: <Hammer size={14} />,
          onClick: () => void ef.readModels(tabId, project),
        },
        '-',
        {
          label: t('ef.addMigration'),
          icon: <Plus size={14} />,
          onClick: () => ef.openDialog({ kind: 'add-migration', project, context }),
        },
        {
          label: t('ef.removeMigration'),
          onClick: () => void ef.run(tabId, project, context, { kind: 'migrations-remove' }),
        },
        {
          label: t('ef.updateDatabase'),
          icon: <ArrowUpFromLine size={14} />,
          onClick: () => void ef.updateDatabase(tabId, project, context),
        },
        {
          label: t('ef.script'),
          icon: <ScrollText size={14} />,
          onClick: () => ef.openDialog({ kind: 'script', project, context }),
        },
        {
          label: t('ef.listMigrations'),
          onClick: () => void ef.loadMigrations(tabId, project, context),
        },
      ]
    : [];
  switch (row.kind) {
    case 'project':
      return [
        {
          label: t('ef.readModel'),
          icon: <Hammer size={14} />,
          onClick: () => void ef.readModels(tabId, project),
        },
        {
          label: t('ef.classDiagram'),
          icon: <Network size={14} />,
          onClick: () => ef.classDiagram(tabId, project),
        },
        '-',
        {
          label: t('ef.scaffold'),
          icon: <Table2 size={14} />,
          disabled: row.project.framework !== 'core',
          onClick: () => ef.openDialog({ kind: 'scaffold', project }),
        },
        {
          label: t('ef.installTool'),
          icon: <Wrench size={14} />,
          disabled: row.project.framework !== 'core',
          onClick: () => ef.openDialog({ kind: 'install-tool', project }),
        },
      ];
    case 'context':
      return [
        ...contextItems,
        row.source && '-',
        row.source && {
          label: t('ef.goToSource'),
          icon: <FileCode size={14} />,
          onClick: () => openLocation(tabId, row.source!.file, row.source!.line, 1),
        },
      ];
    case 'migration':
      return [
        {
          label: t('ef.updateTo', { name: row.migration.name }),
          icon: <ArrowUpFromLine size={14} />,
          onClick: () => void ef.updateDatabase(tabId, row.project, row.context, row.migration.id),
        },
        row.file && {
          label: t('ef.openFile'),
          icon: <FileCode size={14} />,
          onClick: () => openLocation(tabId, row.file!, 1, 1),
        },
      ];
    case 'problem':
      return [
        {
          label: t('ef.classDiagram'),
          icon: <Network size={14} />,
          onClick: () => ef.classDiagram(tabId, row.project),
        },
        {
          label: t('ef.readModel'),
          icon: <Hammer size={14} />,
          onClick: () => void ef.readModels(tabId, row.project),
        },
      ];
    case 'edmx':
      return [
        {
          label: t('ef.showModel'),
          icon: <Network size={14} />,
          onClick: () => ef.openEdmx(tabId, row.path),
        },
        {
          label: t('ef.openFile'),
          icon: <FileText size={14} />,
          onClick: () => openLocation(tabId, row.path, 1, 1),
        },
      ];
    default:
      return contextItems;
  }
}

function RowIcon({ row }: { row: EfRow }) {
  switch (row.kind) {
    case 'project':
      return <Box size={14} aria-hidden className="ef-icon" />;
    case 'context':
      return <Database size={14} aria-hidden className="ef-icon accent" />;
    case 'entities':
      return <Table2 size={14} aria-hidden className="ef-icon" />;
    case 'migrations':
      return row.loading ? (
        <Loader2 size={14} aria-hidden className="spin" />
      ) : (
        <ScrollText size={14} aria-hidden className="ef-icon" />
      );
    case 'entity':
      return <Table2 size={13} aria-hidden className="ef-icon faint" />;
    case 'migration':
      return row.migration.applied === true ? (
        <CircleCheck size={13} aria-hidden className="ef-icon ok" />
      ) : row.migration.applied === false ? (
        <CircleDashed size={13} aria-hidden className="ef-icon warn" />
      ) : (
        <CircleHelp size={13} aria-hidden className="ef-icon faint" />
      );
    case 'problem':
      return <AlertTriangle size={14} aria-hidden className="ef-icon warn" />;
    case 'edmx-group':
      return <FolderOpen size={14} aria-hidden className="ef-icon" />;
    case 'edmx':
      return <FileCode size={14} aria-hidden className="ef-icon" />;
  }
}

function useRowText(row: EfRow): { label: string; detail?: string; status?: string } {
  const t = useT();
  switch (row.kind) {
    case 'project': {
      const p = row.project;
      const framework = p.framework === 'ef6' ? 'EF6' : 'EF Core';
      const provider = p.providers[0]?.split('.').pop();
      return {
        label: p.name,
        detail: [`${framework} ${p.efVersion ?? ''}`.trim(), provider].filter(Boolean).join(' · '),
      };
    }
    case 'context': {
      const model = row.model;
      const detail = model?.error
        ? t('ef.contextFailed')
        : model?.model
          ? t('ef.entityCount', { count: model.model.entities.length })
          : row.source?.factory
            ? t('ef.factory', { name: row.source.factory })
            : t('ef.notRead');
      return {
        label: row.name,
        detail: [detail, model?.provider?.split('.').pop()].filter(Boolean).join(' · '),
      };
    }
    case 'entities':
      return {
        label: t('ef.entities'),
        detail: row.count === null ? undefined : String(row.count),
      };
    case 'migrations':
      return {
        label: t('ef.migrations'),
        detail: row.count === null ? undefined : String(row.count),
      };
    case 'entity':
      return { label: row.label, detail: row.detail };
    case 'migration':
      return {
        label: row.migration.name,
        detail: row.migration.id,
        status:
          row.migration.applied === true
            ? t('ef.applied')
            : row.migration.applied === false
              ? t('ef.pending')
              : t('ef.unknownStatus'),
      };
    case 'problem':
      return {
        label: row.probe.status === 'failed' ? problemText(t, row.probe) : '',
        detail: t('ef.fallbackHint'),
      };
    case 'edmx-group':
      return { label: t('ef.edmxFiles'), detail: String(row.count) };
    case 'edmx':
      return { label: row.path.split('/').pop() ?? row.path, detail: row.path };
  }
}

const Row = memo(function Row({
  id,
  row,
  selected,
  onSelect,
  onToggle,
  onActivate,
  menu,
}: {
  id: string;
  row: EfRow;
  selected: boolean;
  onSelect: (key: string) => void;
  onToggle: (row: EfRow) => void;
  onActivate: (row: EfRow) => void;
  menu: (row: EfRow) => MenuItem[];
}) {
  const text = useRowText(row);
  const expandable = 'expanded' in row;
  return (
    <div
      id={id}
      data-key={row.key}
      className={`ef-row ef-row-${row.kind}${selected ? ' selected' : ''}`}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-expanded={expandable ? row.expanded : undefined}
      style={{ paddingLeft: 6 + row.depth * 14 }}
      onClick={() => onSelect(row.key)}
      onDoubleClick={() => onActivate(row)}
      onContextMenu={(e: MouseEvent) => {
        onSelect(row.key);
        openMenu(e, menu(row));
      }}
    >
      {expandable ? (
        <button
          type="button"
          className="ef-twisty"
          tabIndex={-1}
          aria-hidden
          onClick={(e) => {
            e.stopPropagation();
            onToggle(row);
          }}
        >
          {row.expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
      ) : (
        <span className="ef-twisty" />
      )}
      <RowIcon row={row} />
      <span className="ef-label ellipsis">{text.label}</span>
      {text.status && <span className="ef-status">{text.status}</span>}
      {text.detail && <span className="ef-detail ellipsis">{text.detail}</span>}
    </div>
  );
});

function ToolButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-btn small"
      aria-label={label}
      data-tip={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
