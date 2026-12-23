import type { HelpContent } from './types';
import { fr as ai } from './ai';
import { fr as groups } from './editorGroups';
import { fr as integrations } from './integrations';
import { fr as git } from './gitsune';
import { fr as logs } from './logs';
import { fr as logSources } from './logSources';
import { fr as resources } from './resources';
import { fr as patterns } from './patterns';
import { fr as notifications } from './notifications';
import { fr as outline } from './outline';
import { fr as decompiled } from './decompiled';
import { fr as languages } from './languages';
import { fr as coverage } from './coverage';
import { fr as ef } from './ef';
import { fr as boards } from './boards';
import { fr as serial } from './serial';
import { fr as migrate } from './migrate';
import { fr as aspire } from './aspire';
import { fr as scratch } from './scratch';
import { fr as notes } from './notes';
import { fr as stack } from './stack';
import { fr as devtools } from './devtools';
import { fr as npm } from './npm';
import { fr as trust } from './trust';
import { fr as styles } from './styles';
import { fr as native } from './native';
import { fr as t4 } from './t4';
import { fr as profiler } from './profiler';
import { fr as legacy } from './legacy';
import { fr as preview } from './preview';
import { fr as prerequisites } from './prerequisites';
import { fr as whitespace } from './whitespace';
import { fr as wf3 } from './wf3';

/** Example of `.baku/launch.json` (debug topic; the same in every language). */
const LAUNCH_EXAMPLE = `{
  "version": 1,
  "configurations": [
    { "name": "API", "type": "dotnet", "project": "src/Shop.Api/Shop.Api.csproj", "profile": "https" },
    { "name": "ng serve", "type": "node", "npmScript": "start", "cwd": "web" },
    { "name": "Chrome", "type": "chrome", "url": "http://localhost:4200", "webRoot": "web" }
  ],
  "compounds": [{ "name": "API + web", "configurations": ["API", "ng serve", "Chrome"] }]
}`;

/** Help in French (reference language: same topics and same blocks in en.ts and sr.ts). */

