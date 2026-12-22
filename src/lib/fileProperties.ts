// Properties of a file of a project (build action, copy to the output, custom tool, name of an
// embedded resource): the form of the window and what it saves. Pure functions, tested; the
// workspace host reads and writes the project file (dotnet/Baku.WorkspaceHost/FileProperties.cs).
import { attachedFolderOf } from './locations';
import { projectOfFile } from './solutionEdit';
import type { FileMetadata, FileProperties, FilePropertiesEdit, SolutionNode } from './types';

/** Fields of the window; `''` is "not set", and "out of the project" for the build action. */
export interface FileForm {
  buildAction: string;
  copy: string;
  generator: string;
  namespace: string;
  logicalName: string;
}

export const EMBEDDED = 'EmbeddedResource';

/** The form of the values read; not copied is `Never`, as Visual Studio shows it. */
export const fileForm = (props: FileProperties): FileForm => ({
  buildAction: props.buildAction ?? '',
  copy: props.copyToOutputDirectory ?? 'Never',
  generator: props.generator ?? '',
  namespace: props.customToolNamespace ?? '',
  logicalName: props.logicalName ?? '',
});

const FIELDS: [keyof FileForm, FileMetadata][] = [
  ['copy', 'CopyToOutputDirectory'],
  ['generator', 'Generator'],
  ['namespace', 'CustomToolNamespace'],
  ['logicalName', 'LogicalName'],
];

/** What to save, `null` when nothing changed. A file out of the project keeps no metadata. */
export function fileEdit(before: FileForm, after: FileForm): FilePropertiesEdit | null {
  const edit: FilePropertiesEdit = {};
  if (after.buildAction !== before.buildAction) edit.buildAction = after.buildAction;
  if (after.buildAction) {
    const metadata: FilePropertiesEdit['metadata'] = {};
    for (const [field, name] of FIELDS) {
      // The host drops the name of what is no longer an embedded resource.
      if (field === 'logicalName' && after.buildAction !== EMBEDDED) continue;
      const value = after[field].trim();
      if (value !== before[field].trim()) metadata[name] = value || null;
    }
    if (Object.keys(metadata).length) edit.metadata = metadata;
  }
  return edit.buildAction === undefined && !edit.metadata ? null : edit;
}

/** Name of the resource in the assembly for the form shown; absent when it cannot be told. */
export function resourceName(props: FileProperties, form: FileForm): string | undefined {
  if (form.buildAction !== EMBEDDED) return undefined;
  const typed = form.logicalName.trim();
  if (typed) return typed;
  // As evaluated while it is unchanged (a `.resx` may be named after a class).
  return props.buildAction === EMBEDDED && !props.logicalName
    ? props.manifestName
    : props.defaultManifestName;
}

/**
 * Project whose file properties can be edited for `path`: not for the project files themselves,
 * nor for the files of an attached folder (another root than the solution's).
 */
export function projectWithFile(nodes: SolutionNode[], path: string): string | undefined {
  if (/\.(\w*proj|sln|slnx)$/i.test(path) || attachedFolderOf(path)) return undefined;
  return projectOfFile(nodes, path);
}
