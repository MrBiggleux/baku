// Help topic of the design pattern templates (issue #55), in the three languages (same blocks,
// checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Patrons de conception',
  summary:
    'Créer les fichiers d’un patron (Stratégie, Décorateur, Dépôt…) en C# ou en TypeScript / Angular, selon les conventions du projet.',
  keywords:
    'patron conception design pattern modèle template singleton fabrique factory monteur builder adaptateur décorateur façade proxy composite stratégie observateur commande état chaîne médiateur dépôt repository unit of work spécification cqrs mediatr options résultat worker angular signaux intercepteur snippet extrait injection dépendances',
  blocks: [
    {
      type: 'p',
      text: 'Clic droit sur un projet ou un dossier de l’explorateur, **Nouveau à partir d’un patron…** (ou la commande de la palette {key:commandPalette}). La fenêtre liste les patrons par famille : création, structure, comportement, architecture, avec une description et le diagramme de leur structure, redessiné avec les noms que vous tapez.',
    },
    {
      type: 'steps',
      items: [
        'Choisissez le langage (C# ou TypeScript), puis un patron ; la recherche lit aussi les mots-clés.',
        'Remplissez ses paramètres : noms, rôles, liste des stratégies ou des états (séparés par des virgules), options. Un sous-dossier est possible.',
        '**Aperçu** montre chaque fichier généré, que vous pouvez écarter ; un fichier qui existe déjà n’est jamais remplacé.',
        '**Créer** écrit les fichiers et ouvre le premier.',
      ],
    },
    { type: 'h', text: 'Le code suit le projet' },
    {
      type: 'list',
      items: [
        'C# : espace de noms tiré de `RootNamespace` et des dossiers, **espace de noms de fichier** à partir de C# 10, annotations **nullable** si `Nullable` est activé, **records** à partir de C# 9 (interrupteur « Utiliser des records »). Les valeurs viennent de l’évaluation MSBuild du projet.',
        'L’indentation, les fins de ligne et la dernière ligne vide suivent les fichiers `.editorconfig` au-dessus du dossier.',
        'Angular : version de `@angular/core`, composants **standalone** ou NgModule, noms de fichiers avec ou sans suffixe (`orders.component.ts` ou `orders.ts`, comme Angular 20), préfixe des sélecteurs et style lus dans `angular.json` ; **signaux** à partir d’Angular 16, intercepteurs fonctionnels à partir d’Angular 15.',
      ],
    },
    { type: 'h', text: 'Injection de dépendances' },
    {
      type: 'p',
      text: 'Quand le patron enregistre des services (Stratégie, Décorateur, Dépôt, Options, tâche de fond…), l’aperçu cherche une méthode d’extension `IServiceCollection` (d’abord dans le projet) ou un `Program.cs` et montre les lignes ajoutées, avec le `using` nécessaire. Vos fichiers ne changent que si vous cochez **Enregistrer les services dans**.',
    },
    { type: 'h', text: 'Extraits dans l’éditeur' },
    {
      type: 'p',
      text: 'Pour les petits cas, tapez `singleton`, `strategy`, `factory`, `builder`, `decorator`, `observer`, `command`, `result` (C#) ou `store` (TypeScript) en début de ligne : la suggestion insère le squelette, Tab passe d’un nom à l’autre.',
    },
    { type: 'h', text: 'Vos propres modèles' },
    {
      type: 'list',
      items: [
        'Un modèle est un dossier : un `template.json` (paramètres, fichiers, conditions, enregistrement) et ses fichiers avec des `{{nom}}`. Le format est décrit dans `docs/templates.md`.',
        'Ceux de l’équipe vont dans `.baku/templates/` de l’espace de travail, les vôtres dans le dossier « templates » de la configuration de Baku ; un plugin peut en apporter (`contributes.templates`). Un modèle de même identifiant remplace le modèle intégré.',
        'Un modèle illisible est signalé dans la fenêtre, avec le champ en cause.',
      ],
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Design patterns',
  summary:
    'Create the files of a pattern (Strategy, Decorator, Repository…) in C# or TypeScript / Angular, with the conventions of the project.',
  keywords:
    'design pattern template singleton factory builder adapter decorator facade proxy composite strategy observer command state chain mediator repository unit of work specification cqrs mediatr options result worker angular signals interceptor snippet live template dependency injection',
  blocks: [
    {
      type: 'p',
      text: 'Right-click a project or a folder of the explorer, **New from pattern…** (or the command of the palette {key:commandPalette}). The window lists the patterns by family: creational, structural, behavioural, architecture, with a description and the diagram of their structure, drawn again with the names you type.',
    },
    {
      type: 'steps',
      items: [
        'Choose the language (C# or TypeScript), then a pattern; the search also reads the keywords.',
        'Fill in its parameters: names, roles, the list of strategies or states (separated by commas), options. A sub-folder is possible.',
        '**Preview** shows each generated file, which you can leave out; a file that already exists is never replaced.',
        '**Create** writes the files and opens the first one.',
      ],
    },
    { type: 'h', text: 'The code follows the project' },
    {
      type: 'list',
      items: [
        'C#: namespace from `RootNamespace` and the folders, **file-scoped namespace** from C# 10, **nullable** annotations when `Nullable` is enabled, **records** from C# 9 (switch "Use records"). The values come from the MSBuild evaluation of the project.',
        'Indentation, line ends and the final newline follow the `.editorconfig` files above the folder.',
        'Angular: version of `@angular/core`, **standalone** or NgModule components, file names with or without a suffix (`orders.component.ts` or `orders.ts`, as Angular 20), selector prefix and style read from `angular.json`; **signals** from Angular 16, functional interceptors from Angular 15.',
      ],
    },
    { type: 'h', text: 'Dependency injection' },
    {
      type: 'p',
      text: 'When the pattern registers services (Strategy, Decorator, Repository, Options, background worker…), the preview looks for an `IServiceCollection` extension method (in the project first) or a `Program.cs` and shows the lines added, with the `using` needed. Your files change only if you tick **Register the services in**.',
    },
    { type: 'h', text: 'Snippets in the editor' },
    {
      type: 'p',
      text: 'For the small cases, type `singleton`, `strategy`, `factory`, `builder`, `decorator`, `observer`, `command`, `result` (C#) or `store` (TypeScript) at the start of a line: the suggestion inserts the skeleton, Tab goes from one name to the next.',
    },
    { type: 'h', text: 'Your own templates' },
    {
      type: 'list',
      items: [
        'A template is a folder: a `template.json` (parameters, files, conditions, registration) and its files with `{{name}}` placeholders. The format is described in `docs/templates.md`.',
        'The team’s go in `.baku/templates/` of the workspace, yours in the "templates" folder of Baku’s configuration; a plugin can bring some (`contributes.templates`). A template with the same id replaces the built-in one.',
        'An unreadable template is reported in the window, with the field at fault.',
      ],
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Obrasci dizajna',
  summary:
    'Pravljenje fajlova jednog obrasca (Strategija, Dekorater, Repozitorijum…) u C# ili TypeScript / Angular, po pravilima projekta.',
  keywords:
    'obrazac dizajna design pattern šablon singleton fabrika graditelj adapter dekorater fasada zastupnik proxy kompozit strategija posmatrač komanda stanje lanac posrednik repozitorijum unit of work specifikacija cqrs mediatr opcije rezultat radnik angular signali presretač isečak ubrizgavanje zavisnosti',
  blocks: [
    {
      type: 'p',
      text: 'Desni klik na projekat ili fasciklu u istraživaču, **Novo iz obrasca…** (ili komanda palete {key:commandPalette}). Prozor prikazuje obrasce po porodicama: kreiranje, struktura, ponašanje, arhitektura, sa opisom i dijagramom strukture, koji se ponovo crta sa imenima koja kucate.',
    },
    {
      type: 'steps',
      items: [
        'Izaberite jezik (C# ili TypeScript), pa obrazac; pretraga čita i ključne reči.',
        'Popunite parametre: imena, uloge, spisak strategija ili stanja (odvojenih zarezima), opcije. Moguća je i podfascikla.',
        '**Pregled** prikazuje svaki napravljeni fajl, koji možete izostaviti; fajl koji već postoji nikada se ne zamenjuje.',
        '**Napravi** upisuje fajlove i otvara prvi.',
      ],
    },
    { type: 'h', text: 'Kod prati projekat' },
    {
      type: 'list',
      items: [
        'C#: imenski prostor iz `RootNamespace` i fascikli, **imenski prostor fajla** od C# 10, **nullable** anotacije kada je `Nullable` uključen, **record** tipovi od C# 9 (prekidač „Koristi record tipove”). Vrednosti dolaze iz MSBuild evaluacije projekta.',
        'Uvlačenje, krajevi redova i poslednji prazan red prate `.editorconfig` fajlove iznad fascikle.',
        'Angular: verzija `@angular/core`, **standalone** ili NgModule komponente, imena fajlova sa sufiksom ili bez njega (`orders.component.ts` ili `orders.ts`, kao Angular 20), prefiks selektora i stil iz `angular.json`; **signali** od Angular 16, funkcionalni presretači od Angular 15.',
      ],
    },
    { type: 'h', text: 'Ubrizgavanje zavisnosti' },
    {
      type: 'p',
      text: 'Kada obrazac registruje servise (Strategija, Dekorater, Repozitorijum, Opcije, pozadinski radnik…), pregled traži `IServiceCollection` metodu proširenja (prvo u projektu) ili `Program.cs` i prikazuje dodate redove, sa potrebnim `using`. Vaši fajlovi se menjaju samo ako označite **Registruj servise u**.',
    },
    { type: 'h', text: 'Isečci u uređivaču' },
    {
      type: 'p',
      text: 'Za male slučajeve otkucajte `singleton`, `strategy`, `factory`, `builder`, `decorator`, `observer`, `command`, `result` (C#) ili `store` (TypeScript) na početku reda: predlog ubacuje kostur, Tab prelazi sa jednog imena na sledeće.',
    },
    { type: 'h', text: 'Vaši šabloni' },
    {
      type: 'list',
      items: [
        'Šablon je fascikla: `template.json` (parametri, fajlovi, uslovi, registracija) i njegovi fajlovi sa `{{ime}}`. Format je opisan u `docs/templates.md`.',
        'Timski idu u `.baku/templates/` radnog prostora, vaši u fasciklu „templates” podešavanja Bakua; dodatak može doneti svoje (`contributes.templates`). Šablon sa istim identifikatorom zamenjuje ugrađeni.',
        'Nečitljiv šablon se prijavljuje u prozoru, sa poljem u kom je greška.',
      ],
    },
  ],
};
