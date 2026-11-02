import { describe, expect, it } from 'vitest';
import { countsByProject, projectName, toDiagnostic, toWorkspacePath } from './diagnostics';

describe('diagnostics', () => {
  it('brings printed locations back to the workspace', () => {
    expect(toWorkspacePath('/w', '/w/src/web', '/w/src/Api/Program.cs')).toBe('src/Api/Program.cs');
    expect(toWorkspacePath('/w', '/w/src/web', 'src/app/a.ts')).toBe('src/web/src/app/a.ts');
    expect(toWorkspacePath('/w', '/w/src/web', '../../README.md')).toBe('README.md');
    expect(toWorkspacePath('/w', '/w', '../other/a.cs')).toBeNull();
    expect(toWorkspacePath('/w', '/w', '/work/a.cs')).toBeNull();
    expect(toWorkspacePath('C:\\W', 'C:\\W', 'c:\\w\\src\\A.cs')).toBe('src/A.cs');
  });

  it('turns MSBuild lines into diagnostics, and counts them by project', () => {
    const error = toDiagnostic(
      {
        text: '/w/src/Api/Program.cs(13,46): error CS0246: Missing [/w/src/Api/Api.csproj]',
        level: 'ERROR',
        file: '/w/src/Api/Program.cs',
        line: 13,
        column: 46,
        code: 'CS0246',
        message: 'Missing',
        project: '/w/src/Api/Api.csproj',
      },
      '/w',
      '/w',
    )!;
    expect(error).toMatchObject({
      severity: 'error',
      code: 'CS0246',
      message: 'Missing',
      project: 'src/Api/Api.csproj',
      projectName: 'Api',
      file: 'src/Api/Program.cs',
      line: 13,
      column: 46,
    });
    const warning = toDiagnostic(
      { text: 'w', level: 'WARN', code: 'CA1848', project: '/w/src/Api/Api.csproj' },
      '/w',
      '/w',
    )!;
    expect(warning).toMatchObject({ severity: 'warning', message: 'w', file: null, line: 0 });
    expect(
      toDiagnostic({ text: 'info NETSDK1057: preview', code: 'NETSDK1057' }, '/w', '/w')!.severity,
    ).toBe('message');
    expect(toDiagnostic({ text: 'Build FAILED.', level: 'ERROR' }, '/w', '/w')).toBeNull();
    expect(countsByProject([error, warning, warning])).toEqual(
      new Map([['src/Api/Api.csproj', { errors: 1, warnings: 2 }]]),
    );
    expect(projectName('C:\\a\\B.Tests.fsproj')).toBe('B.Tests');
  });
});
