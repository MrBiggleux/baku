# Changelog (français)

<!--
  French translation of CHANGELOG.md (written by release-please from the English commits): same
  versions, same sections and the same items in the same order (checked by
  src/lib/releaseNotes.test.ts). A version not translated yet is shown in English. Add each new
  version here and in sr.md when a release is prepared; never edit CHANGELOG.md by hand.
  `npm run changelog:translations -- --write` adds the skeleton of each version not translated
  yet (headings, English items in comments to replace by their translation).

  Form: a level 2 heading with the version alone (no link, no date: the date comes from
  CHANGELOG.md), level 3 headings starting with the emoji of the English section, then the items
  as a list, the scope in bold followed by " : " (French typography).
-->

## 0.3.0

### ✨ Nouveautés

- **débogage :** création du certificat HTTPS de développement avant le démarrage
- **mises à jour :** recherche des mises à jour dans les versions publiées sur GitHub

## 0.2.0

### ✨ Nouveautés

- Prise en charge de .NET Framework, profileur, aides dans l’éditeur et aides au changement d’IDE
- **À propos :** vue des licences et des composants
- **IA :** expliquer la Sortie avec l’IA
- **IA :** expliquer la Sortie avec l’IA
- **Arduino :** assistance au code, gestionnaire de bibliothèques et exemples pour les sketchs (E-M3)
- **Aspire :** panneau Aspire avec les ressources de l’AppHost, le tableau de bord et l’attachement du débogueur
- IDE Baku, intégration de la branche dans main
- **cartes :** panneau du gestionnaire de cartes, adresses de gestionnaires supplémentaires, « Nouveau fichier › Sketch Arduino » (E-M1, #83)
- **génération :** configuration dans la barre d’outils, dépendances des projets, pas de nouvelle génération après celle de la solution
- **débogage :** jeux d’arguments du projet de démarrage, configuration de la solution mémorisée
- **débogage :** points d’arrêt dans le code décompilé ; processus non pris en charge signalés dans le profileur
- **débogage :** débogage des sketchs sur les cartes Cortex-M / RISC-V avec probe-rs
- **débogage :** les niveaux de pile sans source ouvrent leur méthode décompilée
- **débogage :** menu de démarrage, vérification rapide de ce qui est à jour, profileur sur un programme en cours
- **décompilateur :** explorateur d’assemblys avec décompilation en C# et en IL
- **décompilateur :** recherche de membres, enregistrement en projet, références .NET Framework
- **outils :** boîte à outils du développeur : JSON, XML, comparaison, hachage, GUID et couleurs
- **.NET :** propriétés de projet complètes, onglet Signature et portées par plateforme
- **.NET :** gestionnaire des configurations et plateformes de la solution
- **.NET :** sections Débogage et Web des propriétés du projet
- transition facilitée depuis VS Code, Rider et Visual Studio
- **éditeur :** clés de configuration et versions des paquets NuGet et npm
- **éditeur :** chaînes de connexion, cron, formats, clés de traduction et valeurs au survol
- **éditeur :** assistance aux expressions régulières en C#, TypeScript et HTML
- **explorateur :** ajout de fichiers, dossiers et projets existants, et propriétés des fichiers
- **explorateur :** ouvrir un dossier depuis l’explorateur, et le dossier d’une solution seul
- colonne Git blame, menu Git et code lens de l’explorateur, disposition de l’aperçu des références
- scratchs à la LINQPad, aperçu des composants, gestionnaire npm et prérequis
- **natif :** prise en charge de Rust et de C/C++ avec rust-analyzer, clangd et les tâches cargo et CMake
- **.NET Framework :** vérifications pendant la frappe, tests anciens, sites web et T4 des solutions .NET Framework
- **.NET Framework :** diagnostic, restauration explicite, grandes solutions et sites web IIS Express
- notes, comparaison de fichiers et grille de groupes d’éditeurs
- paquets npm dans la fenêtre du gestionnaire NuGet, prise en charge de Sass et de Less
- **aperçu :** aperçu en direct des composants Blazor (.razor)
- **profileur :** profileur .NET avec compteurs en direct, graphe de flammes du CPU, instantanés du tas et analyse par l’IA
- **profileur :** profils CPU des programmes Node et des pages
- **profileur :** charge du GPU, selon ce que permet chaque système
- **profileur :** « démarré il y a … » tenu à jour
- **profileur :** mémoire et heure de démarrage de chaque processus
- **profileur :** requêtes des applications .NET Framework par OpenTelemetry
- **profileur :** vue Requêtes pour ASP.NET Core, à la manière de Stackify Prefix
- **profileur :** lancer et profiler le projet de démarrage
- **profileur :** meters de System.Diagnostics.Metrics
- espaces de travail récents dans le menu du Dock de macOS
- espaces de travail récents dans la liste de raccourcis de Windows (Jump List)
- **saisons :** thèmes « Saisons » qui suivent les fêtes et les saisons
- **sécurité :** demande avant d’exécuter le code d’un dossier (mode restreint)
- **série :** moniteur série, traceur et périphériques USB (E-M2), ferme #84
- **T4 :** modèles de texte T4 : coloration, aide à la saisie et génération
- groupes d’onglets et chemins, Git autour de l’éditeur, noms des espaces de travail
- structure des fichiers texte, textes français chargés à la demande et correction de la disposition partagée
- **WF3 :** assistant de migration de Windows Workflow Foundation 3, guides et conseiller de patrons de conception

### 🐛 Corrections

- **IA :** secrets npm, NuGet, Azure, GitLab, Stripe et Slack masqués avant les requêtes à l’IA
- **génération :** le débogage et l’exécution utilisent la configuration choisie dans la barre d’outils
- **débogage :** chemins Windows donnés à netcoredbg sous leur forme habituelle, et raison affichée quand un démarrage échoue
- **dépendances :** mise à jour des bibliothèques aux vulnérabilités connues
- **.NET :** dépendances des projets de test et outil T4 introuvable
- **éditeur :** noms des paramètres sur chaque argument, et code lens des références
- **EF :** recherche des contextes dans l’assembly généré à côté du projet de démarrage
- **.NET Framework :** les projets de style SDK générés par le MSBuild de Visual Studio trouvent le SDK .NET
- **plugins :** vérification des arguments des programmes, et indication de ceux qui ont un accès complet
- **sécurité :** fuites trouvées par l’audit de sécurité refermées
- **série :** un port débranché est signalé comme introuvable sous Windows
- **thèmes :** boutons lisibles avec chaque accent personnalisé, au repos et au survol
- **thèmes :** texte lisible sur les boutons d’accent et d’erreur des thèmes clairs
- **thèmes :** texte lisible sur les boutons principaux des thèmes clairs
- **mises à jour :** seules les mises à jour signées sont installées

### ⚡ Performances

- 31 % de JavaScript en moins au démarrage, protégé par un budget
- **WF3 :** le magasin WF3 et ses bibliothèques ne sont plus chargés au démarrage

### ♻️ Restructuration

- **traductions :** l’anglais devient la langue de référence, squelettes pour traduire les notes de version

### 📚 Documentation

- **captures :** captures des fonctions précédentes de la branche

### 📦 Compilation et dépendances

- passage de la licence MIT à GPL-3.0-or-later
- licence MIT, CI des pull requests et versions générées sur GitHub Actions
