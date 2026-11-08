import { describe, expect, it } from 'vitest';
import { findRegexes, patternOffset, regexAt } from './locate';

const CS = `using System.Text.RegularExpressions;
partial class Orders
{
    private static readonly Regex Sku = new Regex(@"^[A-Z]{2}-\\d{3}$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static Regex Short = new(@"^\\w$", RegexOptions.Multiline);
    [GeneratedRegex("(?<year>\\\\d{4})-(?<month>\\\\d{2})")]
    private static partial Regex Month();
    [RegularExpression(@"^\\d{5}$")] public string Zip { get; set; } = "";
    bool Ok(string s) => Regex.IsMatch(s.Trim(), "^\\\\w+$") && s != "not a regex";
    string Clean(string s) => Regex.Replace(s, @"(\\w+)@(\\w+)", "$2 at $1");
    // lang=regex
    const string Pattern = @"\\b\\w+\\b";
    char quote = '"';
    string Interpolated(int n) => Regex.Match("x", $"a{n}").Value;
}`;

describe('regular expressions in code', () => {
  it('finds the patterns of C# and their options', () => {
    const found = findRegexes(CS, 'csharp');
    expect(found.map((f) => [f.pattern, f.role, f.encoding])).toEqual([
      ['^[A-Z]{2}-\\d{3}$', 'pattern', 'cs-verbatim'],
      ['^\\w$', 'pattern', 'cs-verbatim'],
      ['(?<year>\\d{4})-(?<month>\\d{2})', 'pattern', 'cs-regular'],
      ['^\\d{5}$', 'pattern', 'cs-verbatim'],
      ['^\\w+$', 'pattern', 'cs-regular'],
      ['(\\w+)@(\\w+)', 'pattern', 'cs-verbatim'],
      ['$2 at $1', 'replacement', 'cs-regular'],
      ['\\b\\w+\\b', 'pattern', 'cs-verbatim'],
    ]);
    expect(found[0].options).toMatchObject({ ignoreCase: true, multiline: false });
    expect(found[0].optionsText).toBe('RegexOptions.IgnoreCase | RegexOptions.Compiled');
    expect(found[1].options.multiline).toBe(true);
    expect(found[3].anchored).toBe(true);
    expect(found[6].patternIndex).toBe(5);
    // Offsets: `\\d` of the regular string maps to its first backslash.
    const month = found[2];
    const d = month.pattern.indexOf('\\d');
    expect(CS.slice(month.map[d], month.map[d] + 3)).toBe('\\\\d');
    expect(regexAt(found, month.map[d])).toBe(month);
    expect(patternOffset(month, month.map[d] + 2)).toBe(d + 1);
  });

  it('finds the patterns of TypeScript, Angular and HTML', () => {
    const ts = `const a = x / 2 / y;
const re = /^(\\d+)\\/(\\d+)$/gi;
const s = text.replace(/(\\w+)-(\\w+)/g, '$2_$1');
const r = new RegExp('^\\\\d+\\d$', 'm');
form = new FormControl('', Validators.pattern('[A-Z]{3}'));
if (ok) return /end$/.test(v);`;
    const found = findRegexes(ts, 'typescript');
    expect(found.map((f) => [f.pattern, f.role, f.optionsText])).toEqual([
      ['^(\\d+)\\/(\\d+)$', 'pattern', 'gi'],
      ['(\\w+)-(\\w+)', 'pattern', 'g'],
      ['$2_$1', 'replacement', ''],
      ['^\\d+d$', 'pattern', 'm'],
      ['[A-Z]{3}', 'pattern', ''],
      ['end$', 'pattern', ''],
    ]);
    expect(found[3].lost).toEqual([{ offset: ts.indexOf("\\d$'"), char: 'd' }]);
    expect(found[4].anchored).toBe(true);
    const html = `<input pattern="[0-9]{5}" /><input ng-pattern="/^\\d+$/i" ng-model="x">`;
    expect(
      findRegexes(html, 'html').map((f) => [f.pattern, f.optionsText, f.anchored ?? false]),
    ).toEqual([
      ['[0-9]{5}', '', true],
      ['^\\d+$', 'i', false],
    ]);
  });
});
