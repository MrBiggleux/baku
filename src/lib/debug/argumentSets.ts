// Argument sets of a startup project: named command lines kept beside the launch profile, so
// that a console application or a service can be started without arguments, with the profile's
// (`commandLineArgs` of `launchSettings.json`, as Visual Studio does), or with one of several
// sets, switched from the title bar; "Run every argument set" starts them one after the other.
// They are personal (saved with Baku's state, by workspace and project), never written in the
// project. Pure functions, tested in argumentSets.test.ts.
import { parseArgs } from '../tasks';

export interface ArgumentSet {
  /** Stable identifier (the name can change). */
  id: string;
  name: string;
  /** The command line, as typed (quotes kept): split by `parseArgs` when started. */
  args: string;
}

/** What F5 and Ctrl+F5 pass: the profile's arguments, none, or a set. */
export type ArgumentChoice = 'profile' | 'none' | `set:${string}`;

export interface ProjectArguments {
  sets: readonly ArgumentSet[];
  choice: ArgumentChoice;
}

export const NO_PROJECT_ARGUMENTS: ProjectArguments = { sets: [], choice: 'profile' };

/** Key of a project's sets: the workspace (its path) and the project (relative path). */
export const argumentsKey = (workspace: string, project: string) => `${workspace}\n${project}`;

export const setChoice = (id: string): ArgumentChoice => `set:${id}`;

/** The chosen set, while it exists. */
export function chosenSet(project: ProjectArguments): ArgumentSet | null {
  const { choice, sets } = project;
  if (!choice.startsWith('set:')) return null;
  return sets.find((s) => s.id === choice.slice('set:'.length)) ?? null;
}

/**
 * The arguments that replace the launch profile's: `null` keeps the profile's (its choice, or a
 * set that no longer exists), `[]` starts the program without any.
 */
export function chosenArgs(project: ProjectArguments): string[] | null {
  if (project.choice === 'none') return [];
  const set = chosenSet(project);
  return set ? parseArgs(set.args) : null;
}

let counter = 0;
/** A new identifier, unique in this session and across sessions (time-based). */
export const newSetId = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

/** `base`, else `base 2`, `base 3`… among the names given (any case). */
export function uniqueSetName(base: string, names: readonly string[]): string {
  const taken = new Set(names.map((n) => n.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

export type ArgumentSetProblem = { kind: 'noName' | 'duplicate'; id: string };

/** What keeps the sets from being saved: a name missing, or taken twice (any case). */
export function setProblems(sets: readonly ArgumentSet[]): ArgumentSetProblem[] {
  const problems: ArgumentSetProblem[] = [];
  const seen = new Set<string>();
  for (const set of sets) {
    const name = set.name.trim().toLowerCase();
    if (!name) problems.push({ kind: 'noName', id: set.id });
    else if (seen.has(name)) problems.push({ kind: 'duplicate', id: set.id });
    seen.add(name);
  }
  return problems;
}

/**
 * The sets as saved (names trimmed) and the choice that still makes sense: a removed set falls
 * back to the profile's arguments.
 */
export function savedArguments(
  sets: readonly ArgumentSet[],
  choice: ArgumentChoice,
): ProjectArguments {
  const clean = sets.map((s) => ({ ...s, name: s.name.trim() }));
  const kept = !choice.startsWith('set:') || clean.some((s) => setChoice(s.id) === choice);
  return { sets: clean, choice: kept ? choice : 'profile' };
}

/** A set moved up (`-1`) or down (`1`) in the list; unchanged at either end. */
export function moved<T>(list: readonly T[], index: number, step: -1 | 1): T[] {
  const to = index + step;
  if (index < 0 || to < 0 || to >= list.length) return [...list];
  const out = [...list];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

/** Name of a run's Output channel: the project, and the set when there is one. */
export const runName = (project: string, set: ArgumentSet | null) =>
  set ? `${project} · ${set.name}` : project;
