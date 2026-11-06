import { describe, expect, it } from 'vitest';
import {
  buildRequest,
  checkProjects,
  defaultLangVersion,
  defaultUpdates,
  initialSelection,
  nextFrameworks,
  packageItems,
  parseFramework,
  planRows,
  requiredSdk,
  sdkWarnings,
  summary,
  targetChoices,
  toggleRow,
  toggleUpdate,
} from './preview';
import type { CheckedProject, FrameworksFacts, ProjectFrameworks } from './types';

const PROPS = '/w/Directory.Build.props';

const project = (path: string, values: Partial<ProjectFrameworks>): ProjectFrameworks => ({
  path,
  sdkStyle: true,
  property: 'TargetFramework',
  frameworks: ['net8.0'],
  definition: { property: 'TargetFramework', file: `/w/${path}`, line: 3, raw: 'net8.0' },
  langVersionExplicit: false,
  ...values,
});

/** Two apps sharing Directory.Build.props, a multi-targeted library, a classic project. */
const FACTS: FrameworksFacts = {
  durationMs: 10,
  globalJson: { path: '/w/global.json', version: '8.0.100', rollForward: 'latestFeature' },
  projects: [
    project('src/Api/Api.csproj', {
      definition: { property: 'TargetFramework', file: PROPS, line: 4, raw: 'net8.0' },
    }),
    project('src/Worker/Worker.csproj', {
      definition: { property: 'TargetFramework', file: PROPS, line: 4, raw: 'net8.0' },
      langVersion: '12.0',
      langVersionExplicit: true,
    }),
    project('lib/Core/Core.csproj', {
      property: 'TargetFrameworks',
      frameworks: ['net8.0', 'netstandard2.0'],
      nullable: 'enable',
    }),
    project('legacy/Legacy.csproj', {
      sdkStyle: false,
      property: 'TargetFrameworkVersion',
      frameworks: ['net472'],
      definition: {
        property: 'TargetFrameworkVersion',
        file: '/w/legacy/Legacy.csproj',
        raw: 'v4.7.2',
      },
      packagesConfig: '/w/legacy/packages.config',
    }),
    project('wf/Flows.csproj', {
      sdkStyle: false,
      property: 'TargetFrameworkVersion',
      frameworks: ['net35'],
      definition: {
        property: 'TargetFrameworkVersion',
        file: '/w/wf/Flows.csproj',
        raw: 'v3.5',
      },
      workflow: true,
    }),
    project('src/Gen/Gen.csproj', { problem: 'expression' }),
    project('broken/Broken.csproj', { error: 'not-found', frameworks: [] }),
  ],
};

