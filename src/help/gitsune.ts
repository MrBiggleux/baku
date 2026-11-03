// Help topic of the Git integration and the Gitsune hand-off (issue #75), in the three languages
// (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Git et Gitsune',
  summary:
    'État Git dans l’explorateur et la marge, blame, branche dans la barre d’état, et « Ouvrir dans Gitsune ».',
  keywords:
    'git gitsune statut modifié ajouté supprimé renommé non suivi conflit explorateur marge gutter différence head annuler revert blame auteur commit sha branche avance retard pousser tirer historique message de commit jira lien',
  blocks: [
    {
      type: 'p',
      text: 'Baku montre ce qu’un éditeur doit savoir de Git ; l’historique, les branches, les commits et la fusion restent dans **Gitsune**, l’application Git de la suite, que Baku ouvre au bon endroit. Hors d’un dépôt, rien de tout cela ne s’affiche (et rien n’est calculé).',
    },
    {
      type: 'list',
      items: [
        '**Explorateur** : les fichiers modifiés (**M**), ajoutés (**A**), supprimés (**D**), renommés (**R**), non suivis (**U**) ou en conflit (**C**) ont une lettre et une couleur ; un dossier prend l’état le plus important de son contenu. Mis à jour à chaque enregistrement, et après un commit fait ailleurs.',
        '**Marge de l’éditeur** : lignes ajoutées, modifiées ou supprimées par rapport à HEAD, y compris avant d’enregistrer. Un clic (ou **Afficher la modification de la ligne** dans le menu contextuel) montre le texte de HEAD sous la modification, avec **Annuler la modification**, qui demande confirmation ; la commande Annuler de l’éditeur revient en arrière. Échap ferme la vue.',
        '**Blame** : **Blame du fichier** (menu contextuel ou palette) liste chaque ligne avec son commit, son auteur, sa date et son message ; un SHA ouvre le commit dans Gitsune, un numéro de ligne y va dans l’éditeur. L’annotation de la ligne courante, à sa fin, s’active dans **Réglages › Éditeur › Git** (désactivée par défaut : elle calcule un blame par fichier ouvert).',
        '**Barre d’état** : la branche, les commits à pousser (↑) et à tirer (↓), une opération en cours (fusion, rebase…) ; un clic ouvre le dépôt dans Gitsune.',
      ],
    },
    { type: 'h', text: 'Ouvrir dans Gitsune' },
    {
      type: 'list',
      items: [
        'Le dépôt (barre d’état, menu de la racine de l’explorateur, palette), l’**historique d’un fichier** (menu d’un fichier, menu contextuel de l’éditeur), le **blame d’une ligne**, un **commit** (vue du blame).',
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
    'Git state in the explorer and the gutter, blame, branch in the status bar, and “Open in Gitsune”.',
  keywords:
    'git gitsune status modified added deleted renamed untracked conflict explorer gutter diff head revert blame author commit sha branch ahead behind push pull history commit message jira link',
  blocks: [
    {
      type: 'p',
      text: 'Baku shows what an editor needs to know about Git; history, branches, commits and merging stay in **Gitsune**, the Git application of the suite, which Baku opens at the right place. Outside a repository, none of this shows (and nothing is computed).',
    },
    {
      type: 'list',
      items: [
        '**Explorer**: modified (**M**), added (**A**), deleted (**D**), renamed (**R**), untracked (**U**) or conflicted (**C**) files have a letter and a colour; a folder takes the most important state of its content. Updated on every save, and after a commit made elsewhere.',
        '**Editor gutter**: lines added, modified or deleted against HEAD, even before saving. A click (or **Show the change of the line** in the context menu) shows the text of HEAD under the change, with **Revert the change**, which asks first; the editor’s Undo brings it back. Escape closes the view.',
        '**Blame**: **Blame of the file** (context menu or palette) lists each line with its commit, author, date and message; a SHA opens the commit in Gitsune, a line number goes to it in the editor. The annotation of the current line, at its end, is turned on in **Settings › Editor › Git** (off by default: it computes a blame per open file).',
        '**Status bar**: the branch, the commits to push (↑) and to pull (↓), an operation in progress (merge, rebase…); a click opens the repository in Gitsune.',
      ],
    },
    { type: 'h', text: 'Open in Gitsune' },
    {
      type: 'list',
      items: [
        'The repository (status bar, menu of the explorer’s root, palette), a **file’s history** (menu of a file, editor context menu), the **blame of a line**, a **commit** (blame view).',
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
    'Git stanje u istraživaču i na margini, blame, grana u statusnoj traci i „Otvori u Gitsune-u”.',
  keywords:
    'git gitsune stanje izmenjen dodat obrisan preimenovan nepraćen konflikt istraživač margina razlika head poništi blame autor commit sha grana napred nazad push pull istorija poruka commita jira link',
  blocks: [
    {
      type: 'p',
      text: 'Baku prikazuje ono što editor treba da zna o Gitu; istorija, grane, commitovi i spajanje ostaju u **Gitsune-u**, Git aplikaciji paketa, koju Baku otvara na pravom mestu. Van repozitorijuma ništa od ovoga se ne prikazuje (i ništa se ne računa).',
    },
    {
      type: 'list',
      items: [
        '**Istraživač**: izmenjeni (**M**), dodati (**A**), obrisani (**D**), preimenovani (**R**), nepraćeni (**U**) fajlovi ili fajlovi u konfliktu (**C**) imaju slovo i boju; folder dobija najvažnije stanje svog sadržaja. Osvežava se pri svakom čuvanju i posle commita napravljenog na drugom mestu.',
        '**Margina editora**: linije dodate, izmenjene ili obrisane u odnosu na HEAD, i pre čuvanja. Klik (ili **Prikaži izmenu linije** u kontekstnom meniju) prikazuje tekst iz HEAD-a ispod izmene, sa **Poništi izmenu**, koje traži potvrdu; komanda Opozovi u editoru je vraća. Escape zatvara prikaz.',
        '**Blame**: **Blame fajla** (kontekstni meni ili paleta) navodi svaku liniju sa njenim commitom, autorom, datumom i porukom; SHA otvara commit u Gitsune-u, broj linije vodi do nje u editoru. Anotacija tekuće linije, na njenom kraju, uključuje se u **Podešavanja › Editor › Git** (podrazumevano isključena: računa blame za svaki otvoren fajl).',
        '**Statusna traka**: grana, commitovi za push (↑) i za pull (↓), operacija u toku (spajanje, rebase…); klik otvara repozitorijum u Gitsune-u.',
      ],
    },
    { type: 'h', text: 'Otvori u Gitsune-u' },
    {
      type: 'list',
      items: [
        'Repozitorijum (statusna traka, meni korena istraživača, paleta), **istorija fajla** (meni fajla, kontekstni meni editora), **blame linije**, **commit** (prikaz blame-a).',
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
