// Help topic of the code coverage (issue #77, ADR 0014), in the three languages (same blocks,
// checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Couverture de code',
  summary:
    'Lancer des tests avec la couverture, voir les lignes couvertes dans l’éditeur et par fichier, celles modifiées sur la branche, et exporter.',
  keywords:
    'couverture coverage code lignes branches coverlet collector console mtp microsoft codecoverage cobertura opencover lcov istanbul vitest coverage-v8 istanbul jest gouttière diff branche modifiées export html rapport pourcentage',
  blocks: [
    {
      type: 'p',
      text: '**Lancer avec la couverture** exécute des tests en mesurant les lignes et les branches de votre code qu’ils exécutent : depuis le [panneau Tests](#tests) (bouton de la barre d’outils ou clic droit sur un projet, un groupe ou un test), la lentille **Couverture** au-dessus d’un test dans l’éditeur, le panneau **Couverture**, ou la palette ({key:commandPalette}) : *Lancer tous les tests avec la couverture*, *… du fichier courant*.',
    },
    { type: 'h', text: 'Le collecteur de chaque projet' },
    {
      type: 'p',
      text: 'Baku utilise ce que le projet a déjà, et n’ajoute jamais de paquet à votre projet :',
    },
    {
      type: 'table',
      head: ['Projet', 'Collecteur'],
      rows: [
        [
          'VSTest avec `coverlet.collector` (modèles xUnit et NUnit de `dotnet new`)',
          '`--collect "XPlat Code Coverage"`',
        ],
        [
          'VSTest sans coverlet (`Microsoft.NET.Test.Sdk` apporte Microsoft.CodeCoverage)',
          '`--collect "Code Coverage;Format=cobertura"`',
        ],
        ['Microsoft.Testing.Platform avec `coverlet.MTP`', '`--coverlet`'],
        [
          'Microsoft.Testing.Platform avec Microsoft.Testing.Extensions.CodeCoverage (MSTest.Sdk)',
          '`--coverage`, après une note sur ses conditions de licence, la première fois',
        ],
        [
          'Aucun des deux',
          '**coverlet.console** (MIT), téléchargé à la première utilisation (4,4 Mo, empreinte vérifiée) : il instrumente l’assembly de tests générée',
        ],
        [
          'Vitest avec `@vitest/coverage-v8` ou `@vitest/coverage-istanbul`',
          '`--coverage.enabled` ; sans l’un des deux, Baku dit quoi installer',
        ],
        ['Jest', '`--coverage`'],
      ],
    },
    {
      type: 'list',
      items: [
        'Les rapports (Cobertura, OpenCover, LCOV, Istanbul `coverage-final.json`) vont dans un dossier temporaire de Baku, jamais dans votre projet ; plusieurs projets de tests qui couvrent le même fichier sont réunis.',
        'Le code des projets de tests eux-mêmes n’est pas compté.',
        'La couverture et le [débogage](#debug) ne vont pas ensemble : un test se lance avec l’un ou l’autre.',
        'Karma, Playwright Test et les builders de tests d’Angular n’ont pas encore de couverture.',
      ],
    },
    { type: 'h', text: 'Le panneau Couverture' },
    {
      type: 'list',
      items: [
        'Chaque projet de tests, puis ses fichiers, avec le pourcentage de lignes et de branches couvertes et le nombre de lignes jamais exécutées (survolez ce nombre pour les voir). Un clic sur un en-tête de colonne trie, un second inverse ; le filtre garde les fichiers dont le chemin contient le texte.',
        '**Entrée** ou un double clic ouvre le fichier à sa première ligne jamais exécutée ; **←** et **→** replient et déplient un projet.',
        '**Montrer la couverture dans l’éditeur** (l’œil) affiche ou masque les bandes et la teinte des lignes.',
        '**Lignes modifiées** (la branche) : parmi les lignes ajoutées ou modifiées sur votre branche depuis la branche principale (`origin/main`…), modifications non validées comprises, celles qu’aucun test n’exécute ; un numéro de ligne ouvre le fichier à cette ligne.',
        '**Exporter** : en **Cobertura** (le format que lisent SonarQube, Azure DevOps ou GitLab), ou un **résumé HTML** à ouvrir dans un navigateur.',
      ],
    },
    { type: 'h', text: 'Dans l’éditeur' },
    {
      type: 'list',
      items: [
        'Une bande dans la marge, à droite des modifications Git : **pleine** pour une ligne couverte, **rayée** pour une ligne exécutée dont une branche ne l’a jamais été, **creuse** pour une ligne jamais exécutée ; la ligne est aussi teintée. Survolez la bande pour le nombre de passages et de branches.',
        'Les couleurs suivent la palette choisie dans l’[apparence](#appearance), contraste élevé compris ; la marge des points d’arrêt reste libre.',
      ],
    },
    {
      type: 'tip',
      text: 'Microsoft.Testing.Extensions.CodeCoverage n’est pas un logiciel libre : Baku ne l’utilise que si votre projet le référence, et ne le télécharge ni ne le distribue jamais. Ses conditions incluent une collecte de données par Microsoft.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Code coverage',
  summary:
    'Run tests with coverage, see the covered lines in the editor and by file, those changed on the branch, and export.',
  keywords:
    'coverage code lines branches coverlet collector console mtp microsoft codecoverage cobertura opencover lcov istanbul vitest coverage-v8 jest gutter diff branch changed export html report percentage',
  blocks: [
    {
      type: 'p',
      text: '**Run with coverage** runs tests while measuring which lines and branches of your code they run: from the [Tests panel](#tests) (toolbar button, or right-click a project, a group or a test), the **Coverage** lens over a test in the editor, the **Coverage** panel, or the palette ({key:commandPalette}): *Run all tests with coverage*, *… of the current file*.',
    },
    { type: 'h', text: 'The collector of each project' },
    {
      type: 'p',
      text: 'Baku uses what the project already has, and never adds a package to your project:',
    },
    {
      type: 'table',
      head: ['Project', 'Collector'],
      rows: [
        [
          'VSTest with `coverlet.collector` (the `dotnet new` xUnit and NUnit templates)',
          '`--collect "XPlat Code Coverage"`',
        ],
        [
          'VSTest without coverlet (`Microsoft.NET.Test.Sdk` brings Microsoft.CodeCoverage)',
          '`--collect "Code Coverage;Format=cobertura"`',
        ],
        ['Microsoft.Testing.Platform with `coverlet.MTP`', '`--coverlet`'],
        [
          'Microsoft.Testing.Platform with Microsoft.Testing.Extensions.CodeCoverage (MSTest.Sdk)',
          '`--coverage`, after a note on its licence terms, the first time',
        ],
        [
          'Neither',
          '**coverlet.console** (MIT), downloaded on first use (4.4 MB, checksum verified): it instruments the built test assembly',
        ],
        [
          'Vitest with `@vitest/coverage-v8` or `@vitest/coverage-istanbul`',
          '`--coverage.enabled`; without either, Baku says what to install',
        ],
        ['Jest', '`--coverage`'],
      ],
    },
    {
      type: 'list',
      items: [
        'The reports (Cobertura, OpenCover, LCOV, Istanbul `coverage-final.json`) go to a temporary folder of Baku, never into your project; several test projects covering the same file are merged.',
        'The code of the test projects themselves is not counted.',
        'Coverage and [debugging](#debug) do not go together: a test runs with one or the other.',
        'Karma, Playwright Test and Angular’s test builders have no coverage yet.',
      ],
    },
    { type: 'h', text: 'The Coverage panel' },
    {
      type: 'list',
      items: [
        'Each test project, then its files, with the percentage of lines and branches covered and the number of lines never run (hover that number to see them). A click on a column header sorts, a second one reverses; the filter keeps the files whose path contains the text.',
        '**Enter** or a double click opens the file at its first line never run; **←** and **→** collapse and expand a project.',
        '**Show the coverage in the editor** (the eye) shows or hides the bands and the tint of the lines.',
        '**Changed lines** (the branch): among the lines added or changed on your branch since the main branch (`origin/main`…), uncommitted changes included, those that no test runs; a line number opens the file at that line.',
        '**Export**: as **Cobertura** (the format SonarQube, Azure DevOps or GitLab read), or an **HTML summary** to open in a browser.',
      ],
    },
    { type: 'h', text: 'In the editor' },
    {
      type: 'list',
      items: [
        'A band in the margin, right of the Git changes: **solid** for a covered line, **striped** for a line run with a branch never taken, **hollow** for a line never run; the line is tinted too. Hover the band for the number of hits and branches.',
        'The colours follow the palette chosen in the [appearance](#appearance), high contrast included; the breakpoint margin stays free.',
      ],
    },
    {
      type: 'tip',
      text: 'Microsoft.Testing.Extensions.CodeCoverage is not open-source software: Baku only uses it when your project references it, and never downloads nor distributes it. Its terms include data collection by Microsoft.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Pokrivenost koda',
  summary:
    'Pokretanje testova sa pokrivenošću, pokrivene linije u editoru i po fajlu, linije izmenjene na grani i izvoz.',
  keywords:
    'pokrivenost coverage kod linije grane coverlet collector console mtp microsoft codecoverage cobertura opencover lcov istanbul vitest coverage-v8 jest margina diff grana izmenjene izvoz html izveštaj procenat',
  blocks: [
    {
      type: 'p',
      text: '**Pokreni sa pokrivenošću** izvršava testove i meri koje linije i grane vašeg koda oni izvršavaju: iz [panela Testovi](#tests) (dugme na traci alata ili desni klik na projekat, grupu ili test), sočivom **Pokrivenost** iznad testa u editoru, iz panela **Pokrivenost** ili palete ({key:commandPalette}): *Pokreni sve testove sa pokrivenošću*, *… trenutnog fajla*.',
    },
    { type: 'h', text: 'Kolektor svakog projekta' },
    {
      type: 'p',
      text: 'Baku koristi ono što projekat već ima i nikad ne dodaje paket u vaš projekat:',
    },
    {
      type: 'table',
      head: ['Projekat', 'Kolektor'],
      rows: [
        [
          'VSTest sa `coverlet.collector` (xUnit i NUnit šabloni `dotnet new`)',
          '`--collect "XPlat Code Coverage"`',
        ],
        [
          'VSTest bez coverlet-a (`Microsoft.NET.Test.Sdk` donosi Microsoft.CodeCoverage)',
          '`--collect "Code Coverage;Format=cobertura"`',
        ],
        ['Microsoft.Testing.Platform sa `coverlet.MTP`', '`--coverlet`'],
        [
          'Microsoft.Testing.Platform sa Microsoft.Testing.Extensions.CodeCoverage (MSTest.Sdk)',
          '`--coverage`, posle napomene o uslovima licence, prvi put',
        ],
        [
          'Nijedan od njih',
          '**coverlet.console** (MIT), preuzet pri prvoj upotrebi (4,4 MB, proverena kontrolna suma): instrumentira izgrađeni sklop testova',
        ],
        [
          'Vitest sa `@vitest/coverage-v8` ili `@vitest/coverage-istanbul`',
          '`--coverage.enabled`; bez njih Baku kaže šta da instalirate',
        ],
        ['Jest', '`--coverage`'],
      ],
    },
    {
      type: 'list',
      items: [
        'Izveštaji (Cobertura, OpenCover, LCOV, Istanbul `coverage-final.json`) idu u privremenu fasciklu Baku-a, nikad u vaš projekat; više projekata testova koji pokrivaju isti fajl se spaja.',
        'Kod samih projekata testova se ne računa.',
        'Pokrivenost i [debagovanje](#debug) ne idu zajedno: test se pokreće sa jednim ili drugim.',
        'Karma, Playwright Test i Angular builderi testova još nemaju pokrivenost.',
      ],
    },
    { type: 'h', text: 'Panel Pokrivenost' },
    {
      type: 'list',
      items: [
        'Svaki projekat testova, pa njegovi fajlovi, sa procentom pokrivenih linija i grana i brojem linija koje se nikad ne izvršavaju (pređite mišem preko tog broja da ih vidite). Klik na zaglavlje kolone sortira, drugi obrće redosled; filter zadržava fajlove čija putanja sadrži tekst.',
        '**Enter** ili dvoklik otvara fajl na prvoj liniji koja se nikad ne izvršava; **←** i **→** skupljaju i proširuju projekat.',
        '**Prikaži pokrivenost u editoru** (oko) prikazuje ili sakriva trake i boju linija.',
        '**Izmenjene linije** (grana): među linijama dodatim ili izmenjenim na vašoj grani od glavne grane (`origin/main`…), uključujući nepotvrđene izmene, one koje nijedan test ne izvršava; broj linije otvara fajl na toj liniji.',
        '**Izvoz**: kao **Cobertura** (format koji čitaju SonarQube, Azure DevOps ili GitLab) ili **HTML rezime** za otvaranje u pregledaču.',
      ],
    },
    { type: 'h', text: 'U editoru' },
    {
      type: 'list',
      items: [
        'Traka na margini, desno od Git izmena: **puna** za pokrivenu liniju, **prugasta** za izvršenu liniju čija grana nikad nije uzeta, **šuplja** za liniju koja se nikad ne izvršava; i sama linija je obojena. Pređite mišem preko trake za broj prolaza i grana.',
        'Boje prate paletu izabranu u [izgledu](#appearance), uključujući visoki kontrast; margina tačaka prekida ostaje slobodna.',
      ],
    },
    {
      type: 'tip',
      text: 'Microsoft.Testing.Extensions.CodeCoverage nije slobodan softver: Baku ga koristi samo ako ga vaš projekat referencira, i nikad ga ne preuzima ni distribuira. Njegovi uslovi uključuju prikupljanje podataka od strane Microsofta.',
    },
  ],
};
