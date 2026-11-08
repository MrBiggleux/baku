// Debug and Web sections of the properties window: the launch profiles of
// `Properties/launchSettings.json` (what Run and Debug start, lib/debug/launch.ts) and its IIS
// Express settings, edited as a draft and written back with the file's key order and the keys
// Baku does not edit (`dotnetRunMessages`, `inspectUri`…) kept. Pure, tested.
import { stripJsonComments } from './nesting/rules';

/** The file, relative to the project's folder. */
export const LAUNCH_SETTINGS = 'Properties/launchSettings.json';

/** Commands of a profile, as Visual Studio offers them; Baku launches the first two. */
export const LAUNCH_COMMANDS = [
  'Project',
  'Executable',
  'IISExpress',
  'IIS',
  'Docker',
  'DockerCompose',
  'WSL2',
] as const;

export interface EnvironmentRow {
  /** Stable key of the row (React list). */
  id: number;
  name: string;
  value: string;
}

export interface ProfileDraft {
  /** Stable key of the profile (React list), its name can change. */
  id: number;
  name: string;
  commandName: string;
  executablePath: string;
  commandLineArgs: string;
  workingDirectory: string;
  applicationUrl: string;
  launchBrowser: boolean;
  launchUrl: string;
  environment: EnvironmentRow[];
  /** The profile as read (key order, keys Baku does not edit); `{}` for a new one. */
  source: Record<string, unknown>;
}

/** `iisSettings`: the address and authentication of IIS Express for the IISExpress profiles. */
export interface IisDraft {
  applicationUrl: string;
  sslPort: string;
  anonymousAuthentication: boolean;
  windowsAuthentication: boolean;
}

export interface LaunchDraft {
  profiles: ProfileDraft[];
  iis: IisDraft;
  /** The file as read (`$schema`, `iisSettings`, key order); `null`: no file yet. */
  source: Record<string, unknown> | null;
  /** Line endings of the file (`\r\n` on Windows). */
  eol: '\n' | '\r\n';
}

let nextId = 1;
const newId = () => nextId++;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown) =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

const PROFILE_KEYS = [
  'commandName',
  'executablePath',
  'commandLineArgs',
  'workingDirectory',
  'launchBrowser',
  'launchUrl',
  'applicationUrl',
  'environmentVariables',
] as const;

function profileOf(name: string, source: Record<string, unknown>): ProfileDraft {
  const environment = isObject(source.environmentVariables) ? source.environmentVariables : {};
  return {
    id: newId(),
    name,
    commandName: text(source.commandName),
    executablePath: text(source.executablePath),
    commandLineArgs: text(source.commandLineArgs),
    workingDirectory: text(source.workingDirectory),
    applicationUrl: text(source.applicationUrl),
    launchBrowser: source.launchBrowser === true,
    launchUrl: text(source.launchUrl),
    environment: Object.entries(environment).map(([key, value]) => ({
      id: newId(),
      name: key,
      value: text(value),
    })),
    source,
  };
}

/**
 * The draft of a `launchSettings.json` (`null`: the project has none yet). Comments and trailing
 * commas are accepted (Visual Studio writes none); throws `invalid-data` when the file is not a
 * JSON object.
 */
export function parseLaunchSettings(content: string | null): LaunchDraft {
  if (content === null)
    return {
      profiles: [],
      iis: {
        applicationUrl: '',
        sslPort: '',
        anonymousAuthentication: true,
        windowsAuthentication: false,
      },
      source: null,
      eol: '\n',
    };
  let root: unknown;
  try {
    root = JSON.parse(stripJsonComments(content.replace(/^\uFEFF/, '')));
  } catch (error) {
    throw { code: 'invalid-data', subject: LAUNCH_SETTINGS, detail: String(error) };
  }
  if (!isObject(root)) throw { code: 'invalid-data', subject: LAUNCH_SETTINGS };
  const profiles = isObject(root.profiles) ? root.profiles : {};
  const iis = isObject(root.iisSettings) ? root.iisSettings : {};
  const express = isObject(iis.iisExpress) ? iis.iisExpress : {};
  return {
    profiles: Object.entries(profiles).map(([name, profile]) =>
      profileOf(name, isObject(profile) ? profile : {}),
    ),
    iis: {
      applicationUrl: text(express.applicationUrl),
      sslPort: text(express.sslPort),
      anonymousAuthentication: iis.anonymousAuthentication !== false,
      windowsAuthentication: iis.windowsAuthentication === true,
    },
    source: root,
    eol: content.includes('\r\n') ? '\r\n' : '\n',
  };
}

/** Sets or removes (`undefined`) a key, keeping its place; a new key goes after the others. */
function put(target: Record<string, unknown>, key: string, value: unknown) {
  if (value === undefined) delete target[key];
  else target[key] = value;
}