describe('frameworks', () => {
  it('parses and orders target framework monikers', () => {
    expect(parseFramework('net8.0-windows')).toEqual({
      family: 'net',
      version: 8,
      platform: '-windows',
    });
    expect(parseFramework('netcoreapp3.1').family).toBe('net');
    expect(parseFramework('netstandard2.0').version).toBe(2);
    expect(parseFramework('net481')).toEqual({ family: 'netfx', version: 4.81, platform: '' });
    expect(parseFramework('net48').version).toBeGreaterThan(parseFramework('net472').version);
    expect(parseFramework('uap10.0').family).toBe('other');
    expect(requiredSdk('net10.0')).toBe(10);
    expect(requiredSdk('netcoreapp3.1')).toBe(3);
    expect(requiredSdk('net481')).toBeNull();
    expect(defaultLangVersion('net10.0')).toBe('14');
    expect(defaultLangVersion('net6.0')).toBe('10');
    expect(defaultLangVersion('netstandard2.1')).toBe('8');
    expect(defaultLangVersion('net48')).toBe('7.3');
  });

  it('offers the known targets and those of the installed SDKs, by family', () => {
    const choices = targetChoices(['8.0.415', '11.0.100-preview.1'], ['net8.0-windows']);
    const names = choices.map((c) => c.framework);
    expect(names.slice(0, 3)).toEqual(['net11.0', 'net10.0', 'net9.0']);
    expect(names).toContain('net8.0-windows');
    expect(names.indexOf('netstandard2.1')).toBeLessThan(names.indexOf('net481'));
    expect(choices.find((c) => c.framework === 'net11.0')).toMatchObject({
      sdk: '11.0.100-preview.1',
      missingSdk: false,
    });
    // Built by the .NET 11 SDK too, but not by 8.
    expect(choices.find((c) => c.framework === 'net10.0')?.sdk).toBe('11.0.100-preview.1');
    expect(targetChoices(['8.0.415']).find((c) => c.framework === 'net10.0')?.missingSdk).toBe(
      true,
    );
    expect(choices.find((c) => c.framework === 'net48')?.missingSdk).toBe(false);
  });

  it('computes the next frameworks of each mode', () => {
    expect(nextFrameworks(['net6.0'], 'net10.0', 'upgrade')).toEqual(['net10.0']);
    expect(nextFrameworks(['net8.0', 'netstandard2.0'], 'net10.0', 'upgrade')).toEqual([
      'net10.0',
      'netstandard2.0',
    ]);
    // Two of the family become one; the platform suffix stays.
    expect(nextFrameworks(['net8.0', 'net9.0'], 'net10.0', 'upgrade')).toEqual(['net10.0']);
    expect(nextFrameworks(['net8.0-windows'], 'net10.0', 'upgrade')).toEqual(['net10.0-windows']);
    expect(nextFrameworks(['net48'], 'net481', 'upgrade')).toEqual(['net481']);
    expect(nextFrameworks(['netstandard2.0'], 'net10.0', 'upgrade')).toBeNull();
    expect(nextFrameworks(['net8.0', 'netstandard2.0'], 'net10.0', 'replace')).toEqual(['net10.0']);
    expect(nextFrameworks(['net8.0'], 'net48', 'add')).toEqual(['net8.0', 'net48']);
    expect(nextFrameworks(['net8.0'], 'NET8.0', 'add')).toEqual(['net8.0']);
  });
});

