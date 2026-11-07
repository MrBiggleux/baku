// NuGet package manager (issue #35, like Rider's NuGet tool window): Browse (search on the
// sources of nuget.config), Installed, Updates (with "update all") and Consolidate, for the
// solution or one project; versions with a prerelease toggle, install / update / uninstall in
// several projects at once, details with licence, dependencies per framework, deprecation,
// vulnerabilities and compatibility with the chosen projects. Everything goes through the
// workspace host (store/nuget.ts); loaded on first opening (App.tsx, `React.lazy`).
import '../../styles/nuget.css';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowUpCircle,
  BadgeCheck,
  Download,
  ExternalLink,
  FileDown,
  FilterX,
  Package,
  PackageSearch,
  RefreshCw,
  Search,
  ShieldAlert,
  TriangleAlert,
} from 'lucide-react';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { askConfirm } from '../../lib/confirm';
import type { ExportRow } from '../../lib/nuget/export';
import {
  activeFilters,
  compareVersions,
  installedRows,
  latestOf,
  matchesFilters,
  NO_FILTERS,
  operationsFor,
  pickableVersions,
  relativeProject,
  requestedVersion,
  rowFrameworks,
  rowStatus,
  SEVERITIES,
  severityName,
  stateOf,
  toConsolidate,
  updatable,
  updateAll,
  type InstalledRow,
  type RowFilters,
  type UpdateKind,
} from '../../lib/nuget/packages';
import { debouncedSearch, newRequestId } from '../../lib/nuget/search';
import {
  DEPENDENCY_KINDS as NPM_KINDS,
  type DependencyKind as NpmKind,
} from '../../lib/npm/packages';
import type {
  NugetAction,
  NugetDetails,
  NugetOperation,
  NugetProject,
  NugetSearchResult,
} from '../../lib/nuget/types';
import {
  nugetErrorText,
  useNuget,
  type PackageStore,
  type NugetTarget,
  type NugetView,
} from '../../store/nuget';
import { useNpmPackages } from '../../store/npmPackages';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Empty, Segmented, Spinner, Switch } from '../ui';
import { NuGetExport } from './NuGetExport';

/** Results per page of a search. */
const PAGE = 30;
const ROW_HEIGHT = 58;

const projectName = (path: string) =>
  path
    .split(/[\\/]/)
    .pop()!
    .replace(/\.\w+proj$/, '');

/** The store of the window shown (NuGet, or npm / pnpm / Yarn / Bun: store/npmPackages.ts). */
const PackagesContext = createContext<PackageStore>(useNuget);

export default function NuGetManager() {
  return <PackageManager store={useNuget} />;
}

/** The same window for the npm packages of the workspace's package.json files. */
export function NpmPackageManager() {
  return <PackageManager store={useNpmPackages} />;
}

function PackageManager({ store: useStore }: { store: PackageStore }) {
  const target = useStore((s) => s.window);
  // The last target stays shown during the closing animation.
  const [shown, setShown] = useState<NugetTarget | null>(target);
  if (target && target !== shown) setShown(target);
  if (!shown) return null;
  // React tip: a new key (another tab, or "show in the manager" on another package) starts afresh;
  // the context gives every part of the window its store.
  return (
    <PackagesContext.Provider value={useStore}>
      <ManagerWindow
        key={`${shown.tabId}\n${shown.packageId ?? ''}`}
        target={shown}
        open={!!target}
      />
    </PackagesContext.Provider>
  );
}

/** One line of the list: a search result or an installed package. */
interface Item {
  id: string;
  /** A search result (its latest version shown), else an installed package. */
  browse?: boolean;
  /** Latest (search) or installed versions. */
  version: string;
  description?: string;
  authors?: string;
  downloads?: number;
  verified?: boolean;
  installed?: string;
  /** Latest version the projects' frameworks can use. */
  latest?: string;
  /** Latest version at all, when the frameworks cannot use it. */
  latestIncompatible?: string;
  frameworks?: string[];
  outdated?: boolean;
  updateKind?: UpdateKind;
  severity: number;
  deprecated?: boolean;
  prerelease?: boolean;
}

const UPDATE_KINDS: UpdateKind[] = ['major', 'minor', 'patch'];

