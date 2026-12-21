// Languages and files (issue #72): HTML, CSS and JSON servers, formatters, exclusions, AI
// exclusions, renaming a C# type with its file.
export const languages = {
  servers: {
    title: 'Language servers',
    schemas: 'Download JSON schemas',
    schemasDesc:
      'The JSON server validates and completes package.json, tsconfig.json, appsettings.json, launchSettings.json, global.json and hundreds of other files with the schemas of the SchemaStore catalogue, downloaded on first use, then cached.',
  },
  formatters: {
    title: 'Formatting',
    hint: '“Automatic” takes the project’s Prettier when it is installed and configured (.prettierrc), the language server otherwise. Without the chosen tool, the language server formats.',
    of: 'Formatting: {language}',
    choices: {
      auto: 'Automatic',
      lsp: 'Language server',
      prettier: 'Project’s Prettier',
      'dotnet-format': 'dotnet format',
    },
    dotnetStyle: 'dotnet format: code style too',
    dotnetStyleDesc:
      'After the whitespace, applies the style preferences of .editorconfig (dotnet format style). Slower: the project is loaded.',
    failed: '{formatter} could not format {name}',
  },
  groups: {
    csharp: 'C#',
    typescript: 'TypeScript and JavaScript',
    html: 'HTML',
    css: 'CSS, SCSS and Less',
    json: 'JSON',
    markdown: 'Markdown',
    yaml: 'YAML',
  },
  exclusions: {
    title: 'Exclusions',
    user: 'Excluded files and folders (every workspace)',
    help: 'One pattern per line, as in a .gitignore: dist/, *.min.js, **/generated/**. They leave the explorer, the search, “Go to file” and the file watcher.',
    workspace: 'Exclusions of {name}',
    workspaceHelp:
      'Added to yours for this workspace, saved in .baku/settings.json (to share with the team through Git).',
    workspaceAi: 'Files the AI may not read in {name}',
    workspaceAiHelp:
      'Added to those of Settings › AI, saved in .baku/settings.json (“ai.exclude”).',
    noWorkspace: 'Open a workspace to set its own exclusions.',
    saveFailed: 'Could not save .baku/settings.json',
  },
  ai: {
    title: 'Files the AI may not read',
    help: 'One pattern per line, as in a .gitignore. The AI never reads these files: not through its tools, its context chips or the search results. Secret values of appsettings*.json files (passwords, keys, connection strings) are always masked.',
  },
  rename: {
    typeTitle: 'Rename the type too?',
    typeMessage: '{file} declares the type {from}. Rename it to {to}, with all its uses?',
    typeConfirm: 'Rename the type',
    fileTitle: 'Rename the file too?',
    fileMessage: 'The type {to} is alone in {file}. Rename the file to {name}?',
    fileConfirm: 'Rename the file',
    keep: 'Do not rename',
    failed: 'The type could not be renamed',
  },
};
