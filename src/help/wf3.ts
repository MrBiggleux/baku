// Help topic of Windows Workflow Foundation 3 (ADR 0020, WF-M0: detection, compile check,
// retargeting; WF-M1: the panel and the workflow view), in the three languages (same blocks, checked by help.test.ts), used by fr.ts,
// en.ts and sr.ts. Later milestones (the WF3 panel, the conversions) extend it.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Windows Workflow Foundation 3',
  summary:
    'Les workflows WF3 (System.Workflow, .NET Framework 3.0 / 3.5) de la solution : détectés à l’ouverture, compilés sans Visual Studio, passés au .NET Framework 4.8.',
  keywords:
    'wf3 wf windows workflow foundation system.workflow xoml rules règles policy séquentiel machine à états statemachine activité personnalisée externaldataexchange workflowruntime persistance sql workflow.targets baku007 baku008 corewf migration',
  blocks: [
    {
      type: 'p',
      text: 'Des applications .NET Framework contiennent encore des workflows **Windows Workflow Foundation 3** (`System.Workflow.*`) : séquentiels ou machines à états, écrits en **XOML** (`.xoml` et son code-beside `.xoml.cs`) ou en **code seul** (le `.designer.cs` du concepteur de Visual Studio), avec des règles déclaratives (`.rules`), des activités personnalisées et des services locaux. Baku les ouvre sans le .NET Framework 3.5 et les convertit en C# actuel.',
    },
    { type: 'h', text: 'Détection' },
    {
      type: 'list',
      items: [
        'À l’ouverture de la solution, un projet est reconnu comme projet WF3 par son GUID de type de projet (`{14822709-B5A1-4724-98CA-57A101D1B079}`), une référence à `System.Workflow.*` ou `System.WorkflowServices`, un élément `.xoml` ou `.rules`, ou un import de `Workflow.Targets`.',
        'Baku compte ses workflows XOML, ses workflows en code seul (un `.designer.cs` dont le code règle `CanModifyActivities`, comme l’écrit le concepteur) et ses fichiers `.rules`, tels qu’écrits dans le fichier projet, sans évaluation MSBuild.',
      ],
    },
    { type: 'h', text: 'Vérification de compilation' },
    {
      type: 'list',
      items: [
        'Hors de Windows, ou sans le MSBuild de Visual Studio, la [vérification de compilation](#netfx) compile les projets WF3 avec le SDK .NET seul, contre les assemblys de référence du .NET Framework 3.5 (`Microsoft.NETFramework.ReferenceAssemblies.net35`, MIT), qui contiennent `System.Workflow.*`.',
        'Le `Workflow.Targets` de Visual Studio 2005 et 2008 (`$(MSBuildExtensionsPath)\\Microsoft\\Windows Workflow Foundation\\v3.x\\`) est remplacé par un substitut vide, dans le cache de Baku : les workflows en code seul, les règles, les activités et l’hôte sont compilés.',
        'Les workflows **XOML ne sont pas compilés** : ils demandent le compilateur WF du .NET Framework. Chacun a une note `BAKU007` dans la liste d’erreurs ; son code-beside (`.xoml.cs`) est compilé seul, si bien qu’un code-beside qui utilise une activité nommée du XOML signale une erreur.',
        'Un projet qui importe `$(MSBuildToolsPath)\\Workflow.Targets` (Visual Studio 2010 et suivants) sans condition est ignoré avec un avertissement `BAKU008` : ce fichier n’existe qu’avec le .NET Framework et rien ne peut le remplacer.',
        'Une solution de Visual Studio 2008 (format 10.00), que le MSBuild des SDK .NET récents ne lit plus, est compilée projet par projet.',
      ],
    },
    { type: 'h', text: 'Panneau et vue d’un workflow' },
    {
      type: 'p',
      text: 'Le panneau **Workflows WF3** (palette {key:commandPalette} : « Afficher le panneau : Workflows WF3 ») liste les projets WF3 et leurs workflows, lus **sans rien compiler ni exécuter** : sources C# analysées par Roslyn, XOML et `.rules` lus comme XML, activités sans source lues dans les métadonnées de leur assembly. Pour chaque workflow : son type, sa source, sa **complexité** (1 à 5), la **cible recommandée** (C# simple, ou CoreWF pour une machine à états, une longue attente ou des services locaux) et le nombre de points à traiter.',
    },
    {
      type: 'list',
      items: [
        'Un clic ouvre la **vue du workflow** dans un onglet : son arbre d’activités (flèches pour se déplacer, ← → pour replier ou déplier, Entrée pour aller à la source), les propriétés de l’activité choisie (valeurs, liaisons, gestionnaires, conditions), ses données, ses règles réécrites en C#, ses conditions déclaratives et ses activités personnalisées.',
        '**Points à traiter** : ce que la conversion ne pourra pas faire seule (`Execute` d’une activité personnalisée, services locaux, longues attentes, chaînage complet des règles, activités sans équivalent). Rien n’est deviné : chaque point dit pourquoi.',
      ],
    },
    { type: 'h', text: 'Convertir en C#' },
    {
      type: 'steps',
      items: [
        'Dans la vue d’un workflow, **Convertir…** (ou l’icône baguette d’un projet dans le panneau, pour tous ses workflows).',
        'Choisissez les workflows, la cible (**C# simple**, ou **CoreWF** pour une machine à états, une longue attente ou des événements : la cible recommandée est choisie d’avance), le nom, le dossier, le framework et l’espace de noms du **nouveau projet** : par défaut `<Projet>.Modern`, à côté du projet WF3, en `net8.0`.',
        '**Générer l’aperçu** : chaque fichier généré s’affiche dans le diff de Monaco, l’original à gauche. Rien n’est encore écrit.',
        '**Créer le projet** écrit les fichiers, le `.csproj` et `MIGRATION.md`, ajoute le projet à la solution (case cochée), met à jour `.baku/wf3/migration.json` puis compile le projet : ses erreurs vont dans la liste d’erreurs.',
      ],
    },
    {
      type: 'list',
      items: [
        'Chaque workflow devient une classe avec une méthode `RunAsync` : séquences, `if`, `while`, `Task.WhenAll` pour les branches parallèles, `Task.WhenAny` pour les écoutes, `Task.Delay` pour les attentes ; une machine à états devient un `enum` et une boucle `switch` ; les règles deviennent des méthodes ; les événements des services locaux, une classe d’événements que l’hôte alimente.',
        'Ce que Baku ne peut pas faire seul est marqué `// TODO(wf3)` dans le code et listé, avec fichier et ligne, dans `MIGRATION.md` et dans la vue du workflow. Le projet WF3 d’origine n’est jamais modifié.',
        'Avec **CoreWF** (`UiPath.Workflow` 6.0.3, MIT, ajouté au projet) : la structure du workflow devient des activités WF4 construites en C# (`Sequence`, `If`, `While`, `Parallel`, `Pick`, `StateMachine`…), sa logique et ses données restent du C# simple, chaque événement devient un signet, et Baku génère un hôte `WorkflowApplication` et un magasin d’instances sur fichiers, pour les workflows qui attendent longtemps.',
        'Les instances déjà persistées ne passent pas au nouveau code : `MIGRATION.md` explique comment faire cohabiter l’ancien hôte et le nouveau le temps de la transition.',
      ],
    },
    { type: 'h', text: 'Rapport de migration' },
    {
      type: 'p',
      text: 'Le bouton **Rapport de migration** du panneau ouvre le rapport de la solution : chaque workflow avec sa complexité, sa cible recommandée et son état (converti ou non, d’après `.baku/wf3/migration.json`), puis le **code d’hébergement** trouvé dans tous les projets C# (création du runtime, `CreateWorkflow`, services, échange de données externes, événements des services locaux, persistance et suivi SQL, sections de configuration…). Chaque ligne s’ouvre dans l’éditeur, avec ce qui la remplace pour la cible choisie (C# simple ou CoreWF).',
    },
    {
      type: 'list',
      items: [
        'Les chaînes de connexion ne sont jamais affichées : seulement leur nom, les mots de passe sont masqués.',
        'Si la solution persiste ses workflows en SQL, le rapport explique comment faire cohabiter l’ancien hôte et le nouveau le temps que les instances en cours se terminent.',
        '**Exporter en Markdown** écrit `WF3-MIGRATION.md` à la racine de l’espace de travail, une liste de tâches à partager avec l’équipe.',
      ],
    },
    { type: 'h', text: 'Passer au .NET Framework 4.8' },
    {
      type: 'p',
      text: '[Changer le framework cible](#retarget) propose `v3.5` → `v4.8` ou `v4.8.1` pour un projet WF3 avec une note : `System.Workflow.*` y est toujours présent mais obsolète (avertissements du compilateur seulement). L’import de `Workflow.Targets` reste tel quel.',
    },
    {
      type: 'tip',
      text: 'Baku n’exécute jamais un workflow WF3 : l’exécution et les tests des originaux demandent toujours le .NET Framework sous Windows.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Windows Workflow Foundation 3',
  summary:
    'The WF3 workflows (System.Workflow, .NET Framework 3.0 / 3.5) of the solution: detected when it opens, compiled without Visual Studio, moved to .NET Framework 4.8.',
  keywords:
    'wf3 wf windows workflow foundation system.workflow xoml rules policy sequential state machine statemachine custom activity externaldataexchange workflowruntime persistence sql workflow.targets baku007 baku008 corewf migration',
  blocks: [
    {
      type: 'p',
      text: '.NET Framework applications still contain **Windows Workflow Foundation 3** workflows (`System.Workflow.*`): sequential or state machines, written as **XOML** (`.xoml` and its `.xoml.cs` code-beside) or as **code only** (the `.designer.cs` of Visual Studio’s designer), with declarative rules (`.rules`), custom activities and local services. Baku opens them without .NET Framework 3.5 and converts them to current C#.',
    },
    { type: 'h', text: 'Detection' },
    {
      type: 'list',
      items: [
        'When the solution opens, a project is recognised as a WF3 project by its project type GUID (`{14822709-B5A1-4724-98CA-57A101D1B079}`), a reference to `System.Workflow.*` or `System.WorkflowServices`, a `.xoml` or `.rules` item, or an import of `Workflow.Targets`.',
        'Baku counts its XOML workflows, its code-only workflows (a `.designer.cs` whose code sets `CanModifyActivities`, as the designer writes it) and its `.rules` files, as written in the project file, without MSBuild evaluation.',
      ],
    },
    { type: 'h', text: 'Compile check' },
    {
      type: 'list',
      items: [
        'Outside Windows, or without Visual Studio’s MSBuild, the [compile check](#netfx) compiles WF3 projects with the .NET SDK alone, against the reference assemblies of .NET Framework 3.5 (`Microsoft.NETFramework.ReferenceAssemblies.net35`, MIT), which contain `System.Workflow.*`.',
        'The `Workflow.Targets` of Visual Studio 2005 and 2008 (`$(MSBuildExtensionsPath)\\Microsoft\\Windows Workflow Foundation\\v3.x\\`) is replaced by an empty stand-in in Baku’s cache: code-only workflows, rules, activities and the host are compiled.',
        '**XOML workflows are not compiled**: they need the WF compiler of the .NET Framework. Each one gets a `BAKU007` note in the Error List; its code-beside (`.xoml.cs`) is compiled alone, so a code-beside that uses a named activity of the XOML reports an error.',
        'A project that imports `$(MSBuildToolsPath)\\Workflow.Targets` (Visual Studio 2010 and later) without a condition is skipped with a `BAKU008` warning: that file only exists with the .NET Framework and nothing can replace it.',
        'A Visual Studio 2008 solution (format 10.00), which the MSBuild of recent .NET SDKs no longer reads, is compiled project by project.',
      ],
    },
    { type: 'h', text: 'Panel and workflow view' },
    {
      type: 'p',
      text: 'The **WF3 workflows** panel (palette {key:commandPalette}: “Show panel: WF3 workflows”) lists the WF3 projects and their workflows, read **without compiling or running anything**: C# sources parsed by Roslyn, XOML and `.rules` read as XML, activities without source read from the metadata of their assembly. For each workflow: its kind, its source, its **complexity** (1 to 5), the **recommended target** (plain C#, or CoreWF for a state machine, a long wait or local services) and the number of items to handle.',
    },
    {
      type: 'list',
      items: [
        'A click opens the **workflow view** in a tab: its activity tree (arrows to move, ← → to fold or unfold, Enter to go to the source), the properties of the chosen activity (values, bindings, handlers, conditions), its data, its rules rewritten as C#, its declarative conditions and its custom activities.',
        '**Items to handle**: what the conversion will not do alone (`Execute` of a custom activity, local services, long waits, full chaining of rules, activities without equivalent). Nothing is guessed: each item says why.',
      ],
    },
    { type: 'h', text: 'Convert to C#' },
    {
      type: 'steps',
      items: [
        'In the view of a workflow, **Convert…** (or the wand icon of a project in the panel, for all its workflows).',
        'Choose the workflows, the target (**plain C#**, or **CoreWF** for a state machine, a long wait or events: the recommended target is chosen beforehand), the name, folder, framework and namespace of the **new project**: by default `<Project>.Modern`, next to the WF3 project, on `net8.0`.',
        '**Generate the preview**: each generated file shows in Monaco’s diff, the original on the left. Nothing is written yet.',
        '**Create the project** writes the files, the `.csproj` and `MIGRATION.md`, adds the project to the solution (box ticked), updates `.baku/wf3/migration.json`, then builds the project: its errors go to the Error List.',
      ],
    },
    {
      type: 'list',
      items: [
        'Each workflow becomes a class with a `RunAsync` method: sequences, `if`, `while`, `Task.WhenAll` for parallel branches, `Task.WhenAny` for listens, `Task.Delay` for waits; a state machine becomes an `enum` and a `switch` loop; rules become methods; the events of local services, an events class the host feeds.',
        'What Baku cannot do alone is marked `// TODO(wf3)` in the code and listed, with file and line, in `MIGRATION.md` and in the workflow view. The original WF3 project is never changed.',
        'With **CoreWF** (`UiPath.Workflow` 6.0.3, MIT, added to the project): the structure of the workflow becomes WF4 activities built in C# (`Sequence`, `If`, `While`, `Parallel`, `Pick`, `StateMachine`…), its logic and data stay plain C#, each event becomes a bookmark, and Baku generates a `WorkflowApplication` host and a file instance store, for workflows that wait long.',
        'Instances already persisted do not move to the new code: `MIGRATION.md` explains how the old host and the new one live side by side during the transition.',
      ],
    },
    { type: 'h', text: 'Migration report' },
    {
      type: 'p',
      text: 'The **Migration report** button of the panel opens the report of the solution: each workflow with its complexity, recommended target and status (converted or not, from `.baku/wf3/migration.json`), then the **host code** found in every C# project (runtime creation, `CreateWorkflow`, services, external data exchange, local service events, SQL persistence and tracking, configuration sections…). Each line opens in the editor, with what replaces it for the chosen target (plain C# or CoreWF).',
    },
    {
      type: 'list',
      items: [
        'Connection strings are never shown: only their names, passwords masked.',
        'When the solution persists its workflows in SQL, the report explains how the old host and the new one live side by side while the running instances finish.',
        '**Export as Markdown** writes `WF3-MIGRATION.md` at the root of the workspace, a task list to share with the team.',
      ],
    },
    { type: 'h', text: 'Move to .NET Framework 4.8' },
    {
      type: 'p',
      text: '[Change target framework](#retarget) offers `v3.5` → `v4.8` or `v4.8.1` for a WF3 project with a note: `System.Workflow.*` is still there but obsolete (compiler warnings only). The import of `Workflow.Targets` stays as it is.',
    },
    {
      type: 'tip',
      text: 'Baku never runs a WF3 workflow: running and testing the originals still needs the .NET Framework on Windows.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Windows Workflow Foundation 3',
  summary:
    'WF3 tokovi rada (System.Workflow, .NET Framework 3.0 / 3.5) rešenja: prepoznati pri otvaranju, kompajlirani bez Visual Studija, prebačeni na .NET Framework 4.8.',
  keywords:
    'wf3 wf windows workflow foundation system.workflow xoml rules pravila policy sekvencijalni mašina stanja statemachine prilagođena aktivnost externaldataexchange workflowruntime perzistencija sql workflow.targets baku007 baku008 corewf migracija',
  blocks: [
    {
      type: 'p',
      text: '.NET Framework aplikacije i dalje sadrže **Windows Workflow Foundation 3** tokove rada (`System.Workflow.*`): sekvencijalne ili mašine stanja, napisane kao **XOML** (`.xoml` i njegov code-beside `.xoml.cs`) ili **samo kodom** (`.designer.cs` dizajnera Visual Studija), sa deklarativnim pravilima (`.rules`), prilagođenim aktivnostima i lokalnim servisima. Baku ih otvara bez .NET Frameworka 3.5 i konvertuje u savremeni C#.',
    },
    { type: 'h', text: 'Prepoznavanje' },
    {
      type: 'list',
      items: [
        'Pri otvaranju rešenja, projekat se prepoznaje kao WF3 projekat po GUID-u tipa projekta (`{14822709-B5A1-4724-98CA-57A101D1B079}`), referenci na `System.Workflow.*` ili `System.WorkflowServices`, stavci `.xoml` ili `.rules`, ili uvozu `Workflow.Targets`.',
        'Baku broji njegove XOML tokove rada, tokove rada samo u kodu (`.designer.cs` čiji kod postavlja `CanModifyActivities`, kako ga piše dizajner) i njegove `.rules` fajlove, onako kako su napisani u fajlu projekta, bez MSBuild evaluacije.',
      ],
    },
    { type: 'h', text: 'Provera kompajliranja' },
    {
      type: 'list',
      items: [
        'Van Windowsa, ili bez MSBuild-a Visual Studija, [provera kompajliranja](#netfx) kompajlira WF3 projekte samo .NET SDK-om, nad referentnim sklopovima .NET Frameworka 3.5 (`Microsoft.NETFramework.ReferenceAssemblies.net35`, MIT), koji sadrže `System.Workflow.*`.',
        '`Workflow.Targets` Visual Studija 2005 i 2008 (`$(MSBuildExtensionsPath)\\Microsoft\\Windows Workflow Foundation\\v3.x\\`) zamenjuje se praznom zamenom u Bakuovom kešu: kompajliraju se tokovi rada samo u kodu, pravila, aktivnosti i host.',
        '**XOML tokovi rada se ne kompajliraju**: traže WF kompajler .NET Frameworka. Svaki dobija napomenu `BAKU007` u listi grešaka; njegov code-beside (`.xoml.cs`) kompajlira se sam, pa code-beside koji koristi imenovanu aktivnost iz XOML-a prijavljuje grešku.',
        'Projekat koji bez uslova uvozi `$(MSBuildToolsPath)\\Workflow.Targets` (Visual Studio 2010 i kasniji) preskače se uz upozorenje `BAKU008`: taj fajl postoji samo uz .NET Framework i ništa ne može da ga zameni.',
        'Rešenje Visual Studija 2008 (format 10.00), koje MSBuild novijih .NET SDK-ova više ne čita, kompajlira se projekat po projekat.',
      ],
    },
    { type: 'h', text: 'Panel i prikaz toka rada' },
    {
      type: 'p',
      text: 'Panel **WF3 tokovi rada** (paleta {key:commandPalette}: „Prikaži panel: WF3 tokovi rada”) prikazuje WF3 projekte i njihove tokove rada, pročitane **bez kompajliranja i pokretanja**: C# izvorni kod analizira Roslyn, XOML i `.rules` se čitaju kao XML, aktivnosti bez izvornog koda iz metapodataka sklopa. Za svaki tok rada: vrsta, izvor, **složenost** (1 do 5), **preporučeni cilj** (običan C#, ili CoreWF za mašinu stanja, dugo čekanje ili lokalne servise) i broj stavki za obradu.',
    },
    {
      type: 'list',
      items: [
        'Klik otvara **prikaz toka rada** u kartici: stablo aktivnosti (strelice za kretanje, ← → za skupljanje ili širenje, Enter za izvor), svojstva izabrane aktivnosti (vrednosti, vezivanja, rukovaoci, uslovi), podatke, pravila prepisana u C#, deklarativne uslove i prilagođene aktivnosti.',
        '**Stavke za obradu**: ono što konverzija neće uraditi sama (`Execute` prilagođene aktivnosti, lokalni servisi, duga čekanja, potpuno ulančavanje pravila, aktivnosti bez ekvivalenta). Ništa se ne pogađa: svaka stavka kaže zašto.',
      ],
    },
    { type: 'h', text: 'Konvertovanje u C#' },
    {
      type: 'steps',
      items: [
        'U prikazu toka rada, **Konvertuj…** (ili ikonica štapića projekta u panelu, za sve njegove tokove rada).',
        'Izaberite tokove rada, cilj (**običan C#**, ili **CoreWF** za mašinu stanja, dugo čekanje ili događaje: preporučeni cilj je unapred izabran), naziv, fasciklu, framework i imenski prostor **novog projekta**: podrazumevano `<Projekat>.Modern`, pored WF3 projekta, na `net8.0`.',
        '**Generiši pregled**: svaki generisani fajl se prikazuje u Monaco diff-u, original levo. Još ništa nije upisano.',
        '**Kreiraj projekat** upisuje fajlove, `.csproj` i `MIGRATION.md`, dodaje projekat u rešenje (polje označeno), ažurira `.baku/wf3/migration.json`, pa kompajlira projekat: greške idu u listu grešaka.',
      ],
    },
    {
      type: 'list',
      items: [
        'Svaki tok rada postaje klasa sa metodom `RunAsync`: sekvence, `if`, `while`, `Task.WhenAll` za paralelne grane, `Task.WhenAny` za osluškivanja, `Task.Delay` za čekanja; mašina stanja postaje `enum` i `switch` petlja; pravila postaju metode; događaji lokalnih servisa, klasa događaja koju domaćin puni.',
        'Ono što Baku ne može sam označeno je sa `// TODO(wf3)` u kodu i navedeno, sa fajlom i redom, u `MIGRATION.md` i u prikazu toka rada. Originalni WF3 projekat se nikad ne menja.',
        'Sa **CoreWF** (`UiPath.Workflow` 6.0.3, MIT, dodat u projekat): struktura toka rada postaje WF4 aktivnosti napravljene u C# (`Sequence`, `If`, `While`, `Parallel`, `Pick`, `StateMachine`…), njegova logika i podaci ostaju običan C#, svaki događaj postaje obeleživač, a Baku generiše `WorkflowApplication` domaćina i skladište instanci u fajlovima, za tokove rada koji dugo čekaju.',
        'Već sačuvane instance ne prelaze na novi kod: `MIGRATION.md` objašnjava kako stari i novi domaćin rade paralelno tokom prelaza.',
      ],
    },
    { type: 'h', text: 'Izveštaj o migraciji' },
    {
      type: 'p',
      text: 'Dugme **Izveštaj o migraciji** u panelu otvara izveštaj rešenja: svaki tok rada sa složenošću, preporučenim ciljem i stanjem (konvertovan ili ne, prema `.baku/wf3/migration.json`), zatim **kod domaćina** pronađen u svim C# projektima (kreiranje izvršnog okruženja, `CreateWorkflow`, servisi, razmena spoljnih podataka, događaji lokalnih servisa, SQL perzistencija i praćenje, sekcije konfiguracije…). Svaki red se otvara u editoru, sa onim što ga zamenjuje za izabrani cilj (običan C# ili CoreWF).',
    },
    {
      type: 'list',
      items: [
        'Nizovi za povezivanje se nikad ne prikazuju: samo njihovi nazivi, lozinke su maskirane.',
        'Kada rešenje čuva tokove rada u SQL-u, izveštaj objašnjava kako stari i novi domaćin rade paralelno dok se instance u toku ne završe.',
        '**Izvezi kao Markdown** upisuje `WF3-MIGRATION.md` u koren radnog prostora, listu zadataka za deljenje sa timom.',
      ],
    },
    { type: 'h', text: 'Prelazak na .NET Framework 4.8' },
    {
      type: 'p',
      text: '[Promena ciljnog frameworka](#retarget) nudi `v3.5` → `v4.8` ili `v4.8.1` za WF3 projekat uz napomenu: `System.Workflow.*` je i dalje tu, ali je zastareo (samo upozorenja kompajlera). Uvoz `Workflow.Targets` ostaje kakav jeste.',
    },
    {
      type: 'tip',
      text: 'Baku nikada ne pokreće WF3 tok rada: pokretanje i testiranje originala i dalje traži .NET Framework na Windowsu.',
    },
  ],
};
