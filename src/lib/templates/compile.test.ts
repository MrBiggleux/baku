// The generated C# compiles (issue #55). Ignored by default: it needs the .NET SDK (8 or later)
// and NuGet. `BAKU_TEMPLATES_DOTNET=1 npx vitest run src/lib/templates/compile.test.ts` generates
// every C# template, in every variant, into two `dotnet new classlib` projects (C# 12 with
// nullable, file-scoped namespaces and records; C# 9 without them), registers the services of
// each variant in an `IServiceCollection` extension method through the registration edit, and
// builds both with warnings as errors.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdits } from '../rename';
import { generate } from './generate';
import { pascal } from './names';
import { registrationEdit, registrationSites } from './registration';
import { builtinTemplates } from './registry';
import { LF_STYLE, csharpContexts, variants } from './testing';

const enabled = process.env.BAKU_TEMPLATES_DOTNET === '1';

/** Packages of the projects: those the templates name, and the DI abstractions. */
const PACKAGES: Record<string, string> = {
  'Microsoft.Extensions.DependencyInjection.Abstractions': '8.0.2',
  'Microsoft.Extensions.Logging.Abstractions': '8.0.2',
};

const run = (args: string[], cwd: string) => {
  const result = spawnSync('dotnet', args, { cwd, encoding: 'utf8', timeout: 540_000 });
  return { code: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
};

describe.skipIf(!enabled)('generated C# (dotnet build)', () => {
  it(
    'compiles every template and variant, with the registrations',
    { timeout: 600_000 },
    async () => {
      const { templates } = await builtinTemplates();
      const csharp = templates.filter((t) => t.manifest.language === 'csharp');
      for (const t of csharp)
        for (const p of t.manifest.packages ?? []) if (p.version) PACKAGES[p.id] = p.version;
      const root = mkdtempSync(join(tmpdir(), 'baku-templates-'));
      try {
        for (const context of csharpContexts('placeholder')) {
          const dir = join(root, context.name);
          const created = run(['new', 'classlib', '-n', 'Gen', '-f', 'net8.0', '-o', dir], root);
          expect(created.code, created.output).toBe(0);
          rmSync(join(dir, 'Class1.cs'));
          const modern = context.name === 'modern';
          const references = Object.entries(PACKAGES)
            .map(([id, version]) => `    <PackageReference Include="${id}" Version="${version}" />`)
            .join('\n');
          writeFileSync(
            join(dir, 'Gen.csproj'),
            `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <ImplicitUsings>disable</ImplicitUsings>
    <Nullable>${modern ? 'enable' : 'disable'}</Nullable>
    <LangVersion>${modern ? '12' : '9'}</LangVersion>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
${references}
  </ItemGroup>
</Project>
`,
          );
          let files = 0;
          let registrations = 0;
          for (const template of csharp) {
            const id = pascal(template.manifest.id.replace(/^csharp\./, ''));
            const all = variants(template.manifest);
            for (const [index, inputs] of all.entries()) {
              const namespace = `Gen.${id}.V${index}`;
              const values = { ...context.values, namespace };
              const folder = join(dir, id, `V${index}`);
              // A variant that does not create a class uses the user's: the default variant's.
              const defaults = generate(template, all[0], values, () => LF_STYLE).files;
              const out = generate(template, inputs, values, () => LF_STYLE);
              for (const file of [...defaults, ...out.files]) {
                mkdirSync(dirname(join(folder, file.path)), { recursive: true });
                writeFileSync(join(folder, file.path), file.text);
                files++;
              }
              if (!out.registration) continue;
              // The registration edit, into an extension method of its own namespace.
              const body = `public static class Registrations\n{\n    public static IServiceCollection Add${id}(this IServiceCollection services)\n    {\n        return services;\n    }\n}\n`;
              const setupNamespace = `Gen.Setup.${id}.V${index}`;
              const setup = `using Microsoft.Extensions.DependencyInjection;\n\n${
                modern
                  ? `namespace ${setupNamespace};\n\n${body}`
                  : `namespace ${setupNamespace}\n{\n${body.replace(/^(?=.)/gm, '    ')}}\n`
              }`;
              const [site] = registrationSites([{ path: 'Setup.cs', text: setup }], '');
              expect(site?.kind).toBe('extension');
              const edit = registrationEdit(
                setup,
                site,
                out.registration.lines,
                out.registration.usings,
              );
              writeFileSync(join(folder, 'Setup.cs'), applyEdits(setup, edit.edits));
              registrations++;
            }
          }
          console.log(`${context.name}: ${files} files, ${registrations} registrations`);
          const build = run(['build', '-nologo', '-v', 'q', '-clp:NoSummary'], dir);
          const problems = build.output
            .split('\n')
            .filter((l) => /\b(error|warning) [A-Z]+\d+/.test(l))
            .map((l) => l.replace(`${dir}/`, ''));
          console.log(
            `${context.name}: dotnet build exit ${build.code}, ${problems.length} problems`,
          );
          expect(problems).toEqual([]);
          expect(build.code, build.output).toBe(0);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});
