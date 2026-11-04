// Loginu's .NET companion (issue #60): profile a running .NET process live (its sampled stacks
// arrive as a stream), or start a .NET application with SQL capture (its EF Core / EF6 queries,
// and its console if asked, as streams), without changing its code. Both send through the HTTP
// reception, which must listen (Settings › Logs). The runs started so far, with their last
// messages and a Stop button.
// Adapted from Loginu 6e6cf01 `src/components/dotnet/DotnetDialog.tsx` and
// `src/components/panels/ProfilerMenu.tsx`; differences: one dialog for both, Baku's engine,
// no one-shot commands (environment, EF6 interceptor, SQL query).
import { Cpu, Database, RefreshCw, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { DotnetProcessInfo } from '../../lib/types';
import { useLogIngest } from '../../store/logIngest';
import { useSettingsDialog } from '../../store/settingsDialog';
import { notify } from '../../store/toasts';
import { Modal } from '../Modal';
import { Segmented } from '../ui';

type Mode = 'profile' | 'sql';

export default function CompanionDialog({
  mode: initial,
  onClose,
}: {
  mode: Mode;
  onClose: () => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<Mode>(initial);
  const path = useLogIngest((s) => s.prefs.companionPath);
  const http = useLogIngest((s) => s.status?.http);
  const sessions = useLogIngest((s) => s.sessions);
  const [processes, setProcesses] = useState<DotnetProcessInfo[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [target, setTarget] = useState('');
  const [args, setArgs] = useState('');
  const [withConsole, setWithConsole] = useState(true);
  const [profile, setProfile] = useState(false);

  const list = () => {
    backend.dotnetProcesses(path).then(
      (found) => {
        setError(null);
        setProcesses(found);
      },
      (e: unknown) => {
        setProcesses([]);
        setError(e);
      },
    );
  };
  // React tip: the effect runs again when the mode or the companion's path change.
  useEffect(() => {
    if (mode === 'profile') list();
    void useLogIngest
      .getState()
      .refresh()
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, path]);

  const started = (stream: string) => {
    notify.info(t('logs.dotnet.started'), t('logs.dotnet.startedHint', { stream }));
    void useLogIngest.getState().refresh();
  };
  const profileProcess = async (process: DotnetProcessInfo) => {
    try {
      const session = await backend.profileDotnet(path, process.pid, process.name);
      started(session.stream);
    } catch (e) {
      setError(e);
    }
  };
  const launch = async () => {
    try {
      const session = await backend.launchWithSql(path, {
        target: target.trim(),
        args: args.trim() ? args.trim().split(/\s+/) : [],
        console: withConsole,
        profile,
      });
      started(session.stream);
    } catch (e) {
      setError(e);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('logs.dotnet.title')}
      icon={mode === 'profile' ? <Cpu size={18} /> : <Database size={18} />}
      width={620}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          {t('logs.dotnet.close')}
        </button>
      }
    >
      <div className="companion-dialog">
        <Segmented<Mode>
          value={mode}
          onChange={setMode}
          aria-label={t('logs.dotnet.title')}
          options={[
            { value: 'profile', label: t('logs.dotnet.profile') },
            { value: 'sql', label: t('logs.dotnet.sql') },
          ]}
        />
        <p className="faint">
          {t(mode === 'profile' ? 'logs.dotnet.profileHint' : 'logs.dotnet.sqlHint')}
        </p>
        {!http && (
          <p className="output-notice" role="status">
            {t('logs.dotnet.needsHttp')}{' '}
            <button
              type="button"
              className="log-link"
              onClick={() => useSettingsDialog.getState().show('logs')}
            >
              {t('logs.network.settings')}
            </button>
          </p>
        )}
        {error != null && (
          <p className="output-notice error" role="alert">
            {describeError(error, t)}
          </p>
        )}
        {mode === 'profile' ? (
          <>
            <div className="companion-head">
              <strong>{t('logs.dotnet.processes')}</strong>
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('logs.dotnet.refresh')}
                data-tip={t('logs.dotnet.refresh')}
                onClick={list}
              >
                <RefreshCw size={13} />
              </button>
            </div>
            <ul className="companion-list">
              {processes?.length === 0 && !error && (
                <li className="faint">{t('logs.dotnet.noProcess')}</li>
              )}
              {processes?.map((p) => (
                <li key={p.pid}>
                  <span className="companion-name" data-tip={p.commandLine}>
                    {p.name} <span className="faint">({p.pid})</span>
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    disabled={!http}
                    onClick={() => void profileProcess(p)}
                  >
                    {t('logs.dotnet.start')}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <form
            className="companion-form"
            onSubmit={(e) => {
              e.preventDefault();
              void launch();
            }}
          >
            <label>
              {t('logs.dotnet.target')}
              <input
                className="input"
                value={target}
                placeholder="src/Contoso.Shop.Api/Contoso.Shop.Api.csproj"
                onChange={(e) => setTarget(e.target.value)}
              />
            </label>
            <label>
              {t('logs.dotnet.args')}
              <input className="input" value={args} onChange={(e) => setArgs(e.target.value)} />
            </label>
            <label className="log-source-check">
              <input
                type="checkbox"
                checked={withConsole}
                onChange={(e) => setWithConsole(e.target.checked)}
              />
              {t('logs.dotnet.console')}
            </label>
            <label className="log-source-check">
              <input
                type="checkbox"
                checked={profile}
                onChange={(e) => setProfile(e.target.checked)}
              />
              {t('logs.dotnet.alsoProfile')}
            </label>
            <button type="submit" className="btn small primary" disabled={!http || !target.trim()}>
              {t('logs.dotnet.launch')}
            </button>
          </form>
        )}
        {sessions.length > 0 && (
          <>
            <strong>{t('logs.dotnet.runs')}</strong>
            <ul className="companion-list">
              {sessions.map((s) => (
                <li key={s.id}>
                  <span className="companion-name" data-tip={s.message || undefined}>
                    {s.kind === 'profiler' ? (
                      <Cpu size={12} aria-hidden />
                    ) : (
                      <Database size={12} aria-hidden />
                    )}{' '}
                    {s.name} <span className="faint">· {s.stream}</span>
                  </span>
                  <span className={s.running ? 'companion-running' : 'faint'}>
                    {t(s.running ? 'logs.dotnet.running' : 'logs.dotnet.ended')}
                  </span>
                  {s.running && (
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-label={t('logs.dotnet.stop')}
                      data-tip={t('logs.dotnet.stop')}
                      onClick={() =>
                        void backend
                          .stopCompanion(s.id)
                          .then(() => useLogIngest.getState().refresh())
                      }
                    >
                      <Square size={12} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
