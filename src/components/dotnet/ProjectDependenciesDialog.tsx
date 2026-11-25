// Project Dependencies and Build Order of a solution, as Visual Studio's dialog. The first tab
// chooses a project and the projects it is built after: its project references are checked and
// fixed (MSBuild), the others are the dependencies the solution sets (`ProjectDependencies` of a
// `.sln`, `BuildDependency` of a `.slnx`), written by the workspace host on OK; a choice that would
// make a cycle is disabled. The second tab shows the resulting build order (lib/buildOrder.ts).
import { ListOrdered } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { buildOrder, canDependOn, type OrderedProject } from '../../lib/buildOrder';
import { joinPath } from '../../lib/explorerTree';
import type { SolutionProjectInfo } from '../../lib/types';
import { useDotnet } from '../../store/dotnet';
import { useProjectDialogs } from '../../store/projectDialogs';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Segmented, Spinner } from '../ui';

type View = 'dependencies' | 'order';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

export function ProjectDependenciesDialog() {
  const t = useT();
  const target = useProjectDialogs((s) => s.dependencies);
  // React tip: the last target is kept while the dialog closes (its closing animation).
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  const tabId = shown?.tabId ?? '';
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace ?? null);
  const evaluations = useDotnet((s) => s.tabs[tabId]?.projects);
  const [loaded, setLoaded] = useState<SolutionProjectInfo[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** Dependencies being edited, by project path. */
  const [edited, setEdited] = useState<Record<string, string[]>>({});
  const [chosen, setChosen] = useState<string | null>(null);
  const [view, setView] = useState<View>('dependencies');
  const [busy, setBusy] = useState(false);
  const close = () => useProjectDialogs.getState().close();

  // React tip: state reset while rendering when the target changes; the effect only loads.
  const [openedFor, setOpenedFor] = useState(target);
  if (target !== openedFor) {
    setOpenedFor(target);
    setLoaded(null);
    setError(null);
    setEdited({});
    setChosen(target?.project ?? null);
    setView('dependencies');
  }
  useEffect(() => {
    if (!target || !workspace) return;
    let live = true;
    backend
      .solutionProjects(target.tabId, workspace.path)
      .then((projects) => live && setLoaded(projects))
      .catch((e: unknown) => live && setError(e));
    return () => {
      live = false;
    };
  }, [target, workspace]);

  // The graph: references from MSBuild (relative to each project), dependencies being edited.
  const projects: OrderedProject[] = useMemo(
    () =>
      (loaded ?? []).map((p) => {
        const evaluation = Object.entries(evaluations ?? {}).find(([path]) =>
          same(path, p.path),
        )?.[1];
        const folder = folderOf(p.path);
        return {
          path: p.path,
          name: p.name,
          dependencies: edited[p.path] ?? p.dependencies,
          references: (evaluation?.projectReferences ?? []).map((r) => joinPath(folder, r)),
        };
      }),
    [loaded, evaluations, edited],
  );

  if (!shown) return null;
  const current = projects.find((p) => same(p.path, chosen ?? '')) ?? projects[0];
  const order = buildOrder(projects);
  const changed = projects.filter((p) => {
    const before = loaded?.find((l) => l.path === p.path)?.dependencies ?? [];
    return (
      edited[p.path] !== undefined &&
      (before.length !== p.dependencies.length ||
        before.some((d) => !p.dependencies.some((e) => same(d, e))))
    );
  });

  const toggle = (project: OrderedProject, on: string, checked: boolean) =>
    setEdited((all) => ({
      ...all,
      [project.path]: checked
        ? [...project.dependencies, on]
        : project.dependencies.filter((d) => !same(d, on)),
    }));

  const save = async () => {
    if (!workspace || !changed.length) return close();
    setBusy(true);
    try {
      await backend.editSolution(
        tabId,
        workspace.path,
        changed.map((p) => ({
          op: 'setDependencies',
          project: p.path,
          dependencies: p.dependencies,
        })),
      );
      notify.success(t('dotnet.dependencies.saved', { count: changed.length }));
      close();
    } catch (e) {
      notify.error(t('dotnet.dependencies.failed'), e);
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (error) body = <p className="error">{t('dotnet.dependencies.failed')}</p>;
  else if (!loaded) body = <Spinner />;
  else if (view === 'dependencies' && current)
    body = (
      <div className="project-dependencies">
        <label className="project-dependencies-field">
          <span>{t('dotnet.dependencies.project')}</span>
          <Select
            aria-label={t('dotnet.dependencies.project')}
            value={current.path}
            options={projects.map((p) => ({ value: p.path, label: p.name }))}
            onChange={setChosen}
          />
        </label>
        <p className="faint">{t('dotnet.dependencies.dependsOn', { name: current.name })}</p>
        <ul
          className="project-dependencies-list"
          aria-label={t('dotnet.dependencies.dependsOn', { name: current.name })}
        >
          {projects
            .filter((p) => p !== current)
            .map((p) => {
              const reference = current.references.some((r) => same(r, p.path));
              const set = current.dependencies.some((d) => same(d, p.path));
              const cycle = !reference && !set && !canDependOn(projects, current.path, p.path);
              return (
                <li key={p.path} className={reference || cycle ? 'locked' : ''}>
                  <label>
                    <input
                      type="checkbox"
                      checked={reference || set}
                      disabled={reference || cycle || busy}
                      onChange={(e) => toggle(current, p.path, e.target.checked)}
                    />
                    <span className="project-dependencies-name">{p.name}</span>
                    {(reference || cycle) && (
                      <span className="faint">
                        {t(
                          reference ? 'dotnet.dependencies.reference' : 'dotnet.dependencies.cycle',
                        )}
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
        </ul>
      </div>
    );
  else
    body = (
      <div className="project-dependencies">
        <p className="faint">{t('dotnet.dependencies.orderHint')}</p>
        <ol className="project-build-order">
          {order.order.map((p) => (
            <li key={p.path}>
              <span className="project-dependencies-name">{p.name}</span>
              <span className="faint">{p.path}</span>
            </li>
          ))}
        </ol>
        {order.cycle.length > 0 && (
          <p className="error" role="alert">
            {t('dotnet.dependencies.cycleFound', {
              names: order.cycle.map((p) => p.name).join(', '),
            })}
          </p>
        )}
      </div>
    );

  return (
    <Modal
      open={!!target}
      onClose={close}
      title={t('dotnet.dependencies.title')}
      icon={<ListOrdered size={18} />}
      width={620}
      resizable="project-dependencies"
      footer={
        <>
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !loaded}
            onClick={() => void save()}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      <Segmented
        aria-label={t('dotnet.dependencies.title')}
        value={view}
        options={[
          { value: 'dependencies', label: t('dotnet.dependencies.tab') },
          { value: 'order', label: t('dotnet.dependencies.orderTab') },
        ]}
        onChange={setView}
      />
      {body}
    </Modal>
  );
}
