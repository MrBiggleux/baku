// Help topic of the Entity Framework manager (ADR 0018, P2-M2), in the three languages (same
// blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Entity Framework',
  summary:
    'Les contextes EF Core et EF6 de la solution : leur modèle en document et en diagramme, les migrations, la génération à partir d’une base.',
  keywords:
    'entity framework ef core ef6 dbcontext contexte modèle entités diagramme migrations dotnet-ef ef6 database update script scaffold base de données edmx sonde fabrique démarrage',
  blocks: [
    {
      type: 'p',
      text: 'Le panneau **Entity Framework** (palette {key:commandPalette} : *Entity Framework : afficher le panneau*) liste les projets qui utilisent EF Core 6 et suivants ou EF6 6.4 et suivants, leurs **DbContext**, leurs entités et leurs migrations, ainsi que les fichiers **.edmx**. Les contextes, leurs fabriques de conception (`IDesignTimeDbContextFactory`) et les migrations sont d’abord trouvés dans le code, sans rien compiler.',
    },
    { type: 'h', text: 'Le modèle' },
    {
      type: 'list',
      items: [
        '**Compiler et lire le modèle** compile le **projet de démarrage** (choisi en haut du panneau : par défaut l’application qui référence le projet des contextes), puis le lit comme `dotnet ef` : la fabrique de conception, sinon l’hôte de l’application (`Host`, `WebApplication`), sinon un constructeur sans paramètre.',
        'Le modèle est celui qu’EF calcule (conventions, attributs, API Fluent) : tables et vues, colonnes et types, clés, clés étrangères et comportements de suppression, navigations, plusieurs à plusieurs, types possédés et complexes, héritage (TPH, TPT, TPC), index.',
        'Il s’ouvre comme un document : la vue **Modèle** (une section par entité, filtrable) et la vue **Diagramme**. Les fichiers .edmx se lisent de la même façon.',
        'Lire le modèle exécute le code de démarrage de votre application, comme une compilation ou des tests.',
      ],
    },
    { type: 'h', text: 'Le diagramme' },
    {
      type: 'p',
      text: 'Une entité par boîte avec ses propriétés (`PK`, `FK`), l’héritage et les relations nommées d’après leurs navigations. Glissez une entité, ou **Alt + flèches** sur l’entité choisie, pour la déplacer : les positions sont enregistrées dans `.baku/ef/<Contexte>.diagram.json`, à partager par git avec l’équipe. **Disposition automatique** les efface. La vue **Liste** donne le même contenu pour un lecteur d’écran.',
    },
    { type: 'h', text: 'Migrations' },
    {
      type: 'list',
      items: [
        'Ouvrez **Migrations** sous un contexte pour lire leur état (appliquée, en attente) par `dotnet ef migrations list` ; l’outil se connecte à la base pour cela.',
        '**Ajouter**, **supprimer la dernière**, **générer un script SQL** (écrit dans `obj/ef` du projet puis ouvert), **mettre à jour la base** (ou l’amener à une migration, depuis le menu d’une migration).',
        'Avant la mise à jour, Baku nomme le serveur et la base visés (lus par `dotnet ef dbcontext info`) et demande une confirmation ; la chaîne de connexion et son mot de passe ne sont jamais affichés.',
        'Baku utilise votre `dotnet-ef` (manifeste d’outils local, sinon outil global). S’il manque, **Installer dotnet-ef** propose la version d’EF Core du projet. EF6 passe par `ef6` du paquet EntityFramework (sur le .NET Framework : Windows seulement).',
        'La sortie de chaque commande va dans le canal **EF** du panneau [Sortie](#tasks).',
      ],
    },
    { type: 'h', text: 'Générer à partir d’une base' },
    {
      type: 'p',
      text: '**Générer à partir d’une base** lance `dotnet ef dbcontext scaffold` avec une **chaîne de connexion nommée** (`Name=ConnectionStrings:Shop`, lue dans appsettings ou les secrets utilisateur du projet de démarrage) : le secret reste hors de Baku et de la ligne de commande. Options : tables, schémas, dossiers de sortie et du contexte, nom du contexte, annotations de données, sans `OnConfiguring`.',
    },
    { type: 'h', text: 'Quand le modèle ne peut pas être lu' },
    {
      type: 'p',
      text: 'Sans compilation réussie, avec un projet de démarrage qui n’est pas une application, ou pour une application sur le .NET Framework hors de Windows, Baku dit pourquoi et propose le [diagramme de classes](#diagrams) des classes des entités, tiré du code.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Entity Framework',
  summary:
    'The EF Core and EF6 contexts of the solution: their model as a document and a diagram, migrations, scaffolding from a database.',
  keywords:
    'entity framework ef core ef6 dbcontext context model entities diagram migrations dotnet-ef ef6 database update script scaffold database edmx probe factory startup',
  blocks: [
    {
      type: 'p',
      text: 'The **Entity Framework** panel (palette {key:commandPalette}: *Entity Framework: show the panel*) lists the projects that use EF Core 6 and later or EF6 6.4 and later, their **DbContexts**, their entities and migrations, and the **.edmx** files. Contexts, their design-time factories (`IDesignTimeDbContextFactory`) and migrations are first found in the code, without building anything.',
    },
    { type: 'h', text: 'The model' },
    {
      type: 'list',
      items: [
        '**Build and read the model** builds the **startup project** (chosen at the top of the panel: by default the application that references the project of the contexts), then reads it as `dotnet ef` does: the design-time factory, else the application’s host (`Host`, `WebApplication`), else a parameterless constructor.',
        'The model is the one EF computes (conventions, attributes, Fluent API): tables and views, columns and types, keys, foreign keys and delete behaviours, navigations, many-to-many, owned and complex types, inheritance (TPH, TPT, TPC), indexes.',
        'It opens as a document: the **Model** view (one section per entity, with a filter) and the **Diagram** view. .edmx files read the same way.',
        'Reading the model runs your application’s start-up code, like a build or tests.',
      ],
    },
    { type: 'h', text: 'The diagram' },
    {
      type: 'p',
      text: 'One box per entity with its properties (`PK`, `FK`), inheritance, and relations named after their navigations. Drag an entity, or press **Alt + arrows** on the selected one, to move it: positions are saved in `.baku/ef/<Context>.diagram.json`, to share through git with the team. **Automatic layout** clears them. The **List** view gives the same content to a screen reader.',
    },
    { type: 'h', text: 'Migrations' },
    {
      type: 'list',
      items: [
        'Open **Migrations** under a context to read their status (applied, pending) with `dotnet ef migrations list`; the tool connects to the database for it.',
        '**Add**, **remove the last one**, **generate a SQL script** (written to the project’s `obj/ef`, then opened), **update the database** (or bring it to a migration, from a migration’s menu).',
        'Before an update, Baku names the server and the database it targets (read by `dotnet ef dbcontext info`) and asks for a confirmation; the connection string and its password are never shown.',
        'Baku uses your `dotnet-ef` (local tool manifest, else global tool). When it is missing, **Install dotnet-ef** offers the project’s EF Core version. EF6 goes through `ef6` of the EntityFramework package (on the .NET Framework: Windows only).',
        'Each command’s output goes to the **EF** channel of the [Output](#tasks) panel.',
      ],
    },
    { type: 'h', text: 'Scaffolding from a database' },
    {
      type: 'p',
      text: '**Scaffold from a database** runs `dotnet ef dbcontext scaffold` with a **named connection string** (`Name=ConnectionStrings:Shop`, read from the appsettings or user secrets of the startup project): the secret stays out of Baku and of the command line. Options: tables, schemas, output and context folders, context name, data annotations, no `OnConfiguring`.',
    },
    { type: 'h', text: 'When the model cannot be read' },
    {
      type: 'p',
      text: 'Without a successful build, with a startup project that is not an application, or for an application on the .NET Framework outside Windows, Baku says why and offers the [class diagram](#diagrams) of the entity classes, taken from the code.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Entity Framework',
  summary:
    'EF Core i EF6 konteksti rešenja: njihov model kao dokument i dijagram, migracije, generisanje iz baze podataka.',
  keywords:
    'entity framework ef core ef6 dbcontext kontekst model entiteti dijagram migracije dotnet-ef ef6 database update skripta scaffold baza podataka edmx sonda fabrika početni',
  blocks: [
    {
      type: 'p',
      text: 'Panel **Entity Framework** (paleta {key:commandPalette}: *Entity Framework: prikaži panel*) navodi projekte koji koriste EF Core 6 i novije ili EF6 6.4 i novije, njihove **DbContext** klase, entitete i migracije, kao i **.edmx** fajlove. Konteksti, njihove fabrike za vreme dizajna (`IDesignTimeDbContextFactory`) i migracije prvo se pronalaze u kodu, bez izgradnje.',
    },
    { type: 'h', text: 'Model' },
    {
      type: 'list',
      items: [
        '**Izgradi i pročitaj model** gradi **početni projekat** (bira se na vrhu panela: podrazumevano aplikacija koja referencira projekat konteksta), a zatim ga čita kao `dotnet ef`: fabrika za vreme dizajna, inače host aplikacije (`Host`, `WebApplication`), inače konstruktor bez parametara.',
        'Model je onaj koji EF izračunava (konvencije, atributi, Fluent API): tabele i pogledi, kolone i tipovi, ključevi, strani ključevi i ponašanje pri brisanju, navigacije, više prema više, posedovani i složeni tipovi, nasleđivanje (TPH, TPT, TPC), indeksi.',
        'Otvara se kao dokument: pogled **Model** (odeljak po entitetu, sa filterom) i pogled **Dijagram**. .edmx fajlovi se čitaju na isti način.',
        'Čitanje modela izvršava početni kod vaše aplikacije, kao izgradnja ili testovi.',
      ],
    },
    { type: 'h', text: 'Dijagram' },
    {
      type: 'p',
      text: 'Po jedan okvir za entitet sa svojstvima (`PK`, `FK`), nasleđivanje i veze nazvane po navigacijama. Prevucite entitet, ili pritisnite **Alt + strelice** na izabranom, da ga pomerite: položaji se čuvaju u `.baku/ef/<Kontekst>.diagram.json`, za deljenje sa timom kroz git. **Automatski raspored** ih briše. Pogled **Lista** daje isti sadržaj čitaču ekrana.',
    },
    { type: 'h', text: 'Migracije' },
    {
      type: 'list',
      items: [
        'Otvorite **Migracije** ispod konteksta da biste pročitali njihovo stanje (primenjena, na čekanju) komandom `dotnet ef migrations list`; alat se za to povezuje sa bazom.',
        '**Dodaj**, **ukloni poslednju**, **generiši SQL skriptu** (upisuje se u `obj/ef` projekta, pa otvara), **ažuriraj bazu** (ili je dovedi do neke migracije, iz menija migracije).',
        'Pre ažuriranja, Baku navodi ciljani server i bazu (pročitane komandom `dotnet ef dbcontext info`) i traži potvrdu; niska za povezivanje i njena lozinka nikada se ne prikazuju.',
        'Baku koristi vaš `dotnet-ef` (lokalni manifest alata, inače globalni alat). Ako nedostaje, **Instaliraj dotnet-ef** nudi EF Core verziju projekta. EF6 ide preko `ef6` iz paketa EntityFramework (na .NET Framework-u: samo Windows).',
        'Izlaz svake komande ide u kanal **EF** panela [Izlaz](#tasks).',
      ],
    },
    { type: 'h', text: 'Generisanje iz baze podataka' },
    {
      type: 'p',
      text: '**Generiši iz baze podataka** pokreće `dotnet ef dbcontext scaffold` sa **imenovanom niskom za povezivanje** (`Name=ConnectionStrings:Shop`, iz appsettings ili korisničkih tajni početnog projekta): tajna ostaje van Baku-a i komandne linije. Opcije: tabele, šeme, izlazna fascikla i fascikla konteksta, naziv konteksta, anotacije podataka, bez `OnConfiguring`.',
    },
    { type: 'h', text: 'Kada model ne može da se pročita' },
    {
      type: 'p',
      text: 'Bez uspešne izgradnje, sa početnim projektom koji nije aplikacija, ili za aplikaciju na .NET Framework-u van Windows-a, Baku kaže zašto i nudi [dijagram klasa](#diagrams) klasa entiteta, iz koda.',
    },
  ],
};
