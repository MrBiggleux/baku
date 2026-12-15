// Help topic of the Outline panel (issue #70), in the three languages (same blocks, checked by
// help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Structure du document',
  summary:
    'Le panneau Structure : classes, membres, titres, clés JSON, éléments XML et titres d’un texte ou d’une note du document actif, pour s’y rendre d’un clic.',
  keywords:
    'structure plan outline symboles classe méthode propriété membre titres markdown json xml csproj texte brut note txt sections éléments suivre le curseur filtrer trier replier déplier naviguer',
  blocks: [
    {
      type: 'p',
      text: 'Le panneau **Structure** montre l’arbre des symboles du document actif. Il est fermé au départ : ouvrez-le par le menu **Panneaux** de la barre de titre ou par la palette ({key:commandPalette}, « Afficher le panneau : Structure ») ; il s’ancre à droite, et se déplace comme les autres [panneaux](#panels).',
    },
    {
      type: 'table',
      head: ['Document', 'Symboles'],
      rows: [
        [
          'C#, TypeScript, JavaScript',
          'classes, interfaces, méthodes, propriétés… du [serveur de langage](#intelligence)',
        ],
        ['Composants Angular', 'ceux de TypeScript, le serveur Angular en complément'],
        ['Markdown', 'les titres, imbriqués par niveau ; l’[aperçu](#markdown) suit'],
        [
          'JSON',
          'les clés et les éléments des tableaux (nommés par leur `name` ou `id`), avec leur valeur',
        ],
        [
          'XML, .csproj, .props, .resx, XAML',
          'les éléments, avec leur `Include`, `Name` ou leur valeur',
        ],
        [
          'Texte brut, notes',
          'les titres : lignes `#` ou soulignées par `===` / `---` ; après une ligne vide, `[section]`, lignes numérotées (`1.`, `2.1`), en majuscules, ou courtes et finies par « : » (rangées sous le titre précédent). Une note reconnue JSON ou XML montre sa structure JSON ou XML',
        ],
      ],
    },
    { type: 'h', text: 'Naviguer' },
    {
      type: 'list',
      items: [
        'Un **clic** sur un symbole place le curseur sur son nom ; **Entrée** fait de même et donne le focus à l’éditeur, **Espace** garde le focus dans le panneau.',
        'Au clavier : **↑** / **↓**, **Début** / **Fin**, **Page préc.** / **Page suiv.** ; **→** déplie ou descend au premier enfant, **←** replie ou remonte au parent. **↓** depuis le filtre entre dans la liste.',
        'Chaque déplacement est gardé dans l’historique de navigation : **Revenir** ({key:navigateBack}) ramène là où vous étiez.',
      ],
    },
    { type: 'h', text: 'La barre du panneau' },
    {
      type: 'list',
      items: [
        '**Filtrer** : garde les symboles dont le nom contient le texte (majuscules et accents ignorés), avec leurs parents.',
        '**Ordre** : par position dans le fichier, par nom ou par type ; l’arbre reste imbriqué.',
        '**Suivre le curseur** : le symbole sous le curseur de l’éditeur est surligné (barre à gauche) et révélé, ses parents dépliés. Désactivé, l’arbre ne bouge plus de lui-même.',
        '**Tout déplier** / **Tout replier**. Les nœuds repliés de chaque fichier sont gardés tant que l’onglet est ouvert.',
      ],
    },
    {
      type: 'tip',
      text: 'La structure se met à jour une fraction de seconde après la dernière frappe et à chaque changement d’onglet, jamais pendant la saisie. Panneau fermé, rien n’est calculé. Un très gros fichier JSON ou XML ne montre que ses 10 000 premiers nœuds.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Document outline',
  summary:
    'The Outline panel: classes, members, headings, JSON keys, XML elements and the titles of a text or a note of the active document, one click away.',
  keywords:
    'outline structure symbols class method property member headings markdown json xml csproj plain text note txt sections elements follow cursor filter sort collapse expand navigate',
  blocks: [
    {
      type: 'p',
      text: 'The **Outline** panel shows the tree of the symbols of the active document. It starts closed: open it from the **Panels** menu of the title bar or the palette ({key:commandPalette}, “Show panel: Outline”); it docks on the right, and moves like the other [panels](#panels).',
    },
    {
      type: 'table',
      head: ['Document', 'Symbols'],
      rows: [
        [
          'C#, TypeScript, JavaScript',
          'classes, interfaces, methods, properties… from the [language server](#intelligence)',
        ],
        ['Angular components', 'TypeScript’s, with the Angular server as a companion'],
        ['Markdown', 'the headings, nested by level; the [preview](#markdown) follows'],
        ['JSON', 'the keys and the array items (named by their `name` or `id`), with their value'],
        [
          'XML, .csproj, .props, .resx, XAML',
          'the elements, with their `Include`, `Name` or their value',
        ],
        [
          'Plain text, notes',
          'the titles: `#` lines or lines underlined with `===` / `---`; after a blank line, `[section]`, numbered lines (`1.`, `2.1`), lines in capitals, or short lines ending with “:” (placed under the title before). A note recognised as JSON or XML shows its JSON or XML structure',
        ],
      ],
    },
    { type: 'h', text: 'Navigate' },
    {
      type: 'list',
      items: [
        'A **click** on a symbol puts the cursor on its name; **Enter** does the same and gives the focus to the editor, **Space** keeps the focus in the panel.',
        'With the keyboard: **↑** / **↓**, **Home** / **End**, **Page Up** / **Page Down**; **→** expands or goes down to the first child, **←** collapses or goes up to the parent. **↓** from the filter enters the list.',
        'Each jump is kept in the navigation history: **Back** ({key:navigateBack}) returns where you were.',
      ],
    },
    { type: 'h', text: 'The bar of the panel' },
    {
      type: 'list',
      items: [
        '**Filter**: keeps the symbols whose name contains the text (case and accents ignored), with their parents.',
        '**Order**: by position in the file, by name or by kind; the tree stays nested.',
        '**Follow the cursor**: the symbol under the editor’s cursor is highlighted (a bar on the left) and revealed, its parents expanded. Off, the tree no longer moves by itself.',
        '**Expand all** / **Collapse all**. The collapsed nodes of each file are kept while the tab is open.',
      ],
    },
    {
      type: 'tip',
      text: 'The outline is updated a fraction of a second after the last keystroke and on each tab switch, never while typing. With the panel closed, nothing is computed. A very large JSON or XML file only shows its first 10,000 nodes.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Struktura dokumenta',
  summary:
    'Panel Struktura: klase, članovi, naslovi, JSON ključevi, XML elementi i naslovi teksta ili beleške aktivnog dokumenta, na jedan klik.',
  keywords:
    'struktura outline simboli klasa metoda svojstvo član naslovi markdown json xml csproj običan tekst beleška txt sekcije elementi prati kursor filter sortiraj skupi raširi navigacija',
  blocks: [
    {
      type: 'p',
      text: 'Panel **Struktura** prikazuje stablo simbola aktivnog dokumenta. Na početku je zatvoren: otvorite ga iz menija **Paneli** na naslovnoj traci ili iz palete ({key:commandPalette}, „Prikaži panel: Struktura”); usidren je desno i pomera se kao ostali [paneli](#panels).',
    },
    {
      type: 'table',
      head: ['Dokument', 'Simboli'],
      rows: [
        [
          'C#, TypeScript, JavaScript',
          'klase, interfejsi, metode, svojstva… od [jezičkog servera](#intelligence)',
        ],
        ['Angular komponente', 'oni iz TypeScripta, uz Angular server kao dopunu'],
        ['Markdown', 'naslovi, ugnežđeni po nivou; [pregled](#markdown) prati'],
        ['JSON', 'ključevi i elementi nizova (imenovani po svom `name` ili `id`), sa vrednošću'],
        [
          'XML, .csproj, .props, .resx, XAML',
          'elementi, sa svojim `Include`, `Name` ili vrednošću',
        ],
        [
          'Običan tekst, beleške',
          'naslovi: redovi sa `#` ili podvučeni sa `===` / `---`; posle praznog reda, `[sekcija]`, numerisani redovi (`1.`, `2.1`), redovi velikim slovima ili kratki redovi koji se završavaju sa „:” (smešteni ispod prethodnog naslova). Beleška prepoznata kao JSON ili XML prikazuje svoju JSON ili XML strukturu',
        ],
      ],
    },
    { type: 'h', text: 'Navigacija' },
    {
      type: 'list',
      items: [
        '**Klik** na simbol postavlja kursor na njegovo ime; **Enter** radi isto i daje fokus editoru, **Razmak** zadržava fokus u panelu.',
        'Tastaturom: **↑** / **↓**, **Home** / **End**, **Page Up** / **Page Down**; **→** raširi ili ide na prvo dete, **←** skupi ili ide na roditelja. **↓** iz filtera ulazi u listu.',
        'Svaki skok se čuva u istoriji navigacije: **Nazad** ({key:navigateBack}) vraća tamo gde ste bili.',
      ],
    },
    { type: 'h', text: 'Traka panela' },
    {
      type: 'list',
      items: [
        '**Filter**: zadržava simbole čije ime sadrži tekst (velika slova i akcenti se zanemaruju), sa roditeljima.',
        '**Redosled**: po položaju u fajlu, po imenu ili po vrsti; stablo ostaje ugnežđeno.',
        '**Prati kursor**: simbol pod kursorom editora je istaknut (traka levo) i otkriven, a njegovi roditelji rašireni. Isključeno, stablo se više ne pomera samo.',
        '**Raširi sve** / **Skupi sve**. Skupljeni čvorovi svakog fajla se čuvaju dok je kartica otvorena.',
      ],
    },
    {
      type: 'tip',
      text: 'Struktura se osvežava delić sekunde posle poslednjeg pritiska tastera i pri svakoj promeni kartice, nikad tokom kucanja. Kad je panel zatvoren, ništa se ne računa. Veoma veliki JSON ili XML fajl prikazuje samo prvih 10.000 čvorova.',
    },
  ],
};