function ManagerWindow({ target, open }: { target: NugetTarget; open: boolean }) {
  const t = useT();
  const useNuget = useContext(PackagesContext);
  const npm = useNuget.getState().ecosystem === 'npm';
  const { tabId, view } = target;
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace);
  const state = useNuget((s) => s.tabs[tabId]) ?? useNuget.getState().of(tabId);
  const prerelease = useNuget((s) => s.prerelease);
  const source = useNuget((s) => s.source);
  const root = workspace?.root ?? '';
  const scope = target.project ? `${root}/${target.project}` : null;
  const projects = useMemo(() => state.projects ?? [], [state.projects]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(target.packageId ?? null);
  // Filters of the installed lists (kept while the window stays open), and the export dialog.
  const [filters, setFilters] = useState<RowFilters>(NO_FILTERS);
  const [exporting, setExporting] = useState(false);
  const close = () => useNuget.getState().close();

  // Installed packages of the scope, with what the feeds say about them: the latest version is
  // the one the frameworks of the projects using the package can restore.
  const rows = useMemo(() => installedRows(projects, scope), [projects, scope]);
  const statusOf = useCallback(
    (row: InstalledRow) =>
      rowStatus(
        row,
        state.metadata[row.id.toLowerCase()],
        prerelease,
        rowFrameworks(row, projects),
      ),
    [state.metadata, prerelease, projects],
  );
  const updates = useMemo(
    () => updatable(rows, state.metadata, prerelease, projects),
    [rows, state.metadata, prerelease, projects],
  );
  const consolidate = useMemo(() => (scope ? [] : toConsolidate(rows)), [rows, scope]);
  const installedItem = useCallback(
    (row: InstalledRow): Item => {
      const status = statusOf(row);
      return {
        id: row.id,
        version: row.versions.join(', '),
        installed: row.versions.join(', '),
        latest: status.latest,
        latestIncompatible: status.latestIncompatible,
        frameworks: rowFrameworks(row, projects),
        outdated: status.outdated,
        updateKind: status.updateKind,
        severity: status.severity,
        deprecated: status.deprecated,
        prerelease: status.prerelease,
      };
    },
    [statusOf, projects],
  );

  // Browse: debounced, cancellable, cached searches.
  // The answer (or failure) of the last search, with its key: searching while it differs.
  const [answer, setAnswer] = useState<{
    key: string;
    result?: NugetSearchResult;
    error?: string;
  } | null>(null);
  const [pages, setPages] = useState(1);
  const searcher = useMemo(
    () =>
      debouncedSearch<NugetSearchResult>({
        delay: 300,
        cancelRequest: (id) => useNuget.getState().cancel(id),
      }),
    [useNuget],
  );
  useEffect(() => {
    return () => searcher.cancel();
  }, [searcher]);
  const take = PAGE * pages;
  const searchKey = `${query.trim().toLowerCase()}\n${prerelease}\n${source}\n${take}`;
  useEffect(() => {
    if (view !== 'browse' || !workspace) return;
    const key = searchKey;
    searcher.search(
      key,
      (requestId) =>
        useNuget.getState().call(
          tabId,
          'nuget/search',
          {
            root,
            query: query.trim(),
            prerelease,
            skip: 0,
            take,
            sources: source ? [source] : undefined,
          },
          requestId,
        ),
      (result) => setAnswer({ key, result }),
      (error) => setAnswer((a) => ({ key, result: a?.result, error: nugetErrorText(error) })),
    );
    // React tip: `searchKey` already holds the query, the toggle, the source and the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, searchKey, workspace, tabId, root, searcher]);
  const results = answer?.result ?? null;
  const searchError = answer?.key === searchKey ? (answer.error ?? null) : null;
  const searching = view === 'browse' && answer?.key !== searchKey;

  const items = useMemo((): Item[] => {
    const filter = (id: string) => id.toLowerCase().includes(query.trim().toLowerCase());
    if (view === 'browse')
      return (results?.packages ?? []).map((p) => {
        const row = rows.find((r) => r.id.toLowerCase() === p.id.toLowerCase());
        const status = row ? installedItem(row) : undefined;
        return {
          id: p.id,
          browse: true,
          version: p.version,
          description: p.description,
          authors: p.authors,
          downloads: p.downloads,
          verified: p.verified,
          installed: status?.installed,
          outdated: row ? row.versions.some((v) => compareVersions(v, p.version) < 0) : false,
          severity: status?.severity ?? -1,
          deprecated: status?.deprecated,
        };
      });
    const list = view === 'installed' ? rows : view === 'updates' ? updates : consolidate;
    return list
      .filter((r) => filter(r.id) && matchesFilters(statusOf(r), filters))
      .map(installedItem);
  }, [view, results, rows, updates, consolidate, query, installedItem, statusOf, filters]);
  // Counts of the filter chips (the list of the view, before the filters).
  const counts = useMemo(() => {
    const list = view === 'updates' ? updates : view === 'consolidate' ? consolidate : rows;
    const c = { outdated: 0, vulnerable: 0, deprecated: 0, prerelease: 0, latestIncompatible: 0 };
    const severities = [0, 0, 0, 0];
    const kinds: Record<UpdateKind, number> = { major: 0, minor: 0, patch: 0 };
    for (const row of list) {
      const status = statusOf(row);
      if (status.outdated) {
        c.outdated++;
        if (status.updateKind) kinds[status.updateKind]++;
      }
      if (status.severity >= 0) {
        c.vulnerable++;
        severities[Math.min(status.severity, 3)]++;
      }
      if (status.deprecated) c.deprecated++;
      if (status.prerelease) c.prerelease++;
      if (status.latestIncompatible) c.latestIncompatible++;
    }
    return { ...c, severities, kinds, total: list.length };
  }, [view, rows, updates, consolidate, statusOf]);
  const exportRows = useCallback(
    (list: readonly InstalledRow[]): ExportRow[] =>
      list.map((row) => ({ row, status: statusOf(row) })),
    [statusOf],
  );

  // Keep a selection inside the list.
  const selectedId = items.some((i) => i.id.toLowerCase() === selected?.toLowerCase())
    ? selected
    : (items[0]?.id ?? null);

  const views: { value: NugetView; label: string }[] = [
    { value: 'browse', label: t('nuget.views.browse') },
    { value: 'installed', label: t('nuget.views.installed', { count: String(rows.length) }) },
    { value: 'updates', label: t('nuget.views.updates', { count: String(updates.length) }) },
    ...(scope
      ? []
      : [
          {
            value: 'consolidate' as const,
            label: t('nuget.views.consolidate', { count: String(consolidate.length) }),
          },
        ]),
  ];
  const evaluable = projects;
  const scopeOptions = [
    { value: '', label: t(npm ? 'npm.allProjects' : 'nuget.scope.solution') },
    '-' as const,
    ...evaluable.map((p) => ({
      value: relativeProject(root, p.path),
      label: p.name ?? projectName(p.path),
      hint: npm
        ? relativeProject(root, p.path)
        : p.style === 'packagesConfig'
          ? 'packages.config'
          : p.style === 'central'
            ? 'CPM'
            : undefined,
    })),
  ];
  const sourceOptions = [
    { value: '', label: t('nuget.sources.all') },
    ...(state.sources?.sources ?? [])
      .filter((s) => s.enabled)
      .map((s) => ({
        value: s.name,
        label: s.name,
        hint: s.hasCredentials ? t('nuget.sources.authenticated') : undefined,
      })),
  ];
  const searchLabel =
    view !== 'browse'
      ? t('nuget.search.filter')
      : npm
        ? t('npm.search')
        : t('nuget.search.placeholder');
  const scopeName = target.project
    ? (projects.find((p) => relativeProject(root, p.path) === target.project)?.name ??
      projectName(target.project))
    : (workspace?.name ?? '');

  return (
    <Modal
      open={open}
      onClose={close}
      title={t(npm ? 'npm.title' : 'nuget.title', { name: scopeName })}
      icon={<Package size={18} />}
      width={1120}
      resizable="nuget"
      className="nuget-manager"
    >
      <div className="nuget-toolbar">
        <Segmented
          value={view}
          aria-label={t('nuget.views.label')}
          options={views}
          onChange={(v) => useNuget.getState().setView(v)}
        />
        <span className="grow" />
        <span className="field-label">{t('nuget.scope.label')}</span>
        <Select
          value={target.project ?? ''}
          aria-label={t('nuget.scope.label')}
          options={scopeOptions}
          onChange={(project) => useNuget.getState().setScope(project || undefined)}
        />
      </div>
      <div className="nuget-toolbar">
        <label className="nuget-search">
          <Search size={14} aria-hidden />
          <input
            className="input"
            type="search"
            data-autofocus
            value={query}
            placeholder={searchLabel}
            aria-label={searchLabel}
            onChange={(e) => {
              setQuery(e.target.value);
              setPages(1);
            }}
          />
          {(searching || state.loading || state.metadataLoading) && <Spinner size={13} />}
        </label>
        <label className="nuget-switch">
          <Switch
            on={prerelease}
            onChange={(on) => useNuget.getState().setPrerelease(on)}
            label={t('nuget.prerelease')}
          />
          <span>{t('nuget.prerelease')}</span>
        </label>
        {/* npm searches the registry of the workspace's .npmrc (its scopes cannot search). */}
        {view === 'browse' && !npm && (
          <Select
            value={source}
            aria-label={t('nuget.sources.label')}
            options={sourceOptions}
            onChange={(s) => useNuget.getState().setSource(s)}
          />
        )}
        {view === 'updates' && updates.length > 0 && (
          <button
            type="button"
            className="btn small primary"
            disabled={state.busy}
            onClick={() =>
              void useNuget.getState().apply(
                tabId,
                updateAll(
                  updates,
                  state.metadata,
                  prerelease,
                  projects.filter((p) => !scope || p.path === scope),
                ),
              )
            }
          >
            <ArrowUpCircle size={14} />
            {t('nuget.updateAll', { count: String(updates.length) })}
          </button>
        )}
        <button
          type="button"
          className="btn small"
          disabled={!rows.length}
          onClick={() => setExporting(true)}
        >
          <FileDown size={14} />
          {t('nuget.export.action')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          data-tip={t('nuget.refresh')}
          aria-label={t('nuget.refresh')}
          onClick={() => {
            searcher.clear();
            setPages((p) => p);
            void useNuget.getState().load(tabId, true);
          }}
        >
          <RefreshCw size={14} />
        </button>
        <button
          type="button"
          className="btn small"
          disabled={state.busy || !projects.length}
          onClick={() =>
            void useNuget.getState().restore(
              tabId,
              projects.filter((p) => !scope || p.path === scope),
            )
          }
        >
          <Download size={14} />
          {t(npm ? 'npm.install' : 'nuget.restore.action')}
        </button>
      </div>

      {state.error ? (
        <div className="nuget-message">
          <TriangleAlert size={15} />
          <span>{t('nuget.loadFailed', { error: nugetErrorText(state.error) })}</span>
          <button
            type="button"
            className="btn small"
            onClick={() => void useNuget.getState().load(tabId, true)}
          >
            {t('nuget.retry')}
          </button>
        </div>
      ) : null}
      {view === 'browse' && searchError && (
        <div className="nuget-message" role="alert">
          <TriangleAlert size={15} />
          <span>{searchError}</span>
        </div>
      )}
      {view === 'browse' &&
        results?.errors.map((e) => (
          <div key={e.source} className="nuget-message">
            <TriangleAlert size={15} />
            <span>{t('nuget.sourceFailed', { source: e.source, error: e.message })}</span>
          </div>
        ))}

      {view !== 'browse' && (
        <FilterChips
          filters={filters}
          counts={counts}
          shown={items.length}
          onChange={setFilters}
          frameworks={!npm}
        />
      )}
      <div className="nuget-body">
        <PackageList
          items={items}
          selected={selectedId}
          onSelect={setSelected}
          loading={view === 'browse' ? searching && !results : state.loading && !state.projects}
          empty={
            view === 'browse'
              ? t('nuget.empty.browse')
              : activeFilters(filters) > 0
                ? t('nuget.filters.none')
                : view === 'updates'
                  ? t('nuget.empty.updates')
                  : view === 'consolidate'
                    ? t('nuget.empty.consolidate')
                    : t('nuget.empty.installed')
          }
          more={view === 'browse' && !!results?.hasMore ? () => setPages((p) => p + 1) : undefined}
        />
        {selectedId && workspace ? (
          <PackageDetails
            key={selectedId}
            tabId={tabId}
            id={selectedId}
            browseVersion={items.find((i) => i.id === selectedId)?.version}
            consolidating={view === 'consolidate'}
            projects={scope ? projects.filter((p) => p.path === scope) : projects}
            root={root}
          />
        ) : (
          <div className="nuget-details nuget-details-empty">
            <Empty icon={<PackageSearch size={28} />} title={t('nuget.noSelection')} />
          </div>
        )}
      </div>
      <NuGetExport
        open={exporting}
        onClose={() => setExporting(false)}
        shown={exportRows(
          (view === 'updates' ? updates : view === 'consolidate' ? consolidate : rows).filter((r) =>
            items.some((i) => i.id === r.id),
          ),
        )}
        all={exportRows(rows)}
        scopeName={scopeName}
        root={root}
        projects={projects}
        metadata={state.metadata}
      />
      {state.sources && state.sources.configFiles.length > 0 && (
        <p className="nuget-footer faint">
          {t('nuget.configFiles', {
            files: state.sources.configFiles.map((f) => relativeProject(root, f)).join(' · '),
          })}
        </p>
      )}
    </Modal>
  );
}

/* ── Filters ──────────────────────────────────────────────────────────── */

interface FilterCounts {
  outdated: number;
  vulnerable: number;
  deprecated: number;
  prerelease: number;
  latestIncompatible: number;
  severities: number[];
  kinds: Record<UpdateKind, number>;
  total: number;
}

/** Chips of the installed lists: updates (by kind), vulnerabilities (by severity),
 * deprecations, prereleases, latest version incompatible; combined with "and". */
function FilterChips({
  filters,
  counts,
  shown,
  onChange,
  frameworks = true,
}: {
  filters: RowFilters;
  counts: FilterCounts;
  shown: number;
  onChange: (filters: RowFilters) => void;
  /** NuGet: the chip of the versions the target frameworks cannot use (none for npm). */
  frameworks?: boolean;
}) {
  const t = useT();
  const chip = (
    key: 'outdated' | 'vulnerable' | 'deprecated' | 'prerelease' | 'latestIncompatible',
    label: string,
  ) => (
    <button
      type="button"
      className={`nuget-filter${filters[key] ? ' active' : ''}`}
      aria-pressed={filters[key]}
      onClick={() => onChange({ ...filters, [key]: !filters[key] })}
    >
      {label}
      <span className="nuget-filter-count">{counts[key]}</span>
    </button>
  );
  const toggleSeverity = (severity: number) =>
    onChange({
      ...filters,
      vulnerable: true,
      severities: filters.severities.includes(severity)
        ? filters.severities.filter((s) => s !== severity)
        : [...filters.severities, severity],
    });
  const toggleKind = (kind: UpdateKind) =>
    onChange({
      ...filters,
      outdated: true,
      updateKinds: filters.updateKinds.includes(kind)
        ? filters.updateKinds.filter((k) => k !== kind)
        : [...filters.updateKinds, kind],
    });
  return (
    <div className="nuget-filters" role="group" aria-label={t('nuget.filters.label')}>
      {chip('outdated', t('nuget.filters.outdated'))}
      {filters.outdated && (
        <span className="nuget-subfilters">
          <span className="faint">{t('nuget.filters.kindLabel')}</span>
          {UPDATE_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className={`nuget-filter sub${filters.updateKinds.includes(kind) ? ' active' : ''}`}
              aria-pressed={filters.updateKinds.includes(kind)}
              onClick={() => toggleKind(kind)}
            >
              {t(`nuget.updateKind.${kind}`)}
              <span className="nuget-filter-count">{counts.kinds[kind]}</span>
            </button>
          ))}
        </span>
      )}
      {chip('vulnerable', t('nuget.filters.vulnerable'))}
      {filters.vulnerable && (
        <span className="nuget-subfilters">
          <span className="faint">{t('nuget.filters.severityLabel')}</span>
          {SEVERITIES.map((name, severity) => (
            <button
              key={name}
              type="button"
              className={`nuget-filter sub ${name}${filters.severities.includes(severity) ? ' active' : ''}`}
              aria-pressed={filters.severities.includes(severity)}
              onClick={() => toggleSeverity(severity)}
            >
              <ShieldAlert size={11} aria-hidden />
              {t(`nuget.severityShort.${name}`)}
              <span className="nuget-filter-count">{counts.severities[severity]}</span>
            </button>
          ))}
        </span>
      )}
      {chip('deprecated', t('nuget.filters.deprecated'))}
      {chip('prerelease', t('nuget.filters.prerelease'))}
      {frameworks && chip('latestIncompatible', t('nuget.filters.latestIncompatible'))}
      <span className="grow" />
      <span className="faint">
        {t('nuget.filters.shown', { shown: String(shown), total: String(counts.total) })}
      </span>
      {activeFilters(filters) > 0 && (
        <button
          type="button"
          className="btn small ghost"
          onClick={() => onChange(NO_FILTERS)}
          data-tip={t('nuget.filters.clear')}
          aria-label={t('nuget.filters.clear')}
        >
          <FilterX size={14} />
        </button>
      )}
    </div>
  );
}

/* ── List ─────────────────────────────────────────────────────────────── */

function PackageList({
  items,
  selected,
  onSelect,
  loading,
  empty,
  more,
}: {
  items: Item[];
  selected: string | null;
  onSelect: (id: string) => void;
  loading: boolean;
  empty: string;
  more?: () => void;
}) {
  const t = useT();
  const scroller = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });
  const index = items.findIndex((i) => i.id === selected);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    const edge = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (step === undefined && edge === null) return;
    e.preventDefault();
    const next = edge ?? Math.min(items.length - 1, Math.max(0, index + (step ?? 0)));
    if (!items[next]) return;
    onSelect(items[next].id);
    virtualizer.scrollToIndex(next);
  };
  const listId = 'nuget-list';
  if (loading)
    return (
      <div className="nuget-list nuget-list-state">
        <Spinner />
      </div>
    );
  if (!items.length)
    return (
      <div className="nuget-list nuget-list-state">
        <Empty icon={<Package size={26} />} title={empty} />
      </div>
    );
  return (
    <div className="nuget-list-wrap">
      <div
        ref={scroller}
        className="nuget-list"
        role="listbox"
        tabIndex={0}
        aria-label={t('nuget.listLabel')}
        aria-activedescendant={index >= 0 ? `${listId}-${index}` : undefined}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((v) => (
            <ListRow
              key={items[v.index].id}
              id={`${listId}-${v.index}`}
              item={items[v.index]}
              top={v.start}
              selected={v.index === index}
              onSelect={onSelect}
            />
          ))}
        </div>
      </div>
      {more && (
        <button type="button" className="btn small ghost nuget-more" onClick={more}>
          {t('nuget.more')}
        </button>
      )}
    </div>
  );
}

