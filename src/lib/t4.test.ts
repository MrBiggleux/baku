import { describe, expect, it } from 'vitest';
import {
  blocksOf,
  contextAt,
  declaredTemplates,
  directivesOf,
  outputPathOf,
  generatedFile,
  isLegacyProject,
  parseT4Error,
  problemsOf,
  t4Args,
  textTransformArgs,
} from './t4';

const TEMPLATE = `<#@ template language="C#" hostspecific="true" #>
<#@ output extension=".generated.cs" #>
<#@ import namespace="System.Linq" #>
<# var names = new[] { "Order", "Customer" }; #>
namespace Demo;
<# foreach (var name in names) { #>
public partial class <#= name #> { }
<# } #>
<#+ string Helper() => "x"; #>
`;

describe('blocks and directives', () => {
  it('reads the four kinds of blocks, escaped delimiters left as text', () => {
    const kinds = blocksOf(TEMPLATE).map((b) => b.kind);
    expect(kinds).toEqual([
      'directive',
      'directive',
      'directive',
      'standard',
      'standard',
      'expression',
      'standard',
      'feature',
    ]);
    expect(blocksOf('a \\<# not a block #> b')).toEqual([]);
  });
  it('reads directives and their attributes', () => {
    const [template, output] = directivesOf(TEMPLATE);
    expect(template.name).toBe('template');
    expect(template.attributes).toEqual({ language: 'C#', hostspecific: 'true' });
    expect(output.attributes.extension).toBe('.generated.cs');
    expect(outputPathOf('Models/Entities.tt', TEMPLATE)).toBe('Models/Entities.generated.cs');
    expect(outputPathOf('A.tt', '<#@ template #>')).toBe('A.cs');
    expect(outputPathOf('A.tt', '<#@ output extension="txt" #>')).toBe('A.txt');
  });
});

describe('problemsOf', () => {
  it('finds nothing in a valid template', () => {
    expect(problemsOf(TEMPLATE)).toEqual([]);
  });
  it('marks unclosed and nested blocks', () => {
    expect(problemsOf('Hello <# var x = 1;').map((p) => p.code)).toEqual(['unclosed']);
    expect(problemsOf('<# var x = 1; <#= x #>').map((p) => p.code)).toEqual(['nested']);
    expect(problemsOf('<# var s = "<#"; #>')).toEqual([]);
  });
  it('marks a standard block after a class feature', () => {
    expect(problemsOf('<#+ int A() => 1; #>\n<# A(); #>').map((p) => p.code)).toEqual([
      'afterFeature',
    ]);
  });
  it('checks directives and attributes', () => {
    const problems = problemsOf(
      '<#@ templat language="C#" #>\n<#@ template langage="C#" #>\n<#@ import #>',
    );
    expect(problems.map((p) => [p.code, p.subject, p.severity])).toEqual([
      ['unknownDirective', 'templat', 'warning'],
      ['unknownAttribute', 'langage', 'warning'],
      ['missingAttribute', 'namespace', 'error'],
    ]);
  });
});

describe('contextAt', () => {
  const text = '<#@ template language="C" #>\n<#@  #>\n<# code #>\ntext';
  it('tells directive names, attributes and values, code and text', () => {
    expect(contextAt(text, text.indexOf('C"'))).toEqual({
      kind: 'value',
      directive: 'template',
      attribute: 'language',
    });
    expect(contextAt(text, text.indexOf(' #>'))).toEqual({
      kind: 'attribute',
      directive: 'template',
      present: ['language'],
    });
    expect(contextAt(text, text.indexOf('<#@  #>') + 4)).toEqual({ kind: 'directive' });
    expect(contextAt(text, text.indexOf('code'))).toEqual({ kind: 'code', block: 'standard' });
    expect(contextAt(text, text.length - 1)).toEqual({ kind: 'text' });
  });
});

describe('declaredTemplates', () => {
  it('reads the templates with the T4 custom tool, SDK and old projects', () => {
    const project = `<Project>
  <ItemGroup>
    <None Update="Models\\Entities.tt">
      <Generator>TextTemplatingFileGenerator</Generator>
      <LastGenOutput>Entities.cs</LastGenOutput>
    </None>
    <Content Include="Templates\\Mail.tt" Generator="TextTemplatingFilePreprocessor" />
    <None Include="Shared.ttinclude" />
    <None Update="Plain.tt" />
  </ItemGroup>
</Project>`;
    expect(declaredTemplates(project, 'src/Shop/Shop.csproj')).toEqual([
      {
        path: 'src/Shop/Models/Entities.tt',
        preprocessed: false,
        lastGenOutput: 'Entities.cs',
        namespace: undefined,
      },
      {
        path: 'src/Shop/Templates/Mail.tt',
        preprocessed: true,
        lastGenOutput: undefined,
        namespace: undefined,
      },
    ]);
  });
});

describe('dotnet-t4', () => {
  it('reads its errors', () => {
    expect(parseT4Error('/tmp/t4-kYbXIU/Bad.tt(2,11): ERROR: ; expected')).toEqual({
      fileName: 'Bad.tt',
      line: 2,
      column: 11,
      severity: 'error',
      message: '; expected',
    });
    expect(parseT4Error("Processing 'Bad.tt' failed.")).toBeNull();
  });
  it('preprocesses runtime templates into a class', () => {
    expect(t4Args('/w/A.tt')).toEqual(['/w/A.tt']);
    expect(t4Args('/w/Mail.tt', { path: 'Mail.tt', preprocessed: true }, 'Shop')).toEqual([
      '/w/Mail.tt',
      '--class=Shop.Mail',
      '--out=/w/Mail.cs',
    ]);
  });
  it('runs .NET Framework templates with Visual Studio and its include folders', () => {
    const ef = 'C:/VS/Common7/IDE/Extensions/Microsoft/Entity Framework Tools/Templates/Includes';
    expect(
      parseT4Error(
        "C:\\w\\Model.tt(3,4) : error : Could not read included file 'EF.Utility.CS.ttinclude'",
      ),
    ).toMatchObject({ fileName: 'Model.tt', line: 3, severity: 'error' });
    expect(textTransformArgs('C:/w/Model.tt', [ef])).toEqual(['-I', ef, 'C:/w/Model.tt']);
    expect(t4Args('/w/A.tt', undefined, undefined, ['/inc'])).toEqual(['-I', '/inc', '/w/A.tt']);
    expect(isLegacyProject('<Project ToolsVersion="15.0" xmlns="…">')).toBe(true);
    expect(isLegacyProject('<Project Sdk="Microsoft.NET.Sdk">')).toBe(false);
    expect(isLegacyProject('<Project><Sdk Name="Microsoft.NET.Sdk" /></Project>')).toBe(false);
  });
  it('knows the file a template generates', () => {
    expect(
      generatedFile({ path: 'Data/Model.tt', preprocessed: false, lastGenOutput: 'Model.cs' }),
    ).toBe('Data/Model.cs');
    expect(generatedFile({ path: 'Mail.tt', preprocessed: true })).toBe('Mail.cs');
    expect(generatedFile({ path: 'A.tt', preprocessed: false })).toBeNull();
  });
});
