// Help topic "Developer tools": the toolbox (JSON, XML, compare, hash, GUID, colours,
// encoders, JWT, timestamps, regular expressions, case, number bases) and its editor entries
// (regular expressions, configuration keys, package versions).
// In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Outils de développement',
  summary:
    'Une boîte à outils locale : JSON, XML, comparaison, hachage, GUID, couleurs, encodages, JWT, horodatages, expressions régulières.',
  keywords:
    'outils boîte à outils devtoys json xml formater valider minifier xpath comparer diff hachage hash md5 sha256 crc checksum hmac guid uuid couleur color picker pipette contraste wcag base64 url html jwt jeton timestamp unix ticks regex expression régulière casse camelcase hexadécimal binaire appsettings configuration clé section chaîne de connexion nuget npm paquet version mise à jour vulnérabilité dépréciée chaîne de connexion connectionstring sql server postgresql mysql sqlite oracle cron planification hangfire quartz timertrigger format date nombre tostring pipe angular traduction translate i18n ngx-translate timestamp ticks jwt base64',
  blocks: [
    {
      type: 'p',
      text: 'Le bouton **Outils de développement** (clé à molette) de la barre de titre, ou « Outils : … » dans la palette ({key:commandPalette}), ouvre une fenêtre d’outils. Tout se calcule sur votre machine : rien n’est envoyé, rien n’est enregistré (un jeton ou une clé collés disparaissent à la fermeture).',
    },
    { type: 'h', text: 'Les outils' },
    {
      type: 'list',
      items: [
        '**JSON** : validation pendant la saisie, avec la ligne et la colonne de l’erreur (**Aller à l’erreur**) et les clés en double ; formater, minifier, trier les clés ; **Classes C#** écrit des classes ou des records depuis un exemple. Les grands nombres gardent tous leurs chiffres ; les commentaires sont acceptés avec **JSONC**.',
        '**XML** : bonne formation pendant la saisie (balise mal fermée, entité, attribut en double…), formater (un attribut par ligne en option), minifier, interroger en **XPath**.',
        '**Comparer** : deux textes ou deux fichiers, côte à côte ou en ligne, espaces ignorés ou non ; les deux côtés se modifient.',
        '**Hachage** : MD5, SHA-1, SHA-256, SHA-384, SHA-512 et CRC-32 d’un texte ou d’un fichier (lu par blocs, même très gros) ; collez la somme publiée d’un téléchargement pour la vérifier (hexadécimal, Base64 ou `sha256-…`) ; HMAC pour les signatures de webhooks.',
        '**GUID** : aléatoires (v4) ou ordonnés dans le temps (v7, pour les clés de base de données), en plusieurs exemplaires, dans les formats de .NET (`D`, `N`, `B`, `P`, `X`) et de Visual Studio (`[Guid("…")]`, registre, `DEFINE_GUID`) ; **Inspecter** dit la version d’un GUID et la date d’un v7.',
        '**Couleurs** : carré saturation / luminosité (aussi au clavier), teinte, opacité, pipette quand le système en a une ; la couleur en hexadécimal, `rgb()`, `hsl()`, `oklch()`, XAML (`#AARRGGBB`) et C# ; son contraste WCAG sur un fond, avec les niveaux AA et AAA.',
        '**Encodage** : Base64 (et sa forme URL), URL, entités HTML, chaînes JSON et C#, dans les deux sens ; une URL décodée montre ses paramètres.',
        '**JWT** : en-tête, contenu et dates (émis, expire) d’un jeton, sans vérifier la signature.',
        '**Horodatage** : un instant en secondes ou millisecondes Unix, en ticks .NET, en ISO 8601, en FILETIME ou en `/Date(…)/` d’ASP.NET, converti dans toutes ces formes.',
        '**Expressions régulières** : correspondances surlignées, groupes, remplacement (`${nom}` comme en .NET), code C# ; les constructions propres à .NET (options en ligne, groupes atomiques, `\\A`…) sont signalées, et un motif trop lent est arrêté.',
        '**Casse** et **Bases numériques** : camelCase, PascalCase, snake_case… ligne par ligne ; binaire, octal, décimal, hexadécimal, et la valeur signée et non signée sur 8 à 64 bits.',
      ],
    },
    { type: 'h', text: 'Expressions régulières dans le code' },
    {
      type: 'p',
      text: 'Baku repère les expressions régulières du code : en C#, `new Regex(…)`, `Regex.IsMatch(entrée, …)` et les autres méthodes statiques, `[GeneratedRegex]`, `[RegularExpression]` et toute chaîne précédée de `// lang=regex` ; en TypeScript et JavaScript, les littéraux `/…/`, `new RegExp(…)` et `Validators.pattern(…)` d’Angular ; en HTML, `pattern="…"` et `ng-pattern` d’AngularJS.',
    },
    {
      type: 'list',
      items: [
        '**Survol** : l’expression expliquée élément par élément (groupes numérotés comme en .NET, options `RegexOptions` ou drapeaux pris en compte), avec ses erreurs.',
        "**Erreurs soulignées pendant la frappe** : groupe non fermé, quantificateur sans rien à répéter, intervalle à l’envers, groupe inconnu, construction .NET dans du JavaScript… En C#, .NET lui-même vérifie aussi chaque motif (hôte de l’espace de travail). Une chaîne JavaScript qui perd ses barres obliques (`'\\d'` devient `d`) est signalée, avec sa correction.",
        '**Complétion dans le motif** : après `\\` les classes et échappements, après `(?` les groupes, après `\\k<` les noms de groupes, après `\\p{` les catégories Unicode, et `$1` / `${nom}` dans le remplacement de `Regex.Replace`. Dans une expression vide, une bibliothèque de motifs courants (e-mail, GUID, date, IPv4, téléphone, code postal, semver…). Le texte est écrit avec l’échappement de la chaîne (`\\\\d` dans une chaîne C# normale).',
        '**Actions rapides** (ampoule) : tester l’expression, convertir une chaîne C# en verbatim (`@"…"`) ou en chaîne brute (`"""…"""`).',
        '**Tester** (lien du survol, action rapide, palette) ouvre le testeur avec le motif, le moteur (.NET ou JavaScript) et les options ; **Appliquer au code** y réécrit le motif modifié, correctement échappé.',
      ],
    },
    { type: 'h', text: 'Clés de configuration' },
    {
      type: 'p',
      text: 'Dans le code C#, les clés lues par la configuration d’ASP.NET Core (`configuration["Shop:Currency"]`, `GetValue<T>("…")`, `GetSection("…")`, y compris en chaîne, et `GetConnectionString("…")`) sont reliées aux fichiers `appsettings.json` et `appsettings.<Environnement>.json` du projet (ceux du projet web voisin pour une bibliothèque).',
    },
    {
      type: 'list',
      items: [
        '**Complétion** niveau par niveau : après `"` les sections et les clés, après `:` celles de la section, avec la valeur du fichier de base.',
        '**Survol** : la valeur dans chaque fichier, ou « hérite du fichier de base » pour un environnement qui ne la redéfinit pas ; pour une section, ses clés. Les secrets (mots de passe, jetons, clés d’API, mot de passe d’une chaîne de connexion) sont masqués.',
        '**Aller à la définition** ({key:goToDefinition}) ouvre la clé dans chaque fichier qui l’écrit.',
        'Une clé absente de tous les fichiers est signalée (information) : elle peut venir des variables d’environnement, des secrets utilisateur ou d’un autre fournisseur.',
      ],
    },
    { type: 'h', text: 'Versions des paquets NuGet et npm' },
    {
      type: 'p',
      text: 'Dans un `.csproj` (et `Directory.Packages.props`, `Directory.Build.props`) et dans un `package.json`, chaque référence de paquet est comparée aux sources configurées (celles de NuGet, les registres des fichiers `.npmrc`).',
    },
    {
      type: 'list',
      items: [
        'En fin de ligne : la mise à jour disponible (`↑ 13.0.4`, avec le même `^` ou `~` pour npm), une vulnérabilité connue et sa gravité, une version dépréciée ou inexistante. Les mêmes informations apparaissent dans **Liste d’erreurs**.',
        '**Survol** : dernière version stable et préversion, version retenue par la plage npm, vulnérabilités avec le lien de chaque avis, motif de la dépréciation et paquet de remplacement, lien **Mettre à jour**.',
        '**Actions rapides** (ampoule) : mettre à jour le paquet, ou tous les paquets du fichier.',
        '**Complétion** : le nom d’un paquet (recherche dans les sources) et ses versions, de la plus récente à la plus ancienne.',
      ],
    },
    { type: 'h', text: 'Chaînes de connexion, cron, formats et traductions' },
    {
      type: 'list',
      items: [
        '**Chaînes de connexion** (C#, appsettings, web.config) : le survol explique chaque clé pour le fournisseur (SQL Server, PostgreSQL, MySQL, SQLite, Oracle), connu par l’appel (`UseNpgsql`, `new SqlConnection`…) ou deviné d’après les clés ; mot de passe masqué. Une clé que le fournisseur refuse ou une valeur illisible est soulignée, un mot de passe en clair signalé. Après `;` ou `=`, la complétion propose les clés et leurs valeurs.',
        '**Expressions cron** (Azure Functions `[TimerTrigger]`, Hangfire, Quartz, Cronos, NestJS, GitHub Actions, Kubernetes) : le survol dit en clair quand elles se déclenchent, champ par champ, avec les cinq prochaines exécutions (en UTC quand le planificateur travaille en UTC). Une erreur est soulignée dans son champ.',
        '**Formats de date et de nombre** : `ToString("…")`, `ParseExact`, les trous `{x:N2}` des chaînes interpolées et composites (`string.Format`, journaux), les pipes `date`, `number`, `currency` et `percent` d’Angular. Le survol montre le résultat dans la langue de Baku et explique chaque spécificateur ; `mm` écrit pour le mois, `YYYY` ou `hh` sans AM/PM sont soulignés ; la complétion propose les formats courants avec leur aperçu.',
        '**Clés de traduction** (ngx-translate, Transloco, angular-translate) : `\'CLÉ\' | translate`, `translate="…"`, `translate.instant(…)`, `$translate(…)` sont complétées segment par segment depuis les fichiers `<langue>.json` du projet (`assets/i18n`…). Le survol montre le texte dans chaque langue, **Aller à la définition** ouvre la clé ; une clé absente est signalée, comme une traduction manquante dans une langue.',
        '**Valeurs** : survolez un horodatage Unix ou des ticks .NET (sa date), un JWT (ses claims et son expiration), un GUID (sa version, la date d’un v7), une chaîne Base64 (son texte) ou un littéral `0x…` (ses autres bases).',
      ],
    },
    { type: 'h', text: 'Depuis l’éditeur et l’explorateur' },
    {
      type: 'list',
      items: [
        'Tapez `guid` (ou `uuid`) : la complétion propose un nouveau GUID, aléatoire ou ordonné, sous la forme du langage (`new Guid("…")` en C#, `{…}` en majuscules dans un projet). **Insérer un nouveau GUID** (menu de l’éditeur, palette) en met un à chaque curseur.',
        'Les couleurs ont une pastille dans le code (CSS, SCSS, HTML, XAML, C#, TypeScript) : un clic ouvre le sélecteur, qui réécrit la couleur dans la même syntaxe.',
        '**Ouvrir la sélection dans les outils de développement** (menu de l’éditeur) choisit l’outil d’après le texte : JSON, XML, JWT, GUID, couleur, horodatage… **Comparer avec le presse-papiers** compare le fichier au texte copié dans un onglet de comparaison (voir « Groupes d’éditeurs, onglets et comparaison »), ou la sélection dans l’outil **Comparer**.',
        'Dans l’explorateur : **Sélectionner pour comparer** sur un fichier, puis **Comparer avec « … »** sur un autre (un onglet de comparaison) ; **Calculer le hachage…** sur un fichier.',
      ],
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Developer tools',
  summary:
    'A local toolbox: JSON, XML, compare, hash, GUID, colours, encodings, JWT, timestamps, regular expressions.',
  keywords:
    'tools toolbox devtoys json xml format validate minify xpath compare diff hash md5 sha256 crc checksum hmac guid uuid colour color picker eyedropper contrast wcag base64 url html jwt token timestamp unix ticks regex regular expression case camelcase hexadecimal binary appsettings configuration key section connection string nuget npm package version update vulnerability deprecated connection string sql server postgresql mysql sqlite oracle cron schedule hangfire quartz timertrigger format date number tostring pipe angular translation translate i18n ngx-translate timestamp ticks jwt base64',
  blocks: [
    {
      type: 'p',
      text: 'The **Developer tools** button (wrench) of the title bar, or “Tools: …” in the palette ({key:commandPalette}), opens a window of tools. Everything is computed on your machine: nothing is sent, nothing is saved (a token or a key pasted is gone when the window closes).',
    },
    { type: 'h', text: 'The tools' },
    {
      type: 'list',
      items: [
        '**JSON**: validation as you type, with the line and column of the error (**Go to the error**) and duplicate keys; format, minify, sort keys; **C# classes** writes classes or records from a sample. Large numbers keep all their digits; comments are accepted with **JSONC**.',
        '**XML**: well-formedness as you type (badly closed tag, entity, duplicate attribute…), format (one attribute per line as an option), minify, query with **XPath**.',
        '**Compare**: two texts or two files, side by side or inline, whitespace ignored or not; both sides can be edited.',
        '**Hash**: MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC-32 of a text or a file (read by blocks, even a very large one); paste the published checksum of a download to check it (hexadecimal, Base64 or `sha256-…`); HMAC for webhook signatures.',
        '**GUID**: random (v4) or time-ordered (v7, for database keys), several at once, in the formats of .NET (`D`, `N`, `B`, `P`, `X`) and Visual Studio (`[Guid("…")]`, registry, `DEFINE_GUID`); **Inspect** tells the version of a GUID and the date of a v7.',
        '**Colours**: saturation / brightness square (also with the keyboard), hue, opacity, eyedropper where the system has one; the colour in hexadecimal, `rgb()`, `hsl()`, `oklch()`, XAML (`#AARRGGBB`) and C#; its WCAG contrast over a background, with the AA and AAA levels.',
        '**Encoding**: Base64 (and its URL form), URL, HTML entities, JSON and C# strings, both ways; a decoded URL shows its parameters.',
        '**JWT**: header, claims and dates (issued, expires) of a token, without verifying the signature.',
        '**Timestamp**: a moment in Unix seconds or milliseconds, .NET ticks, ISO 8601, FILETIME or ASP.NET’s `/Date(…)/`, converted into all these forms.',
        '**Regular expressions**: matches highlighted, groups, replacement (`${name}` as in .NET), C# code; the constructs specific to .NET (inline options, atomic groups, `\\A`…) are pointed out, and a pattern that runs too long is stopped.',
        '**Case** and **Number bases**: camelCase, PascalCase, snake_case… line by line; binary, octal, decimal, hexadecimal, and the signed and unsigned value from 8 to 64 bits.',
      ],
    },
    { type: 'h', text: 'Regular expressions in the code' },
    {
      type: 'p',
      text: 'Baku finds the regular expressions of the code: in C#, `new Regex(…)`, `Regex.IsMatch(input, …)` and the other static methods, `[GeneratedRegex]`, `[RegularExpression]` and any string after `// lang=regex`; in TypeScript and JavaScript, `/…/` literals, `new RegExp(…)` and Angular’s `Validators.pattern(…)`; in HTML, `pattern="…"` and AngularJS’s `ng-pattern`.',
    },
    {
      type: 'list',
      items: [
        '**Hover**: the expression explained element by element (groups numbered as .NET does, `RegexOptions` or flags taken into account), with its faults.',
        "**Faults underlined as you type**: unclosed group, quantifier with nothing to repeat, reversed range, unknown group, .NET construct in JavaScript… In C#, .NET itself checks each pattern too (the workspace host). A JavaScript string that loses its backslashes (`'\\d'` becomes `d`) is pointed out, with its fix.",
        '**Completion in the pattern**: after `\\` the classes and escapes, after `(?` the groups, after `\\k<` the group names, after `\\p{` the Unicode categories, and `$1` / `${name}` in the replacement of `Regex.Replace`. In an empty expression, a library of common patterns (e-mail, GUID, date, IPv4, phone, postal code, semver…). The text is written with the string’s escaping (`\\\\d` in a regular C# string).',
        '**Quick actions** (light bulb): test the expression, convert a C# string to verbatim (`@"…"`) or raw (`"""…"""`).',
        '**Test** (hover link, quick action, palette) opens the tester with the pattern, the engine (.NET or JavaScript) and the options; **Apply to code** writes the changed pattern back there, properly escaped.',
      ],
    },
    { type: 'h', text: 'Configuration keys' },
    {
      type: 'p',
      text: 'In C# code, the keys read through ASP.NET Core configuration (`configuration["Shop:Currency"]`, `GetValue<T>("…")`, `GetSection("…")`, chained ones included, and `GetConnectionString("…")`) are linked to the project’s `appsettings.json` and `appsettings.<Environment>.json` files (those of the web project beside it for a library).',
    },
    {
      type: 'list',
      items: [
        '**Completion** level by level: after `"` the sections and keys, after `:` those of the section, with the base file’s value.',
        '**Hover**: the value in each file, or “inherits the base file” for an environment that does not set it again; for a section, its keys. Secrets (passwords, tokens, API keys, a connection string’s password) are masked.',
        '**Go to definition** ({key:goToDefinition}) opens the key in each file that writes it.',
        'A key that no file has is reported (information): it may come from environment variables, user secrets or another provider.',
      ],
    },
    { type: 'h', text: 'NuGet and npm package versions' },
    {
      type: 'p',
      text: 'In a `.csproj` (and `Directory.Packages.props`, `Directory.Build.props`) and in a `package.json`, each package reference is checked against the configured sources (NuGet’s, the registries of the `.npmrc` files).',
    },
    {
      type: 'list',
      items: [
        'At the end of the line: the available update (`↑ 13.0.4`, with the same `^` or `~` for npm), a known vulnerability and its severity, a deprecated or non-existent version. The same information is in the **Error List**.',
        '**Hover**: latest stable version and prerelease, the version an npm range resolves to, vulnerabilities with each advisory’s link, why the version is deprecated and the replacement package, an **Update** link.',
        '**Quick actions** (light bulb): update the package, or every package of the file.',
        '**Completion**: a package’s name (searched in the sources) and its versions, newest first.',
      ],
    },
    { type: 'h', text: 'Connection strings, cron, formats and translations' },
    {
      type: 'list',
      items: [
        '**Connection strings** (C#, appsettings, web.config): the hover explains each key for the provider (SQL Server, PostgreSQL, MySQL, SQLite, Oracle), known from the call (`UseNpgsql`, `new SqlConnection`…) or guessed from the keys; password masked. A key the provider refuses or an unreadable value is underlined, a password in clear text reported. After `;` or `=`, completion offers the keys and their values.',
        '**Cron expressions** (Azure Functions `[TimerTrigger]`, Hangfire, Quartz, Cronos, NestJS, GitHub Actions, Kubernetes): the hover says in plain words when they fire, field by field, with the next five runs (in UTC when the scheduler works in UTC). A fault is underlined in its field.',
        '**Date and number formats**: `ToString("…")`, `ParseExact`, the `{x:N2}` holes of interpolated and composite strings (`string.Format`, logs), Angular’s `date`, `number`, `currency` and `percent` pipes. The hover shows the result in Baku’s language and explains each specifier; `mm` written for the month, `YYYY` or `hh` without AM/PM are underlined; completion offers the usual formats with their preview.',
        '**Translation keys** (ngx-translate, Transloco, angular-translate): `\'KEY\' | translate`, `translate="…"`, `translate.instant(…)`, `$translate(…)` are completed segment by segment from the project’s `<language>.json` files (`assets/i18n`…). The hover shows the text in each language, **Go to definition** opens the key; a missing key is reported, as is a translation missing in one language.',
        '**Values**: hover a Unix timestamp or .NET ticks (its date), a JWT (its claims and expiry), a GUID (its version, the date of a v7), a Base64 string (its text) or a `0x…` literal (its other bases).',
      ],
    },
    { type: 'h', text: 'From the editor and the explorer' },
    {
      type: 'list',
      items: [
        'Type `guid` (or `uuid`): the completion offers a new GUID, random or ordered, in the form of the language (`new Guid("…")` in C#, `{…}` in capitals in a project). **Insert new GUID** (editor menu, palette) puts one at each cursor.',
        'Colours have a swatch in the code (CSS, SCSS, HTML, XAML, C#, TypeScript): a click opens the picker, which writes the colour back in the same syntax.',
        '**Open selection in developer tools** (editor menu) picks the tool from the text: JSON, XML, JWT, GUID, colour, timestamp… **Compare with clipboard** compares the file with the copied text in a comparison tab (see “Editor groups, tabs and comparison”), or the selection in the **Compare** tool.',
        'In the explorer: **Select for compare** on a file, then **Compare with “…”** on another (a comparison tab); **Compute hash…** on a file.',
      ],
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Alati za programere',
  summary:
    'Lokalna kutija s alatima: JSON, XML, poređenje, heš, GUID, boje, kodiranja, JWT, vremenske oznake, regularni izrazi.',
  keywords:
    'alati kutija devtoys json xml formatiraj proveri sažmi xpath uporedi diff heš hash md5 sha256 crc kontrolni zbir hmac guid uuid boja pipeta kontrast wcag base64 url html jwt token timestamp unix tikovi regex regularni izraz slova camelcase heksadecimalni binarni appsettings konfiguracija ključ sekcija niska za povezivanje nuget npm paket verzija ažuriranje ranjivost zastarela niska za povezivanje connection string sql server postgresql mysql sqlite oracle cron raspored hangfire quartz timertrigger format datum broj tostring cev angular prevod translate i18n ngx-translate timestamp tikovi jwt base64',
  blocks: [
    {
      type: 'p',
      text: 'Dugme **Alati za programere** (ključ) na naslovnoj traci, ili „Alati: …” u paleti ({key:commandPalette}), otvara prozor s alatima. Sve se računa na vašem računaru: ništa se ne šalje, ništa se ne čuva (nalepljen token ili ključ nestaju kada se prozor zatvori).',
    },
    { type: 'h', text: 'Alati' },
    {
      type: 'list',
      items: [
        '**JSON**: provera dok kucate, sa redom i kolonom greške (**Idi na grešku**) i ključevima koji se ponavljaju; formatiranje, sažimanje, sortiranje ključeva; **C# klase** pišu klase ili record tipove iz primera. Veliki brojevi zadržavaju sve cifre; komentari se prihvataju uz **JSONC**.',
        '**XML**: ispravnost dok kucate (loše zatvorena oznaka, entitet, ponovljen atribut…), formatiranje (opciono jedan atribut po redu), sažimanje, **XPath** upiti.',
        '**Poređenje**: dva teksta ili dva fajla, jedan pored drugog ili u liniji, sa ili bez razmaka; obe strane se mogu menjati.',
        '**Heš**: MD5, SHA-1, SHA-256, SHA-384, SHA-512 i CRC-32 teksta ili fajla (čita se u blokovima, i kad je vrlo veliki); nalepite objavljeni zbir preuzimanja da ga proverite (heksadecimalno, Base64 ili `sha256-…`); HMAC za potpise webhook-ova.',
        '**GUID**: nasumični (v4) ili vremenski uređeni (v7, za ključeve u bazi), više odjednom, u formatima .NET-a (`D`, `N`, `B`, `P`, `X`) i Visual Studija (`[Guid("…")]`, registar, `DEFINE_GUID`); **Ispitaj** kaže verziju GUID-a i datum v7.',
        '**Boje**: kvadrat zasićenosti i osvetljenosti (i tastaturom), nijansa, neprozirnost, pipeta kada je sistem ima; boja u heksadecimalnom zapisu, `rgb()`, `hsl()`, `oklch()`, XAML (`#AARRGGBB`) i C#; njen WCAG kontrast na pozadini, sa nivoima AA i AAA.',
        '**Kodiranje**: Base64 (i njegov URL oblik), URL, HTML entiteti, JSON i C# stringovi, u oba smera; dekodiran URL pokazuje svoje parametre.',
        '**JWT**: zaglavlje, sadržaj i datumi (izdat, ističe) tokena, bez provere potpisa.',
        '**Vremenska oznaka**: trenutak u Unix sekundama ili milisekundama, .NET tikovima, ISO 8601, FILETIME ili ASP.NET `/Date(…)/` obliku, konvertovan u sve te oblike.',
        '**Regularni izrazi**: istaknuta poklapanja, grupe, zamena (`${ime}` kao u .NET-u), C# kod; konstrukcije svojstvene .NET-u (opcije u liniji, atomske grupe, `\\A`…) se ističu, a obrazac koji traje predugo se zaustavlja.',
        '**Veličina slova** i **Brojni sistemi**: camelCase, PascalCase, snake_case… red po red; binarni, oktalni, decimalni, heksadecimalni, i označena i neoznačena vrednost od 8 do 64 bita.',
      ],
    },
    { type: 'h', text: 'Regularni izrazi u kodu' },
    {
      type: 'p',
      text: 'Baku pronalazi regularne izraze u kodu: u C#-u, `new Regex(…)`, `Regex.IsMatch(ulaz, …)` i ostale statičke metode, `[GeneratedRegex]`, `[RegularExpression]` i svaki string posle `// lang=regex`; u TypeScript-u i JavaScript-u, literale `/…/`, `new RegExp(…)` i Angular `Validators.pattern(…)`; u HTML-u, `pattern="…"` i AngularJS `ng-pattern`.',
    },
    {
      type: 'list',
      items: [
        '**Prelaz mišem**: izraz objašnjen element po element (grupe numerisane kao u .NET-u, uzete u obzir `RegexOptions` opcije ili zastavice), sa greškama.',
        "**Greške podvučene dok kucate**: nezatvorena grupa, kvantifikator bez ičega za ponavljanje, obrnut opseg, nepoznata grupa, .NET konstrukcija u JavaScript-u… U C#-u i sam .NET proverava svaki obrazac (host radnog prostora). JavaScript string koji gubi obrnute kose crte (`'\\d'` postaje `d`) se ističe, uz ispravku.",
        '**Dopunjavanje u obrascu**: posle `\\` klase i escape sekvence, posle `(?` grupe, posle `\\k<` imena grupa, posle `\\p{` Unicode kategorije, i `$1` / `${ime}` u zameni `Regex.Replace`. U praznom izrazu, biblioteka čestih obrazaca (imejl, GUID, datum, IPv4, telefon, poštanski broj, semver…). Tekst se upisuje sa escape-ovanjem stringa (`\\\\d` u običnom C# stringu).',
        '**Brze akcije** (sijalica): testiraj izraz, pretvori C# string u verbatim (`@"…"`) ili sirovi (`"""…"""`).',
        '**Testiraj** (veza u prelazu mišem, brza akcija, paleta) otvara tester sa obrascem, mašinom (.NET ili JavaScript) i opcijama; **Primeni na kod** tamo upisuje izmenjeni obrazac, pravilno escape-ovan.',
      ],
    },
    { type: 'h', text: 'Ključevi konfiguracije' },
    {
      type: 'p',
      text: 'U C# kodu, ključevi koje čita konfiguracija ASP.NET Core-a (`configuration["Shop:Currency"]`, `GetValue<T>("…")`, `GetSection("…")`, uključujući lance, i `GetConnectionString("…")`) povezani su sa datotekama `appsettings.json` i `appsettings.<Okruženje>.json` projekta (za biblioteku, sa onima susednog veb projekta).',
    },
    {
      type: 'list',
      items: [
        '**Dopunjavanje** nivo po nivo: posle `"` sekcije i ključevi, posle `:` ključevi te sekcije, sa vrednošću iz osnovne datoteke.',
        '**Lebdenje**: vrednost u svakoj datoteci, ili „nasleđuje osnovnu datoteku” za okruženje koje je ne redefiniše; za sekciju, njeni ključevi. Tajne (lozinke, tokeni, API ključevi, lozinka niske za povezivanje) su skrivene.',
        '**Idi na definiciju** ({key:goToDefinition}) otvara ključ u svakoj datoteci koja ga piše.',
        'Ključ koji nema nijedna datoteka je označen (informacija): može da dolazi iz promenljivih okruženja, korisničkih tajni ili drugog dobavljača.',
      ],
    },
    { type: 'h', text: 'Verzije NuGet i npm paketa' },
    {
      type: 'p',
      text: 'U `.csproj` datoteci (i `Directory.Packages.props`, `Directory.Build.props`) i u `package.json`, svaka referenca na paket se proverava na podešenim izvorima (NuGet izvori, registri iz `.npmrc` datoteka).',
    },
    {
      type: 'list',
      items: [
        'Na kraju reda: dostupno ažuriranje (`↑ 13.0.4`, sa istim `^` ili `~` za npm), poznata ranjivost i njena ozbiljnost, zastarela ili nepostojeća verzija. Iste informacije su u **Listi grešaka**.',
        '**Lebdenje**: poslednja stabilna i probna verzija, verzija koju bira npm opseg, ranjivosti sa vezom ka svakom upozorenju, razlog zastarevanja i paket zamene, veza **Ažuriraj**.',
        '**Brze radnje** (sijalica): ažuriraj paket ili sve pakete datoteke.',
        '**Dopunjavanje**: ime paketa (pretraga u izvorima) i njegove verzije, od najnovije.',
      ],
    },
    { type: 'h', text: 'Niske za povezivanje, cron, formati i prevodi' },
    {
      type: 'list',
      items: [
        '**Niske za povezivanje** (C#, appsettings, web.config): lebdenje objašnjava svaki ključ za dobavljača (SQL Server, PostgreSQL, MySQL, SQLite, Oracle), poznatog iz poziva (`UseNpgsql`, `new SqlConnection`…) ili zaključenog iz ključeva; lozinka je skrivena. Ključ koji dobavljač odbija ili nečitljiva vrednost su podvučeni, lozinka u čistom tekstu označena. Posle `;` ili `=`, dopunjavanje nudi ključeve i njihove vrednosti.',
        '**Cron izrazi** (Azure Functions `[TimerTrigger]`, Hangfire, Quartz, Cronos, NestJS, GitHub Actions, Kubernetes): lebdenje jasnim rečima kaže kada se pokreću, polje po polje, sa narednih pet pokretanja (u UTC kada planer radi u UTC). Greška je podvučena u svom polju.',
        '**Formati datuma i brojeva**: `ToString("…")`, `ParseExact`, rupe `{x:N2}` interpoliranih i složenih niski (`string.Format`, logovi), Angular cevi `date`, `number`, `currency` i `percent`. Lebdenje prikazuje rezultat na jeziku Bakua i objašnjava svaki specifikator; `mm` napisano za mesec, `YYYY` ili `hh` bez AM/PM su podvučeni; dopunjavanje nudi uobičajene formate sa pregledom.',
        '**Ključevi prevoda** (ngx-translate, Transloco, angular-translate): `\'KLJUČ\' | translate`, `translate="…"`, `translate.instant(…)`, `$translate(…)` se dopunjuju segment po segment iz datoteka `<jezik>.json` projekta (`assets/i18n`…). Lebdenje prikazuje tekst na svakom jeziku, **Idi na definiciju** otvara ključ; ključ koji nedostaje je označen, kao i prevod koji nedostaje na nekom jeziku.',
        '**Vrednosti**: lebdite iznad Unix vremenske oznake ili .NET tikova (datum), JWT-a (tvrdnje i istek), GUID-a (verzija, datum v7), Base64 niske (tekst) ili literala `0x…` (druge osnove).',
      ],
    },
    { type: 'h', text: 'Iz editora i istraživača' },
    {
      type: 'list',
      items: [
        'Otkucajte `guid` (ili `uuid`): dopunjavanje nudi novi GUID, nasumičan ili uređen, u obliku jezika (`new Guid("…")` u C#-u, `{…}` velikim slovima u projektu). **Umetni novi GUID** (meni editora, paleta) stavlja po jedan na svaki kursor.',
        'Boje imaju uzorak u kodu (CSS, SCSS, HTML, XAML, C#, TypeScript): klik otvara birač, koji boju upisuje u istoj sintaksi.',
        '**Otvori izbor u alatima za programere** (meni editora) bira alat prema tekstu: JSON, XML, JWT, GUID, boja, vremenska oznaka… **Uporedi sa privremenom memorijom** poredi fajl sa kopiranim tekstom u kartici poređenja (vidi „Grupe editora, kartice i poređenje”), ili izbor u alatu **Poređenje**.',
        'U istraživaču: **Izaberi za poređenje** na jednom fajlu, pa **Uporedi sa „…”** na drugom (kartica poređenja); **Izračunaj heš…** na fajlu.',
      ],
    },
  ],
};
