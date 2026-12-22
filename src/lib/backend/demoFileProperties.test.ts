import { describe, expect, it } from 'vitest';
import { demoFileProperties, demoIncludeFiles, demoSetFileProperties } from './demoFileProperties';
import { demoContent, demoFs } from './demoFs';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';
const PROJECT = 'src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj';
const MAIL = 'src/Contoso.Shop.Infrastructure/Emails/order-confirmed.html';

describe('demo file properties', () => {
  it('embeds a file, then puts the project back as it was', async () => {
    const before = await demoContent(ROOT, PROJECT);
    expect(await demoFileProperties(SHOP, PROJECT, MAIL)).toMatchObject({
      buildAction: 'None',
      origin: { kind: 'sdk' },
    });
    const { properties } = await demoSetFileProperties(SHOP, PROJECT, MAIL, {
      buildAction: 'EmbeddedResource',
      metadata: { CopyToOutputDirectory: 'Always' },
    });
    expect(properties).toMatchObject({
      buildAction: 'EmbeddedResource',
      copyToOutputDirectory: 'Always',
      manifestName: 'Contoso.Shop.Infrastructure.Emails.order-confirmed.html',
      origin: { kind: 'project' },
    });
    const text = await demoContent(ROOT, PROJECT);
    expect(text).toContain('<None Remove="Emails\\order-confirmed.html" />');
    expect(text).toContain('<EmbeddedResource Include="Emails\\order-confirmed.html">');
    const back = await demoSetFileProperties(SHOP, PROJECT, MAIL, {
      buildAction: 'None',
      metadata: { CopyToOutputDirectory: null },
    });
    expect(back.properties.buildAction).toBe('None');
    expect((await demoContent(ROOT, PROJECT))!.replace(/\s+/g, '')).toBe(
      before!.replace(/\s+/g, ''),
    );
  });

  it('takes a file out of the project', async () => {
    const out = await demoSetFileProperties(SHOP, PROJECT, MAIL, { buildAction: '' });
    expect(out.properties.buildAction).toBeUndefined();
    await demoSetFileProperties(SHOP, PROJECT, MAIL, { buildAction: 'None' });
  });

  it('adds files to a classic project, which lists them', async () => {
    const root = '/demo/tailspin-intranet';
    const solution = `${root}/Tailspin.Intranet.sln`;
    const project = 'src/Tailspin.Intranet.Web/Tailspin.Intranet.Web.csproj';
    const [added] = await demoFs.import(
      root,
      ['/demo/downloads/logo.svg'],
      'src/Tailspin.Intranet.Web',
    );
    expect((await demoFileProperties(solution, project, added.path)).buildAction).toBeUndefined();
    await demoIncludeFiles(solution, project, added.files);
    expect((await demoFileProperties(solution, project, added.path)).buildAction).toBe('Content');
  });

  it('scans a folder for its projects and loose files', async () => {
    const scan = await demoFs.scan(ROOT, `${ROOT}/tools/`);
    expect(scan).toEqual({
      name: 'tools',
      base: 'tools',
      projects: ['Contoso.Shop.Seeder/Contoso.Shop.Seeder.csproj'],
      files: ['README.md', 'scripts/reset-database.ps1'],
      truncated: false,
    });
    await expect(demoFs.scan(ROOT, 'nowhere')).rejects.toMatchObject({ code: 'not-found' });
  });
});
