// Help topic "Sass and Less": the style sheets of Angular and AngularJS projects (SCSS, indented Sass, Less): highlighting, imports, Angular's component style, the compilation of Web Compiler's compilerconfig.json, the preview. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Sass et Less',
  summary:
    'Les feuilles SCSS, Sass et Less des projets Angular et AngularJS : imports navigables, style des nouveaux composants, compilation à l’enregistrement.',
  keywords:
    'sass scss less css style feuille préprocesseur import use forward partial partiel _index node_modules includepaths angular.json schematics composant styleurl angularjs web compiler compilerconfig.json compiler enregistrement lessc aperçu',
  blocks: [
    {
      type: 'list',
      items: [
        '**Coloration** des `.scss`, `.sass` (syntaxe indentée) et `.less` ; complétion, survol et avertissements par le serveur CSS pour SCSS et Less ([langages](#languages)).',
        '**Aller à la définition** (F12, {key:mod}+clic) sur l’adresse d’un `@use`, `@forward` ou `@import` ouvre la feuille visée : partiels `_nom`, fichiers `_index`, paquets de node_modules (`~bootstrap/…` ou `bootstrap/…`) et `stylePreprocessorOptions.includePaths` d’angular.json.',
        'Un **nouveau composant Angular** ([explorateur](#explorer)) prend le style d’angular.json (`schematics` du composant, sinon `inlineStyleLanguage`) : CSS, SCSS, Sass ou Less, modifiable dans la fenêtre.',
      ],
    },
    { type: 'h', text: 'Sites AngularJS et ASP.NET MVC : compilation' },
    {
      type: 'p',
      text: 'Sans Angular CLI pour compiler les styles, Baku lit les `compilerconfig.json` de l’extension **Web Compiler** de Visual Studio : enregistrer une feuille listée la compile dans la Sortie, avec `npx sass` ou `npx lessc` (le Node.js de la machine). Enregistrer un partiel recompile les feuilles de la même famille.',
    },
    {
      type: 'list',
      items: [
        '**Ajouter à la compilation des styles** (menu d’une feuille dans l’explorateur, ou la palette) l’inscrit dans le `compilerconfig.json` le plus proche, ou en crée un dans le dossier du projet.',
        '**Styles : compiler toutes les feuilles Sass et Less** (palette) compile toutes les entrées de l’espace de travail.',
        'L’[aperçu des composants](#preview) d’un composant AngularJS charge les feuilles de la page du site (`index.html` ou `_Layout.cshtml`), une source Sass ou Less remplacée par son CSS compilé ; en React et en Angular, les feuilles globales Sass ou Less sont compilées par Vite quand `sass` ou `less` est installé.',
      ],
    },
    {
      type: 'tip',
      text: 'Les options minify et sourceMap de chaque entrée sont respectées ; le fichier reste lisible par Web Compiler dans Visual Studio.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Sass and Less',
  summary:
    'The SCSS, Sass and Less sheets of Angular and AngularJS projects: navigable imports, the style of new components, compilation on save.',
  keywords:
    'sass scss less css style sheet preprocessor import use forward partial _index node_modules includepaths angular.json schematics component styleurl angularjs web compiler compilerconfig.json compile save lessc preview',
  blocks: [
    {
      type: 'list',
      items: [
        '**Highlighting** of `.scss`, `.sass` (indented syntax) and `.less` files; completion, hover and warnings from the CSS server for SCSS and Less ([languages](#languages)).',
        '**Go to definition** (F12, {key:mod}+click) on the URL of an `@use`, `@forward` or `@import` opens the sheet it points to: `_name` partials, `_index` files, node_modules packages (`~bootstrap/…` or `bootstrap/…`) and angular.json’s `stylePreprocessorOptions.includePaths`.',
        'A **new Angular component** ([explorer](#explorer)) takes the style of angular.json (the component `schematics`, else `inlineStyleLanguage`): CSS, SCSS, Sass or Less, which the window lets you change.',
      ],
    },
    { type: 'h', text: 'AngularJS and ASP.NET MVC sites: compilation' },
    {
      type: 'p',
      text: 'With no Angular CLI to compile the styles, Baku reads the `compilerconfig.json` files of Visual Studio’s **Web Compiler** extension: saving a listed sheet compiles it in the Output panel, with `npx sass` or `npx lessc` (the machine’s Node.js). Saving a partial compiles the sheets of the same family again.',
    },
    {
      type: 'list',
      items: [
        '**Add to the style compilation** (menu of a sheet in the explorer, or the palette) lists it in the nearest `compilerconfig.json`, or creates one in the project’s folder.',
        '**Styles: compile all Sass and Less sheets** (palette) compiles every entry of the workspace.',
        'The [component preview](#preview) of an AngularJS component loads the sheets of the site’s page (`index.html` or `_Layout.cshtml`), a Sass or Less source replaced by its compiled CSS; in React and Angular, global Sass or Less sheets are compiled by Vite when `sass` or `less` is installed.',
      ],
    },
    {
      type: 'tip',
      text: 'The minify and sourceMap options of each entry are honoured; the file stays readable by Web Compiler in Visual Studio.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Sass i Less',
  summary:
    'SCSS, Sass i Less listovi Angular i AngularJS projekata: importi kroz koje se kreće, stil novih komponenti, kompajliranje pri čuvanju.',
  keywords:
    'sass scss less css stil list preprocesor import use forward parcijal _index node_modules includepaths angular.json schematics komponenta styleurl angularjs web compiler compilerconfig.json kompajliraj čuvanje lessc pregled',
  blocks: [
    {
      type: 'list',
      items: [
        '**Isticanje** `.scss`, `.sass` (uvučena sintaksa) i `.less` fajlova; dopuna, opis pri prelasku mišem i upozorenja CSS servera za SCSS i Less ([jezici](#languages)).',
        '**Idi na definiciju** (F12, {key:mod}+klik) na adresi `@use`, `@forward` ili `@import` otvara list na koji ukazuje: parcijali `_ime`, `_index` fajlovi, paketi iz node_modules (`~bootstrap/…` ili `bootstrap/…`) i `stylePreprocessorOptions.includePaths` iz angular.json.',
        '**Nova Angular komponenta** ([istraživač](#explorer)) uzima stil iz angular.json (`schematics` komponente, inače `inlineStyleLanguage`): CSS, SCSS, Sass ili Less, što se može promeniti u prozoru.',
      ],
    },
    { type: 'h', text: 'AngularJS i ASP.NET MVC sajtovi: kompajliranje' },
    {
      type: 'p',
      text: 'Bez Angular CLI-ja koji kompajlira stilove, Baku čita `compilerconfig.json` fajlove proširenja **Web Compiler** za Visual Studio: čuvanje navedenog lista ga kompajlira u Izlazu, sa `npx sass` ili `npx lessc` (Node.js računara). Čuvanje parcijala ponovo kompajlira listove iste porodice.',
    },
    {
      type: 'list',
      items: [
        '**Dodaj u kompajliranje stilova** (meni lista u istraživaču, ili paleta) upisuje ga u najbliži `compilerconfig.json`, ili pravi novi u fascikli projekta.',
        '**Stilovi: kompajliraj sve Sass i Less listove** (paleta) kompajlira sve stavke radnog prostora.',
        '[Pregled komponenti](#preview) AngularJS komponente učitava listove stranice sajta (`index.html` ili `_Layout.cshtml`), a Sass ili Less izvor zamenjuje kompajliranim CSS-om; u React-u i Angular-u globalne Sass ili Less listove kompajlira Vite kada je `sass` ili `less` instaliran.',
      ],
    },
    {
      type: 'tip',
      text: 'Opcije minify i sourceMap svake stavke se poštuju; fajl ostaje čitljiv za Web Compiler u Visual Studio-u.',
    },
  ],
};
