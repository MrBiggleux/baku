// Settings › Prerequisites: the tools Baku and the projects need (lib/prerequisites.ts), found
// or not on this machine (`baku_core::prerequisites`), those the open workspace needs first,
// and Install / Update: a package manager command run in the Output panel, or, when it needs
// administrator rights, copied for a terminal. The tools Baku downloads itself (language
// servers, debuggers) are listed below, with their state.
import {
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { startupProjects } from '../../lib/debug/launch';
import {
  commandText,
  currentPlatform,
  PREREQUISITES,
  requiredBy,
  stateOf,
  type InstallStep,
  type PrerequisiteDef,
  type PrerequisiteId,
  type WorkspaceTraits,
} from '../../lib/prerequisites';
import type { PrerequisiteProbe, ToolStatus } from '../../lib/types';
import { useBoards } from '../../store/boards';
import { useDotnet } from '../../store/dotnet';
import { useLayout } from '../../store/layout';
import { useOutput } from '../../store/output';
import { useSettingsDialog } from '../../store/settingsDialog';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { NetfxDiagnostic } from './NetfxDiagnostic';
import '../../styles/prerequisites.css';

const platform = currentPlatform();

/** What the active workspace has (its projects' evaluations and a few files). */
async function traitsOf(): Promise<WorkspaceTraits | null> {
  const { tabs, activeId } = useWorkspace.getState();
  const tab = tabs.find((t) => t.id === activeId);
  const workspace = tab?.workspace;
  if (!workspace) return null;
  const evaluations = Object.values(useDotnet.getState().tabs[tab.id]?.projects ?? {});
  const has = async (name: string) =>
    backend
      .findFiles([workspace.root], name, 20)
      .then((r) => r.matches.some((m) => m.path.split('/').pop()!.toLowerCase().endsWith(name)))
      .catch(() => false);
  const [packageJson, pnpmLock, yarnLock, sketch] = await Promise.all([
    has('package.json'),
    has('pnpm-lock.yaml'),
    has('yarn.lock'),
    has('.ino'),
  ]);
  const packages = (name: string) =>
    evaluations.some((e) => e.packageReferences.some((p) => p.name.toLowerCase().startsWith(name)));
  return {
    dotnet: workspace.kind !== 'folder' || evaluations.length > 0,
    packageJson,
    pnpmLock,
    yarnLock,
    efCore: packages('microsoft.entityframeworkcore'),
    aspire:
      packages('aspire.hosting') || evaluations.some((e) => /aspire\.apphost/i.test(e.sdk ?? '')),
    legacyWeb: startupProjects(workspace, useDotnet.getState().tabs[tab.id]?.projects).some(
      (p) => p.kind === 'legacy-web' || p.kind === 'web-site',
    ),
    sketch,
  };
}

interface Checked {
  probes: PrerequisiteProbe[];
  arduino: { installed: boolean; version?: string } | null;
  tools: ToolStatus[];
  needed: Set<PrerequisiteId>;
}

/** Everything the section shows, read at once. */
async function checkAll(): Promise<Checked> {
  const [probes, arduino, tools, traits] = await Promise.all([
    backend.prerequisites().catch(() => []),
    backend.boards.status().catch(() => null),
    backend.toolsStatus().catch(() => []),
    traitsOf(),
  ]);
  return { probes, arduino, tools, needed: traits ? requiredBy(traits) : new Set() };
}

export default function PrerequisitesSettings() {
  const t = useT();
  const locale = useLocale();

  // React tip: one state for one answer; the effect only subscribes to the promise (no
  // setState called synchronously in its body).
  const [checked, setChecked] = useState<Checked | null>(null);
  const [checking, setChecking] = useState(true);
  // Checked again: the .NET Framework diagnostic too.
  const [version, setVersion] = useState(0);
  const activeId = useWorkspace((s) => s.activeId);
  const apply = useCallback((answer: Checked) => {
    setChecked(answer);
    setChecking(false);
  }, []);
  useEffect(() => {
    void checkAll().then(apply);
  }, [apply]);
  const check = () => {
    setChecking(true);
    setVersion((n) => n + 1);
    void checkAll().then(apply);
  };
  const probes = checked?.probes ?? null;
  const arduino = checked?.arduino ?? null;
  const tools = checked?.tools ?? [];
  const needed = checked?.needed ?? new Set<PrerequisiteId>();

  const probeOf = (def: PrerequisiteDef): PrerequisiteProbe | undefined =>
    def.id === 'arduino-cli'
      ? arduino
        ? { id: 'git', found: arduino.installed, version: arduino.version }
        : undefined
      : probes?.find((p) => p.id === def.id);

  const run = (def: PrerequisiteDef, step: InstallStep) => {
    if (step.kind === 'link') return void backend.openUrl(step.url);
    if (step.kind === 'baku') {
      void useBoards.getState().install(useWorkspace.getState().activeId).then(check);
      return;
    }
    if (step.kind === 'terminal') {
      void navigator.clipboard.writeText(step.command);
      notify.info(t('prerequisites.copied'), step.command);
      return;
    }
    const { activeId } = useWorkspace.getState();
    // In the home folder, never in the workspace: its `.npmrc` or `nuget.config` has no say in
    // what is installed on the machine.
    const cwd = '';
    useSettingsDialog.getState().hide();
    useLayout.getState().show('output');
    void useOutput.getState().run({
      tabId: activeId,
      key: `prerequisite:${def.id}`,
      kind: 'task',
      label: t('prerequisites.channel', { name: def.name }),
      cwd,
      start: () => backend.startProcess(activeId, { program: step.program, args: step.args, cwd }),
      onExit: (exit) => {
        if (exit?.code === 0) notify.success(t('prerequisites.installed', { name: def.name }));
      },
    });
  };

  const all = PREREQUISITES.filter((d) => !d.platforms || d.platforms.includes(platform));
  const defs = all.filter((d) => !d.planned);
  const planned = all.filter((d) => d.planned);
  // The workspace's needs first, the rest after (each group in the list's order).
  const ordered = [
    ...defs.filter((d) => needed.has(d.id)),
    ...defs.filter((d) => !needed.has(d.id)),
  ];

  const renderList = (list: readonly PrerequisiteDef[]) => (
    <ul className="prerequisites-list">
      {list.map((def) => {
        const probe = probeOf(def);
        const state = probes === null ? null : stateOf(def, probe);
        const install = def.install[platform];
        const update = def.update?.[platform];
        const step = state === 'ok' ? update : install;
        return (
          <li key={def.id} className={`prerequisite state-${state ?? 'checking'}`}>
            <span className="prerequisite-icon" aria-hidden>
              {state === 'ok' ? (
                <CheckCircle2 size={18} />
              ) : state === 'old' ? (
                <CircleAlert size={18} />
              ) : state === 'missing' ? (
                <CircleDashed size={18} />
              ) : (
                <Loader2 size={18} className="spin" />
              )}
            </span>
            <div className="prerequisite-main">
              <div className="prerequisite-title">
                <strong>{def.name}</strong>
                {probe?.version && <span className="prerequisite-version">{probe.version}</span>}
                {needed.has(def.id) && (
                  <span className="prerequisite-needed">{t('prerequisites.needed')}</span>
                )}
                <span className="sr-only">
                  {state ? t(`prerequisites.states.${state}`) : t('prerequisites.checking')}
                </span>
              </div>
              <div className="prerequisite-purpose faint">
                {t(`prerequisites.purpose.${def.id}`)}
                {state === 'old' && def.minimum && (
                  <> · {t('prerequisites.minimum', { version: def.minimum })}</>
                )}
                {def.bundledWith && state === 'missing' && (
                  <>
                    {' '}
                    ·{' '}
                    {t('prerequisites.bundled', {
                      name: def.bundledWith === 'node' ? 'Node.js' : def.bundledWith,
                    })}
                  </>
                )}
              </div>
              {probe?.path && <div className="prerequisite-path faint">{probe.path}</div>}
              {def.id === 'dotnet' && probe?.versions && probe.versions.length > 1 && (
                <div className="prerequisite-path faint">
                  {t('prerequisites.sdks', { versions: probe.versions.join(', ') })}
                </div>
              )}
              {step && (step.kind === 'run' || step.kind === 'terminal') && state !== null && (
                <code className="prerequisite-command">{commandText(step)}</code>
              )}
            </div>
            <div className="prerequisite-actions">
              {step && state !== null && (
                <button
                  type="button"
                  className={`btn small${state === 'ok' ? '' : ' primary'}`}
                  onClick={() => run(def, step)}
                >
                  {step.kind === 'terminal' ? (
                    <Copy size={13} aria-hidden />
                  ) : step.kind === 'link' ? (
                    <ExternalLink size={13} aria-hidden />
                  ) : (
                    <Download size={13} aria-hidden />
                  )}{' '}
                  {step.kind === 'terminal'
                    ? t('prerequisites.copy')
                    : t(state === 'ok' ? 'prerequisites.update' : 'prerequisites.install')}
                </button>
              )}
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('prerequisites.docs', { name: def.name })}
                data-tip={t('prerequisites.docs', { name: def.name })}
                onClick={() => void backend.openUrl(def.docs)}
              >
                <ExternalLink size={14} />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="settings-section prerequisites">
      <div className="prerequisites-head">
        <p className="faint">{t('prerequisites.intro')}</p>
        <button type="button" className="btn small" disabled={checking} onClick={check}>
          {checking ? (
            <Loader2 size={13} className="spin" aria-hidden />
          ) : (
            <RefreshCw size={13} aria-hidden />
          )}{' '}
          {t('prerequisites.check')}
        </button>
      </div>
      {renderList(ordered)}
      {activeId && <NetfxDiagnostic tabId={activeId} platform={platform} version={version} />}
      <h3 className="prerequisites-subtitle">{t('prerequisites.planned')}</h3>
      <p className="faint">{t('prerequisites.plannedHint')}</p>
      {renderList(planned)}
      {tools.length > 0 && (
        <>
          <h3 className="prerequisites-subtitle">{t('prerequisites.downloaded')}</h3>
          <p className="faint">{t('prerequisites.downloadedHint')}</p>
          <ul className="prerequisites-tools">
            {tools
              .filter((tool) => tool.available)
              .map((tool) => (
                <li key={tool.name}>
                  {tool.installed ? (
                    <CheckCircle2 size={14} aria-hidden className="ok" />
                  ) : (
                    <CircleDashed size={14} aria-hidden className="faint" />
                  )}
                  <span>{tool.displayName}</span>
                  <span className="faint">{tool.version}</span>
                  <span className="faint grow-text">
                    {tool.installed
                      ? t('prerequisites.toolInstalled')
                      : t('prerequisites.toolLater', {
                          size: new Intl.NumberFormat(locale, {
                            style: 'unit',
                            unit: 'megabyte',
                            unitDisplay: 'short',
                            maximumFractionDigits: 1,
                          }).format(tool.size / 1024 / 1024),
                        })}
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
    </div>
  );
}
