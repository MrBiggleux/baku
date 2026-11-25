import { describe, expect, it } from 'vitest';
import { translate } from '../i18n';
import { netfxCheckOf, NETFX_WORKSPACE } from '../lib/backend/demoNetfxData';
import type { Diagnostic } from '../lib/diagnostics';
import { localizeNote } from './compileCheck';
import { useSettings } from './settings';

const note = (code: string, message: string): Diagnostic => ({
  key: code,
  severity: 'message',
  code,
  message,
  project: null,
  projectName: '',
  file: 'db/Db.sqlproj',
  printedFile: '/w/db/Db.sqlproj',
  line: 0,
  column: 0,
});

describe('compile check', () => {
  it('translates its own notes and nothing else', () => {
    useSettings.setState({ language: 'fr' });
    const skipped = localizeNote(note('BAKU001', 'Skipped: SQL Server database project…'));
    expect(skipped?.message).toBe(translate('fr', 'netfx.codes.BAKU001'));
    expect(skipped?.file).toBe('db/Db.sqlproj');
    const compiler = note('CS0246', 'The type or namespace name…');
    expect(localizeNote(compiler)).toBe(compiler);
    expect(localizeNote(null)).toBeNull();
    // An SDK not found by Visual Studio's MSBuild: its message, then why.
    const sdk = note('MSB4236', "The SDK 'Microsoft.NET.Sdk' specified could not be found.");
    expect(localizeNote(sdk)?.message).toContain(
      `The SDK 'Microsoft.NET.Sdk' specified could not be found. — ${translate('fr', 'netfx.sdkNotFound')}`,
    );
  });

  it('has a demo solution compile-checked with its SSDT project skipped', () => {
    const check = netfxCheckOf(NETFX_WORKSPACE.path)!;
    // The five .NET Framework 4.8 projects, the WF3 library (ADR 0020) and the 4.6 tests.
    expect(check.projects.filter((p) => p.netfx && !p.skipped)).toHaveLength(7);
    expect(check.projects.filter((p) => p.wf3).map((p) => p.name)).toEqual([
      'Tailspin.Intranet.Workflows',
    ]);
    expect(check.projects.find((p) => p.skipped)?.skipped).toBe('ssdt');
    expect(netfxCheckOf('/demo/contoso-shop/Contoso.Shop.sln')).toBeNull();
    const web = `${NETFX_WORKSPACE.root}/src/Tailspin.Intranet.Web/Tailspin.Intranet.Web.csproj`;
    expect(netfxCheckOf(web)?.projects.map((p) => p.name)).toEqual(['Tailspin.Intranet.Web']);
  });

  it('follows the setting "MSBuild for .NET Framework" (issue #69)', () => {
    const solution = NETFX_WORKSPACE.path;
    expect(netfxCheckOf(solution)?.builder).toBe('compile-check');
    expect(netfxCheckOf(solution, 'compile-check')?.builder).toBe('compile-check');
    // As on macOS: Visual Studio's MSBuild chosen but not found.
    const vs = netfxCheckOf(solution, 'visual-studio');
    expect(vs?.builder).toBe('visual-studio');
    expect(vs?.msbuild).toBeUndefined();
    expect(netfxCheckOf(solution, 'dotnet')).toBeNull();
  });

  it('translates the T4 note in every language', () => {
    for (const language of ['fr', 'en', 'sr'] as const) {
      useSettings.setState({ language });
      const t4 = localizeNote(note('BAKU006', 'T4 templates are not transformed…'));
      expect(t4?.message).toBe(translate(language, 'netfx.codes.BAKU006'));
    }
  });

  it('translates the Windows Workflow Foundation 3 notes (ADR 0020) in every language', () => {
    for (const language of ['fr', 'en', 'sr'] as const) {
      useSettings.setState({ language });
      for (const code of ['BAKU007', 'BAKU008'] as const) {
        const localized = localizeNote({
          ...note(code, 'XOML workflows not compiled…'),
          file: 'Ship.xoml',
        });
        expect(localized?.message).toBe(translate(language, `netfx.codes.${code}`));
        expect(localized?.message).not.toBe(`netfx.codes.${code}`);
        // The note keeps its location: the XOML file in the Error List.
        expect(localized?.file).toBe('Ship.xoml');
      }
    }
  });
});
