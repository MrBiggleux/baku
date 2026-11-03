// Help topic of the editor groups, pinned tabs, language mode, minimap and restored editors
// (issue #71), in the three languages (same blocks, checked by help.test.ts), used by fr.ts,
// en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Groupes d’éditeurs et onglets',
  summary:
    'Diviser l’éditeur, déplacer les onglets entre les groupes, épingler un onglet, changer le langage d’un fichier, la minimap et les fichiers rouverts.',
  keywords:
    'diviser scinder split groupe groupes côte à côte empiler déplacer glisser onglet épingler épinglé détacher fermer les autres langage mode texte brut extension minimap aperçu rouvrir session restaurer curseur défilement',
  blocks: [
    {
      type: 'p',
      text: 'L’éditeur se divise en **groupes**, côte à côte ou l’un sous l’autre, chacun avec ses onglets et sa vue ; un fichier ouvert dans deux groupes reste un seul document : une modification apparaît dans les deux. Les séparateurs se glissent à la souris ou se règlent au clavier (flèches, **Début** pour un partage égal).',
    },
    {
      type: 'list',
      items: [
        '**Diviser à droite** ({key:splitEditor}) ou **Diviser en bas** : le fichier actif s’ouvre aussi dans un nouveau groupe, qui prend le focus. Depuis le menu d’un onglet ou la palette ({key:commandPalette}).',
        '**Déplacer vers le groupe suivant** ({key:moveEditorToNextGroup}) ou **précédent** ({key:moveEditorToPreviousGroup}) : l’onglet change de groupe ; au bout, un nouveau groupe est créé. Un groupe qui n’a plus d’onglet se ferme.',
        '**Glisser un onglet** : sur la barre d’onglets d’un groupe pour l’y placer, au milieu d’un éditeur pour l’y déplacer, sur un bord pour créer un groupe de ce côté. **Échap** annule.',
        'Palette : **Aller au groupe d’éditeurs suivant / précédent**, **Réunir tous les groupes**, **Fermer le groupe**. Ouvrir un fichier déjà affiché par un groupe y revient.',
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
  title: 'Editor groups and tabs',
  summary:
    'Split the editor, move tabs between groups, pin a tab, change the language of a file, the minimap and the reopened files.',
  keywords:
    'split group groups side by side stack move drag tab pin pinned unpin close others language mode plain text extension minimap overview reopen session restore cursor scroll',
  blocks: [
    {
      type: 'p',
      text: 'The editor splits into **groups**, side by side or stacked, each with its tabs and its view; a file open in two groups stays one document: an edit shows in both. The splitters are dragged with the mouse or moved with the keyboard (arrows, **Home** for an equal share).',
    },
    {
      type: 'list',
      items: [
        '**Split right** ({key:splitEditor}) or **Split down**: the active file also opens in a new group, which gets the focus. From the menu of a tab or the palette ({key:commandPalette}).',
        '**Move to next group** ({key:moveEditorToNextGroup}) or **previous group** ({key:moveEditorToPreviousGroup}): the tab changes group; at the end, a new group is created. A group left without tabs closes.',
        '**Drag a tab**: onto the tab strip of a group to place it there, onto the middle of an editor to move it there, onto an edge to create a group on that side. **Esc** cancels.',
        'Palette: **Focus next / previous editor group**, **Join all groups**, **Close group**. Opening a file a group already shows goes back to it.',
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
  title: 'Grupe editora i kartice',
  summary:
    'Podelite editor, premeštajte kartice između grupa, prikačite karticu, promenite jezik fajla, mini-mapa i ponovo otvoreni fajlovi.',
  keywords:
    'podeli podela grupa grupe jedan pored drugog jedan ispod drugog premesti prevuci kartica prikači prikačeno otkači zatvori ostale jezik režim običan tekst ekstenzija mini-mapa minimap pregled ponovo otvori sesija vrati kursor pomeraj',
  blocks: [
    {
      type: 'p',
      text: 'Editor se deli na **grupe**, jednu pored druge ili jednu ispod druge, svaku sa svojim karticama i svojim prikazom; fajl otvoren u dve grupe ostaje jedan dokument: izmena se vidi u obe. Razdelnici se prevlače mišem ili pomeraju tastaturom (strelice, **Home** za jednak deo).',
    },
    {
      type: 'list',
      items: [
        '**Podeli desno** ({key:splitEditor}) ili **Podeli dole**: aktivni fajl se otvara i u novoj grupi, koja dobija fokus. Iz menija kartice ili palete ({key:commandPalette}).',
        '**Premesti u sledeću grupu** ({key:moveEditorToNextGroup}) ili **prethodnu** ({key:moveEditorToPreviousGroup}): kartica menja grupu; na kraju se pravi nova grupa. Grupa bez kartica se zatvara.',
        '**Prevucite karticu**: na traku kartica grupe da je tu smestite, na sredinu editora da je tamo premestite, na ivicu da napravite grupu na toj strani. **Esc** otkazuje.',
        'Paleta: **Pređi na sledeću / prethodnu grupu editora**, **Spoji sve grupe**, **Zatvori grupu**. Otvaranje fajla koji grupa već prikazuje vraća se na nju.',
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
