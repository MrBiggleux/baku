// npm package manager window (modelled on the NuGet manager): Browse (the registry of the
// project's `.npmrc`), Installed (dependencies and dev dependencies with the version in
// node_modules) and Updates (major, minor, patch; "update all" leaves the majors aside), for one
// package.json of the workspace, with its package manager (npm, pnpm, Yarn, Bun) detected.
// Details: description, licence, links, versions (deprecated ones marked), dependencies.
// Loaded on first opening (App.tsx, `React.lazy`).
import {
  ArrowUpCircle,
  Download,
  ExternalLink,
  Loader2,
  Package,
  PackageSearch,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { askConfirm } from '../../lib/confirm';
import {
  isRegistryRange,
  rangeFor,
  rangeVersion,
  updateKind,
  type Dependency,
  type DependencyKind,
  type UpdateKind,
} from '../../lib/npm/packages';
import { joinPath } from '../../lib/tasks';
import type { NpmPackage, NpmSearchHit } from '../../lib/types';
import { useNpm } from '../../store/npm';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Segmented, Spinner } from '../ui';
import '../../styles/npm.css';

type Tab = 'browse' | 'installed' | 'updates';

interface Row {
  name: string;
  /** Range in package.json (installed). */
  range?: string;
  kind?: DependencyKind;
  installed?: string;
  latest?: string;
  update?: UpdateKind | null;
  description?: string;
}

export default function NpmManager() {
  const open = useNpm((s) => !!s.window);
  if (!open) return null;
  return <Window />;
}

