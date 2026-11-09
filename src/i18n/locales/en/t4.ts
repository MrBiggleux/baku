import type { Messages } from '../../index';

/** T4 text templates (lib/t4.ts, editor/t4.ts, store/t4.ts). */
export const t4: Messages['t4'] = {
  group: 'T4',
  transform: 'T4: transform this template',
  transformAll: 'T4: transform all templates',
  runTool: 'Run custom tool (T4)',
  channel: 'T4: {file}',
  transformed: { one: '{count} template transformed', other: '{count} templates transformed' },
  failed: 'The transformation of {file} failed',
  none: 'No T4 template in this workspace',
  toolMissing:
    'dotnet-t4 was not found: install it from Settings › Prerequisites (dotnet tool install --global dotnet-t4).',
  installTool: 'Open the prerequisites',
  keptOutput: 'The T4 template failed: {file} is compiled as it was last generated.',
  buildStopped: 'Build stopped: a T4 template failed',
  directives: {
    template: 'Template options: code language, access to the host (Host), debugging, base class.',
    parameter: 'Parameter given to the template by its caller (Session or -p name=value).',
    output: 'Extension and encoding of the generated file.',
    assembly: 'Assembly referenced by the template’s code (name, path or $(TargetPath)).',
    import: 'Namespace imported into the template’s code (like using).',
    include: 'File included here (.ttinclude): text and blocks.',
  },
  attributes: {
    language: 'Language of the code blocks: C# (default) or VB.',
    hostspecific: 'true: the Host property is available (Host.ResolvePath…).',
    debug: 'true: keeps the intermediate files for debugging.',
    inherits: 'Base class of the generated class.',
    extension: 'Extension of the generated file (.cs by default).',
    encoding: 'Encoding of the generated file.',
    name: 'Name of the assembly or of the parameter.',
    namespace: 'Namespace to import.',
    file: 'Path of the file to include, relative to the template.',
    once: 'true: the file is included only once.',
    type: '.NET type of the parameter.',
    visibility: 'Visibility of the generated class (runtime templates).',
    linePragmas: 'false: no #line directives in the generated code.',
    culture: 'Culture of the conversions to text.',
    compilerOptions: 'Options given to the compiler.',
  },
  snippets: {
    header: 'Header of a C# template',
    block: 'Control block',
    expression: 'Expression block',
    feature: 'Class feature block',
    foreach: 'foreach loop around text',
  },
  problems: {
    unclosed: 'Unclosed block: #> missing.',
    nested: 'A block cannot contain another one: #> missing before <#.',
    unknownDirective: 'Unknown directive: {subject}.',
    unknownAttribute: 'Unknown attribute: {subject}.',
    afterFeature:
      'A control block cannot follow a class feature block (<#+): move the functions to the end.',
    missingAttribute: 'Missing required attribute: {subject}.',
  },
};