describe('rows', () => {
  it('plans every project: changes, shared definitions, classic projects, problems', () => {
    const rows = planRows(FACTS, 'net10.0', 'upgrade');
    const by = Object.fromEntries(rows.map((r) => [r.path, r]));
    expect(by['src/Api/Api.csproj']).toMatchObject({
      status: 'change',
      next: ['net10.0'],
      sharedWith: ['src/Worker/Worker.csproj'],
      notes: [{ kind: 'langDefault', from: '12', to: '14' }],
    });
    // LangVersion 12.0 set in the project: it stays, the default of net10.0 is C# 14.
    expect(by['src/Worker/Worker.csproj'].notes).toEqual([
      { kind: 'langPinned', version: '12.0', defaultVersion: '14' },
    ]);
    expect(by['lib/Core/Core.csproj']).toMatchObject({
      status: 'change',
      next: ['net10.0', 'netstandard2.0'],
      sharedWith: [],
    });
    // A classic project is not converted to .NET.
    expect(by['legacy/Legacy.csproj'].status).toBe('legacy-conversion');
    expect(by['src/Gen/Gen.csproj']).toMatchObject({ status: 'problem', problem: 'expression' });
    expect(by['broken/Broken.csproj']).toMatchObject({ status: 'error', error: 'not-found' });

    const fx = Object.fromEntries(planRows(FACTS, 'net481', 'upgrade').map((r) => [r.path, r]));
    expect(fx['legacy/Legacy.csproj']).toMatchObject({
      status: 'change',
      next: ['net481'],
      notes: [{ kind: 'packagesConfig' }],
    });
    expect(fx['src/Api/Api.csproj'].status).toBe('other-family');
    // Windows Workflow Foundation 3 (ADR 0020): v3.5 → v4.8.1, System.Workflow.* obsolete there.
    expect(fx['wf/Flows.csproj']).toMatchObject({
      status: 'change',
      next: ['net481'],
      notes: [{ kind: 'wf3' }],
    });
    expect(planRows(FACTS, 'net48', 'upgrade').find((r) => r.name === 'Flows')?.notes).toEqual([
      { kind: 'wf3' },
    ]);
    expect(by['wf/Flows.csproj'].status).toBe('legacy-conversion');
    expect(planRows(FACTS, 'net481', 'add').find((r) => !r.sdkStyle)?.status).toBe('legacy-multi');

    // Down to .NET Standard 2.0: C# 7.3 by default, and Nullable without the attributes.
    const core = planRows(FACTS, 'netstandard2.0', 'replace').find((r) => r.name === 'Core');
    expect(core?.notes).toEqual([{ kind: 'nullable' }]);
    expect(planRows(FACTS, 'net8.0', 'upgrade')[0].status).toBe('unchanged');
  });

  it('ticks the projects of a shared definition together', () => {
    const rows = planRows(FACTS, 'net10.0', 'upgrade');
    const all = initialSelection(rows);
    expect([...all].sort()).toEqual([
      'lib/Core/Core.csproj',
      'src/Api/Api.csproj',
      'src/Worker/Worker.csproj',
    ]);
    // Opened on one project: the projects of its Directory.Build.props come with it.
    expect([...initialSelection(rows, ['src/Worker/Worker.csproj'])].sort()).toEqual([
      'src/Api/Api.csproj',
      'src/Worker/Worker.csproj',
    ]);
    const off = toggleRow(all, rows, 'src/Api/Api.csproj', false);
    expect([...off]).toEqual(['lib/Core/Core.csproj']);
    expect(toggleRow(off, rows, 'src/Worker/Worker.csproj', true).size).toBe(3);
    // Rows that do not change cannot be ticked.
    expect(toggleRow(off, rows, 'legacy/Legacy.csproj', true)).toEqual(off);
  });

  it('marks a shared definition that would get two values', () => {
    const facts: FrameworksFacts = {
      ...FACTS,
      projects: [
        FACTS.projects[0],
        {
          ...FACTS.projects[1],
          property: 'TargetFrameworks',
          frameworks: ['net8.0', 'netstandard2.0'],
        },
      ],
    };
    expect(planRows(facts, 'net10.0', 'upgrade').map((r) => r.status)).toEqual([
      'conflict',
      'conflict',
    ]);
  });
});

describe('SDK warnings', () => {
  it('warns when no SDK builds the target, or when global.json pins an older one', () => {
    const json = FACTS.globalJson;
    expect(sdkWarnings(['net10.0'], ['8.0.415', '10.0.100'], json)).toEqual([
      {
        kind: 'globalJson',
        required: 10,
        pinned: '8.0.100',
        rollForward: 'latestFeature',
        proposal: '10.0.100',
      },
    ]);
    expect(sdkWarnings(['net10.0'], ['8.0.415'], json)).toEqual([
      { kind: 'noSdk', required: 10, newest: '8.0.415' },
      {
        kind: 'globalJson',
        required: 10,
        pinned: '8.0.100',
        rollForward: 'latestFeature',
        proposal: undefined,
      },
    ]);
    expect(
      sdkWarnings(['net10.0'], ['10.0.100'], { ...json!, rollForward: 'latestMajor' }),
    ).toEqual([]);
    expect(sdkWarnings(['net481', 'netstandard2.0'], [], json)).toEqual([]);
    expect(sdkWarnings(['net8.0'], ['8.0.415'], undefined)).toEqual([]);
  });
});

