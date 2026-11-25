import { describe, expect, it } from 'vitest';
import doc from '../../docs/licenses.md?raw';
import inventory from './thirdParty.generated.json';
import {
  filterLibraries,
  licenseCounts,
  licenseFamily,
  parseLicensesDoc,
  plainCell,
} from './licenses';

describe('parseLicensesDoc', () => {
  it('reads the shipped components of each section, without plans and exclusions', () => {
    const sections = parseLicensesDoc(`# T
## Bundled in the installer
| Component | Use | Licence | Status | Notes |
| --- | --- | --- | --- | --- |
| **Tauri 2** | Shell | MIT / Apache-2.0 | ✅ | \`a\\|b\` |
| Old | x | GPL | ⛔ | no |
## Planned for part 2
| Component | Use | Licence | Status |
| --- | --- | --- | --- |
| Later | x | MIT | ✅ |
`);
    expect(sections).toEqual([
      {
        title: 'Bundled in the installer',
        rows: [
          {
            name: 'Tauri 2',
            use: 'Shell',
            license: 'MIT / Apache-2.0',
            status: '✅',
            notes: 'a|b',
          },
        ],
      },
    ]);
  });
  it('reads the real docs/licenses.md', () => {
    const sections = parseLicensesDoc(doc);
    const titles = sections.map((s) => s.title);
    expect(titles[0]).toBe('Bundled in the installer');
    expect(titles.some((t) => /^Planned|^Excluded/.test(t))).toBe(false);
    const all = sections.flatMap((s) => s.rows);
    expect(all.length).toBeGreaterThan(40);
    expect(all.every((r) => r.name)).toBe(true);
    expect(all.filter((r) => r.license).length / all.length).toBeGreaterThan(0.7);
  });
  it('unwraps markdown', () => {
    expect(plainCell(' [Roslyn](https://x) **5.0** `x` ')).toBe('Roslyn 5.0 x');
  });
});

describe('libraries', () => {
  it('groups licences and filters', () => {
    expect(licenseFamily('MIT/Apache-2.0')).toBe('Apache-2.0 / MIT');
    expect(licenseFamily('(Apache-2.0 OR MIT)')).toBe('Apache-2.0 / MIT');
    const libs = [
      { name: 'serde', version: '1', license: 'MIT OR Apache-2.0' },
      { name: 'tokio', version: '1', license: 'MIT' },
      { name: 'regex', version: '1', license: 'Apache-2.0/MIT' },
    ];
    expect(licenseCounts(libs)).toEqual([
      ['Apache-2.0 / MIT', 2],
      ['MIT', 1],
    ]);
    expect(filterLibraries(libs, 'to', null).map((l) => l.name)).toEqual(['tokio']);
    expect(filterLibraries(libs, '', 'MIT').map((l) => l.name)).toEqual(['tokio']);
  });
  it('has a licence for every shipped library', () => {
    const all = [...inventory.npm, ...inventory.cargo];
    expect(all.length).toBeGreaterThan(500);
    expect(all.filter((l) => l.license === 'UNKNOWN')).toEqual([]);
  });
});
