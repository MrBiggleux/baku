// Help topic of the Git integration and the Gitsune hand-off (issue #75), in the three languages
// (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Git et Gitsune',
  summary:
    'État Git dans l’explorateur et la marge, blame, historique d’un fichier, changement de branche, et « Ouvrir dans Gitsune ».',
  keywords:
    'git gitsune statut modifié ajouté supprimé renommé non suivi conflit explorateur marge gutter différence head annuler revert blame auteur commit sha branche avance retard pousser tirer historique message de commit jira lien extraire checkout changer de branche comparer révision version précédente désactiver intégration',
  blocks: [
    {
      type: 'p',
      text: 'Baku montre ce qu’un éditeur doit savoir de Git : l’état des fichiers, le blame, l’historique d’un fichier et la branche extraite. Les commits, l’index, le clonage, la fusion, le rebase et les dépôts distants restent dans **Gitsune**, l’application Git de la suite, que Baku ouvre au bon endroit. Hors d’un dépôt Git (un dossier sans `.git`, ou suivi par un autre outil), rien de tout cela ne s’affiche et rien n’est calculé ; **Réglages › Éditeur › Git › Intégration Git** (ou la palette) coupe tout, même dans un dépôt.',
    },
    {
      type: 'list',
      items: [
        '**Explorateur** : les fichiers modifiés (**M**), ajoutés (**A**), supprimés (**D**), renommés (**R**), non suivis (**U**) ou en conflit (**C**) ont une lettre et une couleur ; un dossier prend l’état le plus important de son contenu. Mis à jour à chaque enregistrement, et après un commit fait ailleurs.',
        '**Marge de l’éditeur** : lignes ajoutées, modifiées ou supprimées par rapport à HEAD, y compris avant d’enregistrer. Un clic (ou **Afficher la modification de la ligne** dans le menu contextuel) montre le texte de HEAD sous la modification, avec **Annuler la modification**, qui demande confirmation ; la commande Annuler de l’éditeur revient en arrière. Échap ferme la vue.',
        '**Blame** : **Blame du fichier** (menu contextuel ou palette) liste chaque ligne avec son commit, son auteur, sa date et son message ; un SHA compare la modification de ce commit (version précédente à gauche), un numéro de ligne y va dans l’éditeur. L’annotation de la ligne courante, à sa fin, s’active dans **Réglages › Éditeur › Git** (désactivée par défaut : elle calcule un blame par fichier ouvert).',
        '**Barre d’état** : la branche, les commits à pousser (↑) et à tirer (↓), une opération en cours (fusion, rebase…) ; un clic ouvre le **changement de branche**.',
        '**Changer de branche** (barre d’état ou palette) : les branches locales puis distantes, avec leur dernier commit ; quelques lettres filtrent, Entrée extrait. Une branche distante passe par la branche locale qui la suit (créée au besoin). Baku refuse plutôt que d’écraser une modification locale, et nomme les fichiers en cause ; enregistrez d’abord les fichiers ouverts modifiés.',
        '**Historique du fichier** (menu **Git** de l’onglet, menu contextuel de l’éditeur, palette) : les commits qui l’ont modifié, renommages suivis. Entrée ou un double clic compare la modification d’un commit dans un onglet de comparaison ; **Comparer avec le fichier actuel** met cette version face au texte d’aujourd’hui. **Comparer avec HEAD** (menu **Git** de l’onglet, palette) montre ce qui n’est pas encore commité. Les versions anciennes sont en lecture seule.',
      ],
    },
    { type: 'h', text: 'Ouvrir dans Gitsune' },
    {
      type: 'list',
      items: [
        'Le dépôt (changement de branche, menu de la racine de l’explorateur, palette), l’**historique d’un fichier** (menu d’un fichier, menu contextuel de l’éditeur), le **blame d’une ligne**, un **commit** (historique du fichier).',
        'La **branche d’un ticket Jira** : **Créer la branche dans Gitsune** dans le détail du ticket ; Gitsune montre son dialogue de création, rien n’est créé sans vous.',
        'Le **message de commit** de l’IA : **Envoyer à Gitsune** le préremplit dans sa zone de commit, avec la clé Jira de la branche s’il ne la cite pas. Gitsune ne commite jamais seul.',
        'Sans Gitsune installé, Baku copie à la place ce qui sert (chemin, SHA, nom de branche, message) et le dit.',
      ],
    },
    {
      type: 'tip',
      text: 'Performances : l’état est lu hors de l’interface, seulement pour les fichiers qui changent (par lots), et sur les très gros dépôts en parallèle ; la marge attend une pause dans la frappe.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Git and Gitsune',
  summary:
    'Git state in the explorer and the gutter, blame, a file’s history, switching branch, and “Open in Gitsune”.',
  keywords:
    'git gitsune status modified added deleted renamed untracked conflict explorer gutter diff head revert blame author commit sha branch ahead behind push pull history commit message jira link checkout switch branch compare revision previous version turn off integration',
  blocks: [
    {
      type: 'p',
      text: 'Baku shows what an editor needs to know about Git: the state of the files, the blame, a file’s history and the checked-out branch. Commits, staging, cloning, merging, rebasing and remotes stay in **Gitsune**, the Git application of the suite, which Baku opens at the right place. Outside a Git repository (a folder without `.git`, or under another tool), none of this shows and nothing is computed; **Settings › Editor › Git › Git integration** (or the palette) turns it all off, even in a repository.',
    },
    {
      type: 'list',
      items: [
        '**Explorer**: modified (**M**), added (**A**), deleted (**D**), renamed (**R**), untracked (**U**) or conflicted (**C**) files have a letter and a colour; a folder takes the most important state of its content. Updated on every save, and after a commit made elsewhere.',
        '**Editor gutter**: lines added, modified or deleted against HEAD, even before saving. A click (or **Show the change of the line** in the context menu) shows the text of HEAD under the change, with **Revert the change**, which asks first; the editor’s Undo brings it back. Escape closes the view.',
        '**Blame**: **Blame of the file** (context menu or palette) lists each line with its commit, author, date and message; a SHA compares the change of that commit (the previous version on the left), a line number goes to it in the editor. The annotation of the current line, at its end, is turned on in **Settings › Editor › Git** (off by default: it computes a blame per open file).',
        '**Status bar**: the branch, the commits to push (↑) and to pull (↓), an operation in progress (merge, rebase…); a click opens **Switch branch**.',
        '**Switch branch** (status bar or palette): the local then remote branches, with their last commit; a few letters filter, Enter checks out. A remote branch goes through the local branch that tracks it (created if needed). Baku refuses rather than overwrite a local change, and names the files in the way; save the modified open files first.',
        '**File history** (the tab’s **Git** menu, editor context menu, palette): the commits that changed it, renames followed. Enter or a double click compares a commit’s change in a comparison tab; **Compare with the current file** puts that version against today’s text. **Compare with HEAD** (the tab’s **Git** menu, palette) shows what is not committed yet. Old versions are read-only.',
      ],
    },
    { type: 'h', text: 'Open in Gitsune' },
    {
      type: 'list',
      items: [
        'The repository (Switch branch, menu of the explorer’s root, palette), a **file’s history** (menu of a file, editor context menu), the **blame of a line**, a **commit** (file history).',
        'The **branch of a Jira issue**: **Create the branch in Gitsune** in the issue’s detail; Gitsune shows its creation dialog, nothing is created without you.',
        'The AI’s **commit message**: **Send to Gitsune** prefills it in its commit box, with the Jira key of the branch when it does not name it. Gitsune never commits by itself.',
        'Without Gitsune installed, Baku copies what is useful instead (path, SHA, branch name, message) and says so.',
      ],
    },
    {
      type: 'tip',
      text: 'Performance: the state is read off the UI, only for the files that change (in batches), and in parallel on very large repositories; the gutter waits for a pause in the typing.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Git i Gitsune',
  summary:
    'Git stanje u istraživaču i na margini, blame, istorija fajla, promena grane i „Otvori u Gitsune-u”.',
  keywords:
    'git gitsune stanje izmenjen dodat obrisan preimenovan nepraćen konflikt istraživač margina razlika head poništi blame autor commit sha grana napred nazad push pull istorija poruka commita jira link preuzmi checkout promeni granu uporedi revizija prethodna verzija isključi integraciju',
  blocks: [
    {
      type: 'p',
      text: 'Baku prikazuje ono što editor treba da zna o Gitu: stanje fajlova, blame, istoriju fajla i preuzetu granu. Commitovi, indeks, kloniranje, spajanje, rebase i udaljeni repozitorijumi ostaju u **Gitsune-u**, Git aplikaciji paketa, koju Baku otvara na pravom mestu. Van Git repozitorijuma (fascikla bez `.git`, ili pod drugim alatom) ništa od ovoga se ne prikazuje i ništa se ne računa; **Podešavanja › Editor › Git › Git integracija** (ili paleta) isključuje sve, čak i u repozitorijumu.',
    },
    {
      type: 'list',
      items: [
        '**Istraživač**: izmenjeni (**M**), dodati (**A**), obrisani (**D**), preimenovani (**R**), nepraćeni (**U**) fajlovi ili fajlovi u konfliktu (**C**) imaju slovo i boju; folder dobija najvažnije stanje svog sadržaja. Osvežava se pri svakom čuvanju i posle commita napravljenog na drugom mestu.',
        '**Margina editora**: linije dodate, izmenjene ili obrisane u odnosu na HEAD, i pre čuvanja. Klik (ili **Prikaži izmenu linije** u kontekstnom meniju) prikazuje tekst iz HEAD-a ispod izmene, sa **Poništi izmenu**, koje traži potvrdu; komanda Opozovi u editoru je vraća. Escape zatvara prikaz.',
        '**Blame**: **Blame fajla** (kontekstni meni ili paleta) navodi svaku liniju sa njenim commitom, autorom, datumom i porukom; SHA upoređuje izmenu tog commita (prethodna verzija levo), broj linije vodi do nje u editoru. Anotacija tekuće linije, na njenom kraju, uključuje se u **Podešavanja › Editor › Git** (podrazumevano isključena: računa blame za svaki otvoren fajl).',
        '**Statusna traka**: grana, commitovi za push (↑) i za pull (↓), operacija u toku (spajanje, rebase…); klik otvara **promenu grane**.',
        '**Promena grane** (statusna traka ili paleta): lokalne pa udaljene grane, sa poslednjim commitom; nekoliko slova filtrira, Enter preuzima. Udaljena grana ide preko lokalne grane koja je prati (napravljene po potrebi). Baku odbija umesto da prepiše lokalnu izmenu i navodi fajlove koji smetaju; prvo sačuvajte izmenjene otvorene fajlove.',
        '**Istorija fajla** (meni **Git** kartice, kontekstni meni editora, paleta): commitovi koji su ga menjali, uz praćenje preimenovanja. Enter ili dupli klik upoređuje izmenu commita u kartici poređenja; **Uporedi sa trenutnim fajlom** stavlja tu verziju naspram današnjeg teksta. **Uporedi sa HEAD** (meni **Git** kartice, paleta) pokazuje šta još nije commitovano. Stare verzije su samo za čitanje.',
      ],
    },
    { type: 'h', text: 'Otvori u Gitsune-u' },
    {
      type: 'list',
      items: [
        'Repozitorijum (promena grane, meni korena istraživača, paleta), **istorija fajla** (meni fajla, kontekstni meni editora), **blame linije**, **commit** (istorija fajla).',
        '**Grana Jira zadatka**: **Napravi granu u Gitsune-u** u detaljima zadatka; Gitsune prikazuje svoj dijalog za pravljenje, ništa se ne pravi bez vas.',
        '**Poruka commita** od AI-ja: **Pošalji Gitsune-u** je popunjava u polju za commit, sa Jira ključem grane ako ga ne pominje. Gitsune nikad ne commituje sam.',
        'Bez instaliranog Gitsune-a, Baku umesto toga kopira ono što je korisno (putanju, SHA, ime grane, poruku) i to kaže.',
      ],
    },
    {
      type: 'tip',
      text: 'Performanse: stanje se čita van interfejsa, samo za fajlove koji se menjaju (u grupama), a na vrlo velikim repozitorijumima paralelno; margina čeka pauzu u kucanju.',
    },
  ],
};
