// Settings of a workspace kept in its own folder (issue #72), `.baku/settings.json`, so that a
// team shares them through Git (like `.baku/tasks.json`): the exclusions of the explorer, the
// search and Go to file (`files.exclude`), and the files the AI may never read
// (`ai.exclude`), both lists of `.gitignore`-style patterns added to the user's own. Other keys
// of the file are kept as they are. Pure, tested.

export const WORKSPACE_SETTINGS_FILE = '.baku/settings.json';

export interface WorkspaceSettings {
  filesExclude: string[];
  aiExclude: string[];
}

export const EMPTY_WORKSPACE_SETTINGS: WorkspaceSettings = { filesExclude: [], aiExclude: [] };

const KEYS = { filesExclude: 'files.exclude', aiExclude: 'ai.exclude' } as const;

const patterns = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim())
    : [];

/** Text without its line and block comments (outside strings). */
function withoutComments(text: string): string {
  return text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? '');
}

function objectOf(text: string | null): Record<string, unknown> {
  if (!text?.trim()) return {};
  try {
    const value: unknown = JSON.parse(withoutComments(text));
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The settings of a `.baku/settings.json` text; an unreadable file gives none. */
export function parseWorkspaceSettings(text: string | null): WorkspaceSettings {
  const json = objectOf(text);
  return {
    filesExclude: patterns(json[KEYS.filesExclude]),
    aiExclude: patterns(json[KEYS.aiExclude]),
  };
}

/** The new text of the file: `settings` written over its previous text, other keys kept. */
export function writeWorkspaceSettings(
  previous: string | null,
  settings: WorkspaceSettings,
): string {
  const json = objectOf(previous);
  for (const [field, key] of Object.entries(KEYS) as [keyof WorkspaceSettings, string][]) {
    const list = settings[field].map((p) => p.trim()).filter(Boolean);
    if (list.length) json[key] = list;
    else delete json[key];
  }
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** Patterns of a root: the user's, then the workspace's, without repeats. */
export const mergePatterns = (...lists: readonly (readonly string[])[]) => [
  ...new Set(
    lists
      .flat()
      .map((p) => p.trim())
      .filter(Boolean),
  ),
];
