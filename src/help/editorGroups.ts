// Help topic of the editor groups, pinned tabs, language mode, minimap and restored editors
// (issue #71), in the three languages (same blocks, checked by help.test.ts), used by fr.ts,
// en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Groupes d’éditeurs, onglets et comparaison',
  summary:
    'Diviser l’éditeur, comparer deux fichiers, déplacer les onglets entre les groupes, épingler ou grouper les onglets, changer le langage d’un fichier, la minimap et les fichiers rouverts.',
  keywords:
    'comparer comparaison diff différences presse-papiers original modifié diviser scinder split groupe groupes grille côte à côte empiler déplacer gauche droite haut bas glisser onglet épingler épinglé détacher fermer les autres groupe d’onglets grouper couleur nom replier projet extension dossier copier nom chemin langage mode texte brut extension minimap aperçu rouvrir session restaurer curseur défilement',
  blocks: [
    {
      type: 'p',
      text: 'L’éditeur se divise en **groupes**, côte à côte ou l’un sous l’autre, et en grille : un groupe se divise dans l’autre sens sans toucher aux autres (deux colonnes, celle de droite coupée en deux). Chaque groupe a ses onglets et sa vue ; un fichier ouvert dans deux groupes reste un seul document : une modification apparaît dans les deux. Les séparateurs se glissent à la souris ou se règlent au clavier (flèches, **Début** pour un partage égal).',
    },
    {
      type: 'list',
      items: [
        '**Diviser à droite** ({key:splitEditor}, ou le bouton au bout de la barre d’onglets) ou **Diviser en bas** : le fichier actif s’ouvre aussi dans un nouveau groupe, qui prend le focus. Depuis le menu d’un onglet ou la palette ({key:commandPalette}) ; autant de groupes que voulu.',
        'Menu d’un onglet › **Déplacer** › **À gauche**, **À droite**, **En haut** ou **En bas** : l’onglet va dans le groupe de ce côté (celui à la même place quand la colonne voisine est coupée en deux), ou dans un nouveau groupe créé de ce côté. Aussi dans la palette (**Déplacer l’éditeur à gauche**…).',
        '**Déplacer vers le groupe suivant** ({key:moveEditorToNextGroup}) ou **précédent** ({key:moveEditorToPreviousGroup}) : l’onglet change de groupe ; au bout, un nouveau groupe est créé. Un groupe qui n’a plus d’onglet se ferme.',
        '**Glisser un onglet** : sur la barre d’onglets d’un groupe pour l’y placer, au milieu d’un éditeur pour l’y déplacer, sur un bord pour créer un groupe de ce côté. **Échap** annule.',
        'Palette : **Aller au groupe d’éditeurs suivant / précédent**, **Réunir tous les groupes**, **Fermer le groupe**. Ouvrir un fichier déjà affiché par un groupe y revient.',
      ],
    },
    { type: 'h', text: 'Comparer deux fichiers' },
    {
      type: 'p',
      text: 'Une **comparaison** s’ouvre dans un onglet, comme un fichier : elle se place dans un groupe, à côté des fichiers comparés. À gauche l’original, à droite la version modifiée. Un fichier ouvert dans un onglet y est comparé tel qu’il est, modifications non enregistrées comprises, et se modifie dans la comparaison : les flèches de la marge recopient une différence de gauche à droite, {key:save} enregistre. Un fichier fermé est lu sur le disque, en lecture seule (un cadenas), et suit ses changements.',
    },
    {
      type: 'list',
      items: [
        'Menu d’un onglet › **Comparer avec** : un autre fichier ouvert, le fichier **sélectionné pour comparer**, **le presse-papiers**, **un fichier du projet…** (choisi comme dans la recherche partout) ou **un fichier sur le disque…**. Une note se compare comme un fichier.',
        'Explorateur : **Sélectionner pour comparer** sur un fichier, puis **Comparer avec « … »** sur un autre.',
        'Palette : **Comparaison : comparer les deux éditeurs visibles** (après une division), **… avec le presse-papiers**, **… avec un fichier…**.',
        '**Différence suivante** ({key:nextChange}) et **précédente** ({key:previousChange}), **Inverser les côtés**, **Côte à côte** ou **En ligne**, **Ignorer les espaces** en début et en fin de ligne, **Replier les parties identiques** (gardés d’une comparaison à l’autre). **Ouvrir les deux côte à côte** ouvre les deux fichiers dans deux groupes.',
      ],
    },
    { type: 'h', text: 'Onglets épinglés' },
    {
      type: 'list',
      items: [
        '**Épingler l’onglet** ({key:pinTab} ou son menu) : il passe en tête, avec une punaise, n’est jamais remplacé par un aperçu, et **Fermer les autres** le garde.',
        'Un clic sur la punaise le détache ; **Fermer**, le clic du milieu ou **Suppr** le ferment quand même.',
      ],
    },
    { type: 'h', text: 'Groupes d’onglets' },
    {
      type: 'p',
      text: 'Les onglets d’un groupe se suivent derrière une étiquette de sa couleur ; chacun en garde un trait. Un clic sur l’étiquette replie le groupe (l’onglet actif reste visible), un double clic ou son menu le modifie : nom, couleur, repli, dissociation, fermeture de ses onglets.',
    },
    {
      type: 'list',
      items: [
        '**À la main** : menu de l’onglet, **Groupe d’onglets** › **Nouveau groupe**, puis un nom et une couleur ; **Ajouter à …** y met d’autres onglets. Un fichier garde son groupe quand il est rouvert, dans chaque groupe d’éditeurs.',
        '**Automatiquement** : même sous-menu, **Grouper automatiquement** **par projet** (le projet de la solution qui contient le fichier, ou son dossier attaché), **par extension** ou **par dossier** ; aussi « Grouper les onglets » dans la palette ({key:commandPalette}). Leur couleur se choisit comme celle d’un groupe fait à la main ; un groupe fait à la main passe avant.',
        'Les onglets épinglés ne sont jamais groupés. Au clavier, tout passe par le menu de l’onglet (touche **Menu** ou **Maj+F10**).',
      ],
    },
    { type: 'h', text: 'Langage d’un fichier' },
    {
      type: 'p',
      text: 'Le langage affiché dans la barre d’état (C#, TypeScript, Texte brut…) est un bouton : il ouvre **Langage du fichier**, aussi dans la palette. Choisissez le langage pour **ce fichier** ou pour **tous les fichiers de son extension** ; **Détecter à nouveau** revient au langage reconnu d’après le nom. Le choix est gardé, et la coloration, l’indentation et le serveur de langage suivent aussitôt. Les fichiers `.env` et PL/SQL (`.pks`, `.pkb`, `.pls`…) sont reconnus d’eux-mêmes.',
    },
    { type: 'h', text: 'Minimap et fichiers rouverts' },
    {
      type: 'list',
      items: [
        '**Réglages › Éditeur** ({key:settings}) : afficher la **minimap** ou non, à gauche ou à droite, proportionnelle au texte ou à la hauteur de l’éditeur.',
        'À la réouverture d’un espace de travail, ses groupes, ses onglets (épinglés compris), le fichier actif, le curseur et le défilement de chaque fichier reviennent, une fois la fenêtre prête. Le réglage **Rouvrir les fichiers de la dernière session** l’arrête.',
      ],
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Editor groups, tabs and comparison',
  summary:
    'Split the editor, compare two files, move tabs between groups, pin or group tabs, change the language of a file, the minimap and the reopened files.',
  keywords:
    'compare comparison diff differences clipboard original modified split group groups grid side by side stack move left right up down drag tab pin pinned unpin close others tab group colour color name collapse project extension folder copy name path language mode plain text extension minimap overview reopen session restore cursor scroll',
  blocks: [
    {
      type: 'p',
      text: 'The editor splits into **groups**, side by side or stacked, and into a grid: a group splits the other way without changing the others (two columns, the right one cut in two). Each group has its tabs and its view; a file open in two groups stays one document: an edit shows in both. The splitters are dragged with the mouse or moved with the keyboard (arrows, **Home** for an equal share).',
    },
    {
      type: 'list',
      items: [
        '**Split right** ({key:splitEditor}, or the button at the end of the tab bar) or **Split down**: the active file also opens in a new group, which gets the focus. From the menu of a tab or the palette ({key:commandPalette}); as many groups as wanted.',
        'Tab menu › **Move** › **Left**, **Right**, **Up** or **Down**: the tab goes to the group on that side (the one at the same place when the next column is cut in two), or to a new group created on that side. Also in the palette (**Move editor left**…).',
        '**Move to next group** ({key:moveEditorToNextGroup}) or **previous group** ({key:moveEditorToPreviousGroup}): the tab changes group; at the end, a new group is created. A group left without tabs closes.',
        '**Drag a tab**: onto the tab strip of a group to place it there, onto the middle of an editor to move it there, onto an edge to create a group on that side. **Esc** cancels.',
        'Palette: **Focus next / previous editor group**, **Join all groups**, **Close group**. Opening a file a group already shows goes back to it.',
      ],
    },
    { type: 'h', text: 'Compare two files' },
    {
      type: 'p',
      text: 'A **comparison** opens in a tab, like a file: it goes into a group, beside the files compared. The original on the left, the modified version on the right. A file open in a tab is compared as it is, unsaved changes included, and can be edited in the comparison: the arrows of the margin copy a difference from left to right, {key:save} saves. A closed file is read from the disk, read-only (a padlock), and follows its changes.',
    },
    {
      type: 'list',
      items: [
        'Menu of a tab › **Compare with**: another open file, the file **selected for compare**, **the clipboard**, **a file of the project…** (chosen as in search everywhere) or **a file on the disk…**. A note is compared like a file.',
        'Explorer: **Select for compare** on a file, then **Compare with “…”** on another.',
        'Palette: **Compare: compare the two visible editors** (after a split), **… with the clipboard**, **… with a file…**.',
        '**Next difference** ({key:nextChange}) and **previous** ({key:previousChange}), **Swap sides**, **Side by side** or **Inline**, **Ignore leading and trailing whitespace**, **Fold unchanged regions** (kept from one comparison to the next). **Open both side by side** opens both files in two groups.',
      ],
    },
    { type: 'h', text: 'Pinned tabs' },
    {
      type: 'list',
      items: [
        '**Pin tab** ({key:pinTab} or its menu): it moves to the front, with a pin, is never replaced by a preview, and **Close others** keeps it.',
        'A click on the pin unpins it; **Close**, a middle click or **Delete** still close it.',
      ],
    },
    { type: 'h', text: 'Tab groups' },
    {
      type: 'p',
      text: 'The tabs of a group follow each other behind a label of its colour; each keeps a line of it. A click on the label collapses the group (the active tab stays visible), a double click or its menu edits it: name, colour, collapse, ungroup, close its tabs.',
    },
    {
      type: 'list',
      items: [
        '**By hand**: tab menu, **Tab group** › **New group**, then a name and a colour; **Add to …** puts other tabs in it. A file keeps its group when it is reopened, in every editor group.',
        '**Automatically**: same submenu, **Group automatically** **by project** (the project of the solution that holds the file, or its attached folder), **by extension** or **by folder**; also “Group tabs” in the palette ({key:commandPalette}). Their colour is chosen as for a group made by hand; a group made by hand comes first.',
        'Pinned tabs are never grouped. With the keyboard, everything goes through the tab menu (**Menu** key or **Shift+F10**).',
      ],
    },
    { type: 'h', text: 'Language of a file' },
    {
      type: 'p',
      text: 'The language shown in the status bar (C#, TypeScript, Plain text…) is a button: it opens **Language mode**, also in the palette. Choose the language for **this file** or for **every file of its extension**; **Detect again** goes back to the language recognised from the name. The choice is kept, and highlighting, indentation and the language server follow at once. `.env` and PL/SQL files (`.pks`, `.pkb`, `.pls`…) are recognised by themselves.',
    },
    { type: 'h', text: 'Minimap and reopened files' },
    {
      type: 'list',
      items: [
        '**Settings › Editor** ({key:settings}): show the **minimap** or not, on the left or the right, proportional to the text or to the height of the editor.',
        'When a workspace is reopened, its groups, its tabs (pinned ones included), the active file, and the cursor and scroll position of each file come back, once the window is ready. The setting **Reopen the files of the last session** stops it.',
      ],
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Grupe editora, kartice i poređenje',
  summary:
    'Podelite editor, uporedite dva fajla, premeštajte kartice između grupa, prikačite ili grupišite kartice, promenite jezik fajla, mini-mapa i ponovo otvoreni fajlovi.',
  keywords:
    'uporedi poređenje diff razlike privremena memorija original izmenjeno podeli podela grupa grupe mreža jedan pored drugog jedan ispod drugog premesti levo desno gore dole prevuci kartica prikači prikačeno otkači zatvori ostale grupa kartica grupiši boja ime skupi projekat ekstenzija fascikla kopiraj ime putanja jezik režim običan tekst ekstenzija mini-mapa minimap pregled ponovo otvori sesija vrati kursor pomeraj',
  blocks: [
    {
      type: 'p',
      text: 'Editor se deli na **grupe**, jednu pored druge ili jednu ispod druge, i u mrežu: grupa se deli u drugom smeru bez menjanja ostalih (dve kolone, desna podeljena na dva dela). Svaka grupa ima svoje kartice i svoj prikaz; fajl otvoren u dve grupe ostaje jedan dokument: izmena se vidi u obe. Razdelnici se prevlače mišem ili pomeraju tastaturom (strelice, **Home** za jednak deo).',
    },
    {
      type: 'list',
      items: [
        '**Podeli desno** ({key:splitEditor}, ili dugme na kraju trake kartica) ili **Podeli dole**: aktivni fajl se otvara i u novoj grupi, koja dobija fokus. Iz menija kartice ili palete ({key:commandPalette}); grupa koliko god želite.',
        'Meni kartice › **Premesti** › **Levo**, **Desno**, **Gore** ili **Dole**: kartica ide u grupu na toj strani (onu na istom mestu kada je susedna kolona podeljena na dva dela), ili u novu grupu napravljenu na toj strani. Takođe u paleti (**Premesti editor levo**…).',
        '**Premesti u sledeću grupu** ({key:moveEditorToNextGroup}) ili **prethodnu** ({key:moveEditorToPreviousGroup}): kartica menja grupu; na kraju se pravi nova grupa. Grupa bez kartica se zatvara.',
        '**Prevucite karticu**: na traku kartica grupe da je tu smestite, na sredinu editora da je tamo premestite, na ivicu da napravite grupu na toj strani. **Esc** otkazuje.',
        'Paleta: **Pređi na sledeću / prethodnu grupu editora**, **Spoji sve grupe**, **Zatvori grupu**. Otvaranje fajla koji grupa već prikazuje vraća se na nju.',
      ],
    },
    { type: 'h', text: 'Poređenje dva fajla' },
    {
      type: 'p',
      text: '**Poređenje** se otvara u kartici, kao fajl: smešta se u grupu, pored fajlova koji se porede. Levo je original, desno izmenjena verzija. Fajl otvoren u kartici poredi se onakav kakav jeste, uključujući nesačuvane izmene, i može se menjati u poređenju: strelice na margini prepisuju razliku sleva nadesno, {key:save} čuva. Zatvoren fajl se čita sa diska, samo za čitanje (katanac), i prati svoje promene.',
    },
    {
      type: 'list',
      items: [
        'Meni kartice › **Uporedi sa**: drugim otvorenim fajlom, fajlom **izabranim za poređenje**, **privremenom memorijom**, **fajlom iz projekta…** (bira se kao u pretrazi svuda) ili **fajlom sa diska…**. Beleška se poredi kao fajl.',
        'Istraživač: **Izaberi za poređenje** na jednom fajlu, zatim **Uporedi sa „…”** na drugom.',
        'Paleta: **Poređenje: uporedi dva vidljiva editora** (posle podele), **… sa privremenom memorijom**, **… sa fajlom…**.',
        '**Sledeća razlika** ({key:nextChange}) i **prethodna** ({key:previousChange}), **Zameni strane**, **Jedno pored drugog** ili **U liniji**, **Zanemari razmake** na početku i kraju reda, **Skupi neizmenjene delove** (čuva se od jednog poređenja do drugog). **Otvori oba jedno pored drugog** otvara oba fajla u dve grupe.',
      ],
    },
    { type: 'h', text: 'Prikačene kartice' },
    {
      type: 'list',
      items: [
        '**Prikači karticu** ({key:pinTab} ili njen meni): ide na početak, sa čiodom, nikad je ne zamenjuje pregled, a **Zatvori ostale** je zadržava.',
        'Klik na čiodu je otkačinje; **Zatvori**, srednji klik ili **Delete** je ipak zatvaraju.',
      ],
    },
    { type: 'h', text: 'Grupe kartica' },
    {
      type: 'p',
      text: 'Kartice jedne grupe idu jedna za drugom iza oznake njene boje; svaka zadržava liniju te boje. Klik na oznaku skuplja grupu (aktivna kartica ostaje vidljiva), dupli klik ili njen meni je menja: ime, boja, skupljanje, razgrupisavanje, zatvaranje njenih kartica.',
    },
    {
      type: 'list',
      items: [
        '**Ručno**: meni kartice, **Grupa kartica** › **Nova grupa**, zatim ime i boja; **Dodaj u …** stavlja druge kartice u nju. Fajl zadržava svoju grupu kada se ponovo otvori, u svakoj grupi editora.',
        '**Automatski**: isti podmeni, **Grupiši automatski** **po projektu** (projekat rešenja koji sadrži fajl, ili njegova priključena fascikla), **po ekstenziji** ili **po fascikli**; i „Grupiši kartice“ u paleti ({key:commandPalette}). Njihova boja se bira kao boja ručne grupe; ručna grupa ima prednost.',
        'Prikačene kartice se nikada ne grupišu. Sa tastaturom sve ide kroz meni kartice (taster **Menu** ili **Shift+F10**).',
      ],
    },
    { type: 'h', text: 'Jezik fajla' },
    {
      type: 'p',
      text: 'Jezik prikazan u statusnoj traci (C#, TypeScript, Običan tekst…) je dugme: otvara **Jezik fajla**, takođe u paleti. Izaberite jezik za **ovaj fajl** ili za **sve fajlove njegove ekstenzije**; **Ponovo prepoznaj** vraća jezik prepoznat po imenu. Izbor se pamti, a isticanje, uvlačenje i jezički server odmah prate. Fajlovi `.env` i PL/SQL (`.pks`, `.pkb`, `.pls`…) se prepoznaju sami.',
    },
    { type: 'h', text: 'Mini-mapa i ponovo otvoreni fajlovi' },
    {
      type: 'list',
      items: [
        '**Podešavanja › Editor** ({key:settings}): prikažite **mini-mapu** ili ne, levo ili desno, srazmernu tekstu ili visini editora.',
        'Kada se radni prostor ponovo otvori, vraćaju se njegove grupe, kartice (i prikačene), aktivni fajl, kursor i pomeraj svakog fajla, kada je prozor spreman. Podešavanje **Ponovo otvori fajlove iz prethodne sesije** to isključuje.',
      ],
    },
  ],
};
