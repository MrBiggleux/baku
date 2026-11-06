// Help topic "Coming from another IDE": importing the settings and shortcuts of VS Code, Rider
// or Visual Studio, and VS Code's launch configurations and tasks of a workspace. In the three
// languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Venir d’un autre IDE',
  summary:
    'Reprendre les réglages et raccourcis de VS Code, Rider ou Visual Studio, et les configurations de lancement et tâches de VS Code.',
  keywords:
    'migration importer import vs code vscode vscodium rider jetbrains visual studio vssettings settings.json keybindings.json keymap raccourcis police indentation launch.json tasks.json configurations de lancement tâches coreclr débogage',
  blocks: [
    {
      type: 'p',
      text: '**Importer les réglages** lit les réglages des IDE installés sur la machine — VS Code (et VSCodium, Insiders), Rider, Visual Studio — et montre, ligne par ligne, ce qui changerait dans Baku. Décochez ce que vous voulez garder, puis **Importer**. L’autre IDE n’est jamais modifié.',
    },
    {
      type: 'list',
      items: [
        'Au premier démarrage, sur la page d’accueil, à côté du choix des raccourcis.',
        '**Réglages › Général** ou **Réglages › Raccourcis clavier** ({key:settings}).',
        'La commande **Importer les réglages de VS Code, Rider ou Visual Studio…** de la palette ({key:commandPalette}).',
      ],
    },
    { type: 'h', text: 'Ce qui est repris' },
    {
      type: 'table',
      head: ['IDE', 'Réglages'],
      rows: [
        [
          'VS Code',
          'Thème (par nom), zoom, police et taille du code, espaces, guides, règles, minimap, indentation générale et par langage (`"[csharp]"`), mise en forme à l’enregistrement, imbrication des fichiers, blame ; `keybindings.json` (raccourcis ajoutés ou retirés).',
        ],
        [
          'Rider',
          'Keymap actif (Visual Studio, ReSharper, VS Code ou celui de Rider) et keymap personnalisé, police et taille de l’éditeur, thème sombre ou clair, espaces visibles.',
        ],
        [
          'Visual Studio',
          'Raccourcis personnalisés (sur le keymap Visual Studio de Baku), police et taille de l’éditeur de texte, tabulations de tous les langages et de chacun (`.vssettings`).',
        ],
      ],
    },
    {
      type: 'p',
      text: 'Un réglage sans équivalent dans Baku (extension, police ou thème absents) est listé sous **réglages sans équivalent** et laissé de côté. Tout se règle ensuite dans les [réglages](#appearance).',
    },
    {
      type: 'tip',
      text: '**Choisir un fichier…** importe un fichier précis : `settings.json` ou `keybindings.json` d’une autre machine, un `.vssettings` exporté par Outils › Importation et exportation de paramètres, un keymap `.xml` de Rider.',
    },
    { type: 'h', text: 'Configurations et tâches de VS Code' },
    {
      type: 'p',
      text: 'Quand un espace de travail a un `.vscode/launch.json` ou un `.vscode/tasks.json` et que Baku n’a encore ni configuration ni tâche, une notification propose de les **importer** dans `.baku/launch.json` et `.baku/tasks.json`. Le dossier `.vscode/` reste tel quel pour les collègues sous VS Code.',
    },
    {
      type: 'list',
      items: [
        '**coreclr** : le projet de la solution qui produit la DLL (même nom, ou dossier qui la contient), son profil `launchSettingsProfile`, ses arguments et variables ; **dotnet** (C# Dev Kit) : son `projectPath`. Baku génère le projet avant de le lancer, sans `preLaunchTask`.',
        '**node**, **chrome**, **msedge** (et `pwa-*`) : programme, script npm (`npm run …`), attachement à un port, URL et `webRoot`.',
        'Les **configurations composées** gardent celles de leurs membres qui ont pu être importées.',
        '**Tâches** `shell` et `process` : commande, arguments, dossier, variables ; `$msCompile` et `$tsc` choisissent la lecture de la sortie. Les tâches `npm` sont déjà dans le panneau [Tâches](#tasks).',
        '`${workspaceFolder}` devient la racine ; une entrée qui utilise une autre variable (`${file}`, `${input:…}`) est laissée de côté, et la notification dit pourquoi.',
      ],
    },
    {
      type: 'p',
      text: 'À tout moment : **Importer depuis VS Code** dans l’éditeur des configurations de lancement (les entrées s’ajoutent au brouillon, à enregistrer) et dans la barre du panneau Tâches, ou la commande **Importer les configurations et tâches de VS Code**. Une entrée du même nom déjà présente dans Baku n’est pas remplacée.',
    },
    { type: 'h', text: 'Ouvrir depuis le système' },
    {
      type: 'p',
      text: 'Baku ouvre ce qu’on lui passe en ligne de commande : `baku .` ouvre le dossier courant, `baku Shop.sln` une solution, `baku src/Program.cs` le dossier du fichier puis le fichier. L’installateur associe les `.sln` et `.slnx` à Baku (Windows, macOS) : un double-clic les ouvre dans un nouvel onglet principal, dans la fenêtre déjà ouverte.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Coming from another IDE',
  summary:
    'Take over the settings and shortcuts of VS Code, Rider or Visual Studio, and VS Code’s launch configurations and tasks.',
  keywords:
    'migration import vs code vscode vscodium rider jetbrains visual studio vssettings settings.json keybindings.json keymap shortcuts font indentation launch.json tasks.json launch configurations tasks coreclr debugging',
  blocks: [
    {
      type: 'p',
      text: '**Import settings** reads the settings of the IDEs installed on the machine — VS Code (and VSCodium, Insiders), Rider, Visual Studio — and shows, line by line, what would change in Baku. Uncheck what you want to keep, then **Import**. The other IDE is never changed.',
    },
    {
      type: 'list',
      items: [
        'At the first start, on the start page, next to the choice of the shortcuts.',
        '**Settings › General** or **Settings › Keymap** ({key:settings}).',
        'The **Import settings from VS Code, Rider or Visual Studio…** command of the palette ({key:commandPalette}).',
      ],
    },
    { type: 'h', text: 'What is taken over' },
    {
      type: 'table',
      head: ['IDE', 'Settings'],
      rows: [
        [
          'VS Code',
          'Theme (by name), zoom, code font and size, whitespace, guides, rulers, minimap, indentation overall and per language (`"[csharp]"`), format on save, file nesting, blame; `keybindings.json` (shortcuts added or removed).',
        ],
        [
          'Rider',
          'Active keymap (Visual Studio, ReSharper, VS Code or Rider’s own) and custom keymap, editor font and size, dark or light theme, visible whitespace.',
        ],
        [
          'Visual Studio',
          'Custom shortcuts (over Baku’s Visual Studio keymap), text editor font and size, tabs of all languages and of each one (`.vssettings`).',
        ],
      ],
    },
    {
      type: 'p',
      text: 'A setting with no counterpart in Baku (an extension, a font or theme it does not have) is listed under **settings with no counterpart** and left aside. Everything can then be changed in the [settings](#appearance).',
    },
    {
      type: 'tip',
      text: '**Choose a file…** imports a given file: `settings.json` or `keybindings.json` from another machine, a `.vssettings` exported with Tools › Import and Export Settings, a Rider keymap `.xml`.',
    },
    { type: 'h', text: 'VS Code configurations and tasks' },
    {
      type: 'p',
      text: 'When a workspace has a `.vscode/launch.json` or a `.vscode/tasks.json` and Baku has neither configurations nor tasks yet, a notification offers to **import** them into `.baku/launch.json` and `.baku/tasks.json`. The `.vscode/` folder stays as it is for the colleagues on VS Code.',
    },
    {
      type: 'list',
      items: [
        '**coreclr**: the project of the solution that builds the DLL (same name, or the folder holding it), its `launchSettingsProfile`, arguments and variables; **dotnet** (C# Dev Kit): its `projectPath`. Baku builds the project before launching it, without `preLaunchTask`.',
        '**node**, **chrome**, **msedge** (and `pwa-*`): program, npm script (`npm run …`), attach to a port, URL and `webRoot`.',
        '**Compound configurations** keep those of their members that could be imported.',
        '`shell` and `process` **tasks**: command, arguments, folder, variables; `$msCompile` and `$tsc` choose how the output is read. `npm` tasks are already in the [Tasks](#tasks) panel.',
        '`${workspaceFolder}` becomes the root; an entry using another variable (`${file}`, `${input:…}`) is left out, and the notification says why.',
      ],
    },
    {
      type: 'p',
      text: 'At any time: **Import from VS Code** in the launch configurations editor (the entries are added to the draft, to be saved) and in the bar of the Tasks panel, or the **Import the VS Code configurations and tasks** command. An entry of the same name already in Baku is not replaced.',
    },
    { type: 'h', text: 'Opening from the system' },
    {
      type: 'p',
      text: 'Baku opens what its command line names: `baku .` opens the current folder, `baku Shop.sln` a solution, `baku src/Program.cs` the file’s folder, then the file. The installer associates `.sln` and `.slnx` files with Baku (Windows, macOS): a double-click opens them in a new main tab of the window already open.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Prelazak iz drugog IDE-a',
  summary:
    'Preuzmite podešavanja i prečice iz VS Code-a, Rider-a ili Visual Studio-a, kao i konfiguracije pokretanja i zadatke iz VS Code-a.',
  keywords:
    'migracija uvoz uvezi vs code vscode vscodium rider jetbrains visual studio vssettings settings.json keybindings.json keymap prečice font uvlačenje launch.json tasks.json konfiguracije pokretanja zadaci coreclr debagovanje',
  blocks: [
    {
      type: 'p',
      text: '**Uvoz podešavanja** čita podešavanja IDE-ova instaliranih na računaru — VS Code (i VSCodium, Insiders), Rider, Visual Studio — i prikazuje, red po red, šta bi se promenilo u Baku-u. Isključite ono što želite da zadržite, pa **Uvezi**. Drugi IDE se nikad ne menja.',
    },
    {
      type: 'list',
      items: [
        'Pri prvom pokretanju, na početnoj strani, pored izbora prečica.',
        '**Podešavanja › Opšte** ili **Podešavanja › Prečice tastature** ({key:settings}).',
        'Komanda **Uvezi podešavanja iz VS Code-a, Rider-a ili Visual Studio-a…** u paleti ({key:commandPalette}).',
      ],
    },
    { type: 'h', text: 'Šta se preuzima' },
    {
      type: 'table',
      head: ['IDE', 'Podešavanja'],
      rows: [
        [
          'VS Code',
          'Tema (po imenu), uvećanje, font i veličina koda, razmaci, vodiči, lenjiri, mini-mapa, uvlačenje opšte i po jeziku (`"[csharp]"`), formatiranje pri čuvanju, ugnežđavanje datoteka, blame; `keybindings.json` (dodate ili uklonjene prečice).',
        ],
        [
          'Rider',
          'Aktivni keymap (Visual Studio, ReSharper, VS Code ili Rider-ov) i prilagođeni keymap, font i veličina editora, tamna ili svetla tema, vidljivi razmaci.',
        ],
        [
          'Visual Studio',
          'Prilagođene prečice (preko Baku-ovog Visual Studio keymap-a), font i veličina tekstualnog editora, tabulatori svih jezika i svakog posebno (`.vssettings`).',
        ],
      ],
    },
    {
      type: 'p',
      text: 'Podešavanje bez ekvivalenta u Baku-u (ekstenzija, font ili tema koje nema) navodi se pod **podešavanja bez ekvivalenta** i ostavlja po strani. Sve se zatim može promeniti u [podešavanjima](#appearance).',
    },
    {
      type: 'tip',
      text: '**Izaberi datoteku…** uvozi određenu datoteku: `settings.json` ili `keybindings.json` sa drugog računara, `.vssettings` izvezen preko Tools › Import and Export Settings, Rider-ov keymap `.xml`.',
    },
    { type: 'h', text: 'Konfiguracije i zadaci iz VS Code-a' },
    {
      type: 'p',
      text: 'Kada radni prostor ima `.vscode/launch.json` ili `.vscode/tasks.json`, a Baku još nema ni konfiguracije ni zadatke, obaveštenje nudi da ih **uvezete** u `.baku/launch.json` i `.baku/tasks.json`. Folder `.vscode/` ostaje kakav jeste za kolege koje koriste VS Code.',
    },
    {
      type: 'list',
      items: [
        '**coreclr**: projekat rešenja koji pravi DLL (isto ime, ili folder koji ga sadrži), njegov `launchSettingsProfile`, argumenti i promenljive; **dotnet** (C# Dev Kit): njegov `projectPath`. Baku gradi projekat pre pokretanja, bez `preLaunchTask`.',
        '**node**, **chrome**, **msedge** (i `pwa-*`): program, npm skripta (`npm run …`), povezivanje na port, URL i `webRoot`.',
        '**Složene konfiguracije** zadržavaju one članove koji su mogli da se uvezu.',
        '**Zadaci** `shell` i `process`: komanda, argumenti, folder, promenljive; `$msCompile` i `$tsc` biraju način čitanja izlaza. `npm` zadaci su već u panelu [Zadaci](#tasks).',
        '`${workspaceFolder}` postaje koren; stavka koja koristi drugu promenljivu (`${file}`, `${input:…}`) se izostavlja, a obaveštenje kaže zašto.',
      ],
    },
    {
      type: 'p',
      text: 'U svakom trenutku: **Uvezi iz VS Code-a** u editoru konfiguracija pokretanja (stavke se dodaju u nacrt, koji treba sačuvati) i na traci panela Zadaci, ili komanda **Uvezi konfiguracije i zadatke iz VS Code-a**. Stavka istog imena koja već postoji u Baku-u se ne zamenjuje.',
    },
    { type: 'h', text: 'Otvaranje iz sistema' },
    {
      type: 'p',
      text: 'Baku otvara ono što mu se prosledi u komandnoj liniji: `baku .` otvara trenutni folder, `baku Shop.sln` rešenje, `baku src/Program.cs` folder datoteke, pa samu datoteku. Instaler povezuje `.sln` i `.slnx` datoteke sa Baku-om (Windows, macOS): dvostruki klik ih otvara u novoj glavnoj kartici već otvorenog prozora.',
    },
  ],
};
