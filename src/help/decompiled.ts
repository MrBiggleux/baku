// Help topic of the decompiled sources and SourceLink (issue #78), in the three languages (same
// blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Sources décompilées et SourceLink',
  summary:
    'Aller à la définition d’un type du framework ou d’un paquet NuGet ouvre son code C# décompilé, en lecture seule ; SourceLink peut apporter la source d’origine.',
  keywords:
    'décompiler décompilé décompilation assembly dll nuget framework métadonnées metadata as source sourcelink source link pdb source d’origine github ilspy icsharpcode lecture seule explorateur d’assemblys il msil types membres points d’arrêt symboles pdb débogage',
  blocks: [
    {
      type: 'p',
      text: 'Le [serveur C#](#intelligence) décompile lui-même les assemblies (ICSharpCode.Decompiler, licence MIT, livré avec Roslyn). **Aller à la définition** ({key:goToDefinition}), **aux implémentations** ({key:goToImplementation}) ou l’aperçu ({key:peekDefinition}) sur `Console.WriteLine`, un type d’un paquet NuGet ou de tout assembly référencé ouvre le C# décompilé dans un onglet **en lecture seule**, hors de l’espace de travail.',
    },
    {
      type: 'list',
      items: [
        'Le bandeau dit d’où vient le code : « Décompilé de System.Console.dll 8.0.0.0 avec ICSharpCode.Decompiler » ; l’onglet porte le badge **décompilé**.',
        'Dans ce document, le survol, aller à la définition (vers un autre type décompilé ou vers votre code), les **références** ({key:findReferences}, vos appels compris) et la [Structure](#outline) fonctionnent comme ailleurs. Rien n’y est modifiable ni enregistré.',
        'Quand le PDB de l’assembly contient la source (sources incluses), c’est elle qui s’ouvre, avec le badge **source**.',
        'Ces onglets ne sont pas rouverts au démarrage suivant : les fichiers appartiennent au serveur qui les a écrits.',
      ],
    },
    {
      type: 'tip',
      text: 'La licence d’un assembly tiers peut interdire sa décompilation : au premier document décompilé, Baku le rappelle et vous demande de confirmer ; vous êtes responsable d’en avoir le droit. **Réglages › Langages et fichiers** désactive les sources décompilées : la définition montre alors les signatures seules (métadonnées).',
    },
    { type: 'h', text: 'Explorateur d’assemblys' },
    {
      type: 'p',
      text: 'Le panneau **Assemblys** (palette : « Décompilation : ouvrir l’explorateur d’assemblys ») parcourt n’importe quel assembly .NET, .NET Framework compris, sous Windows, macOS et Linux : **Ouvrir un assembly…**, **Ajouter les sorties de génération de l’espace de travail** (le `.dll` le plus récent de chaque projet, sous `bin/`), ou **Ouvrir dans l’explorateur d’assemblys** au menu d’un `.dll` ou d’un `.exe` de l’explorateur. La liste est gardée d’une session à l’autre.',
    },
    {
      type: 'list',
      items: [
        'L’arbre montre les espaces de noms, les types (types imbriqués sous le leur) et, en dépliant un type, ses membres avec leur signature. Le champ du haut filtre les types par nom (avec un point : par nom complet) et cherche aussi les **membres** de tous les assemblys ouverts (méthodes, propriétés, champs…), affichés avec leur type.',
        'Un clic sur un type ou un membre l’ouvre décompilé dans un onglet en lecture seule ; **C#** ou **IL** en haut du panneau choisit le langage, et le menu contextuel propose les deux.',
        'Clavier : flèches pour parcourir, → et ← pour déplier et replier, Entrée pour ouvrir, Suppr pour retirer un assembly, Maj+F10 pour le menu.',
        'Après une nouvelle génération, **Relire l’assembly** (menu de l’assembly) prend la nouvelle version.',
        '**Enregistrer comme projet…** (menu de l’assembly) écrit un `.csproj` et un fichier par type dans un dossier vide, que Baku propose d’ouvrir. Les références au .NET Framework sont résolues aussi sous macOS et Linux, avec les assemblys de référence que NuGet a restaurés.',
        '**En débogage** : dans la [Pile des appels](#debug), cochez **Code externe** ; un cadre du framework ou d’un paquet NuGet porte le badge **décompilé**, et un clic ouvre sa méthode décompilée, à sa ligne (une lambda ou une méthode `async` : la méthode qui la contient). Pour y poser des points d’arrêt, générez les symboles de débogage de son assembly (ci-dessous).',
      ],
    },
    { type: 'h', text: 'Points d’arrêt dans le code décompilé' },
    {
      type: 'p',
      text: '**Générer les symboles de débogage** (menu de l’assembly) écrit à côté de l’assembly un PDB de son code décompilé, sources incluses, et range ces sources dans le cache de Baku. L’assembly porte alors une icône d’insecte ; ses types s’ouvrent dans ces sources, que le bandeau dit **débogables**. Les sessions .NET démarrées ensuite s’arrêtent aux points d’arrêt posés dedans : pile des appels, variables locales, pas à pas, comme dans votre code.',
    },
    {
      type: 'list',
      items: [
        'Le débogueur ne cherche un PDB qu’à côté de l’assembly : un dossier en lecture seule (le framework installé dans Program Files, par exemple) est refusé, avec la raison.',
        'Un PDB de la génération déjà présent n’est jamais remplacé : il donne déjà les symboles. Baku ne supprime que son propre PDB (**Supprimer les symboles de débogage**), et l’oublie si le projet le régénère.',
        'Générez les symboles avant de démarrer la session : un module déjà chargé garde ceux qu’il avait. Le code optimisé (Release) peut masquer certaines variables locales.',
        'Un point d’arrêt ne se pose pas dans un autre document décompilé : ses lignes ne sont pas celles du PDB ; Baku dit comment obtenir les symboles.',
      ],
    },
    { type: 'h', text: 'Source d’origine (SourceLink)' },
    {
      type: 'p',
      text: 'Beaucoup de paquets publient un PDB avec **SourceLink** : l’adresse de chaque fichier source dans leur dépôt, à la version compilée. Le bouton **Source d’origine** du bandeau lit le PDB de l’assembly (sur votre machine, sans réseau), puis télécharge le fichier du type et l’ouvre en lecture seule, à sa déclaration.',
    },
    {
      type: 'list',
      items: [
        'Le téléchargement est **à la demande** : Baku montre l’adresse et demande à chaque fois, sauf si vous cochez « Toujours télécharger » ou activez le réglage **Télécharger les sources d’origine sans demander**.',
        'Seuls les hébergeurs de sources connus sont contactés, en HTTPS : GitHub (raw.githubusercontent.com), GitLab, Bitbucket, Azure DevOps et Codeberg. Une autre adresse est refusée.',
        'Les fichiers téléchargés restent en cache : les rouvrir ne refait aucune requête.',
        'Sans PDB, ou sans SourceLink dedans (les assemblies de référence du framework, par exemple), Baku le dit et le code décompilé reste affiché.',
      ],
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Decompiled sources and SourceLink',
  summary:
    'Go to definition on a type of the framework or of a NuGet package opens its decompiled C#, read-only; SourceLink can bring the original source.',
  keywords:
    'decompile decompiled decompilation assembly dll nuget framework metadata as source sourcelink source link pdb original source github ilspy icsharpcode read-only assembly explorer il msil types members breakpoints symbols pdb debugging',
  blocks: [
    {
      type: 'p',
      text: 'The [C# server](#intelligence) decompiles assemblies itself (ICSharpCode.Decompiler, MIT licence, shipped with Roslyn). **Go to definition** ({key:goToDefinition}), **to implementations** ({key:goToImplementation}) or the peek ({key:peekDefinition}) on `Console.WriteLine`, a type of a NuGet package or of any referenced assembly opens the decompiled C# in a **read-only** tab, outside the workspace.',
    },
    {
      type: 'list',
      items: [
        'The banner says where the code comes from: “Decompiled from System.Console.dll 8.0.0.0 with ICSharpCode.Decompiler”; the tab has the **decompiled** badge.',
        'In that document, hover, go to definition (to another decompiled type or to your code), **references** ({key:findReferences}, your calls included) and the [Outline](#outline) work as anywhere else. Nothing in it can be changed or saved.',
        'When the assembly’s PDB contains the source (embedded sources), that source opens instead, with the **source** badge.',
        'These tabs are not reopened at the next start: their files belong to the server that wrote them.',
      ],
    },
    {
      type: 'tip',
      text: 'The licence of a third-party assembly may forbid decompiling it: at the first decompiled document, Baku reminds you and asks you to confirm; you are responsible for having the right to. **Settings › Languages and files** turns decompiled sources off: go to definition then shows the signatures only (metadata).',
    },
    { type: 'h', text: 'Assembly explorer' },
    {
      type: 'p',
      text: 'The **Assemblies** panel (palette: “Decompilation: open the assembly explorer”) browses any .NET assembly, .NET Framework included, on Windows, macOS and Linux: **Open an assembly…**, **Add the workspace’s build outputs** (the newest `.dll` of each project, under `bin/`), or **Open in the assembly explorer** in the menu of a `.dll` or `.exe` of the explorer. The list is kept from one session to the next.',
    },
    {
      type: 'list',
      items: [
        'The tree shows the namespaces, the types (nested types under theirs) and, when a type is expanded, its members with their signature. The field at the top filters the types by name (with a dot: by full name) and also searches the **members** of every open assembly (methods, properties, fields…), shown with their type.',
        'A click on a type or a member opens it decompiled in a read-only tab; **C#** or **IL** at the top of the panel picks the language, and the context menu offers both.',
        'Keyboard: arrows to move, → and ← to expand and collapse, Enter to open, Delete to remove an assembly, Shift+F10 for the menu.',
        'After a new build, **Read the assembly again** (menu of the assembly) takes the new version.',
        '**Save as a project…** (menu of the assembly) writes a `.csproj` and a file per type into an empty folder, which Baku offers to open. References to the .NET Framework are resolved on macOS and Linux too, with the reference assemblies NuGet restored.',
        '**While debugging**: in the [Call Stack](#debug), tick **External code**; a frame of the framework or of a NuGet package carries the **decompiled** badge, and a click opens its method decompiled, at its line (a lambda or an `async` method: the method that holds it). To set breakpoints there, generate its assembly’s debugging symbols (below).',
      ],
    },
    { type: 'h', text: 'Breakpoints in decompiled code' },
    {
      type: 'p',
      text: '**Generate debugging symbols** (menu of the assembly) writes next to the assembly a PDB of its decompiled code, sources embedded, and puts those sources in Baku’s cache. The assembly then shows a bug icon; its types open in those sources, which the banner calls **debuggable**. .NET sessions started afterwards stop at breakpoints set in them: call stack, locals, stepping, as in your code.',
    },
    {
      type: 'list',
      items: [
        'The debugger looks for a PDB only next to the assembly: a read-only folder (the framework installed in Program Files, for instance) is refused, with the reason.',
        'A PDB of the build already there is never replaced: it already gives the symbols. Baku removes only its own PDB (**Remove debugging symbols**), and forgets it if the project rebuilds it.',
        'Generate the symbols before starting the session: a module already loaded keeps the ones it had. Optimised (Release) code may hide some locals.',
        'A breakpoint cannot go in another decompiled document: its lines are not the PDB’s; Baku tells how to get the symbols.',
      ],
    },
    { type: 'h', text: 'Original source (SourceLink)' },
    {
      type: 'p',
      text: 'Many packages publish a PDB with **SourceLink**: the address of each source file in their repository, at the compiled version. The **Original source** button of the banner reads the assembly’s PDB (on your machine, no network), then downloads the type’s file and opens it read-only, at its declaration.',
    },
    {
      type: 'list',
      items: [
        'Downloading is **opt-in**: Baku shows the address and asks each time, unless you tick “Always download” or turn on the **Download original sources without asking** setting.',
        'Only well-known source hosts are contacted, over HTTPS: GitHub (raw.githubusercontent.com), GitLab, Bitbucket, Azure DevOps and Codeberg. Any other address is refused.',
        'Downloaded files stay in a cache: opening them again makes no request.',
        'Without a PDB, or without SourceLink in it (the framework’s reference assemblies, for instance), Baku says so and the decompiled code stays shown.',
      ],
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Dekompajlirani izvori i SourceLink',
  summary:
    'Idi na definiciju tipa iz frameworka ili NuGet paketa otvara njegov dekompajlirani C#, samo za čitanje; SourceLink može da donese izvorni kod.',
  keywords:
    'dekompajliraj dekompajlirano dekompajliranje asembli dll nuget framework metapodaci metadata as source sourcelink source link pdb izvorni kod github ilspy icsharpcode samo za čitanje istraživač sklopova sklop il msil tipovi članovi tačke prekida simboli pdb debagovanje',
  blocks: [
    {
      type: 'p',
      text: '[C# server](#intelligence) sam dekompajlira asemblije (ICSharpCode.Decompiler, MIT licenca, isporučen uz Roslyn). **Idi na definiciju** ({key:goToDefinition}), **na implementacije** ({key:goToImplementation}) ili pregled ({key:peekDefinition}) na `Console.WriteLine`, tipu NuGet paketa ili bilo kog referenciranog asemblija otvara dekompajlirani C# u kartici **samo za čitanje**, van radnog prostora.',
    },
    {
      type: 'list',
      items: [
        'Traka kaže odakle kod dolazi: „Dekompajlirano iz System.Console.dll 8.0.0.0 pomoću ICSharpCode.Decompiler”; kartica ima oznaku **dekompajlirano**.',
        'U tom dokumentu lebdenje, idi na definiciju (na drugi dekompajlirani tip ili na vaš kod), **reference** ({key:findReferences}, uključujući vaše pozive) i [Struktura](#outline) rade kao svuda. Ništa se u njemu ne može menjati niti sačuvati.',
        'Kada PDB asemblija sadrži izvorni kod (ugrađeni izvori), otvara se on, sa oznakom **izvor**.',
        'Ove kartice se ne otvaraju ponovo pri sledećem pokretanju: fajlovi pripadaju serveru koji ih je napisao.',
      ],
    },
    {
      type: 'tip',
      text: 'Licenca asemblija treće strane može da zabrani dekompajliranje: pri prvom dekompajliranom dokumentu Baku vas podseća i traži potvrdu; vi ste odgovorni da imate to pravo. **Podešavanja › Jezici i fajlovi** isključuju dekompajlirane izvore: definicija tada prikazuje samo potpise (metapodatke).',
    },
    { type: 'h', text: 'Istraživač sklopova' },
    {
      type: 'p',
      text: 'Panel **Sklopovi** (paleta: „Dekompilacija: otvori istraživač sklopova”) pregleda bilo koji .NET sklop, uključujući .NET Framework, na Windowsu, macOS-u i Linuxu: **Otvori sklop…**, **Dodaj izlaze izgradnje radnog prostora** (najnoviji `.dll` svakog projekta, u `bin/`), ili **Otvori u istraživaču sklopova** u meniju `.dll` ili `.exe` fajla u istraživaču. Lista se čuva od jedne sesije do druge.',
    },
    {
      type: 'list',
      items: [
        'Stablo prikazuje imenske prostore, tipove (ugnežđeni tipovi ispod svog) i, kada se tip proširi, njegove članove sa potpisom. Polje na vrhu filtrira tipove po imenu (sa tačkom: po punom imenu) i pretražuje i **članove** svih otvorenih sklopova (metode, svojstva, polja…), prikazane sa njihovim tipom.',
        'Klik na tip ili člana otvara ga dekompilovanog u kartici samo za čitanje; **C#** ili **IL** na vrhu panela bira jezik, a kontekstni meni nudi oba.',
        'Tastatura: strelice za kretanje, → i ← za proširivanje i skupljanje, Enter za otvaranje, Delete za uklanjanje sklopa, Shift+F10 za meni.',
        'Posle nove izgradnje, **Ponovo pročitaj sklop** (meni sklopa) uzima novu verziju.',
        '**Sačuvaj kao projekat…** (meni sklopa) upisuje `.csproj` i po jedan fajl za svaki tip u praznu fasciklu, koju Baku nudi da otvori. Reference na .NET Framework se razrešavaju i na macOS-u i Linuxu, pomoću referentnih sklopova koje je NuGet vratio.',
        '**Tokom debagovanja**: u [Steku poziva](#debug) označite **Spoljni kod**; okvir framework-a ili NuGet paketa nosi oznaku **dekompilovano**, a klik otvara njegovu dekompilovanu metodu, na njenoj liniji (lambda ili `async` metoda: metoda koja je sadrži). Da biste tamo postavili tačke prekida, generišite simbole za otklanjanje grešaka njegovog sklopa (ispod).',
      ],
    },
    { type: 'h', text: 'Tačke prekida u dekompilovanom kodu' },
    {
      type: 'p',
      text: '**Generiši simbole za otklanjanje grešaka** (meni sklopa) upisuje pored sklopa PDB njegovog dekompilovanog koda, sa ugrađenim izvorima, i smešta te izvore u Baku keš. Sklop tada nosi ikonu bube; njegovi tipovi se otvaraju u tim izvorima, koje traka naziva **pogodnim za debagovanje**. .NET sesije pokrenute posle toga zaustavljaju se na tačkama prekida postavljenim u njima: stek poziva, lokalne promenljive, korak po korak, kao u vašem kodu.',
    },
    {
      type: 'list',
      items: [
        'Debager traži PDB samo pored sklopa: fascikla samo za čitanje (framework instaliran u Program Files, na primer) se odbija, uz razlog.',
        'PDB iz build-a koji je već tu nikada se ne zamenjuje: on već daje simbole. Baku uklanja samo svoj PDB (**Ukloni simbole za otklanjanje grešaka**) i zaboravlja ga ako ga projekat ponovo izgradi.',
        'Generišite simbole pre pokretanja sesije: već učitan modul zadržava one koje je imao. Optimizovan (Release) kod može da sakrije neke lokalne promenljive.',
        'Tačka prekida ne može u drugi dekompilovani dokument: njegove linije nisu linije PDB-a; Baku kaže kako da dobijete simbole.',
      ],
    },
    { type: 'h', text: 'Izvorni kod (SourceLink)' },
    {
      type: 'p',
      text: 'Mnogi paketi objavljuju PDB sa **SourceLink**-om: adresu svakog izvornog fajla u njihovom repozitorijumu, u kompajliranoj verziji. Dugme **Izvorni kod** na traci čita PDB asemblija (na vašem računaru, bez mreže), zatim preuzima fajl tipa i otvara ga samo za čitanje, na njegovoj deklaraciji.',
    },
    {
      type: 'list',
      items: [
        'Preuzimanje je **na zahtev**: Baku prikazuje adresu i pita svaki put, osim ako ne označite „Uvek preuzimaj” ili uključite podešavanje **Preuzimaj izvorni kod bez pitanja**.',
        'Kontaktiraju se samo poznati hostovi izvornog koda, preko HTTPS-a: GitHub (raw.githubusercontent.com), GitLab, Bitbucket, Azure DevOps i Codeberg. Svaka druga adresa se odbija.',
        'Preuzeti fajlovi ostaju u kešu: ponovno otvaranje ne šalje nijedan zahtev.',
        'Bez PDB-a, ili bez SourceLink-a u njemu (referentni asembliji frameworka, na primer), Baku to kaže i dekompajlirani kod ostaje prikazan.',
      ],
    },
  ],
};
