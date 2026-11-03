// References of a project changed from the explorer (issue #65): the workspace host writes the
// project file with its formatting kept (`project/setProperties`, as the properties window of
// issue #33), then the packages are restored (Output panel) and the projects evaluated again,
// so that the Dependencies node follows. Failures are notified.
import { t } from '../i18n';
import { useDotnet } from '../store/dotnet';
import { useNuget } from '../store/nuget';
import { attempt, notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { backend } from './backend';
import { askConfirm } from './confirm';
import { dirOf } from './explorerTree';
import { absoluteProject, relativeProject } from './nuget/packages';
import { projectName, relativePath } from './references';
import type { ProjectEdit } from './types';

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** Restores the project's packages (its style when the NuGet manager knows it). */
function restore(tabId: string, root: string, project: string) {
  const nuget = useNuget.getState();
  const known = nuget.of(tabId).projects?.find((p) => relativeProject(root, p.path) === project);
  return nuget.restore(tabId, [
    known ?? {
      path: absoluteProject(root, project),
      style: 'packageReference',
      targetFrameworks: [],
      packages: [],
    },
  ]);
}

/** Writes the edit, then restores and evaluates again; false when it failed (notified). */
async function edit(
  tabId: string,
  project: string,
  change: Partial<ProjectEdit>,
  failure: string,
  success: string,
): Promise<boolean> {
  const workspace = workspaceOf(tabId);
  if (!workspace || workspace.kind === 'folder') return false;
  const result = await attempt(failure, () =>
    backend.setProjectProperties(tabId, workspace.path, project, {
      changes: [],
      addReferences: [],
      removeReferences: [],
      ...change,
    }),
  );
  if (!result) return false;
  notify.success(success, undefined, { source: workspace.name });
  await restore(tabId, workspace.root, project);
  useDotnet.getState().evaluate(tabId, workspace, true);
  return true;
}

/** References projects of the solution (paths relative to the root). */
export function addProjectReferences(tabId: string, project: string, targets: string[]) {
  const name = projectName(project);
  return edit(
    tabId,
    project,
    { addReferences: targets.map((target) => relativePath(dirOf(project), target)) },
    t('references.failed.add', { project: name }),
    t('references.added', { count: String(targets.length), project: name }),
  );
}

/**
 * References assembly files: relative to the root (suggestions of the workspace) or absolute
 * (the system dialog); the host writes their `HintPath` relative to the project.
 */
export function addAssemblyReferences(tabId: string, project: string, files: string[]) {
  const name = projectName(project);
  const absolute = (file: string) => /^([a-z]:)?[\\/]/i.test(file);
  return edit(
    tabId,
    project,
    {
      addAssemblies: files.map((file) =>
        absolute(file) ? file : relativePath(dirOf(project), file),
      ),
    },
    t('references.failed.add', { project: name }),
    t('references.added', { count: String(files.length), project: name }),
  );
}

/** Removes a project reference (`target` relative to the root) after a confirmation. */
export async function removeProjectReference(tabId: string, project: string, target: string) {
  const name = projectName(target);
  if (!(await confirmRemove(project, name))) return false;
  return edit(
    tabId,
    project,
    { removeReferences: [relativePath(dirOf(project), target)] },
    t('references.failed.remove', { project: projectName(project) }),
    t('references.removed', { name, project: projectName(project) }),
  );
}

/** Removes an assembly or COM reference (`include` as written) after a confirmation. */
export async function removeAssemblyReference(
  tabId: string,
  project: string,
  include: string,
  name: string,
) {
  if (!(await confirmRemove(project, name))) return false;
  return edit(
    tabId,
    project,
    { removeAssemblies: [include] },
    t('references.failed.remove', { project: projectName(project) }),
    t('references.removed', { name, project: projectName(project) }),
  );
}

function confirmRemove(project: string, name: string) {
  return askConfirm({
    title: t('references.confirmRemove.title', { name }),
    message: t('references.confirmRemove.message', { name, project: projectName(project) }),
    confirmLabel: t('references.confirmRemove.confirm'),
    danger: true,
  });
}
