// "Change target framework" window (issue #36): the target and how it applies, then one row
// per project (current → new frameworks, the file that changes, notes) with its package
// problems and the updates offered, the SDK warnings, and one operation for all of it. The
// rules are in lib/retarget/preview.ts; the workspace host reads and writes (all or nothing).
import { AlertTriangle, ArrowRight, Crosshair, Info, Package } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT, type MessageKey, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import { newRequestId } from '../../lib/nuget/search';
import { insideRoot } from '../../lib/projectProperties';
import {
  buildRequest,
  changedRows,
  checkProjects,
  defaultUpdates,
  initialSelection,
  packageItems,
  parseFramework,
  planRows,
  sdkWarnings,
  summary,
  targetChoices,
  toggleRow,
  toggleUpdate,
  type PackageItem,
  type RetargetMode,
  type RetargetRow,
  type SdkWarning,
  type TargetChoice,
} from '../../lib/retarget/preview';
import type { CheckedProject, FrameworksFacts } from '../../lib/retarget/types';
import type { Workspace } from '../../lib/types';
import { evaluableProjects, useDotnet } from '../../store/dotnet';
import { nugetCall, nugetErrorText } from '../../store/nuget';
import {
  applyRetarget,
  retargetErrorText,
  useRetarget,
  type RetargetTarget,
} from '../../store/retarget';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select, type SelectItem } from '../Select';
import { Segmented, Spinner } from '../ui';
import '../../styles/retarget.css';

const NO_SDKS: string[] = [];

export default function RetargetDialog() {
  const target = useRetarget((s) => s.target);
  // The last target stays shown during the closing animation.
  const [shown, setShown] = useState<RetargetTarget | null>(target);
  if (target && target !== shown) setShown(target);
  if (!shown) return null;
  return <RetargetWindow key={shown.opening} target={shown} open={!!target} />;
}

/**
 * The target offered first: the newest .NET above what the solution uses that an installed SDK
 * builds, else the newest one (its SDK is then to install); the newest .NET Framework for a
 * .NET Framework solution.
 */
function suggestedTarget(choices: TargetChoice[], facts: FrameworksFacts): string {
  const used = facts.projects.flatMap((p) => p.frameworks).map(parseFramework);
  const newest = Math.max(0, ...used.filter((f) => f.family === 'net').map((f) => f.version));
  const fallback = choices.find((c) => c.family === 'netfx') ?? choices[0];
  if (!newest) return fallback.framework;
  const newer = choices.filter(
    (c) =>
      c.family === 'net' &&
      !parseFramework(c.framework).platform &&
      parseFramework(c.framework).version > newest,
  );
  return (newer.find((c) => !c.missingSdk) ?? newer[0] ?? choices[0]).framework;
}

