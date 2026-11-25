// Help topic "C# scratches and SQL console" (LINQPad-like): a scratch run with a project's types, packages and DbContext, `.Dump()`, completion, the SQL console. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Scratches C# et console SQL',
  summary:
    'Exécuter du C# avec les types, les paquets et le DbContext d’un projet, voir les résultats en grilles (.Dump()), et interroger la base en SQL.',
  keywords:
    'scratch linqpad csx repl script c# dump grille résultats dbcontext entity framework requête linq sql console sqlserver postgres sqlite mysql connexion appsettings complétion',
  blocks: [
    {
      type: 'p',
      text: 'Un **scratch C#** (`.csx`) s’exécute avec les types, les paquets, la configuration et les DbContext d’un projet de la solution, comme LINQPad. **Scratch : nouveau scratch C#** (palette, {key:commandPalette}) le crée dans `.baku/scratch/`.',
    },
    {
      type: 'steps',
      items: [
        'Choisissez le **projet** dans le panneau **Scratch** (sans projet : .NET seul) ; s’il a un DbContext, il est créé comme le fait `dotnet ef` et disponible sous le nom `db`.',
        'Écrivez des instructions, `await` compris ; `.Dump("titre")` affiche une valeur, et la dernière expression sans point-virgule s’affiche aussi.',
        '**{key:mod} + Entrée** exécute le scratch (la sélection seule s’il y en a une) ; les erreurs de compilation se placent sur leurs lignes.',
      ],
    },
    {
      type: 'list',
      items: [
        'Une séquence d’objets devient une **grille**, un objet un tableau de propriétés ; les valeurs imbriquées se déplient d’un clic. Copier une grille la colle dans un tableur.',
        'Une requête Entity Framework montre son **SQL généré** au-dessus des lignes.',
        'La complétion, l’info-bulle et les diagnostics viennent du compilateur, avec les types du projet.',
        'Une exception affiche sa pile : ses cadres ouvrent le code, et **Analyser la pile** l’ouvre dans l’analyse des piles d’appels.',
      ],
    },
    { type: 'h', text: 'Console SQL' },
    {
      type: 'p',
      text: 'Une requête **SQL** (`.sql`, **Scratch : nouvelle requête SQL**) passe par le fournisseur du projet lui-même (SQL Server, PostgreSQL, SQLite, MySQL) : sur la connexion du DbContext, ou sur une chaîne de connexion de son appsettings. Chaque jeu de résultats s’affiche en grille.',
    },
    {
      type: 'tip',
      text: 'Le projet est généré quand le scratch démarre ; après une modification de la solution, **Regénérer et redémarrer**. Une génération faite ailleurs est reprise au scratch suivant.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'C# scratches and SQL console',
  summary:
    'Run C# with a project’s types, packages and DbContext, see the results as grids (.Dump()), and query the database in SQL.',
  keywords:
    'scratch linqpad csx repl script c# dump grid results dbcontext entity framework linq query sql console sqlserver postgres sqlite mysql connection appsettings completion',
  blocks: [
    {
      type: 'p',
      text: 'A **C# scratch** (`.csx`) runs with the types, packages, configuration and DbContexts of a project of the solution, like LINQPad. **Scratch: new C# scratch** (palette, {key:commandPalette}) creates it in `.baku/scratch/`.',
    },
    {
      type: 'steps',
      items: [
        'Choose the **project** in the **Scratch** panel (no project: .NET alone); when it has a DbContext, it is created as `dotnet ef` does and available as `db`.',
        'Write statements, `await` included; `.Dump("title")` shows a value, and the last expression without a semicolon shows too.',
        '**{key:mod} + Enter** runs the scratch (the selection only, if any); compile errors go on their lines.',
      ],
    },
    {
      type: 'list',
      items: [
        'A sequence of objects becomes a **grid**, an object a table of properties; nested values open with a click. Copying a grid pastes it into a spreadsheet.',
        'An Entity Framework query shows its **generated SQL** above its rows.',
        'Completion, quick info and diagnostics come from the compiler, with the project’s types.',
        'An exception shows its stack: its frames open the code, and **Analyse the trace** opens it in the stack trace analysis.',
      ],
    },
    { type: 'h', text: 'SQL console' },
    {
      type: 'p',
      text: 'A **SQL** query (`.sql`, **Scratch: new SQL query**) goes through the project’s own provider (SQL Server, PostgreSQL, SQLite, MySQL): on the DbContext’s connection, or on a connection string of its appsettings. Each result set shows as a grid.',
    },
    {
      type: 'tip',
      text: 'The project is built when the scratch starts; after a change of the solution, **Build and restart**. A build made elsewhere is taken by the next scratch run.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'C# scratch-evi i SQL konzola',
  summary:
    'Izvršavanje C#-a sa tipovima, paketima i DbContext-om projekta, rezultati kao mreže (.Dump()) i upiti nad bazom u SQL-u.',
  keywords:
    'scratch linqpad csx repl skripta c# dump mreža rezultati dbcontext entity framework linq upit sql konzola sqlserver postgres sqlite mysql veza appsettings dovršavanje',
  blocks: [
    {
      type: 'p',
      text: '**C# scratch** (`.csx`) se izvršava sa tipovima, paketima, konfiguracijom i DbContext-ima projekta rešenja, kao LINQPad. **Scratch: novi C# scratch** (paleta, {key:commandPalette}) ga pravi u `.baku/scratch/`.',
    },
    {
      type: 'steps',
      items: [
        'Izaberite **projekat** u panelu **Scratch** (bez projekta: samo .NET); ako ima DbContext, pravi se kao što to radi `dotnet ef` i dostupan je kao `db`.',
        'Pišite naredbe, uključujući `await`; `.Dump("naslov")` prikazuje vrednost, a i poslednji izraz bez tačke-zareza se prikazuje.',
        '**{key:mod} + Enter** izvršava scratch (samo izbor, ako postoji); greške kompajliranja idu na svoje redove.',
      ],
    },
    {
      type: 'list',
      items: [
        'Niz objekata postaje **mreža**, objekat tabela svojstava; ugnježdene vrednosti se otvaraju klikom. Kopirana mreža se lepi u tabelu.',
        'Entity Framework upit prikazuje svoj **generisani SQL** iznad redova.',
        'Dovršavanje, opis i dijagnostika dolaze od kompajlera, sa tipovima projekta.',
        'Izuzetak prikazuje svoj stek: njegovi frejmovi otvaraju kod, a **Analiziraj stek** ga otvara u analizi steka poziva.',
      ],
    },
    { type: 'h', text: 'SQL konzola' },
    {
      type: 'p',
      text: '**SQL** upit (`.sql`, **Scratch: novi SQL upit**) ide kroz dobavljača samog projekta (SQL Server, PostgreSQL, SQLite, MySQL): preko veze DbContext-a ili niske za povezivanje iz njegovog appsettings-a. Svaki skup rezultata se prikazuje kao mreža.',
    },
    {
      type: 'tip',
      text: 'Build projekta se pravi kad scratch krene; posle izmene rešenja, **Build i ponovno pokretanje**. Build napravljen drugde preuzima se pri sledećem pokretanju.',
    },
  ],
};
