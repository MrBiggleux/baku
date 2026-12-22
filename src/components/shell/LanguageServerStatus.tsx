// Language server items of the status bar (issues #24–#27): download of a server on first use
// (cancellable), start, project loading and the server's own work (restore…), ready, or why it
// is not available (a click starts it again).
import { CircleAlert, Download, Loader2, Sparkles, X } from 'lucide-react';
import { memo } from 'react';
import { describeError, isEngineError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { LANGUAGES } from '../../editor/languages';
import { attachedFolderOf, sketchOfServerKey } from '../../lib/locations';
import type { LspLoadProblem } from '../../lib/types';
import { useLsp, type ServerStatus } from '../../store/lsp';
import { notify } from '../../store/toasts';

/** Name of the attached folder of a server key (`typescript@<id>`), or of its sketch. */
function folderOf(key: string) {
  const sketch = sketchOfServerKey(key);
  if (sketch !== null) return sketch.split('/').pop() || undefined;
  const id = key.split('@')[1];
  return id ? attachedFolderOf(`@${id}`)?.name : undefined;
}

/** `TypeScript`; `TypeScript (UI)` for the server of an attached folder. */
function withFolder(name: string, key: string) {
  const folder = folderOf(key);
  return folder ? `${name} (${folder})` : name;
}

/** Servers that are not a language of the editor (proper names, not translated). */
const SERVER_NAMES: Record<string, string> = { angular: 'Angular' };

const languageName = (key: string) => {
  const id = key.split('@')[0];
  return withFolder(LANGUAGES.find((l) => l.id === id)?.name ?? SERVER_NAMES[id] ?? id, key);
};
const percent = (part: number, total: number) =>
  total > 0 ? Math.min(100, Math.round((part * 100) / total)) : 0;

/** `Tests.csproj — The reference assemblies…`, one line per problem (the first ones). */
const MAX_LISTED = 8;
function problemLines(problems: LspLoadProblem[]) {
  const lines = problems
    .slice(0, MAX_LISTED)
    .map((p) => `${p.project.split(/[\\/]/).pop()} — ${p.message}`);
  if (problems.length > MAX_LISTED) lines.push('…');
  return lines.join('\n');
}

export function LanguageServerStatus({ tabId }: { tabId: string }) {
  // React tip: a narrow selector; the record of a tab is replaced only when one of its
  // servers changes, so other tabs' events do not re-render this one.
  const servers = useLsp((s) => s.tabs[tabId]);
  if (!servers) return null;
  return (
    <>
      {Object.entries(servers).map(([language, status]) => (
        <ServerItem key={language} tabId={tabId} language={language} status={status} />
      ))}
    </>
  );
}

const ServerItem = memo(function ServerItem({
  tabId,
  language,
  status,
}: {
  tabId: string;
  language: string;
  status: ServerStatus;
}) {
  const t = useT();
  const name = languageName(language);
  switch (status.state) {
    case 'stopped':
      return null;
    case 'downloading': {
      const download = status.download;
      const value = download ? percent(download.received, download.total) : 0;
      return (
        <span
          className="status-item"
          data-tip={t('editor.lsp.downloadingTip', { server: status.server })}
        >
          <Download size={13} />
          {download?.phase === 'unpack'
            ? t('editor.lsp.unpacking', { language: name })
            : t('editor.lsp.downloading', { language: name, percent: value })}
          <button
            type="button"
            className="status-button"
            aria-label={t('editor.lsp.cancelDownload')}
            data-tip={t('editor.lsp.cancelDownload')}
            onClick={() => void backend.lspCancelStart(tabId, language)}
          >
            <X size={12} />
          </button>
        </span>
      );
    }
    case 'failed':
    case 'restarting': {
      // Restricted mode: said once by its own item (TrustStatus), not once per language.
      if (isEngineError(status.error) && status.error.code === 'workspace-untrusted') return null;
      const failed = status.state === 'failed';
      const reason = status.error ? `\n${describeError(status.error, t)}` : '';
      return (
        <button
          type="button"
          className="status-item status-button warn"
          data-tip={
            (failed
              ? t('editor.lsp.failedTip', { language: name })
              : t('editor.lsp.restartingTip')) + reason
          }
          onClick={() => void backend.lspRestart(tabId, language)}
          disabled={!failed}
        >
          <CircleAlert size={13} />
          {failed
            ? t('editor.lsp.failed', { language: name })
            : t('editor.lsp.restarting', { language: name })}
        </button>
      );
    }
    default: {
      const progress = status.progress;
      const busy = status.state !== 'ready' || !!progress;
      // Work in progress first: the restore of .NET Framework packages happens while starting.
      const label = progress
        ? `${name} · ${progress.message || progress.title}${
            progress.percentage !== undefined ? ` ${progress.percentage} %` : ''
          }`
        : status.state === 'starting'
          ? t('editor.lsp.starting', { language: name })
          : status.state === 'loading'
            ? t('editor.lsp.loading', { language: name })
            : status.server
              ? withFolder(status.server, language)
              : name;
      const problems = status.problems ?? [];
      // Projects loaded with problems (a missing reference, an import that failed): checks
      // as you type are incomplete there, and Roslyn itself only says "see the log".
      if (!busy && problems.length) {
        const projects = new Set(problems.map((p) => p.project)).size;
        const title = t('editor.lsp.loadProblemsTitle', { server: status.server });
        return (
          <button
            type="button"
            className="status-item status-button warn"
            data-tip={`${t('editor.lsp.loadProblemsTip')}\n${problemLines(problems)}`}
            onClick={() =>
              notify.event('warning', title, { detail: problemLines(problems), toast: true })
            }
          >
            <CircleAlert size={13} />
            {t('editor.lsp.loadProblems', { language: name, count: projects })}
          </button>
        );
      }
      return (
        <span
          className="status-item lsp-status"
          data-state={busy ? 'busy' : 'ready'}
          data-tip={
            status.state === 'ready'
              ? t('editor.lsp.readyTip', { server: status.server })
              : t('editor.lsp.loadingTip', { server: status.server })
          }
        >
          {busy ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
          {label}
        </span>
      );
    }
  }
});