function RetargetWindow({ target, open }: { target: RetargetTarget; open: boolean }) {
  const t = useT();
  const { tabId } = target;
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace);
  const sdks = useDotnet((s) => s.tabs[tabId]?.status?.sdks ?? NO_SDKS);
  const [facts, setFacts] = useState<FrameworksFacts | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [framework, setFramework] = useState('');
  const [mode, setMode] = useState<RetargetMode>('upgrade');
  const [busy, setBusy] = useState(false);
  const [acceptGlobalJson, setAcceptGlobalJson] = useState(true);
  const close = () => useRetarget.getState().close();

  useEffect(() => {
    useDotnet.getState().loadStatus(tabId);
  }, [tabId]);
  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    backend
      .retargetFrameworks(tabId, workspace.path, evaluableProjects(workspace.solution.nodes))
      .then(
        (loaded) => !cancelled && setFacts(loaded),
        (error: unknown) => !cancelled && setFailure(error),
      );
    return () => {
      cancelled = true;
    };
    // React tip: only the workspace file matters; a reloaded workspace object does not read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, workspace?.path]);

  const choices = useMemo(
    () => targetChoices(sdks, facts?.projects.flatMap((p) => p.frameworks) ?? []),
    [sdks, facts],
  );
  // React tip: state derived from props during render (no effect): the first target once the
  // projects are read.
  if (facts && !framework) setFramework(suggestedTarget(choices, facts));

  const rows = useMemo(
    () => (facts && framework ? planRows(facts, framework, mode) : []),
    [facts, framework, mode],
  );
  const [selection, setSelection] = useState<{ rows: RetargetRow[]; selected: Set<string> }>({
    rows: [],
    selected: new Set(),
  });
  if (selection.rows !== rows)
    setSelection({ rows, selected: initialSelection(rows, target.projects) });
  const selected = selection.selected;
  const setSelected = (next: Set<string>) => setSelection({ rows, selected: next });

  const checked = usePackageCheck(tabId, workspace, rows);
  const items = useMemo(() => packageItems(checked.projects), [checked.projects]);
  const [updates, setUpdates] = useState<{ items: typeof items; keys: Set<string> }>({
    items,
    keys: new Set(),
  });
  if (updates.items !== items) setUpdates({ items, keys: defaultUpdates(items) });

  const changed = changedRows(rows, selected);
  const warnings = sdkWarnings(
    changed.flatMap((r) => r.next),
    sdks,
    facts?.globalJson,
  );
  const proposal = warnings.find((w) => w.kind === 'globalJson')?.proposal;
  const counts = summary(rows, selected, items, updates.keys);
  const legacyLeft = rows.filter((r) => r.status === 'legacy-conversion').length;

  const apply = async () => {
    if (!changed.length || busy) return;
    setBusy(true);
    const request = buildRequest(
      rows,
      selected,
      items,
      updates.keys,
      proposal && acceptGlobalJson ? proposal : undefined,
    );
    const result = await applyRetarget(tabId, framework, request);
    setBusy(false);
    if (result) close();
  };

  const targetOptions = useMemo(() => optionsOf(choices, t), [choices, t]);
  const relative = (file?: string) => (workspace && insideRoot(workspace.root, file)) || file || '';

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('retarget.title')}
      icon={<Crosshair size={18} />}
      width={920}
      resizable="retarget"
      className="retarget"
      footer={
        <>
          <span className="faint retarget-summary" aria-live="polite">
            {checked.loading ? (
              <>
                <Spinner size={12} /> {t('retarget.checking')}
              </>
            ) : counts.projects ? (
              [
                t('retarget.summary.projects', { count: String(counts.projects) }),
                t('retarget.summary.files', { count: String(counts.files) }),
                counts.problems
                  ? t('retarget.summary.problems', { count: String(counts.problems) })
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')
            ) : (
              t('retarget.summary.none')
            )}
          </span>
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!changed.length || busy || checked.loading}
            onClick={() => void apply()}
          >
            {busy && <Spinner size={12} />}
            {t('retarget.apply', { target: framework })}
          </button>
        </>
      }
    >
      <div className="retarget-top">
        <label className="field-label" htmlFor="retarget-target">
          {t('retarget.target')}
        </label>
        <Select
          id="retarget-target"
          value={framework}
          aria-label={t('retarget.target')}
          disabled={!facts || busy}
          options={targetOptions}
          onChange={setFramework}
        />
        <Segmented<RetargetMode>
          aria-label={t('retarget.mode.label')}
          value={mode}
          onChange={setMode}
          options={(['upgrade', 'replace', 'add'] as const).map((value) => ({
            value,
            label: t(`retarget.mode.${value}`),
            title: t(`retarget.mode.${value}Tip`),
          }))}
        />
      </div>

      {warnings.map((warning) => (
        <SdkAlert
          key={warning.kind}
          warning={warning}
          accepted={acceptGlobalJson}
          onAccept={setAcceptGlobalJson}
          t={t}
        />
      ))}
      {legacyLeft > 0 && (
        <p className="retarget-alert info">
          <Info size={14} />
          <span>{t('retarget.legacyLeft', { count: String(legacyLeft) })}</span>
        </p>
      )}
      {checked.error !== null && (
        <p className="retarget-alert" role="alert">
          <AlertTriangle size={14} />
          <span>{t('retarget.checkFailed', { error: nugetErrorText(checked.error) })}</span>
        </p>
      )}

      {!facts ? (
        <div className="props-loading">
          {failure ? (
            <p role="alert">
              {t('retarget.loadFailed')} — {retargetErrorText(failure)}
            </p>
          ) : (
            <>
              <Spinner />
              <span className="faint">{t('retarget.loading')}</span>
            </>
          )}
        </div>
      ) : (
        <ul className="retarget-list" aria-label={t('retarget.projects')}>
          {rows.map((row) => (
            <ProjectRow
              key={row.path}
              row={row}
              target={framework}
              checked={selected.has(row.path)}
              onToggle={(on) => setSelected(toggleRow(selected, rows, row.path, on))}
              file={relative(row.definition?.file)}
              items={items.get(row.path)}
              updates={updates.keys}
              onToggleUpdate={(key, on) =>
                setUpdates({ items, keys: toggleUpdate(updates.keys, items, key, on) })
              }
              disabled={busy}
              t={t}
            />
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Targets grouped by family, with the SDK that builds each .NET version. */
function optionsOf(choices: TargetChoice[], t: Translate): SelectItem<string>[] {
  const out: SelectItem<string>[] = [];
  let family = '';
  for (const choice of choices) {
    if (choice.family !== family) {
      family = choice.family;
      out.push(`#${t(`retarget.families.${choice.family}`)}`);
    }
    out.push({
      value: choice.framework,
      label: choice.framework,
      hint: choice.missingSdk
        ? t('retarget.sdkMissing')
        : choice.sdk
          ? t('retarget.sdkOf', { version: choice.sdk })
          : undefined,
    });
  }
  return out;
}

/** `nuget/frameworkCheck` of the projects that change, debounced and cancelled when replaced. */
function usePackageCheck(
  tabId: string,
  workspace: Workspace | null | undefined,
  rows: RetargetRow[],
) {
  const projects = useMemo(() => checkProjects(rows), [rows]);
  const key = JSON.stringify(projects);
  const [state, setState] = useState<{
    key: string;
    projects: CheckedProject[] | null;
    error: unknown;
  }>({
    key: '',
    projects: null,
    error: null,
  });
  useEffect(() => {
    if (!workspace || !projects.length || workspace.kind === 'folder') return;
    const requestId = newRequestId();
    let cancelled = false;
    const timer = setTimeout(() => {
      nugetCall(
        tabId,
        workspace,
        'nuget/frameworkCheck',
        {
          root: workspace.root,
          solutionPath:
            workspace.kind === 'sln' || workspace.kind === 'slnx' ? workspace.path : undefined,
          projects,
        },
        requestId,
      ).then(
        (result) => !cancelled && setState({ key, projects: result.projects, error: null }),
        (error: unknown) => !cancelled && setState({ key, projects: null, error }),
      );
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void backend.nugetCancel(requestId).catch(() => {});
    };
    // React tip: `key` stands for `projects` (a new array with the same content asks nothing).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, workspace?.path, key]);
  const current = state.key === key;
  return {
    loading: projects.length > 0 && !current,
    projects: current ? state.projects : null,
    error: current ? state.error : null,
  };
}

function SdkAlert({
  warning,
  accepted,
  onAccept,
  t,
}: {
  warning: SdkWarning;
  accepted: boolean;
  onAccept: (on: boolean) => void;
  t: Translate;
}) {
  return (
    <div className="retarget-alert" role="note">
      <AlertTriangle size={14} />
      <div>
        {warning.kind === 'noSdk' ? (
          <span>
            {t(warning.newest ? 'retarget.sdk.noSdk' : 'retarget.sdk.noSdkAtAll', {
              required: String(warning.required),
              newest: warning.newest ?? '',
            })}
          </span>
        ) : (
          <>
            <span>
              {t('retarget.sdk.globalJson', {
                pinned: warning.pinned,
                rollForward: warning.rollForward ?? 'latestPatch',
                required: String(warning.required),
              })}
            </span>
            {warning.proposal && (
              <label className="retarget-check">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => onAccept(e.target.checked)}
                />
                {t('retarget.sdk.update', { version: warning.proposal })}
              </label>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const STATUS_TEXT: Partial<Record<RetargetRow['status'], MessageKey>> = {
  unchanged: 'retarget.status.unchanged',
  'other-family': 'retarget.status.otherFamily',
  'legacy-conversion': 'retarget.status.legacyConversion',
  'legacy-multi': 'retarget.status.legacyMulti',
  conflict: 'retarget.status.conflict',
  error: 'retarget.status.error',
};

function ProjectRow({
  row,
  target,
  checked,
  onToggle,
  file,
  items,
  updates,
  onToggleUpdate,
  disabled,
  t,
}: {
  row: RetargetRow;
  target: string;
  checked: boolean;
  onToggle: (on: boolean) => void;
  file: string;
  items: PackageItem[] | undefined;
  updates: ReadonlySet<string>;
  onToggleUpdate: (key: string, on: boolean) => void;
  disabled: boolean;
  t: Translate;
}) {
  const changes = row.status === 'change';
  const id = `retarget-${row.path}`;
  const status = STATUS_TEXT[row.status];
  return (
    <li className={`retarget-row${changes ? '' : ' idle'}`}>
      <div className="retarget-line">
        <input
          id={id}
          type="checkbox"
          checked={changes && checked}
          disabled={!changes || disabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <label htmlFor={id} className="retarget-name ellipsis" title={row.path}>
          {row.name}
        </label>
        <span className="retarget-frameworks mono">
          {row.current.join('; ') || '—'}
          {changes && (
            <>
              <ArrowRight size={12} aria-label={t('retarget.becomes')} />
              <strong>{row.next.join('; ')}</strong>
            </>
          )}
        </span>
        <span className="retarget-file faint mono ellipsis" title={file}>
          {file}
          {row.definition?.line ? `:${row.definition.line}` : ''}
        </span>
        {row.sharedWith.length > 0 && (
          <span className="nuget-chip" data-tip={row.sharedWith.join('\n')}>
            {t('retarget.shared', { count: String(row.sharedWith.length) })}
          </span>
        )}
      </div>
      {(status || row.problem || row.notes.length > 0 || (changes && items?.length)) && (
        <ul className="retarget-details">
          {status && (
            <li
              className={
                row.status === 'legacy-conversion' ||
                row.status === 'conflict' ||
                row.status === 'error'
                  ? 'warn'
                  : ''
              }
            >
              {t(status, { target, error: row.error ?? '' })}
            </li>
          )}
          {row.problem && (
            <li className="warn">
              {t(`retarget.problems.${row.problem}`, {
                raw: row.definition?.raw ?? '',
                condition: row.definition?.condition ?? '',
              })}
            </li>
          )}
          {changes &&
            row.notes.map((note) => (
              <li key={note.kind} className="note">
                <Info size={12} />
                {note.kind === 'langDefault'
                  ? t('retarget.notes.langDefault', { from: note.from, to: note.to })
                  : note.kind === 'langPinned'
                    ? t('retarget.notes.langPinned', {
                        version: note.version,
                        defaultVersion: note.defaultVersion,
                      })
                    : t(`retarget.notes.${note.kind}`)}
              </li>
            ))}
          {changes &&
            items?.map((item) => (
              <PackageLine
                key={item.key}
                item={item}
                on={updates.has(item.key)}
                onToggle={(on) => onToggleUpdate(item.key, on)}
                disabled={disabled || !checked}
                t={t}
              />
            ))}
        </ul>
      )}
    </li>
  );
}

function PackageLine({
  item,
  on,
  onToggle,
  disabled,
  t,
}: {
  item: PackageItem;
  on: boolean;
  onToggle: (on: boolean) => void;
  disabled: boolean;
  t: Translate;
}) {
  const problem = item.status === 'incompatible' || item.status === 'fallback';
  const text =
    item.status === 'compatible'
      ? ''
      : t(`retarget.packages.${item.status}`, {
          frameworks: (item.frameworks ?? []).join(', '),
          error: item.error ?? '',
        });
  return (
    <li className={`retarget-package${problem ? ' problem' : ''}`}>
      <Package size={12} />
      <span className="mono">
        {item.id} {item.version}
      </span>
      {text && <span className={problem ? 'warn' : 'faint'}>{text}</span>}
      {item.reinstall && <span className="nuget-chip">{t('retarget.packages.reinstall')}</span>}
      {item.central && item.offer && (
        <span className="nuget-chip">{t('retarget.packages.central')}</span>
      )}
      <span className="grow" />
      {item.offer ? (
        <label className="retarget-check">
          <input
            type="checkbox"
            checked={on}
            disabled={disabled}
            onChange={(e) => onToggle(e.target.checked)}
          />
          {t(
            item.offerKind === 'update' ? 'retarget.packages.update' : 'retarget.packages.aligned',
            {
              version: item.offer,
            },
          )}
        </label>
      ) : (
        problem && <span className="faint">{t('retarget.packages.noUpdate')}</span>
      )}
    </li>
  );
}
