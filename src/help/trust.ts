// Help topic "Trusted folders" (ADR 0023): the question on opening a folder, restricted mode, the
// decisions. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts
// and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Dossiers approuvés',
  summary:
    'Baku n’exécute le code d’un dossier qu’après votre accord ; en mode restreint, il se contente de le lire et de le modifier.',
  keywords:
    'confiance sécurité mode restreint approuver dossier inconnu dépôt cloné zip téléchargé malveillant exécuter trust workspace restricted',
  blocks: [
    {
      type: 'p',
      text: 'Ouvrir un dépôt dans un environnement de développement peut suffire à en exécuter le code : cibles MSBuild, scripts de compilation, serveur TypeScript placé dans `node_modules`… Au premier affichage d’un dossier, Baku demande donc si vous lui faites confiance.',
    },
    { type: 'h', text: 'Mode restreint' },
    {
      type: 'list',
      items: [
        '**Disponible** : lire, rechercher, modifier et enregistrer les fichiers, l’état Git, la coloration, l’assistance TypeScript, Angular, HTML, CSS et JSON avec les serveurs fournis par Baku.',
        '**Refusé** : compiler, tester, déboguer, lancer une tâche ou un terminal, restaurer des paquets, mettre en forme avec Prettier ou `dotnet format`, l’assistance C#, Rust, C/C++ et Arduino, l’évaluation MSBuild des projets.',
        'La barre d’état affiche **Mode restreint** : un clic rouvre la question.',
      ],
    },
    { type: 'h', text: 'Vos décisions' },
    {
      type: 'list',
      items: [
        'Une décision vaut pour le dossier et tout ce qu’il contient ; la plus proche l’emporte. La case de la fenêtre l’étend au dossier qui regroupe vos projets.',
        'Un dossier téléchargé depuis Internet (marque de Windows ou de macOS) donne lieu à une question même dans un dossier approuvé.',
        'La liste est dans **Réglages › Général › Dossiers approuvés** ; **Confiance accordée à ce dossier…** ({key:commandPalette}) revient sur celle de l’espace de travail.',
      ],
    },
    {
      type: 'tip',
      text: 'Faire confiance à un dossier permet à son code de tout faire en votre nom : lire vos fichiers, vos jetons, accéder au réseau. En cas de doute, restez en mode restreint.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Trusted folders',
  summary:
    'Baku only runs the code of a folder once you agree; in restricted mode, it reads and edits it, no more.',
  keywords:
    'trust security restricted mode unknown folder cloned repository downloaded zip malicious run code workspace approve',
  blocks: [
    {
      type: 'p',
      text: 'Opening a repository in a development environment can be enough to run its code: MSBuild targets, build scripts, a TypeScript server put in `node_modules`… The first time a folder is shown, Baku therefore asks whether you trust it.',
    },
    { type: 'h', text: 'Restricted mode' },
    {
      type: 'list',
      items: [
        '**Available**: reading, searching, editing and saving files, the Git state, highlighting, TypeScript, Angular, HTML, CSS and JSON assistance with the servers Baku provides.',
        '**Refused**: building, testing, debugging, running a task or a terminal, restoring packages, formatting with Prettier or `dotnet format`, C#, Rust, C/C++ and Arduino assistance, the MSBuild evaluation of the projects.',
        'The status bar shows **Restricted mode**: a click opens the question again.',
      ],
    },
    { type: 'h', text: 'Your decisions' },
    {
      type: 'list',
      items: [
        'A decision applies to the folder and everything it contains; the nearest one wins. The box of the window extends it to the folder that holds your projects.',
        'A folder downloaded from the internet (mark of Windows or macOS) is asked about even inside a trusted folder.',
        'The list is in **Settings › General › Trusted folders**; **Trust of this folder…** ({key:commandPalette}) reviews the one of the workspace.',
      ],
    },
    {
      type: 'tip',
      text: 'Trusting a folder lets its code do anything in your name: read your files and tokens, use the network. When in doubt, stay in restricted mode.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Folderi od poverenja',
  summary:
    'Baku pokreće kod iz foldera tek kada se složite; u ograničenom režimu ga samo čita i menja.',
  keywords:
    'poverenje bezbednost ograničeni režim nepoznat folder klonirano skladište preuzet zip zlonameran pokretanje koda trust restricted',
  blocks: [
    {
      type: 'p',
      text: 'Otvaranje skladišta u razvojnom okruženju može biti dovoljno da se pokrene njegov kod: MSBuild ciljevi, skripte za izgradnju, TypeScript server ubačen u `node_modules`… Zato Baku pri prvom prikazu foldera pita da li mu verujete.',
    },
    { type: 'h', text: 'Ograničeni režim' },
    {
      type: 'list',
      items: [
        '**Dostupno**: čitanje, pretraga, izmena i čuvanje fajlova, stanje Gita, bojenje, pomoć za TypeScript, Angular, HTML, CSS i JSON sa serverima koje obezbeđuje Baku.',
        '**Odbijeno**: izgradnja, testovi, otklanjanje grešaka, pokretanje zadatka ili terminala, obnavljanje paketa, formatiranje pomoću Prettiera ili `dotnet format`, pomoć za C#, Rust, C/C++ i Arduino, MSBuild evaluacija projekata.',
        'Statusna traka prikazuje **Ograničeni režim**: klik ponovo otvara pitanje.',
      ],
    },
    { type: 'h', text: 'Vaše odluke' },
    {
      type: 'list',
      items: [
        'Odluka važi za folder i sve što sadrži; najbliža ima prednost. Polje u prozoru je proširuje na folder u kojem su vaši projekti.',
        'Za folder preuzet sa interneta (oznaka sistema Windows ili macOS) pitanje se postavlja i unutar foldera od poverenja.',
        'Spisak je u **Podešavanja › Opšte › Folderi od poverenja**; **Poverenje u ovaj folder…** ({key:commandPalette}) menja odluku za radni prostor.',
      ],
    },
    {
      type: 'tip',
      text: 'Kada verujete folderu, njegov kod može sve u vaše ime: da čita vaše fajlove i tokene i da koristi mrežu. Ako niste sigurni, ostanite u ograničenom režimu.',
    },
  ],
};