// React tip: `memo` with stable props (`onSelect` is a state setter, `item` keeps its identity
// while the list does not change): scrolling renders only the rows entering the view.
const ListRow = memo(function ListRow({
  id,
  item,
  top,
  selected,
  onSelect,
}: {
  id: string;
  item: Item;
  top: number;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const downloads = useMemo(
    () =>
      item.downloads === undefined
        ? undefined
        : new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
            item.downloads,
          ),
    [item.downloads, locale],
  );
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      className={`nuget-row${selected ? ' selected' : ''}`}
      style={{ transform: `translateY(${top}px)`, height: ROW_HEIGHT }}
      onClick={() => onSelect(item.id)}
    >
      <Package size={20} className="nuget-row-icon" aria-hidden />
      <div className="nuget-row-main">
        <div className="nuget-row-title">
          <span className="strong ellipsis">{item.id}</span>
          {item.verified && (
            <BadgeCheck size={13} className="nuget-verified" aria-label={t('nuget.verified')} />
          )}
          {item.authors && (
            <span className="faint ellipsis">{t('nuget.by', { authors: item.authors })}</span>
          )}
        </div>
        <div className="nuget-row-sub faint ellipsis">
          {item.description ??
            (item.latest && item.outdated
              ? t('nuget.updateTo', { version: item.latest })
              : item.latest
                ? t('nuget.upToDate')
                : item.latestIncompatible
                  ? t('nuget.noUsableVersion')
                  : '')}
          {!item.browse && item.latestIncompatible && (
            <span
              className="nuget-row-incompatible"
              data-tip={t('nuget.latestIncompatible', {
                version: item.latestIncompatible,
                frameworks: (item.frameworks ?? []).join(', '),
              })}
            >
              {' · '}
              <TriangleAlert size={11} aria-hidden />
              {t('nuget.filters.latestIncompatible')} ({item.latestIncompatible})
            </span>
          )}
        </div>
      </div>
      <div className="nuget-row-side">
        <span className="mono">{item.browse ? item.version : item.installed}</span>
        <span className="nuget-row-badges">
          {item.severity >= 0 && (
            <span className={`nuget-chip vuln ${severityName(item.severity)}`}>
              <ShieldAlert size={11} aria-hidden />
              {t(`nuget.severity.${severityName(item.severity)}`)}
            </span>
          )}
          {item.deprecated && (
            <span className="nuget-chip deprecated">{t('nuget.deprecated')}</span>
          )}
          {!item.browse && item.outdated && item.latest && (
            <span
              className="nuget-chip update"
              data-tip={item.updateKind ? t(`nuget.updateKind.${item.updateKind}`) : undefined}
            >
              <ArrowUpCircle size={11} aria-hidden />
              {item.latest}
            </span>
          )}
          {item.browse && item.installed && (
            <span className={`nuget-chip${item.outdated ? ' update' : ''}`}>
              {t('nuget.installedVersions', { versions: item.installed })}
            </span>
          )}
          {downloads && !item.installed && (
            <span className="faint">{t('nuget.downloads', { count: downloads })}</span>
          )}
        </span>
      </div>
    </div>
  );
});

