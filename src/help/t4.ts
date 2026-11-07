// Help topic "T4 text templates": highlighting, writing help, generation with dotnet-t4 (on save, by command, before the build). In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Modèles de texte T4',
  summary:
    'Écrire des modèles T4 (.tt, .ttinclude) avec coloration et aide à la saisie, et les générer à l’enregistrement, à la demande et avant la génération .NET.',
  keywords:
    't4 tt ttinclude text template modèle de texte texttemplatingfilegenerator texttemplatingfilepreprocessor outil personnalisé custom tool dotnet-t4 mono.texttemplating génération directive template output include import assembly',
  blocks: [
    {
      type: 'p',
      text: 'Les fichiers `.tt` et `.ttinclude` sont colorés : directives `<#@ … #>`, blocs de contrôle `<# … #>`, expressions `<#= … #>` et fonctionnalités de classe `<#+ … #>` en C#, le reste comme texte.',
    },
    {
      type: 'list',
      items: [
        '**Complétion** des directives (`template`, `output`, `import`, `assembly`, `include`, `parameter`), de leurs attributs et de leurs valeurs, avec leur documentation au survol.',
        '**Extraits** : `tt` (en-tête d’un modèle C#), `<#`, `<#=`, `<#+` et `foreach` autour de texte.',
        '**Problèmes** signalés pendant la saisie : bloc non fermé, bloc dans un bloc, directive ou attribut inconnu, attribut requis absent, bloc de contrôle après un `<#+`.',
      ],
    },
    { type: 'h', text: 'Génération' },
    {
      type: 'list',
      items: [
        'Baku utilise **dotnet-t4** (Mono.TextTemplating, licence MIT) : l’outil local du dépôt (`.config/dotnet-tools.json`), sinon l’outil global, qu’installe [Réglages › Prérequis](#prerequisites).',
        'Un modèle est généré à l’**enregistrement**, par **T4 : transformer ce modèle** ou **Exécuter l’outil personnalisé** (menu de l’explorateur), et **T4 : transformer tous les modèles** pour l’espace de travail.',
        '**Avant la génération .NET**, les modèles déclarés avec l’outil personnalisé de Visual Studio (`TextTemplatingFileGenerator`) sont générés ; un échec arrête la génération et ses erreurs vont dans la liste d’erreurs. Un modèle d’exécution (`TextTemplatingFilePreprocessor`) devient une classe.',
      ],
    },
    {
      type: 'tip',
      text: 'Le fichier généré prend l’extension de `<#@ output extension=".cs" #>` (`.cs` par défaut). Les modèles qui utilisent EnvDTE (Visual Studio lui-même) ne peuvent pas être générés hors de Visual Studio.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'T4 text templates',
  summary:
    'Write T4 templates (.tt, .ttinclude) with highlighting and writing help, and generate them on save, on demand and before the .NET build.',
  keywords:
    't4 tt ttinclude text template texttemplatingfilegenerator texttemplatingfilepreprocessor custom tool dotnet-t4 mono.texttemplating generation directive template output include import assembly',
  blocks: [
    {
      type: 'p',
      text: '`.tt` and `.ttinclude` files are highlighted: `<#@ … #>` directives, `<# … #>` control blocks, `<#= … #>` expressions and `<#+ … #>` class features in C#, the rest as text.',
    },
    {
      type: 'list',
      items: [
        '**Completion** of the directives (`template`, `output`, `import`, `assembly`, `include`, `parameter`), their attributes and their values, with their documentation on hover.',
        '**Snippets**: `tt` (header of a C# template), `<#`, `<#=`, `<#+` and `foreach` around text.',
        '**Problems** marked while typing: unclosed block, block inside a block, unknown directive or attribute, missing required attribute, control block after a `<#+`.',
      ],
    },
    { type: 'h', text: 'Generation' },
    {
      type: 'list',
      items: [
        'Baku uses **dotnet-t4** (Mono.TextTemplating, MIT licence): the repository’s local tool (`.config/dotnet-tools.json`), else the global tool, which [Settings › Prerequisites](#prerequisites) installs.',
        'A template is generated on **save**, by **T4: transform this template** or **Run custom tool** (explorer menu), and **T4: transform all templates** for the workspace.',
        '**Before the .NET build**, the templates declared with Visual Studio’s custom tool (`TextTemplatingFileGenerator`) are generated; a failure stops the build and its errors go to the Error List. A runtime template (`TextTemplatingFilePreprocessor`) becomes a class.',
      ],
    },
    {
      type: 'tip',
      text: 'The generated file takes the extension of `<#@ output extension=".cs" #>` (`.cs` by default). Templates that use EnvDTE (Visual Studio itself) cannot be generated outside Visual Studio.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'T4 tekstualni šabloni',
  summary:
    'Pisanje T4 šablona (.tt, .ttinclude) uz isticanje i pomoć pri unosu, i njihovo generisanje pri čuvanju, na zahtev i pre .NET izgradnje.',
  keywords:
    't4 tt ttinclude text template tekstualni šablon texttemplatingfilegenerator texttemplatingfilepreprocessor prilagođeni alat custom tool dotnet-t4 mono.texttemplating generisanje direktiva template output include import assembly',
  blocks: [
    {
      type: 'p',
      text: '`.tt` i `.ttinclude` fajlovi su istaknuti: direktive `<#@ … #>`, kontrolni blokovi `<# … #>`, izrazi `<#= … #>` i funkcionalnosti klase `<#+ … #>` u C#-u, ostalo kao tekst.',
    },
    {
      type: 'list',
      items: [
        '**Dopuna** direktiva (`template`, `output`, `import`, `assembly`, `include`, `parameter`), njihovih atributa i vrednosti, sa dokumentacijom pri prelasku mišem.',
        '**Isečci**: `tt` (zaglavlje C# šablona), `<#`, `<#=`, `<#+` i `foreach` oko teksta.',
        '**Problemi** označeni tokom unosa: nezatvoren blok, blok u bloku, nepoznata direktiva ili atribut, nedostaje obavezan atribut, kontrolni blok posle `<#+`.',
      ],
    },
    { type: 'h', text: 'Generisanje' },
    {
      type: 'list',
      items: [
        'Baku koristi **dotnet-t4** (Mono.TextTemplating, MIT licenca): lokalni alat repozitorijuma (`.config/dotnet-tools.json`), inače globalni alat, koji instalira [Podešavanja › Preduslovi](#prerequisites).',
        'Šablon se generiše pri **čuvanju**, komandom **T4: transformiši ovaj šablon** ili **Pokreni prilagođeni alat** (meni istraživača), i **T4: transformiši sve šablone** za radni prostor.',
        '**Pre .NET izgradnje** generišu se šabloni deklarisani sa prilagođenim alatom Visual Studio-a (`TextTemplatingFileGenerator`); neuspeh zaustavlja izgradnju, a greške idu u listu grešaka. Šablon za izvršavanje (`TextTemplatingFilePreprocessor`) postaje klasa.',
      ],
    },
    {
      type: 'tip',
      text: 'Generisani fajl dobija ekstenziju iz `<#@ output extension=".cs" #>` (podrazumevano `.cs`). Šabloni koji koriste EnvDTE (sam Visual Studio) ne mogu se generisati van Visual Studio-a.',
    },
  ],
};
