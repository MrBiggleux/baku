// Entity Framework documents of the editor area (ADR 0018): a context's model, or an `.edmx`
// file read as a model, opened as a tab like a file. Their paths are virtual (`ef:` prefix):
// the editor shows the EF view for them, never Monaco, and they are not restored with the
// session (the model needs a build and the probe).
import type { EfDiscovery, EfProject } from './types';

export const EF_PREFIX = 'ef:';

export type EfDocument =
  /** `ef:context:<project>#<Context>`: a context of a project (relative project path). */
  | { kind: 'context'; project: string; context: string }
  /** `ef:edmx:<path>`: an `.edmx` file of the workspace. */
  | { kind: 'edmx'; path: string };

export const isEfDocument = (path: string) => path.startsWith(EF_PREFIX);

export function efDocumentPath(doc: EfDocument): string {
  return doc.kind === 'context'
    ? `${EF_PREFIX}context:${doc.project}#${doc.context}`
    : `${EF_PREFIX}edmx:${doc.path}`;
}

export function parseEfDocument(path: string): EfDocument | null {
  if (!isEfDocument(path)) return null;
  const rest = path.slice(EF_PREFIX.length);
  if (rest.startsWith('edmx:')) return { kind: 'edmx', path: rest.slice(5) };
  if (!rest.startsWith('context:')) return null;
  const body = rest.slice(8);
  const at = body.lastIndexOf('#');
  if (at <= 0 || at === body.length - 1) return null;
  return { kind: 'context', project: body.slice(0, at), context: body.slice(at + 1) };
}

/** Title of the tab: the context, or the `.edmx` file name. */
export function efDocumentTitle(path: string): string {
  const doc = parseEfDocument(path);
  if (!doc) return path;
  return doc.kind === 'context' ? doc.context : (doc.path.split('/').pop() ?? doc.path);
}

/** Key of a context in the store: `<project>#<Context>`. */
export const contextKey = (project: string, context: string) => `${project}#${context}`;

/**
 * Startup project of a project of contexts, as Visual Studio's "Default project" / "Startup
 * project" pair: the chosen one (any project, as `dotnet ef --startup-project`: the probe says
 * when it is no application), else the project itself when it is an application, else an
 * application that references it, else the first application of the workspace, else itself.
 */
export function defaultStartup(
  discovery: EfDiscovery,
  project: string,
  chosen?: string | null,
): string {
  const projects = discovery.projects;
  if (chosen && projects.some((p) => p.path === chosen)) return chosen;
  const self = projects.find((p) => p.path === project);
  if (self?.executable) return project;
  const referencing = projects.find((p) => p.executable && p.references.includes(project));
  if (referencing) return referencing.path;
  return projects.find((p) => p.executable)?.path ?? project;
}

/** Projects that hold contexts (EF packages), in workspace order. */
export const efProjects = (discovery: EfDiscovery): EfProject[] =>
  discovery.projects.filter((p) => p.framework);

/** `dotnet-ef` version to offer: the project's EF Core version (`8.0.11`), when it is one. */
export function toolVersionFor(project: EfProject | undefined): string | null {
  const version = project?.designVersion ?? project?.efVersion;
  return project?.framework === 'core' && version && /^\d+\.\d+\.\d+/.test(version)
    ? version
    : null;
}

/** The tool's major version differs from the project's EF Core: `dotnet ef` warns or fails. */
export function toolMismatch(toolVersion: string | undefined, efVersion: string | undefined) {
  if (!toolVersion || !efVersion) return false;
  return toolVersion.split('.')[0] !== efVersion.split('.')[0];
}
