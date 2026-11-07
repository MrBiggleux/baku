// Help topic of the decompiled sources and SourceLink (issue #78), in the three languages (same
// blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Sources décompilées et SourceLink',
  summary:
    'Aller à la définition d’un type du framework ou d’un paquet NuGet ouvre son code C# décompilé, en lecture seule ; SourceLink peut apporter la source d’origine.',
  keywords:
    'décompiler décompilé décompilation assembly dll nuget framework métadonnées metadata as source sourcelink source link pdb source d’origine github ilspy icsharpcode lecture seule explorateur d’assemblys il msil types membres',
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
    'decompile decompiled decompilation assembly dll nuget framework metadata as source sourcelink source link pdb original source github ilspy icsharpcode read-only assembly explorer il msil types members',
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
    'dekompajliraj dekompajlirano dekompajliranje asembli dll nuget framework metapodaci metadata as source sourcelink source link pdb izvorni kod github ilspy icsharpcode samo za čitanje istraživač sklopova sklop il msil tipovi članovi',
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
