// Help topic of issue #72: the HTML, CSS and JSON servers with the SchemaStore schemas, the
// project's formatters, renaming a C# type with its file, the exclusions and the AI exclusions,
// in the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'HTML, CSS, JSON, mise en forme et exclusions',
  summary:
    'Les serveurs HTML, CSS et JSON avec les schémas SchemaStore, Prettier et dotnet format, le type C# renommé avec son fichier, les fichiers exclus de l’explorateur, de la recherche et de l’IA.',
  keywords:
    'html css scss less json jsonc schéma schemastore package.json tsconfig appsettings launchsettings global.json prettier prettierrc prettierignore dotnet format mise en forme formateur renommer type fichier exclusions exclure motif gitignore ia secrets env pfx clé',
  blocks: [
    {
      type: 'p',
      text: 'Le premier fichier HTML, CSS, SCSS, Less ou JSON d’un onglet démarre le serveur de son langage, celui de VS Code (**vscode-langservers-extracted**, licence MIT), sur le **Node.js** de la machine. Il est téléchargé une fois depuis le registre npm avec ses paquets (environ 13 Mo), vérifiés par leur empreinte SHA-256.',
    },
    {
      type: 'list',
      items: [
        '**HTML** : complétion des éléments et des attributs, info-bulles, mise en forme, et l’aide du CSS et du JavaScript des blocs `<style>` et `<script>`. Les modèles d’un projet Angular gardent le [serveur Angular](#intelligence).',
        '**CSS, SCSS, Less** : complétion des propriétés et des valeurs (variables SCSS comprises), documentation au survol, avertissements (propriété inconnue, règle vide).',
        '**JSON** : erreurs de syntaxe (virgule finale, commentaire là où il est interdit), structure dans le panneau [Structure](#outline), et, avec un schéma, la complétion des clés et des valeurs, leur documentation et leur vérification.',
      ],
    },
    { type: 'h', text: 'Schémas JSON' },
    {
      type: 'p',
      text: 'Le catalogue **SchemaStore** donne le schéma de centaines de fichiers connus : `package.json`, `tsconfig.json`, `appsettings*.json`, `launchSettings.json`, `global.json`… Il est téléchargé à la première ouverture d’un fichier JSON, jamais au démarrage, puis gardé en cache et rafraîchi chaque semaine ; un fichier qui nomme son schéma (`"$schema"`) l’obtient de la même façon. **Réglages › Langages et fichiers** ({key:settings}) › **Télécharger les schémas JSON** coupe ces téléchargements.',
    },
    { type: 'h', text: 'Mise en forme' },
    {
      type: 'table',
      head: ['Choix', 'Ce qui met en forme'],
      rows: [
        [
          'Automatique',
          'le Prettier du projet quand il est installé (`node_modules`) et configuré (`.prettierrc`…), sinon le serveur de langage',
        ],
        ['Serveur de langage', 'Roslyn, TypeScript, HTML, CSS, JSON'],
        [
          'Prettier du projet',
          'celui de l’espace de travail, jamais téléchargé ; il suit `.prettierrc` et `.prettierignore`',
        ],
        ['dotnet format', '`dotnet format whitespace` du SDK .NET sur le seul fichier (C#)'],
      ],
    },
    {
      type: 'list',
      items: [
        'Le choix se fait par langage dans **Réglages › Langages et fichiers**. Sans l’outil choisi, le serveur de langage met en forme.',
        '**Mettre en forme le document** ({key:formatDocument}) et **Mettre en forme à l’enregistrement** (Réglages › Éditeur) passent par le même chemin.',
        '**dotnet format : style du code aussi** applique en plus les préférences de style du `.editorconfig` (`dotnet format style`) : plus lent, le projet est chargé.',
      ],
    },
    { type: 'h', text: 'Renommer un type avec son fichier' },
    {
      type: 'list',
      items: [
        'Renommer `Order.cs` en `PurchaseOrder.cs` dans l’explorateur, quand le fichier ne déclare que le type `Order`, propose de renommer aussi le type, avec toutes ses utilisations, par le serveur C#.',
        'Renommer le type `Order` ({key:rename}) seul dans `Order.cs` propose de renommer le fichier.',
      ],
    },
    { type: 'h', text: 'Exclusions' },
    {
      type: 'p',
      text: 'Les motifs exclus, un par ligne comme dans un `.gitignore` (`dist/`, `*.min.js`, `**/generated/**`), disparaissent de l’explorateur, de la [recherche](#search), de « Aller au fichier » et du suivi des fichiers. Les vôtres valent pour tous les espaces de travail ; ceux d’un espace de travail sont enregistrés dans son `.baku/settings.json` (`files.exclude`), à partager avec l’équipe par Git.',
    },
    { type: 'h', text: 'Fichiers interdits à l’IA' },
    {
      type: 'p',
      text: 'L’[IA](#ai) ne lit jamais les fichiers de **Réglages › IA › Fichiers interdits à l’IA** ni ceux de `ai.exclude` du `.baku/settings.json` : ni par ses outils (lecture, recherche, références), ni par les éléments de contexte. Par défaut : `.env*`, `secrets.json` (secrets utilisateur), `*.pfx`, `*.key`. Les valeurs secrètes des `appsettings*.json` (mots de passe, clés, jetons, chaînes de connexion) sont toujours masquées par le nom de leur clé.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'HTML, CSS, JSON, formatting and exclusions',
  summary:
    'The HTML, CSS and JSON servers with the SchemaStore schemas, Prettier and dotnet format, a C# type renamed with its file, files excluded from the explorer, the search and the AI.',
  keywords:
    'html css scss less json jsonc schema schemastore package.json tsconfig appsettings launchsettings global.json prettier prettierrc prettierignore dotnet format formatting formatter rename type file exclusions exclude pattern gitignore ai secrets env pfx key',
  blocks: [
    {
      type: 'p',
      text: 'The first HTML, CSS, SCSS, Less or JSON file of a tab starts the server of its language, VS Code’s (**vscode-langservers-extracted**, MIT licence), on the **Node.js** of the machine. It is downloaded once from the npm registry with its packages (about 13 MB), checked by their SHA-256 digest.',
    },
    {
      type: 'list',
      items: [
        '**HTML**: completion of elements and attributes, hovers, formatting, and the help of the CSS and JavaScript of the `<style>` and `<script>` blocks. The templates of an Angular project keep the [Angular server](#intelligence).',
        '**CSS, SCSS, Less**: completion of properties and values (SCSS variables included), documentation on hover, warnings (unknown property, empty rule).',
        '**JSON**: syntax errors (trailing comma, a comment where none is allowed), structure in the [Outline](#outline) panel, and, with a schema, completion of keys and values, their documentation and their checks.',
      ],
    },
    { type: 'h', text: 'JSON schemas' },
    {
      type: 'p',
      text: 'The **SchemaStore** catalogue gives the schema of hundreds of well-known files: `package.json`, `tsconfig.json`, `appsettings*.json`, `launchSettings.json`, `global.json`… It is downloaded when a JSON file is first opened, never at start-up, then cached and refreshed every week; a file that names its schema (`"$schema"`) gets it the same way. **Settings › Languages and files** ({key:settings}) › **Download JSON schemas** turns these downloads off.',
    },
    { type: 'h', text: 'Formatting' },
    {
      type: 'table',
      head: ['Choice', 'What formats'],
      rows: [
        [
          'Automatic',
          'the project’s Prettier when it is installed (`node_modules`) and configured (`.prettierrc`…), the language server otherwise',
        ],
        ['Language server', 'Roslyn, TypeScript, HTML, CSS, JSON'],
        [
          'Project’s Prettier',
          'the workspace’s own, never downloaded; it follows `.prettierrc` and `.prettierignore`',
        ],
        ['dotnet format', 'the .NET SDK’s `dotnet format whitespace` on the file alone (C#)'],
      ],
    },
    {
      type: 'list',
      items: [
        'The choice is made per language in **Settings › Languages and files**. Without the chosen tool, the language server formats.',
        '**Format Document** ({key:formatDocument}) and **Format on save** (Settings › Editor) take the same path.',
        '**dotnet format: code style too** also applies the style preferences of `.editorconfig` (`dotnet format style`): slower, the project is loaded.',
      ],
    },
    { type: 'h', text: 'Renaming a type with its file' },
    {
      type: 'list',
      items: [
        'Renaming `Order.cs` to `PurchaseOrder.cs` in the explorer, when the file declares only the type `Order`, offers to rename the type too, with all its uses, through the C# server.',
        'Renaming the type `Order` ({key:rename}) alone in `Order.cs` offers to rename the file.',
      ],
    },
    { type: 'h', text: 'Exclusions' },
    {
      type: 'p',
      text: 'Excluded patterns, one per line as in a `.gitignore` (`dist/`, `*.min.js`, `**/generated/**`), leave the explorer, the [search](#search), “Go to file” and the file watcher. Yours apply to every workspace; a workspace’s are saved in its `.baku/settings.json` (`files.exclude`), to share with the team through Git.',
    },
    { type: 'h', text: 'Files the AI may not read' },
    {
      type: 'p',
      text: 'The [AI](#ai) never reads the files of **Settings › AI › Files the AI may not read** nor those of `ai.exclude` in `.baku/settings.json`: not through its tools (reading, search, references), not through the context chips. By default: `.env*`, `secrets.json` (user secrets), `*.pfx`, `*.key`. Secret values of `appsettings*.json` files (passwords, keys, tokens, connection strings) are always masked by the name of their key.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'HTML, CSS, JSON, formatiranje i izuzeci',
  summary:
    'HTML, CSS i JSON serveri sa šemama iz SchemaStore, Prettier i dotnet format, C# tip preimenovan zajedno sa fajlom, fajlovi izuzeti iz istraživača, pretrage i AI.',
  keywords:
    'html css scss less json jsonc šema schemastore package.json tsconfig appsettings launchsettings global.json prettier prettierrc prettierignore dotnet format formatiranje formater preimenovanje tip fajl izuzeci izuzmi obrazac gitignore ai tajne env pfx ključ',
  blocks: [
    {
      type: 'p',
      text: 'Prvi HTML, CSS, SCSS, Less ili JSON fajl u kartici pokreće server tog jezika, onaj iz VS Code-a (**vscode-langservers-extracted**, MIT licenca), na **Node.js**-u računara. Preuzima se jednom iz npm registra sa svojim paketima (oko 13 MB), provereno SHA-256 otiskom.',
    },
    {
      type: 'list',
      items: [
        '**HTML**: dopuna elemenata i atributa, opisi pri prelasku mišem, formatiranje i pomoć za CSS i JavaScript u blokovima `<style>` i `<script>`. Šabloni Angular projekta zadržavaju [Angular server](#intelligence).',
        '**CSS, SCSS, Less**: dopuna svojstava i vrednosti (uključujući SCSS promenljive), dokumentacija pri prelasku mišem, upozorenja (nepoznato svojstvo, prazno pravilo).',
        '**JSON**: sintaksne greške (zarez na kraju, komentar gde nije dozvoljen), struktura u panelu [Struktura](#outline), a sa šemom dopuna ključeva i vrednosti, njihova dokumentacija i provera.',
      ],
    },
    { type: 'h', text: 'JSON šeme' },
    {
      type: 'p',
      text: 'Katalog **SchemaStore** daje šemu stotina poznatih fajlova: `package.json`, `tsconfig.json`, `appsettings*.json`, `launchSettings.json`, `global.json`… Preuzima se pri prvom otvaranju JSON fajla, nikada pri pokretanju, zatim se čuva u kešu i osvežava svake nedelje; fajl koji navodi svoju šemu (`"$schema"`) dobija je na isti način. **Podešavanja › Jezici i fajlovi** ({key:settings}) › **Preuzimaj JSON šeme** isključuje ova preuzimanja.',
    },
    { type: 'h', text: 'Formatiranje' },
    {
      type: 'table',
      head: ['Izbor', 'Šta formatira'],
      rows: [
        [
          'Automatski',
          'Prettier projekta kada je instaliran (`node_modules`) i podešen (`.prettierrc`…), inače jezički server',
        ],
        ['Jezički server', 'Roslyn, TypeScript, HTML, CSS, JSON'],
        [
          'Prettier projekta',
          'onaj iz radnog prostora, nikada preuziman; prati `.prettierrc` i `.prettierignore`',
        ],
        ['dotnet format', '`dotnet format whitespace` iz .NET SDK-a, samo na tom fajlu (C#)'],
      ],
    },
    {
      type: 'list',
      items: [
        'Izbor se pravi po jeziku u **Podešavanja › Jezici i fajlovi**. Bez izabranog alata formatira jezički server.',
        '**Formatiraj dokument** ({key:formatDocument}) i **Formatiraj pri čuvanju** (Podešavanja › Uređivač) idu istim putem.',
        '**dotnet format: i stil koda** dodatno primenjuje stilska podešavanja iz `.editorconfig` (`dotnet format style`): sporije, projekat se učitava.',
      ],
    },
    { type: 'h', text: 'Preimenovanje tipa zajedno sa fajlom' },
    {
      type: 'list',
      items: [
        'Preimenovanje `Order.cs` u `PurchaseOrder.cs` u istraživaču, kada fajl deklariše samo tip `Order`, nudi da se preimenuje i tip, sa svim upotrebama, preko C# servera.',
        'Preimenovanje tipa `Order` ({key:rename}) koji je jedini u `Order.cs` nudi da se preimenuje fajl.',
      ],
    },
    { type: 'h', text: 'Izuzeci' },
    {
      type: 'p',
      text: 'Izuzeti obrasci, jedan po redu kao u `.gitignore` (`dist/`, `*.min.js`, `**/generated/**`), nestaju iz istraživača, [pretrage](#search), „Idi na fajl” i praćenja fajlova. Vaši važe za sve radne prostore; obrasci radnog prostora čuvaju se u njegovom `.baku/settings.json` (`files.exclude`), za deljenje sa timom kroz Git.',
    },
    { type: 'h', text: 'Fajlovi zabranjeni za AI' },
    {
      type: 'p',
      text: '[AI](#ai) nikada ne čita fajlove iz **Podešavanja › AI › Fajlovi zabranjeni za AI** ni one iz `ai.exclude` u `.baku/settings.json`: ni kroz alate (čitanje, pretraga, reference), ni kroz elemente konteksta. Podrazumevano: `.env*`, `secrets.json` (korisničke tajne), `*.pfx`, `*.key`. Tajne vrednosti iz `appsettings*.json` (lozinke, ključevi, tokeni, nizovi za povezivanje) uvek su skrivene po imenu ključa.',
    },
  ],
};
