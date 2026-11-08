import { describe, expect, it } from 'vitest';
import {
  findNpmDependencies,
  findNugetReferences,
  packageFileKind,
  referenceAt,
} from './references';

describe('package references', () => {
  it('finds NuGet references in projects and central versions', () => {
    const xml = `<Project Sdk="Microsoft.NET.Sdk">
  <ItemGroup>
    <PackageReference Include="Serilog" Version="3.1.1" />
    <PackageReference Include="Polly" />
    <PackageReference Include='Dapper'>
      <Version>2.1.28</Version>
    </PackageReference>
    <PackageVersion Include="xunit" Version="2.9.0" />
    <PackageReference Update="Newtonsoft.Json" VersionOverride="13.0.3" />
    <PackageReference Include="New" Version="" />
  </ItemGroup>
</Project>`;
    const refs = findNugetReferences(xml);
    expect(refs.map((r) => [r.name, r.version, r.section])).toEqual([
      ['Serilog', '3.1.1', 'PackageReference'],
      ['Polly', null, 'PackageReference'],
      ['Dapper', '2.1.28', 'PackageReference'],
      ['xunit', '2.9.0', 'PackageVersion'],
      ['Newtonsoft.Json', '13.0.3', 'PackageReference'],
      ['New', '', 'PackageReference'],
    ]);
    for (const r of refs) {
      expect(xml.slice(r.nameStart, r.nameEnd)).toBe(r.name);
      if (r.version !== null) expect(xml.slice(r.versionStart, r.versionEnd)).toBe(r.version);
    }
    expect(referenceAt(refs, refs[0].versionStart + 1)).toMatchObject({ part: 'version' });
    expect(referenceAt(refs, refs[5].versionStart)).toMatchObject({
      ref: { name: 'New' },
      part: 'version',
    });
  });

  it('finds npm dependencies, even while one is typed', () => {
    const json = `{
  "name": "shop-web",
  "version": "1.0.0",
  "scripts": { "build": "ng build" },
  "dependencies": {
    "@angular/core": "^17.3.0",
    "rxjs": "~7.8.0"
  },
  "devDependencies": { "typescript": "5.4.5", "@types/node" },
  "private": true
}`;
    const deps = findNpmDependencies(json);
    expect(deps.map((d) => [d.name, d.version, d.section])).toEqual([
      ['@angular/core', '^17.3.0', 'dependencies'],
      ['rxjs', '~7.8.0', 'dependencies'],
      ['typescript', '5.4.5', 'devDependencies'],
      ['@types/node', null, 'devDependencies'],
    ]);
    for (const d of deps) expect(json.slice(d.nameStart, d.nameEnd)).toBe(d.name);
    expect(json.slice(deps[0].versionStart, deps[0].versionEnd)).toBe('^17.3.0');
    expect(packageFileKind('src/Api/Api.csproj')).toBe('nuget');
    expect(packageFileKind('Directory.Packages.props')).toBe('nuget');
    expect(packageFileKind('shop-web/package.json')).toBe('npm');
    expect(packageFileKind('tsconfig.json')).toBeNull();
  });
});
