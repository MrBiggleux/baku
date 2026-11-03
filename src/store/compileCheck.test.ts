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
  });

  it('has a demo solution compile-checked with its SSDT project skipped', () => {
    const check = netfxCheckOf(NETFX_WORKSPACE.path)!;
    expect(check.projects.filter((p) => p.netfx && !p.skipped)).toHaveLength(5);
    expect(check.projects.find((p) => p.skipped)?.skipped).toBe('ssdt');
    expect(netfxCheckOf('/demo/contoso-shop/Contoso.Shop.sln')).toBeNull();
    const web = `${NETFX_WORKSPACE.root}/src/Tailspin.Intranet.Web/Tailspin.Intranet.Web.csproj`;
    expect(netfxCheckOf(web)?.projects.map((p) => p.name)).toEqual(['Tailspin.Intranet.Web']);
  });
});