/* ── Details ──────────────────────────────────────────────────────────── */

/** Details already read, by `id@version|frameworks` (the window reopens without a request). */
const detailsCache = new Map<string, NugetDetails>();

function PackageDetails({
  tabId,
  id,
  browseVersion,
  consolidating,
  projects,
  root,
}: {
  tabId: string;
  id: string;
  browseVersion?: string;
  consolidating: boolean;
  projects: NugetProject[];
  root: string;
}) {
  const t = useT();
  const locale = useLocale();
  const useNuget = useContext(PackagesContext);
  const npm = useNuget.getState().ecosystem === 'npm';
  const key = id.toLowerCase();
  const meta = useNuget((s) => s.tabs[tabId]?.metadata[key]);
  const prerelease = useNuget((s) => s.prerelease);
  const busy = useNuget((s) => s.tabs[tabId]?.busy ?? false);
  const installed = useMemo(
    () =>
      projects.flatMap((p) => {
        const found = p.packages.find((x) => x.id.toLowerCase() === key);
        return found ? [{ project: p, pkg: found }] : [];
      }),
    [projects, key],
  );
  // Projects the action applies to: those that have it (or all for an install into one project).
  const [chosen, setChosen] = useState<string[]>(() =>
    installed.length
      ? installed.map((i) => i.project.path)
      : projects.length === 1
        ? [projects[0].path]
        : [],
  );
  const versions = pickableVersions(meta, prerelease, browseVersion);
  const highestInstalled = installed
    .map((i) => requestedVersion(i.pkg.version))
    .filter((v): v is string => !!v)
    .sort(compareVersions)
    .pop();
  const preferred = consolidating
    ? highestInstalled
    : (latestOf(meta, prerelease) ?? browseVersion);
  const [version, setVersion] = useState<string | undefined>(undefined);
  const current = version && versions.includes(version) ? version : (preferred ?? versions[0]);
  const [details, setDetails] = useState<NugetDetails | null>(null);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  // Versions of a package not installed (Browse): asked once.
  useEffect(() => {
    if (meta) return;
    const context = useNuget.getState().context(tabId);
    if (!context) return;
    let cancelled = false;
    void useNuget
      .getState()
      .call(tabId, 'nuget/metadata', {
        root: context.root,
        packages: [{ id, versions: [] }],
      })
      .then(
        (result) => {
          if (cancelled) return;
          const found = result.packages[0];
          if (found)
            useNuget.setState((s) => ({
              tabs: {
                ...s.tabs,
                [tabId]: {
                  ...s.tabs[tabId],
                  metadata: { ...s.tabs[tabId]?.metadata, [key]: found },
                },
              },
            }));
        },
        () => {},
      );
    return () => {
      cancelled = true;
    };
  }, [meta, tabId, id, key, useNuget]);

  const frameworks = useMemo(
    () => [
      ...new Set(
        projects.filter((p) => chosen.includes(p.path)).flatMap((p) => p.targetFrameworks),
      ),
    ],
    [projects, chosen],
  );
  // Details of the chosen version, a moment after the selection settles (arrow keys).
  const cacheKey = `${npm ? 'npm:' : ''}${key}@${current}|${frameworks.join(';')}`;
  const cached = detailsCache.get(cacheKey);
  useEffect(() => {
    if (!current || detailsCache.has(cacheKey)) return;
    const context = useNuget.getState().context(tabId);
    if (!context) return;
    let cancelled = false;
    let requestId = 0;
    const timer = setTimeout(() => {
      requestId = newRequestId();
      void useNuget
        .getState()
        .call(
          tabId,
          'nuget/details',
          { root: context.root, id, version: current, targetFrameworks: frameworks },
          requestId,
        )
        .then(
          (found) => {
            detailsCache.set(cacheKey, found);
            if (!cancelled) {
              setDetails(found);
              setDetailsError(null);
            }
          },
          (error: unknown) => !cancelled && setDetailsError(nugetErrorText(error)),
        );
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (requestId) useNuget.getState().cancel(requestId);
    };
  }, [tabId, id, current, frameworks, cacheKey, useNuget]);

  // npm: the section of package.json a new package goes to (an update keeps its own).
  const [installKind, setInstallKind] = useState<string>('dependencies');
  const withKind = (operations: NugetOperation[]) =>
    npm
      ? operations.map((o) => (o.action === 'install' ? { ...o, kind: installKind } : o))
      : operations;
  const run = async (action: NugetAction) => {
    const operations = withKind(operationsFor(action, id, current, projects, chosen));
    if (!operations.length) return;
    if (action === 'uninstall') {
      const ok = await askConfirm({
        title: t('nuget.confirmUninstall', { id, count: String(operations.length) }),
        confirmLabel: t('nuget.actions.uninstall'),
        danger: true,
      });
      if (!ok) return;
    } else if (details?.requireLicenseAcceptance) {
      const ok = await askConfirm({
        title: t('nuget.licenseTitle', { id }),
        message: t('nuget.licenseMessage', {
          license: details.license ?? details.licenseUrl ?? '',
        }),
        confirmLabel: t('nuget.licenseAccept'),
      });
      if (!ok) return;
    }
    await useNuget.getState().apply(tabId, operations);
  };

  const install = operationsFor('install', id, current, projects, chosen);
  const removable = operationsFor('uninstall', id, undefined, projects, chosen);
  const installs = install.filter((o) => o.action === 'install').length;
  const updates = install.filter((o) => o.action === 'update').length;
  const implicitOnly = installed.length > 0 && installed.every((i) => i.pkg.implicit);
  const central = projects.some((p) => chosen.includes(p.path) && p.style === 'central');
  const link = (url: string | undefined, label: string) =>
    url ? (
      <button type="button" className="nuget-link" onClick={() => void backend.openUrl(url)}>
        {label}
        <ExternalLink size={11} aria-hidden />
      </button>
    ) : null;
  // Problems of the installed versions (Updates: the chosen version is the newer one).
  const installedProblems = [
    ...new Set(
      installed.map((i) => requestedVersion(i.pkg.version)).filter((v): v is string => !!v),
    ),
  ]
    .map((v) => stateOf(meta, v))
    .filter((state) => !!state && (state.vulnerabilities.length > 0 || !!state.deprecation));
  const fetched = details && details.version === current ? details : null;
  const shown = cached ?? fetched;

  return (
    <section className="nuget-details" aria-label={t('nuget.detailsLabel', { id })}>
      <header className="nuget-details-head">
        <Package size={26} aria-hidden />
        <div>
          <h3>{id}</h3>
          {meta?.source && (
            <span className="faint">{t('nuget.fromSource', { source: meta.source })}</span>
          )}
        </div>
      </header>

      <div className="nuget-version">
        <span className="field-label">{t('nuget.version')}</span>
        <Select
          value={current ?? ''}
          aria-label={t('nuget.version')}
          placeholder={meta ? t('nuget.noVersion') : t('ui.loading')}
          options={versions.map((v) => ({
            value: v,
            label: v,
            hint:
              v === meta?.latestStable
                ? t('nuget.latestStable')
                : installed.some((i) => requestedVersion(i.pkg.version) === v)
                  ? t('nuget.installedTag')
                  : undefined,
          }))}
          onChange={setVersion}
        />
      </div>

      {projects.length > 0 && (
        <fieldset className="nuget-projects">
          <legend className="field-label">{t('nuget.projects')}</legend>
          {projects.map((p) => {
            const pkg = p.packages.find((x) => x.id.toLowerCase() === key);
            const checked = chosen.includes(p.path);
            return (
              <label key={p.path} className="nuget-project">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={projects.length === 1 || pkg?.implicit}
                  onChange={() =>
                    setChosen((list) =>
                      checked ? list.filter((x) => x !== p.path) : [...list, p.path],
                    )
                  }
                />
                <span className="ellipsis" title={relativeProject(root, p.path)}>
                  {p.name ?? projectName(p.path)}
                </span>
                <span className="faint mono">
                  {npm ? (pkg?.range ?? '') : p.targetFrameworks.join(', ')}
                </span>
                <span className="grow" />
                {npm && pkg?.kind && pkg.kind !== 'dependencies' && (
                  <span className="nuget-chip">{t(`npm.kinds.${pkg.kind as NpmKind}`)}</span>
                )}
                {p.style !== 'packageReference' && (
                  <span className="nuget-chip">
                    {p.style === 'central' ? t('nuget.style.central') : 'packages.config'}
                  </span>
                )}
                {pkg?.override && <span className="nuget-chip">{t('nuget.style.override')}</span>}
                <span className="mono">{pkg ? (pkg.version ?? '?') : '—'}</span>
              </label>
            );
          })}
        </fieldset>
      )}

      {npm && installs > 0 && (
        <div className="nuget-version">
          <span className="field-label">{t('npm.installKind')}</span>
          <Select
            value={installKind}
            aria-label={t('npm.installKind')}
            options={NPM_KINDS.map((k) => ({ value: k, label: t(`npm.kinds.${k}`) }))}
            onChange={setInstallKind}
          />
        </div>
      )}
      <div className="nuget-actions">
        {implicitOnly ? (
          <span className="faint">{t('nuget.implicit')}</span>
        ) : (
          <>
            <button
              type="button"
              className="btn primary"
              disabled={busy || !current || !install.length}
              onClick={() => void run('install')}
            >
              {!chosen.length
                ? t('nuget.actions.choose')
                : consolidating
                  ? t('nuget.actions.consolidate', { version: current ?? '' })
                  : installs && !updates
                    ? t('nuget.actions.install', { count: String(installs) })
                    : updates && !installs
                      ? t('nuget.actions.update', { count: String(updates) })
                      : install.length
                        ? t('nuget.actions.apply', { count: String(install.length) })
                        : t('nuget.actions.installed')}
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={busy || !removable.length}
              onClick={() => void run('uninstall')}
            >
              {t('nuget.actions.uninstall')}
            </button>
            {busy && <Spinner />}
          </>
        )}
      </div>
      {central && updates > 0 && <p className="nuget-note faint">{t('nuget.centralNote')}</p>}

      {shown?.compatibility.length ? (
        <div className="nuget-compat" aria-label={t('nuget.compatibility')}>
          {shown.compatibility.map((c) => (
            <span
              key={c.targetFramework}
              className={`nuget-chip ${c.compatible === false ? 'bad' : c.compatible ? 'good' : ''}`}
              data-tip={
                npm
                  ? t('npm.engine')
                  : c.compatible === undefined
                    ? t('nuget.compatUnknown')
                    : c.compatible
                      ? t('nuget.compatVia', { group: c.nearest ?? '' })
                      : t('nuget.compatNone')
              }
            >
              {c.targetFramework} {c.compatible === false ? '✕' : c.compatible ? '✓' : '?'}
            </span>
          ))}
        </div>
      ) : null}

      {installedProblems.map((state) => (
        <div key={state!.version} className="nuget-alert vuln" role="note">
          <ShieldAlert size={15} aria-hidden />
          <div>
            <strong>
              {t('nuget.installedProblem', {
                version: state!.version,
                problem: [
                  ...state!.vulnerabilities.map((v) =>
                    t(`nuget.severity.${severityName(v.severity)}`),
                  ),
                  ...(state!.deprecation ? [t('nuget.deprecated')] : []),
                ].join(', '),
              })}
            </strong>
            {state!.vulnerabilities.some((v) => v.advisoryUrl) && (
              <p>
                {state!.vulnerabilities.map((v, i) => (
                  <span key={i}>{link(v.advisoryUrl, t('nuget.advisory'))} </span>
                ))}
              </p>
            )}
            {state!.deprecation?.alternateId && (
              <p>{t('nuget.alternate', { id: state!.deprecation.alternateId })}</p>
            )}
          </div>
        </div>
      ))}
      {detailsError && <p className="nuget-message">{detailsError}</p>}
      {!shown && !detailsError && <Spinner />}
      {shown && (
        <div className="nuget-info">
          {shown.deprecation && (
            <div className="nuget-alert deprecated" role="note">
              <TriangleAlert size={15} aria-hidden />
              <div>
                <strong>
                  {t('nuget.deprecatedTitle', { reasons: shown.deprecation.reasons.join(', ') })}
                </strong>
                {shown.deprecation.message && <p>{shown.deprecation.message}</p>}
                {shown.deprecation.alternateId && (
                  <p>{t('nuget.alternate', { id: shown.deprecation.alternateId })}</p>
                )}
              </div>
            </div>
          )}
          {shown.vulnerabilities.length > 0 && (
            <div className="nuget-alert vuln" role="note">
              <ShieldAlert size={15} aria-hidden />
              <div>
                <strong>
                  {t('nuget.vulnerableTitle', { count: String(shown.vulnerabilities.length) })}
                </strong>
                <ul>
                  {shown.vulnerabilities.map((v, i) => (
                    <li key={i}>
                      {t(`nuget.severity.${severityName(v.severity)}`)}{' '}
                      {link(v.advisoryUrl, t('nuget.advisory'))}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {shown.description && <p className="nuget-description">{shown.description}</p>}
          <dl className="nuget-facts">
            {shown.authors && (
              <>
                <dt>{t('nuget.facts.authors')}</dt>
                <dd>{shown.authors}</dd>
              </>
            )}
            {shown.owners && (
              <>
                <dt>{t('nuget.facts.owners')}</dt>
                <dd>{shown.owners}</dd>
              </>
            )}
            <dt>{t('nuget.facts.license')}</dt>
            <dd>
              {shown.license ?? (shown.licenseUrl ? '' : t('nuget.facts.licenseUnknown'))}{' '}
              {link(shown.licenseUrl, t('nuget.facts.licenseView'))}
            </dd>
            {shown.published && (
              <>
                <dt>{t('nuget.facts.published')}</dt>
                <dd>{new Date(shown.published).toLocaleDateString(locale)}</dd>
              </>
            )}
            {shown.downloads !== undefined && (
              <>
                <dt>{t('nuget.facts.downloads')}</dt>
                <dd>{new Intl.NumberFormat(locale).format(shown.downloads)}</dd>
              </>
            )}
            {(shown.projectUrl || shown.packageUrl) && (
              <>
                <dt>{t('nuget.facts.links')}</dt>
                <dd>
                  {link(shown.projectUrl, t('nuget.facts.project'))}{' '}
                  {link(shown.packageUrl, t('nuget.facts.page'))}
                </dd>
              </>
            )}
            {shown.tags && (
              <>
                <dt>{t('nuget.facts.tags')}</dt>
                <dd className="faint">{shown.tags}</dd>
              </>
            )}
          </dl>
          <details className="nuget-deps" open={shown.dependencyGroups.length <= 3}>
            <summary>
              {npm
                ? t('npm.dependencies', {
                    count: String(
                      shown.dependencyGroups.reduce((n, g) => n + g.dependencies.length, 0),
                    ),
                  })
                : t('nuget.dependencies', { count: String(shown.dependencyGroups.length) })}
            </summary>
            {shown.dependencyGroups.length === 0 ? (
              <p className="faint">{t('nuget.noDependencies')}</p>
            ) : (
              shown.dependencyGroups.map((g) => (
                <div key={g.targetFramework} className="nuget-dep-group">
                  <span className="mono strong">
                    {npm && (NPM_KINDS as string[]).includes(g.targetFramework)
                      ? t(`npm.kinds.${g.targetFramework as NpmKind}`)
                      : g.targetFramework}
                  </span>
                  {g.dependencies.length === 0 ? (
                    <span className="faint">{t('nuget.noDependencies')}</span>
                  ) : (
                    <ul>
                      {g.dependencies.map((d) => (
                        <li key={d.id} className="mono">
                          {d.id} <span className="faint">{d.range}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))
            )}
          </details>
        </div>
      )}
    </section>
  );
}
