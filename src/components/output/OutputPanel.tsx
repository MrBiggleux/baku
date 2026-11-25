// Output panel (issue #21): the output channels of the active main tab (one per task, one for
// the builds), rendered by `<LogLines>` of the Bestiaire kit (`@bestiaire/log-render`):
// virtualised lines, ANSI colours from the theme (`--ansi-*`), level tones, clickable
// `file:line[:col]` locations. Filter by level and text, pause the auto-scroll, clear, copy,
// save. "Structured view" (issue #57, per channel): the lines read as logs by the kit's log
// engine (components/logs/, lazy).
import { LogLines, type PathLocation } from '@bestiaire/log-render';
import {
  ArrowDownToLine,
  Bug,
  Copy,
  Download,
  Eraser,
  Hammer,
  ListTodo,
  Play,
  RotateCw,
  ScrollText,
  Sparkles,
  Square,
  TableProperties,
  X,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useMemo, useState, type UIEvent } from 'react';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { toWorkspacePath } from '../../lib/diagnostics';
import { openLocation } from '../../lib/navigation';
import type { AttachedFolder, OutputEntry } from '../../lib/types';
import {
  isActive,
  MAX_LINES,
  useOutput,
  useTabOutput,
  type OutputChannel,
} from '../../store/output';
import { findTextLinks, onTextLinkClick, useTextLinks } from '../../plugins/textLinks';
import { useAiSettings } from '../../store/aiSettings';
import { useLogView } from '../../store/logView';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { Empty } from '../ui';
import { StatusText } from './StatusText';
import '../../../vendor/bestiaire/packages/log-render/src/log-render.css';
import '../../styles/output.css';

// Structured log view (issue #57): its own chunk, loaded with the first structured channel.
const LogView = lazy(() => import('../logs/LogView'));

type LevelFilter = 'all' | 'warn' | 'error';

const SEVERE: Record<LevelFilter, Set<string> | null> = {
  all: null,
  warn: new Set(['WARN', 'ERROR', 'FATAL']),
  error: new Set(['ERROR', 'FATAL']),
};

/** Lines of a channel kept by the filters (the same array when nothing is filtered). */
function filterLines(lines: readonly OutputEntry[], level: LevelFilter, text: string) {
  const levels = SEVERE[level];
  const query = text.trim().toLowerCase();
  if (!levels && !query) return lines;
  return lines.filter(
    (line) =>
      (!levels || (line.level !== undefined && levels.has(line.level))) &&
      (!query || line.text.toLowerCase().includes(query)),
  );
}

export function OutputPanel() {
  const t = useT();
  const tab = useActiveTab();
  // React tip: a narrow selector: this tab's channels only.
  const { channels, active } = useTabOutput(tab.id);
  const channel = channels.find((c) => c.key === active) ?? channels.at(-1);
  if (!channel)
    return (
      <Empty icon={<ScrollText size={28} />} title={t('output.empty')}>
        <p className="faint">{t('output.emptyHint')}</p>
      </Empty>
    );
  // React tip: `key` resets the filters and the scrolling when another channel is shown.
  return (
    <ChannelView
      key={`${tab.id}\n${channel.key}`}
      channel={channel}
      channels={channels}
      root={tab.workspace?.root ?? ''}
      attached={tab.workspace?.attached ?? NO_FOLDERS}
    />
  );
}

/** "Explain with AI": the chat comes with its lazy chunk (never on the start-up path). */
async function explain(tabId: string, key: string) {
  const { explainOutput } = await import('../ai/aiEntry');
  await explainOutput(tabId, key);
}

interface ChannelViewProps {
  channel: OutputChannel;
  channels: readonly OutputChannel[];
  root: string;
  /** Attached folders of the workspace (issue #38): their files open too. */
  attached: readonly AttachedFolder[];
}

/** Stable empty list (React tip: a new `[]` at each render would change the props). */
const NO_FOLDERS: readonly AttachedFolder[] = [];

