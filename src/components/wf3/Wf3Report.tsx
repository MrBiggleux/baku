// Migration report of the solution (ADR 0020, WF-M4, decision W8): its WF3 workflows and their
// conversion (`.baku/wf3/migration.json`), the host code found by `Baku.Wf3 hosts` with what
// replaces each usage for the chosen target, what the persisted instances need, and the export
// as Markdown (`WF3-MIGRATION.md`). A document of the editor area (`wf3:report`).
import {
  AlertTriangle,
  CircleCheck,
  Download,
  FileCode2,
  Loader2,
  RefreshCw,
  Workflow,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { describeError } from '../../i18n/errors';
import { useT } from '../../i18n';
import { openLocation } from '../../lib/navigation';
import type { Wf3ConvertTarget } from '../../lib/wf3/conversion';
import type { Wf3HostUsage } from '../../lib/wf3/host';
import { adviceTarget, hostReport, reportWorkflows, usagesByFile } from '../../lib/wf3/report';
import { useSettings } from '../../store/settings';
import { useWf3 } from '../../store/wf3';
import { useWorkspace } from '../../store/workspace';
import { withCode } from '../templates/withCode';
import { Segmented } from '../ui';
import { ComplexityMeter } from './parts';
import '../../styles/wf3.css';

export default function Wf3Report({ tabId }: { tabId: string }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const root = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? '');
  const reads = useWf3((s) => s.tabs[tabId]);
  const record = useWf3((s) => s.records[tabId] ?? null);
  const scan = useWf3((s) => s.hosts[tabId]);

  // What the report needs, once per opening (a restored tab, or the panel's button).
  useEffect(() => {
    const store = useWf3.getState();
    void store.readAll(tabId);
    void store.loadRecord(tabId);
    if (!store.hosts[tabId]) void store.scanHosts(tabId);
  }, [tabId]);

  const workflows = useMemo(
    () =>
      reportWorkflows(
        Object.entries(reads ?? {}).flatMap(([project, read]) =>
          read.result ? [{ project, workflows: read.result.workflows }] : [],
        ),
        record,
      ),
    [reads, record],
  );
  const [chosen, setChosen] = useState<Wf3ConvertTarget | null>(null);
  const target = chosen ?? adviceTarget(workflows);
  const files = useMemo(() => (scan?.result ? usagesByFile(scan.result, root) : []), [scan, root]);
  const reading = Object.values(reads ?? {}).some((r) => r.status === 'reading');
  const persistence = scan?.result?.persistence;
  const date = (iso: string) => new Date(iso).toLocaleDateString(language);
  const usageText = (u: Wf3HostUsage) =>
    `${t(`wf3.hosts.kinds.${u.kind}`)}${u.detail ? ` (${u.detail})` : ''}${u.workflow ? ` · ${u.workflow}` : ''}`;
  const persistenceText = () =>
    persistence
      ? [
          persistence.persistence
            ? t('wf3.hosts.persistence', {
                names: persistence.connectionStrings.join(', ') || '—',
              })
            : '',
          persistence.tracking ? t('wf3.hosts.tracking') : '',
        ]
          .filter(Boolean)
          .join('\n\n')
      : '';

  const exportReport = () =>
    void useWf3.getState().exportReport(
      tabId,
      hostReport(
        workflows,
        scan?.result ?? null,
        root,
        target,
        {
          title: t('wf3.hosts.title'),
          intro: (d, tg) => t('wf3.hosts.intro', { date: d, target: tg }),
          workflows: t('wf3.hosts.workflows'),
          columns: [
            t('wf3.hosts.columns.workflow'),
            t('wf3.hosts.columns.project'),
            t('wf3.hosts.columns.kind'),
            t('wf3.hosts.columns.complexity'),
            t('wf3.hosts.columns.recommended'),
            t('wf3.hosts.columns.status'),
          ],
          kind: (w) => t(`wf3.kinds.${w.kind}`),
          target: (tg) => t(`wf3.targets.${tg}`),
          converted: (c) =>
            t('wf3.hosts.converted', {
              target: t(`wf3.targets.${c.target}`),
              date: date(c.convertedAt),
            }),
          notConverted: t('wf3.hosts.notConverted'),
          hosts: t('wf3.hosts.hostsTitle'),
          noHosts: t('wf3.hosts.noHosts'),
          usage: usageText,
          advice: (kind) => t(`wf3.hosts.advice.${target}.${kind}`),
          persistenceTitle: t('wf3.hosts.persistenceTitle'),
          persistence: persistenceText,
        },
        new Date().toLocaleDateString(language),
      ),
    );

  return (
    <div className="wf3-doc wf3-report">
      <header className="wf3-doc-head">
        <div className="wf3-doc-title">
          <Workflow size={18} aria-hidden />
          <h2>{t('wf3.hosts.title')}</h2>
          {(reading || scan?.status === 'scanning') && (
            <Loader2 size={14} className="spin" aria-label={t('wf3.hosts.scanning')} />
          )}
          <span className="wf3-spacer" />
          <span className="faint">{t('wf3.hosts.adviceFor')}</span>
          <Segmented
            aria-label={t('wf3.hosts.adviceFor')}
            value={target}
            options={[
              { value: 'csharp', label: t('wf3.targets.csharp') },
              { value: 'corewf', label: t('wf3.targets.corewf') },
            ]}
            onChange={setChosen}
          />
          <button
            type="button"
            className="btn ghost"
            disabled={scan?.status === 'scanning'}
            onClick={() => {
              void useWf3.getState().readAll(tabId, true);
              void useWf3.getState().scanHosts(tabId);
            }}
          >
            <RefreshCw size={14} aria-hidden /> {t('wf3.hosts.scan')}
          </button>
          <button type="button" className="btn primary" onClick={exportReport}>
            <Download size={14} aria-hidden /> {t('wf3.hosts.export')}
          </button>
        </div>
      </header>

      <section className="wf3-doc-section" aria-labelledby="wf3-report-workflows">
        <h3 id="wf3-report-workflows">{t('wf3.hosts.workflows')}</h3>
        {workflows.length ? (
          <table className="wf3-props wf3-report-table">
            <thead>
              <tr>
                <th scope="col">{t('wf3.hosts.columns.workflow')}</th>
                <th scope="col">{t('wf3.hosts.columns.kind')}</th>
                <th scope="col">{t('wf3.hosts.columns.complexity')}</th>
                <th scope="col">{t('wf3.hosts.columns.recommended')}</th>
                <th scope="col">{t('wf3.hosts.columns.status')}</th>
              </tr>
            </thead>
            <tbody>
              {workflows.map((w) => (
                <tr key={`${w.project}#${w.workflow.fullName}`}>
                  <td>
                    <button
                      type="button"
                      className="link-btn wf3-mono"
                      onClick={() =>
                        useWf3.getState().openWorkflow(tabId, w.project, w.workflow.fullName)
                      }
                    >
                      {w.workflow.name}
                    </button>
                    <div className="faint wf3-mono">{w.project}</div>
                  </td>
                  <td>{t(`wf3.kinds.${w.workflow.kind}`)}</td>
                  <td>
                    <ComplexityMeter value={w.workflow.complexity} />
                  </td>
                  <td>
                    <span className={`wf3-target ${w.workflow.recommended}`}>
                      {t(`wf3.targets.${w.workflow.recommended}`)}
                    </span>
                  </td>
                  <td>
                    {w.conversion ? (
                      <span className="wf3-ok">
                        <CircleCheck size={13} aria-hidden />{' '}
                        {t('wf3.hosts.converted', {
                          target: t(`wf3.targets.${w.conversion.target}`),
                          date: date(w.conversion.convertedAt),
                        })}
                      </span>
                    ) : (
                      <span className="faint">{t('wf3.hosts.notConverted')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="faint">{t('wf3.hosts.noWorkflows')}</p>
        )}
      </section>

      <section className="wf3-doc-section" aria-labelledby="wf3-report-hosts">
        <h3 id="wf3-report-hosts">{t('wf3.hosts.hostsTitle')}</h3>
        <p className="faint">{t('wf3.hosts.hostsIntro')}</p>
        {scan?.status === 'failed' && (
          <p className="wf3-error" role="alert">
            <AlertTriangle size={13} /> {t('wf3.hosts.scanFailed')}{' '}
            <span className="faint">{describeError(scan.error, t)}</span>
          </p>
        )}
        {scan?.status === 'scanning' && !scan.result && (
          <p className="faint wf3-status" role="status">
            <Loader2 size={13} className="spin" /> {t('wf3.hosts.scanning')}
          </p>
        )}
        {scan?.result && !files.length && <p className="faint">{t('wf3.hosts.noHosts')}</p>}
        {files.map(({ file, usages }) => (
          <div key={file} className="wf3-host-file">
            <h4>
              <FileCode2 size={13} aria-hidden /> <span className="wf3-mono">{file}</span>
            </h4>
            <ul className="wf3-host-usages">
              {usages.map((u) => (
                <li key={`${u.line}-${u.column}-${u.kind}`}>
                  <div className="wf3-host-usage-head">
                    <button
                      type="button"
                      className="link-btn wf3-mono"
                      onClick={() => openLocation(tabId, file, u.line, u.column || 1)}
                    >
                      {t('wf3.convert.line', { line: u.line })}
                    </button>
                    <span className={`wf3-chip kind-${u.kind}`}>{usageText(u)}</span>
                  </div>
                  <code className="wf3-host-code">{u.code}</code>
                  <p className="wf3-host-advice">
                    → {withCode(t(`wf3.hosts.advice.${target}.${u.kind}`))}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      {persistence && (
        <section
          className="wf3-doc-section wf3-recommend corewf"
          aria-labelledby="wf3-report-persisted"
        >
          <h3 id="wf3-report-persisted">{t('wf3.hosts.persistenceTitle')}</h3>
          {persistenceText()
            .split('\n\n')
            .map((p) => (
              <p key={p} className="wf3-recommend-why">
                {withCode(p)}
              </p>
            ))}
        </section>
      )}
    </div>
  );
}
