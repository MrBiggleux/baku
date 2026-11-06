/** Changement du framework cible d'une solution (issue #36) : fenêtre, commandes, notifications. */
export const retarget = {
  title: 'Changer le framework cible',
  menu: 'Changer le framework cible…',
  commands: {
    solution: 'Solution : changer le framework cible…',
    project: 'Projet : changer le framework cible…',
  },
  propertiesLink: 'Changer le framework de plusieurs projets…',
  target: 'Framework cible',
  families: {
    net: '.NET',
    netstandard: '.NET Standard',
    netfx: '.NET Framework',
    other: 'Autres',
  },
  sdkOf: 'SDK {version}',
  sdkMissing: 'SDK absent',
  mode: {
    label: 'Application aux projets',
    upgrade: 'Même famille',
    upgradeTip:
      'Remplace les frameworks de la même famille que la cible (net8.0 → net10.0) et garde les autres (netstandard2.0)',
    replace: 'Remplacer',
    replaceTip: 'Ne garde que la cible',
    add: 'Ajouter',
    addTip: 'Ajoute la cible aux frameworks du projet (multi-ciblage)',
  },
  projects: 'Projets',
  loading: 'Lecture des projets…',
  loadFailed: 'Lecture des projets impossible',
  checking: 'Vérification des paquets…',
  checkFailed: 'Vérification des paquets impossible : {error}',
  becomes: 'devient',
  shared: {
    one: 'commun avec {count} projet',
    other: 'commun avec {count} projets',
  },
  status: {
    unchanged: 'Déjà sur {target}',
    otherFamily: 'Aucun framework de la famille de {target}',
    legacyConversion:
      'Projet sans SDK (.NET Framework) : passer à {target} demande de le convertir en projet SDK, une autre étape que cet outil ne fait pas.',
    legacyMulti: 'Un projet sans SDK n’a qu’un framework : choisissez « Remplacer ».',
    conflict:
      'Défini au même endroit qu’un projet qui recevrait d’autres frameworks : à changer à la main.',
    error: 'Projet illisible : {error}',
  },
  problems: {
    expression: 'Valeur calculée ({raw}) : à changer à la main',
    conditioned: 'Définition conditionnée ({condition}) : à changer à la main',
    'not-defined': 'Framework défini nulle part dans l’espace de travail',
    sdk: 'Framework fixé par le SDK',
    global: 'Framework passé en propriété globale',
    'not-netfx': 'Projet sans SDK qui ne cible pas le .NET Framework',
  },
  notes: {
    langDefault: 'Version de C# par défaut : {from} → {to}',
    langPinned:
      'LangVersion {version} est conservé (par défaut avec ce framework : C# {defaultVersion})',
    nullable:
      'Nullable est activé : ce framework n’a pas les attributs de nullabilité (avertissements possibles)',
    packagesConfig:
      'packages.config suit le framework ; les paquets dont les fichiers changent sont marqués à réinstaller',
    wf3: 'Windows Workflow Foundation 3 : System.Workflow.* est obsolète dans le .NET Framework 4.x mais toujours présent (avertissements du compilateur seulement)',
  },
  packages: {
    incompatible: 'Aucun fichier pour {frameworks}',
    fallback: 'Seulement des fichiers .NET Framework pour {frameworks} (NU1701)',
    condition: 'Référencé seulement pour {frameworks}, qui disparaît',
    unknown: 'Compatibilité inconnue (paquet non restauré)',
    update: 'Mettre à jour en {version}',
    aligned: 'Aligner sur {version}',
    noUpdate: 'aucune version compatible',
    reinstall: 'à réinstaller',
    central: 'version centrale',
  },
  sdk: {
    noSdk:
      'Aucun SDK .NET installé ne génère .NET {required} (le plus récent : {newest}) : installez le SDK .NET {required} ou plus récent.',
    noSdkAtAll:
      'Aucun SDK .NET installé : .NET {required} demande le SDK .NET {required} ou plus récent.',
    globalJson:
      'global.json fixe le SDK {pinned} (rollForward : {rollForward}) : .NET {required} demande un SDK {required} ou plus récent.',
    update: 'Passer global.json au SDK {version}',
  },
  summary: {
    none: 'Aucun projet à changer',
    projects: { one: '{count} projet', other: '{count} projets' },
    files: { one: '{count} fichier modifié', other: '{count} fichiers modifiés' },
    problems: {
      one: '{count} paquet sans fichiers pour la cible',
      other: '{count} paquets sans fichiers pour la cible',
    },
  },
  apply: 'Passer à {target}',
  applied: {
    one: '{target} : {count} projet changé',
    other: '{target} : {count} projets changés',
  },
  written: { one: '{count} fichier écrit.', other: '{count} fichiers écrits.' },
  reinstall: {
    one: '{count} paquet à réinstaller (packages.config) : {packages}',
    other: '{count} paquets à réinstaller (packages.config) : {packages}',
  },
  legacyLeft: {
    one: '{count} projet sans SDK (.NET Framework) n’est pas changé : le convertir en projet SDK est une autre étape.',
    other:
      '{count} projets sans SDK (.NET Framework) ne sont pas changés : les convertir en projets SDK est une autre étape.',
  },
  failed: 'Le framework n’a pas été changé : les fichiers sont restés tels quels',
};
