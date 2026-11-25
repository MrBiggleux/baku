// npm version ranges (node-semver's grammar): `^1.2.3`, `~1.2`, `1.x`, `>=1.0.0 <2.0.0`,
// `1.2.3 - 2.0.0`, `a || b`. Enough to tell whether an installed version is in an advisory's
// `vulnerable_versions` (the npm package manager's vulnerabilities). Pure and tested.

type Version = [number, number, number, string];

function parse(version: string): Version | null {
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?\s*$/.exec(
    version,
  );
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ''] : null;
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++)
    if (a[i] !== b[i]) return (a[i] as number) < (b[i] as number) ? -1 : 1;
  if (a[3] === b[3]) return 0;
  if (!a[3]) return 1;
  if (!b[3]) return -1;
  const x = a[3].split('.');
  const y = b[3].split('.');
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const numeric = /^\d+$/.test(x[i]) && /^\d+$/.test(y[i]);
    const d = numeric ? Number(x[i]) - Number(y[i]) : x[i] < y[i] ? -1 : x[i] > y[i] ? 1 : 0;
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

type Comparator = { op: '<' | '<=' | '>' | '>=' | '='; version: Version };

/** `1.2` → its parts, with `x` / `*` / missing as `null`. */
function partial(text: string): { parts: (number | null)[]; pre: string } {
  const m =
    /^v?(\d+|x|X|\*)?(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(
      text.trim(),
    );
  if (!m) return { parts: [null, null, null], pre: '' };
  const value = (p: string | undefined) =>
    p === undefined || /^[xX*]$/.test(p) ? null : Number(p);
  return { parts: [value(m[1]), value(m[2]), value(m[3])], pre: m[4] ?? '' };
}

const v = (a: number, b: number, c: number, pre = ''): Version => [a, b, c, pre];

/** The comparators of one primitive (`^1.2.3`, `~1.2`, `1.x`, `>=1.0.0`, `1.2.3`). */
function comparators(token: string): Comparator[] {
  const m = /^(\^|~>?|<=|>=|<|>|=)?\s*(.*)$/.exec(token.trim())!;
  const op = m[1] ?? '';
  const { parts, pre } = partial(m[2]);
  const [major, minor, patch] = parts;
  if (major === null) return op === '<' || op === '>' ? [{ op: '<', version: v(0, 0, 0) }] : [];
  const lower = v(major, minor ?? 0, patch ?? 0, pre);
  switch (op) {
    case '^': {
      const upper =
        major > 0 || minor === null
          ? v(major + 1, 0, 0)
          : minor > 0 || patch === null
            ? v(0, minor + 1, 0)
            : v(0, 0, patch + 1);
      return [
        { op: '>=', version: lower },
        { op: '<', version: upper },
      ];
    }
    case '~':
    case '~>': {
      const upper = minor === null ? v(major + 1, 0, 0) : v(major, minor + 1, 0);
      return [
        { op: '>=', version: lower },
        { op: '<', version: upper },
      ];
    }
    case '':
    case '=': {
      if (minor === null)
        return [
          { op: '>=', version: lower },
          { op: '<', version: v(major + 1, 0, 0) },
        ];
      if (patch === null)
        return [
          { op: '>=', version: lower },
          { op: '<', version: v(major, minor + 1, 0) },
        ];
      return [{ op: '=', version: lower }];
    }
    case '>':
      // `>1.2`: above every 1.2.x.
      if (patch === null)
        return [
          { op: '>=', version: minor === null ? v(major + 1, 0, 0) : v(major, minor + 1, 0) },
        ];
      return [{ op: '>', version: lower }];
    case '<=':
      if (patch === null)
        return [{ op: '<', version: minor === null ? v(major + 1, 0, 0) : v(major, minor + 1, 0) }];
      return [{ op: '<=', version: lower }];
    default:
      return [{ op: op as Comparator['op'], version: lower }];
  }
}

function test(version: Version, c: Comparator): boolean {
  const d = compare(version, c.version);
  switch (c.op) {
    case '<':
      return d < 0;
    case '<=':
      return d <= 0;
    case '>':
      return d > 0;
    case '>=':
      return d >= 0;
    default:
      return d === 0;
  }
}

/** Does `version` satisfy `range`? An unreadable version or range never does. */
export function satisfies(version: string, range: string): boolean {
  const parsed = parse(version);
  if (!parsed) return false;
  return range.split('||').some((set) => {
    const text = set.trim();
    if (!text || text === '*' || text === 'x') return true;
    // `1.2.3 - 2.3.4`: inclusive bounds.
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
    const tokens = hyphen
      ? [`>=${hyphen[1]}`, `<=${hyphen[2]}`]
      : text.replace(/(<=|>=|<|>|=|\^|~>?)\s+/g, '$1').split(/\s+/);
    const all = tokens.flatMap(comparators);
    return all.length > 0 && all.every((c) => test(parsed, c));
  });
}
