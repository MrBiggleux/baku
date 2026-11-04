// .NET item of the status bar: MSBuild of the tab's workspace host once it runs, else the
// newest .NET SDK found, or a warning when there is none. The status is asked once per tab,
// after the first paint (`dotnet --list-sdks` runs off the UI thread).
import { CircleAlert, Cpu, Loader2 } from 'lucide-react';
import { useEffect } from 'react';
import { describeError, useT } from '../../i18n';
import { useDotnet } from '../../store/dotnet';

/** `17.8.43` → `17.8`. */
const shortVersion = (version: string) => version.split('.').slice(0, 2).join('.');

export function DotnetStatus({ tabId }: { tabId: string }) {
  const t = useT();
  // React tip: one selector per field, so that a new evaluation result (projects) does not
  // re-render the status bar.
  const status = useDotnet((s) => s.tabs[tabId]?.status);
  const running = useDotnet((s) => s.tabs[tabId]?.running ?? false);
  const error = useDotnet((s) => s.tabs[tabId]?.error);
  useEffect(() => {
    useDotnet.getState().loadStatus(tabId);
  }, [tabId]);
  if (!status) return null;

  const failure = error ? `\n${describeError(error, t)}` : '';
  if (!status.sdkFound)
    return (
      <span className="status-item warn" data-tip={t('explorer.dotnet.missingTip')}>
        <CircleAlert size={13} />
        {t('explorer.dotnet.missing')}
      </span>
    );
  const icon = running ? <Loader2 size={13} className="spin" /> : <Cpu size={13} />;
  if (status.msbuild)
    return (
      <span
        className="status-item"
        data-tip={
          (running ? `${t('explorer.dotnet.evaluating')}\n` : '') +
          t('explorer.dotnet.msbuildTip', {
            version: status.msbuild.version,
            sdk: status.msbuild.sdkVersion,
            path: status.msbuild.path,
          }) +
          failure
        }
      >
        {icon}
        {t('explorer.dotnet.msbuild', { version: shortVersion(status.msbuild.version) })}
      </span>
    );
  return (
    <span
      className="status-item"
      data-tip={
        (running ? `${t('explorer.dotnet.evaluating')}\n` : '') +
        t('explorer.dotnet.sdkTip', { sdks: status.sdks.join(', ') }) +
        failure
      }
    >
      {icon}
      {t('explorer.dotnet.sdk', { version: status.sdks[status.sdks.length - 1] ?? '' })}
    </span>
  );
}
