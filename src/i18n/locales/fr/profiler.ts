/** Profiler (ADR 0012): live counters, CPU flame graph, GC heap snapshots, AI analysis. */
export const profiler = {
  group: 'Profilage',
  command: 'Profilage : ouvrir le profileur',
  commandRun: 'Profilage : lancer et profiler le projet de démarrage',
  runAndProfile: 'Lancer et profiler',
  runAndProfileTip:
    'Lance le projet de démarrage (comme Ctrl+F5), puis suit son processus dès qu’il démarre',
  waitingRun: 'Lancement de {name}…',
  cancelRun: 'Annuler',
  runNotFound: 'Le processus du programme lancé n’a pas été trouvé : choisissez-le dans la liste.',
  title: 'Profileur',
  process: 'Processus .NET',
  chooseProcess: 'Choisir un processus .NET',
  chooseHint:
    'Les applications .NET lancées sur cette machine (débogage, exécution sans débogage, un terminal) apparaissent dans la liste ; .NET Core 3.0 ou plus récent.',
  noProcess: 'Aucun processus .NET en cours',
  noProcessHint:
    'Lancez votre application (F5 ou exécution sans débogage), puis actualisez la liste.',
  unsupported: {
    group: 'Non pris en charge',
    title: 'Processus .NET vus mais non profilables',
    reasons: {
      netfx: '.NET Framework',
      'other-user': 'autre utilisateur',
      'diagnostics-disabled': 'diagnostics désactivés',
      container: 'conteneur',
      'other-tmpdir': 'autre TMPDIR',
      unreachable: 'port introuvable',
    },
    explain: {
      netfx:
        'Processus .NET Framework : il n’a pas d’EventPipe, et l’échantillonner demanderait ETW avec des droits d’administrateur (hors du périmètre du profileur).',
      'other-user':
        'Lancé par un autre utilisateur : son port de diagnostic ne s’ouvre pas à Baku. Lancez-le avec votre compte.',
      'diagnostics-disabled':
        'Lancé avec DOTNET_EnableDiagnostics=0 : son port de diagnostic est fermé. Relancez-le sans cette variable.',
      container:
        'Dans un conteneur ou un bac à sable : son port de diagnostic est dans un autre /tmp que celui de Baku.',
      'other-tmpdir':
        'Lancé avec un autre TMPDIR ({detail}) : son port de diagnostic est dans ce dossier. Lancez Baku avec le même TMPDIR.',
      unreachable:
        'Aucun port de diagnostic trouvé : le processus démarre encore, ou c’est un .NET Core antérieur à 3.0.',
    },
  },
  refresh: 'Actualiser la liste des processus',
  view: 'Vue du profileur',
  views: { counters: 'Compteurs', cpu: 'CPU', memory: 'Mémoire' },
  attaching: 'Connexion au processus…',
  attachFailed: 'Impossible de suivre ce processus',
  ended: 'Le processus s’est terminé : les dernières valeurs restent affichées.',
  climbing: '+{value} MB/min',
  climbingTip:
    'Croissance régulière sur la dernière minute : prenez deux instantanés mémoire pour voir ce qui la retient.',
  analyse: 'Analyser avec l’IA',
  aiTip:
    'Envoie un résumé (pas le profil entier) à l’assistant, qui cherche le code responsable et propose la correction',
  aiOff: 'Activez l’IA dans Réglages › IA pour analyser le profil',
  counters: {
    'cpu-usage': 'Processeur',
    'working-set': 'Mémoire du processus',
    'gc-heap-size': 'Tas managé (GC)',
    'alloc-rate': 'Allocations',
    'time-in-gc': 'Temps dans le GC',
    'gen-0-gc-count': 'GC génération 0',
    'gen-1-gc-count': 'GC génération 1',
    'gen-2-gc-count': 'GC génération 2',
    'exception-count': 'Exceptions',
    'threadpool-thread-count': 'Threads du pool',
    'threadpool-queue-length': 'File du pool de threads',
    'monitor-lock-contention-count': 'Contentions de verrous',
  },
  gpu: {
    process: 'GPU (processus)',
    device: 'GPU (carte)',
    memory: 'Mémoire GPU : {value} MB',
    sources: {
      windows:
        'Compteurs « GPU Engine » de Windows : la charge du moteur le plus occupé du processus',
      nvidia:
        'nvidia-smi : la charge de toute la carte (et la mémoire du processus s’il calcule sur elle)',
      amd: 'amdgpu (gpu_busy_percent) : la charge de toute la carte',
      macos: 'ioreg (IOAccelerator) : la charge de tout le GPU',
    },
  },
  metrics: {
    title: 'Métriques (.NET 8 ou plus récent)',
    add: 'Ajouter un meter (System.Diagnostics.Metrics)',
    remove: 'Retirer {name}',
    hint: 'Ajoutez un meter pour suivre ses instruments : durée des requêtes HTTP par route (Microsoft.AspNetCore.Hosting), connexions Kestrel, appels HttpClient, requêtes EF Core…',
    waiting: 'En attente des mesures : le meter ne publie qu’une fois utilisé par l’application.',
    p95: 'p95',
  },
  cpu: {
    record: 'Enregistrer',
    stop: 'Arrêter',
    recordJs: 'Profiler {name}',
    recordJsTip:
      'Enregistre un profil CPU de la session JavaScript déboguée (Node ou page), avec ses source maps',
    recordingJs: 'Enregistrement de {name} : {seconds} s',
    recording: 'Enregistrement : {seconds} s, {samples} échantillons',
    summary: '{seconds} s enregistrées, {samples} échantillons',
    hint: 'Enregistrez pendant que l’application fait ce qui est lent (une requête, un traitement) : le graphe de flammes montre où passe le temps.',
    failed: 'Le profilage CPU a échoué',
    mode: 'Affichage du profil',
    modes: { flame: 'Graphe de flammes', tree: 'Arbre d’appels', hotspots: 'Points chauds' },
  },
  memory: {
    take: 'Prendre un instantané',
    snapshots: 'Instantanés du tas',
    hint: 'Prenez un instantané, utilisez l’application, puis un second : la comparaison montre les types qui grossissent (une fuite). Chaque instantané déclenche un GC complet dans le processus.',
    failed: 'L’instantané mémoire a échoué',
    single: '{size} dans le tas, {objects} objets.',
    sampled: 'Grand tas : les nombres sont des estimations.',
    compared: '{seconds} s entre les deux instantanés : {before} → {after}.',
    suspects: 'Suspects de fuite : {types}.',
    noSuspect: 'Aucune croissance suspecte.',
    type: 'Type',
    count: 'Objets',
    size: 'Taille',
    countDelta: 'Δ objets',
    sizeDelta: 'Δ taille',
  },
  flame: {
    all: 'Tout',
    total: 'Total',
    self: 'Propre',
    calls: 'Appels',
    samples: 'Échantillons',
    errors: 'Erreurs',
    name: 'Méthode',
    expand: 'Déplier',
    collapse: 'Replier',
  },
  errors: {
    processNotFound: 'Le processus {subject} n’existe plus.',
    attachFailed:
      'Impossible de joindre ce processus : terminé, lancé par un autre utilisateur, .NET Framework, ou DOTNET_EnableDiagnostics=0.',
    unsupportedRuntime:
      'Ce runtime .NET ne permet pas le profilage (.NET Core 3.0 ou plus récent).',
    gcdumpFailed: 'L’instantané du tas a échoué.',
    counterSessionBusy: 'Un autre outil suit déjà les compteurs de ce processus.',
    other: 'Le profilage a échoué ({subject}).',
  },
};
