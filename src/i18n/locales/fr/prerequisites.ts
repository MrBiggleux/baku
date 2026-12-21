import type { Messages } from '../../index';

export const prerequisites: Messages['prerequisites'] = {
  intro:
    'Les outils dont Baku et vos projets ont besoin sur cette machine. Ceux qu’utilise l’espace de travail ouvert viennent en premier.',
  check: 'Vérifier à nouveau',
  checking: 'Vérification…',
  needed: 'requis par ce projet',
  states: { ok: 'installé', old: 'version trop ancienne', missing: 'absent' },
  minimum: 'version {version} ou plus récente requise',
  bundled: 'installé avec {name}',
  sdks: 'SDK installés : {versions}',
  install: 'Installer',
  update: 'Mettre à jour',
  copy: 'Copier la commande',
  copied: 'Commande copiée : collez-la dans un terminal (droits administrateur requis)',
  docs: 'Documentation de {name}',
  channel: 'Installation : {name}',
  installed: '{name} est installé',
  downloaded: 'Outils téléchargés par Baku',
  downloadedHint:
    'Serveurs de langage et débogueurs : Baku les télécharge et les vérifie lui-même à la première utilisation.',
  toolInstalled: 'téléchargé',
  toolLater: 'téléchargé à la première utilisation ({size})',
  planned: 'Rust et C/C++',
  plannedHint:
    'Projets Cargo et CMake dans le panneau Tâches, rust-analyzer et clangd de la machine pour l’éditeur (ADR 0021). Le débogage (CodeLLDB) viendra ensuite.',
  purpose: {
    dotnet:
      'Générer, exécuter et déboguer les projets .NET ; scratches C#, Entity Framework, modèles',
    node: 'Projets JavaScript et TypeScript (Angular, React, AngularJS), serveurs de langage web',
    npm: 'Scripts et dépendances des projets npm',
    pnpm: 'Projets dont les dépendances sont gérées par pnpm (pnpm-lock.yaml)',
    yarn: 'Projets dont les dépendances sont gérées par Yarn (yarn.lock)',
    git: 'Historique, état des fichiers et passage de relais à Gitsune',
    'dotnet-t4': 'Générer les modèles T4 (.tt) à l’enregistrement et avant la génération',
    'dotnet-ef': 'Migrations et mise à jour de la base (gestionnaire Entity Framework)',
    docker: 'Conteneurs et bases de données des applications .NET Aspire',
    'arduino-cli': 'Vérifier et téléverser les croquis Arduino (installé par Baku)',
    'iis-express': 'Exécuter les applications ASP.NET classiques (MVC 5, Web Forms)',
    cargo: 'Projets Rust : générer, tester, exécuter (cargo)',
    cmake: 'Projets C/C++ CMake : configurer, générer, tester',
    cpp: 'Compilateur C/C++ : Clang, GCC ou MSVC',
    'rust-analyzer': 'Complétion, navigation et diagnostics Rust (composant rustup)',
    clangd: 'Complétion, navigation et diagnostics C/C++ (LLVM)',
    wsl: 'Exécuter des projets dans une distribution Linux sous Windows',
  },
};
