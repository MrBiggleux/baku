// Structured log view (issue #57): an Output channel (task, build, debug session) or a log file
// read by the kit's log engine (Loginu's, `baku_core::logs`), as a table of events with their
// time, level, category and message; expandable properties, folded exceptions with clickable
// frames (jump to source); filters by level, category and text, and "only this request" (the
// correlation id of the event: TraceId, RequestId, CorrelationId…). The engine keeps the events
// and filters them; this view only asks for the rows it draws. Loaded with `React.lazy`.
import { BUILTIN_PROFILES, levelTone, type PathLocation } from '@bestiaire/log-render';
import { ArrowDownToLine, ExternalLink, FilterX, Waypoints, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { inAttached } from '../../lib/locations';
import { LOG_PROFILES, type ListedProfile } from '../../lib/logs/profiles';
import { bestSuffixMatch, fileNameOf, workspaceLocation } from '../../lib/logs/source';
import { openLocation } from '../../lib/navigation';
import type {
  AttachedFolder,
  LogFacets,
  LogInfo,
  LogQuery,
  LogRow,
  LogUpdate,
} from '../../lib/types';
import { useLogView } from '../../store/logView';
import type { OutputChannel } from '../../store/output';
import { notify } from '../../store/toasts';
import { Combobox, Select, type SelectItem } from '../Select';
import { LogTable } from './LogTable';
import '../../../vendor/bestiaire/packages/log-render/src/log-render.css';
import '../../styles/logs.css';

export type LogSource =
  | { kind: 'channel'; channel: OutputChannel }
  /** A log file: its location in the workspace (`@<id>/…` in an attached folder). */
  | { kind: 'file'; location: string; onDisk: [string, string] };

export interface LogViewProps {
  tabId: string;
  source: LogSource;
  /** Workspace root and attached folders: where the locations of the events are looked for. */
  root: string;
  attached: readonly AttachedFolder[];
}

const LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'] as const;

const EMPTY_FACETS: LogFacets = { levels: [], categories: [] };

/** Delay before the text filters apply (typing). */
const TYPING_MS = 200;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export default function LogView({ tabId, source, root, attached }: LogViewProps) {
  const t = useT();
  const profileKey = source.kind === 'channel' ? source.channel.key : source.location;
  const chosen = useLogView((s) => s.profiles[profileKey] ?? null);
  // The document and the last error, each with the key of the document they belong to: a new
  // source, format or run shows nothing of the previous one (no state reset in an effect).
  const [doc, setDoc] = useState<{ key: string; info: LogInfo } | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: unknown } | null>(null);
  const [generation, setGeneration] = useState(0);
  const [epoch, setEpoch] = useState(0);
  const [follow, setFollow] = useState(true);
  const [facets, setFacets] = useState<LogFacets>(EMPTY_FACETS);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [category, setCategory] = useState('');
  const [text, setText] = useState('');
  const [correlation, setCorrelation] = useState<string | null>(null);
  const [loginu, setLoginu] = useState(false);
  const invalidateRef = useRef<((from: number) => void) | null>(null);

  /** New data in the document: counts, and the rows to read again. */
  const apply = useCallback((update: LogUpdate) => {
    setDoc((current) =>
      current && current.info.id === update.id
        ? {
            key: current.key,
            info: {
              ...current.info,
              total: update.total,
              matched: update.matched,
              profile: update.profile,
            },
          }
        : current,
    );
    if (update.reset) setGeneration((g) => g + 1);
    else invalidateRef.current?.(update.from);
  }, []);

  // The document: a file opened (and followed) by the engine, or a channel's lines sent to it.
  const channel = source.kind === 'channel' ? source.channel : null;
  /** Lines of the channel sent so far (dropped lines included). */
  const sent = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const fileOnDisk = source.kind === 'file' ? source.onDisk : null;
  const [diskRoot, diskPath] = fileOnDisk ?? ['', ''];
  const docKey = [source.kind, diskRoot, diskPath, chosen ?? '', epoch].join('\n');
  const info = doc?.key === docKey ? doc.info : null;
  const error = failure?.key === docKey ? failure.error : null;
  const id = info?.id ?? null;
  useEffect(() => {
    let alive = true;
    let opened: string | null = null;
    sent.current = 0;
    queue.current = Promise.resolve();
    const open =
      source.kind === 'file'
        ? backend.openLogFile(tabId, diskRoot, diskPath, chosen)
        : backend.createLog(tabId, chosen);
    open.then(
      (opening) => {
        if (!alive) {
          void backend.closeLog(opening.id).catch(() => {});
          return;
        }
        opened = opening.id;
        setDoc({ key: docKey, info: opening });
        setGeneration((g) => g + 1);
      },
      (e: unknown) => alive && setFailure({ key: docKey, error: e }),
    );
    return () => {
      alive = false;
      if (opened) void backend.closeLog(opened).catch(() => {});
    };
    // A new document for another source, another format, or a new run of the channel.
  }, [tabId, source.kind, diskRoot, diskPath, chosen, docKey]);

  // Followed file: its updates.
  useEffect(() => {
    if (!id || source.kind !== 'file') return;
    return backend.onLogEvent((update) => update.id === id && apply(update));
  }, [id, source.kind, apply]);

  // Channel: its new lines go to the engine, one batch after the other.
  const lines = channel?.lines;
  const dropped = channel?.dropped ?? 0;
  useEffect(() => {
    if (!id || !lines) return;
    const produced = dropped + lines.length;
    if (produced < sent.current) {
      // Cleared, or a new run: a new document.
      setEpoch((e) => e + 1);
      return;
    }
    const count = produced - sent.current;
    if (!count) return;
    const fresh = lines.slice(Math.max(0, lines.length - count)).map((l) => l.text);
    sent.current = produced;
    queue.current = queue.current.then(() => backend.appendLog(id, fresh)).then(apply, () => {});
  }, [id, lines, dropped, apply]);

  // Filters: applied by the engine (the text ones after a pause in typing).
  const typedText = useDebounced(text, TYPING_MS);
  const typedCategory = useDebounced(category, TYPING_MS);
  const levels = useMemo(() => (hidden.size ? LEVELS.filter((l) => !hidden.has(l)) : []), [hidden]);
  const query: LogQuery = useMemo(
    () => ({ levels, category: typedCategory, text: typedText, correlation }),
    [levels, typedCategory, typedText, correlation],
  );
  useEffect(() => {
    if (!id) return;
    let alive = true;
    backend.queryLog(id, query).then(
      (filtered) => {
        if (!alive) return;
        setDoc((current) =>
          current?.info.id === id ? { key: current.key, info: filtered } : current,
        );
        setGeneration((g) => g + 1);
      },
      (e: unknown) => {
        if (alive && (e as { code?: string })?.code !== 'cancelled')
          setFailure({ key: docKey, error: e });
      },
    );
    return () => {
      alive = false;
    };
  }, [id, query, docKey]);

  // Levels and categories: read again at most once a second while events arrive.
  const total = info?.total ?? 0;
  const lastFacets = useRef(0);
  useEffect(() => {
    if (!id) return;
    const wait = Math.max(0, 1000 - (Date.now() - lastFacets.current));
    const timer = setTimeout(() => {
      lastFacets.current = Date.now();
      backend.logFacets(id).then(setFacets, () => {});
    }, wait);
    return () => clearTimeout(timer);
  }, [id, total]);

  // "Open in Loginu": offered when it is installed (log files only).
  useEffect(() => {
    if (source.kind !== 'file') return;
    let alive = true;
    backend.locateLoginu().then(
      (path) => alive && setLoginu(!!path),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [source.kind]);

  // Jump to source: a location of the workspace, else the file of the same name whose path
  // ends the most like the printed one (a container's `/src/App/…`).
  const cwd = channel?.cwd ?? root;
  const actions = useMemo(
    () => ({
      onPath: (location: PathLocation) => {
        const at = workspaceLocation(root, cwd, location.path, attached);
        if (at) {
          openLocation(tabId, at, location.line, location.column ?? 1);
          return;
        }
        const roots = [root, ...attached.map((a) => a.path)];
        void backend
          .findFiles(roots, fileNameOf(location.path), 50)
          .then(({ matches }) => {
            const named = matches.filter(
              (m) => fileNameOf(m.path).toLowerCase() === fileNameOf(location.path).toLowerCase(),
            );
            const located = named.map((m) => {
              const folder = attached.find((a) => a.path === m.root);
              return folder ? inAttached(folder.id, m.path) : m.path;
            });
            const best = bestSuffixMatch(location.path, located);
            if (best) openLocation(tabId, best, location.line, location.column ?? 1);
            else notify.info(t('logs.notFound', { path: location.path }));
          })
          .catch(() => notify.info(t('logs.notFound', { path: location.path })));
      },
      onRequest: (id: string) => setCorrelation(id),
      onCategory: (name: string) => setCategory(name),
      onCopy: (row: LogRow) => {
        const lines = [
          [row.time, row.level, row.category].filter(Boolean).join(' '),
          row.message,
          row.exception,
          ...row.properties.map((p) => `${p.name}: ${p.value}`),
        ].filter(Boolean);
        void navigator.clipboard
          ?.writeText(lines.join('\n'))
          .then(() => notify.flash(t('logs.copied')))
          .catch(() => {});
      },
    }),
    [root, cwd, attached, tabId, t],
  );

  const toggleLevel = (level: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (!next.delete(level)) next.add(level);
      return next.size === LEVELS.length ? new Set() : next;
    });
  const filtered = hidden.size > 0 || !!category || !!text || !!correlation;
  const clearFilters = () => {
    setHidden(new Set());
    setCategory('');
    setText('');
    setCorrelation(null);
  };

  const profileLabel = (profile: string) =>
    (LOG_PROFILES as readonly string[]).includes(profile)
      ? t(`logs.profiles.${profile as ListedProfile}`)
      : profile;
  const profileOptions: SelectItem<string>[] = [
    {
      value: '',
      label: t('logs.detected'),
      hint: info?.detected ? profileLabel(info.profile) : undefined,
    },
    '-',
    ...LOG_PROFILES.filter((p) => BUILTIN_PROFILES.some((b) => b.id === p)).map((p) => ({
      value: p,
      label: profileLabel(p),
    })),
  ];
  const counts = new Map(facets.levels.map((l) => [l.name, l.count]));
  const suggestions = useMemo(() => facets.categories.map((c) => c.name), [facets]);

  const openInLoginu = async () => {
    if (source.kind !== 'file') return;
    try {
      await backend.openInLoginu(diskRoot, diskPath);
      // Loginu does not read a path from its command line yet: the path is in the clipboard.
      await navigator.clipboard?.writeText(`${diskRoot}/${diskPath}`).catch(() => {});
      notify.info(t('logs.loginuStarted'), t('logs.loginuHint'));
    } catch (e) {
      notify.error(t('logs.loginuFailed'), e);
    }
  };

  return (
    <div className="log-view">
      <div className="log-toolbar" role="toolbar" aria-label={t('logs.filters')}>
        <div className="log-levels" role="group" aria-label={t('logs.levels')}>
          {LEVELS.map((level) => {
            const shown = !hidden.has(level);
            const count = counts.get(level) ?? 0;
            return (
              <button
                key={level}
                type="button"
                className={`log-level-chip tone-${levelTone(level) ?? 'info'}${shown ? ' on' : ''}`}
                aria-pressed={shown}
                data-tip={t('logs.levelTip', { level, count })}
                onClick={() => toggleLevel(level)}
              >
                {level}
                <span className="log-chip-count">{count}</span>
              </button>
            );
          })}
        </div>
        <Combobox
          className="input log-category-filter"
          placeholder={t('logs.category')}
          aria-label={t('logs.category')}
          value={category}
          onChange={setCategory}
          suggestions={suggestions}
          limit={50}
        />
        <input
          className="input log-text-filter"
          type="search"
          placeholder={t('logs.text')}
          aria-label={t('logs.text')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {correlation && (
          <button
            type="button"
            className="log-request-chip"
            data-tip={t('logs.clearRequest')}
            aria-label={`${t('logs.request', { id: correlation })} — ${t('logs.clearRequest')}`}
            onClick={() => setCorrelation(null)}
          >
            <Waypoints size={13} aria-hidden />
            {t('logs.request', {
              id: correlation.length > 14 ? `${correlation.slice(0, 12)}…` : correlation,
            })}
            <X size={12} aria-hidden />
          </button>
        )}
        {filtered && (
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('logs.clearFilters')}
            data-tip={t('logs.clearFilters')}
            onClick={clearFilters}
          >
            <FilterX size={14} />
          </button>
        )}
        <span className="grow" />
        <span className="faint log-count" aria-live="polite">
          {info
            ? filtered
              ? t('logs.countFiltered', { matched: info.matched, total: info.total })
              : t('logs.count', { count: info.total })
            : ''}
        </span>
        <Select
          className="log-profile"
          aria-label={t('logs.format')}
          value={chosen ?? ''}
          options={profileOptions}
          onChange={(value) => useLogView.getState().setProfile(profileKey, value || null)}
        />
        <button
          type="button"
          className={`icon-btn small${follow ? ' active' : ''}`}
          aria-pressed={follow}
          aria-label={t(follow ? 'logs.follow' : 'logs.paused')}
          data-tip={t(follow ? 'logs.follow' : 'logs.paused')}
          onClick={() => setFollow(!follow)}
        >
          <ArrowDownToLine size={14} />
        </button>
        {loginu && (
          <button
            type="button"
            className="btn small"
            data-tip={t('logs.openInLoginuTip')}
            onClick={() => void openInLoginu()}
          >
            <ExternalLink size={13} aria-hidden />
            {t('logs.openInLoginu')}
          </button>
        )}
      </div>
      {error != null && (
        <p className="output-notice error" role="alert">
          {describeError(error, t)}
        </p>
      )}
      <div className="log-view-body">
        {info && info.matched === 0 && info.total > 0 && (
          <p className="output-notice">{t('logs.noMatch')}</p>
        )}
        <LogTable
          id={id}
          matched={info?.matched ?? 0}
          generation={generation}
          follow={follow}
          onFollowChange={setFollow}
          actions={actions}
          invalidateRef={invalidateRef}
          label={t('logs.events')}
        />
      </div>
    </div>
  );
}
