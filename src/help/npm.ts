// Help topic "npm packages": the package manager of the package.json files (npm, pnpm, Yarn, Bun), like the NuGet manager. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Paquets npm',
  summary:
    'Parcourir le registre, voir les paquets installés et leurs mises à jour, installer, mettre à jour et désinstaller avec npm, pnpm, Yarn ou Bun.',
  keywords:
    'npm pnpm yarn bun paquets package.json dépendances devdependencies registre npmrc mise à jour majeure mineure correctif installer désinstaller node_modules',
  blocks: [
    {
      type: 'p',
      text: '**npm : gérer les paquets…** (palette, {key:commandPalette}) ouvre le gestionnaire du `package.json` choisi, sur le modèle du gestionnaire NuGet.',
    },
    {
      type: 'list',
      items: [
        'Le **gestionnaire** du projet est détecté : le champ `packageManager`, sinon le fichier de verrouillage (pnpm-lock.yaml, yarn.lock, bun.lockb, package-lock.json). Ses propres commandes sont lancées dans la Sortie.',
        '**Installés** : dépendances et dépendances de développement, avec la version présente dans node_modules.',
        '**Mises à jour** : majeures, mineures et correctifs ; **Tout mettre à jour** laisse les majeures de côté.',
        '**Parcourir** cherche dans le registre du `.npmrc` du projet (registres par scope et jetons compris).',
      ],
    },
    {
      type: 'tip',
      text: 'Une version obsolète est signalée avec le message de son auteur ; la plage écrite garde son préfixe (`^`, `~`).',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'npm packages',
  summary:
    'Browse the registry, see the installed packages and their updates, install, update and uninstall with npm, pnpm, Yarn or Bun.',
  keywords:
    'npm pnpm yarn bun packages package.json dependencies devdependencies registry npmrc update major minor patch install uninstall node_modules',
  blocks: [
    {
      type: 'p',
      text: '**npm: manage packages…** (palette, {key:commandPalette}) opens the manager of the chosen `package.json`, modelled on the NuGet manager.',
    },
    {
      type: 'list',
      items: [
        'The project’s **package manager** is detected: the `packageManager` field, else the lock file (pnpm-lock.yaml, yarn.lock, bun.lockb, package-lock.json). Its own commands run in the Output panel.',
        '**Installed**: dependencies and dev dependencies, with the version found in node_modules.',
        '**Updates**: majors, minors and patches; **Update all** leaves the majors aside.',
        '**Browse** searches the registry of the project’s `.npmrc` (scoped registries and tokens included).',
      ],
    },
    {
      type: 'tip',
      text: 'A deprecated version is marked with its author’s message; the written range keeps its prefix (`^`, `~`).',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'npm paketi',
  summary:
    'Pretraga registra, instalirani paketi i njihova ažuriranja, instalacija, ažuriranje i deinstalacija sa npm, pnpm, Yarn ili Bun.',
  keywords:
    'npm pnpm yarn bun paketi package.json zavisnosti devdependencies registar npmrc ažuriranje glavna sporedna zakrpa instaliraj deinstaliraj node_modules',
  blocks: [
    {
      type: 'p',
      text: '**npm: upravljanje paketima…** (paleta, {key:commandPalette}) otvara menadžer izabranog `package.json`, po uzoru na NuGet menadžer.',
    },
    {
      type: 'list',
      items: [
        '**Menadžer paketa** projekta se prepoznaje: polje `packageManager`, inače datoteka zaključavanja (pnpm-lock.yaml, yarn.lock, bun.lockb, package-lock.json). Njegove komande se pokreću u Izlazu.',
        '**Instalirani**: zavisnosti i razvojne zavisnosti, sa verzijom iz node_modules.',
        '**Ažuriranja**: glavna, sporedna i zakrpe; **Ažuriraj sve** izostavlja glavna.',
        '**Pretraga** traži u registru iz `.npmrc` projekta (uključujući registre po opsegu i tokene).',
      ],
    },
    {
      type: 'tip',
      text: 'Zastarela verzija je označena porukom autora; upisani opseg zadržava prefiks (`^`, `~`).',
    },
  ],
};
