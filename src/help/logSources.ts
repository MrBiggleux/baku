// Help topic of the log sources (issue #60): the Logs panel (files, folders, network streams,
// offsets), network reception (Settings › Logs), the Trace view, Loginu's .NET companion and the
// live refresh, in the three languages (same blocks, checked by help.test.ts), used by fr.ts,
// en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Sources de logs et traces',
  summary:
    'Fichiers, dossiers et logs reçus par le réseau (Seq, log4net, syslog, OpenTelemetry) fusionnés par heure, suivis en direct, et la trace d’une requête.',
  keywords:
    'sources logs dossier flux réseau réception seq serilog http udp log4net nlog syslog otlp opentelemetry trace span cascade décalage horloge fusion suivi direct profileur sql ef entity framework compagnon loginu-dotnet',
  blocks: [
    {
      type: 'p',
      text: 'Le panneau **Logs** montre plusieurs sources dans une même vue, fusionnées dans l’ordre de leurs heures : des fichiers, des dossiers suivis et les flux reçus par le réseau. Il reprend les sources de Loginu, le lecteur de logs de la suite.',
    },
    { type: 'h', text: 'Ouvrir des sources' },
    {
      type: 'steps',
      items: [
        'Ouvrez le panneau **Logs** (menu des panneaux), puis un dossier (`logs` par défaut) ou un fichier, relatif à la racine ou absolu. Dans le lecteur d’un fichier de log de l’éditeur, le bouton **Ouvrir dans le panneau Logs** l’y ajoute.',
        'Le volet **Sources** ajoute un fichier, un dossier (motifs de noms comme `*.log;*.txt`, sous-dossiers compris ou non) ou un flux reçu. Les nouveaux fichiers d’un dossier sont lus d’eux-mêmes (rotation, nouveau jour).',
        'Chaque source a son **décalage d’horloge** en minutes : il s’ajoute à ses heures, pour aligner deux machines dont les horloges diffèrent.',
      ],
    },
    { type: 'h', text: 'Réception par le réseau' },
    {
      type: 'list',
      items: [
        '**Réglages › Logs** active la réception. Rien n’écoute tant qu’elle est désactivée, et seule la boucle locale est ouverte sauf si **Accepter les autres machines** est coché.',
        '**HTTP** (5341) : `POST /ingest` et `/api/events/raw`, l’API de Seq : `Serilog.Sinks.Seq` y envoie sans autre réglage.',
        '**UDP** (7071) : log4j XML de l’`UdpAppender` de log4net ou de NLog. **Syslog** (5514) : RFC 5424 et 3164, en UDP et en TCP sur le même port.',
        '**OpenTelemetry** (4318) : `POST /v1/logs` et `/v1/traces`, en protobuf ou en JSON, un flux par service (`otel-<service>`).',
        'Chaque émetteur devient un flux, gardé en mémoire jusqu’à la taille réglée (sa moitié la plus ancienne est ensuite oubliée).',
      ],
    },
    {
      type: 'code',
      title: 'Program.cs',
      code: 'Log.Logger = new LoggerConfiguration()\n    .WriteTo.Seq("http://localhost:5341")\n    .CreateLogger();',
    },
    { type: 'h', text: 'Trace d’une requête' },
    {
      type: 'p',
      text: '**Voir la trace** (dans le détail d’un évènement ou ses actions) ouvre la cascade de sa trace : les spans OpenTelemetry de toutes les sources sur une même ligne de temps (HTTP, SQL, RPC, messages), les erreurs et le chemin critique marqués, et les logs de la trace à leur instant. Un clic sur un span ou un log le sélectionne dans le tableau ; **Seulement cette trace** filtre le tableau.',
    },
    { type: 'h', text: 'Compagnon .NET de Loginu' },
    {
      type: 'list',
      items: [
        '**Profiler un processus .NET** s’attache à un processus en cours (EventPipe) : ses piles d’appels échantillonnées arrivent comme un flux.',
        '**Lancer avec capture SQL** démarre une application .NET avec le startup hook de Loginu : ses requêtes EF Core et EF6 arrivent comme un flux, sans modifier son code.',
        'Le compagnon (`loginu-dotnet`) est celui de Loginu installé, ou `loginu-dotnet` du `PATH`, ou le chemin réglé dans **Réglages › Logs** ; il envoie par la réception HTTP, qui doit être active.',
      ],
    },
    { type: 'h', text: 'En direct' },
    {
      type: 'list',
      items: [
        'Toutes les vues de logs se mettent à jour en direct, par lots : la sortie (texte et vue structurée), la console de débogage, les fichiers, les dossiers et les flux.',
        'Le bouton **Suivre la fin** garde la fin à l’écran ; remonter l’arrête. La sélection, les évènements dépliés et la ligne en haut de l’écran restent sur leur évènement quand d’autres arrivent avant lui.',
      ],
    },
    {
      type: 'tip',
      text: 'Les ports inférieurs à 1024 (le 514 de syslog) demandent des droits d’administrateur sous Linux et macOS : le 5514 est proposé.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Log sources and traces',
  summary:
    'Files, folders and logs received by the network (Seq, log4net, syslog, OpenTelemetry) merged by time, followed live, and the trace of a request.',
  keywords:
    'sources logs folder stream network reception seq serilog http udp log4net nlog syslog otlp opentelemetry trace span waterfall offset clock merge follow live profiler sql ef entity framework companion loginu-dotnet',
  blocks: [
    {
      type: 'p',
      text: 'The **Logs** panel shows several sources in one view, merged in the order of their times: files, followed folders and the streams received by the network. It brings the sources of Loginu, the log viewer of the suite.',
    },
    { type: 'h', text: 'Opening sources' },
    {
      type: 'steps',
      items: [
        'Open the **Logs** panel (panels menu), then a folder (`logs` by default) or a file, relative to the root or absolute. In the viewer of a log file of the editor, **Open in the Logs panel** adds it there.',
        'The **Sources** pane adds a file, a folder (name patterns such as `*.log;*.txt`, sub-folders or not) or a received stream. New files of a folder are read by themselves (rotation, a new day).',
        'Each source has its **clock offset** in minutes: it is added to its times, to line up two machines whose clocks differ.',
      ],
    },
    { type: 'h', text: 'Network reception' },
    {
      type: 'list',
      items: [
        '**Settings › Logs** turns reception on. Nothing listens while it is off, and only the loopback is open unless **Accept other machines** is on.',
        '**HTTP** (5341): `POST /ingest` and `/api/events/raw`, the API of Seq: `Serilog.Sinks.Seq` sends there without other settings.',
        '**UDP** (7071): log4j XML of log4net’s `UdpAppender` or of NLog. **Syslog** (5514): RFC 5424 and 3164, over UDP and TCP on the same port.',
        '**OpenTelemetry** (4318): `POST /v1/logs` and `/v1/traces`, protobuf or JSON, one stream per service (`otel-<service>`).',
        'Each sender becomes a stream, kept in memory up to the size set (its oldest half is then dropped).',
      ],
    },
    {
      type: 'code',
      title: 'Program.cs',
      code: 'Log.Logger = new LoggerConfiguration()\n    .WriteTo.Seq("http://localhost:5341")\n    .CreateLogger();',
    },
    { type: 'h', text: 'Trace of a request' },
    {
      type: 'p',
      text: '**Show the trace** (in the details of an event or its actions) opens the waterfall of its trace: the OpenTelemetry spans of every source on one timeline (HTTP, SQL, RPC, messaging), errors and the critical path marked, and the logs of the trace at their time. A click on a span or a log selects it in the table; **Only this trace** filters the table.',
    },
    { type: 'h', text: 'Loginu’s .NET companion' },
    {
      type: 'list',
      items: [
        '**Profile a .NET process** attaches to a running process (EventPipe): its sampled call stacks arrive as a stream.',
        '**Run with SQL capture** starts a .NET application with Loginu’s startup hook: its EF Core and EF6 queries arrive as a stream, without changing its code.',
        'The companion (`loginu-dotnet`) is the one of an installed Loginu, or `loginu-dotnet` on `PATH`, or the path set in **Settings › Logs**; it sends through the HTTP reception, which must be on.',
      ],
    },
    { type: 'h', text: 'Live' },
    {
      type: 'list',
      items: [
        'Every log view updates live, in batches: the Output (text and structured view), the debug console, files, folders and streams.',
        'The **Follow the end** button keeps the end on screen; scrolling up stops it. The selection, the expanded events and the row at the top of the screen stay on their event when others arrive before it.',
      ],
    },
    {
      type: 'tip',
      text: 'Ports below 1024 (syslog’s 514) need administrator rights on Linux and macOS: 5514 is proposed.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Izvori logova i tragovi',
  summary:
    'Datoteke, fascikle i logovi primljeni preko mreže (Seq, log4net, syslog, OpenTelemetry) spojeni po vremenu, praćeni uživo, i trag jednog zahteva.',
  keywords:
    'izvori logovi fascikla tok mreža prijem seq serilog http udp log4net nlog syslog otlp opentelemetry trag span kaskada pomak sat spajanje praćenje uživo profiler sql ef entity framework pratilac loginu-dotnet',
  blocks: [
    {
      type: 'p',
      text: 'Panel **Logovi** prikazuje više izvora u jednom prikazu, spojenih po redosledu njihovih vremena: datoteke, praćene fascikle i tokove primljene preko mreže. Donosi izvore iz Loginua, čitača logova iz kolekcije.',
    },
    { type: 'h', text: 'Otvaranje izvora' },
    {
      type: 'steps',
      items: [
        'Otvorite panel **Logovi** (meni panela), zatim fasciklu (podrazumevano `logs`) ili datoteku, relativnu u odnosu na koren ili apsolutnu. U čitaču log datoteke u uređivaču, **Otvori u panelu Logovi** je dodaje tamo.',
        'Okno **Izvori** dodaje datoteku, fasciklu (obrasci naziva kao `*.log;*.txt`, sa podfasciklama ili bez njih) ili primljeni tok. Nove datoteke fascikle se čitaju same (rotacija, novi dan).',
        'Svaki izvor ima svoj **pomak sata** u minutima: dodaje se njegovim vremenima, da bi se poravnale dve mašine čiji se satovi razlikuju.',
      ],
    },
    { type: 'h', text: 'Prijem preko mreže' },
    {
      type: 'list',
      items: [
        '**Podešavanja › Logovi** uključuje prijem. Ništa ne sluša dok je isključen, a otvorena je samo lokalna petlja osim ako je uključeno **Prihvati druge mašine**.',
        '**HTTP** (5341): `POST /ingest` i `/api/events/raw`, API sistema Seq: `Serilog.Sinks.Seq` šalje tamo bez drugih podešavanja.',
        '**UDP** (7071): log4j XML iz log4net `UdpAppender` ili iz NLog-a. **Syslog** (5514): RFC 5424 i 3164, preko UDP-a i TCP-a na istom portu.',
        '**OpenTelemetry** (4318): `POST /v1/logs` i `/v1/traces`, protobuf ili JSON, jedan tok po servisu (`otel-<service>`).',
        'Svaki pošiljalac postaje tok, čuva se u memoriji do podešene veličine (zatim se njegova starija polovina odbacuje).',
      ],
    },
    {
      type: 'code',
      title: 'Program.cs',
      code: 'Log.Logger = new LoggerConfiguration()\n    .WriteTo.Seq("http://localhost:5341")\n    .CreateLogger();',
    },
    { type: 'h', text: 'Trag jednog zahteva' },
    {
      type: 'p',
      text: '**Prikaži trag** (u detaljima događaja ili njegovim radnjama) otvara kaskadu njegovog traga: OpenTelemetry spanove svih izvora na istoj vremenskoj liniji (HTTP, SQL, RPC, poruke), označene greške i kritičnu putanju, i logove traga u njihovom trenutku. Klik na span ili log ga bira u tabeli; **Samo ovaj trag** filtrira tabelu.',
    },
    { type: 'h', text: 'Loginuov .NET pratilac' },
    {
      type: 'list',
      items: [
        '**Profiliši .NET proces** se kači na pokrenut proces (EventPipe): njegovi uzorkovani stekovi poziva stižu kao tok.',
        '**Pokreni sa snimanjem SQL-a** pokreće .NET aplikaciju sa Loginuovim startup hookom: njeni EF Core i EF6 upiti stižu kao tok, bez izmene njenog koda.',
        'Pratilac (`loginu-dotnet`) je onaj iz instaliranog Loginua, ili `loginu-dotnet` iz `PATH`-a, ili putanja podešena u **Podešavanja › Logovi**; šalje preko HTTP prijema, koji mora biti uključen.',
      ],
    },
    { type: 'h', text: 'Uživo' },
    {
      type: 'list',
      items: [
        'Svi prikazi logova se osvežavaju uživo, u paketima: izlaz (tekst i strukturirani prikaz), konzola debagovanja, datoteke, fascikle i tokovi.',
        'Dugme **Prati kraj** drži kraj na ekranu; pomeranje nagore ga zaustavlja. Izbor, rašireni događaji i red na vrhu ekrana ostaju na svom događaju kada drugi stignu pre njega.',
      ],
    },
    {
      type: 'tip',
      text: 'Portovi ispod 1024 (syslogov 514) traže administratorska prava na Linuxu i macOS-u: predlaže se 5514.',
    },
  ],
};