function profileJson(profile: ProfileDraft): Record<string, unknown> {
  const out: Record<string, unknown> = { ...profile.source };
  const had = (key: string) => key in profile.source;
  const optional = (value: string) => (value.trim() ? value : undefined);
  const environment = Object.fromEntries(
    profile.environment.filter((row) => row.name.trim()).map((row) => [row.name.trim(), row.value]),
  );
  const values: Record<(typeof PROFILE_KEYS)[number], unknown> = {
    commandName: profile.commandName || undefined,
    executablePath: optional(profile.executablePath),
    commandLineArgs: optional(profile.commandLineArgs),
    workingDirectory: optional(profile.workingDirectory),
    // A false switch is written only when the file already says it.
    launchBrowser:
      profile.launchBrowser || had('launchBrowser') ? profile.launchBrowser : undefined,
    launchUrl: optional(profile.launchUrl),
    applicationUrl: optional(profile.applicationUrl),
    environmentVariables: Object.keys(environment).length ? environment : undefined,
  };
  for (const key of PROFILE_KEYS) put(out, key, values[key]);
  return out;
}

function iisJson(draft: LaunchDraft): Record<string, unknown> | undefined {
  const source = isObject(draft.source?.iisSettings) ? draft.source.iisSettings : undefined;
  const { iis } = draft;
  const port = iis.sslPort.trim();
  // No settings in the file and none given: none written.
  if (!source && !iis.applicationUrl.trim() && !port && !iis.windowsAuthentication)
    return undefined;
  const out: Record<string, unknown> = { ...(source ?? {}) };
  put(out, 'windowsAuthentication', iis.windowsAuthentication);
  put(out, 'anonymousAuthentication', iis.anonymousAuthentication);
  const express: Record<string, unknown> = {
    ...(isObject(source?.iisExpress) ? source.iisExpress : {}),
  };
  put(express, 'applicationUrl', iis.applicationUrl.trim() || undefined);
  put(express, 'sslPort', port ? (/^\d+$/.test(port) ? Number(port) : port) : undefined);
  put(out, 'iisExpress', express);
  return out;
}

/** The file's text, indented by two spaces as Visual Studio writes it. */
export function serializeLaunchSettings(draft: LaunchDraft): string {
  const root: Record<string, unknown> = draft.source
    ? { ...draft.source }
    : { $schema: 'https://json.schemastore.org/launchsettings.json' };
  put(
    root,
    'profiles',
    Object.fromEntries(
      draft.profiles.map((profile) => [profile.name.trim(), profileJson(profile)]),
    ),
  );
  put(root, 'iisSettings', iisJson(draft));
  return `${JSON.stringify(root, null, 2)}\n`.replace(/\n/g, draft.eol);
}

/** `Profile`, else `Profile 2`, `Profile 3`… among the names given (any case). */
export function uniqueName(base: string, names: readonly string[]): string {
  const taken = new Set(names.map((n) => n.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

/** A new profile: the project (`dotnet run`), or a program to start. */
export function newProfile(name: string, commandName: 'Project' | 'Executable'): ProfileDraft {
  return { ...profileOf(name, {}), commandName };
}

/** A copy of a profile under a new name. */
export function copyProfile(profile: ProfileDraft, name: string): ProfileDraft {
  return {
    ...profile,
    id: newId(),
    name,
    environment: profile.environment.map((row) => ({ ...row, id: newId() })),
  };
}

export const environmentRow = (): EnvironmentRow => ({ id: newId(), name: '', value: '' });

export type LaunchProblem =
  | { kind: 'profile-empty' | 'profile-duplicate'; profile: number }
  | { kind: 'variable-duplicate'; profile: number; row: number }
  | { kind: 'ssl-port' };

/** What keeps the draft from being written: names missing or taken twice, a wrong port. */
export function launchProblems(draft: LaunchDraft): LaunchProblem[] {
  const problems: LaunchProblem[] = [];
  const seen = new Set<string>();
  for (const profile of draft.profiles) {
    const name = profile.name.trim().toLowerCase();
    if (!name) problems.push({ kind: 'profile-empty', profile: profile.id });
    else if (seen.has(name)) problems.push({ kind: 'profile-duplicate', profile: profile.id });
    seen.add(name);
    const variables = new Set<string>();
    for (const row of profile.environment) {
      const key = row.name.trim();
      if (!key) continue;
      // Environment variables have no case on Windows.
      if (variables.has(key.toLowerCase()))
        problems.push({ kind: 'variable-duplicate', profile: profile.id, row: row.id });
      variables.add(key.toLowerCase());
    }
  }
  const port = draft.iis.sslPort.trim();
  if (port && !(/^\d+$/.test(port) && Number(port) <= 65535)) problems.push({ kind: 'ssl-port' });
  return problems;
}

/** The profiles Baku runs (Run and Debug): the project or a program. */
export const isLaunchable = (commandName: string) =>
  commandName === 'Project' || commandName === 'Executable';
