import type { Messages } from '../../index';

export const languages: Messages['languages'] = {
  servers: {
    title: 'Jezički serveri',
    schemas: 'Preuzimaj JSON šeme',
    schemasDesc:
      'JSON server proverava i dopunjuje package.json, tsconfig.json, appsettings.json, launchSettings.json, global.json i stotine drugih fajlova šemama iz kataloga SchemaStore, preuzetim pri prvoj upotrebi i sačuvanim u kešu.',
  },
  formatters: {
    title: 'Formatiranje',
    hint: '„Automatski” bira Prettier projekta kada je instaliran i podešen (.prettierrc), a inače jezički server. Bez izabranog alata formatira jezički server.',
    of: 'Formatiranje: {language}',
    choices: {
      auto: 'Automatski',
      lsp: 'Jezički server',
      prettier: 'Prettier projekta',
      'dotnet-format': 'dotnet format',
    },
    dotnetStyle: 'dotnet format: i stil koda',
    dotnetStyleDesc:
      'Posle razmaka primenjuje stilska podešavanja iz .editorconfig (dotnet format style). Sporije: projekat se učitava.',
    failed: '{formatter} nije uspeo da formatira {name}',
  },
  groups: {
    csharp: 'C#',
    typescript: 'TypeScript i JavaScript',
    html: 'HTML',
    css: 'CSS, SCSS i Less',
    json: 'JSON',
    markdown: 'Markdown',
    yaml: 'YAML',
  },
  exclusions: {
    title: 'Izuzeci',
    user: 'Izuzeti fajlovi i fascikle (svi radni prostori)',
    help: 'Jedan obrazac po redu, kao u .gitignore: dist/, *.min.js, **/generated/**. Nestaju iz istraživača, pretrage, „Idi na fajl” i praćenja fajlova.',
    workspace: 'Izuzeci za {name}',
    workspaceHelp:
      'Dodaju se vašim za ovaj radni prostor, čuvaju se u .baku/settings.json (za deljenje sa timom kroz Git).',
    workspaceAi: 'Fajlovi zabranjeni za AI u {name}',
    workspaceAiHelp:
      'Dodaju se onima iz Podešavanja › AI, čuvaju se u .baku/settings.json („ai.exclude”).',
    noWorkspace: 'Otvorite radni prostor da biste podesili njegove izuzetke.',
    saveFailed: 'Nije moguće sačuvati .baku/settings.json',
  },
  ai: {
    title: 'Fajlovi zabranjeni za AI',
    help: 'Jedan obrazac po redu, kao u .gitignore. AI nikada ne čita ove fajlove: ni kroz alate, ni kroz elemente konteksta, ni kroz rezultate pretrage. Tajne vrednosti iz appsettings*.json (lozinke, ključevi, nizovi za povezivanje) uvek su skrivene.',
  },
  rename: {
    typeTitle: 'Preimenovati i tip?',
    typeMessage: '{file} deklariše tip {from}. Preimenovati ga u {to}, sa svim upotrebama?',
    typeConfirm: 'Preimenuj tip',
    fileTitle: 'Preimenovati i fajl?',
    fileMessage: 'Tip {to} je jedini u {file}. Preimenovati fajl u {name}?',
    fileConfirm: 'Preimenuj fajl',
    keep: 'Ne preimenuj',
    failed: 'Tip nije moguće preimenovati',
  },
};
