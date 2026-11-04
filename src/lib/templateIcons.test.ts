import { describe, expect, it } from 'vitest';
import { groupTemplates, languageTile, templateCategory, templateKind } from './templateIcons';
import type { ProjectTemplate } from './types';

// Icons present in public/file-icons (paths relative to this file).
const ICONS = new Set(Object.keys(import.meta.glob('../../public/file-icons/*.svg')));

/** A template as `dotnet new list --type project` prints it (SDK 9 and its workloads). */
const tp = (shortName: string, tags: string, name = shortName): ProjectTemplate => ({
  name,
  shortName,
  languages: ['C#'],
  tags: tags.split('/'),
});

describe('template icons', () => {
  it('picks the kind by short name, as in the default SDK', () => {
    const cases: [string, string, string][] = [
      ['console', 'Common/Console', 'console'],
      ['classlib', 'Common/Library', 'classlib'],
      ['web', 'Web/Empty', 'web'],
      ['webapi', 'Web/WebAPI/API/Service/Cloud', 'webapi'],
      ['webapiaot', 'Web/Web API/API/Service', 'webapi'],
      ['mvc', 'Web/MVC', 'mvc'],
      ['webapp', 'Web/MVC/Razor Pages', 'razor'],
      ['razorclasslib', 'Web/Razor/Library/Razor Class Library', 'razor'],
      ['blazor', 'Web/Blazor/WebAssembly', 'blazor'],
      ['blazorwasm', 'Web/Blazor/WebAssembly/PWA', 'blazor'],
      ['worker', 'Common/Worker/Web', 'worker'],
      ['grpc', 'Web/gRPC/API/Service', 'grpc'],
      ['xunit', 'Test/xUnit/Desktop/Web', 'xunit'],
      ['nunit', 'Test/NUnit/Desktop/Web', 'nunit'],
      ['mstest', 'Test/MSTest/Desktop/Web', 'mstest'],
      ['mstest-playwright', 'Test/MSTest/Playwright/Desktop/Web', 'mstest'],
      ['wpf', 'Common/WPF', 'wpf'],
      ['wpflib', 'Common/WPF', 'wpf'],
      ['winforms', 'Common/WinForms', 'winforms'],
      ['maui', 'MAUI/Android/iOS/macOS/Mac Catalyst/Windows/Tizen', 'maui'],
      ['maui-blazor', 'MAUI/Android/iOS/macOS/Mac Catalyst/Windows/Tizen/Blazor', 'maui'],
      ['aspire-apphost', 'Common/.NET Aspire/Cloud', 'aspire'],
      ['aspire-starter', 'Common/.NET Aspire/Blazor/Web/Web API/API/Service/Cloud/Test', 'aspire'],
      ['aspire-xunit', 'Common/.NET Aspire/Cloud/Web/Test/xUnit', 'xunit'],
    ];
    for (const [short, tags, kind] of cases)
      expect([short, templateKind(tp(short, tags))]).toEqual([short, kind]);
  });

  it('falls back to the tags, then to the generic tile', () => {
    expect(templateKind(tp('expecto', 'Test/Expecto'))).toBe('test');
    expect(templateKind(tp('myapi', 'Web/Web API'))).toBe('webapi');
    expect(templateKind(tp('shopworker', 'Common/Worker/Web'))).toBe('worker');
    expect(templateKind(tp('pages', 'Web/MVC/Razor Pages'))).toBe('razor');
    expect(templateKind(tp('site', 'Web/MVC'))).toBe('mvc');
    expect(templateKind(tp('wasmbrowser', 'Web/WebAssembly/Browser'))).toBe('web');
    expect(templateKind(tp('tool', 'Common/Console'))).toBe('console');
    expect(templateKind(tp('avalonia.app', 'Desktop/Xaml/Avalonia/Windows/Linux/macOS'))).toBe(
      'generic',
    );
    expect(templateKind(tp('sqlproj', ''))).toBe('generic');
    expect(templateKind(tp('Console', 'Common'))).toBe('console');
  });

  it('puts every template in a group', () => {
    const category = (short: string, tags: string) => templateCategory(tp(short, tags));
    expect(category('webapi', 'Web/WebAPI/API/Service/Cloud')).toBe('web');
    expect(category('grpc', 'Web/gRPC/API/Service')).toBe('web');
    expect(category('razorclasslib', 'Web/Razor/Library/Razor Class Library')).toBe('libraries');
    expect(category('classlib', 'Common/Library')).toBe('libraries');
    expect(category('wpflib', 'Common/WPF/Library')).toBe('desktop');
    expect(category('maui', 'MAUI/Android/iOS')).toBe('desktop');
    expect(category('avalonia.app', 'Desktop/Xaml/Avalonia')).toBe('desktop');
    expect(category('xunit', 'Test/xUnit/Desktop/Web')).toBe('tests');
    expect(category('aspire-xunit', 'Common/.NET Aspire/Cloud/Test/xUnit')).toBe('tests');
    expect(category('console', 'Common/Console')).toBe('other');
    expect(category('worker', 'Common/Worker/Web')).toBe('other');
    expect(category('aspire-apphost', 'Common/.NET Aspire/Cloud')).toBe('other');
    expect(category('sqlproj', '')).toBe('other');
  });

  it('groups in a fixed order and keeps the order inside a group', () => {
    const groups = groupTemplates([
      tp('classlib', 'Common/Library'),
      tp('console', 'Common/Console'),
      tp('webapi', 'Web/WebAPI'),
      tp('xunit', 'Test/xUnit'),
      tp('blazor', 'Web/Blazor'),
      tp('nunit', 'Test/NUnit'),
    ]);
    expect(groups.map((g) => [g.category, g.templates.map((t) => t.shortName)])).toEqual([
      ['web', ['webapi', 'blazor']],
      ['tests', ['xunit', 'nunit']],
      ['libraries', ['classlib']],
      ['other', ['console']],
    ]);
    expect(groupTemplates([])).toEqual([]);
  });

  it('shows the language with the project tiles', () => {
    expect(languageTile('C#')).toBe('project-csharp');
    expect(languageTile('F#')).toBe('project-fsharp');
    expect(languageTile('VB')).toBe('project-vb');
    expect(languageTile('vb')).toBe('project-vb');
    expect(languageTile('TypeScript')).toBeNull();
    expect(languageTile(undefined)).toBeNull();
    for (const language of ['C#', 'F#', 'VB'])
      expect(ICONS).toContain(`../../public/file-icons/${languageTile(language)}.svg`);
  });
});
