// Test helpers of the pattern templates (issue #55), shared by the catalogue test, the TypeScript
// check and the C# compile test: the contexts a template is generated in, and the variants of
// its parameters (defaults, each boolean flipped, each other choice). Not used by the app.
import { angularFacts, csharpValues, typescriptValues } from './context';
import type { TemplateValues } from './engine';
import type { TextStyle } from '../editorconfig';
import { defaultInputs } from './generate';
import type { TemplateManifest } from './manifest';

export const LF_STYLE: TextStyle = { indent: 'space', size: 4, eol: '\n', finalNewline: true };

/** C# contexts: a recent project (C# 12, nullable, records), and a conservative one (C# 9). */
export function csharpContexts(namespace: string): { name: string; values: TemplateValues }[] {
  return [
    {
      name: 'modern',
      values: csharpValues(
        {
          namespace,
          fileScoped: true,
          nullable: true,
          langVersion: 12,
          recordsAllowed: true,
          framework: 'net8.0',
        },
        true,
      ),
    },
    {
      name: 'legacy',
      values: csharpValues(
        {
          namespace,
          fileScoped: false,
          nullable: false,
          langVersion: 9,
          recordsAllowed: true,
          framework: 'net8.0',
        },
        false,
      ),
    },
  ];
}

const angularJson = (schematics: object = {}) =>
  JSON.stringify({ projects: { app: { root: '', prefix: 'app', schematics } } });
const packageJson = (version: number) =>
  JSON.stringify({ dependencies: { '@angular/core': `^${version}.0.0` } });

/** TypeScript contexts: plain TypeScript and Angular 20, 18, 15 and 14 workspaces. */
export function typescriptContexts(): { name: string; angular: number; values: TemplateValues }[] {
  const angular = (version: number) =>
    typescriptValues(
      angularFacts({ angularJson: angularJson(), packageJson: packageJson(version), dir: 'src' }),
    );
  return [
    { name: 'plain', angular: 0, values: typescriptValues(null) },
    { name: 'angular20', angular: 20, values: angular(20) },
    { name: 'angular18', angular: 18, values: angular(18) },
    { name: 'angular15', angular: 15, values: angular(15) },
    { name: 'angular14', angular: 14, values: angular(14) },
  ];
}

/** Inputs to try: the defaults, then each boolean flipped and each other choice alone. */
export function variants(manifest: TemplateManifest): Record<string, string | boolean>[] {
  const base = defaultInputs(manifest);
  const out = [base];
  for (const p of manifest.parameters) {
    if (p.type === 'boolean') out.push({ ...base, [p.id]: !base[p.id] });
    if (p.type === 'choice')
      for (const option of p.options!)
        if (option.value !== base[p.id]) out.push({ ...base, [p.id]: option.value });
  }
  return out;
}
