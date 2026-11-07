/** Settings › Prerequisites: the tools Baku and the projects need. */
export const prerequisites = {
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
  planned: 'Prise en charge prévue : Rust et C/C++',
  plannedHint:
    'Baku les détecte déjà ; leur prise en charge (projets Cargo et CMake, rust-analyzer, clangd, CodeLLDB) est planifiée (ADR 0020).',
  purpose: {
    dotnet:
      'Générer, exécuter et déboguer les projets .NET ; scratches C#, Entity Framework, modèles',
    node: 'Projets JavaScript et TypeScript (Angular, React, AngularJS), serveurs de langage web',
    npm: 'Scripts et dépendances des projets npm',
    pnpm: 'Projets dont les dépendances sont gérées par pnpm (pnpm-lock.yaml)',
    yarn: 'Projets dont les dépendances sont gérées par Yarn (yarn.lock)',
    git: 'Historique, état des fichiers et passage de relais à Gitsune',
    'dotnet-ef': 'Migrations et mise à jour de la base (gestionnaire Entity Framework)',
    docker: 'Conteneurs et bases de données des applications .NET Aspire',
    'arduino-cli': 'Vérifier et téléverser les croquis Arduino (installé par Baku)',
    'iis-express': 'Exécuter les applications ASP.NET classiques (MVC 5, Web Forms)',
    cargo: 'Projets Rust : cargo, rust-analyzer (prise en charge prévue)',
    cmake: 'Projets C/C++ CMake (prise en charge prévue)',
    cpp: 'Compilateur C/C++ : Clang, GCC ou MSVC (prise en charge prévue)',
    wsl: 'Exécuter des projets dans une distribution Linux sous Windows',
  },
};
