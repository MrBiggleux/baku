import type { FileTarget } from '../store/projectDialogs';
import { isUnloaded, unloadedOf } from '../store/projectLoad';
import { useWorkspace } from '../store/workspace';
import { projectWithFile } from './fileProperties';

/** The file properties window of a path of the tab, when a project it can write holds it. */
export function filePropertiesTarget(tabId: string, path: string): FileTarget | undefined {
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  const project = workspace && projectWithFile(workspace.solution.nodes, path);
  if (!project || isUnloaded(unloadedOf(workspace.root), project)) return undefined;
  return { tabId, project, file: path };
}
