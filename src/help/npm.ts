// Help topic "npm packages": the packages of the package.json files (npm, pnpm, Yarn, Bun) in the window of the NuGet manager. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Paquets npm',
  summary:
    'Les paquets des package.json dans la fenêtre du gestionnaire NuGet : mises à jour, vulnérabilités et paquets obsolètes en évidence, installation avec npm, pnpm, Yarn ou Bun.',
  keywords:
    'npm pnpm yarn bun paquets package.json dépendances devdependencies registre npmrc mise à jour majeure mineure correctif vulnérabilité audit obsolète deprecated installer désinstaller consolider node_modules',
  blocks: [
    {
      type: 'p',
      text: '**npm : gérer les paquets…** (palette, {key:commandPalette}) ou **Gérer les paquets npm…** sur un `package.json` de l’explorateur ouvre la fenêtre du gestionnaire NuGet sur les `package.json` de l’espace de travail : chaque fichier est un projet de la **Portée**.',
    },
    {
      type: 'list',
      items: [
        '**Installés** : dépendances de chaque section (dépendance, développement, pair, optionnelle), avec la version présente dans node_modules et la plage écrite.',
        'Les **filtres** mettent en évidence les **mises à jour** (majeures, mineures, correctifs), les **vulnérabilités** par sévérité (les avis de sécurité du registre, la source de `npm audit`) et les versions **obsolètes**, avec le message de leur auteur.',
        '**Mises à jour** et **Tout mettre à jour**, **Consolider** les versions différentes entre plusieurs `package.json`, **Exporter** la liste.',
        '**Parcourir** cherche dans le registre du `.npmrc` (registres par scope et jetons compris) ; **Ajouter en** choisit la section d’un nouveau paquet.',
        'Le **gestionnaire** du projet est détecté (champ `packageManager`, sinon le fichier de verrouillage) ; ses commandes et **Installer les dépendances** se lancent dans la Sortie.',
      ],
    },
    {
      type: 'tip',
      text: 'Une mise à jour garde le préfixe de la plage écrite (`^`, `~`) ; les dépendances `workspace:`, `file:` ou git sont affichées mais pas modifiables.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'npm packages',
  summary:
    'The packages of the package.json files in the window of the NuGet manager: updates, vulnerabilities and deprecated packages highlighted, installed with npm, pnpm, Yarn or Bun.',
  keywords:
    'npm pnpm yarn bun packages package.json dependencies devdependencies registry npmrc update major minor patch vulnerability audit deprecated install uninstall consolidate node_modules',
  blocks: [
    {
      type: 'p',
      text: '**npm: manage packages…** (palette, {key:commandPalette}) or **Manage npm packages…** on a `package.json` in the explorer opens the window of the NuGet manager on the workspace’s `package.json` files: each file is a project of the **Scope**.',
    },
    {
      type: 'list',
      items: [
        '**Installed**: the dependencies of each section (dependency, development, peer, optional), with the version found in node_modules and the written range.',
        'The **filters** highlight **updates** (major, minor, patch), **vulnerabilities** by severity (the registry’s security advisories, the source of `npm audit`) and **deprecated** versions, with their author’s message.',
        '**Updates** and **Update all**, **Consolidate** the versions that differ between several `package.json` files, **Export** the list.',
        '**Browse** searches the registry of the `.npmrc` (scoped registries and tokens included); **Add as** picks the section of a new package.',
        'The project’s **package manager** is detected (the `packageManager` field, else the lock file); its commands and **Install dependencies** run in the Output panel.',
      ],
    },
    {
      type: 'tip',
      text: 'An update keeps the prefix of the written range (`^`, `~`); `workspace:`, `file:` or git dependencies are shown but not editable.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'npm paketi',
  summary:
    'Paketi iz package.json fajlova u prozoru NuGet menadžera: istaknuta ažuriranja, ranjivosti i zastareli paketi, instalacija sa npm, pnpm, Yarn ili Bun.',
  keywords:
    'npm pnpm yarn bun paketi package.json zavisnosti devdependencies registar npmrc ažuriranje glavna sporedna zakrpa ranjivost audit zastareo deprecated instaliraj deinstaliraj konsoliduj node_modules',
  blocks: [
    {
      type: 'p',
      text: '**npm: upravljanje paketima…** (paleta, {key:commandPalette}) ili **Upravljaj npm paketima…** na `package.json` u istraživaču otvara prozor NuGet menadžera nad `package.json` fajlovima radnog prostora: svaki fajl je projekat u **Opsegu**.',
    },
    {
      type: 'list',
      items: [
        '**Instalirani**: zavisnosti svake sekcije (zavisnost, razvoj, uparena, opciona), sa verzijom iz node_modules i upisanim opsegom.',
        '**Filteri** ističu **ažuriranja** (glavna, sporedna, zakrpe), **ranjivosti** po ozbiljnosti (bezbednosna upozorenja registra, izvor za `npm audit`) i **zastarele** verzije, sa porukom autora.',
        '**Ažuriranja** i **Ažuriraj sve**, **Konsoliduj** različite verzije između više `package.json` fajlova, **Izvezi** listu.',
        '**Pretraga** traži u registru iz `.npmrc` (uključujući registre po opsegu i tokene); **Dodaj kao** bira sekciju novog paketa.',
        '**Menadžer paketa** projekta se prepoznaje (polje `packageManager`, inače datoteka zaključavanja); njegove komande i **Instaliraj zavisnosti** pokreću se u Izlazu.',
      ],
    },
    {
      type: 'tip',
      text: 'Ažuriranje zadržava prefiks upisanog opsega (`^`, `~`); zavisnosti `workspace:`, `file:` ili git su prikazane, ali se ne mogu menjati.',
    },
  ],
};
