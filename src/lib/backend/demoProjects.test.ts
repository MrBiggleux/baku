import { describe, expect, it } from 'vitest';
import { DEMO_WORKSPACES } from './demoData';
import { demoContent } from './demoFs';
import { demoEditSolution, demoProjectProperties, demoSetProjectProperties } from './demoProjects';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';
const DOMAIN = 'src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj';

describe('demo properties and solution editing', () => {
  it('reads origins and writes the demo files as the host would', async () => {
    const props = await demoProjectProperties(SHOP, DOMAIN);
    const by = (name: string) => props.properties.find((p) => p.name === name)!;
    expect(by('TargetFramework').origin.kind).toBe('project');
    expect(by('LangVersion').origin).toMatchObject({
      kind: 'import',
      file: `${ROOT}/Directory.Build.props`,
    });
    expect(by('AssemblyName')).toMatchObject({
      value: 'Contoso.Shop.Domain',
      origin: { kind: 'sdk' },
    });
    expect(by('Optimize').configurations?.Release.value).toBe('true');

    const result = await demoSetProjectProperties(SHOP, DOMAIN, {
      changes: [
        { name: 'TargetFrameworks', value: 'net9.0;net8.0' },
        { name: 'TargetFramework', value: null },
        { name: 'DefineConstants', value: '$(DefineConstants);AUDIT', configuration: 'Release' },
        { name: 'LangVersion', value: 'preview', file: `${ROOT}/${DOMAIN}` },
      ],
      addReferences: ['../Contoso.Shop.Api/Contoso.Shop.Api.csproj'],
      removeReferences: [],
    });
    expect(result.written).toEqual([`${ROOT}/${DOMAIN}`]);
    const text = (await demoContent(ROOT, DOMAIN))!;
    expect(text).toContain('<TargetFrameworks>net9.0;net8.0</TargetFrameworks>');
    expect(text).not.toContain('<TargetFramework>');
    expect(text).toContain(`<PropertyGroup Condition="'$(Configuration)' == 'Release'">`);
    expect(text).toContain(
      '<ProjectReference Include="..\\Contoso.Shop.Api\\Contoso.Shop.Api.csproj" />',
    );
    const after = (name: string) => result.properties.properties.find((p) => p.name === name)!;
    expect(after('LangVersion').origin.kind).toBe('project');
    expect(after('DefineConstants').configurations?.Release.value).toContain('AUDIT');
    expect((await demoContent(ROOT, 'Directory.Build.props'))!).toContain(
      '<LangVersion>latest</LangVersion>',
    );
  });

  it('changes the solution tree, all or nothing', async () => {
    await demoEditSolution(SHOP, [
      { op: 'addFolder', folder: '/src/Core/' },
      { op: 'move', project: DOMAIN, to: '/src/Core/' },
    ]);
    const nodes = DEMO_WORKSPACES.find((w) => w.path === SHOP)!.solution.nodes;
    const src = nodes.find((n) => n.type === 'folder' && n.name === 'src');
    expect(JSON.stringify(src)).toContain(
      '"name":"Core","children":[{"type":"project","name":"Contoso.Shop.Domain"',
    );
    const before = JSON.stringify(nodes);
    await expect(
      demoEditSolution(SHOP, [
        { op: 'removeFolder', folder: '/src/Core/' },
        { op: 'removeProject', project: 'none/None.csproj' },
      ]),
    ).rejects.toMatchObject({ code: 'dotnet-host-failed' });
    expect(JSON.stringify(DEMO_WORKSPACES.find((w) => w.path === SHOP)!.solution.nodes)).toBe(
      before,
    );
  });
});
