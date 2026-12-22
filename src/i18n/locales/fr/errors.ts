import type { Messages } from '../../index';

/** Engine errors, by code (`baku_core::ErrorCode`, crates/baku-core/src/error.rs). */
import { aiErrors } from './aiErrors';
import { analysisErrors } from './analysisErrors';
import { connectorErrors } from './connectorErrors';
import { coverageErrors } from './coverageErrors';

export const errors: Messages['errors'] = {
  // Coded errors of the Bestiaire kit's connectors (issue #49), camelCase codes.
  ...connectorErrors,
  // Coded errors of the kit's analyses (issue #52), camelCase codes.
  ...analysisErrors,
  // Coded errors of the kit's AI layer (issue #58), camelCase codes.
  ...aiErrors,
  // Coded errors of the kit's coverage readers (issue #77), camelCase codes.
  ...coverageErrors,
  unknown: 'Erreur inattendue ({subject}).',
  withDetail: '{message} ({detail})',
  'not-found': 'Introuvable : {subject}.',
  'permission-denied': 'Accès refusé : {subject}.',
  'invalid-data': 'Contenu illisible : {subject}.',
  cancelled: 'Opération annulée ({subject}).',
  'invalid-pattern': 'Motif de recherche invalide : {subject}.',
  io: 'Lecture ou écriture impossible : {subject}.',
  internal: 'Erreur interne ({subject}).',
  network: 'Erreur réseau ({subject}).',
  timeout: '{subject} ne répond pas (délai dépassé).',
  'update-failed': 'La mise à jour a échoué ({subject}).',
  'update-checksum':
    'Le fichier téléchargé ({subject}) ne correspond pas à celui publié : il n’a pas été installé.',
  'update-signature': 'La signature de la mise à jour manque ou n’est pas valide ({subject}).',
  'outside-workspace': 'Chemin hors de l’espace de travail : {subject}.',
  'workspace-untrusted':
    'Mode restreint : Baku n’exécute pas le code de {subject} tant que ce dossier n’est pas approuvé.',
  'too-large': 'Fichier trop volumineux pour l’éditeur : {subject}.',
  'already-exists': '« {subject} » existe déjà.',
  'invalid-name': 'Nom refusé par le système : « {subject} ».',
  'into-itself': 'Un dossier ne peut pas aller dans lui-même : {subject}.',
  'git-local-changes':
    'Des modifications locales seraient écrasées en extrayant {subject} : enregistrez-les ou mettez-les de côté dans Gitsune.',
  'changed-on-disk': 'Le fichier a changé depuis l’aperçu : {subject}.',
  'trash-failed': 'Corbeille du système indisponible ({subject}).',
  'dotnet-sdk-missing': 'SDK .NET introuvable ({subject}).',
  'dotnet-host-missing': 'L’hôte .NET de Baku est introuvable : {subject}.',
  'dotnet-host-failed': 'L’hôte .NET a échoué ({subject}).',
  'dotnet-runtime-missing':
    'Le serveur de langage C# demande le runtime .NET {subject} ou plus récent : installez le SDK .NET 10 (dotnet.microsoft.com).',
  'tool-checksum':
    'Le fichier téléchargé de {subject} ne correspond pas à la version attendue : il n’a pas été installé.',
  'tool-unavailable': '{subject} n’est pas disponible pour ce système.',
  'lsp-failed': 'Le serveur de langage {subject} a échoué.',
  'node-missing':
    'Le serveur TypeScript / JavaScript et le débogueur JavaScript demandent Node.js {subject} ou plus récent : installez-le (nodejs.org), puis redémarrez le serveur ou le débogage.',
  'debug-failed': 'Le débogueur a échoué ({subject}).',
  'dotnet-command-failed': 'La commande {subject} a échoué.',
  'browser-missing':
    '{subject} est introuvable sur cette machine : installez-le, ou indiquez son exécutable (variable CHROME_PATH ou EDGE_PATH, ou « Navigateur » de la configuration).',
  'netfx-not-debuggable':
    '{subject} est un processus .NET Framework : netcoredbg ne débogue que .NET (CoreCLR). Déboguez-le avec Visual Studio, ou ciblez .NET 8 ou plus récent.',
  // Boards of the Arduino ecosystem (ADR 0019).
  'arduino-cli-missing':
    'Arduino CLI n’est pas encore installé : installez-le depuis la barre de titre.',
  'arduino-cli-failed': 'La commande Arduino CLI « {subject} » a échoué.',
  'arduino-board-missing':
    'Aucune carte n’est choisie pour le sketch {subject} : choisissez-en une dans la barre de titre pour l’aide à la saisie.',
  'arduino-core-missing':
    'Le cœur {subject} n’est pas installé : installez-le (Gestionnaire de cartes) pour l’aide à la saisie.',
  'board-not-debuggable':
    'La carte {subject} ne peut pas être déboguée : son cœur n’a pas de débogueur (cartes AVR : Uno, Mega, Nano). Déboguez une carte à puce Cortex-M, RISC-V ou ESP32 avec une sonde.',
  'chip-unknown':
    'probe-rs ne connaît pas la puce de {subject} : indiquez « chip » dans la configuration de lancement (probe-rs chip list).',
  'serial-busy':
    'Le port {subject} est déjà ouvert (Arduino IDE, un terminal ou un autre moniteur).',
  'serial-failed': 'Le port série {subject} a échoué.',
  // Rust and C/C++ (ADR 0021).
  'diagnostics-failed': 'Le profilage a échoué ({subject}).',
  'native-tool-missing':
    '{subject} est introuvable sur cette machine : installez-le depuis Réglages › Prérequis.',
  // Log sources (issue #60).
  'companion-missing':
    'Compagnon .NET de Loginu introuvable ({subject}) : installez Loginu, ou réglez son chemin dans Réglages › Logs.',
  'companion-failed': 'Le compagnon .NET a échoué ({subject}).',
  'ingest-off': 'La réception HTTP des logs est désactivée : activez-la dans Réglages › Logs.',
  // Plugins (issue #53).
  'plugin-invalid': 'Plugin refusé : {subject} n’est pas valide.',
  'plugin-incompatible': 'Le plugin {subject} demande une autre version de Baku ou de son API.',
  'plugin-denied': 'Le plugin n’a pas la permission : {subject}.',
  'plugin-disabled':
    'Le plugin {subject} n’est pas activé (ou ses permissions ne sont pas approuvées).',
  'plugin-failed': 'Le plugin {subject} a échoué ou ne répond plus.',
  'plugin-error': 'Erreur du plugin ({subject}).',
  'format-failed': '{subject} n’a pas pu mettre en forme le document.',
  'coverage-unavailable': 'Pas de couverture pour {subject}.',
  'coverage-target-missing':
    'coverlet.console a besoin de l’assembly de tests générée de {subject} : générez le projet, puis relancez.',
  'ef-probe-missing': 'La sonde Entity Framework n’est pas installée avec Baku ({subject}).',
  'ef-not-built':
    'Non compilé : {subject}. Compilez le projet de démarrage, puis relisez le modèle.',
  'tests-netfx': 'Les tests de {subject} ne peuvent pas être lancés ici.',
  /** Raisons de `tests-netfx` (projet .NET Framework au format ancien, détail codé). */
  testsNetfx: {
    'not-built':
      'Aucune assembly compilée de {subject} n’a été trouvée : compilez le projet (Visual Studio MSBuild ou vérification de compilation), puis relancez.',
    debug:
      '{subject} est un projet .NET Framework : son hôte de tests ne se débogue pas avec netcoredbg (CoreCLR seulement). Lancez les tests sans débogueur.',
    windows:
      '{subject} est un projet .NET Framework : ses tests ne s’exécutent que sous Windows (hôte de tests .NET Framework du SDK de Microsoft).',
  },
  'ef-unsupported': 'Le modèle de {subject} ne peut pas être lu sur ce système.',
  'ef-probe-failed': 'La sonde Entity Framework a échoué.',
  'ef-tool-missing': 'dotnet-ef n’est pas installé pour cet espace de travail.',
  'ef-command-failed': '{subject} a échoué.',
  'wf3-reader-missing': 'Le lecteur de workflows WF3 n’est pas installé avec Baku ({subject}).',
  'wf3-read-failed': 'La lecture des workflows de {subject} a échoué.',
  /** Raisons d’un modèle illisible ici (`ef-unsupported`, détail codé). */
  efUnsupported: {
    netfx:
      '{subject} s’exécute sur le .NET Framework : son modèle ne se lit que sous Windows. Le diagramme de classes montre ses entités en attendant.',
    'no-runtimeconfig':
      '{subject} n’est pas une application : choisissez un projet de démarrage exécutable (celui qui configure le DbContext).',
    'ef6-operation': 'Entity Framework 6 n’a pas cette commande ({subject}).',
  },
  /** Same messages when the error has no subject. */
  'source-link-missing':
    'Pas de source d’origine pour {subject} : pas de PDB, ou pas de SourceLink dedans.',
  'source-host-denied':
    'Téléchargement refusé : {subject} n’est pas un hébergeur de sources connu.',
  bare: {
    'not-found': 'Fichier ou dossier introuvable.',
    'permission-denied': 'Accès refusé par le système.',
    'invalid-data': 'Contenu illisible (encodage ou format).',
    cancelled: 'Opération annulée.',
    'invalid-pattern': 'Motif de recherche invalide.',
    io: 'Erreur de lecture ou d’écriture.',
    internal: 'Erreur interne.',
    network: 'Erreur réseau.',
    timeout: 'Le serveur ne répond pas (délai dépassé).',
    'update-failed': 'La mise à jour a échoué.',
    'update-checksum':
      'Le fichier téléchargé ne correspond pas à celui publié : il n’a pas été installé.',
    'update-signature':
      'La signature de la mise à jour manque ou n’est pas valide : elle n’a pas été installée.',
    'outside-workspace': 'Chemin hors de l’espace de travail.',
    'too-large': 'Fichier trop volumineux pour l’éditeur.',
    'already-exists': 'Un fichier ou un dossier de ce nom existe déjà.',
    'invalid-name': 'Nom refusé par le système.',
    'into-itself': 'Un dossier ne peut pas aller dans lui-même.',
    'git-local-changes': 'Des modifications locales seraient écrasées.',
    'changed-on-disk': 'Le fichier a changé depuis l’aperçu.',
    'trash-failed': 'Corbeille du système indisponible.',
    'dotnet-sdk-missing':
      'SDK .NET introuvable : installez le SDK .NET 8 ou plus récent pour l’évaluation MSBuild.',
    'dotnet-host-missing': 'L’hôte .NET de Baku est absent de l’installation.',
    'dotnet-host-failed': 'L’hôte .NET de Baku a échoué.',
    'dotnet-runtime-missing':
      'Le serveur de langage C# demande un runtime .NET plus récent : installez le SDK .NET 10.',
    'tool-checksum':
      'Le fichier téléchargé ne correspond pas à la version attendue : il n’a pas été installé.',
    'tool-unavailable': 'Outil indisponible pour ce système.',
    'lsp-failed': 'Le serveur de langage a échoué.',
    'node-missing': 'Node.js introuvable ou trop ancien : installez la version LTS (nodejs.org).',
    'debug-failed': 'Le débogueur a échoué.',
    'dotnet-command-failed': 'Une commande dotnet a échoué.',
    'browser-missing': 'Navigateur introuvable : installez Chrome ou Edge.',
    'netfx-not-debuggable':
      'Les processus .NET Framework ne peuvent pas être débogués par netcoredbg.',
    // Boards of the Arduino ecosystem (ADR 0019).
    'arduino-cli-missing': 'Arduino CLI n’est pas encore installé.',
    'arduino-cli-failed': 'Une commande Arduino CLI a échoué.',
    'arduino-board-missing': 'Aucune carte n’est choisie pour ce sketch.',
    'arduino-core-missing': 'Le cœur de la carte n’est pas installé.',
    'board-not-debuggable': 'Cette carte ne peut pas être déboguée.',
    'chip-unknown': 'probe-rs ne connaît pas la puce de cette carte.',
    'serial-busy': 'Le port série est déjà ouvert dans un autre programme.',
    'serial-failed': 'Le port série a échoué.',
    'diagnostics-failed': 'Le profilage a échoué.',
    'native-tool-missing': 'Outil Rust ou C/C++ introuvable : voir Réglages › Prérequis.',
    // Log sources (issue #60).
    'companion-missing': 'Compagnon .NET de Loginu introuvable.',
    'companion-failed': 'Le compagnon .NET a échoué.',
    'ingest-off': 'La réception HTTP des logs est désactivée.',
    // Plugins (issue #53).
    'plugin-invalid': 'Plugin refusé : manifeste ou paquet non valide.',
    'plugin-incompatible': 'Le plugin demande une autre version de Baku ou de son API.',
    'plugin-denied': 'Le plugin n’a pas cette permission.',
    'plugin-disabled': 'Le plugin n’est pas activé.',
    'plugin-failed': 'Le plugin a échoué ou ne répond plus.',
    'plugin-error': 'Erreur du plugin.',
    'format-failed': 'Le formateur n’a pas pu mettre en forme le document.',
    'source-link-missing': 'Pas de source d’origine : pas de PDB, ou pas de SourceLink dedans.',
    'source-host-denied': 'Téléchargement refusé : hébergeur de sources inconnu.',
    'coverage-unavailable': 'Pas de couverture pour ce projet.',
    'coverage-target-missing': 'L’assembly de tests générée est introuvable.',
    'ef-probe-missing': 'La sonde Entity Framework n’est pas installée avec Baku.',
    'ef-not-built': 'Le projet de démarrage n’est pas compilé.',
    'tests-netfx': 'Ces tests ne peuvent pas être lancés ici.',
    'ef-unsupported': 'Le modèle ne peut pas être lu sur ce système.',
    'ef-probe-failed': 'La sonde Entity Framework a échoué.',
    'ef-tool-missing': 'dotnet-ef n’est pas installé pour cet espace de travail.',
    'ef-command-failed': 'La commande Entity Framework a échoué.',
    'wf3-reader-missing': 'Le lecteur de workflows WF3 n’est pas installé avec Baku.',
    'wf3-read-failed': 'La lecture des workflows a échoué.',
  },
};