function ChannelView({ channel, channels, root, attached }: ChannelViewProps) {
  const t = useT();
  const [level, setLevel] = useState<LevelFilter>('all');
  const [query, setQuery] = useState('');
  const [follow, setFollow] = useState(true);
  const { tabId, key } = channel;
  const running = isActive(channel.status);
  const output = useOutput.getState();
  const structured = useLogView((s) => !!s.structured[key]);
  const aiEnabled = useAiSettings((s) => s.enabled);
  const failed = channel.status === 'failed';

  // React tip: `useMemo` filters again only when the lines or the filters change.
  const rows = useMemo(
    () => filterLines(channel.lines, level, query),
    [channel.lines, level, query],
  );

  // Stable function (same identity between renders): the memoised rows of <LogLines> are not
  // re-rendered for nothing.
  const onPathClick = useCallback(
    (location: PathLocation) => {
      const path = toWorkspacePath(root, channel.cwd, location.path, attached);
      if (!path) notify.info(t('output.outside', { path: location.path }));
      else openLocation(tabId, path, location.line, location.column ?? 1);
    },
    [root, attached, channel.cwd, tabId, t],
  );

  // Issue keys and references of the plugins (#74): a new function once matches are confirmed,
  // so that the visible rows link them.
  const linkRevision = useTextLinks((s) => s.revision);
  const findLinks = useCallback((text: string) => findTextLinks(text), [linkRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  // The user scrolls up: the end is no longer followed; back at the bottom, it is again.
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    if (!el.classList.contains('log-lines')) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    if (atBottom !== follow) setFollow(atBottom);
  };

  const text = () => channel.lines.map((line) => line.text).join('\n');
  const copy = async () => {
    await navigator.clipboard.writeText(text());
    notify.flash(t('output.copied'));
  };
  const save = async () => {
    const name = `${channel.label.replace(/[\\/:*?"<>|]+/g, '-')}.log`;
    try {
      if (await backend.saveText(name, text())) notify.flash(t('output.exported'));
    } catch (error) {
      notify.error(t('output.export'), error);
    }
  };

  const options = channels.map((c) => ({
    value: c.key,
    label: c.label,
    icon:
      c.kind === 'build' ? (
        <Hammer size={13} />
      ) : c.kind === 'debug' ? (
        <Bug size={13} />
      ) : (
        <ListTodo size={13} />
      ),
    hint: c.status === 'failed' ? t('output.status.failedNoCode') : t(`output.status.${c.status}`),
  }));

  return (
    <div className="output-panel">
      <div className="output-toolbar">
        <Select
          className="output-channel"
          aria-label={t('output.channel')}
          value={key}
          options={options}
          onChange={(value) => output.activate(tabId, value)}
        />
        <StatusText channel={channel} />
        {running ? (
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('output.stop')}
            data-tip={t('output.stop')}
            onClick={() => output.stop(tabId, key)}
          >
            <Square size={13} />
          </button>
        ) : (
          channel.kind === 'task' && (
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('output.runAgain')}
              data-tip={t('output.runAgain')}
              onClick={() => void output.restart(tabId, key)}
            >
              <Play size={13} />
            </button>
          )
        )}
        {channel.kind === 'task' && running && (
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('output.restart')}
            data-tip={t('output.restart')}
            onClick={() => void output.restart(tabId, key)}
          >
            <RotateCw size={13} />
          </button>
        )}
        <span className="grow" />
        {aiEnabled && !running && channel.lines.length > 0 && (
          <button
            type="button"
            className={`btn small output-explain${failed ? ' failed' : ''}`}
            data-tip={t('ai.output.tip')}
            onClick={() => void explain(tabId, key)}
          >
            <Sparkles size={13} aria-hidden />
            {t(failed ? 'ai.output.buttonFailed' : 'ai.output.button')}
          </button>
        )}
        <button
          type="button"
          className={`btn small output-structured${structured ? ' active' : ''}`}
          aria-pressed={structured}
          data-tip={t(structured ? 'logs.textView' : 'logs.structuredTip')}
          onClick={() => useLogView.getState().setStructured(key, !structured)}
        >
          <TableProperties size={13} aria-hidden />
          {t('logs.structured')}
        </button>
        {!structured && (
          <>
            <Select<LevelFilter>
              className="output-level"
              aria-label={t('output.levels.all')}
              value={level}
              options={[
                { value: 'all', label: t('output.levels.all') },
                { value: 'warn', label: t('output.levels.warn') },
                { value: 'error', label: t('output.levels.error') },
              ]}
              onChange={setLevel}
            />
            <input
              className="input output-filter"
              type="search"
              placeholder={t('output.filter')}
              aria-label={t('output.filter')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              className={`icon-btn small${follow ? ' active' : ''}`}
              aria-pressed={follow}
              aria-label={t(follow ? 'output.follow' : 'output.paused')}
              data-tip={t(follow ? 'output.follow' : 'output.paused')}
              onClick={() => setFollow(!follow)}
            >
              <ArrowDownToLine size={14} />
            </button>
          </>
        )}
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('output.clear')}
          data-tip={t('output.clear')}
          onClick={() => output.clear(tabId, key)}
        >
          <Eraser size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('output.copy')}
          data-tip={t('output.copy')}
          disabled={!channel.lines.length}
          onClick={() => void copy()}
        >
          <Copy size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('output.export')}
          data-tip={t('output.export')}
          disabled={!channel.lines.length}
          onClick={() => void save()}
        >
          <Download size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('output.closeChannel')}
          data-tip={t('output.closeChannel')}
          onClick={() => output.close(tabId, key)}
        >
          <X size={14} />
        </button>
      </div>
      {channel.error != null && (
        <p className="output-notice error" role="alert">
          {describeError(channel.error, t)}
        </p>
      )}
      {channel.dropped > 0 && (
        <p className="output-notice">
          {t('output.dropped', { count: channel.dropped, limit: MAX_LINES })}
        </p>
      )}
      {structured ? (
        <div className="output-body structured">
          <Suspense fallback={null}>
            <LogView
              tabId={tabId}
              source={{ kind: 'channel', channel }}
              root={root}
              attached={attached}
            />
          </Suspense>
        </div>
      ) : (
        <div className="output-body" onScrollCapture={onScroll}>
          {rows.length === 0 && channel.lines.length > 0 ? (
            <p className="output-notice">{t('output.noMatch')}</p>
          ) : (
            <LogLines
              rows={rows}
              onPathClick={onPathClick}
              findLinks={findLinks}
              onLinkClick={onTextLinkClick}
              follow={follow}
              syntax={false}
              label={t('output.lines')}
            />
          )}
        </div>
      )}
    </div>
  );
}
