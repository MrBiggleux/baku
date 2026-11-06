// Help topic ".NET Aspire": the Aspire panel (the AppHost's resources read from its code),
// running or debugging the AppHost, the dashboard and attaching the debugger to a service. In
// the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: '.NET Aspire',
  summary:
    'Voir les ressources d’un AppHost Aspire, lancer l’application, ouvrir son tableau de bord et déboguer un de ses services.',
  keywords:
    'aspire apphost distributedapplication addproject addredis addpostgres addsqlserver addnpmapp addcontainer withreference waitfor ressources tableau de bord dashboard jeton orchestration microservices conteneurs docker podman attacher débogueur processus',
  blocks: [
    {
      type: 'p',
      text: 'Le panneau **Aspire** (« Aspire : afficher le panneau » dans la palette, {key:commandPalette}) trouve les projets AppHost de la solution (SDK `Aspire.AppHost.Sdk`) et lit leur modèle dans `AppHost.cs` ou `Program.cs`, sans générer : chaque `builder.AddXxx("nom")` est une ressource, dans l’ordre où l’application les démarre.',
    },
    {
      type: 'list',
      items: [
        'Chaque ressource montre son type (projet .NET, application Node.js, conteneur, base de données, Redis, SQL Server…), ce qu’elle **référence** (`WithReference`) et ce qu’elle **attend** (`WaitFor`) ; une base de données est rangée sous son serveur.',
        'Des badges signalent les réplicas (`WithReplicas`), les conteneurs **persistants** et les points de terminaison **externes**.',
        'Cliquez sur un nom pour aller à sa ligne dans l’AppHost ; un projet .NET ouvre aussi son fichier projet.',
      ],
    },
    { type: 'h', text: 'Lancer l’application' },
    {
      type: 'list',
      items: [
        '**Exécuter** ({key:runWithoutDebugging}) ou **Déboguer** ({key:debugStart}) fait de l’AppHost le projet de démarrage, le génère et le lance.',
        'Dès que l’AppHost écrit l’adresse de son tableau de bord, une notification propose de l’ouvrir, déjà connecté (le jeton vient de la sortie) ; le bouton **Tableau de bord** du panneau fait de même.',
        'Pendant l’exécution, un point vert marque les projets dont le processus tourne, avec son PID, et le globe ouvre l’adresse de son profil de lancement.',
        'Sans Docker ni Podman, le panneau prévient que les conteneurs et les bases de données ne démarreront pas.',
      ],
    },
    { type: 'h', text: 'Déboguer un service' },
    {
      type: 'p',
      text: 'Exécutez l’AppHost sans débogage, puis cliquez sur l’insecte d’un projet : le débogueur s’attache à son processus, et les points d’arrêt de ce service s’arrêtent comme d’habitude. Une seule session de débogage à la fois : déboguer l’AppHost lui-même empêche d’attacher un service.',
    },
    {
      type: 'tip',
      text: 'Le modèle est lu dans le code, pas exécuté : une ressource ajoutée par une méthode à vous ou dans une boucle n’apparaît pas. **Relire** le met à jour après une modification de l’AppHost.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: '.NET Aspire',
  summary:
    'See the resources of an Aspire AppHost, start the application, open its dashboard and debug one of its services.',
  keywords:
    'aspire apphost distributedapplication addproject addredis addpostgres addsqlserver addnpmapp addcontainer withreference waitfor resources dashboard token orchestration microservices containers docker podman attach debugger process',
  blocks: [
    {
      type: 'p',
      text: 'The **Aspire** panel (“Aspire: show the panel” in the palette, {key:commandPalette}) finds the AppHost projects of the solution (SDK `Aspire.AppHost.Sdk`) and reads their model in `AppHost.cs` or `Program.cs`, without building: each `builder.AddXxx("name")` is a resource, in the order the application starts them.',
    },
    {
      type: 'list',
      items: [
        'Each resource shows its kind (.NET project, Node.js app, container, database, Redis, SQL Server…), what it **references** (`WithReference`) and what it **waits for** (`WaitFor`); a database sits under its server.',
        'Badges mark replicas (`WithReplicas`), **persistent** containers and **external** endpoints.',
        'Click a name to go to its line in the AppHost; a .NET project also opens its project file.',
      ],
    },
    { type: 'h', text: 'Starting the application' },
    {
      type: 'list',
      items: [
        '**Run** ({key:runWithoutDebugging}) or **Debug** ({key:debugStart}) makes the AppHost the startup project, builds it and starts it.',
        'As soon as the AppHost prints its dashboard’s address, a notification offers to open it, already signed in (the token comes from the output); the panel’s **Dashboard** button does the same.',
        'While it runs, a green dot marks the projects whose process is up, with its PID, and the globe opens the address of its launch profile.',
        'Without Docker or Podman, the panel warns that containers and databases will not start.',
      ],
    },
    { type: 'h', text: 'Debugging a service' },
    {
      type: 'p',
      text: 'Run the AppHost without debugging, then click a project’s bug: the debugger attaches to its process, and that service’s breakpoints stop as usual. One debugging session at a time: debugging the AppHost itself prevents attaching to a service.',
    },
    {
      type: 'tip',
      text: 'The model is read from the code, not run: a resource added by a method of yours or in a loop does not show. **Read again** updates it after a change of the AppHost.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: '.NET Aspire',
  summary:
    'Pregled resursa Aspire AppHost-a, pokretanje aplikacije, otvaranje kontrolne table i otklanjanje grešaka u jednom od servisa.',
  keywords:
    'aspire apphost distributedapplication addproject addredis addpostgres addsqlserver addnpmapp addcontainer withreference waitfor resursi kontrolna tabla dashboard token orkestracija mikroservisi kontejneri docker podman priključi debager proces',
  blocks: [
    {
      type: 'p',
      text: 'Panel **Aspire** („Aspire: prikaži panel” u paleti, {key:commandPalette}) pronalazi AppHost projekte rešenja (SDK `Aspire.AppHost.Sdk`) i čita njihov model u `AppHost.cs` ili `Program.cs`, bez build-a: svaki `builder.AddXxx("ime")` je resurs, redosledom kojim ih aplikacija pokreće.',
    },
    {
      type: 'list',
      items: [
        'Svaki resurs prikazuje svoju vrstu (.NET projekat, Node.js aplikacija, kontejner, baza podataka, Redis, SQL Server…), šta **referencira** (`WithReference`) i šta **čeka** (`WaitFor`); baza podataka je ispod svog servera.',
        'Oznake ističu replike (`WithReplicas`), **trajne** kontejnere i **spoljne** krajnje tačke.',
        'Kliknite na ime da odete na njegov red u AppHost-u; .NET projekat otvara i svoju datoteku projekta.',
      ],
    },
    { type: 'h', text: 'Pokretanje aplikacije' },
    {
      type: 'list',
      items: [
        '**Pokreni** ({key:runWithoutDebugging}) ili **Otklanjaj greške** ({key:debugStart}) čini AppHost projektom za pokretanje, pravi build i pokreće ga.',
        'Čim AppHost ispiše adresu kontrolne table, obaveštenje nudi da je otvorite, već prijavljeni (token dolazi iz izlaza); dugme **Kontrolna tabla** u panelu radi isto.',
        'Tokom rada, zelena tačka označava projekte čiji proces radi, sa PID-om, a globus otvara adresu iz profila pokretanja.',
        'Bez Docker-a ili Podman-a, panel upozorava da se kontejneri i baze podataka neće pokrenuti.',
      ],
    },
    { type: 'h', text: 'Otklanjanje grešaka u servisu' },
    {
      type: 'p',
      text: 'Pokrenite AppHost bez otklanjanja grešaka, pa kliknite na bubu projekta: debager se priključuje njegovom procesu, a tačke prekida tog servisa se zaustavljaju kao i obično. Jedna sesija otklanjanja grešaka u isto vreme: otklanjanje grešaka u samom AppHost-u sprečava priključivanje na servis.',
    },
    {
      type: 'tip',
      text: 'Model se čita iz koda, ne izvršava se: resurs dodat vašom metodom ili u petlji se ne prikazuje. **Ponovo pročitaj** ga ažurira posle izmene AppHost-a.',
    },
  ],
};