describe('packages', () => {
  const CHECKED: CheckedProject[] = [
    {
      path: 'src/Api/Api.csproj',
      style: 'central',
      packages: [
        { id: 'Serilog', version: '4.3.0', status: 'compatible', reinstall: false, central: true },
        {
          id: 'Contoso.Reporting',
          version: '3.2.0',
          status: 'fallback',
          frameworks: ['net10.0'],
          update: '4.0.0',
          reinstall: false,
          central: true,
        },
        {
          id: 'Microsoft.EntityFrameworkCore',
          version: '8.0.21',
          status: 'compatible',
          aligned: '10.0.4',
          reinstall: false,
          central: true,
        },
        {
          id: 'Old.Thing',
          version: '1.0.0',
          status: 'incompatible',
          reinstall: false,
          central: false,
        },
      ],
    },
    {
      path: 'src/Worker/Worker.csproj',
      style: 'central',
      packages: [
        {
          id: 'Contoso.Reporting',
          version: '3.2.0',
          status: 'fallback',
          update: '4.0.0',
          reinstall: false,
          central: true,
        },
      ],
    },
  ];

  it('lists the problems and suggestions of each project, problems first', () => {
    const items = packageItems(CHECKED);
    expect(items.get('src/Api/Api.csproj')?.map((i) => [i.id, i.offerKind])).toEqual([
      ['Old.Thing', undefined],
      ['Contoso.Reporting', 'update'],
      ['Microsoft.EntityFrameworkCore', 'aligned'],
    ]);
    const updates = defaultUpdates(items);
    expect([...updates].sort()).toEqual([
      'src/Api/Api.csproj\ncontoso.reporting',
      'src/Worker/Worker.csproj\ncontoso.reporting',
    ]);
    // A central version is one for every project: unticked everywhere at once.
    expect(toggleUpdate(updates, items, 'src/Api/Api.csproj\ncontoso.reporting', false).size).toBe(
      0,
    );
    expect(
      toggleUpdate(updates, items, 'src/Api/Api.csproj\nmicrosoft.entityframeworkcore', true).size,
    ).toBe(3);
    // Nothing to offer: nothing to tick.
    expect(toggleUpdate(updates, items, 'src/Api/Api.csproj\nold.thing', true)).toEqual(updates);
    expect(checkProjects(planRows(FACTS, 'net10.0', 'upgrade'))[0]).toEqual({
      path: 'src/Api/Api.csproj',
      frameworks: ['net10.0'],
      previous: ['net8.0'],
    });
  });

  it('builds the operation and its summary', () => {
    const rows = planRows(FACTS, 'net10.0', 'upgrade');
    const selected = initialSelection(rows);
    const items = packageItems(CHECKED);
    const updates = defaultUpdates(items);
    expect(summary(rows, selected, items, updates)).toEqual({ projects: 3, files: 2, problems: 1 });
    expect(summary(rows, selected, items, new Set())).toEqual({
      projects: 3,
      files: 2,
      problems: 3,
    });
    expect(buildRequest(rows, selected, items, updates, '10.0.100')).toEqual({
      changes: [
        { path: 'src/Api/Api.csproj', frameworks: ['net10.0'] },
        { path: 'src/Worker/Worker.csproj', frameworks: ['net10.0'] },
        { path: 'lib/Core/Core.csproj', frameworks: ['net10.0', 'netstandard2.0'] },
      ],
      packageUpdates: [
        { project: 'src/Api/Api.csproj', id: 'Contoso.Reporting', version: '4.0.0' },
        { project: 'src/Worker/Worker.csproj', id: 'Contoso.Reporting', version: '4.0.0' },
      ],
      globalJsonVersion: '10.0.100',
    });
    // A project left out takes its package updates with it.
    const lib = toggleRow(selected, rows, 'src/Api/Api.csproj', false);
    expect(buildRequest(rows, lib, items, updates)).toEqual({
      changes: [{ path: 'lib/Core/Core.csproj', frameworks: ['net10.0', 'netstandard2.0'] }],
    });
  });
});
