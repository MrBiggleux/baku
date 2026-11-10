// Settings › Prerequisites, ".NET Framework of this workspace": what the solution's .NET
// Framework projects need (reference assemblies, packages.config packages, Visual Studio's MSBuild
// and T4) and what this machine has of it (`netfx_diagnose`), with the restore of what is missing
// (store/netfx.ts). Shown only for a workspace with .NET Framework projects.
import { CheckCircle2, CircleAlert, Download, Loader2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
// The French texts of this page, loaded with it (i18n/settingsTexts.ts).
import '../../i18n/settingsTexts';
import type { Platform } from '../../lib/prerequisites';
import type { NetfxDiagnosis } from '../../lib/types';

type RowState = 'ok' | 'old';

function Row({
  state,
  title,
  detail,
  path,
  action,
}: {
  state: RowState;
  title: string;
  detail?: ReactNode;
  path?: string;
  action?: ReactNode;
}) {
  return (
    <li className={`prerequisite state-${state}`}>
      <span className="prerequisite-icon" aria-hidden>
        {state === 'ok' ? <CheckCircle2 size={18} /> : <CircleAlert size={18} />}
      </span>
      <div className="prerequisite-main">
        <div className="prerequisite-title">
          <strong>{title}</strong>
        </div>
        {detail && <div className="prerequisite-purpose faint">{detail}</div>}
        {path && <div className="prerequisite-path faint">{path}</div>}
      </div>
      {action && <div className="prerequisite-actions">{action}</div>}
    </li>
  );
}

export function NetfxDiagnostic({
  tabId,
  platform,
  version,
}: {
  tabId: string;
  platform: Platform;
  /** Changes when the page checks again. */
  version: number;
}) {
  const t = useT();
  const [diagnosis, setDiagnosis] = useState<NetfxDiagnosis | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [reload, setReload] = useState(0);

  // React tip: the answer arrives after an await, never synchronously in the effect's body;
  // `cancelled` drops the answer of a request the component no longer wants (tab changed).
  useEffect(() => {
    let cancelled = false;
    void import('../../store/netfx')
      .then((m) => m.diagnose(tabId))
      .then((answer) => {
        if (!cancelled) setDiagnosis(answer);
      });
    return () => {
      cancelled = true;
    };
  }, [tabId, version, reload]);

  if (!diagnosis) return null;
  const windows = platform === 'windows';
  const missingFrameworks = diagnosis.frameworks.filter((f) => !f.developerPack && !f.downloaded);
  const needsRestore = missingFrameworks.length > 0 || diagnosis.missingPackages.length > 0;
  const restore = async () => {
    setRestoring(true);
    await import('../../store/netfx').then((m) => m.restore(tabId));
    setRestoring(false);
    setReload((n) => n + 1);
  };
  const restoreButton = needsRestore && (
    <button type="button" className="btn small primary" disabled={restoring} onClick={restore}>
      {restoring ? (
        <Loader2 size={13} className="spin" aria-hidden />
      ) : (
        <Download size={13} aria-hidden />
      )}{' '}
      {t('netfx.diagnostic.restore')}
    </button>
  );
  const frameworkText = (f: NetfxDiagnosis['frameworks'][number]) =>
    `${f.moniker} — ${t(
      f.developerPack
        ? 'netfx.diagnostic.pack'
        : f.downloaded
          ? 'netfx.diagnostic.downloaded'
          : 'netfx.diagnostic.toDownload',
    )}`;
  const shown = (names: string[]) =>
    names.length > 4 ? `${names.slice(0, 4).join(', ')}…` : names.join(', ');

  return (
    <section className="prerequisites-netfx" aria-labelledby="netfx-diagnostic-title">
      <h3 id="netfx-diagnostic-title" className="prerequisites-subtitle">
        {t('netfx.diagnostic.title')}
      </h3>
      <p className="faint">{t('netfx.diagnostic.intro')}</p>
      <ul className="prerequisites-list">
        <Row
          state="ok"
          title={t('netfx.diagnostic.projects', { count: diagnosis.projects })}
          detail={
            <>
              {diagnosis.legacy > 0 && t('netfx.diagnostic.legacy', { count: diagnosis.legacy })}
              {diagnosis.legacy > 0 && diagnosis.frameworks.length > 0 && ' · '}
              {diagnosis.frameworks.map((f) => f.moniker).join(', ')}
              {diagnosis.skipped.length > 0 && (
                <>
                  <br />
                  {t('netfx.diagnostic.skipped', {
                    names: diagnosis.skipped.map((s) => s.name).join(', '),
                  })}
                </>
              )}
            </>
          }
        />
        {windows ? (
          <Row
            state={diagnosis.msbuild ? 'ok' : 'old'}
            title={t('netfx.diagnostic.msbuild')}
            detail={diagnosis.msbuild ? undefined : t('netfx.diagnostic.msbuildMissing')}
            path={diagnosis.msbuild}
          />
        ) : (
          <Row
            state="ok"
            title={t('netfx.diagnostic.compileCheck')}
            detail={t('netfx.diagnostic.compileCheckDetail')}
          />
        )}
        {diagnosis.projects > diagnosis.legacy && (
          <Row
            state={diagnosis.dotnetSdk ? 'ok' : 'old'}
            title={t('netfx.diagnostic.dotnetSdk')}
            detail={t(
              diagnosis.dotnetSdk
                ? 'netfx.diagnostic.dotnetSdkDetail'
                : 'netfx.diagnostic.dotnetSdkMissing',
            )}
            path={diagnosis.dotnetSdk}
          />
        )}
        {diagnosis.frameworks.length > 0 && (
          <Row
            state={missingFrameworks.length ? 'old' : 'ok'}
            title={t('netfx.diagnostic.references')}
            detail={
              <>
                {diagnosis.frameworks.map(frameworkText).join(' · ')}
                <br />
                {t('netfx.diagnostic.referencesDetail')}
              </>
            }
            action={missingFrameworks.length > 0 && restoreButton}
          />
        )}
        {diagnosis.packages > 0 && (
          <Row
            state={diagnosis.missingPackages.length ? 'old' : 'ok'}
            title={t('netfx.diagnostic.packages')}
            detail={
              <>
                {t('netfx.diagnostic.packagesDetail', {
                  count: diagnosis.packages,
                  folder: diagnosis.packagesFolder,
                })}
                {diagnosis.missingPackages.length > 0 && (
                  <>
                    <br />
                    {t('netfx.diagnostic.missing', {
                      count: diagnosis.missingPackages.length,
                      names: shown(diagnosis.missingPackages),
                    })}
                  </>
                )}
              </>
            }
            action={diagnosis.missingPackages.length > 0 && restoreButton}
          />
        )}
        {windows && diagnosis.msbuild && (
          <Row
            state={diagnosis.textTransform ? 'ok' : 'old'}
            title={t('netfx.diagnostic.textTransform')}
            detail={
              diagnosis.textTransform
                ? `${t('netfx.diagnostic.textTransformDetail')} ${t('netfx.diagnostic.includes', {
                    count: diagnosis.t4Includes,
                  })}.`
                : t('netfx.diagnostic.textTransformMissing')
            }
            path={diagnosis.textTransform}
          />
        )}
      </ul>
    </section>
  );
}