export const fr: HelpContent = {
  gestures: [
    ['Fermer un onglet d’espace de travail', 'clic du milieu, ou Suppr sur l’onglet'],
    ['Passer d’un onglet à l’autre (espaces de travail, panneaux)', 'flèches gauche et droite'],
    ['Menu d’un onglet ou d’un panneau', 'clic droit, touche Menu ou Maj+F10'],
    ['Redimensionner une zone ou un groupe de panneaux', 'glisser la poignée, ou ses flèches'],
    ['Taille d’origine d’une zone', 'double-clic sur la poignée'],
    ['Fermer une fenêtre, un menu ou la palette', 'Échap'],
  ],
  topics: {
    start: {
      title: 'Premiers pas',
      summary:
        'Ouvrir un dossier, une solution ou un projet, et se repérer dans la page d’accueil.',
      keywords:
        'ouvrir dossier solution sln slnx csproj projet accueil récents démarrage démonstration démo barre d’état liste de raccourcis barre des tâches jump list dock macos',
      blocks: [
        {
          type: 'p',
          text: 'Baku est un environnement de développement libre, rapide et local pour **.NET** et le **Web**. Tout reste sur votre machine : vos espaces de travail, vos réglages et votre disposition des panneaux.',
        },
        { type: 'h', text: 'Ouvrir un espace de travail' },
        {
          type: 'steps',
          items: [
            'Cliquez sur **Ouvrir un dossier** pour travailler sur un dossier quelconque, ou sur **Ouvrir une solution ou un projet** pour choisir un fichier `.sln`, `.slnx` ou `.csproj`. Les deux boutons sont sur la page d’accueil, dans la barre de titre et dans l’explorateur d’un onglet vide. Un dossier convient à une application seulement front-end (Angular, React…) : aucune solution n’est évaluée.',
            'Une solution déjà ouverte peut aussi l’être comme simple dossier : **Ouvrir le dossier seul (sans la solution)**, au menu de la solution dans l’explorateur ou dans la palette. À l’inverse, dans un dossier, **Ouvrir comme espace de travail** (menu d’un `.sln`, `.slnx` ou `.csproj`) ouvre cette solution ou ce projet.',
            'L’espace de travail s’ouvre dans son propre [onglet](#tabs) : son nom, son chemin et les raccourcis utiles s’affichent au centre.',
            'La **barre d’état**, en bas, rappelle le type d’espace (dossier, solution, projet), son nom, le nombre de projets et la configuration de build.',
          ],
        },
        { type: 'h', text: 'Page d’accueil' },
        {
          type: 'list',
          items: [
            'Elle s’affiche dans un onglet vide : au premier démarrage, ou après {key:newWorkspaceTab}.',
            '**Récents** : les derniers espaces de travail ouverts, avec leur chemin et la date d’ouverture. Un clic les rouvre ; la croix les retire de la liste (sans rien supprimer sur le disque).',
            'Sous Windows, les mêmes espaces de travail figurent dans la **liste de raccourcis** (clic droit sur le bouton de Baku dans la barre des tâches ou sur son entrée du menu Démarrer), sous **Espaces de travail récents** : un clic l’ouvre dans Baku, dans un nouvel onglet s’il est déjà lancé. **Supprimer de cette liste** le retire aussi de la page d’accueil.',
            'Sous macOS, ils figurent dans le menu de Baku dans le **Dock** (clic droit sur son icône, ou clic long) : un clic l’ouvre dans Baku. Leur nombre suit celui des éléments récents réglé dans macOS (Réglages Système › Bureau et Dock), 10 par défaut.',
            'La version installée est indiquée sous le nom de Baku ; ses nouveautés sont dans les [notes de version](#releases).',
          ],
        },
        { type: 'h', text: 'Mode démonstration' },
        {
          type: 'p',
          text: 'Lancé dans un navigateur plutôt que comme application, Baku fonctionne en **mode démonstration** : les espaces de travail sont simulés (Contoso.Shop, Fabrikam.Logging…) et les boutons d’ouverture sont désactivés. Ouvrez un espace de la liste **Récents** pour découvrir l’interface.',
        },
        {
          type: 'tip',
          text: 'Ouvrez un fichier de l’[Explorateur](#explorer) pour le modifier au centre de la fenêtre, avec les [serveurs de langage](#intelligence) de C# et de TypeScript. Toutes les actions sont aussi dans la [palette de commandes](#commands) ({key:commandPalette}).',
        },
      ],
    },
    tabs: {
      title: 'Onglets des espaces de travail',
      summary: 'Un onglet par espace de travail, en haut de la fenêtre, rouverts au démarrage.',
      keywords:
        'onglet onglets nouvel fermer suivant précédent réordonner glisser clic du milieu restaurer démarrage solution renommer nom alias',
      blocks: [
        {
          type: 'p',
          text: 'Chaque espace de travail (dossier, solution ou projet) a son **onglet** dans la barre de titre, comme les projets dans Rider. Ouvrir un espace déjà ouvert ramène simplement à son onglet : jamais deux onglets pour la même solution.',
        },
        { type: 'h', text: 'Ouvrir et fermer' },
        {
          type: 'list',
          items: [
            '**Nouvel onglet** : le bouton **+** à droite des onglets, ou {key:newWorkspaceTab}. Il affiche la [page d’accueil](#start) ; l’espace que vous y ouvrez prend sa place.',
            '**Fermer** : la croix de l’onglet, un **clic du milieu**, ou {key:closeWorkspaceTab} pour l’onglet actif. Fermer le dernier onglet laisse la page d’accueil.',
            '**Clic droit** sur un onglet : nouvel onglet, renommer, fermer cet onglet, fermer les autres.',
            '**Onglet suivant** : {key:nextWorkspaceTab} ; **précédent** : {key:previousWorkspaceTab}.',
          ],
        },
        { type: 'h', text: 'Réorganiser' },
        {
          type: 'p',
          text: '**Glissez** un onglet vers la gauche ou la droite : un repère montre où il sera déposé.',
        },
        { type: 'h', text: 'Renommer' },
        {
          type: 'list',
          items: [
            '**Double-clic** sur un onglet, **F2** quand il a le focus, **Renommer l’espace de travail…** de son menu ou de la palette : le nom se modifie sur place, **Entrée** valide, **Échap** annule. Ce nom n’existe que dans Baku (onglet, page d’accueil, barre d’état) : rien ne change sur le disque, et l’infobulle de l’onglet rappelle le nom d’origine.',
            '**Rétablir le nom** (menu de l’onglet), ou un nom vide, rend son propre nom à l’espace de travail.',
            'Pour renommer le fichier `.sln` ou `.slnx` lui-même : **Renommer la solution…** ({key:renameFile}) sur la solution, dans l’[explorateur](#explorer).',
          ],
        },
        { type: 'h', text: 'Au clavier' },
        {
          type: 'list',
          items: [
            'Les **flèches gauche et droite** passent d’un onglet à l’autre quand l’un d’eux a le focus.',
            '**Suppr** ferme l’onglet qui a le focus ; la **touche Menu** ou **Maj+F10** ouvre son menu.',
          ],
        },
        {
          type: 'tip',
          text: 'Les onglets ouverts sont **rouverts au démarrage**, dans le même ordre, avec le même onglet actif ; chaque espace de travail est relu pour tenir compte des fichiers modifiés entre-temps.',
        },
        { type: 'h', text: 'Un seul espace à la fois' },
        {
          type: 'p',
          text: 'Préférez une fenêtre à un seul espace de travail ? **Réglages › Général › Onglets d’espaces de travail** ({key:settings}) : désactivé, ouvrir une solution remplace celle de l’onglet en cours, et les autres onglets sont fermés.',
        },
      ],
    },
    explorer: {
      title: 'Explorateur',
      summary:
        'La solution et ses projets, ou les fichiers du dossier, avec une icône par type de fichier.',
      keywords:
        'attacher dossier attaché détacher rider front-end explorateur solution projet fichiers dossier icônes arborescence ignorés git bin obj node_modules dépendances paquets nuget frameworks références msbuild sdk disque modifié recharger synchronisation nouveau fichier modèle classe interface record enum composant angular renommer supprimer corbeille couper copier coller déplacer glisser terminal chemin révéler finder',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Explorateur** montre l’espace de travail de l’onglet actif. Chaque onglet garde son propre arbre (dossiers dépliés, sélection).',
        },
        {
          type: 'p',
          text: 'Les **fichiers liés sont imbriqués** sous leur fichier principal, comme dans Visual Studio et Rider : `Designer.cs` et cultures sous le `.resx`, `appsettings.*.json` sous `appsettings.json`, `.xaml.cs`, `.razor.css`, `.min.js`, fichiers Angular sous leur composant, verrous sous `package.json`… Le `DependentUpon` des projets et les fichiers `.filenesting.json` de Visual Studio (solution, puis projet) s’appliquent aussi. **→** déplie un fichier imbriquant, un clic l’ouvre ; le bouton d’imbrication de la barre (ou les Paramètres) affiche tout à plat. Renommer, déplacer ou supprimer un fichier propose de faire de même avec ses fichiers imbriqués.',
        },
        {
          type: 'p',
          text: 'L’explorateur suit le disque : ce qu’un autre programme crée, renomme ou supprime apparaît aussitôt, un fichier ouvert modifié ailleurs est rechargé et, si vous l’avez modifié, l’éditeur demande quelle version garder.',
        },
        {
          type: 'p',
          text: 'Dans la vue **Solution**, les éléments sont triés par nom : dossiers de solution, puis projets, puis éléments de solution. Le bouton **A→Z** de la barre de l’explorateur revient à l’ordre du fichier `.sln`.',
        },
        { type: 'h', text: 'Deux vues' },
        {
          type: 'list',
          items: [
            '**Solution** : la solution, ses dossiers de solution et ses projets, comme dans Rider ou Visual Studio. Un projet déplié montre les fichiers de son dossier.',
            '**Fichiers** : le dossier tel qu’il est sur le disque. Un dossier ouvert seul (sans solution) s’affiche toujours ainsi.',
          ],
        },
        { type: 'h', text: 'Dépendances (MSBuild)' },
        {
          type: 'p',
          text: 'Les projets s’affichent tout de suite ; un instant plus tard, MSBuild (celui du **SDK .NET** installé) les évalue en arrière-plan. Chaque projet C#, F# ou Visual Basic déplié montre alors un nœud **Dépendances** : ses **frameworks**, ses **paquets** NuGet avec leur version (y compris celles de `Directory.Packages.props`) les **projets** qu’il référence et ses **assemblys** (fichiers `.dll` et références COM des projets classiques). Le framework cible s’affiche aussi, discret, après le nom du projet.',
        },
        {
          type: 'tip',
          text: 'La barre d’état indique la version de MSBuild utilisée. Sans SDK .NET (version 8 ou plus récente), elle affiche « SDK .NET introuvable » : l’explorateur reste utilisable, sans les dépendances. Les résultats sont gardés en cache et recalculés quand un fichier de projet ou un `Directory.Build.props` change.',
        },
        { type: 'h', text: 'Fichiers ignorés' },
        {
          type: 'p',
          text: 'Ce que `.gitignore` exclut (`bin`, `obj`, `node_modules`…) est masqué. Le bouton en forme d’œil l’affiche, grisé.',
        },
        { type: 'h', text: 'Dossiers attachés' },
        {
          type: 'p',
          text: 'Comme « Attach Existing Folder » de Rider, attachez à la solution un dossier qui n’en fait pas partie, par exemple le front-end Angular ou React `UI` à côté de l’API : clic droit sur la solution, **Attacher un dossier…** (aussi dans la palette de commandes, {key:commandPalette}). Le dossier peut être n’importe où sur le disque.',
        },
        {
          type: 'list',
          items: [
            'Chaque dossier attaché est une **racine** de l’explorateur, avec sa propre icône, dans l’ordre où il a été attaché : à côté de la solution dans la vue **Solution**, à côté du dossier de l’espace de travail dans la vue **Fichiers**. Chacun garde ses dossiers dépliés, et révéler un de ses fichiers le déplie.',
            'Tout y fonctionne comme ailleurs : ouvrir et enregistrer les fichiers (l’infobulle d’un onglet donne le nom du dossier), suivi du disque, [recherche](#search) (résultats après ceux de l’espace de travail, ou limitée au dossier par **Rechercher dans le dossier**), scripts npm de ses `package.json` dans les [tâches](#tasks), **Ouvrir dans le terminal**, liens de l’aperçu Markdown.',
            '**Renommer l’étiquette** ({key:renameFile}) change le nom affiché, pas celui du dossier ; **Détacher le dossier** le retire de l’espace de travail sans rien supprimer sur le disque.',
          ],
        },
        {
          type: 'tip',
          text: 'Baku enregistre les dossiers attachés dans ses propres données, par solution : ils reviennent à la prochaine ouverture, et votre `.sln` ou votre `.csproj` ne change pas.',
        },
        { type: 'h', text: 'Au clavier' },
        {
          type: 'list',
          items: [
            '**Flèches haut et bas** : élément précédent ou suivant ; **Début** et **Fin** : premier et dernier.',
            '**Flèche droite** déplie un dossier ou un projet, **flèche gauche** le replie ou remonte au parent ; **Entrée** déplie ou replie.',
          ],
        },
        { type: 'h', text: 'Clic droit : créer, renommer, déplacer' },
        {
          type: 'p',
          text: 'Un **clic droit** sur une ligne (ou la touche **Menu**, ou **Maj+F10**) ouvre ses actions, selon ce qu’elle est : solution, projet, dossier, fichier ou dépendance. Un clic droit sur la **zone vide** sous les lignes (ou **Maj+F10** sans ligne sélectionnée : **Échap** retire la sélection) ouvre le menu de la vue. Vue **Solution** : **Ajouter** (nouveau projet, projets, fichiers ou dossier existants, dossier de solution), **Attacher un dossier…**, **Ouvrir dans la vue Fichiers**, **Tout replier**, ordre de tri, **Actualiser**. Vue **Fichiers** : **Nouveau fichier…**, **Nouveau dossier**, **Ajouter un élément existant**, **Coller** à la racine, **Attacher un dossier…**, **Actualiser**.',
        },
        {
          type: 'list',
          items: [
            '**Nouveau fichier…** : un nom et un modèle : classe, interface, record, énumération ou structure C# (espace de noms du projet et du dossier, à portée de fichier dès C# 10), vue Razor, fichier TypeScript, composant Angular autonome (son dossier avec `.ts`, `.html` et la feuille de style d’angular.json : CSS, SCSS, Sass ou Less, [Sass et Less](#styles)), JSON, Markdown ou fichier vide. Il s’ouvre dans l’éditeur.',
            '**Nouveau dossier**, puis tapez son nom.',
            '**Ajouter un élément existant**, sur un projet ou un dossier : **Fichiers…** ou **Dossier…** choisis n’importe où sur le disque et copiés à cet endroit. Un projet classique (sans SDK), qui liste chacun de ses fichiers, les reçoit aussi ; le dépôt, les paquets et les sorties d’un dossier copié (`.git`, `node_modules`, `bin` et `obj` d’un projet) sont laissés de côté.',
            '**Propriétés** ({key:itemProperties}), sur un fichier d’un projet .NET : son [action de génération](#projects), sa copie dans le répertoire de sortie, son nom de ressource incorporée.',
            '**Renommer** ({key:renameFile}) sur place : **Entrée** valide, **Échap** annule ; un nom refusé par un système ou déjà pris est signalé. Renommer un fichier C# ne renomme pas encore sa classe.',
            'Sur la solution, **Renommer la solution…** ({key:renameFile}) renomme le `.sln` ou le `.slnx` (son extension reste) et le rouvre dans le même onglet ; les fichiers imbriqués sous lui suivent si vous l’acceptez.',
            '**Éditer en texte**, sur la solution ou un projet, ouvre son `.sln`, `.slnx` ou `.csproj` dans l’éditeur : l’enregistrer relit la solution et réévalue le projet.',
            '**Supprimer** ({key:deleteFile}) met à la corbeille du système, après confirmation. Si elle n’est pas disponible, Baku propose une suppression définitive, avec un second avertissement.',
            '**Couper** ({key:cutFile}), **Copier** ({key:copyFile}), **Coller** ({key:pasteFile}) dans un dossier : un nom déjà pris devient `Order (2).cs`.',
            '**Ouvrir dans le terminal**, **Rechercher dans le dossier** (la [recherche](#search) limitée à ce dossier), **Afficher** dans l’Explorateur, le Finder ou le gestionnaire de fichiers, **Copier le chemin** et **Copier le chemin relatif**.',
          ],
        },
        {
          type: 'p',
          text: 'Dans la vue **Fichiers**, faites glisser un fichier ou un dossier sur un autre dossier pour l’y déplacer (sur la zone vide : à la racine). Déplacer un dossier demande une confirmation ; **Échap** annule le glisser.',
        },
        {
          type: 'tip',
          text: 'Un projet propose aussi Générer, Régénérer et Nettoyer ; ses Propriétés arrivent avec la version 1.',
        },
      ],
    },
    search: {
      title: 'Rechercher dans les fichiers',
      summary:
        'Trouver un texte ou une expression régulière dans tous les fichiers de l’espace de travail.',
      keywords:
        'recherche rechercher chercher trouver fichiers texte regex expression régulière casse mot entier inclure exclure glob ignorés',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Recherche** ({key:findInFiles}) cherche dans les fichiers de l’espace de travail de l’onglet actif, en parallèle et hors de l’interface : les résultats arrivent au fil de l’eau, groupés par fichier. Chaque onglet garde sa propre recherche.',
        },
        { type: 'h', text: 'Chercher' },
        {
          type: 'list',
          items: [
            '{key:findInFiles} affiche le panneau et place le curseur dans le champ ; la recherche part dès que vous cessez de taper, **Entrée** la relance aussitôt.',
            'Les trois boutons du champ : **Respecter la casse**, **Mot entier** et **Expression régulière** (syntaxe de Rust, comme ripgrep).',
            'Le résumé donne le nombre de résultats et de fichiers. Au-delà de 20 000 résultats, la recherche s’arrête : précisez-la.',
            'Le carré arrête une recherche longue (ou **Échap** dans le champ) ; la croix efface la recherche.',
          ],
        },
        { type: 'h', text: 'Fichiers à inclure ou à exclure' },
        {
          type: 'list',
          items: [
            'Le bouton de filtre affiche deux champs : motifs séparés par des virgules, dans la syntaxe de `.gitignore` (`*.cs`, `src/**`, `tests/`).',
            'Ce que `.gitignore` exclut (`bin`, `obj`, `node_modules`…) est ignoré ; le bouton en forme d’œil l’ajoute à la recherche. Les fichiers binaires et ceux de plus de 4 Mo sont toujours laissés de côté.',
          ],
        },
        { type: 'h', text: 'Au clavier' },
        {
          type: 'list',
          items: [
            '**Flèche bas** depuis le champ passe aux résultats ; **flèches haut et bas**, **Début** et **Fin** s’y déplacent.',
            '**Flèche droite** déplie un fichier, **flèche gauche** le replie ou remonte au fichier ; **Entrée** ouvre le résultat.',
          ],
        },
        { type: 'h', text: 'Remplacer dans les fichiers' },
        {
          type: 'list',
          items: [
            '{key:replaceInFiles}, ou la flèche à gauche du champ, affiche le champ **Remplacer** ; **Entrée** ou le bouton **Remplacer tout…** ouvre l’aperçu.',
            'Avec une expression régulière, `$1`, `$2`… reprennent les groupes, `$0` tout le texte trouvé, `\\n` fait un saut de ligne (celui du fichier).',
            'L’aperçu montre chaque remplacement, fichier par fichier : décochez un fichier ou une seule occurrence pour la laisser.',
            'Les fichiers ouverts sont modifiés dans l’éditeur (annulables, à enregistrer) ; les autres sont écrits sur le disque dans leur encodage et leurs fins de ligne, sauf s’ils ont changé depuis l’aperçu.',
          ],
        },
        {
          type: 'tip',
          text: '**Annuler** dans la notification, ou **Annuler le dernier remplacement dans les fichiers** dans la palette, défait tout le remplacement, tant que les fichiers n’ont pas changé depuis.',
        },
      ],
    },
    projects: {
      title: 'Projets et solution',
      summary:
        'Propriétés d’un projet (comme dans Rider), et modification de la solution : projets, dossiers de solution, éléments.',
      keywords:
        'propriétés fichier action de génération ressource incorporée embarquée embedded embeddedresource content copier répertoire de sortie outil personnalisé logicalname getmanifestresourcestream dossier existant propriétés projet csproj msbuild directory.build.props targetframework multi-ciblage nullable langversion defineconstants configuration debug release paquet nuget version références référence dll assembly hintpath com cycle solution sln slnx dossier de solution nouveau projet dotnet new modèle ajouter retirer déplacer glisser convertir migrer',
      blocks: [
        {
          type: 'p',
          text: 'Clic droit sur un projet C#, F# ou Visual Basic de la vue **Solution**, **Propriétés** (aussi « Projet : propriétés… » dans la palette, {key:commandPalette}) : la fenêtre des propriétés du projet s’ouvre, comme dans Rider.',
        },
        { type: 'h', text: 'Propriétés du projet' },
        {
          type: 'list',
          items: [
            '**Application** : nom de l’assembly, espace de noms racine, type de sortie, objet de démarrage, icône, manifeste, WPF et Windows Forms ; informations de l’assembly (société, produit, copyright, versions de l’assembly, du fichier et informative, langue neutre).',
            '**Génération** : frameworks cibles (plusieurs : multi-ciblage), configurations, types référence nullables, usings implicites, version du langage, plateformes, plateforme cible, préférer 32 bits, code unsafe, vérification des dépassements, symboles de compilation, optimisation, génération déterministe ; **Avertissements et erreurs** (niveau, avertissements en erreur ou supprimés) ; **Sortie et symboles** (dossiers, documentation XML, symboles de débogage) ; **Analyse du code** (analyseurs .NET, niveau, style de code à la génération).',
            '**Paquet** : identifiant, version, titre, auteurs, description, notes de version, mots-clés, adresse du projet, icône, README, licence (expression ou fichier), dépôt, création du paquet et des symboles à chaque génération.',
            '**Signature** : signer l’assembly avec une clé à nom fort (`.snk`), signature différée ou publique ; **Nouvelle clé…** crée une paire de clés RSA à côté du projet et la choisit.',
            '**Débogage** (projets SDK) : les profils de lancement de `Properties/launchSettings.json`, ceux qu’Exécuter et Déboguer (F5) lancent depuis la barre d’outils. Ajouter un profil **Projet** (comme `dotnet run`) ou **Exécutable**, le dupliquer, le renommer ou le supprimer ; régler sa commande, ses arguments, son dossier de travail, ses adresses (`ASPNETCORE_URLS`), l’ouverture du navigateur et ses variables d’environnement. Le fichier est créé s’il manque ; ses autres clés sont gardées.',
            '**Web** : pour ASP.NET Core, l’adresse et le port SSL d’IIS Express et son authentification (`iisSettings` de `launchSettings.json`) ; pour un projet ASP.NET classique (MVC 5, Web Forms), l’adresse IIS Express (`IISUrl`, celle que Baku sert au lancement), le serveur, le port SSL, IIS Express 64 bits et l’authentification, écrits dans le fichier projet comme Visual Studio le fait.',
            '**Références** : les projets référencés (ajouter un projet de la solution, retirer) et la liste des paquets NuGet avec leur version ; **Gérer** ouvre le [gestionnaire NuGet](#nuget).',
          ],
        },
        {
          type: 'p',
          text: 'Chaque valeur vient de MSBuild (le SDK .NET installé) et dit d’où elle vient : **Fichier projet**, un fichier importé comme `Directory.Build.props` (cliquer sur l’étiquette l’ouvre), **Défaut du SDK** ou **Non défini**. Les symboles de compilation, l’optimisation, la plateforme cible, le dossier de sortie et les avertissements se règlent pour **toutes** les configurations ou pour une seule (Debug, Release) ; un projet à plusieurs plateformes propose aussi chaque paire (`Release|x64`).',
        },
        {
          type: 'tip',
          text: 'Enregistrer écrit la valeur là où elle est définie : dans `Directory.Build.props`, elle change pour tous les projets en dessous. Le bouton **Écrire dans le projet** la garde pour ce projet seul. Les fichiers gardent leur mise en forme et leurs commentaires ; les projets classiques (sans SDK, avec `packages.config`) se modifient aussi.',
        },
        { type: 'h', text: 'Références' },
        {
          type: 'list',
          items: [
            'Clic droit sur un projet, **Ajouter une référence**, ou sur son nœud **Dépendances** ou l’un de ses groupes : **Ajouter un paquet NuGet…** ouvre le [gestionnaire NuGet](#nuget) sur le projet, onglet Parcourir.',
            '**Ajouter une référence de projet…** : cochez un ou plusieurs projets de la solution. Un projet qui fermerait une dépendance circulaire (la chaîne est indiquée) ou dont les frameworks cibles ne conviennent pas à ceux du projet (`net48` ne peut pas référencer `net8.0`) ne peut pas être coché, avec la raison.',
            '**Ajouter une référence d’assembly ou de fichier…** : un `.dll` (ou `.exe`, `.winmd`) du dépôt, suggéré pendant la saisie, ou trouvé avec **Parcourir…** ; le projet reçoit une `Reference` avec un `HintPath` relatif à lui. Les références COM des projets classiques s’affichent et se retirent, sans s’ajouter.',
            '**Retirer la référence** sur un projet ou un assembly référencé, après confirmation ; **Retirer** sur un paquet (voir [NuGet](#nuget)).',
            'Baku écrit le fichier projet en gardant sa mise en forme, puis restaure les paquets (panneau Sortie) et évalue de nouveau les projets. Dans la palette ({key:commandPalette}) : « Projet : ajouter une référence de projet… », « Projet : ajouter une référence d’assembly… ».',
          ],
        },
        { type: 'h', text: 'Propriétés d’un fichier' },
        {
          type: 'p',
          text: 'Clic droit sur un fichier d’un projet, **Propriétés** ({key:itemProperties} ; aussi « Fichier : propriétés… » dans la palette pour le document actif).',
        },
        {
          type: 'list',
          items: [
            '**Action de génération** : `Compile`, `Content`, `EmbeddedResource`, `None`…, ou **Exclu du projet** (le fichier reste sur le disque).',
            '**Copier dans le répertoire de sortie** : jamais, si plus récent, ou toujours.',
            '**Nom de la ressource**, pour un fichier incorporé : le nom donné par son chemin est affiché avec le code qui la lit (`GetManifestResourceStream("App.Assets.logo.svg")`), prêt à copier ; saisissez-en un autre pour le fixer (`LogicalName`).',
            '**Outil personnalisé** et son espace de noms, par exemple `PublicResXFileCodeGenerator` pour un fichier `.resx`.',
          ],
        },
        {
          type: 'p',
          text: 'Baku écrit le moins de lignes possible dans le fichier projet, et aucune quand le SDK .NET donne déjà la valeur demandée. **Inclus par** dit ce qui amène le fichier dans le projet : sa propre ligne, un fichier importé, ou le SDK.',
        },
        { type: 'h', text: 'Modifier la solution' },
        {
          type: 'list',
          items: [
            'Clic droit sur la solution ou un dossier de solution, **Ajouter** : **Nouveau projet…** (modèles de `dotnet new` : bibliothèque, console, API web, tests…), **Projets existants…**, **Dossier existant…**, **Fichiers existants…**, **Nouveau dossier de solution…**.',
            '**Projets existants…** et **Fichiers existants…** en prennent plusieurs à la fois, tapés avec des suggestions ou par **Parcourir**. Les fichiers ajoutés sur la solution elle-même vont dans **Solution Items** (ou **Éléments de solution**), créé au besoin : une solution n’a pas d’autre place pour eux.',
            '**Dossier existant…** montre ce que contient un dossier : cochez ses projets, et ajoutez ou non ses autres fichiers. Ses sous-dossiers deviennent des dossiers de solution (`tools/Seeder/Seeder.csproj` va dans **tools**). Rien n’est déplacé ni copié sur le disque.',
            'Dans la fenêtre **Nouveau projet**, les modèles sont groupés (Web, Bureau et mobile, Tests, Bibliothèques, Cloud et autres) ; chacun a une icône pour son type de projet (console, API web, Blazor, xUnit, WPF, MAUI, Aspire…) et un badge pour son langage (C#, F#, VB), qui suit le champ **Langage**.',
            'Un dossier de solution se **renomme** ou se **retire** ; un projet se **retire de la solution**. Ses fichiers restent sur le disque, sauf si la case « mettre aussi ses fichiers à la corbeille » est cochée.',
            'Glisser un projet ou un dossier de solution sur un autre dossier (ou sur la solution) l’y déplace.',
            'Une solution `.sln` se **convertit en .slnx** (clic droit sur la solution) : le `.slnx` est écrit à côté et ouvert dans l’onglet.',
          ],
        },
        {
          type: 'p',
          text: 'Les `.sln` et `.slnx` sont écrits par la bibliothèque de Visual Studio et du SDK .NET : les identifiants des projets et les configurations sont gardés. Une modification faite hors de Baku (projet ou solution) est prise en compte d’elle-même.',
        },
        { type: 'h', text: 'Gestionnaire de configurations' },
        {
          type: 'p',
          text: 'Le sélecteur de configuration de la barre de titre (`Debug|Any CPU`, à gauche du projet de démarrage) se termine par **Gestionnaire de configurations…** (aussi dans la palette) : en haut, la configuration et la plateforme de solution actives, chacune avec **Nouveau**, **Renommer** et **Supprimer** ; en dessous, pour chaque projet, la configuration et la plateforme qu’il compile dans la configuration de solution active, et les cases **Générer** et **Déployer**. Chaque changement est écrit aussitôt dans le `.sln` ou le `.slnx`.',
        },
        {
          type: 'list',
          items: [
            'Une nouvelle configuration (Staging…) ou plateforme (x64, x86, ARM64…) **copie les paramètres** d’une existante : le choix de chaque projet est repris.',
            'Avec **Créer aussi dans les projets**, chaque projet la déclare (`<Configurations>`, `<Platforms>` d’un projet SDK) et reçoit une copie des groupes de propriétés de celle copiée (symboles, optimisation…) ; un projet classique reçoit ses groupes `Configuration|Plateforme`, avec `PlatformTarget` pour la plateforme.',
            'Renommer ou supprimer ne touche que la solution : les configurations des projets restent dans leurs fichiers. La dernière configuration ou plateforme ne se supprime pas.',
          ],
        },
      ],
    },
    nuget: {
      title: 'Paquets NuGet',
      summary:
        'Chercher, installer, mettre à jour, consolider et désinstaller des paquets NuGet dans un ou plusieurs projets, .NET ou .NET Framework.',
      keywords:
        'nuget paquet package packagereference packages.config directory.packages.props gestion centralisée versionoverride source flux nuget.config restaurer restore mise à jour consolider vulnérabilité sévérité obsolète préversion licence dépendances framework compatibilité filtre exporter export csv json markdown azure artifacts github packages',
      blocks: [
        {
          type: 'p',
          text: 'Clic droit sur la solution, **Gérer les paquets NuGet de la solution…**, ou sur un projet (ou son nœud **Paquets**), **Gérer les paquets NuGet…** ; aussi « NuGet : gérer les paquets… » dans la palette ({key:commandPalette}) et le bouton **Gérer** de la section Références des propriétés du projet. La **portée** choisit la solution entière ou un projet.',
        },
        {
          type: 'list',
          items: [
            '**Parcourir** : recherche sur les sources de `nuget.config` (toutes, ou une seule), préversions comprises si l’interrupteur est activé.',
            '**Installés** : les paquets des projets de la portée, avec leur version ; une pastille signale une mise à jour, une vulnérabilité connue ou un paquet obsolète.',
            '**Mises à jour** : les paquets qui ont une version plus récente **utilisable par les frameworks de leurs projets** (une version plus récente incompatible est signalée, jamais proposée), et **Tout mettre à jour**.',
            '**Consolider** : un même paquet en plusieurs versions selon les projets ; choisir la version et consolider.',
            '**Filtres** (Installés, Mises à jour, Consolider) : mise à jour disponible (majeure, mineure, correctif), vulnérables (par sévérité : faible, modérée, élevée, critique), obsolètes, préversions, dernière version incompatible avec les frameworks des projets ; les filtres se cumulent et se combinent au texte de recherche.',
            '**Exporter…** : la liste affichée (ou tous les paquets installés) en CSV, JSON ou Markdown, une ligne par paquet ou par projet, avec les colonnes choisies : version installée, version disponible compatible avec les frameworks, dernière version, mise à jour, vulnérabilité et sévérité, avis de sécurité, obsolescence et remplacement, préversion, format de projet, fichier, source.',
          ],
        },
        {
          type: 'steps',
          items: [
            'Choisir un paquet dans la liste : ses détails s’affichent (description, auteurs, licence, dépendances par framework, avis de sécurité, remplacement d’un paquet obsolète).',
            'Choisir la version, puis cocher les projets : la compatibilité avec leurs frameworks s’affiche.',
            'Installer, mettre à jour ou désinstaller : les projets sont modifiés, puis les paquets restaurés dans le panneau **Sortie**.',
          ],
        },
        { type: 'h', text: 'Dépendances et ordre de génération' },
        {
          type: 'p',
          text: '**Dépendances et ordre de génération des projets…** (menu de la solution ou d’un projet dans l’explorateur, palette), comme dans Visual Studio : pour un projet, les projets générés avant lui. Ses références de projet sont cochées et fixes ; les autres cases sont des dépendances écrites dans la solution (`ProjectDependencies` d’un `.sln`, `BuildDependency` d’un `.slnx`), que MSBuild respecte. Une case qui créerait une dépendance circulaire est désactivée ; l’onglet **Ordre de génération** montre l’ordre qui en résulte.',
        },
        {
          type: 'p',
          text: 'Après **Générer** ou **Régénérer la solution**, démarrer un projet (Déboguer, Exécuter) ne le génère pas une nouvelle fois quand rien n’a changé. Un programme **.NET Framework** démarre sans débogueur (netcoredbg ne débogue que .NET) : sa sortie va dans le panneau Sortie, sans fenêtre de console.',
        },
        { type: 'h', text: 'Formats de projet' },
        {
          type: 'table',
          head: ['Format', 'Ce que Baku modifie'],
          rows: [
            [
              '`PackageReference` (SDK ou classique)',
              'La version de la référence là où elle est écrite (le projet, ou `Directory.Build.props`), sinon une nouvelle référence dans le projet ; restauration par `dotnet restore`.',
            ],
            [
              'Gestion centralisée (`Directory.Packages.props`)',
              'Le `PackageVersion` central (une version pour tous les projets), ou le `VersionOverride` d’un projet qui en a un ; le projet reçoit une référence sans version.',
            ],
            [
              '`packages.config` (.NET Framework)',
              'Le paquet et ses dépendances sont téléchargés dans le dossier `packages/` ; `packages.config`, les références `HintPath` et les imports `build/` du projet sont mis à jour.',
            ],
          ],
        },
        {
          type: 'tip',
          text: '`packages.config` : les fichiers de contenu, les scripts `install.ps1` et les transformations de `web.config` ne sont pas appliqués (une notification le dit). Désinstaller un paquet laisse ses dépendances et le dossier `packages/`.',
        },
        { type: 'h', text: 'Sources et identifiants' },
        {
          type: 'p',
          text: 'Les sources viennent des fichiers `nuget.config` (dossier de la solution et parents, puis ceux de l’utilisateur et de la machine), lus comme le fait `dotnet`. Les flux privés (Azure Artifacts, GitHub Packages…) utilisent les identifiants de `nuget.config` ou des fournisseurs d’identifiants NuGet installés : Baku n’en enregistre aucun et ne les affiche jamais. Les recherches attendent la fin de la frappe et gardent leurs réponses quelques minutes ; **Actualiser** relit tout.',
        },
      ],
    },
    retarget: {
      title: 'Changer le framework cible',
      summary:
        'Passer toute une solution (ou quelques projets) à un autre framework en une opération : net8.0 → net10.0, net48 → net481, multi-ciblage.',
      keywords:
        'framework cible retarget targetframework targetframeworks targetframeworkversion multi-ciblage net10.0 net9.0 net8.0 netstandard net48 net481 .net framework directory.build.props global.json sdk langversion nullable packages.config requirereinstallation nu1701 mise à niveau',
      blocks: [
        {
          type: 'p',
          text: 'Clic droit sur la solution ou sur un projet, **Changer le framework cible…** ; aussi « Solution : changer le framework cible… » dans la palette ({key:commandPalette}) et le lien de la section Génération des [propriétés du projet](#projects). Ouverte sur un projet, la fenêtre ne coche que lui (et les projets qui partagent sa définition).',
        },
        {
          type: 'steps',
          items: [
            'Choisissez le **framework cible** : les frameworks connus et ceux des SDK installés ; le SDK qui le génère est indiqué.',
            'Choisissez comment il s’applique : **Même famille** remplace net8.0 par net10.0 en gardant netstandard2.0, **Remplacer** ne garde que la cible, **Ajouter** fait du multi-ciblage.',
            'Vérifiez chaque projet : frameworks actuels → nouveaux, le fichier qui change (le projet, ou `Directory.Build.props` pour tous les projets qui en dépendent), les remarques et les paquets.',
            'Décochez ce qui ne doit pas changer, puis appliquez : tout est écrit, ou rien. Les paquets sont ensuite restaurés dans le panneau **Sortie** et l’explorateur relit les projets.',
          ],
        },
        { type: 'h', text: 'Ce que Baku vérifie' },
        {
          type: 'list',
          items: [
            '**Où le framework est défini** : il est changé une seule fois, là où il est écrit (formatage et commentaires gardés) ; `TargetFramework` devient `TargetFrameworks` sur place, et inversement. Une valeur calculée ou conditionnée est signalée, à changer à la main.',
            '**Paquets NuGet** : ceux qui n’ont aucun fichier pour le nouveau framework, ou seulement des fichiers .NET Framework (avertissement NU1701), avec la version la plus récente qui en a, à mettre à jour dans la même opération ; les paquets de la plateforme (EF Core, Microsoft.Extensions…) peuvent être alignés sur la nouvelle version de .NET.',
            '**SDK** : un avertissement quand aucun SDK installé ne génère la cible, ou quand `global.json` fixe un SDK trop ancien (Baku propose de le mettre à jour).',
            '**C#** : la version de C# par défaut qui change, un `LangVersion` fixé, `Nullable` sur un framework qui n’en a pas les attributs (pour information).',
          ],
        },
        {
          type: 'tip',
          text: 'Les projets .NET Framework sans SDK passent d’une version à l’autre (`TargetFrameworkVersion`, v4.7.2 → v4.8.1) ; leur `packages.config` suit, et les paquets dont les fichiers changent sont marqués `requireReinstallation`, comme le fait Visual Studio. Les convertir en projets SDK pour passer à .NET est une autre étape, que cet outil ne fait pas.',
        },
      ],
    },
    editor: {
      title: 'Éditeur',
      summary:
        'Onglets de fichiers, aperçu, coloration, enregistrement, aller au fichier, revenir et avancer.',
      keywords:
        'rechercher partout double maj shift aller à tout types actions texte récents éditeur fichier onglet aperçu épingler enregistrer modifié coloration monaco aller au fichier ouverture rapide symbole revenir avancer historique navigation historique local versions restaurer timeline',
      blocks: [
        {
          type: 'p',
          text: 'Un **clic** sur un fichier de l’[explorateur](#explorer) l’ouvre en **aperçu** (titre en italique) : le fichier suivant le remplace. Un **double clic**, **Entrée** ou une modification le garde ouvert.',
        },
        {
          type: 'list',
          items: [
            '**Enregistrer** : {key:save} ; un point sur l’onglet signale un fichier modifié.',
            '**Fermer** l’onglet : {key:closeTab}, la croix ou un clic du milieu ; Baku demande confirmation pour un fichier modifié.',
            '**Clic droit** sur un onglet : fermer, fermer les autres, tout fermer ; **Copier** donne le nom du fichier, le chemin de son dossier, son chemin complet ou son chemin relatif (aussi dans la palette, {key:commandPalette}, pour le fichier actif).',
            'Coloration : C#, Razor, TypeScript, JavaScript, HTML, modèles Angular, CSS, SCSS, Sass, Less, JSON, XML (projets), YAML, Markdown, SQL, PL/SQL, PowerShell, shell, Dockerfile, fichiers .http et .env ; le langage d’un fichier se change depuis la barre d’état ([groupes d’éditeurs](#groups)).',
            'Un fichier très volumineux s’ouvre en lecture seule, sans coloration, pour rester fluide.',
          ],
        },
        { type: 'h', text: 'Aller au fichier, au symbole, revenir et avancer' },
        {
          type: 'list',
          items: [
            '**Aller au fichier** : {key:quickOpen}, puis quelques lettres de son nom ou de son chemin, mots dans n’importe quel ordre : le nom du fichier compte plus que ses dossiers, les débuts de mots et les majuscules (`oc` pour `OrdersController.cs`) plus que les lettres au milieu d’un mot. Les fichiers des dossiers rattachés en font partie ; ce que `.gitignore` exclut, non.',
            'Dans le même champ, `@` liste les **symboles du fichier ouvert** et `#` cherche les **symboles de l’espace de travail** (fournis par les serveurs de langage) ; `>` repasse aux commandes.',
            '**Revenir** ({key:navigateBack}) et **avancer** ({key:navigateForward}) ramènent aux endroits quittés par un saut : aller à la définition, un résultat de recherche, la liste d’erreurs, aller au fichier ou au symbole, un fichier ouvert depuis l’explorateur, ou un déplacement de plus de dix lignes que vous n’avez pas tapé.',
          ],
        },
        { type: 'h', text: 'Rechercher partout' },
        {
          type: 'p',
          text: '**Rechercher partout** ({key:searchEverywhere}) trouve n’importe quoi dans l’espace de travail depuis un seul champ, comme dans Rider, dans ses onglets **Tout**, **Fichiers**, **Types**, **Symboles**, **Actions**, **Texte** et **Réglages** ; **Tab** passe à l’onglet suivant.',
        },
        {
          type: 'list',
          items: [
            'Les fichiers arrivent d’abord, aussitôt (index de l’espace de travail) ; les types et les symboles des serveurs de langage (C# et TypeScript) suivent à mesure que chaque serveur répond.',
            '**Texte** cherche dans le contenu des fichiers, comme le panneau de [recherche](#search).',
            'Les éléments choisis récemment viennent en premier ; le champ vide, ils sont listés seuls.',
          ],
        },
        { type: 'h', text: 'Historique local' },
        {
          type: 'p',
          text: 'Baku garde une copie de chaque fichier à chaque enregistrement, en dehors de l’espace de travail (et, la première fois, la version d’avant). **Historique local…** dans le menu de l’onglet, ou la commande **Historique local du fichier** de la palette ({key:commandPalette}), liste les versions et compare celle choisie au texte actuel ; **Restaurer cette version** la remet dans l’éditeur, en une modification annulable. Les 100 dernières versions d’un fichier sont gardées, 30 jours au plus.',
        },
      ],
    },
    intelligence: {
      title: 'Aide à la saisie (C#, TypeScript, Angular)',
      summary:
        'Complétion, infobulles, signatures, navigation, diagnostics et couleurs des serveurs de langage C#, TypeScript / JavaScript et Angular.',
      keywords:
        'action actions code ampoule correction rapide refactorisation extraire introduire incorporer organiser imports mise en forme formater intellisense complétion suggestion infobulle signature paramètres définition implémentation références renommer symboles diagnostic erreur avertissement roslyn typescript javascript angular node tsserver couleurs sémantiques readonly const serveur de langage lsp téléchargement hors ligne ngserver template composant indications en ligne inlay hints noms des paramètres types déduits',
      blocks: [
        {
          type: 'p',
          text: 'Le premier fichier C# d’un onglet démarre le **serveur de langage** Roslyn (celui de VS Code, licence MIT) pour cet onglet. Il charge la solution ou le projet ouvert, puis la complétion, les infobulles et les diagnostics arrivent ; la barre d’état montre où il en est.',
        },
        {
          type: 'list',
          items: [
            '**Complétion** pendant la frappe, ou {key:triggerSuggest} ; {key:triggerSuggest} à nouveau montre la documentation de l’élément choisi.',
            '**Paramètres** d’une méthode à l’ouverture de la parenthèse, ou {key:parameterHints}.',
            '**Infobulle** : survoler un symbole montre sa déclaration et sa documentation.',
            '**Aller à la définition** : {key:goToDefinition} ou {key:mod}+clic, même dans un autre fichier, ou dans le framework ou un paquet NuGet ([sources décompilées](#decompiled)) ; {key:peekDefinition} l’affiche dans un aperçu.',
            '**Implémentations** : {key:goToImplementation} ; **références** : {key:findReferences}, dans un aperçu : la liste des références à gauche, groupées par fichier, et le code à droite ; un double clic ouvre le fichier.',
            '**Diagnostics** : erreurs et avertissements soulignés pendant la frappe, détail au survol ; {key:nextProblem} passe au suivant.',
            '**Renommer** : {key:rename} sur un symbole (aussi dans le menu du clic droit), puis le nouveau nom : l’aperçu liste chaque modification, fichier par fichier, avant et après ; décochez un fichier pour le laisser tel quel. Les fichiers ouverts changent dans leur éditeur (y annuler défait le renommage), les autres sont écrits sur le disque.',
            'Les types, fonctions, méthodes, variables, paramètres et propriétés reconnus par le serveur prennent les couleurs de la palette ; les **déclarations** sont en gras et les symboles en **lecture seule** (`const`, `readonly`) ont leur propre couleur.',
            '**Indications en ligne** : le nom du paramètre devant un argument qui ne le dit pas déjà (`quantity: 2`, `total: order.Sum()`) et le type d’un `var`, d’un paramètre de lambda ou d’un retour déduit (`: Order`), en discret dans le code. **Réglages › Éditeur** ({key:settings}) : toujours, seulement en maintenant {key:inlayHold}, ou jamais.',
            '**Références au-dessus des membres** (C#, Rust) : le nombre de références de chaque type et méthode ; un clic les montre dans l’aperçu. Réglable dans **Réglages › Éditeur**, avec les commandes des tests.',
          ],
        },
        { type: 'h', text: 'Actions de code et mise en forme' },
        {
          type: 'list',
          items: [
            'Une **ampoule** dans la marge signale que le serveur propose des actions au curseur : corrections rapides des diagnostics (ajouter un `using` ou un `import`, changer un type…), refactorisations (extraire une méthode ou une constante, introduire une variable ou un paramètre, incorporer…) et actions de la source (organiser les imports). Ouvrez le menu avec {key:codeActions} ou d’un clic sur l’ampoule ; **Remanier...** et **Action de la source** du menu contextuel n’affichent que celles-là.',
            'Quand le serveur propose plusieurs variantes d’une action (Roslyn : « Introduce local », « Fix All » dans le document, le projet ou la solution), elles sont listées sous la forme « Action › Variante ».',
            'Une action qui modifie un seul fichier s’applique aussitôt (annuler la défait) ; une action qui en modifie plusieurs ouvre le même aperçu que le renommage, fichier par fichier, avant de s’appliquer. Après une extraction (TypeScript), le renommage du nouveau nom suit.',
            '**Mettre en forme le document** : {key:formatDocument} ; **la sélection** : {key:formatSelection} ; les deux sont dans le menu contextuel. Le serveur suit les réglages du projet (`.editorconfig` pour C#).',
            '**Mise en forme à l’enregistrement** : **Réglages › Éditeur** ({key:settings}), désactivée par défaut ; espaces en fin de ligne et dernière fin de ligne : voir [Espaces et indentation](#whitespace).',
          ],
        },
        { type: 'h', text: 'Première utilisation' },
        {
          type: 'p',
          text: 'Le serveur (environ 65 Mo) est téléchargé une seule fois depuis nuget.org, vérifié (empreinte SHA-256) puis installé dans les données de Baku. L’éditeur reste utilisable pendant ce temps ; la croix de la barre d’état annule le téléchargement.',
        },
        {
          type: 'tip',
          text: 'Roslyn demande le **SDK .NET 10** (au moins son runtime) : sans lui, la barre d’état le signale et l’éditeur garde la coloration seule. Les projets peuvent viser une version plus ancienne de .NET.',
        },
        { type: 'h', text: 'TypeScript et JavaScript' },
        {
          type: 'p',
          text: 'Le premier fichier `.ts`, `.tsx`, `.js` ou `.jsx` d’un onglet (y compris les `.component.ts` d’Angular) démarre **typescript-language-server** (licence Apache 2.0) sur le **Node.js** de la machine. Dans un [dossier approuvé](#trust), il utilise le TypeScript de l’espace de travail (`node_modules/typescript`) s’il y en a un, sinon celui que Baku télécharge (environ 5 Mo depuis le registre npm, vérifié de la même façon).',
        },
        {
          type: 'list',
          items: [
            'Un **dossier rattaché** qui a son propre `tsconfig.json`, `jsconfig.json` ou `package.json` a son propre serveur, nommé d’après lui dans la barre d’état : ses fichiers sont vérifiés avec ses réglages et son TypeScript.',
            'La complétion propose les exports des autres fichiers et paquets : en choisir un ajoute son `import`.',
          ],
        },
        {
          type: 'tip',
          text: 'Le serveur demande **Node.js 22.22.2** ou plus récent (une version LTS de nodejs.org) : sans lui, la barre d’état le signale ; une fois Node.js installé, cliquer sur l’élément redémarre le serveur.',
        },
        { type: 'h', text: 'Angular' },
        {
          type: 'p',
          text: 'Dans un **projet Angular** (un dossier avec un `angular.json`, ou un `project.json` Nx qui compile avec Angular, dans l’espace de travail ou dans un [dossier attaché](#explorer) comme un front-end `UI`), le premier template ou composant démarre **@angular/language-server** (licence MIT) sur le même Node.js, à côté du serveur TypeScript. Dans un [dossier approuvé](#trust), il utilise le `@angular/language-service` et le TypeScript de l’espace de travail s’il les a, sinon la paire que Baku télécharge (environ 5 Mo depuis le registre npm, vérifiés de la même façon, avec TypeScript s’il n’est pas encore là).',
        },
        {
          type: 'list',
          items: [
            'Dans les **templates** (fichiers `.html` et `template` en ligne) : complétion des membres du composant, des variables de `@for`, des pipes, des blocs et des éléments ; infobulles ; aller à la définition d’une propriété dans son composant ; références ; renommage ; les erreurs du template soulignées (une propriété inconnue, un pipe absent).',
            'Dans le fichier `.ts` d’un **composant**, TypeScript garde tout ce qui n’est pas Angular ; dans le décorateur `@Component` (template en ligne, `templateUrl`, `styleUrl`), les deux serveurs répondent et Baku réunit leurs résultats sans doublons. Les références et le renommage d’une propriété incluent ses usages dans les templates.',
            'Les templates gardent leur coloration : le serveur Angular ne les colore pas.',
          ],
        },
        { type: 'h', text: 'Sans accès à internet' },
        {
          type: 'steps',
          items: [
            'Sur une machine connectée, dans les sources de Baku : `npm run tools:bundle -- --platform win-x64` (ou `linux-x64`, `osx-arm64`).',
            'Copier le fichier `baku-tools-….zip` obtenu sur la machine hors ligne.',
            'Dans la [palette de commandes](#commands), choisir **Importer les serveurs de langage (paquet hors ligne)…** puis le fichier.',
          ],
        },
        {
          type: 'p',
          text: 'Un serveur en échec : cliquer sur son élément de la barre d’état, ou **Redémarrer le serveur de langage** dans la palette. Les serveurs d’un onglet s’arrêtent avec lui.',
        },
      ],
    },
    diagrams: {
      title: 'Diagrammes',
      summary:
        'Dépendances des projets, diagrammes de classes et des utilisations, à explorer au clavier ou à la souris et à exporter.',
      keywords:
        'diagramme graphe dépendances projets références cycle classes uml héritage interface association appels utilisations hiérarchie mermaid plantuml svg png exporter',
      blocks: [
        {
          type: 'p',
          text: 'Trois diagrammes, ouverts dans une fenêtre que l’on peut agrandir : par un clic droit dans l’explorateur (la solution, un projet, un dossier, un fichier), dans l’éditeur (**Afficher le diagramme de classes**, **Afficher le diagramme des utilisations**) ou dans la palette ({key:commandPalette}, « Diagramme : … »).',
        },
        { type: 'h', text: 'Les trois diagrammes' },
        {
          type: 'list',
          items: [
            '**Dépendances des projets** : les références entre les projets, lues dans leurs fichiers puis précisées par l’évaluation MSBuild (frameworks cibles sur chaque projet). Les **cycles** sont signalés en rouge. Options : paquets NuGet et npm, dossiers attachés, filtre par dossier de solution, et **surligner** les dépendances ou les dépendants du projet choisi.',
            '**Diagramme de classes** d’un fichier, d’un dossier, d’un projet ou du type sous le curseur : les types avec leurs membres (visibilité `+ # ~ -`, statique souligné, abstrait en italique), l’héritage, les interfaces implémentées et les associations (types des champs et des propriétés). **Ajouter un type…** en complète un autre.',
            '**Utilisations** du membre sous le curseur : ses appelants à gauche, ce qu’il appelle à droite, regroupés par type et par projet. Le **+** d’un nœud (ou les touches **I** et **O**) affiche le niveau suivant.',
          ],
        },
        { type: 'h', text: 'Se déplacer' },
        {
          type: 'list',
          items: [
            'Glisser le fond pour déplacer la vue, molette pour défiler, **Ctrl** + molette pour zoomer ; la vue d’ensemble en bas à droite montre où l’on est.',
            'Au clavier : **Tab** entre dans le diagramme, les **flèches** vont au nœud voisin, **Entrée** ouvre le code, **Espace** sélectionne, **+**, **-** et **0** zooment ou ajustent, **Maj** + flèches déplacent la vue.',
            'Un clic sur un nœud ou une relation affiche ses détails à droite : membres, relations, emplacements dans le code. Un double clic ouvre le code.',
            'La vue **Liste** présente le même graphe sous forme d’arbre accessible : chaque élément et ses relations.',
          ],
        },
        {
          type: 'p',
          text: '**Exporter** : image SVG ou PNG (aux couleurs de la palette), texte Mermaid (dans un fichier Markdown que l’aperçu dessine) ou PlantUML, à enregistrer ou à copier.',
        },
        {
          type: 'tip',
          text: 'Les diagrammes de classes et des utilisations viennent des serveurs de langage (Roslyn pour C#, TypeScript) : ils attendent que le serveur ait chargé les projets. Un très grand graphe replie ses plus grands groupes ; un clic sur un groupe replié le déplie.',
        },
      ],
    },
    markdown: {
      title: 'Markdown',
      summary:
        'Le document mis en forme à côté du source, listes et tableaux à la frappe, images collées, liens vérifiés et export HTML.',
      keywords:
        'markdown md readme aperçu prévisualisation côte à côte lecture mermaid diagramme tableau tâches note de bas de page alerte emoji lien image plan liste continuer mettre en forme tableau coller image assets complétion ancre lien cassé markdownlint diagnostics exporter html',
      blocks: [
        {
          type: 'p',
          text: 'Un fichier `.md` ou `.markdown` ouvert dans l’[éditeur](#editor) propose trois affichages, à droite de ses onglets : **Source**, **Côte à côte** et **Aperçu**. Baku retient le choix de chaque fichier.',
        },
        {
          type: 'list',
          items: [
            '**Côte à côte** : l’aperçu suit la frappe (un instant après la dernière touche) et les deux côtés défilent ensemble, dans les deux sens.',
            '**Aperçu** : le document seul, pour le lire. Il prend le focus avec Tab ; les flèches et Page suivante le font défiler.',
            'Au clavier, les flèches gauche et droite passent d’un affichage à l’autre ; la [palette de commandes](#commands) propose **Markdown : aperçu à côté** et les deux autres.',
          ],
        },
        { type: 'h', text: 'Ce que l’aperçu affiche' },
        {
          type: 'list',
          items: [
            'Markdown de GitHub : tableaux, listes de tâches, notes de bas de page, emoji (`:rocket:`), titres avec leurs ancres.',
            'Alertes : `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` et `[!CAUTION]`, en couleur.',
            'Blocs de code colorés comme dans l’éditeur (`cs`, `ts`, `bash`, `json`…).',
            'Diagrammes **Mermaid** (bloc `mermaid`), aux couleurs de l’interface ; en cas d’erreur, le message et le source s’affichent.',
            'Le HTML du document est nettoyé : ni script, ni style, ni formulaire.',
          ],
        },
        {
          type: 'code',
          title: 'README.md',
          code: '> [!TIP]\n> `dotnet watch` recharge l’API à chaque enregistrement.\n\n```mermaid\nflowchart LR\n  Web --> Api --> Db\n```',
        },
        { type: 'h', text: 'Liens et images' },
        {
          type: 'list',
          items: [
            'Un lien vers un fichier de l’espace de travail (`docs/architecture.md`) l’ouvre dans l’éditeur ; `#ancre` fait défiler l’aperçu ; une adresse web s’ouvre dans le navigateur.',
            'Images : celles du web et les fichiers d’image de l’espace de travail (PNG, JPEG, GIF, WebP, SVG…, 8 Mo au plus) s’affichent. En [mode restreint](#trust), celles du web attendent un clic : les charger apprend à leur serveur que vous lisez le document.',
            'Les clés Jira, les références GitHub et les liens Confluence des plugins activés sont aussi des liens ([Jira, Confluence, GitHub](#integrations)).',
          ],
        },
        { type: 'h', text: 'Écrire' },
        {
          type: 'list',
          items: [
            '**Entrée** à la fin d’un élément de liste continue la liste (`- `, `2. `, `- [ ] `, `> `) ; sur un élément vide, elle termine la liste.',
            '**Markdown : mettre en forme le tableau** (palette ou clic droit) aligne les colonnes du tableau sous le curseur, en gardant ses alignements.',
            '**Coller une image** (une capture d’écran) : elle est enregistrée dans un dossier `assets/` à côté du document, et liée (`![](assets/…png)`).',
            'Dans un lien, `](` propose les fichiers de l’espace de travail (chemins relatifs) et `#` les titres du document, ou du fichier écrit avant le `#`.',
            '**Markdown : exporter en HTML…** écrit un seul fichier HTML : images de l’espace de travail incluses, clair ou sombre selon le système du lecteur.',
          ],
        },
        { type: 'h', text: 'Diagnostics' },
        {
          type: 'p',
          text: 'Les liens vers des fichiers absents et les ancres sans titre sont soulignés, comme les règles de **markdownlint** (licence MIT ; il tourne à part, la frappe n’attend jamais). Configurez-le avec un `.markdownlint.json` à la racine de l’espace de travail ; sans lui, toutes les règles sauf la longueur des lignes (MD013).',
        },
        {
          type: 'code',
          title: '.markdownlint.json',
          code: '{\n  "default": true,\n  "MD013": false,\n  "MD033": { "allowed_elements": ["kbd"] }\n}',
        },
        {
          type: 'tip',
          text: 'L’aperçu montre le texte en cours, modifications non enregistrées comprises. Un fichier trop volumineux pour la coloration n’a pas d’aperçu.',
        },
      ],
    },
    panels: {
      title: 'Panneaux',
      summary:
        'Explorateur, Recherche, Sortie, Terminal… : des panneaux ancrables autour du centre, à disposer à votre goût.',
      keywords:
        'épingler désépingler masquer automatiquement panneau panneaux ancrer ancrage disposition zone groupe glisser guides redimensionner replier explorateur recherche structure sortie erreurs terminal tâches réinitialiser',
      blocks: [
        {
          type: 'p',
          text: 'Les outils de Baku sont des **panneaux** ancrés autour du centre : à gauche, à droite, en bas (sous le centre) ou tout en bas (sur toute la largeur). Plusieurs panneaux d’une zone se partagent un groupe d’onglets, ou plusieurs groupes côte à côte ou superposés, comme dans Visual Studio.',
        },
        {
          type: 'table',
          head: ['Panneau', 'Place d’origine', 'Contenu'],
          rows: [
            ['Explorateur', 'à gauche', 'les fichiers et les projets : [Explorateur](#explorer)'],
            [
              'Recherche',
              'à gauche',
              'rechercher et remplacer dans les fichiers : [Recherche](#search)',
            ],
            [
              'Structure',
              'à droite (fermé)',
              'les symboles du document actif : [Structure](#outline)',
            ],
            ['Sortie', 'en bas', 'la sortie des tâches et des générations : [Tâches](#tasks)'],
            ['Liste d’erreurs', 'en bas', 'les erreurs et avertissements : [Génération](#build)'],
            ['Terminal', 'en bas', 'les shells : [Terminal](#terminal)'],
            ['Tâches', 'en bas', 'les scripts et les tâches : [Tâches](#tasks)'],
            ['Tests', 'en bas', 'les tests de l’espace de travail : [Tests](#tests)'],
            ['Logs', 'en bas (fermé)', 'fichiers de logs, sources et traces : [Logs](#logs)'],
            [
              'Analyse',
              'en bas (fermé)',
              'les résultats de CodeQL et SonarQube : [Analyse](#analysis)',
            ],
            ['Console de débogage', 'en bas (fermé)', 'sortie et expressions : [Débogage](#debug)'],
            [
              'Variables, Espion',
              'en bas (fermé)',
              'les valeurs d’un programme arrêté : [Débogage](#debug)',
            ],
            [
              'Pile des appels, Points d’arrêt',
              'en bas (fermé)',
              'les appels et les points d’arrêt : [Débogage](#debug)',
            ],
            [
              'Vues des plugins',
              'à droite (fermé)',
              'Jira, Confluence, GitHub… : [Plugins](#plugins)',
            ],
            [
              'Assistant IA',
              'à droite (fermé)',
              'conversation et modifications : [Assistant IA](#ai)',
            ],
          ],
        },
        {
          type: 'p',
          text: 'Les panneaux fermés s’ouvrent quand on en a besoin (ceux du débogage au premier arrêt) ou depuis le menu **Panneaux**.',
        },
        { type: 'h', text: 'Afficher ou fermer' },
        {
          type: 'list',
          items: [
            'Le bouton **Panneaux**, à droite de la barre de titre, liste tous les panneaux : une coche pour ceux qui sont ouverts, et leur zone. Le menu reste ouvert pour en basculer plusieurs.',
            'Raccourcis : Explorateur {key:toggleSidebar}, Sortie {key:togglePanel}, Recherche {key:findInFiles}, Terminal {key:newTerminal}. Un raccourci affiche le panneau, ou le ferme s’il est déjà à l’écran ; celui de la Recherche l’affiche toujours et place le curseur dans son champ.',
            'La [palette de commandes](#commands) propose **Afficher le panneau** pour chacun.',
          ],
        },
        { type: 'h', text: 'Déplacer un panneau' },
        {
          type: 'steps',
          items: [
            '**Glissez** l’onglet du panneau : des **guides** apparaissent sur les bords de la fenêtre et au centre de chaque groupe.',
            'Lâchez-le sur un guide de bord pour l’ancrer dans cette zone, ou sur un guide de groupe pour l’**ajouter en onglet** ou créer un **nouveau groupe** à gauche, à droite, au-dessus ou en dessous.',
            'Sans glisser : **clic droit** sur l’onglet (ou **Maj+F10**) pour l’ancrer ailleurs, l’afficher à part, le fermer ou replier sa zone.',
          ],
        },
        { type: 'h', text: 'Épingler ou masquer automatiquement' },
        {
          type: 'list',
          items: [
            'L’**épingle** de l’en-tête d’un groupe le **désépingle**, comme dans Visual Studio : ses onglets se rangent dans une bande au bord de la fenêtre (à gauche, à droite ou en bas) et le centre reprend la place.',
            'Survolez un onglet de la bande : son panneau glisse par-dessus l’éditeur, et se cache quand le pointeur s’en va. Un **clic** le garde ouvert jusqu’à un clic ou un focus ailleurs.',
            'Clavier : **Tab** atteint les onglets de la bande, **Entrée** ouvre le panneau et y met le focus, **Échap** le cache et rend le focus là où il était. Les raccourcis et la commande **Afficher le panneau** l’ouvrent de la même façon.',
            'L’épingle couchée du panneau ouvert (ou **clic droit** sur l’onglet de la bande) le remet à sa place. L’état épinglé est gardé avec la disposition ; avec « réduire les animations », le panneau paraît sans glisser.',
          ],
        },
        { type: 'h', text: 'Redimensionner' },
        {
          type: 'list',
          items: [
            'Glissez la **poignée** entre une zone et le centre, ou entre deux groupes ; au clavier, donnez-lui le focus et utilisez les flèches.',
            'Double-clic sur une poignée : taille d’origine de la zone, ou partage moitié-moitié entre deux groupes.',
          ],
        },
        {
          type: 'tip',
          text: 'La disposition est gardée d’une session à l’autre. **Disposition d’origine**, en bas du menu Panneaux ou dans la palette, remet chaque panneau à sa place.',
        },
      ],
    },
    terminal: {
      title: 'Terminal',
      summary:
        'Des terminaux dans le panneau du bas, avec le shell de votre choix : PowerShell, cmd, Git Bash, WSL, bash, zsh, fish.',
      keywords:
        'terminal console shell invite de commandes powershell pwsh cmd git bash wsl ubuntu zsh fish copier coller lien diviser rechercher lien fichier chemin ligne shell espace de travail',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Terminal** lance des shells dans de vrais pseudo-terminaux : couleurs, programmes plein écran (`vim`, `htop`) et redimensionnement fonctionnent comme dans un terminal du système.',
        },
        { type: 'h', text: 'Ouvrir un terminal' },
        {
          type: 'steps',
          items: [
            '{key:newTerminal} ou le bouton **+** du panneau ouvre un terminal avec le shell par défaut.',
            'Il s’ouvre dans le dossier de l’espace de travail, ou dans le dossier sélectionné dans la vue **Fichiers** de l’[Explorateur](#explorer).',
            'Chaque terminal a son sous-onglet : **flèches gauche et droite** pour passer de l’un à l’autre, **Suppr**, clic du milieu ou croix pour le fermer.',
          ],
        },
        { type: 'h', text: 'Choisir le shell' },
        {
          type: 'list',
          items: [
            'La flèche à côté du **+** liste les shells détectés : sous Windows cmd, Windows PowerShell, PowerShell 7, Git Bash et les distributions WSL ; sous macOS et Linux votre shell de connexion, bash, zsh, fish et PowerShell s’ils sont installés.',
            '**Shell par défaut** : dans ce même menu, ou dans **Réglages › Général** ({key:settings}). **Automatique** prend PowerShell 7 s’il est installé (sinon Windows PowerShell) sous Windows, et votre shell de connexion ailleurs.',
            'Le terminal reprend les couleurs de la palette choisie (ses 16 couleurs comprises) et la police du code de l’[apparence](#appearance).',
          ],
        },
        { type: 'h', text: 'Diviser et rechercher' },
        {
          type: 'list',
          items: [
            '**Diviser** ({key:terminalSplit}, ou le bouton à côté du **+**) : un second terminal à côté de l’actif, même shell et même dossier, dans le même sous-onglet ; un clic dans un volet le rend actif.',
            '**Rechercher** ({key:terminalFind} dans un terminal, ou la loupe) : cherche dans la sortie du terminal actif ; **Entrée** et **Maj+Entrée** passent à l’occurrence suivante et précédente, avec la casse ou une expression régulière ; **Échap** revient au terminal.',
            '**Shell de cet espace de travail** : dans le menu de la flèche, un shell par défaut propre à l’espace de travail, prioritaire sur celui des réglages.',
          ],
        },
        { type: 'h', text: 'Copier, coller, liens' },
        {
          type: 'list',
          items: [
            'Sélectionner du texte le copie. {key:terminalCopy} copie aussi la sélection, {key:terminalPaste} colle ; Ctrl et la lettre restent au shell (interrompre, etc.).',
            'Les adresses web sont cliquables et s’ouvrent dans le navigateur. Les chemins de fichiers aussi (`src/app.ts:12:5`, `Program.cs(12,5)`, `in /w/Api/OrdersController.cs:line 42`) : un clic ouvre le fichier à cette ligne, relativement au dossier du terminal.',
            'Clic droit, ou Maj+F10 : copier, coller, tout sélectionner, effacer l’écran, fermer.',
          ],
        },
        {
          type: 'tip',
          text: 'Les terminaux appartiennent à leur [onglet d’espace de travail](#tabs) : chacun garde les siens, et fermer l’onglet arrête ses shells. Les raccourcis de Baku (palette, panneaux, onglets) restent actifs dans un terminal.',
        },
      ],
    },
    tasks: {
      title: 'Tâches et sortie',
      summary:
        'Les scripts npm, pnpm ou yarn et vos propres commandes, lancés depuis le panneau Tâches, leur sortie en couleurs dans le panneau Sortie.',
      keywords:
        'tâche tâches script scripts npm pnpm yarn package.json angular ng serve build test lancer arrêter redémarrer personnalisée commande sortie couleurs ansi filtre exporter tasks.json',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Tâches** liste ce que l’on lance souvent : les scripts de chaque `package.json` de l’espace de travail (la racine comme une application Angular dans `src/`), et vos **tâches personnalisées**. Chaque lancement a son canal dans le panneau **Sortie**.',
        },
        { type: 'h', text: 'Scripts npm, pnpm et yarn' },
        {
          type: 'list',
          items: [
            'Les scripts sont regroupés par `package.json` ; les dossiers ignorés par Git et `node_modules` ne sont pas parcourus.',
            'Le gestionnaire (npm, pnpm ou yarn) vient du champ `packageManager` ou du fichier de verrouillage (`pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`).',
            '**Lancer**, **Arrêter**, **Redémarrer** : les boutons de la ligne, un double-clic, **Entrée**, ou le clic droit. Arrêter termine aussi les processus lancés par la tâche (`ng serve` et ses travailleurs).',
            'La liste se met à jour d’elle-même quand un `package.json` change ; le bouton d’actualisation la relit.',
          ],
        },
        { type: 'h', text: 'Tâches personnalisées' },
        {
          type: 'steps',
          items: [
            'Le bouton **+** du panneau ouvre l’éditeur : un nom, une commande, ses arguments, un dossier relatif à la racine et des variables d’environnement (`NOM=valeur`).',
            '**Lecture de la sortie** : automatique selon la commande, ou npm et Angular CLI, compilateur TypeScript, MSBuild, texte brut.',
            'Les tâches sont enregistrées dans `.baku/tasks.json`, à partager avec l’équipe par Git. Le clic droit les modifie ou les supprime.',
          ],
        },
        { type: 'h', text: 'Panneau Sortie' },
        {
          type: 'list',
          items: [
            'La liste en haut à gauche choisit le canal : une tâche, ou la [génération](#build). Son état suit : en cours, terminé, échec avec le code de sortie.',
            'Les **couleurs** des outils sont gardées, dans la palette de l’apparence ; les erreurs et avertissements sont teintés. Un emplacement `fichier:ligne:colonne` est un lien : un clic ouvre le fichier à cette ligne.',
            '**Filtrer** par niveau (tout, avertissements et erreurs, erreurs) ou par texte ; **suivre la fin** reprend le défilement automatique, mis en pause dès que vous remontez.',
            '**Effacer**, **copier** ou **enregistrer** la sortie dans un fichier ; la croix ferme le canal (et arrête sa tâche). {key:togglePanel} affiche ou ferme le panneau.',
            '**Vue structurée** lit le canal comme des logs : colonnes, niveaux, exceptions, filtres par requête ([Logs structurés](#logs)).',
          ],
        },
        {
          type: 'tip',
          text: 'Les tâches appartiennent à leur [onglet d’espace de travail](#tabs) : fermer l’onglet les arrête, comme ses [terminaux](#terminal). Une commande interactive (qui attend une saisie) se lance plutôt dans un terminal.',
        },
      ],
    },
    build: {
      title: 'Générer une solution .NET',
      summary:
        'Générer, regénérer ou nettoyer la solution ou un projet avec le SDK .NET, et retrouver les erreurs dans la liste d’erreurs.',
      keywords:
        'générer génération build rebuild regénérer clean nettoyer dotnet msbuild configuration debug release erreur erreurs avertissement liste d’erreurs projet solution sdk trier tri regrouper groupe colonne largeur décharger recharger projet bouton barre de titre',
      blocks: [
        {
          type: 'p',
          text: 'Baku génère avec le **SDK .NET** installé (`dotnet build`), sans Visual Studio. La sortie s’affiche dans le canal **Génération** du panneau Sortie ; les erreurs et avertissements remplissent la **liste d’erreurs**.',
        },
        { type: 'h', text: 'Lancer une génération' },
        {
          type: 'list',
          items: [
            '**Générer la solution** : {key:build}, ou la [palette de commandes](#commands), qui propose aussi **Regénérer**, **Nettoyer** et **Annuler la génération**.',
            '**Un projet seul** : clic droit sur le projet dans l’[explorateur](#explorer) (ou sur la solution), puis Générer, Regénérer ou Nettoyer. Le bouton **Générer** de la barre de titre génère le [projet de démarrage](#debug), sa flèche la solution.',
            '**Décharger le projet** (clic droit sur un projet) : il est grisé dans l’explorateur, exclu des générations de la solution et du serveur de langage C#, et n’est plus un projet de démarrage ; **Recharger le projet** le rétablit. Gardé dans `.baku/projects.json`, jamais dans le `.sln`.',
            '**Configuration** : la liste de la barre de titre, à côté des commandes de génération (`Debug|Any CPU`, `Release|Any CPU`…), propre à chaque onglet. La génération, l’évaluation des projets par l’explorateur et le programme lancé par Exécuter et Déboguer (sa sortie `bin/<configuration>`) la suivent ; chaque projet prend la configuration que la solution lui associe (Gestionnaire de configurations).',
            'Pendant la génération, la barre d’état montre sa progression ; à la fin, son résultat (erreurs, avertissements, durée). Un clic ouvre la liste d’erreurs.',
          ],
        },
        { type: 'h', text: 'Liste d’erreurs' },
        {
          type: 'list',
          items: [
            'Comme dans Visual Studio : les boutons **erreurs**, **avertissements** et **messages** affichent ou masquent chaque gravité, avec leur nombre ; le champ filtre par texte.',
            'Colonnes : gravité, code (`CS0246`, `CA1848`…), description, projet, fichier, ligne. Les erreurs viennent d’abord ; chacune n’apparaît qu’une fois, même répétée dans le résumé de MSBuild.',
            '**Trier** : un clic (ou **Entrée**, **Espace**) sur l’en-tête d’une colonne trie la liste, un second clic inverse l’ordre ; une flèche montre la colonne triée. À valeur égale, la gravité puis le fichier et la ligne départagent.',
            '**Regrouper** : la liste **Regrouper** de la barre d’outils range les erreurs par projet, fichier, code ou gravité. Chaque groupe montre son nombre d’éléments et ses gravités ; un clic, **Entrée**, ou les flèches **→** et **←** le développent ou le réduisent, et deux boutons développent ou réduisent tout.',
            '**Largeur des colonnes** : faites glisser le séparateur entre deux en-têtes (ou flèches **←** **→** quand il a le focus) ; un double clic ajuste la colonne à son contenu. La description prend la place restante.',
            'Le tri, le regroupement et les largeurs sont gardés d’une session à l’autre.',
            'Un **clic** (ou **Entrée**) ouvre le fichier à la ligne et à la colonne de l’erreur ; les flèches parcourent la liste.',
            'Dans l’explorateur, chaque projet porte le nombre de ses erreurs et avertissements de la dernière génération. La liste s’affiche d’elle-même quand une génération échoue.',
          ],
        },
        { type: 'h', text: 'Sans SDK .NET' },
        {
          type: 'p',
          text: 'Si aucun SDK n’est trouvé, la barre d’état l’indique et la génération explique qu’il faut installer le **SDK .NET 8** ou plus récent (dot.net). Le reste de Baku fonctionne sans.',
        },
        {
          type: 'tip',
          text: 'Les messages de MSBuild sont lus en anglais, avec les chemins complets, pour que chaque emplacement soit cliquable ; les scripts npm ont leur propre lecture ([tâches](#tasks)).',
        },
      ],
    },
    netfx: {
      title: '.NET Framework : MSBuild de Visual Studio ou vérification de compilation',
      summary:
        'Sous Windows, les solutions .NET Framework (anciens projets ou net4x) sont générées avec le MSBuild de Visual Studio ; sans lui, et sous macOS et Linux, elles sont compilées avec le SDK .NET seul, en vrais assemblys, avec leurs erreurs dans la liste d’erreurs.',
      keywords:
        'net framework netfx ancien legacy net48 net472 vérification compilation compile check macos linux assemblys de référence packages.config wpf ssdt sqlproj msbuild windows mvc visual studio build tools vswhere msb4019 vstoolspath t4 texttemplating transformonbuild roslyn nunit mstest xunit tests web site wcf svc app_code mscorlib cs0103 using',
      blocks: [
        {
          type: 'p',
          text: 'Une solution qui a des projets **.NET Framework** (anciens projets `TargetFrameworkVersion v4.x`, ou projets SDK `net48`, `net472`…) importe souvent des cibles que seul Visual Studio a (modèles T4, applications web) : `dotnet build` s’y arrête avec `MSB4019`. Sous Windows, Baku génère une telle solution avec le **MSBuild de Visual Studio** ; sans lui, et sous macOS et Linux, en **vérification de compilation** : le SDK .NET seul compile de vrais assemblys .NET Framework. Dans les deux cas, les erreurs remplissent la [liste d’erreurs](#build) comme pour toute génération. La barre d’état dit lequel sert (**MSBuild de VS** ou **Vérification de compilation**) ; un clic ouvre cette page.',
        },
        { type: 'h', text: 'Le MSBuild de Visual Studio (Windows)' },
        {
          type: 'list',
          items: [
            'Baku trouve le `MSBuild.exe` du dernier Visual Studio ou des **Build Tools pour Visual Studio** (2017 ou plus récent, préversions comprises, avec le composant MSBuild) avec `vswhere`, installé avec eux.',
            'La génération est celle de Visual Studio : restauration (`PackageReference` et `packages.config`), génération en parallèle, configuration et plateforme de la barre d’état, sorties dans les dossiers `bin/`. Les modèles T4 à transformer à la génération s’exécutent, les applications web ont leurs cibles.',
            'Régénérer et Nettoyer passent par le même MSBuild ; arrêter une génération arrête tous ses processus.',
          ],
        },
        { type: 'h', text: 'Ce que fait la vérification de compilation' },
        {
          type: 'list',
          items: [
            'Rien n’est modifié dans le dépôt : Baku écrit des fichiers MSBuild dans son cache et les passe à `dotnet msbuild`. `obj/` et les sorties vont dans le cache de Baku, **pas dans les dossiers bin/ des projets**.',
            'Les **assemblys de référence** du .NET Framework (`Microsoft.NETFramework.ReferenceAssemblies`, MIT) sont téléchargés par NuGet à la première génération, dans le cache de Baku.',
            'Paquets NuGet : les `PackageReference` des anciens projets sont lus dans le résultat de la restauration de NuGet ; les paquets d’un `packages.config` sont téléchargés puis copiés dans le dossier `packages` de la solution, comme Visual Studio les restaure.',
            'Ressources en plusieurs cultures (assemblys satellites), applications ASP.NET MVC, anciens projets WPF (compilateur XAML du SDK .NET officiel). Les cibles de Visual Studio (T4, applications web, publication, TypeScript, MSTest, VSIX) sont remplacées par des **cibles vides** dans le cache de Baku : un import sans condition n’échoue plus, et elles n’apportent rien à la compilation.',
            'Sous Linux seulement : un fichier dont le nom ne diffère du projet que par la casse (`HomeFilter.cs` pour `HomeFIlter.cs`) est compilé quand même, avec un avertissement.',
            'Le `Directory.Build.props` de la solution est gardé, de même que les `CustomBeforeMicrosoftCommonTargets` et `CustomAfterMicrosoftCommonTargets` qu’elle définit.',
          ],
        },
        { type: 'h', text: 'Ce qu’elle ne fait pas' },
        {
          type: 'list',
          items: [
            '**L’exécution et les tests** des programmes .NET Framework demandent toujours Windows, comme IIS Express et la publication. Leur **débogage** est impossible dans Baku : netcoredbg ne débogue que .NET (CoreCLR).',
            'Les vues Razor ne sont pas compilées (comme dans une génération Visual Studio par défaut) ; les modèles T4 et le code EDMX ne sont pas régénérés (les fichiers enregistrés dans le dépôt sont compilés). Un projet qui transforme ses modèles à la génération (`TransformOnBuild`) reçoit une note dans la liste d’erreurs (`BAKU006`).',
            'Ignorés, avec une note dans la liste d’erreurs : les projets de base de données SQL Server (SSDT, `.sqlproj`) et les projets C++, qui demandent Visual Studio.',
            'WPF et Windows Forms demandent le SDK .NET de Microsoft : celui de certaines distributions Linux (recompilé depuis les sources) n’a pas la prise en charge du bureau Windows, et ces projets sont ignorés avec un avertissement qui le dit. Sous macOS, c’est toujours le SDK de Microsoft (installateur, `dotnet-install`, Homebrew).',
            'Les projets Windows Workflow Foundation 3 sont compilés, mais pas leurs workflows XOML (note `BAKU007`) : voir [Windows Workflow Foundation 3](#wf3).',
          ],
        },
        { type: 'h', text: 'Analyse à la saisie, tests et sites web' },
        {
          type: 'list',
          items: [
            'Le **serveur C#** (Roslyn) reçoit les mêmes assemblys de référence que la vérification de compilation (et, sans Visual Studio, ses cibles vides) : les erreurs (`CS0103` d’un nom inconnu…) et les `using` inutiles sont justes pendant la saisie, même pour un .NET Framework 4.6 que Visual Studio 2022 n’installe plus. Les téléchargements se font au démarrage du serveur, une seule fois.',
            'Un projet que le serveur charge mal (une référence introuvable, un import qui échoue) s’affiche dans la barre d’état (**C# · 1 projet mal chargé**) ; un clic en donne le détail.',
            'Les **projets de tests** des anciens formats (`packages.config`, `<Reference Include="nunit.framework">`, MSTest de Visual Studio, type de projet de test) apparaissent dans le panneau Tests. Sous Windows, `dotnet test` exécute leur assembly compilée, avec l’adaptateur du dossier `packages` ; sans débogueur ni couverture.',
            'Les **sites web** de Visual Studio (Web Site, services WCF `.svc` sans fichier projet) s’affichent comme leur dossier dans la solution : `Web.config`, `.svc`, `App_Code`. Choisis comme projet de démarrage, ils sont servis par **IIS Express** (Windows) sur le port `VWDPort` que la solution leur donne, sans génération (ASP.NET les compile au premier appel).',
            '**Réglages › Prérequis › .NET Framework de cet espace de travail** fait le point : projets et versions, MSBuild de Visual Studio, assemblys de référence (Developer Pack installé ou téléchargées par Baku), paquets `packages.config` présents dans `packages/`, transformation T4. **Restaurer** (ou la commande **Restaurer les paquets .NET Framework**) télécharge ce qui manque dans le panneau Sortie, puis le serveur C# recharge les projets.',
            'Au démarrage du serveur C#, ce qui manque est téléchargé une fois ; la barre d’état l’indique (**C# · Restoring the .NET Framework packages**).',
            'Un projet au format SDK (`Sdk="Microsoft.NET.Sdk"`, net48 compris) généré par le MSBuild de Visual Studio reçoit le SDK .NET que Baku utilise, pas le premier `dotnet` du PATH (souvent la version x86 sans SDK) ; Baku choisit une installation de Visual Studio qui a le résolveur de SDK .NET. L’erreur `MSB4236` (« The SDK ’Microsoft.NET.Sdk’ specified could not be found ») est expliquée dans la liste d’erreurs.',
          ],
        },
        { type: 'h', text: 'Choisir' },
        {
          type: 'list',
          items: [
            '**Réglages › Général › MSBuild pour .NET Framework** ({key:settings}). **Automatique** (par défaut) : le MSBuild de Visual Studio quand il est trouvé, sinon la vérification de compilation.',
            '**MSBuild de Visual Studio** : toujours ; s’il est introuvable, la génération le dit au lieu de compiler autrement.',
            '**Vérification de compilation** : toujours, même sous Windows avec Visual Studio (sorties dans le cache de Baku).',
            '**dotnet build** : la génération habituelle, qui échoue sur les cibles de Visual Studio.',
          ],
        },
        {
          type: 'tip',
          text: 'La première génération télécharge environ 140 Mo d’assemblys de référence par version du .NET Framework (une fois pour toutes les solutions) ; les suivantes prennent quelques secondes.',
        },
      ],
    },
    debug: {
      title: 'Déboguer .NET, Node.js et le navigateur',
      summary:
        'Points d’arrêt, pas à pas, pile des appels, variables, espions et console de débogage, avec netcoredbg (.NET), vscode-js-debug (Node.js, Chrome, Edge) et probe-rs (cartes Arduino) ; sessions composées.',
      keywords:
        'déboguer débogage debug débogueur netcoredbg point d’arrêt breakpoint condition passage journalisation logpoint pas à pas pile appels thread variables espion watch console évaluer exception attacher processus profil launchsettings iis express web asp.net blazor worker utilisateur session démarrage f5 f9 f10 f11 node nodejs npm javascript typescript chrome edge navigateur angular react vite source map carte sources js-debug composée launch.json configuration attacher inspect exécuter sans débogage ctrl+f5 framework multi-ciblage paramètres des exceptions uniquement mon code jusqu’au curseur instruction suivante net framework arguments ligne de commande jeu d’arguments commandlineargs',
      blocks: [
        {
          type: 'p',
          text: 'Baku débogue les applications .NET (console, ASP.NET Core) avec **netcoredbg**, un débogueur libre (MIT) téléchargé au premier usage (3,5 Mo, empreinte vérifiée). Le débogueur de Visual Studio (vsdbg) n’est pas utilisable hors des produits Microsoft.',
        },
        { type: 'h', text: 'Démarrer' },
        {
          type: 'steps',
          items: [
            'Choisissez le **projet de démarrage** dans la barre de titre (la première application par défaut, mémorisé par espace de travail) : exécutables console et bureau, projets **web** (ASP.NET Core MVC, Razor Pages, Blazor Server, Web API), services **worker**, projets de tests. S’il en a plusieurs, choisissez son **profil de lancement** (`Properties/launchSettings.json` : URL, variables d’environnement, arguments). Les profils **IIS Express** sont listés mais pas lancés : Baku exécute le projet lui-même (profils `Project`) ; un profil avec `launchBrowser` ouvre son `launchUrl` dans votre navigateur dès que le serveur répond.',
            'Une application **ASP.NET** historique (.NET Framework, type de projet application web) est listée aussi, signalée : elle s’exécute dans IIS Express, qui exige Windows et que Baku ne lance pas encore. Elle ne peut pas non plus être déboguée en s’attachant : **netcoredbg ne débogue que .NET (CoreCLR)**, pas le .NET Framework ; déboguez-la avec Visual Studio, ou passez-la à .NET 8 ou plus récent.',
            '**Démarrer le débogage** : {key:debugStart} ou le bouton ▶. Baku génère d’abord le projet ([génération](#build)) ; si elle échoue, il propose de lancer la dernière version générée.',
            'Le programme démarre comme avec `dotnet run` : `applicationUrl` devient `ASPNETCORE_URLS`, le dossier du projet est le dossier de travail. Sa sortie s’affiche dans le canal **Débogage** du panneau Sortie.',
            '**HTTPS** : une application sur une adresse `https://` a besoin du certificat de développement de .NET. S’il manque ou n’est pas approuvé, Baku propose de le créer et de l’approuver (`dotnet dev-certs https --trust`) avant le démarrage ; macOS demande alors votre mot de passe, Windows une confirmation. **Démarrer sans** lance le programme tel quel ; Baku repose la question après son prochain redémarrage.',
            '**Attacher à un processus** (bouton de la barre de titre, ou la palette) : un tableau des processus lancés (nom, PID, titre de la fenêtre ou ligne de commande, utilisateur, type, session) qui s’agrandit avec la fenêtre. **Mes processus** par défaut, ou **Tous les processus** ; les processus .NET et Node.js seulement, ou tous ; tapez pour filtrer, cliquez sur un en-tête pour trier, faites glisser un séparateur pour redimensionner. **Entrée** ou un double clic attache netcoredbg (.NET) ou js-debug (Node.js) ; l’arrêt du débogage le détache sans terminer le processus. Un processus **.NET Framework** (Windows) est signalé comme tel mais ne peut pas être attaché : netcoredbg ne débogue que le CoreCLR.',
          ],
        },
        { type: 'h', text: 'Générer et exécuter' },
        {
          type: 'list',
          items: [
            '**Générer** (marteau à côté du projet de démarrage) : génère le projet de démarrage ; sa flèche génère, regénère ou nettoie le projet ou toute la solution ({key:build}).',
            '**Exécuter sans débogage** ({key:runWithoutDebugging}, ou ▷) : génère, puis démarre ce que {key:debugStart} déboguerait, sans le débogueur : le projet de démarrage avec son profil de lancement (URL, variables, `launchBrowser`), ou chaque membre d’une configuration composée (une configuration de navigateur ouvre sa page dans votre navigateur). Chaque programme a son canal dans le panneau Sortie ; le bouton ■ à côté les arrête tous, avec tous les processus qu’ils ont lancés.',
            '**Arguments du programme** (liste à côté du profil, comme les arguments de ligne de commande de Visual Studio) : ceux du profil de lancement (`commandLineArgs`), **Sans argument**, ou un **jeu d’arguments** ; F5 et {key:runWithoutDebugging} passent celui choisi. **Modifier les jeux d’arguments…** les nomme, les ordonne et montre les arguments tels que le programme les reçoit (les guillemets gardent `"deux mots"` entier). **Exécuter tous les jeux d’arguments** (flèche à côté de ▶, ou la palette) génère une fois, puis lance le projet avec chaque jeu, l’un après l’autre, chacun dans son canal Sortie ; un résumé donne leurs codes de sortie, ■ arrête la série. Les jeux sont enregistrés pour vous dans Baku, par projet, jamais dans le projet.',
            '**Mémorisé** : le projet de démarrage, son profil, ses arguments, son framework et la configuration de solution (`Release|x64`) reviennent quand vous rouvrez la solution ou relancez Baku.',
            '**Framework cible** : quand le projet de démarrage en cible plusieurs (`<TargetFrameworks>net9.0;net8.0</TargetFrameworks>`), une liste à côté du profil choisit celui qui est généré (`dotnet build -f`), exécuté et débogué.',
            '**Façons de démarrer** (flèche à côté de ▶) : démarrer le débogage, démarrer le débogage avec le profiler (le panneau Profiler suit le programme dès que le débogueur connaît son processus), exécuter sans débogage, ou exécuter sans débogage avec le profiler. Pendant le débogage, le bouton du profiler de la barre d’outils suit la session en cours.',
            '**Projet à jour** : comme la vérification rapide de Visual Studio, un démarrage ne lance pas dotnet build quand aucun fichier du projet, des projets qu’il référence ou de leurs imports (Directory.Build.props, global.json, NuGet.config…) n’a changé depuis sa dernière génération réussie ; le canal de génération le dit. Les boutons Générer génèrent toujours. Réglage : Paramètres › Génération.',
            '**Programme déjà lancé** : une génération pendant qu’un programme de l’onglet tourne échouerait sur ses fichiers verrouillés ; Baku propose de l’arrêter d’abord. Profiler un programme déjà lancé (débogué ou non) suit son processus sans le relancer.',
          ],
        },
        { type: 'h', text: 'Node.js, le navigateur et les sessions composées' },
        {
          type: 'p',
          text: 'Les programmes Node.js et les applications web (Angular, React, Vite) se déboguent avec **vscode-js-debug** (MIT), téléchargé à la première utilisation (1,2 Mo, empreinte vérifiée) et exécuté par le Node.js de votre machine (version 20 ou plus récente). Le navigateur est votre **Chrome** ou votre **Edge**, ouvert avec un profil à lui ; Baku le dit quand il n’en trouve aucun.',
        },
        {
          type: 'list',
          items: [
            '**Configurations de lancement** (bouton ⚙ de la barre de titre, ou la palette : *Configurations de lancement…*) : un projet .NET et son profil, un **script** Node.js ou un **script npm** (`npm start` lance `ng serve` ou `vite`), un **attachement** à `node --inspect`, un **navigateur** ouvert sur l’adresse du serveur de développement (`http://localhost:4200`) avec le dossier servi pour les cartes de sources.',
            'Une **configuration composée** en démarre plusieurs ensemble, par exemple l’API ASP.NET Core, `ng serve` et Chrome : un seul {key:debugStart}, un seul {key:debugStop} les arrête toutes. Les projets .NET sont générés d’abord ; le navigateur attend que son serveur de développement réponde.',
            'Choisissez ce que démarre {key:debugStart} dans la liste de la barre de titre : un projet de démarrage, une configuration ou une configuration composée. Les points d’arrêt des fichiers `.ts` se placent grâce aux cartes de sources.',
            'La **pile des appels** montre toutes les sessions : les processus et les pages que js-debug débogue sous la session qui les a démarrés, chacun avec sa pile. Un clic sur une session ou un cadre lui donne le focus : le pas à pas, les variables et la console de débogage la suivent.',
          ],
        },
        { type: 'code', title: '.baku/launch.json', code: LAUNCH_EXAMPLE },
        {
          type: 'p',
          text: 'Les sketches des cartes Arduino (UNO R4, Pico, ESP32-C3…) se déboguent sur la carte par une sonde avec **probe-rs** : voir la rubrique **Cartes Arduino**.',
        },
        {
          type: 'tip',
          text: 'Le fichier `.baku/launch.json` est fait pour être validé : toute l’équipe a les mêmes configurations. Exceptions : voir **Paramètres des exceptions** plus bas.',
        },
        { type: 'h', text: 'Points d’arrêt' },
        {
          type: 'list',
          items: [
            '**Clic** dans la marge à gauche des numéros de ligne, ou {key:toggleBreakpoint} dans l’éditeur : ajoute ou retire un point d’arrêt. Un clic droit dans la marge ouvre son menu ; **Maj + clic** ouvre ses réglages.',
            '**Conditionnel** : une expression C# (`order.Total > 100`) ; **nombre de passages** : égal à, au moins, multiple de ; **point de journalisation** : un message écrit dans la console de débogage sans arrêter, `{expression}` remplacée par sa valeur.',
            'Le panneau **Points d’arrêt** les liste, avec les **points d’arrêt de fonction** (`Espace.Classe.Méthode`) et le bouton **Paramètres des exceptions…**. **Espace** active ou désactive, **Entrée** modifie, **Suppr** supprime.',
            'Un point d’arrêt creux n’est pas encore lié (pas de code à cette ligne, ou module non chargé). Les points d’arrêt suivent les modifications du fichier et sont gardés par Baku pour chaque espace de travail.',
          ],
        },
        { type: 'h', text: 'Quand le programme s’arrête' },
        {
          type: 'table',
          head: ['Action', 'Raccourci'],
          rows: [
            ['Continuer', '{key:debugStart}'],
            ['Pas à pas principal', '{key:stepOver}'],
            ['Pas à pas détaillé', '{key:stepInto}'],
            ['Pas à pas sortant', '{key:stepOut}'],
            ['Exécuter jusqu’au curseur', '{key:runToCursor}'],
            ['Définir l’instruction suivante', '{key:setNextStatement}'],
            ['Interrompre un programme en cours', '{key:debugPause}'],
            ['Redémarrer', '{key:debugRestart}'],
            ['Arrêter le débogage', '{key:debugStop}'],
          ],
        },
        {
          type: 'list',
          items: [
            'L’instruction en cours est surlignée dans l’éditeur. Survolez une variable ou une expression (`order.Total`) pour voir sa valeur.',
            '**Pile des appels** : le thread arrêté (la liste en change), ses cadres ; le code du framework est regroupé en **[Code externe]**. Un clic sur un cadre ouvre sa ligne ; les variables suivent.',
            '**Variables** : les variables locales du cadre, développées à la demande ; une valeur changée depuis l’arrêt précédent est en rouge. Clic droit : copier, ou ajouter aux espions.',
            '**Espion** : des expressions réévaluées à chaque arrêt. **Console de débogage** : évaluez une expression dans le cadre sélectionné (**↑** / **↓** rappellent les précédentes).',
          ],
        },
        { type: 'h', text: 'Exceptions, Uniquement mon code, jusqu’au curseur' },
        {
          type: 'list',
          items: [
            '**Paramètres des exceptions** (panneau Points d’arrêt, ou la palette) : les types d’exception .NET courants par espace de noms, cochés pour **arrêter à la levée** (un espace de noms ou toute la liste d’un coup), une recherche, et vos propres types (`Contoso.Shop.OrderRejectedException`). **Non gérées par mon code** arrête là où votre code n’intercepte pas une exception. Pour JavaScript : exceptions **interceptées** et **non interceptées**, avec une condition facultative (`error.name == "HttpError"`). Gardés par espace de travail, appliqués aussitôt aux sessions en cours.',
            'Un type est comparé par son nom exact : cocher `System.Exception` n’arrête pas sur les exceptions qui en dérivent.',
            '**Uniquement mon code** (le bouton en forme de personne de la barre de titre, ou Réglages › Général) : le pas à pas ignore le code du framework et de `node_modules`. Aucun des deux débogueurs ne le change en cours de route : une session lancée redémarre.',
            '**Exécuter jusqu’au curseur** ({key:runToCursor}, ou le clic droit de l’éditeur) : continue jusqu’à la ligne du curseur (le débogage démarre d’abord si rien ne tourne), par un point d’arrêt temporaire ; un autre point d’arrêt rencontré avant arrête là.',
            '**Définir l’instruction suivante** ({key:setNextStatement}) demande un débogueur qui le permet : ni netcoredbg ni js-debug ne le font aujourd’hui, Baku dit donc pourquoi au lieu de la déplacer.',
          ],
        },
        {
          type: 'tip',
          text: 'Les raccourcis suivent le préréglage du clavier ([raccourcis](#shortcuts)) : avec Rider, {key:debugStart} continue, {key:stepOver} et {key:stepInto} avancent, {key:toggleBreakpoint} pose un point d’arrêt.',
        },
      ],
    },
    tests: {
      title: 'Tests unitaires',
      summary:
        'Le panneau Tests trouve, lance et débogue les tests xUnit, NUnit et MSTest, et ceux de Vitest, Jest, Karma et Playwright.',
      keywords:
        'test tests unitaires explorateur xunit nunit mstest vstest testing platform mtp trx vitest jest karma jasmine angular ng test builder unit-test angular.json nx playwright lancer déboguer échec pile codelens js-debug point arrêt spec chrome',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Tests** montre les tests de l’espace de travail en arbre : projet, puis espace de noms ou fichier, puis classe ou suite `describe`, puis test, et les cas d’un test paramétré (une théorie, un `TestCase`, un `DataRow`). Chacun a son état et sa durée.',
        },
        { type: 'h', text: 'Frameworks' },
        {
          type: 'table',
          head: ['Type', 'Trouvé par', 'Lancé avec'],
          rows: [
            [
              '.NET : xUnit (v2, v3), NUnit, MSTest',
              '`IsTestProject`, les paquets `Microsoft.NET.Test.Sdk`, `xunit*`, `NUnit*`, `MSTest*`',
              '`dotnet test` et un rapport TRX (VSTest), ou l’application de test et son rapport TRX (Microsoft.Testing.Platform)',
            ],
            [
              'Vitest, Jest',
              'les dépendances du `package.json` et les fichiers de configuration',
              'l’exécuteur du paquet, rapport JSON',
            ],
            [
              'Angular : Vitest sous le builder',
              'le builder `@angular/build:unit-test` de la cible `test` d’`angular.json` (ou d’un `project.json` Nx), Angular 21 et suivants',
              '`ng test <projet>`, une seule exécution, le rapport JSON du builder',
            ],
            [
              'Angular : Karma',
              'les builders `:karma` (ou `unit-test` avec `runner: "karma"`)',
              '`ng test <projet> --watch=false`, la sortie de Karma',
            ],
            ['Karma seul', '`karma`, `karma.conf.*`', '`ng test --watch=false` ; pas débogué'],
            [
              'Playwright Test',
              '`@playwright/test`, `playwright.config.*`',
              'rapport JSON ; listé, pas débogué',
            ],
          ],
        },
        {
          type: 'list',
          items: [
            'Les tests viennent tout de suite des sources (attributs de test en C# et F#, `describe` / `it` / `test` en JavaScript et TypeScript), dans l’espace de travail et ses dossiers attachés. Après une génération, `--list-tests` ajoute les tests .NET que les sources ne montrent pas (hérités, générés).',
            'La liste se met à jour quand un fichier de test change et après chaque génération ; le bouton d’actualisation la relit.',
            'Un espace de travail Angular donne un projet par projet Angular dont la cible `test` utilise les builders d’Angular (marqué **ng test** dans l’arbre) : ses tests sont ceux de sa racine des sources. Un simple `vitest run` manquerait la compilation et les globales du builder : Baku passe donc toujours par `ng test` (ou `nx test`).',
          ],
        },
        { type: 'h', text: 'Lancer et déboguer' },
        {
          type: 'list',
          items: [
            '**Lancer tous les tests**, **Relancer les échecs**, **Lancer** le projet, le groupe ou le test sélectionné : depuis la barre d’outils, le bouton de la ligne ou le clic droit (**Maj+F10**). La palette ({key:commandPalette}) lance aussi les tests du fichier courant.',
            'Les projets .NET sont d’abord générés ([génération](#build)) ; une génération en échec arrête l’exécution, ses erreurs dans la liste d’erreurs.',
            'Chaque projet écrit sa sortie dans son propre canal du [panneau Sortie](#tasks). **Annuler** arrête l’exécution et tous les processus qu’elle a lancés.',
            '**Déboguer** un test .NET : Baku génère le projet, lance l’hôte de test en attente d’un débogueur et y attache netcoredbg, pour que vos [points d’arrêt](#debug) s’arrêtent dans le test.',
            '**Déboguer** un test Vitest ou Jest : le débogueur JavaScript ([js-debug](#debug)) lance lui-même l’exécuteur, avec un seul processus de travail et sans délai d’expiration des tests ; un point d’arrêt dans un fichier `.test.ts` ou `.spec.ts` s’arrête donc dans la source TypeScript, et le test n’échoue pas pendant qu’il attend. La sortie de l’exécuteur va toujours dans le canal du projet et les résultats dans le panneau ; **Annuler** ou arrêter la session de débogage termine l’exécution et ses processus.',
            '**Déboguer** un test du builder de tests unitaires d’Angular : `ng test` est lancé de la même façon sous js-debug, et le builder reçoit une configuration Vitest de Baku (un seul processus de travail, sans délai d’expiration) par-dessus celle du projet.',
            '**Déboguer** un test Karma des builders d’Angular : Karma démarre sans navigateur à lui, puis le débogueur JavaScript ouvre la page de Karma dans Chrome ; les specs s’exécutent ainsi dans un navigateur débogué dès le départ, et un point d’arrêt dans un fichier `.spec.ts` s’arrête avant que la spec ne s’exécute. Karma ne lâche pas la page pendant la pause. Quand Karma se termine, sa page se ferme ; arrêter la session de débogage termine aussi Karma.',
            'Karma sans les builders d’Angular (un `karma.conf.js` lancé autrement) se lance mais ne se débogue pas : Karma ouvre son propre navigateur et exécute toutes les specs dès qu’il se connecte.',
          ],
        },
        { type: 'h', text: 'Résultats' },
        {
          type: 'list',
          items: [
            'Le **filtre** garde les tests dont le nom, la classe ou le fichier contient le texte ; **Échecs seulement** garde ceux en échec.',
            'Le test sélectionné montre son message, sa pile d’appels et ce qu’il a écrit ; un emplacement de la pile (`OrderTests.cs:line 15`) ouvre le fichier à cette ligne. **Entrée** ou un double clic ouvre le test lui-même.',
            'Dans l’éditeur, **Lancer** et **Déboguer** apparaissent au-dessus de chaque méthode de test et de chaque `it` / `test`, avec le dernier résultat à côté.',
          ],
        },
        {
          type: 'tip',
          text: 'Un test qui attend un débogueur affiche **Waiting for debugger attach** dans sa sortie : arrêter la session de débogage, ou annuler l’exécution, le termine.',
        },
        {
          type: 'tip',
          text: 'Le builder expérimental de tests unitaires d’Angular 20 n’a ni fichier de rapport ni filtre : tout son projet s’exécute, et ses résultats ne sont que dans la sortie.',
        },
      ],
    },
    coverage,
    ef,
    wf3,
    boards,
    serial,
    native,
    t4,
    profiler,
    aspire,
    scratch,
    notes,
    stack,
    devtools,
    npm,
    trust,
    styles,
    legacy,
    preview,
    prerequisites,
    integrations,
    git,
    groups,
    patterns,
    whitespace,
    migrate,
    notifications,
    outline,
    decompiled,
    languages,
    logs,
    logSources,
    resources,
    plugins: {
      title: 'Plugins',
      summary:
        'Les plugins ajoutent à Baku des commandes, des panneaux, des analyses et de l’aide dans l’éditeur ; chacun s’exécute à part et ne fait que ce que vous avez approuvé.',
      keywords:
        'plugin plugins extension extensions bakuplugin permissions résultats analyse sarif codeql sonarqube sécurité installer',
      blocks: [
        {
          type: 'p',
          text: 'Les plugins s’installent dans **Réglages › Plugins**. Les plugins intégrés sont livrés avec Baku ; les autres s’installent depuis un dossier ou un fichier `.bakuplugin`. Chaque plugin est **désactivé** tant que vous ne l’activez pas, pour vous ou seulement pour l’espace de travail de l’onglet actif, et il ne démarre qu’au besoin (une commande de la palette, un langage, un fichier de l’espace de travail, un panneau affiché).',
        },
        { type: 'h', text: 'Permissions' },
        {
          type: 'p',
          text: 'Activer un plugin affiche ce qu’il demande : les programmes qu’il peut lancer, les hôtes qu’il peut joindre, la lecture ou l’écriture de l’espace de travail, des secrets gardés dans le trousseau du système sous son propre nom, des résultats d’analyse et des décorations de l’éditeur. Baku refuse tout le reste. Une mise à jour qui demande davantage est approuvée à nouveau.',
        },
        {
          type: 'list',
          items: [
            'Un réglage secret (un jeton) va directement dans le trousseau : le plugin peut s’en servir dans ses requêtes, jamais le lire.',
            'Un serveur saisi dans un réglage du plugin (SonarQube, Jira Data Center) peut être sur le réseau local ; les autres hôtes seulement sur internet.',
            'Un plugin qui plante ou ne répond plus est arrêté sans gêner Baku ; **Redémarrer** le relance.',
          ],
        },
        { type: 'h', text: 'Vues des plugins' },
        {
          type: 'list',
          items: [
            'Les vues d’un plugin (Tickets de Jira, Pages de Confluence, GitHub, quality gate de SonarQube) s’affichent dans le panneau **Vues des plugins**, à droite. À l’activation d’un plugin, sa première vue s’ouvre une fois, avec une notification pour y revenir.',
            'Pour les rouvrir : le bouton **Vues des plugins** (pièce de puzzle) de la barre de titre, qui les liste toutes ; la palette ({key:commandPalette}, **Vue : Jira · Tickets**…) ; ou les boutons **Ouvrir …** du plugin dans **Réglages › Plugins**.',
            'Une barre sépare la liste et le détail d’un élément : faites-la glisser, ou donnez-lui le focus et utilisez les flèches (Maj : plus vite ; Entrée : taille par défaut). **Masquer la liste** (barre de la vue) donne tout le panneau au détail ; ses boutons ↑ ↓ (ou **Alt+↑** / **Alt+↓**) passent à l’élément précédent ou suivant. La taille et ce choix sont gardés pour chaque vue.',
          ],
        },
        { type: 'h', text: 'Résultats d’analyse' },
        {
          type: 'p',
          text: 'Les plugins d’analyse (CodeQL, SonarQube) publient leurs résultats dans le panneau **Analyse** : par gravité, règle ou fichier, avec des filtres, l’aide de la règle et les étapes de la source jusqu’au point sensible. L’éditeur les souligne. **Écartez** un résultat avec une raison : elle est écrite dans `.baku/analysis.json` dans l’espace de travail, pour la partager avec l’équipe.',
        },
        {
          type: 'tip',
          text: 'Écrire un plugin : voir `docs/plugins.md` et l’exemple `examples/plugins/hello`.',
        },
      ],
    },
    ai,
    analysis: {
      title: 'Analyse de code : CodeQL et SonarQube',
      summary:
        'Résultats de sécurité et de qualité de CodeQL et SonarQube dans le panneau Analyse, avec les outils que vous avez installés.',
      keywords:
        'codeql sonarqube sonarcloud sonar scanner sécurité analyse sarif code scanning github alertes quality gate hotspot vulnérabilité résultats',
      blocks: [
        {
          type: 'p',
          text: 'Deux **plugins intégrés**, désactivés tant que vous ne les activez pas dans **Réglages › Plugins** : **CodeQL** et **SonarQube**. Baku pilote les outils installés et licenciés sur votre poste (la CLI CodeQL ou `gh codeql`, `dotnet-sonarscanner`, `sonar-scanner`) et votre serveur SonarQube par son API Web ; il ne les fournit ni ne les télécharge jamais.',
        },
        { type: 'h', text: 'CodeQL' },
        {
          type: 'list',
          items: [
            'La CLI est celle du réglage **CLI CodeQL**, sinon `codeql` du `PATH`, sinon l’extension de GitHub CLI `gh codeql`. **Afficher la CLI utilisée** donne sa version.',
            'Langages : C# (sans compilation, `build-mode none`, ou **compilation tracée** de la solution) et JavaScript / TypeScript, ceux de l’espace de travail par défaut. Suite de requêtes : par défaut, sécurité étendue, ou sécurité et qualité, plus vos propres packs ou fichiers `.ql`.',
            'Lancez **CodeQL : Créer ou rafraîchir la base**, puis **CodeQL : Analyser l’espace de travail** depuis la palette. La base reste dans le cache du plugin, par espace de travail et par langage ; une base absente est d’abord créée. **Analyser les fichiers modifiés** ne montre que les résultats des fichiers modifiés depuis le dernier commit (et depuis la branche de son réglage).',
            'L’exécution est dans le panneau **Sortie** (canal CodeQL) ; **Arrêter**, l’élément de la barre d’état ou **Annuler l’analyse** l’arrête avec ses processus.',
            'Chaque résultat montre l’aide de la règle et ses **chemins de données** : les étapes de la source au puits, chacune ouvre son emplacement.',
          ],
        },
        { type: 'h', text: 'Code scanning de GitHub' },
        {
          type: 'p',
          text: '**CodeQL : Afficher les alertes code scanning de GitHub** liste les alertes ouvertes du dépôt (la branche en cours, sinon la branche par défaut) à côté des résultats locaux, avec le compte du plugin **GitHub** (**Réglages › Plugins**) ou le jeton des réglages du plugin. Une alerte peut être écartée (faux positif, ne sera pas corrigé, utilisé dans les tests) ou rouverte sur GitHub.',
        },
        { type: 'h', text: 'SonarQube et SonarCloud' },
        {
          type: 'list',
          items: [
            'Réglages : le serveur (SonarCloud par défaut) et son organisation, un jeton utilisateur (gardé dans le trousseau du système), la clé du projet (lue dans `sonar-project.properties` ou `SonarQube.Analysis.xml` si elle est vide), la branche ou la pull request (la branche en cours par défaut).',
            '**SonarQube : Rafraîchir les issues et la quality gate** affiche les issues ouvertes et les hotspots de sécurité à revoir dans le panneau Analyse, la quality gate dans la barre d’état et dans le panneau **Vues des plugins**.',
            'Sur une issue : **Accepter**, **Marquer comme faux positif**, **Attribuer** ; sur un hotspot : **Revue** (sûr, corrigé, reconnu). La modification est faite sur le serveur, après confirmation.',
            '**SonarQube : Lancer une analyse** exécute `dotnet sonarscanner begin`, `dotnet build`, `dotnet sonarscanner end` pour une solution (ou `sonar-scanner` sinon), attend que le serveur l’ait traitée, puis rafraîchit.',
          ],
        },
        {
          type: 'tip',
          text: 'Le jeton n’atteint jamais le plugin : Baku le met dans les requêtes et dans `SONAR_TOKEN` pour les scanners. Voir [Plugins](#plugins) pour les permissions.',
        },
      ],
    },
    commands: {
      title: 'Palette de commandes',
      summary: 'Toutes les actions de Baku, à portée de clavier : {key:commandPalette}.',
      keywords: 'palette commande commandes recherche action raccourci clavier',
      blocks: [
        {
          type: 'p',
          text: 'La **palette de commandes** réunit les actions de Baku : ouvrir un espace de travail, gérer les onglets, afficher un panneau, ouvrir l’aide… Chaque commande indique son raccourci quand elle en a un.',
        },
        {
          type: 'steps',
          items: [
            'Ouvrez-la avec {key:commandPalette} (le même raccourci la referme).',
            'Tapez quelques lettres : elles n’ont pas besoin de se suivre, les accents et les majuscules sont ignorés, et les débuts de mots comptent davantage (« ap » trouve **Afficher le panneau**).',
            'Choisissez avec les flèches, puis **Entrée** ; **Échap** ferme la palette.',
          ],
        },
        {
          type: 'list',
          items: [
            'Sans recherche, les commandes sont rangées par groupe : Espace de travail, Affichage, Aide.',
            'La palette trouve aussi les fichiers : {key:quickOpen} l’ouvre sur les fichiers de l’espace de travail, et `>` tapé en premier revient aux commandes ([Aller au fichier](#editor)).',
            'Une commande indisponible (par exemple **Onglet suivant** avec un seul onglet) n’est pas proposée.',
          ],
        },
        {
          type: 'tip',
          text: 'Tous les raccourcis sont listés dans [Raccourcis clavier](#shortcuts).',
        },
      ],
    },
    appearance: {
      title: 'Apparence et langue',
      summary:
        'Thèmes clairs et sombres, couleur d’accent, densité, taille du texte, animations, saisons et fêtes, et langue de l’interface.',
      keywords:
        'thème thèmes sombre clair système darcula one dark nord solarized github visual studio intellij contraste élevé accent couleur densité police taille texte zoom focus animations mouvement saisons saison fêtes noël nouvel an pâques hiver printemps été automne neige pétales lucioles feuilles feux d’artifice logo bonnet chapeau orthodoxe hémisphère langue français anglais serbe réglages',
      blocks: [
        {
          type: 'p',
          text: 'L’apparence se règle dans les **Réglages** ({key:settings}), sections **Apparence** et **Accessibilité**. Chaque changement s’applique aussitôt.',
        },
        { type: 'h', text: 'Thèmes' },
        {
          type: 'list',
          items: [
            '**Mode** : Système (suit le réglage clair ou sombre de votre système), Sombre ou Clair. Un thème est choisi pour chaque mode.',
            '**Thèmes sombres** : Baku sombre, Darcula, One Dark, Nord, Solarized sombre, GitHub sombre, Visual Studio sombre, Saisons sombre, Contraste élevé sombre.',
            '**Thèmes clairs** : Baku clair, IntelliJ clair, GitHub clair, Solarized clair, Visual Studio clair, Saisons clair, Contraste élevé clair.',
            '**Contraste élevé du système** : quand macOS ou Windows demande plus de contraste, le thème à contraste élevé remplace celui choisi.',
          ],
        },
        { type: 'h', text: 'Saisons et fêtes' },
        {
          type: 'p',
          text: 'Comme un « doodle », Baku suit le calendrier : **Noël** (du 1er au 29 décembre), **Nouvel An** (du 30 décembre au 2 janvier), **Pâques** (du dimanche des Rameaux au lundi de Pâques), et entre les fêtes la saison : **hiver**, **printemps**, **été**, **automne** (à partir du jour de l’équinoxe ou du solstice).',
        },
        {
          type: 'list',
          items: [
            '**Saisons sombre** et **Saisons clair** : des thèmes dont les couleurs changent avec l’occasion (sapin et houx à Noël, bleu nuit et or au Nouvel An, cerisier au printemps…). Un **ciel animé** discret les accompagne : neige qui se tasse en bas de la fenêtre, confettis et feux d’artifice, pétales, lucioles ou feuilles mortes, que la souris écarte ; de temps en temps, quelqu’un passe.',
            '**Logo de saison** : quel que soit le thème, le logo de la barre de titre et de la page d’accueil porte l’accessoire de l’occasion (bonnet du Père Noël, chapeau de fête, oreilles de lapin, bonnet de laine, couronne de fleurs, chapeau de paille, béret).',
            '**Occasion** : selon la date, ou celle de votre choix toute l’année. **Hémisphère** Sud : saisons inversées. **Calendrier des fêtes** orthodoxe : Pâques du calendrier julien, Noël le 7 janvier.',
            'Le jour de Noël, du Nouvel An, de Pâques et le premier jour de chaque saison, les thèmes « Saisons » vous adressent leurs vœux, une fois. Le ciel ne s’anime jamais sans animations ; le réglage **Ciel animé** l’arrête en gardant les couleurs. Quelques surprises s’y cachent : à vous de les trouver.',
          ],
        },
        { type: 'h', text: 'Couleurs et confort' },
        {
          type: 'list',
          items: [
            '**Couleur d’accent** : celle du thème ou une couleur personnalisée, pour les boutons, la sélection et le focus. Les thèmes à contraste élevé gardent la leur.',
            '**Densité** : hauteur des lignes des arborescences et des listes (compacte, normale ou aérée).',
            '**Police et taille du code** : pour l’éditeur, le terminal et les différences.',
            '**Taille du texte** : agrandit toute l’interface, texte, icônes et espacements.',
          ],
        },
        { type: 'h', text: 'Accessibilité' },
        {
          type: 'list',
          items: [
            'Tout se fait au clavier ; **Focus renforcé** entoure d’un contour épais l’élément actif.',
            '**Animations** : désactivez-les ici ; elles le sont aussi d’office quand le système demande de réduire les animations.',
          ],
        },
        { type: 'h', text: 'Langue' },
        {
          type: 'p',
          text: 'Baku parle **français**, **anglais** et **serbe** (latin). Au premier démarrage, il prend la langue du système si elle est disponible, sinon l’anglais ; le changement dans les Réglages est immédiat, aide comprise. Les menus et fenêtres propres à l’éditeur de code (menu contextuel, recherche, aperçus, infobulles) passent dans la nouvelle langue au prochain démarrage de Baku ; en serbe, les plus rares restent en anglais.',
        },
      ],
    },
    shortcuts: {
      title: 'Raccourcis clavier',
      summary:
        'Les raccourcis de Baku, de Rider ou de Visual Studio, avec les touches de votre système, et les vôtres.',
      keywords:
        'raccourci raccourcis clavier touches combinaison accord geste jeu rider visual studio vs code intellij resharper personnaliser',
      blocks: [
        {
          type: 'p',
          text: 'Les raccourcis s’affichent avec les touches de votre système : Ctrl sous Windows et Linux, ⌘ sous macOS. Ce tableau suit le jeu de raccourcis choisi et vos propres touches.',
        },
        { type: 'h', text: 'Jeux de raccourcis' },
        {
          type: 'list',
          items: [
            '**Baku** : les touches de VS Code, que l’éditeur reprend.',
            '**Rider** : le jeu par défaut de JetBrains Rider (Windows et Linux, et sa variante macOS) : aller à la déclaration, rechercher les usages, renommer, dupliquer la ligne, générer la solution…',
            '**Visual Studio** : celui de Visual Studio 2022, accords compris (deux combinaisons à la suite, pour commenter ou renommer).',
          ],
        },
        {
          type: 'p',
          text: 'Le jeu se choisit au premier démarrage, sur la page d’accueil, puis à tout moment dans **Réglages** ({key:settings}), section **Raccourcis clavier**. L’éditeur, les menus, la palette ({key:commandPalette}) et cette aide suivent aussitôt.',
        },
        { type: 'shortcuts' },
        { type: 'h', text: 'Vos propres raccourcis' },
        {
          type: 'steps',
          items: [
            'Dans **Réglages**, section **Raccourcis clavier**, cherchez une commande par son nom ou par ses touches.',
            'Cliquez sur le crayon, puis appuyez sur la nouvelle combinaison ; une seconde combinaison dans la foulée en fait un accord. **Entrée** valide, **Échap** annule.',
            'Une alerte signale des touches déjà prises au même endroit (éditeur, explorateur, terminal, ou partout). La croix retire un raccourci ; la flèche rétablit celui du jeu.',
          ],
        },
        {
          type: 'tip',
          text: 'Vos raccourcis restent quand vous changez de jeu. Position précédente et suivante fonctionnent partout dans la fenêtre, pas seulement dans l’éditeur.',
        },
      ],
    },
    releases: {
      title: 'Notes de version',
      summary: 'Les nouveautés et corrections de chaque version de Baku.',
      keywords: 'version versions nouveautés corrections changements mise à jour journal changelog',
      blocks: [
        {
          type: 'p',
          text: 'Après une mise à jour, Baku affiche ces notes une fois au démarrage ; **Fermer et ne plus montrer** l’en dispense pour les versions suivantes. Elles restent consultables ici.',
        },
        {
          type: 'p',
          text: '**Licences et composants** (Réglages › À propos) : les composants que Baku embarque, télécharge ou utilise sur la machine, et les bibliothèques npm et crates Rust dont il est construit, chacun avec sa licence, filtrables par licence.',
        },
        {
          type: 'p',
          text: '**Mises à jour** : Baku vérifie au démarrage, puis régulièrement, si une nouvelle version est publiée sur GitHub (aucun compte nécessaire). Une pastille apparaît alors dans la barre de titre : un clic montre la version, ses notes, et propose de la télécharger puis de l’installer. L’installateur est contrôlé (empreinte SHA-256 et signature) avant d’être lancé ; sans signature valide, il est refusé.',
        },
        { type: 'releases' },
      ],
    },
  },
};
