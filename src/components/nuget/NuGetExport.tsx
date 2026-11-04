// NuGet package manager: export of the installed packages with their conditions (version,
// available update compatible with the projects' frameworks, vulnerabilities, deprecation…)
// to CSV, JSON or Markdown (lib/nuget/export.ts), saved with the backend's dialog.
import { Check, ClipboardCopy, Save } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  DEFAULT_EXPORT_COLUMNS,
  EXPORT_COLUMNS,
  EXPORT_FORMATS,
  exportFileName,
  exportPackages,
  type ExportColumn,
  type ExportFormat,
  type ExportGrouping,
  type ExportLabels,
  type ExportRow,
} from '../../lib/nuget/export';
import type { NugetPackageMetadata, NugetProject } from '../../lib/nuget/types';
import { notify } from '../../store/toasts';
import { Modal } from '../Modal';
import { Segmented } from '../ui';

const FORMAT_LABELS: Record<ExportFormat, string> = {
  csv: 'CSV',
  json: 'JSON',
  markdown: 'Markdown',
};

export function NuGetExport({
  open,
  onClose,
  shown,
  all,
  scopeName,
  root,
  projects,
  metadata,
}: {
  open: boolean;
  onClose: () => void;
  /** The rows of the list, filters applied. */
  shown: ExportRow[];
  /** Every installed package of the scope. */
  all: ExportRow[];
  scopeName: string;
  root: string;
  projects: NugetProject[];
  metadata: Readonly<Record<string, NugetPackageMetadata>>;
}) {
  const t = useT();
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [scope, setScope] = useState<'shown' | 'all'>('shown');
  const [grouping, setGrouping] = useState<ExportGrouping>('package');
  const [columns, setColumns] = useState<ExportColumn[]>([...DEFAULT_EXPORT_COLUMNS]);
  const [copied, setCopied] = useState(false);

  const labels = useMemo(
    (): ExportLabels => ({
      columns: Object.fromEntries(
        EXPORT_COLUMNS.map((c) => [c, t(`nuget.export.column.${c}`)]),
      ) as ExportLabels['columns'],
      yes: t('nuget.export.yes'),
      no: t('nuget.export.no'),
      severities: Object.fromEntries(
        (['low', 'moderate', 'high', 'critical'] as const).map((s) => [
          s,
          t(`nuget.severityShort.${s}`),
        ]),
      ),
      updateKinds: Object.fromEntries(
        (['major', 'minor', 'patch'] as const).map((k) => [k, t(`nuget.updateKind.${k}`)]),
      ),
      styles: {
        packageReference: 'PackageReference',
        central: t('nuget.style.central'),
        packagesConfig: 'packages.config',
      },
      title: t('nuget.export.reportTitle'),
      generated: t('nuget.export.generated'),
    }),
    [t],
  );
  const rows = scope === 'shown' ? shown : all;
  const ordered = useMemo(() => EXPORT_COLUMNS.filter((c) => columns.includes(c)), [columns]);
  const text = useMemo(
    () =>
      open
        ? exportPackages(rows, {
            format,
            columns: ordered,
            grouping,
            labels,
            scopeName,
            root,
            projects,
            metadata,
          })
        : '',
    [open, rows, format, ordered, grouping, labels, scopeName, root, projects, metadata],
  );

  const save = async () => {
    const name = exportFileName(scopeName, format);
    if (await backend.saveText(name, text)) {
      notify.success(t('nuget.export.saved', { name }));
      onClose();
    }
  };
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const toggle = (c: ExportColumn) =>
    setColumns((list) => (list.includes(c) ? list.filter((x) => x !== c) : [...list, c]));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('nuget.export.title', { name: scopeName })}
      icon={<Save size={18} />}
      width={820}
      className="nuget-export"
      footer={
        <>
          <span className="faint">
            {t('nuget.filters.shown', { shown: String(rows.length), total: String(all.length) })}
          </span>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => void copy()} disabled={!text}>
            {copied ? <Check size={14} aria-hidden /> : <ClipboardCopy size={14} aria-hidden />}
            {copied ? t('nuget.export.copied') : t('nuget.export.copy')}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => void save()}
            disabled={!text || !ordered.length}
          >
            <Save size={14} aria-hidden />
            {t('nuget.export.save')}
          </button>
        </>
      }
    >
      <div className="nuget-export-options">
        <div className="field">
          <span className="field-label">{t('nuget.export.format')}</span>
          <Segmented
            value={format}
            aria-label={t('nuget.export.format')}
            options={EXPORT_FORMATS.map((f) => ({ value: f, label: FORMAT_LABELS[f] }))}
            onChange={setFormat}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('nuget.export.scope')}</span>
          <Segmented
            value={scope}
            aria-label={t('nuget.export.scope')}
            options={[
              {
                value: 'shown',
                label: t('nuget.export.scopeFiltered', { count: String(shown.length) }),
              },
              { value: 'all', label: t('nuget.export.scopeAll', { count: String(all.length) }) },
            ]}
            onChange={setScope}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('nuget.export.grouping')}</span>
          <Segmented
            value={grouping}
            aria-label={t('nuget.export.grouping')}
            options={[
              { value: 'package', label: t('nuget.export.perPackage') },
              { value: 'project', label: t('nuget.export.perProject') },
            ]}
            onChange={setGrouping}
          />
        </div>
      </div>
      <fieldset className="nuget-export-columns">
        <legend className="field-label">
          {t('nuget.export.columns')} ({ordered.length}/{EXPORT_COLUMNS.length})
          <button
            type="button"
            className="btn small ghost"
            onClick={() => setColumns([...EXPORT_COLUMNS])}
          >
            {t('nuget.export.selectAll')}
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => setColumns([...DEFAULT_EXPORT_COLUMNS])}
          >
            {t('nuget.export.selectDefault')}
          </button>
        </legend>
        <div className="nuget-export-grid">
          {EXPORT_COLUMNS.map((c) => (
            <label key={c} className="nuget-export-column">
              <input type="checkbox" checked={columns.includes(c)} onChange={() => toggle(c)} />
              <span>{t(`nuget.export.column.${c}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <span className="field-label">{t('nuget.export.preview')}</span>
        <pre className="nuget-export-preview" aria-label={t('nuget.export.preview')}>
          {text.slice(0, 6000)}
          {text.length > 6000 ? '\n…' : ''}
        </pre>
      </div>
    </Modal>
  );
}