function Window() {
  const t = useT();
  const projects = useNpm((s) => s.projects);
  const selected = useNpm((s) => s.selected);
  const project = useNpm((s) => s.project);
  const loading = useNpm((s) => s.loading);
  const store = useNpm.getState();
  const [tab, setTab] = useState<Tab>('installed');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<NpmSearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  // Browse: the registry is searched once the typing pauses.
  useEffect(() => {
    if (tab !== 'browse' || selected === null) return;
    const tabId = useNpm.getState().window?.tabId;
    const root = useWorkspace.getState().tabs.find((x) => x.id === tabId)?.workspace?.root;
    if (!root) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      const folder = joinPath(root, selected.replace(/\/?package\.json$/, ''));
      void backend
        .npmSearch(folder, query || 'keywords:react')
        .then((found) => alive && setHits(found))
        .catch(() => alive && setHits([]))
        .finally(() => alive && setSearching(false));
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [tab, query, selected]);

  const rows: Row[] = useMemo(() => {
    if (tab === 'browse')
      return (hits ?? []).map((h) => ({
        name: h.name,
        latest: h.version,
        description: h.description,
        installed: project?.installed[h.name],
      }));
    const deps = project?.dependencies ?? [];
    const all = deps.map((d: Dependency) => {
      const installed = project?.installed[d.name];
      const latest = project?.latest?.[d.name];
      const current = installed ?? rangeVersion(d.range) ?? undefined;
      return {
        name: d.name,
        range: d.range,
        kind: d.kind,
        installed,
        latest,
        update: latest && current && isRegistryRange(d.range) ? updateKind(current, latest) : null,
      };
    });
    const filtered = query
      ? all.filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))
      : all;
    return tab === 'updates' ? filtered.filter((r) => r.update) : filtered;
  }, [tab, hits, project, query]);

  const updates = (project?.dependencies ?? []).filter((d) => {
    const latest = project?.latest?.[d.name];
    const current = project?.installed[d.name] ?? rangeVersion(d.range);
    return latest && current && isRegistryRange(d.range) && updateKind(current, latest);
  });
  const current = rows.find((r) => r.name === chosen) ?? rows[0] ?? null;

  const updateAll = async () => {
    const safe = rows.filter((r) => r.update && r.update !== 'major' && r.latest);
    if (!safe.length) return;
    const ok = await askConfirm({
      title: t('npm.updateAllTitle'),
      message: t('npm.updateAllMessage', { count: safe.length }),
      confirmLabel: t('npm.updateAll'),
    });
    if (!ok) return;
    // One command per kind (dependencies, devDependencies…).
    const kinds = [...new Set(safe.map((r) => r.kind ?? 'dependencies'))];
    for (const kind of kinds)
      await store.add(
        safe
          .filter((r) => (r.kind ?? 'dependencies') === kind)
          .map((r) => `${r.name}@${rangeFor(r.latest!, r.range)}`),
        kind,
      );
  };

  return (
    <Modal
      open
      onClose={() => store.close()}
      title={t('npm.title')}
      icon={<Package size={16} />}
      width={1120}
      resizable="npm-manager"
      className="npm-dialog"
    >
      <div className="npm-toolbar">
        <Select
          className="npm-project"
          aria-label={t('npm.project')}
          value={selected ?? ''}
          options={(projects ?? []).map((p) => ({
            value: p.path,
            label: p.name,
            hint: p.path,
          }))}
          onChange={(value) => void store.select(value)}
        />
        {project && (
          <span className="npm-manager-badge" data-tip={t('npm.managerTip')}>
            {project.manager}
          </span>
        )}
        <Segmented<Tab>
          value={tab}
          onChange={(value) => {
            setTab(value);
            setChosen(null);
          }}
          aria-label={t('npm.tabs.label')}
          options={[
            { value: 'browse', label: t('npm.tabs.browse') },
            { value: 'installed', label: t('npm.tabs.installed') },
            {
              value: 'updates',
              label: project?.latest
                ? t('npm.tabs.updates', { count: updates.length })
                : t('npm.tabs.updatesUnknown'),
            },
          ]}
        />
        <span className="grow" />
        <label className="npm-search">
          <Search size={13} aria-hidden />
          <input
            className="input"
            type="search"
            value={query}
            placeholder={t(tab === 'browse' ? 'npm.searchRegistry' : 'npm.filter')}
            aria-label={t(tab === 'browse' ? 'npm.searchRegistry' : 'npm.filter')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('npm.refresh')}
          data-tip={t('npm.refresh')}
          onClick={() => void store.reload().then(() => store.checkUpdates())}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      {projects?.length === 0 ? (
        <p className="faint npm-empty">{t('npm.noProject')}</p>
      ) : (
        <div className="npm-layout">
          <div className="npm-list" role="listbox" aria-label={t('npm.packages')}>
            {(loading || (tab === 'browse' && searching)) && (
              <div className="npm-loading">
                <Spinner />
              </div>
            )}
            {tab === 'updates' && rows.length > 0 && (
              <button
                type="button"
                className="btn small npm-update-all"
                onClick={() => void updateAll()}
              >
                <ArrowUpCircle size={13} aria-hidden /> {t('npm.updateAll')}
              </button>
            )}
            {!loading && !rows.length && (
              <p className="faint npm-empty">
                {t(
                  tab === 'updates'
                    ? 'npm.upToDate'
                    : tab === 'browse'
                      ? 'npm.noResult'
                      : 'npm.noDependency',
                )}
              </p>
            )}
            {rows.map((row) => (
              <button
                key={`${row.kind ?? ''}:${row.name}`}
                type="button"
                role="option"
                aria-selected={row.name === current?.name}
                className={`npm-row${row.name === current?.name ? ' selected' : ''}`}
                onClick={() => setChosen(row.name)}
              >
                <span className="npm-row-icon" aria-hidden>
                  {tab === 'browse' ? <PackageSearch size={16} /> : <Package size={16} />}
                </span>
                <span className="npm-row-main">
                  <span className="npm-row-name">
                    {row.name}
                    {row.kind && row.kind !== 'dependencies' && (
                      <span className="npm-kind">{t(`npm.kinds.${row.kind}`)}</span>
                    )}
                  </span>
                  <span className="npm-row-detail faint">
                    {tab === 'browse'
                      ? row.description
                      : `${row.range}${row.installed ? ` · ${t('npm.installedVersion', { version: row.installed })}` : ` · ${t('npm.notInstalled')}`}`}
                  </span>
                </span>
                <span className="npm-row-versions">
                  {row.update && (
                    <span className={`npm-update update-${row.update}`}>
                      {row.latest} · {t(`npm.updateKinds.${row.update}`)}
                    </span>
                  )}
                  {tab === 'browse' && <span className="faint">{row.latest}</span>}
                  {tab === 'browse' && row.installed && (
                    <span className="npm-installed-badge">{t('npm.installed')}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
          <div className="npm-details">
            {current ? <Details key={current.name} row={current} /> : null}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Details({ row }: { row: Row }) {
  const t = useT();
  const store = useNpm.getState();
  const [missing, setMissing] = useState(false);
  const [info, setInfo] = useState<NpmPackage | null>(
    () => useNpm.getState().details[row.name] ?? null,
  );
  const [version, setVersion] = useState<string | null>(null);
  const [kind, setKind] = useState<DependencyKind>(row.kind ?? 'dependencies');
  const [prerelease, setPrerelease] = useState(false);

  useEffect(() => {
    let alive = true;
    void useNpm
      .getState()
      .detailsOf(row.name)
      .then((found) => {
        if (!alive) return;
        setInfo(found);
        setMissing(!found);
      });
    return () => {
      alive = false;
    };
  }, [row.name]);

  const versions = (info?.versions ?? []).filter((v) => prerelease || !v.includes('-'));
  const picked = version ?? info?.distTags.latest ?? versions[0] ?? row.latest ?? '';
  const deprecated = info?.deprecated[picked];
  const installedHere = !!row.kind;
  const spec = `${row.name}@${rangeFor(picked, row.range)}`;

  const remove = async () => {
    const ok = await askConfirm({
      title: t('npm.removeTitle', { name: row.name }),
      message: t('npm.removeMessage'),
      confirmLabel: t('npm.remove'),
      danger: true,
    });
    if (ok) await store.remove([row.name]);
  };

  return (
    <div className="npm-detail">
      <h3 className="npm-detail-name">{row.name}</h3>
      {missing ? (
        <p className="faint">{t('npm.detailsFailed', { name: row.name })}</p>
      ) : !info ? (
        <Loader2 size={16} className="spin" aria-label={t('npm.loading')} />
      ) : (
        <>
          {info.description && <p className="npm-detail-description">{info.description}</p>}
          <dl className="npm-facts">
            <dt>{t('npm.latest')}</dt>
            <dd>{info.distTags.latest}</dd>
            {row.installed && (
              <>
                <dt>{t('npm.installedLabel')}</dt>
                <dd>{row.installed}</dd>
              </>
            )}
            {info.license && (
              <>
                <dt>{t('npm.license')}</dt>
                <dd>{info.license}</dd>
              </>
            )}
            {Object.keys(info.dependencies).length > 0 && (
              <>
                <dt>{t('npm.dependencies')}</dt>
                <dd>{Object.keys(info.dependencies).join(', ')}</dd>
              </>
            )}
            {Object.keys(info.peerDependencies).length > 0 && (
              <>
                <dt>{t('npm.peers')}</dt>
                <dd>
                  {Object.entries(info.peerDependencies)
                    .map(([n, r]) => `${n} ${r}`)
                    .join(', ')}
                </dd>
              </>
            )}
          </dl>
          <div className="npm-links">
            {info.homepage && (
              <button
                type="button"
                className="npm-link"
                onClick={() => void backend.openUrl(info.homepage!)}
              >
                <ExternalLink size={12} aria-hidden /> {t('npm.homepage')}
              </button>
            )}
            {info.repository?.startsWith('http') && (
              <button
                type="button"
                className="npm-link"
                onClick={() => void backend.openUrl(info.repository!)}
              >
                <ExternalLink size={12} aria-hidden /> {t('npm.repository')}
              </button>
            )}
          </div>
          <div className="npm-install">
            <Select
              className="npm-version"
              aria-label={t('npm.version')}
              value={picked}
              options={versions.slice(0, 200).map((v) => ({
                value: v,
                label: v,
                hint: info.deprecated[v]
                  ? t('npm.deprecated')
                  : v === info.distTags.latest
                    ? 'latest'
                    : undefined,
              }))}
              onChange={setVersion}
            />
            {!installedHere && (
              <Select<DependencyKind>
                className="npm-kind-select"
                aria-label={t('npm.kind')}
                value={kind}
                options={(['dependencies', 'devDependencies', 'peerDependencies'] as const).map(
                  (k) => ({
                    value: k,
                    label: t(`npm.kinds.${k}`),
                  }),
                )}
                onChange={setKind}
              />
            )}
            <label className="npm-prerelease">
              <input
                type="checkbox"
                checked={prerelease}
                onChange={(e) => setPrerelease(e.target.checked)}
              />
              {t('npm.prerelease')}
            </label>
          </div>
          {deprecated && (
            <p className="npm-deprecated" role="alert">
              <TriangleAlert size={13} aria-hidden /> {deprecated}
            </p>
          )}
          <div className="npm-actions">
            {installedHere ? (
              <>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!picked || rangeFor(picked, row.range) === row.range}
                  onClick={() => void store.add([spec], row.kind!)}
                >
                  <ArrowUpCircle size={14} aria-hidden />{' '}
                  {t('npm.applyVersion', { version: picked })}
                </button>
                <button type="button" className="btn npm-remove" onClick={() => void remove()}>
                  <Trash2 size={14} aria-hidden /> {t('npm.remove')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn primary"
                disabled={!picked}
                onClick={() => void store.add([`${row.name}@${rangeFor(picked)}`], kind)}
              >
                <Download size={14} aria-hidden /> {t('npm.install', { version: picked })}
              </button>
            )}
          </div>
          <p className="faint npm-registry">{t('npm.registry', { url: info.registry })}</p>
        </>
      )}
    </div>
  );
}
