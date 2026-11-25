// Package references as written in the files, for the editor's versions and completion:
// `<PackageReference Include="Serilog" Version="3.1.1" />` (also `<PackageVersion>` of
// Directory.Packages.props, `Update=`, and a `<Version>` child element), and the dependencies
// of a `package.json` (`"@angular/core": "^17.3.0"`). Offsets are those of the name's and the
// version's text (inside the quotes or the element), so that the editor can point at them and
// replace them. Pure, tested.

export interface PackageRef {
  manager: 'nuget' | 'npm';
  name: string;
  nameStart: number;
  nameEnd: number;
  /** `null`: no version written (central package management, or not typed yet). */
  version: string | null;
  versionStart: number;
  versionEnd: number;
  /** npm: `dependencies`, `devDependencies`…; NuGet: the element (`PackageReference`). */
  section: string;
}

const ELEMENTS = /<(PackageReference|PackageVersion|GlobalPackageReference)\b([^>]*?)(\/?)>/g;

/** An attribute's value and where it is (in `tag`, offset `at`). */
function attribute(tag: string, at: number, name: string) {
  const m = new RegExp(`\\b${name}\\s*=\\s*(["'])([^"']*)\\1?`).exec(tag);
  if (!m) return null;
  const start = at + m.index + m[0].indexOf(m[1]) + 1;
  return { value: m[2], start, end: start + m[2].length };
}

export function findNugetReferences(xml: string): PackageRef[] {
  const out: PackageRef[] = [];
  for (const m of xml.matchAll(ELEMENTS)) {
    const at = m.index!;
    const tag = m[0];
    const name = attribute(tag, at, 'Include') ?? attribute(tag, at, 'Update');
    if (!name) continue;
    let version = attribute(tag, at, 'Version') ?? attribute(tag, at, 'VersionOverride');
    // `<PackageReference Include="X"><Version>1.0</Version></PackageReference>`.
    if (!version && !m[3]) {
      const close = xml.indexOf(`</${m[1]}>`, at);
      const body = close < 0 ? '' : xml.slice(at + tag.length, close);
      const child = /<Version>\s*([^<]*?)\s*<\/Version>/.exec(body);
      if (child) {
        const start = at + tag.length + child.index + child[0].indexOf(child[1], 9);
        version = { value: child[1], start, end: start + child[1].length };
      }
    }
    out.push({
      manager: 'nuget',
      name: name.value,
      nameStart: name.start,
      nameEnd: name.end,
      version: version?.value ?? null,
      versionStart: version?.start ?? name.end,
      versionEnd: version?.end ?? name.end,
      section: m[1],
    });
  }
  return out;
}

export const NPM_SECTIONS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

/**
 * The dependencies of a package.json, tolerant of a file being typed (an entry with no version
 * yet, a string not closed): what is read up to there.
 */
export function findNpmDependencies(json: string): PackageRef[] {
  const out: PackageRef[] = [];
  let i = 0;
  let depth = 0;
  let section: string | null = null;
  let lastKey: { value: string; start: number; end: number } | null = null;
  let expectValue = false;
  const readString = () => {
    const start = i + 1;
    let j = start;
    for (; j < json.length && json[j] !== '"' && json[j] !== '\n'; j++) if (json[j] === '\\') j++;
    i = json[j] === '"' ? j + 1 : j;
    return { value: json.slice(start, j), start, end: j };
  };
  while (i < json.length) {
    const c = json[i];
    if (c === '"') {
      const s = readString();
      if (expectValue) {
        if (depth === 2 && section && lastKey)
          out.push({
            manager: 'npm',
            name: lastKey.value,
            nameStart: lastKey.start,
            nameEnd: lastKey.end,
            version: s.value,
            versionStart: s.start,
            versionEnd: s.end,
            section,
          });
        expectValue = false;
        lastKey = null;
      } else {
        lastKey = s;
        // A name typed alone (no `:` yet) is a dependency being written.
        if (depth === 2 && section && !/^\s*:/.test(json.slice(i)))
          out.push({
            manager: 'npm',
            name: s.value,
            nameStart: s.start,
            nameEnd: s.end,
            version: null,
            versionStart: s.end,
            versionEnd: s.end,
            section,
          });
      }
      continue;
    }
    if (c === ':') expectValue = true;
    else if (c === ',') {
      expectValue = false;
      lastKey = null;
    } else if (c === '{' || c === '[') {
      if (depth === 1 && c === '{' && lastKey && NPM_SECTIONS.includes(lastKey.value))
        section = lastKey.value;
      depth++;
      expectValue = false;
      lastKey = null;
    } else if (c === '}' || c === ']') {
      depth--;
      if (depth <= 1) section = null;
    } else if (/[^\s]/.test(c) && expectValue) {
      // A number or a literal as a value: not a dependency.
      expectValue = false;
    }
    i++;
  }
  return out;
}

/** What is at an offset: the name or the version of a reference. */
export function referenceAt(refs: readonly PackageRef[], offset: number) {
  for (const ref of refs) {
    if (offset >= ref.nameStart && offset <= ref.nameEnd) return { ref, part: 'name' as const };
    if (ref.version !== null && offset >= ref.versionStart && offset <= ref.versionEnd)
      return { ref, part: 'version' as const };
  }
  return null;
}

/** The files whose references Baku knows. */
export function packageFileKind(path: string): 'nuget' | 'npm' | null {
  const name = path.split('/').pop() ?? '';
  if (/\.(csproj|fsproj|vbproj|props|targets)$/i.test(name)) return 'nuget';
  if (name === 'package.json') return 'npm';
  return null;
}
