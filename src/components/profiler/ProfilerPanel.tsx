// Profiler panel (ADR 0012): the .NET process followed, and three views.
// - Counters: live cards (CPU, memory, GC, exceptions, thread pool, contention), sparklines of
//   the last minutes, the trend of the GC heap (a leak shows as a steady climb).
// - CPU: a recording, then its flame graph and call tree (the Bestiaire kit's components) and
//   the hot spots of the application.
// - Memory: GC heap snapshots; one shows its heaviest types, two their comparison with the
//   suspects of a leak.
// CPU and memory results can be sent to the AI chat, which finds the code and proposes the fix.
// Loaded with `React.lazy` (dock/panels.tsx), its heavy parts only when shown.
// The flame graph is imported from its own files, not the package's index: the index is shared
// with the logs (start-up chunk) and would pull the flame graph into it.
import {
  CallTree,
  FlameGraph,
  type FlameLabels,
} from '../../../vendor/bestiaire/packages/log-render/src/FlameGraph';
import { flameFromSamples } from '../../../vendor/bestiaire/packages/log-render/src/flame';
import {
  Activity,
  Camera,
  Circle,
  CirclePlay,
  Cpu,
  Gauge,
  Globe,
  MemoryStick,
  RefreshCw,
  Sparkles,
  Square,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { Fragment, memo, useEffect, useMemo, useState } from 'react';
import { describeError, useLocale, useT } from '../../i18n';
import {
  compareSnapshots,
  byNewest,
  counterFormat,
  describeProcess,
  flameSamples,
  formatBytes,
  formatCounter,
  formatMetric,
  hotspots,
  isApplicationFrame,
  keyCounters,
  leakSuspects,
  METER_SUGGESTIONS,
  metricSeries,
  metricTags,
  sparkline,
  startedText,
  trendPerMinute,
  type KeyCounter,
} from '../../lib/profiler';
import type { CounterSeries, DiagUnsupported, GpuSample, HeapSnapshot } from '../../lib/types';
import { useAiSettings } from '../../store/aiSettings';
import { onProfiledRun, takeProfiledRun } from '../../lib/profilerQueue';
import { useProfiler, type ProfilerView } from '../../store/profiler';
import { useDebug, useDebugSession } from '../../store/debug';
import { useWorkspace } from '../../store/workspace';
import { useNow } from '../../hooks/useNow';
import type { PanelProps } from '../dock/panels';
import { Combobox, Select, type SelectItem } from '../Select';
import { RequestsView } from './RequestsView';
import { Empty, Segmented, Spinner } from '../ui';
import '../../../vendor/bestiaire/packages/log-render/src/flame.css';
import '../../styles/profiler.css';

/**
 * When the process followed started, "how long ago" kept up to date (`useNow` ticks only as
 * often as the text changes). React tip: the clock is in this small component, so each tick
 * re-renders a `<span>`, not the panel and its charts.
 */
const StartedFact = memo(function StartedFact({
  started,
  locale,
}: {
  started: number;
  locale: string;
}) {
  const t = useT();
  const now = useNow(started);
  const { time, ago } = startedText(started, locale, now);
  return <span className="profiler-fact">{t('profiler.started', { time, ago })}</span>;
});

export default function ProfilerPanel(_: PanelProps) {
  const t = useT();
  const view = useProfiler((s) => s.view);
  const processes = useProfiler((s) => s.processes);
  const unsupported = useProfiler((s) => s.unsupported);
  const traced = useProfiler((s) => s.requests?.source === 'traced');
  const loading = useProfiler((s) => s.loading);
  const error = useProfiler((s) => s.error);
  const pid = useProfiler((s) => s.pid);
  const waitingRun = useProfiler((s) => s.waitingRun);
  const jsRecording = useProfiler((s) => s.jsRecording);
  const profile = useProfiler((s) => s.profile);
  const jsTarget = useJsTarget();
  const canRun = useWorkspace(
    (s) => !!s.tabs.find((tab) => tab.id === s.activeId)?.workspace?.solution.nodes.length,
  );
  const showTools = useProfiler((s) => s.showTools);
  const locale = useLocale();
  // Programs of the active tab being debugged: named so in the list.
  const debuggedKey = useDebug((s) =>
    (s.tabs[useWorkspace.getState().activeId]?.sessions ?? [])
      .map((x) => x.pid)
      .filter((x) => x !== null)
      .join(','),
  );
  const debugged = debuggedKey ? debuggedKey.split(',').map(Number) : [];
  const store = useProfiler.getState();
  const runAndProfile = () => void store.profileRun(useWorkspace.getState().activeId);

  // React tip: an effect without dependencies runs once when the panel first appears.
  useEffect(() => {
    if (useProfiler.getState().processes === null) void useProfiler.getState().loadProcesses();
  }, []);
  // "Run and profile" asked from the palette (lib/profilerQueue.ts), now or while shown.
  useEffect(() => {
    const consume = () => {
      const tabId = takeProfiledRun();
      if (tabId) void useProfiler.getState().profileRun(tabId);
    };
    consume();
    return onProfiledRun(consume);
  }, []);

  const runButton = (
    <button
      type="button"
      className="btn small"
      disabled={!canRun || waitingRun !== null}
      data-tip={t('profiler.runAndProfileTip')}
      onClick={runAndProfile}
    >
      <CirclePlay size={14} aria-hidden />
      {t('profiler.runAndProfile')}
    </button>
  );

  // Applications first; the tools (MSBuild nodes, compiler server, language servers, Baku's
  // hosts) on demand, each named by what it is.
  const described = (processes ?? []).map((p) => ({ process: p, about: describeProcess(p) }));
  const apps = described
    .filter((d) => !d.about.tool)
    .sort((a, b) => byNewest(a.process, b.process));
  const tools = described.filter((d) => d.about.tool);
  const optionOf = ({ process, about }: (typeof described)[number]): SelectItem<string> => ({
    value: String(process.pid),
    label: about.label,
    hint: [
      about.tool
        ? t(`profiler.roles.${about.role}`)
        : debugged.includes(process.pid)
          ? t('profiler.roles.debugged')
          : '',
      process.memory !== undefined ? formatBytes(process.memory, locale) : '',
      process.started !== undefined ? startedText(process.started, locale).time : '',
      `pid ${process.pid}`,
    ]
      .filter(Boolean)
      .join(' · '),
  });
  const options: SelectItem<string>[] = apps.map(optionOf);
  const shownTools = showTools ? tools : tools.filter((d) => d.process.pid === pid);
  if (shownTools.length)
    options.push(
      ...(apps.length ? ['-' as const] : []),
      `#${t('profiler.tools')}`,
      ...shownTools.map(optionOf),
    );
  const selected = described.find((d) => d.process.pid === pid);
  // The .NET processes seen but not profilable: listed, greyed, with why (ADR 0012).
  if (unsupported.length)
    options.push(
      '-',
      `#${t('profiler.unsupported.group')}`,
      ...unsupported.map((p) => ({
        value: `unsupported:${p.pid}`,
        label: p.name,
        hint: `${t(`profiler.unsupported.reasons.${p.reason}`)} · pid ${p.pid}`,
        disabled: true,
      })),
    );
  return (
    <div className="profiler">
      <div className="profiler-toolbar" role="toolbar" aria-label={t('profiler.title')}>
        <Select
          className="profiler-process"
          aria-label={t('profiler.process')}
          placeholder={t('profiler.chooseProcess')}
          value={pid === null ? '' : String(pid)}
          options={options}
          onChange={(value) => void store.select(value ? Number(value) : null)}
        />
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('profiler.refresh')}
          data-tip={t('profiler.refresh')}
          onClick={() => void store.loadProcesses()}
        >
          {loading ? <Spinner size={13} /> : <RefreshCw size={14} />}
        </button>
        {tools.length > 0 && (
          <button
            type="button"
            className={`icon-btn small${showTools ? ' active' : ''}`}
            aria-pressed={showTools}
            aria-label={t('profiler.showTools', { count: tools.length })}
            data-tip={t('profiler.showTools', { count: tools.length })}
            onClick={() => store.setShowTools(!showTools)}
          >
            <Wrench size={14} />
          </button>
        )}
        {pid !== null && (
          <button
            type="button"
            className="icon-btn small danger"
            aria-label={t('profiler.stop.button')}
            data-tip={t('profiler.stop.button')}
            onClick={() => void store.stopProcess(useWorkspace.getState().activeId)}
          >
            <Square size={13} />
          </button>
        )}
        {waitingRun !== null ? (
          <span className="profiler-waiting" role="status">
            <Spinner size={13} /> {t('profiler.waitingRun', { name: waitingRun })}
            <button type="button" className="link-btn" onClick={() => store.cancelRun()}>
              {t('profiler.cancelRun')}
            </button>
          </span>
        ) : (
          pid === null && canRun && runButton
        )}
        <span className="grow" />
        <Segmented<ProfilerView>
          value={view}
          aria-label={t('profiler.view')}
          onChange={(v) => store.setView(v)}
          options={[
            {
              value: 'counters',
              label: (
                <>
                  <Gauge size={13} aria-hidden /> {t('profiler.views.counters')}
                </>
              ),
            },
            {
              value: 'cpu',
              label: (
                <>
                  <Cpu size={13} aria-hidden /> {t('profiler.views.cpu')}
                </>
              ),
            },
            {
              value: 'memory',
              label: (
                <>
                  <MemoryStick size={13} aria-hidden /> {t('profiler.views.memory')}
                </>
              ),
            },
            {
              value: 'requests',
              label: (
                <>
                  <Globe size={13} aria-hidden /> {t('profiler.views.requests')}
                </>
              ),
            },
          ]}
        />
      </div>
      {selected && (
        <div className="profiler-process-info">
          <span className="profiler-role">
            {selected.about.tool
              ? t(`profiler.roles.${selected.about.role}`)
              : debugged.includes(selected.process.pid)
                ? t('profiler.roles.debugged')
                : t('profiler.roles.app')}
          </span>
          {selected.process.started !== undefined && (
            <StartedFact
              key={selected.process.pid}
              started={selected.process.started}
              locale={locale}
            />
          )}
          {selected.process.memory !== undefined && (
            <span className="profiler-fact">
              {t('profiler.memoryOf', { size: formatBytes(selected.process.memory, locale) })}
            </span>
          )}
          <code title={selected.process.commandLine}>{selected.process.commandLine}</code>
        </div>
      )}
      {error != null ? (
        <p className="profiler-error" role="alert">
          {describeError(error, t)}
        </p>
      ) : (jsTarget || jsRecording || profile) && (pid === null || view === 'cpu') ? (
        // A JavaScript session to profile (js-debug), or its profile: the CPU view, without a
        // .NET process chosen.
        <CpuView />
      ) : view === 'requests' && (pid === null || traced) ? (
        // Without a process: a run traced by OpenTelemetry (.NET Framework), or its requests.
        <RequestsView canRun={canRun} />
      ) : processes !== null && !processes.length ? (
        <Empty icon={<Activity size={28} />} title={t('profiler.noProcess')}>
          <p className="faint">{t('profiler.noProcessHint')}</p>
          {canRun && waitingRun === null && runButton}
          <UnsupportedList processes={unsupported} />
        </Empty>
      ) : pid === null ? (
        <Empty icon={<Activity size={28} />} title={t('profiler.chooseProcess')}>
          <p className="faint">{t('profiler.chooseHint')}</p>
          <UnsupportedList processes={unsupported} />
        </Empty>
      ) : view === 'counters' ? (
        <CountersView />
      ) : view === 'cpu' ? (
        <CpuView />
      ) : view === 'requests' ? (
        <RequestsView canRun={canRun} />
      ) : (
        <MemoryView />
      )}
    </div>
  );
}

