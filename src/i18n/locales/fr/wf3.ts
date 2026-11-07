/** Assistant de migration Windows Workflow Foundation 3 (ADR 0020) : panneau et vue d’un workflow. */
export const wf3 = {
  noWorkspace: 'Ouvrez une solution pour lister ses workflows WF3.',
  noProjects: 'Aucun projet Windows Workflow Foundation 3 dans cette solution.',
  noProjectsHint:
    'Les projets WF3 sont détectés à l’ouverture d’une solution .NET Framework, sauf si le réglage « MSBuild pour .NET Framework » vaut « dotnet build ».',
  projects: 'Projets WF3',
  refresh: 'Relire les projets',
  reading: 'Lecture des workflows…',
  readFailed: 'Les workflows de ce projet n’ont pas pu être lus.',
  noWorkflow: 'Aucun workflow trouvé dans ce projet.',
  counts: 'XOML : {xoml} · code : {codeOnly} · règles : {rules}',
  workflows: { one: '{count} workflow', other: '{count} workflows' },
  problems: { one: '{count} fichier illisible', other: '{count} fichiers illisibles' },
  open: 'Ouvrir le workflow',
  complexity: 'Complexité {value} sur 5',
  recommended: 'Cible recommandée : {target}',
  targets: { csharp: 'C# simple', corewf: 'CoreWF' },
  kinds: {
    sequential: 'Séquentiel',
    'state-machine': 'Machine à états',
    activity: 'Activité composite',
  },
  sources: { xoml: 'XOML', code: 'Code seul' },
  because: {
    'state-machine': 'une machine à états correspond au `StateMachine` de CoreWF',
    'long-delay': 'il attend longtemps (`Delay`) : il faut de la persistance',
    'local-service': 'il attend des événements de l’application (services locaux)',
    simple: 'son déroulement tient dans une méthode `async`',
  },
  findingsCount: { one: '{count} point à traiter', other: '{count} points à traiter' },
  view: {
    notRead: 'Ce workflow n’est pas (ou plus) dans le projet.',
    activities: 'Activités',
    tree: 'Arbre des activités de {name}',
    properties: 'Propriétés',
    noProperties: 'Aucune propriété renseignée.',
    goToSource: 'Aller à la source',
    openFile: 'Ouvrir {file}',
    data: 'Données',
    noData: 'Aucun champ ni propriété de dépendance.',
    dependencyProperty: 'propriété de dépendance',
    rules: 'Règles',
    conditions: 'Conditions déclaratives',
    findings: 'Points à traiter',
    noFindings: 'Rien à signaler : la conversion devrait être directe.',
    customActivities: 'Activités personnalisées',
    overridesExecute: '`Execute` à réécrire',
    fromAssembly: 'lue dans {assembly}',
    expandAll: 'Tout déplier',
    collapseAll: 'Tout replier',
    why: 'Pourquoi :',
    activityCount: { one: '{count} activité', other: '{count} activités' },
  },
  propertyKinds: {
    literal: 'valeur',
    bind: 'liaison',
    handler: 'gestionnaire',
    'code-condition': 'condition (code)',
    'rule-set': 'jeu de règles',
    'rule-condition': 'condition (règle)',
    type: 'type',
  },
  chaining: {
    none: 'sans chaînage',
    'update-only': 'chaînage par mises à jour explicites',
    full: 'chaînage complet',
  },
  rule: {
    priority: 'priorité {value}',
    inactive: 'inactive',
    then: 'Alors',
    else: 'Sinon',
    reevaluationNever: 'jamais réévaluée',
  },
  severity: { warning: 'Attention', info: 'Info' },
  findings: {
    'custom-activity': 'Activité personnalisée {detail} : son `Execute` est à réécrire à la main.',
    'custom-activity-binary':
      'Activité personnalisée {detail}, sans source (lue dans un assembly) : à réécrire ou à décompiler.',
    'local-service':
      'Service local {detail} : l’échange d’événements avec l’application devient un signet (CoreWF) ou une interface asynchrone (C#).',
    'long-delay': 'Attente longue ({detail}) : le workflow doit être persisté pendant l’attente.',
    'forward-chaining':
      'Jeu de règles {detail} en chaînage complet : l’ordre de priorité seul peut ne pas suffire.',
    'unsupported-activity': 'Activité {detail} sans équivalent : à reprendre à la main.',
    compensation: 'Compensation ({detail}) : à reprendre avec des blocs `try` / `catch`.',
    transaction: 'Portée transactionnelle ({detail}) : à reprendre avec `TransactionScope`.',
    'web-service': 'Activité de service web ({detail}) : à remplacer par un appel HTTP ou une API.',
    'dynamic-update': 'Mise à jour dynamique (`WorkflowChanges`) : sans équivalent.',
    'unknown-type': 'Type {detail} introuvable : ni dans les sources ni dans les références.',
    'xoml-code-beside':
      'Workflow XOML : la moitié générée de sa classe vient du compilateur WF, le code-behind seul ne compile pas.',
  },
  convert: {
    title: 'Convertir des workflows WF3',
    action: 'Convertir…',
    actionProject: 'Convertir les workflows de ce projet',
    workflows: 'Workflows à convertir',
    target: 'Cible',
    csharpHelp:
      'Du C# simple : une méthode `RunAsync` par workflow, les règles en méthodes, aucun paquet. Le code d’origine n’est pas modifié.',
    corewfHelp:
      'CoreWF (WF4 sur .NET moderne) : les activités construites en C#, les événements en signets, un hôte `WorkflowApplication` et un magasin d’instances sur fichiers. Ajoute le paquet `UiPath.Workflow` 6.0.3 (MIT).',
    packages: 'Paquets ajoutés au projet : {list}',
    name: 'Nom du nouveau projet',
    namespace: 'Espace de noms',
    directory: 'Dossier',
    directoryHelp: 'Relatif à l’espace de travail ; le projet WF3 reste en place.',
    framework: 'Framework cible',
    problems: {
      name: 'Nom de projet invalide.',
      namespace: 'Espace de noms invalide.',
      outside: 'Le dossier doit être dans l’espace de travail.',
    },
    failed: 'La conversion a échoué.',
    nothingWritten:
      'Rien n’est écrit avant l’aperçu : vous relisez chaque fichier, puis vous créez le projet.',
    generate: 'Générer l’aperçu',
    files: { one: '{count} fichier', other: '{count} fichiers' },
    filesLabel: 'Fichiers générés',
    where: 'Dans {folder}',
    kinds: {
      workflow: 'workflow',
      rules: 'règles',
      events: 'événements',
      activity: 'activité',
      support: 'type partagé',
    },
    line: 'ligne {line}',
    todosCount: {
      one: '{count} étape reste à faire à la main : elle est marquée `TODO(wf3)` dans le code et listée dans MIGRATION.md.',
      other:
        '{count} étapes restent à faire à la main : elles sont marquées `TODO(wf3)` dans le code et listées dans MIGRATION.md.',
    },
    noTodos: 'Aucune étape manuelle : la conversion est complète.',
    addToSolution: 'Ajouter le projet à la solution',
    back: 'Retour',
    create: {
      one: 'Créer le projet ({count} fichier)',
      other: 'Créer le projet ({count} fichiers)',
    },
    done: { one: '{count} fichier créé', other: '{count} fichiers créés' },
    solutionFailed: 'Le projet n’a pas pu être ajouté à la solution.',
    recordFailed: 'Le journal de migration (.baku/wf3/migration.json) n’a pas pu être écrit.',
    converted: 'Converti le {date} vers {output}',
    openReport: 'Ouvrir MIGRATION.md',
    openProject: 'Ouvrir le code converti',
    todosTitle: 'Étapes restantes',
  },
  todos: {
    'custom-activity':
      'Activité personnalisée {detail} : réécrire son `Execute` dans la méthode générée.',
    'custom-activity-binary': 'Activité personnalisée {detail}, sans source : la réécrire.',
    'local-service':
      'Service local {detail} : l’hôte doit transmettre ses événements à l’objet d’événements du workflow.',
    'long-delay': 'Attente longue ({detail}) : garder l’état du workflow pendant l’attente.',
    'forward-chaining':
      'Règles {detail} en chaînage complet : vérifier que l’ordre de priorité suffit.',
    'unsupported-activity': 'Activité {detail} sans équivalent : à écrire à la main.',
    compensation: 'Compensation ({detail}) : à reprendre avec `try` / `catch`.',
    transaction: 'Portée transactionnelle ({detail}) : à reprendre avec `TransactionScope`.',
    'web-service': 'Service web ({detail}) : à remplacer par un appel HTTP.',
    'dynamic-update': 'Mise à jour dynamique : sans équivalent.',
    'unknown-type': 'Type {detail} introuvable.',
    'xoml-code-beside': 'Workflow XOML : vérifier le code-behind repris.',
    'handler-body': 'Gestionnaire {detail} : il utilise des types WF3, son corps est commenté.',
    persistence: 'Persistance : l’état du workflow doit être conservé entre deux exécutions.',
    host: 'Hôte : démarrer le workflow avec `RunAsync` là où `WorkflowRuntime.CreateWorkflow` était appelé.',
  },
  report: {
    title: 'Migration Windows Workflow Foundation 3',
    intro: 'Workflows de {source} convertis ({kind}) dans {target}, le {date}, par Baku.',
    workflow: 'Workflow {name}',
    files: 'Fichiers générés',
    todos: 'Étapes à faire à la main',
    none: 'Aucune.',
    persistedTitle: 'Instances en cours',
    persisted:
      'Les instances WF3 déjà persistées (SqlWorkflowPersistenceService) ne peuvent pas passer au nouveau code : laissez l’ancien hôte terminer celles en cours, et démarrez les nouvelles avec le code converti (les deux cohabitent le temps de la transition).',
  },
  hosts: {
    title: 'Rapport de migration WF3',
    open: 'Rapport de migration',
    scan: 'Analyser à nouveau',
    scanning: 'Recherche du code d’hébergement…',
    scanFailed: 'Le code d’hébergement n’a pas pu être analysé.',
    export: 'Exporter en Markdown',
    adviceFor: 'Conseils pour',
    workflows: 'Workflows de la solution',
    columns: {
      workflow: 'Workflow',
      project: 'Projet',
      kind: 'Type',
      complexity: 'Complexité',
      recommended: 'Recommandé',
      status: 'État',
    },
    converted: 'Converti ({target}) le {date}',
    notConverted: 'À convertir',
    noWorkflows: 'Aucun workflow lu pour l’instant.',
    hostsTitle: 'Code d’hébergement',
    hostsIntro:
      'Où la solution démarre et pilote ses workflows WF3, et par quoi le remplacer. Chaque ligne s’ouvre dans l’éditeur.',
    noHosts: 'Aucun code d’hébergement WF3 trouvé dans les projets C# de la solution.',
    persistenceTitle: 'Instances persistées',
    persistence:
      'La solution persiste ses workflows avec SqlWorkflowPersistenceService (chaînes de connexion : {names}). Les instances en cours dans les tables `InstanceState` et `CompletedScope` ne peuvent pas passer au nouveau code : gardez l’ancien hôte le temps qu’elles se terminent, démarrez les nouvelles instances avec le code converti, puis retirez l’ancien hôte et ses tables.',
    tracking:
      'Le suivi SqlTrackingService est aussi utilisé : ses tables (`WorkflowInstance`, `ActivityInstance`, `TrackingDataItem`…) gardent l’historique ; prévoyez son archivage, CoreWF a ses propres participants de suivi.',
    intro: 'Rapport généré par Baku le {date}. Conseils de remplacement pour la cible : {target}.',
    exported: 'Rapport écrit dans {file}',
    exportFailed: 'Le rapport n’a pas pu être écrit.',
    kinds: {
      runtime: 'Création du runtime',
      'start-runtime': 'Démarrage du runtime',
      'stop-runtime': 'Arrêt du runtime',
      'create-workflow': 'Création d’une instance',
      'start-instance': 'Démarrage d’une instance',
      'instance-control': 'Pilotage d’une instance',
      'runtime-event': 'Événement du runtime',
      'add-service': 'Service du runtime',
      'external-data-exchange': 'Échange de données externes',
      'local-service-event': 'Événement d’un service local',
      'sql-persistence': 'Persistance SQL',
      'sql-tracking': 'Suivi SQL',
      scheduler: 'Planificateur',
      'dynamic-update': 'Mise à jour dynamique',
      config: 'Configuration',
      'wcf-workflow': 'Service WCF de workflow',
    },
    advice: {
      csharp: {
        runtime:
          'Plus de runtime : chaque workflow est une classe ; supprimez la création du runtime.',
        'start-runtime': 'À supprimer : rien à démarrer.',
        'stop-runtime':
          'À supprimer ; annulez les `RunAsync` en cours avec leur `CancellationToken`.',
        'create-workflow':
          '`new <Workflow>(services, events) { propriétés }` puis `await RunAsync(cancellationToken)` ; les entrées du dictionnaire deviennent des propriétés.',
        'start-instance': 'Remplacé par `await workflow.RunAsync(cancellationToken)`.',
        'instance-control':
          'Suspendre ou reprendre : à remplacer par l’annulation (`CancellationToken`) ou un état métier.',
        'runtime-event':
          '`WorkflowCompleted` : la fin de `RunAsync` ; `WorkflowTerminated` : son exception.',
        'add-service':
          'Passez le service au constructeur du workflow (ou par injection de dépendances).',
        'external-data-exchange':
          'Plus d’`ExternalDataExchangeService` : passez le service local au constructeur.',
        'local-service-event':
          'Au lieu de lever l’événement, appelez `Raise<Événement>` sur l’objet d’événements du workflow concerné.',
        'sql-persistence':
          'Pas de persistance en C# simple : le workflow vit le temps de `RunAsync` ; gardez l’état métier en base si besoin.',
        'sql-tracking': 'À remplacer par vos journaux (ILogger) aux étapes importantes.',
        scheduler: 'Inutile : `RunAsync` s’exécute sur le thread appelant, puis sur le pool.',
        'dynamic-update': 'Sans équivalent : modifiez le code et redéployez.',
        config: 'Section à supprimer de la configuration.',
        'wcf-workflow': 'À remplacer par une API (ASP.NET Core) qui appelle `RunAsync`.',
      },
      corewf: {
        runtime:
          'Remplacé par l’hôte généré `<Workflow>Host` (un `WorkflowApplication` par instance).',
        'start-runtime':
          'À supprimer ; appelez `WakeTimers()` de l’hôte au démarrage pour réveiller les délais persistés.',
        'stop-runtime': 'À supprimer : les instances inactives sont déchargées dans le magasin.',
        'create-workflow':
          '`host.Start(new <Workflow>Data { … })` ; attendez la fin avec `WhenCompletedAsync(id)`.',
        'start-instance': 'Compris dans `host.Start(…)`.',
        'instance-control':
          '`WorkflowApplication` : `Unload`, `Load`, `Terminate`, `Cancel` (via l’hôte).',
        'runtime-event': 'Événements de l’hôte : `Completed`, `Terminated`, `Idle`, `Unloaded`.',
        'add-service':
          '`host.AddExtension(service)` : les activités le récupèrent comme extension.',
        'external-data-exchange':
          '`host.AddExtension(serviceLocal)` : plus d’`ExternalDataExchangeService`.',
        'local-service-event':
          'Au lieu de lever l’événement, appelez `host.Raise<Événement>Async(instanceId, args)` (reprise du signet).',
        'sql-persistence':
          'Magasin d’instances : le `FileInstanceStore` généré, ou un magasin SQL à écrire (les tables WF3 ne sont pas réutilisables).',
        'sql-tracking': 'À remplacer par un `TrackingParticipant` CoreWF (ajouté comme extension).',
        scheduler: 'Inutile : `WorkflowApplication` planifie lui-même ses instances.',
        'dynamic-update': 'Sans équivalent : modifiez le code et redéployez.',
        config: 'Section à supprimer : l’hôte se configure dans le code.',
        'wcf-workflow':
          'À remplacer par une API (ASP.NET Core) qui démarre ou reprend les instances via l’hôte.',
      },
    },
  },
};
