// Help topic "Profiler" (ADR 0012): live counters, CPU flame graph, GC heap snapshots and their
// comparison, AI analysis. In the three languages (same blocks, checked by help.test.ts), used
// by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Profileur',
  summary:
    'Suivre un processus .NET en direct (compteurs), trouver où passe le temps processeur (graphe de flammes) et ce qui retient la mémoire (instantanés du tas), avec une analyse par l’IA.',
  keywords:
    'profileur profiler profilage profiling performance cpu processeur mémoire memory fuite leak gc ramasse-miettes tas heap instantané snapshot gcdump compteurs counters dotnet-counters dotnet-trace eventpipe graphe de flammes flame graph arbre d’appels call tree points chauds hotspots allocations ia analyse requêtes http sql ef core n+1 exceptions interceptées prefix',
  blocks: [
    {
      type: 'p',
      text: 'Ouvrez le panneau par **Profilage : ouvrir le profileur** ({key:commandPalette}) et choisissez un processus : toutes les applications .NET Core 3.0 ou plus récentes lancées sur la machine (débogage, exécution sans débogage, un terminal) apparaissent, sous Windows, macOS et Linux. **Lancer et profiler** (dans le panneau, ou « Profilage : lancer et profiler le projet de démarrage ») lance le projet de démarrage comme l’exécution sans débogage, puis suit son processus dès qu’il démarre.',
    },
    {
      type: 'p',
      text: 'Le sélecteur nomme chaque processus : votre application (« En débogage » pour celle de la session en cours), ou un outil qui tourne à côté : nœuds MSBuild gardés pour les générations suivantes, serveur de compilation Roslyn, serveurs de langage C# et Razor, hôtes de Baku, hôtes de tests. Chacun montre sa mémoire et son heure de démarrage, les applications de la plus récente à la plus ancienne. Les outils sont masqués par défaut (bouton clé pour les afficher). Sous la barre, la ligne de commande du processus suivi ; le bouton ■ l’arrête (une session de débogage est terminée, un autre processus après confirmation).',
    },
    {
      type: 'list',
      items: [
        '**Compteurs** : processeur, mémoire du processus, tas managé, allocations, temps dans le GC, collections par génération, exceptions, pool de threads et contentions de verrous, rafraîchis chaque seconde sur cinq minutes. Un tas qui grossit régulièrement est signalé (**+N MB/min**). Sous **Métriques**, ajoutez des meters `System.Diagnostics.Metrics` (.NET 8 ou plus récent) : durée des requêtes HTTP par route et par code de retour (le 95e centile), connexions Kestrel, appels HttpClient, requêtes EF Core ; la liste est gardée d’une session à l’autre.',
        '**CPU** : **Enregistrer** pendant que l’application fait ce qui est lent, puis **Arrêter**. Pendant le débogage d’un programme Node ou d’une page (Chrome, Edge), **Profiler** la session enregistre son profil JavaScript, avec ses source maps. Le profil s’affiche en **graphe de flammes**, en **arbre d’appels** ou en **points chauds** (temps propre et total par méthode).',
        '**Mémoire** : **Prendre un instantané** du tas (comme dotnet-gcdump), utiliser l’application, puis en prendre un second. Les deux derniers sont comparés : les types qui grossissent viennent en tête, et les types de votre application sont désignés comme **suspects de fuite**. Un clic sur un instantané le choisit (un : ses types ; deux : leur comparaison).',
      ],
    },
    { type: 'h', text: 'Requêtes (ASP.NET Core)' },
    {
      type: 'p',
      text: 'La vue **Requêtes** montre chaque requête HTTP du processus suivi, en direct, avec ce qu’elle a fait, sans modifier l’application : ses commandes **SQL** (EF Core, SqlClient : texte, durée, erreurs), ses **appels HTTP** sortants, ses **exceptions** (y compris celles que le code intercepte, souvent invisibles) et ses **logs**, sur une chronologie.',
    },
    {
      type: 'list',
      items: [
        'Une même commande SQL répétée dans une requête est signalée ⚠ (**N+1** probable : une requête par élément d’une boucle) ; l’onglet SQL regroupe ses exécutions (×8, durée totale).',
        'Filtrez par méthode, chemin ou statut ; **Pause** fige la liste (le suivi continue), la corbeille la vide. Flèches haut et bas pour passer d’une requête à l’autre.',
        '**Analyser avec l’IA** envoie la requête (SQL, appels, exceptions, avertissements) à l’assistant, qui cherche le code de l’endpoint et propose les corrections.',
        'Les valeurs des paramètres SQL n’apparaissent pas (EF Core ne les donne qu’avec `EnableSensitiveDataLogging`). Les requêtes en cours au moment où le suivi démarre peuvent manquer.',
      ],
    },
    {
      type: 'p',
      text: '**.NET Framework** (IIS Express compris) : sans processus choisi, **Lancer avec suivi des requêtes** lance le projet de démarrage avec l’instrumentation automatique d’OpenTelemetry (licence Apache 2.0, environ 20 Mo téléchargés au premier usage, jamais installée sur la machine), comme Prefix lance l’application avec son profileur. Son SQL vient de n’importe quel fournisseur ADO.NET : SQL Server, Oracle, PostgreSQL, MySQL, SQLite, EF 6 ou non. Les exceptions interceptées par le code n’y apparaissent pas (seules celles enregistrées), ni les logs `ILogger` (log4net et NLog oui). Le suivi d’une application déjà lancée n’est pas possible : le profileur du CLR se charge au démarrage.',
    },
    { type: 'h', text: 'Analyse par l’IA' },
    {
      type: 'p',
      text: '**Analyser avec l’IA** envoie au [chat IA](#ai) un **résumé** (les points chauds et les piles les plus lourdes, ou la comparaison des instantanés et la tendance du tas), jamais le profil entier. L’assistant cherche dans l’espace de travail le code responsable (boucles qui allouent, caches sans éviction, gestionnaires d’événements jamais désabonnés…), explique la cause et propose la correction, que vous relisez avant de l’appliquer.',
    },
    {
      type: 'tip',
      text: 'Chaque instantané déclenche un GC complet dans le processus : évitez-le en production. Le profilage ne s’applique pas aux applications .NET Framework ni à un processus lancé avec `DOTNET_EnableDiagnostics=0` : la liste les montre grisés sous **Non pris en charge**, avec la raison (aussi un processus d’un autre utilisateur, dans un conteneur ou avec un autre `TMPDIR`), et le panneau explique quoi faire tant qu’aucun processus n’est choisi. La carte **GPU** apparaît quand le système la fournit : la charge du processus sous Windows, celle de toute la carte sous Linux (NVIDIA, AMD) et macOS.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Profiler',
  summary:
    'Follow a .NET process live (counters), find where processor time goes (flame graph) and what keeps memory (heap snapshots), with an analysis by the AI.',
  keywords:
    'profiler profiling performance cpu processor memory leak gc garbage collector heap snapshot gcdump counters dotnet-counters dotnet-trace eventpipe flame graph call tree hotspots allocations ai analysis requests http sql ef core n+1 caught exceptions prefix',
  blocks: [
    {
      type: 'p',
      text: 'Open the panel with **Profiling: open the profiler** ({key:commandPalette}) and choose a process: every .NET Core 3.0 or newer application running on the machine (debugging, run without debugging, a terminal) is listed, on Windows, macOS and Linux. **Run and profile** (in the panel, or “Profiling: run and profile the startup project”) runs the startup project as running without debugging does, then follows its process as soon as it starts.',
    },
    {
      type: 'p',
      text: 'The picker names each process: your application (“Being debugged” for the one of the current session), or a tool running next to it: MSBuild nodes kept for the next builds, the Roslyn compiler server, the C# and Razor language servers, Baku’s hosts, test hosts. Each shows its memory and start time, applications newest first. Tools are hidden by default (wrench button to show them). Under the toolbar, the command line of the process followed; the ■ button stops it (a debugging session is ended, another process after a confirmation).',
    },
    {
      type: 'list',
      items: [
        '**Counters**: processor, process memory, managed heap, allocations, time in GC, collections per generation, exceptions, thread pool and lock contentions, refreshed every second over five minutes. A heap that grows steadily is flagged (**+N MB/min**). Under **Metrics**, add `System.Diagnostics.Metrics` meters (.NET 8 or newer): HTTP request duration by route and status code (the 95th percentile), Kestrel connections, HttpClient calls, EF Core queries; the list is kept from one session to the next.',
        '**CPU**: **Record** while the application does what is slow, then **Stop**. While debugging a Node program or a page (Chrome, Edge), **Profile** the session records its JavaScript profile, with its source maps. The profile is shown as a **flame graph**, a **call tree** or **hot spots** (self and total time per method).',
        '**Memory**: **Take a snapshot** of the heap (like dotnet-gcdump), use the application, then take a second one. The last two are compared: the types that grow come first, and your application’s types are named as **leak suspects**. A click on a snapshot chooses it (one: its types; two: their comparison).',
      ],
    },
    { type: 'h', text: 'Requests (ASP.NET Core)' },
    {
      type: 'p',
      text: 'The **Requests** view shows each HTTP request of the process followed, live, with what it did, without changing the application: its **SQL** commands (EF Core, SqlClient: text, duration, errors), its outgoing **HTTP calls**, its **exceptions** (including those the code catches, often unseen) and its **logs**, on a timeline.',
    },
    {
      type: 'list',
      items: [
        'The same SQL command repeated in a request is flagged ⚠ (likely **N+1**: one query per item of a loop); the SQL tab groups its runs (×8, total time).',
        'Filter by method, path or status; **Pause** freezes the list (tracing goes on), the bin clears it. Up and down arrows move from one request to the next.',
        '**Analyse with AI** sends the request (SQL, calls, exceptions, warnings) to the assistant, which looks for the endpoint’s code and proposes fixes.',
        'SQL parameter values are not shown (EF Core gives them only with `EnableSensitiveDataLogging`). Requests running when tracing starts may be missing.',
      ],
    },
    {
      type: 'p',
      text: '**.NET Framework** (IIS Express included): with no process chosen, **Run with request tracing** starts the startup project with OpenTelemetry’s automatic instrumentation (Apache 2.0 licence, about 20 MB downloaded on first use, never installed on the machine), as Prefix starts the application with its profiler. Its SQL comes from any ADO.NET provider: SQL Server, Oracle, PostgreSQL, MySQL, SQLite, EF 6 or not. Exceptions the code catches do not show (only recorded ones), nor `ILogger` logs (log4net and NLog do). An application already running cannot be traced: the CLR profiler loads at start-up.',
    },
    { type: 'h', text: 'AI analysis' },
    {
      type: 'p',
      text: '**Analyse with AI** sends the [AI chat](#ai) a **summary** (the hot spots and the heaviest stacks, or the comparison of the snapshots and the heap’s trend), never the whole profile. The assistant searches the workspace for the code responsible (loops that allocate, caches without eviction, event handlers never unsubscribed…), explains the cause and proposes the fix, which you review before applying it.',
    },
    {
      type: 'tip',
      text: 'Each snapshot triggers a full GC in the process: avoid it in production. Profiling does not apply to .NET Framework applications nor to a process started with `DOTNET_EnableDiagnostics=0`: the list shows them greyed under **Not supported**, with the reason (also a process of another user, in a container or with another `TMPDIR`), and the panel explains what to do while no process is chosen. The **GPU** card appears when the system provides it: the process’s load on Windows, the whole card’s on Linux (NVIDIA, AMD) and macOS.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Profiler',
  summary:
    'Praćenje .NET procesa uživo (brojači), pronalaženje gde odlazi procesorsko vreme (graf plamena) i šta zadržava memoriju (snimci hipa), uz analizu veštačke inteligencije.',
  keywords:
    'profajler profiler profilisanje profiling performanse cpu procesor memorija curenje leak gc sakupljač smeća hip heap snimak snapshot gcdump brojači counters dotnet-counters dotnet-trace eventpipe graf plamena flame graph stablo poziva call tree vruće tačke hotspots alokacije ai analiza zahtevi http sql ef core n+1 uhvaćeni izuzeci prefix',
  blocks: [
    {
      type: 'p',
      text: 'Otvorite panel komandom **Profilisanje: otvori profiler** ({key:commandPalette}) i izaberite proces: sve .NET Core 3.0 ili novije aplikacije pokrenute na računaru (otklanjanje grešaka, pokretanje bez otklanjanja grešaka, terminal) su na listi, na Windowsu, macOS-u i Linuxu. **Pokreni i profiliši** (u panelu, ili „Profilisanje: pokreni i profiliši početni projekat”) pokreće početni projekat kao pokretanje bez otklanjanja grešaka, zatim prati njegov proces čim se pokrene.',
    },
    {
      type: 'p',
      text: 'Birač imenuje svaki proces: vašu aplikaciju („U debagovanju” za onu iz trenutne sesije), ili alat koji radi pored nje: MSBuild čvorove zadržane za sledeća prevođenja, Roslyn server za kompajliranje, C# i Razor jezičke servere, Baku hostove, hostove testova. Svaki prikazuje svoju memoriju i vreme pokretanja, aplikacije od najnovije. Alati su podrazumevano skriveni (dugme ključ ih prikazuje). Ispod trake, komandna linija praćenog procesa; dugme ■ ga zaustavlja (sesija debagovanja se završava, drugi proces posle potvrde).',
    },
    {
      type: 'list',
      items: [
        '**Brojači**: procesor, memorija procesa, upravljani hip, alokacije, vreme u GC-u, sakupljanja po generaciji, izuzeci, skup niti i zaključavanja, osvežavani svake sekunde tokom pet minuta. Hip koji stalno raste je označen (**+N MB/min**). Pod **Metrike** dodajte `System.Diagnostics.Metrics` metere (.NET 8 ili noviji): trajanje HTTP zahteva po ruti i statusnom kodu (95. percentil), Kestrel veze, HttpClient pozive, EF Core upite; lista se čuva od jedne sesije do druge.',
        '**CPU**: **Snimaj** dok aplikacija radi ono što je sporo, zatim **Zaustavi**. Tokom debagovanja Node programa ili stranice (Chrome, Edge), **Profiliši** sesiju snima njen JavaScript profil, sa source mapama. Profil se prikazuje kao **graf plamena**, **stablo poziva** ili **vruće tačke** (sopstveno i ukupno vreme po metodi).',
        '**Memorija**: **Napravi snimak** hipa (kao dotnet-gcdump), koristite aplikaciju, pa napravite drugi. Poslednja dva se upoređuju: tipovi koji rastu su prvi, a tipovi vaše aplikacije su označeni kao **sumnjivi na curenje**. Klik na snimak ga bira (jedan: njegovi tipovi; dva: njihovo poređenje).',
      ],
    },
    { type: 'h', text: 'Zahtevi (ASP.NET Core)' },
    {
      type: 'p',
      text: 'Prikaz **Zahtevi** pokazuje svaki HTTP zahtev praćenog procesa, uživo, sa onim što je uradio, bez menjanja aplikacije: njegove **SQL** komande (EF Core, SqlClient: tekst, trajanje, greške), odlazne **HTTP pozive**, **izuzetke** (i one koje kod uhvati, često nevidljive) i **logove**, na hronologiji.',
    },
    {
      type: 'list',
      items: [
        'Ista SQL komanda ponovljena u zahtevu je označena ⚠ (verovatno **N+1**: jedan upit po stavci petlje); kartica SQL grupiše njena izvršavanja (×8, ukupno trajanje).',
        'Filtrirajte po metodi, putanji ili statusu; **Pauza** zamrzava listu (praćenje se nastavlja), korpa je prazni. Strelice gore i dole prelaze sa zahteva na zahtev.',
        '**Analiziraj pomoću AI** šalje zahtev (SQL, pozive, izuzetke, upozorenja) asistentu, koji traži kod krajnje tačke i predlaže ispravke.',
        'Vrednosti SQL parametara se ne prikazuju (EF Core ih daje samo uz `EnableSensitiveDataLogging`). Zahtevi u toku kada praćenje počne mogu nedostajati.',
      ],
    },
    {
      type: 'p',
      text: '**.NET Framework** (uključujući IIS Express): bez izabranog procesa, **Pokreni sa praćenjem zahteva** pokreće početni projekat sa automatskom OpenTelemetry instrumentacijom (licenca Apache 2.0, oko 20 MB preuzeto pri prvoj upotrebi, nikada instalirano na računar), kao što Prefix pokreće aplikaciju sa svojim profilerom. Njen SQL dolazi od bilo kog ADO.NET dobavljača: SQL Server, Oracle, PostgreSQL, MySQL, SQLite, sa EF 6 ili bez. Izuzeci koje kod uhvati se ne prikazuju (samo zabeleženi), niti `ILogger` logovi (log4net i NLog da). Već pokrenuta aplikacija ne može da se prati: CLR profiler se učitava pri pokretanju.',
    },
    { type: 'h', text: 'Analiza veštačkom inteligencijom' },
    {
      type: 'p',
      text: '**Analiziraj uz AI** šalje [AI ćaskanju](#ai) **sažetak** (vruće tačke i najteže stekove, ili poređenje snimaka i trend hipa), nikada ceo profil. Asistent u radnom prostoru traži odgovorni kod (petlje koje alociraju, keševi bez izbacivanja, rukovaoci događajima koji se nikad ne odjavljuju…), objašnjava uzrok i predlaže ispravku, koju pregledate pre primene.',
    },
    {
      type: 'tip',
      text: 'Svaki snimak pokreće potpuni GC u procesu: izbegavajte ga u produkciji. Profilisanje ne važi za .NET Framework aplikacije niti za proces pokrenut sa `DOTNET_EnableDiagnostics=0`: lista ih prikazuje zasivljene pod **Nije podržano**, sa razlogom (takođe proces drugog korisnika, u kontejneru ili sa drugim `TMPDIR`), a panel objašnjava šta da uradite dok nijedan proces nije izabran. Kartica **GPU** se pojavljuje kada je sistem obezbeđuje: opterećenje procesa na Windowsu, cele kartice na Linuxu (NVIDIA, AMD) i macOS-u.',
    },
  ],
};
