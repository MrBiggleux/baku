// Help topic of Windows Workflow Foundation 3 (ADR 0020, WF-M0: detection, compile check,
// retargeting), in the three languages (same blocks, checked by help.test.ts), used by fr.ts,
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
      text: 'Des applications .NET Framework contiennent encore des workflows **Windows Workflow Foundation 3** (`System.Workflow.*`) : séquentiels ou machines à états, écrits en **XOML** (`.xoml` et son code-beside `.xoml.cs`) ou en **code seul** (le `.designer.cs` du concepteur de Visual Studio), avec des règles déclaratives (`.rules`), des activités personnalisées et des services locaux. Baku les ouvre sans le .NET Framework 3.5 ; leur conversion vers du C# actuel viendra dans une prochaine version.',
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
      text: '.NET Framework applications still contain **Windows Workflow Foundation 3** workflows (`System.Workflow.*`): sequential or state machines, written as **XOML** (`.xoml` and its `.xoml.cs` code-beside) or as **code only** (the `.designer.cs` of Visual Studio’s designer), with declarative rules (`.rules`), custom activities and local services. Baku opens them without .NET Framework 3.5; converting them to current C# comes in a later version.',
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
      text: '.NET Framework aplikacije i dalje sadrže **Windows Workflow Foundation 3** tokove rada (`System.Workflow.*`): sekvencijalne ili mašine stanja, napisane kao **XOML** (`.xoml` i njegov code-beside `.xoml.cs`) ili **samo kodom** (`.designer.cs` dizajnera Visual Studija), sa deklarativnim pravilima (`.rules`), prilagođenim aktivnostima i lokalnim servisima. Baku ih otvara bez .NET Frameworka 3.5; njihova konverzija u savremeni C# dolazi u nekoj od sledećih verzija.',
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
