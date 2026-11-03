// Help topic of the structured logs (issue #57): the structured view of the Output panel and of
// the debug console, and the log file viewer, in the three languages (same blocks, checked by
// help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Logs structurés',
  summary:
    'La sortie d’une application ASP.NET Core ou Node.js et les fichiers de log lus comme des logs : colonnes, propriétés, exceptions, filtres par requête.',
  keywords:
    'logs log journal structuré structurée serilog clef nlog log4net pino winston json console microsoft.extensions.logging traceid requestid correlationid corrélation requête exception pile cadres source loginu ndjson fichier suivi tail filtre niveau catégorie',
  blocks: [
    {
      type: 'p',
      text: 'Le moteur d’analyse de Loginu (le lecteur de logs de la suite) lit la sortie des programmes et les fichiers de log de l’espace de travail : chaque évènement a son heure, son niveau, sa catégorie (le `SourceContext` ou la catégorie de l’`ILogger`), son message, ses propriétés et son exception.',
    },
    {
      type: 'list',
      items: [
        'Formats reconnus d’eux-mêmes : console de Microsoft.Extensions.Logging (simple, systemd et JSON, avec les portées `IncludeScopes`), Serilog (console, fichier texte et JSON compact `.clef`), NLog, log4net, pino et winston, lignes JSON quelconques. La liste **Format** en impose un autre.',
        'Le format est reconnu même si quelques lignes le précèdent (« Building… » de `dotnet run`).',
      ],
    },
    { type: 'h', text: 'Vue structurée de la sortie' },
    {
      type: 'steps',
      items: [
        'Dans le panneau [Sortie](#tasks), **Vue structurée** passe le canal choisi (tâche, génération, programme débogué) en tableau d’évènements. Le choix est gardé pour la tâche : sa prochaine exécution s’affiche de même.',
        'La console de débogage ([Débogage](#debug)) a son onglet **Sortie du programme** : le même tableau pour le programme en cours de débogage.',
        'Un clic sur un évènement (ou **Entrée**, **Espace**, **→**) le déplie : message complet, exception, propriétés. **←** le replie, **↑ ↓**, **Page préc.** et **Page suiv.** se déplacent, la touche Menu ou **Maj+F10** ouvre ses actions.',
      ],
    },
    { type: 'h', text: 'Filtres' },
    {
      type: 'list',
      items: [
        'Les **niveaux** (TRACE à FATAL) se masquent et s’affichent d’un clic ; chacun indique son nombre d’évènements. Un évènement sans niveau compte comme INFO.',
        '**Catégorie** : un préfixe (`Microsoft.AspNetCore` garde aussi ses sous-catégories), avec les catégories du log en suggestion.',
        '**Rechercher** porte sur le message, l’exception et toutes les propriétés ; les résultats sont surlignés.',
        '**Seulement cette requête** (le badge à droite d’un évènement, ou ses actions) ne garde que les évènements de la même requête, d’après son `TraceId`, son `RequestId` ou son `CorrelationId`.',
      ],
    },
    { type: 'h', text: 'Exceptions et source' },
    {
      type: 'p',
      text: 'Les cadres de vos fichiers sont des liens : un clic ouvre le fichier à la ligne. Les cadres du framework (`System.`, `Microsoft.`, `node:internal`, `node_modules`…) sont repliés ; un clic les déplie. Un chemin écrit par une autre machine (`/src/…` d’une image Docker) est retrouvé dans l’espace de travail d’après la fin de son chemin.',
    },
    { type: 'h', text: 'Fichiers de log' },
    {
      type: 'list',
      items: [
        'Les fichiers `.log`, `.clef` et `.ndjson` s’ouvrent dans le lecteur de logs ; **Texte**, en haut à droite, les montre dans l’éditeur (choix gardé par fichier).',
        'Le fichier est suivi en direct : les lignes ajoutées s’affichent aussitôt, et un fichier vidé ou remplacé (rotation) est relu. **Suivre la fin** reprend le défilement automatique.',
        'Quand Loginu est installé, **Ouvrir dans Loginu** le lance, pour les fusions, statistiques et traces de Loginu. Loginu ne lit pas encore un fichier donné au lancement : son chemin est copié dans le presse-papiers.',
      ],
    },
    {
      type: 'tip',
      text: 'Des millions de lignes restent fluides : le moteur garde les évènements et les filtre, le tableau ne demande que les lignes visibles.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Structured logs',
  summary:
    'The output of an ASP.NET Core or Node.js app and log files read as logs: columns, properties, exceptions, filters by request.',
  keywords:
    'logs log logging structured serilog clef nlog log4net pino winston json console microsoft.extensions.logging traceid requestid correlationid correlation request exception stack frames source loginu ndjson file tail follow filter level category',
  blocks: [
    {
      type: 'p',
      text: 'The log engine of Loginu (the log viewer of the suite) reads the output of programs and the log files of the workspace: each event has its time, level, category (the `SourceContext` or the `ILogger` category), message, properties and exception.',
    },
    {
      type: 'list',
      items: [
        'Formats recognised on their own: the Microsoft.Extensions.Logging console (simple, systemd and JSON, with `IncludeScopes` scopes), Serilog (console, text file and compact JSON `.clef`), NLog, log4net, pino and winston, any JSON lines. The **Format** list forces another one.',
        'The format is recognised even when a few lines come first ("Building…" of `dotnet run`).',
      ],
    },
    { type: 'h', text: 'Structured view of the output' },
    {
      type: 'steps',
      items: [
        'In the [Output](#tasks) panel, **Structured view** turns the chosen channel (task, build, debugged program) into a table of events. The choice is kept for the task: its next run shows the same way.',
        'The debug console ([Debugging](#debug)) has its **Program output** tab: the same table for the program being debugged.',
        'A click on an event (or **Enter**, **Space**, **→**) expands it: whole message, exception, properties. **←** folds it, **↑ ↓**, **Page Up** and **Page Down** move, the Menu key or **Shift+F10** opens its actions.',
      ],
    },
    { type: 'h', text: 'Filters' },
    {
      type: 'list',
      items: [
        'The **levels** (TRACE to FATAL) are hidden and shown with a click; each gives its number of events. An event without a level counts as INFO.',
        '**Category**: a prefix (`Microsoft.AspNetCore` keeps its sub-categories too), with the categories of the log as suggestions.',
        '**Search** looks in the message, the exception and every property; the matches are highlighted.',
        '**Only this request** (the badge at the right of an event, or its actions) keeps only the events of the same request, by its `TraceId`, `RequestId` or `CorrelationId`.',
      ],
    },
    { type: 'h', text: 'Exceptions and source' },
    {
      type: 'p',
      text: 'The frames of your files are links: a click opens the file at the line. Framework frames (`System.`, `Microsoft.`, `node:internal`, `node_modules`…) are folded; a click unfolds them. A path written by another machine (`/src/…` of a Docker image) is found in the workspace by the end of its path.',
    },
    { type: 'h', text: 'Log files' },
    {
      type: 'list',
      items: [
        '`.log`, `.clef` and `.ndjson` files open in the log viewer; **Text**, at the top right, shows them in the editor (choice kept per file).',
        'The file is followed live: appended lines show at once, and a file emptied or replaced (rotation) is read again. **Follow the end** resumes the automatic scrolling.',
        'When Loginu is installed, **Open in Loginu** starts it, for Loginu’s merges, statistics and traces. Loginu does not read a file given at start-up yet: its path is copied to the clipboard.',
      ],
    },
    {
      type: 'tip',
      text: 'Millions of lines stay fluid: the engine keeps the events and filters them, the table only asks for the visible rows.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Strukturirani logovi',
  summary:
    'Izlaz ASP.NET Core ili Node.js aplikacije i datoteke logova čitani kao logovi: kolone, svojstva, izuzeci, filteri po zahtevu.',
  keywords:
    'logovi log strukturirani serilog clef nlog log4net pino winston json konzola microsoft.extensions.logging traceid requestid correlationid korelacija zahtev izuzetak stek okviri izvor loginu ndjson datoteka praćenje filter nivo kategorija',
  blocks: [
    {
      type: 'p',
      text: 'Mašina za analizu Loginua (čitača logova paketa) čita izlaz programa i datoteke logova radnog prostora: svaki događaj ima vreme, nivo, kategoriju (`SourceContext` ili kategoriju `ILogger`-a), poruku, svojstva i izuzetak.',
    },
    {
      type: 'list',
      items: [
        'Formati koji se sami prepoznaju: konzola Microsoft.Extensions.Logging (jednostavna, systemd i JSON, sa opsezima `IncludeScopes`), Serilog (konzola, tekstualna datoteka i kompaktni JSON `.clef`), NLog, log4net, pino i winston, bilo koji JSON redovi. Lista **Format** nameće drugi.',
        'Format se prepoznaje i kada mu prethodi nekoliko redova („Building…” iz `dotnet run`).',
      ],
    },
    { type: 'h', text: 'Strukturirani prikaz izlaza' },
    {
      type: 'steps',
      items: [
        'U panelu [Izlaz](#tasks), **Strukturirani prikaz** pretvara izabrani kanal (zadatak, izgradnja, program koji se otklanja) u tabelu događaja. Izbor se pamti za zadatak: njegovo sledeće izvršavanje se prikazuje isto.',
        'Konzola za otklanjanje grešaka ([Otklanjanje grešaka](#debug)) ima karticu **Izlaz programa**: ista tabela za program koji se otklanja.',
        'Klik na događaj (ili **Enter**, **Razmak**, **→**) ga otvara: cela poruka, izuzetak, svojstva. **←** ga zatvara, **↑ ↓**, **Page Up** i **Page Down** pomeraju, taster Meni ili **Shift+F10** otvara njegove radnje.',
      ],
    },
    { type: 'h', text: 'Filteri' },
    {
      type: 'list',
      items: [
        '**Nivoi** (TRACE do FATAL) se skrivaju i prikazuju klikom; svaki pokazuje broj događaja. Događaj bez nivoa se računa kao INFO.',
        '**Kategorija**: prefiks (`Microsoft.AspNetCore` zadržava i podkategorije), sa kategorijama loga kao predlozima.',
        '**Pretraga** obuhvata poruku, izuzetak i sva svojstva; pogoci su istaknuti.',
        '**Samo ovaj zahtev** (oznaka desno od događaja, ili njegove radnje) zadržava samo događaje istog zahteva, prema njegovom `TraceId`, `RequestId` ili `CorrelationId`.',
      ],
    },
    { type: 'h', text: 'Izuzeci i izvor' },
    {
      type: 'p',
      text: 'Okviri vaših datoteka su veze: klik otvara datoteku na tom redu. Okviri frejmvorka (`System.`, `Microsoft.`, `node:internal`, `node_modules`…) su skupljeni; klik ih otvara. Putanja koju je zapisala druga mašina (`/src/…` iz Docker slike) pronalazi se u radnom prostoru prema kraju putanje.',
    },
    { type: 'h', text: 'Datoteke logova' },
    {
      type: 'list',
      items: [
        'Datoteke `.log`, `.clef` i `.ndjson` otvaraju se u čitaču logova; **Tekst**, gore desno, prikazuje ih u uređivaču (izbor se pamti po datoteci).',
        'Datoteka se prati uživo: dodati redovi se odmah prikazuju, a ispražnjena ili zamenjena datoteka (rotacija) čita se ponovo. **Prati kraj** nastavlja automatsko pomeranje.',
        'Kada je Loginu instaliran, **Otvori u Loginu** ga pokreće, za spajanja, statistike i tragove Loginua. Loginu još ne čita datoteku zadatu pri pokretanju: njena putanja se kopira u ostavu.',
      ],
    },
    {
      type: 'tip',
      text: 'Milioni redova ostaju tečni: mašina čuva događaje i filtrira ih, tabela traži samo vidljive redove.',
    },
  ],
};
