import { describe, expect, it } from 'vitest';
import type { Wf3Conversion } from './conversion';
import {
  defaultOutput,
  packageReferences,
  migrationReport,
  outputProblem,
  parseRecord,
  recordConversions,
  todosByFile,
  type ReportTexts,
} from './convert';

const conversion: Wf3Conversion = {
  formatVersion: 1,
  target: 'csharp',
  project: { path: '/w/src/App.Modern/App.Modern.csproj', text: '<Project />' },
  files: [],
  workflows: [
    {
      fullName: 'App.OrderWorkflow',
      generatedName: 'App.Modern.OrderWorkflow',
      files: ['/w/src/App.Modern/OrderWorkflow.cs', '/w/src/App.Modern/OrderWorkflow.Rules.cs'],
      todos: [
        {
          code: 'long-delay',
          file: '/w/src/App.Modern/OrderWorkflow.cs',
          line: 40,
          detail: '1.00:00:00',
        },
        { code: 'host', file: '/w/src/App.Modern/OrderWorkflow.cs', line: 7 },
        {
          code: 'custom-activity',
          file: '/w/src/App.Modern/OrderWorkflow.cs',
          line: 52,
          activity: 'audit',
        },
      ],
    },
  ],
  durationMs: 10,
};

const texts: ReportTexts = {
  title: 'Migration',
  intro: (source, target, date) => `${source} → ${target} (${date})`,
  workflow: (name) => `Workflow ${name}`,
  files: 'Files',
  todos: 'To do',
  none: 'Nothing',
  todo: (todo) => `${todo.code}${todo.detail ? ` ${todo.detail}` : ''}`,
  findings: 'Persisted instances',
  persisted: 'Side by side.',
};

describe('WF3 conversion', () => {
  it('puts the new project next to the WF3 one', () => {
    expect(defaultOutput('/w/src/App.Workflows/App.Workflows.csproj')).toEqual({
      name: 'App.Workflows.Modern',
      directory: '/w/src/App.Workflows.Modern',
      targetFramework: 'net8.0',
      rootNamespace: 'App.Workflows.Modern',
    });
  });

  it('checks the output', () => {
    const ok = defaultOutput('/w/src/A/A.csproj');
    expect(outputProblem(ok, '/w')).toBeNull();
    expect(outputProblem({ ...ok, name: 'Bad name' }, '/w')).toBe('name');
    expect(outputProblem({ ...ok, rootNamespace: 'A..B' }, '/w')).toBe('namespace');
    expect(outputProblem({ ...ok, directory: '/elsewhere/A' }, '/w')).toBe('outside');
  });

  it('sorts the steps left by file and line', () => {
    const map = todosByFile(conversion, '/w');
    expect(map.get('src/App.Modern/OrderWorkflow.cs')?.map((t) => t.line)).toEqual([7, 40, 52]);
  });

  it('writes the migration report with each step as a task', () => {
    const report = migrationReport(conversion, '/w/src/App/App.csproj', texts, '2026-11-07');
    expect(report).toContain('# Migration\n\nApp.csproj → App.Modern.csproj (2026-11-07)');
    expect(report).toContain('- `OrderWorkflow.Rules.cs`');
    expect(report).toContain('- [ ] `OrderWorkflow.cs:7`: host');
    expect(report).toContain('- [ ] `OrderWorkflow.cs:40`: long-delay 1.00:00:00');
    expect(report).toContain('- [ ] `OrderWorkflow.cs:52` (audit): custom-activity');
    expect(report.indexOf(':7`')).toBeLessThan(report.indexOf(':40`'));
  });

  it('keeps one entry per converted workflow in the record', () => {
    const entry = {
      project: 'src/App/App.csproj',
      workflow: 'App.OrderWorkflow',
      target: 'csharp' as const,
      output: 'src/App.Modern/App.Modern.csproj',
      files: ['src/App.Modern/OrderWorkflow.cs'],
      convertedAt: '2026-11-07T10:00:00.000Z',
    };
    const first = recordConversions(null, [entry]);
    const again = recordConversions(first, [{ ...entry, convertedAt: '2026-11-08T10:00:00.000Z' }]);
    expect(again.conversions).toHaveLength(1);
    expect(again.conversions[0].convertedAt).toBe('2026-11-08T10:00:00.000Z');
    expect(parseRecord(JSON.stringify(again))).toEqual(again);
    expect(parseRecord('nope')).toBeNull();
    expect(parseRecord('{"version":2}')).toBeNull();
    expect(parseRecord(null)).toBeNull();
  });

  it('lists the packages of the generated project', () => {
    expect(
      packageReferences(
        '<ItemGroup>\n  <PackageReference Include="UiPath.Workflow" Version="6.0.3" />\n  <PackageReference Include="A" />\n</ItemGroup>',
      ),
    ).toEqual(['UiPath.Workflow 6.0.3', 'A']);
    expect(packageReferences('<Project />')).toEqual([]);
  });
});