/* ── Counters ───────────────────────────────────────────────────────────── */

function CountersView() {
  const t = useT();
  const read = useProfiler((s) => s.counters?.read ?? null);
  const gpu = useProfiler((s) => s.gpu);
  if (!read)
    return (
      <div className="profiler-loading">
        <Spinner /> {t('profiler.attaching')}
      </div>
    );
  if (read.error)
    return (
      <p className="profiler-error" role="alert">
        {t(`profiler.errors.${known(read.error.code)}`, { subject: read.error.subject ?? '' })}
      </p>
    );
  const cards = keyCounters(read.series);
  return (
    <div className="profiler-cards">
      {read.ended && <p className="faint profiler-ended">{t('profiler.ended')}</p>}
      {cards.map((series, index) => (
        <Fragment key={series.name}>
          <CounterCard series={series} />
          {/* The GPU next to the CPU. */}
          {index === 0 && gpu && <GpuCard last={gpu.last} points={gpu.points} />}
        </Fragment>
      ))}
      <MetricsSection series={metricSeries(read.series)} />
    </div>
  );
}

/** The `System.Diagnostics.Metrics` meters followed, the field to add one, a card per series. */
function MetricsSection({ series }: { series: CounterSeries[] }) {
  const t = useT();
  const meters = useProfiler((s) => s.meters);
  const [draft, setDraft] = useState('');
  const add = (name: string) => {
    if (!name.trim()) return;
    setDraft('');
    void useProfiler.getState().setMeters([...meters, name]);
  };
  return (
    <section className="profiler-metrics" aria-label={t('profiler.metrics.title')}>
      <div className="profiler-metrics-head">
        <span className="profiler-card-title">{t('profiler.metrics.title')}</span>
        {meters.map((meter) => (
          <span key={meter} className="profiler-chip">
            {meter}
            <button
              type="button"
              className="icon-btn tiny"
              aria-label={t('profiler.metrics.remove', { name: meter })}
              data-tip={t('profiler.metrics.remove', { name: meter })}
              onClick={() =>
                void useProfiler.getState().setMeters(meters.filter((m) => m !== meter))
              }
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <Combobox
          className="profiler-meter-input"
          aria-label={t('profiler.metrics.add')}
          placeholder={t('profiler.metrics.add')}
          value={draft}
          onChange={setDraft}
          onPick={add}
          suggestions={METER_SUGGESTIONS.filter((m) => !meters.includes(m))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add(draft);
          }}
        />
      </div>
      {meters.length === 0 ? (
        <p className="faint">{t('profiler.metrics.hint')}</p>
      ) : series.length === 0 ? (
        <p className="faint">{t('profiler.metrics.waiting')}</p>
      ) : (
        <div className="profiler-cards profiler-metric-cards">
          {series.map((s) => (
            <MetricCard key={`${s.provider}/${s.name}[${s.tags ?? ''}]`} series={s} />
          ))}
        </div>
      )}
    </section>
  );
}

/** The GPU's load: the process's own (Windows) or the whole GPU's, with its memory if known. */
const GpuCard = memo(function GpuCard({
  last,
  points,
}: {
  last: GpuSample;
  points: [number, number][];
}) {
  const t = useT();
  const locale = useLocale();
  const title = t(last.perProcess ? 'profiler.gpu.process' : 'profiler.gpu.device');
  return (
    <section
      className="profiler-card"
      aria-label={title}
      data-tip={t(`profiler.gpu.sources.${last.source}`)}
    >
      <span className="profiler-card-title">{title}</span>
      <span className="profiler-card-value">
        {last.percent.toLocaleString(locale, { maximumFractionDigits: 1 })} %
      </span>
      {last.memoryMb !== undefined && (
        <span className="profiler-metric-tags">
          {t('profiler.gpu.memory', {
            value: last.memoryMb.toLocaleString(locale, { maximumFractionDigits: 0 }),
          })}
        </span>
      )}
      <svg className="profiler-spark" viewBox="0 0 160 34" preserveAspectRatio="none" aria-hidden>
        <path d={sparkline(points.slice(-120), 160, 34)} className="percent" />
      </svg>
    </section>
  );
});

const MetricCard = memo(function MetricCard({ series }: { series: CounterSeries }) {
  const t = useT();
  const locale = useLocale();
  const last = series.points.at(-1)?.[1] ?? 0;
  const tags = metricTags(series.tags);
  return (
    <section
      className="profiler-card"
      aria-label={`${series.name} ${tags}`}
      title={series.tags || undefined}
    >
      <span className="profiler-card-title ellipsis">{series.name}</span>
      <span className="profiler-card-value">{formatMetric(series, last, locale)}</span>
      <span className="profiler-metric-tags ellipsis">
        {tags}
        {series.kind === 'Histogram' && (
          <span className="faint"> · {t('profiler.metrics.p95')}</span>
        )}
      </span>
      <svg className="profiler-spark" viewBox="0 0 160 34" preserveAspectRatio="none" aria-hidden>
        <path d={sparkline(series.points.slice(-120), 160, 34)} className="count" />
      </svg>
    </section>
  );
});

const KNOWN_ERRORS = [
  'processNotFound',
  'attachFailed',
  'unsupportedRuntime',
  'gcdumpFailed',
  'counterSessionBusy',
] as const;
const known = (code: string) =>
  (KNOWN_ERRORS as readonly string[]).includes(code)
    ? (code as (typeof KNOWN_ERRORS)[number])
    : 'other';

// React tip: `memo` re-renders a card only when its series changes (once a second).
const CounterCard = memo(function CounterCard({ series }: { series: CounterSeries }) {
  const t = useT();
  const locale = useLocale();
  const last = series.points.at(-1)?.[1] ?? 0;
  const trend =
    series.name === 'gc-heap-size' || series.name === 'working-set'
      ? trendPerMinute(series.points)
      : 0;
  const climbing = trend > 1;
  const path = sparkline(series.points.slice(-120), 160, 34);
  return (
    <section
      className={`profiler-card${climbing ? ' warn' : ''}`}
      aria-label={t(`profiler.counters.${series.name as KeyCounter}`)}
    >
      <span className="profiler-card-title">
        {t(`profiler.counters.${series.name as KeyCounter}`)}
      </span>
      <span className="profiler-card-value">{formatCounter(series.name, last, locale)}</span>
      <svg className="profiler-spark" viewBox="0 0 160 34" preserveAspectRatio="none" aria-hidden>
        <path d={path} className={counterFormat(series.name)} />
      </svg>
      {climbing && (
        <span className="profiler-trend" data-tip={t('profiler.climbingTip')}>
          <TrendingUp size={12} aria-hidden /> {t('profiler.climbing', { value: trend.toFixed(1) })}
        </span>
      )}
    </section>
  );
});

/* ── CPU ────────────────────────────────────────────────────────────────── */

function useFlameLabels(): FlameLabels {
  const t = useT();
  return useMemo(
    () => ({
      all: t('profiler.flame.all'),
      total: t('profiler.flame.total'),
      self: t('profiler.flame.self'),
      calls: t('profiler.flame.calls'),
      samples: t('profiler.flame.samples'),
      errors: t('profiler.flame.errors'),
      name: t('profiler.flame.name'),
      expand: t('profiler.flame.expand'),
      collapse: t('profiler.flame.collapse'),
    }),
    [t],
  );
}

/** The focused JavaScript debug session of the active tab (Node, a page), to profile it. */
function useJsTarget(): { id: string; name: string } | null {
  const tabId = useWorkspace((s) => s.activeId);
  const session = useDebugSession(tabId);
  return useMemo(
    () =>
      session && session.started && session.type !== 'dotnet' && session.status !== 'stopping'
        ? { id: session.id, name: session.name }
        : null,
    [session],
  );
}

function CpuView() {
  const t = useT();
  const locale = useLocale();
  const cpu = useProfiler((s) => s.cpu);
  const pid = useProfiler((s) => s.pid);
  const jsRecording = useProfiler((s) => s.jsRecording);
  const jsTarget = useJsTarget();
  // The session ended while recording (the program stopped): no profile to read any more.
  useEffect(() => {
    if (jsRecording && !jsRecording.stopping && jsTarget?.id !== jsRecording.sessionId)
      useProfiler.setState({ jsRecording: null });
  }, [jsRecording, jsTarget]);
  // React tip: time is read in the interval, not during render (rendering stays pure).
  const [elapsed, setElapsed] = useState(0);
  const recordingSince = jsRecording?.started;
  useEffect(() => {
    if (recordingSince === undefined) return;
    const timer = setInterval(
      () => setElapsed(Math.round((Date.now() - recordingSince) / 1000)),
      1000,
    );
    return () => {
      clearInterval(timer);
      setElapsed(0);
    };
  }, [recordingSince]);
  const profile = useProfiler((s) => s.profile);
  const tabId = useWorkspace((s) => s.activeId);
  const aiEnabled = useAiSettings((s) => s.enabled);
  const store = useProfiler.getState();
  const labels = useFlameLabels();
  const [focus, setFocus] = useState('');
  const [mode, setMode] = useState<'flame' | 'tree' | 'hotspots'>('flame');
  const root = useMemo(() => (profile ? flameFromSamples(flameSamples(profile)) : null), [profile]);
  const spots = useMemo(() => (profile ? hotspots(profile, 30) : []), [profile]);
  const ms = (value: number) => `${value.toLocaleString(locale, { maximumFractionDigits: 0 })} ms`;
  return (
    <div className="profiler-cpu">
      <div className="profiler-actions">
        {cpu ? (
          <button
            type="button"
            className="btn small danger"
            disabled={cpu.stopping}
            onClick={() => void store.stopCpu()}
          >
            {cpu.stopping ? <Spinner size={12} /> : <Square size={12} aria-hidden />}{' '}
            {t('profiler.cpu.stop')}
          </button>
        ) : jsRecording ? (
          <button
            type="button"
            className="btn small danger"
            disabled={jsRecording.stopping}
            onClick={() => void store.stopJsProfile()}
          >
            {jsRecording.stopping ? <Spinner size={12} /> : <Square size={12} aria-hidden />}{' '}
            {t('profiler.cpu.stop')}
          </button>
        ) : (
          <>
            {pid !== null && (
              <button
                type="button"
                className="btn small primary"
                onClick={() => void store.startCpu()}
              >
                <Circle size={12} aria-hidden /> {t('profiler.cpu.record')}
              </button>
            )}
            {jsTarget && (
              <button
                type="button"
                className={`btn small${pid === null ? ' primary' : ''}`}
                data-tip={t('profiler.cpu.recordJsTip')}
                onClick={() => void store.startJsProfile(jsTarget.id, jsTarget.name)}
              >
                <Circle size={12} aria-hidden />{' '}
                {t('profiler.cpu.recordJs', { name: jsTarget.name })}
              </button>
            )}
          </>
        )}
        {jsRecording && (
          <span className="profiler-recording" role="status">
            <span className="profiler-dot" aria-hidden />
            {t('profiler.cpu.recordingJs', {
              name: jsRecording.name,
              seconds: elapsed,
            })}
          </span>
        )}
        {cpu && (
          <span className="profiler-recording" role="status">
            <span className="profiler-dot" aria-hidden />
            {t('profiler.cpu.recording', {
              seconds: Math.round(cpu.status?.seconds ?? 0),
              samples: cpu.status?.samples ?? 0,
            })}
          </span>
        )}
        {profile && !cpu && !jsRecording && (
          <>
            <span className="faint">
              {t('profiler.cpu.summary', {
                seconds: Math.round(profile.seconds),
                samples: profile.samples,
              })}
            </span>
            <span className="grow" />
            <Segmented<'flame' | 'tree' | 'hotspots'>
              value={mode}
              aria-label={t('profiler.cpu.mode')}
              onChange={setMode}
              options={[
                { value: 'flame', label: t('profiler.cpu.modes.flame') },
                { value: 'tree', label: t('profiler.cpu.modes.tree') },
                { value: 'hotspots', label: t('profiler.cpu.modes.hotspots') },
              ]}
            />
            <button
              type="button"
              className="btn small"
              disabled={!aiEnabled}
              data-tip={aiEnabled ? t('profiler.aiTip') : t('profiler.aiOff')}
              onClick={() => void store.analyse(tabId, 'cpu')}
            >
              <Sparkles size={13} aria-hidden /> {t('profiler.analyse')}
            </button>
          </>
        )}
      </div>
      {!profile && !cpu && <p className="faint profiler-hint">{t('profiler.cpu.hint')}</p>}
      {root && !cpu && (
        <div className="profiler-result">
          {mode === 'flame' ? (
            <FlameGraph
              root={root}
              focus={focus}
              onFocus={setFocus}
              search=""
              color="service"
              format={ms}
              centiles={false}
              labels={labels}
              locale={locale}
            />
          ) : mode === 'tree' ? (
            <CallTree
              root={root}
              spans={false}
              search=""
              format={ms}
              onFocus={setFocus}
              labels={labels}
              locale={locale}
              className="profiler-table"
            />
          ) : (
            <table className="profiler-table">
              <thead>
                <tr>
                  <th>{t('profiler.flame.name')}</th>
                  <th className="num">{t('profiler.flame.self')}</th>
                  <th className="num">{t('profiler.flame.total')}</th>
                </tr>
              </thead>
              <tbody>
                {spots.map((s) => (
                  <tr key={s.name} className={isApplicationFrame(s.name) ? 'app' : ''}>
                    <td className="mono ellipsis" title={s.name}>
                      {s.name}
                    </td>
                    <td className="num">{(s.selfShare * 100).toFixed(1)} %</td>
                    <td className="num">{(s.totalShare * 100).toFixed(1)} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Memory ─────────────────────────────────────────────────────────────── */

function MemoryView() {
  const t = useT();
  const locale = useLocale();
  const pid = useProfiler((s) => s.pid);
  const all = useProfiler((s) => s.snapshots);
  const chosen = useProfiler((s) => s.chosen);
  const snapshotting = useProfiler((s) => s.snapshotting);
  const tabId = useWorkspace((s) => s.activeId);
  const aiEnabled = useAiSettings((s) => s.enabled);
  const store = useProfiler.getState();
  const snapshots = all.filter((s) => s.pid === pid);
  const picked = snapshots
    .filter((s) => chosen.includes(s.path))
    .sort((a, b) => Date.parse(a.timeUtc) - Date.parse(b.timeUtc));
  const time = (s: HeapSnapshot) => new Date(s.timeUtc).toLocaleTimeString(locale);
  return (
    <div className="profiler-memory">
      <div className="profiler-actions">
        <button
          type="button"
          className="btn small primary"
          disabled={snapshotting}
          onClick={() => void store.takeSnapshot()}
        >
          {snapshotting ? <Spinner size={12} /> : <Camera size={13} aria-hidden />}{' '}
          {t('profiler.memory.take')}
        </button>
        <div
          className="profiler-snapshots"
          role="group"
          aria-label={t('profiler.memory.snapshots')}
        >
          {snapshots.map((s, i) => (
            <button
              key={s.path}
              type="button"
              className={`profiler-snapshot${chosen.includes(s.path) ? ' active' : ''}`}
              aria-pressed={chosen.includes(s.path)}
              onClick={() => store.choose(s.path)}
            >
              #{i + 1} · {time(s)} · {formatBytes(s.totalBytes, locale)}
            </button>
          ))}
        </div>
        {picked.length === 2 && (
          <>
            <span className="grow" />
            <button
              type="button"
              className="btn small"
              disabled={!aiEnabled}
              data-tip={aiEnabled ? t('profiler.aiTip') : t('profiler.aiOff')}
              onClick={() => void store.analyse(tabId, 'memory')}
            >
              <Sparkles size={13} aria-hidden /> {t('profiler.analyse')}
            </button>
          </>
        )}
      </div>
      {!snapshots.length && <p className="faint profiler-hint">{t('profiler.memory.hint')}</p>}
      {picked.length === 1 && <SnapshotTypes snapshot={picked[0]} />}
      {picked.length === 2 && <Comparison before={picked[0]} after={picked[1]} />}
    </div>
  );
}

function SnapshotTypes({ snapshot }: { snapshot: HeapSnapshot }) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="profiler-result">
      <p className="faint">
        {t('profiler.memory.single', {
          size: formatBytes(snapshot.totalBytes, locale),
          objects: snapshot.objects.toLocaleString(locale),
        })}
        {snapshot.sampled ? ` ${t('profiler.memory.sampled')}` : ''}
      </p>
      <table className="profiler-table">
        <thead>
          <tr>
            <th>{t('profiler.memory.type')}</th>
            <th className="num">{t('profiler.memory.count')}</th>
            <th className="num">{t('profiler.memory.size')}</th>
          </tr>
        </thead>
        <tbody>
          {snapshot.types.slice(0, 100).map((type) => (
            <tr key={`${type.module}\n${type.type}`}>
              <td className="mono ellipsis" title={`${type.type} (${type.module})`}>
                {type.type}
              </td>
              <td className="num">{type.count.toLocaleString(locale)}</td>
              <td className="num">{formatBytes(type.bytes, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Comparison({ before, after }: { before: HeapSnapshot; after: HeapSnapshot }) {
  const t = useT();
  const locale = useLocale();
  const growth = useMemo(() => compareSnapshots(before, after), [before, after]);
  const suspects = useMemo(() => new Set(leakSuspects(growth).map((s) => s.type)), [growth]);
  const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString(locale)}`;
  const seconds = Math.round((Date.parse(after.timeUtc) - Date.parse(before.timeUtc)) / 1000);
  return (
    <div className="profiler-result">
      <p className={suspects.size ? 'profiler-suspects' : 'faint'}>
        {t('profiler.memory.compared', {
          seconds,
          before: formatBytes(before.totalBytes, locale),
          after: formatBytes(after.totalBytes, locale),
        })}{' '}
        {suspects.size
          ? t('profiler.memory.suspects', { types: [...suspects].join(', ') })
          : t('profiler.memory.noSuspect')}
      </p>
      <table className="profiler-table">
        <thead>
          <tr>
            <th>{t('profiler.memory.type')}</th>
            <th className="num">{t('profiler.memory.countDelta')}</th>
            <th className="num">{t('profiler.memory.sizeDelta')}</th>
            <th className="num">{t('profiler.memory.size')}</th>
          </tr>
        </thead>
        <tbody>
          {growth.slice(0, 100).map((row) => (
            <tr
              key={`${row.module}\n${row.type}`}
              className={suspects.has(row.type) ? 'suspect' : ''}
            >
              <td className="mono ellipsis" title={`${row.type} (${row.module})`}>
                {row.type}
              </td>
              <td className={`num ${row.countDelta > 0 ? 'up' : 'down'}`}>
                {signed(row.countDelta)}
              </td>
              <td className={`num ${row.bytesDelta > 0 ? 'up' : 'down'}`}>
                {row.bytesDelta > 0 ? '+' : ''}
                {formatBytes(row.bytesDelta, locale)}
              </td>
              <td className="num">{formatBytes(row.bytesAfter, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The .NET processes the profiler sees but cannot follow, each with why and what to do
 * (React tip: a component returning `null` renders nothing, so callers need no condition).
 */
function UnsupportedList({ processes }: { processes: DiagUnsupported[] }) {
  const t = useT();
  if (!processes.length) return null;
  return (
    <section className="profiler-unsupported" aria-label={t('profiler.unsupported.title')}>
      <h4>{t('profiler.unsupported.title')}</h4>
      <ul>
        {processes.map((p) => (
          <li key={p.pid} title={p.commandLine}>
            <span className="profiler-unsupported-name">
              {p.name} <span className="faint">pid {p.pid}</span>
            </span>
            <span className="faint">
              {t(`profiler.unsupported.explain.${p.reason}`, { detail: p.detail ?? '' })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
