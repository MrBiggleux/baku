// AI exclusions (issue #72): files the AI may never read or receive, whatever the model asks
// for or the user picks. A list of `.gitignore`-style patterns (Settings › AI, and the
// workspace's `.baku/settings.json`), enforced by the tools (`read_file`, the search results,
// the places of the language servers: lib/ai/tools.ts) and by the context chips
// (lib/ai/context.ts, store/aiChat.ts). On top of it, the values of the secret settings of the
// `appsettings*.json` files are masked by their key name (`Password`, `ApiKey`, the connection
// strings…) before they leave Baku. Pure, tested (exclusions.test.ts).
import { matcher } from '../globs';

/** Patterns of a new installation: environment files, user secrets, certificates and keys. */
export const DEFAULT_AI_EXCLUSIONS: readonly string[] = ['.env*', 'secrets.json', '*.pfx', '*.key'];

/**
 * Files that hold credentials, always excluded on top of the user's list (security audit
 * 2026-11-07: a prompt injection in a README could otherwise make the model read them): package
 * manager credentials (`.npmrc`, `.yarnrc*`, `nuget.config`), keys and certificates, Git and
 * cloud credentials, Azure Functions' local settings, Terraform variables and state, publish
 * profiles, and the `.git` folder.
 */
export const SECRET_FILES: readonly string[] = [
  '.npmrc',
  '.yarnrc',
  '.yarnrc.yml',
  'nuget.config',
  '*.pem',
  '*.p12',
  '*.ppk',
  '*.snk',
  'id_rsa*',
  'id_ed25519*',
  'id_ecdsa*',
  '.git-credentials',
  '.netrc',
  '_netrc',
  'local.settings.json',
  '*.tfvars',
  '*.tfstate',
  '*.tfstate.backup',
  'kubeconfig',
  '.kube/',
  '.aws/',
  '.azure/',
  '.docker/config.json',
  '.git/',
  '*.publishsettings',
  '*.pubxml.user',
];

/**
 * Predicate of the excluded locations (`src/a.ts`, `@ui/…` for an attached folder: the folder
 * prefix is ignored, so that a pattern applies in every root). Case-insensitive: Windows and
 * macOS file systems are.
 */
export function aiExcluder(patterns: readonly string[]): (path: string) => boolean {
  const excluded = matcher([...SECRET_FILES, ...patterns], true);
  return (path) => excluded(path.replace(/^@[^/]+\/?/, ''));
}

/** Message of a tool that met an excluded file (the model is told why, not what). */
export const EXCLUDED_MESSAGE =
  'This file is excluded from AI by the user (Settings › AI › Excluded files): do not ask for it again.';

/** Names of settings whose value is a secret (`Password`, `ClientSecret`, `ApiKey`…). */
const SECRET_KEY =
  /(pass(word|wd|phrase)?|pwd|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|credential|signing[-_]?key|sas|connection[-_]?string)/i;

/** A value that is a connection string with a password in it. */
const SECRET_VALUE = /(password|pwd)\s*=/i;

/** The `appsettings*.json` files of .NET (`appsettings.Production.json`…). */
export const isAppSettings = (path: string) => /(^|\/)appsettings(\.[^/]+)?\.json$/i.test(path);

const MASK = '"***"';

/**
 * The text of an `appsettings*.json` file with the values of its secret settings masked: a key
 * named like a secret, or anything under `ConnectionStrings`; the rest (comments, layout, line
 * numbers) unchanged. Other files come back as they are. A tolerant scan (JSON with comments).
 */
export function redactSecretValues(path: string, text: string): string {
  if (!isAppSettings(path)) return text;
  // Enclosing containers: the key each one is the value of, and whether it is an array.
  const stack: { key: string | null; array: boolean }[] = [];
  let key: string | null = null;
  let afterColon = false;
  const underConnectionStrings = () =>
    stack.some((s) => s.key !== null && /^connectionstrings$/i.test(s.key));
  /** The value being read is a secret: by its key, or (an array item) by its array's key. */
  const secret = () => {
    if (underConnectionStrings()) return true;
    const top = stack[stack.length - 1];
    const name = afterColon ? key : top?.array ? top.key : null;
    return name !== null && SECRET_KEY.test(name);
  };
  const inArray = () => !afterColon && !!stack[stack.length - 1]?.array;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && (next === '/' || next === '*')) {
      // Comments as they are.
      const end = next === '/' ? text.indexOf('\n', i) : text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : next === '/' ? end : end + 2;
      out += text.slice(i, stop);
      i = stop;
      continue;
    }
    if (c === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      end = Math.min(end + 1, text.length);
      const literal = text.slice(i, end);
      if (afterColon || inArray()) {
        out += secret() ? MASK : literal;
        afterColon = false;
      } else {
        key = literal.slice(1, -1);
        out += literal;
      }
      i = end;
      continue;
    }
    if ((afterColon || inArray()) && /[-0-9tf]/.test(c)) {
      // A number, `true` or `false` (`null` stays: it hides nothing).
      const literal = /^[^,}\]\s/]+/.exec(text.slice(i))?.[0] ?? c;
      out += secret() ? MASK : literal;
      afterColon = false;
      i += literal.length;
      continue;
    }
    if (c === '{' || c === '[') {
      const owner = afterColon ? key : null;
      // A container in an array inherits nothing but the connection strings above it.
      stack.push({ key: owner, array: c === '[' });
      afterColon = false;
      key = null;
    } else if (c === '}' || c === ']') {
      stack.pop();
      key = null;
      afterColon = false;
    } else if (c === ':') afterColon = true;
    else if (c === ',') afterColon = false;
    out += c;
    i++;
  }
  return out;
}

/**
 * A line of a search result: in an `appsettings*.json` file, the value of a secret setting
 * (by its key, or a connection string with a password) masked.
 */
export function redactSecretLine(path: string, line: string): string {
  if (!isAppSettings(path)) return line;
  return line.replace(
    /("((?:[^"\\]|\\.)*)"\s*:\s*)("(?:[^"\\]|\\.)*"|[^,}\]\s]+)/g,
    (whole, head: string, name: string, value: string) =>
      SECRET_KEY.test(name) || SECRET_VALUE.test(value) ? `${head}${MASK}` : whole,
  );
}
