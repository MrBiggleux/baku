// Help topic of Jira, Confluence, GitHub and webhooks (issue #49), built-in plugins since issue
// #56, in the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and
// sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Jira, Confluence, GitHub et webhooks',
  summary:
    'Quatre plugins intégrés : vos tickets Jira, les pages Confluence, les issues, pull requests et Actions de GitHub, et des messages à la fin d’un build.',
  keywords:
    'intégration plugin jira confluence github webhook teams slack discord google chat mattermost jql ticket clé état transition commentaire responsable issue pull request pr revue fil vérification checks actions journal jeton trousseau atlassian cloud server data center',
  blocks: [
    {
      type: 'p',
      text: 'Jira, Confluence, GitHub et les webhooks sont des **plugins intégrés**, **désactivés** par défaut : activez-les dans **Réglages › Plugins** (Baku montre ce qu’ils demandent), puis ajoutez un site ou un compte dans leurs réglages. Désactivés, ils ne font rien. Leurs vues s’ouvrent dans le panneau **Vues des plugins**, ou depuis la palette (**Vue : Jira · Tickets**…).',
    },
    { type: 'h', text: 'Sites et comptes' },
    {
      type: 'list',
      items: [
        '**Jira** et **Confluence** : **Ajouter**, puis l’adresse du site, l’hébergement choisi par vous (**Cloud**, ou **Server / Data Center**) et l’authentification : e-mail et jeton d’API sur Cloud, jeton d’accès personnel ou identifiant et mot de passe en auto-hébergé. **Enregistrer** garde le tout.',
        '**GitHub** : github.com (adresse vide) ou un GitHub Enterprise Server, avec un jeton d’accès personnel. Ses comptes servent aussi aux alertes code scanning du plugin CodeQL.',
        'Les jetons et les adresses des webhooks vont au **trousseau du système**, jamais dans un fichier ; Baku n’affiche que « enregistré au trousseau ». **Tester la connexion** (palette) vérifie l’adresse et les identifiants.',
        'Un serveur du réseau local (Data Center interne, GitHub Enterprise) doit être déclaré **Réseau local** : sinon Baku refuse les adresses privées.',
        'Les réglages des anciennes **Intégrations** ont été repris par ces plugins, jetons compris.',
      ],
    },
    { type: 'h', text: 'Jira' },
    {
      type: 'list',
      items: [
        'La vue **Tickets** liste **mes tickets ouverts**, une **recherche**, le résultat d’une **requête JQL** ou d’un filtre enregistré. Le ticket de la branche courante (`feature/SHOP-142-…`) est proposé en tête.',
        'Le détail montre la description en Markdown et les commentaires, avec **Changer l’état…**, **Attribuer…**, **Commenter…** (en Markdown), **Créer la branche dans Gitsune** (sans Gitsune : **Copier un nom de branche**, [Git et Gitsune](#git)) et **Ouvrir dans Jira**. Une transition qui demande des champs que Baku ne remplit pas propose d’ouvrir le ticket dans Jira.',
        'Dans l’éditeur, une clé comme `SHOP-142` (code, commentaire, chaîne) qui existe devient un lien vers le ticket, avec une info-bulle : titre, état, responsable. Les clés d’un document partent en une seule requête, mise en cache.',
      ],
    },
    { type: 'h', text: 'Confluence' },
    {
      type: 'p',
      text: 'La vue **Pages** cherche les pages et les billets (titre et texte, avec l’extrait trouvé sur Cloud) ou liste vos favoris ; une page se lit en Markdown, en **lecture seule**, ou s’ouvre dans le navigateur.',
    },
    { type: 'h', text: 'GitHub' },
    {
      type: 'list',
      items: [
        'Le dépôt est celui des remotes de l’espace de travail (sinon le réglage **Dépôt**). La vue **GitHub** affiche les **Pull requests** (vérifications, revues), les **Issues** (état, recherche, commentaire ; **Nouvelle issue…** dans la palette) et les **Actions** (exécutions, jobs).',
        '**Montrer les fils de revue dans l’éditeur** marque les lignes commentées d’une PR : tout le fil au survol ; **Répondre** et **Résoudre ou rouvrir** dans le menu contextuel.',
        '**Afficher le journal** d’un job l’ouvre dans la sortie : niveaux et emplacements `fichier(ligne,colonne)` des erreurs de build, cliquables.',
        'La fusion, la revue complète et l’historique restent dans Gitsune.',
      ],
    },
    { type: 'h', text: 'Webhooks' },
    {
      type: 'p',
      text: 'Ajoutez un webhook **Microsoft Teams** (Workflows), **Slack**, **Discord**, **Google Chat**, **Mattermost** ou **JSON générique**, et choisissez quand il part : fin d’un build, des tests ou d’un débogage, échecs seulement si vous le souhaitez, pour un espace de travail (son chemin) ou pour tous. **Envoyer un message d’essai…** (palette) le vérifie.',
    },
    {
      type: 'tip',
      text: 'Réseau : une requête par liste ou par détail, jamais une par ligne ; les recherches attendent une pause dans la frappe, et les limites de débit (429) sont respectées.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Jira, Confluence, GitHub and webhooks',
  summary:
    'Four built-in plugins: your Jira issues, Confluence pages, GitHub issues, pull requests and Actions, and messages at the end of a build.',
  keywords:
    'integration plugin jira confluence github webhook teams slack discord google chat mattermost jql issue key status transition comment assignee pull request pr review thread checks actions log token keychain atlassian cloud server data center',
  blocks: [
    {
      type: 'p',
      text: 'Jira, Confluence, GitHub and webhooks are **built-in plugins**, **disabled** by default: enable them in **Settings › Plugins** (Baku shows what they ask for), then add a site or an account in their settings. Disabled, they do nothing. Their views open in the **Plugin views** panel, or from the palette (**View: Jira · Issues**…).',
    },
    { type: 'h', text: 'Sites and accounts' },
    {
      type: 'list',
      items: [
        '**Jira** and **Confluence**: **Add**, then the address of the site, the hosting you choose (**Cloud**, or **Server / Data Center**) and the authentication: e-mail and API token on Cloud, personal access token or user name and password when self-hosted. **Save** keeps it all.',
        '**GitHub**: github.com (empty address) or a GitHub Enterprise Server, with a personal access token. Its accounts also serve the code scanning alerts of the CodeQL plugin.',
        'Tokens and webhook addresses go to the **system keychain**, never to a file; Baku only shows “saved in the keychain”. **Test the connection** (palette) checks the address and the credentials.',
        'A server of the local network (internal Data Center, GitHub Enterprise) must be declared **Local network**: otherwise Baku refuses private addresses.',
        'The settings of the former **Integrations** were taken over by these plugins, tokens included.',
      ],
    },
    { type: 'h', text: 'Jira' },
    {
      type: 'list',
      items: [
        'The **Issues** view lists **my open issues**, a **search**, the result of a **JQL query** or of a saved filter. The issue of the current branch (`feature/SHOP-142-…`) is offered first.',
        'The detail shows the description in Markdown and the comments, with **Change status…**, **Assign…**, **Comment…** (in Markdown), **Create the branch in Gitsune** (without Gitsune: **Copy a branch name**, [Git and Gitsune](#git)) and **Open in Jira**. A transition asking for fields Baku does not fill offers to open the issue in Jira.',
        'In the editor, a key like `SHOP-142` (code, comment, string) that exists becomes a link to the issue, with a hover card: title, status, assignee. The keys of a document go in one cached request.',
      ],
    },
    { type: 'h', text: 'Confluence' },
    {
      type: 'p',
      text: 'The **Pages** view searches pages and blog posts (title and text, with the excerpt found on Cloud) or lists your favourites; a page reads in Markdown, **read-only**, or opens in the browser.',
    },
    { type: 'h', text: 'GitHub' },
    {
      type: 'list',
      items: [
        'The repository is the one of the workspace’s remotes (else the **Repository** setting). The **GitHub** view shows the **Pull requests** (checks, reviews), the **Issues** (state, search, comment; **New issue…** in the palette) and the **Actions** (runs, jobs).',
        '**Show review threads in the editor** marks the commented lines of a PR: the whole thread on hover; **Reply** and **Resolve or reopen** in the context menu.',
        '**Show the log** of a job opens it in the output: levels and `file(line,column)` locations of the build errors, clickable.',
        'Merging, full review and history stay in Gitsune.',
      ],
    },
    { type: 'h', text: 'Webhooks' },
    {
      type: 'p',
      text: 'Add a **Microsoft Teams** (Workflows), **Slack**, **Discord**, **Google Chat**, **Mattermost** or **generic JSON** webhook, and choose when it is sent: end of a build, of tests or of a debug session, failures only if you like, for one workspace (its path) or for all. **Send a test message…** (palette) checks it.',
    },
    {
      type: 'tip',
      text: 'Network: one request per list or detail, never one per row; searches wait for a pause in typing, and rate limits (429) are respected.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Jira, Confluence, GitHub i webhooks',
  summary:
    'Četiri ugrađena dodatka: vaši Jira zadaci, Confluence stranice, GitHub issues, pull requestovi i Actions, i poruke na kraju prevođenja.',
  keywords:
    'integracija dodatak jira confluence github webhook teams slack discord google chat mattermost jql zadatak ključ status prelaz komentar zadužen issue pull request pr revizija nit provere actions dnevnik token privezak atlassian cloud server data center',
  blocks: [
    {
      type: 'p',
      text: 'Jira, Confluence, GitHub i webhooks su **ugrađeni dodaci**, **isključeni** podrazumevano: uključite ih u **Podešavanja › Dodaci** (Baku pokazuje šta traže), pa dodajte sajt ili nalog u njihovim podešavanjima. Isključeni, ne rade ništa. Njihovi prikazi se otvaraju u panelu **Prikazi dodataka**, ili iz palete (**Prikaz: Jira · Zadaci**…).',
    },
    { type: 'h', text: 'Sajtovi i nalozi' },
    {
      type: 'list',
      items: [
        '**Jira** i **Confluence**: **Dodaj**, pa adresa sajta, hosting koji vi birate (**Cloud**, ili **Server / Data Center**) i autentifikacija: e-pošta i API token na Cloudu, lični pristupni token ili korisničko ime i lozinka kod sopstvenog hostinga. **Sačuvaj** čuva sve.',
        '**GitHub**: github.com (prazna adresa) ili GitHub Enterprise Server, sa ličnim pristupnim tokenom. Njegovi nalozi služe i za code scanning upozorenja dodatka CodeQL.',
        'Tokeni i adrese webhookova idu u **sistemski privezak ključeva**, nikada u datoteku; Baku prikazuje samo „sačuvano u privesku”. **Proveri vezu** (paleta) proverava adresu i akreditive.',
        'Server na lokalnoj mreži (interni Data Center, GitHub Enterprise) mora biti označen kao **Lokalna mreža**: inače Baku odbija privatne adrese.',
        'Podešavanja nekadašnjih **Integracija** preuzeli su ovi dodaci, zajedno sa tokenima.',
      ],
    },
    { type: 'h', text: 'Jira' },
    {
      type: 'list',
      items: [
        'Prikaz **Zadaci** navodi **moje otvorene zadatke**, **pretragu**, rezultat **JQL upita** ili sačuvanog filtera. Zadatak tekuće grane (`feature/SHOP-142-…`) je ponuđen prvi.',
        'Detalji prikazuju opis u Markdownu i komentare, sa **Promeni status…**, **Dodeli…**, **Komentariši…** (u Markdownu), **Napravi granu u Gitsuneu** (bez Gitsune-a: **Kopiraj naziv grane**, [Git i Gitsune](#git)) i **Otvori u Jiri**. Prelaz koji traži polja koja Baku ne popunjava nudi otvaranje zadatka u Jiri.',
        'U editoru, ključ poput `SHOP-142` (kod, komentar, string) koji postoji postaje link ka zadatku, sa karticom pri prelazu mišem: naslov, status, zadužen. Ključevi dokumenta idu u jednom keširanom zahtevu.',
      ],
    },
    { type: 'h', text: 'Confluence' },
    {
      type: 'p',
      text: 'Prikaz **Stranice** pretražuje stranice i blog objave (naslov i tekst, sa izvodom pronađenim na Cloudu) ili navodi omiljene; stranica se čita u Markdownu, **samo za čitanje**, ili se otvara u pregledaču.',
    },
    { type: 'h', text: 'GitHub' },
    {
      type: 'list',
      items: [
        'Repozitorijum je onaj iz udaljenih repozitorijuma radnog prostora (inače podešavanje **Repozitorijum**). Prikaz **GitHub** pokazuje **Pull requestove** (provere, revizije), **Issues** (stanje, pretraga, komentar; **Novi issue…** u paleti) i **Actions** (izvršavanja, poslovi).',
        '**Prikaži niti revizije u editoru** označava komentarisane linije PR-a: cela nit pri prelazu mišem; **Odgovori** i **Reši ili ponovo otvori** u kontekstnom meniju.',
        '**Prikaži dnevnik** posla otvara ga u izlazu: nivoi i lokacije `datoteka(linija,kolona)` grešaka prevođenja, na klik.',
        'Spajanje, potpuna revizija i istorija ostaju u Gitsuneu.',
      ],
    },
    { type: 'h', text: 'Webhooks' },
    {
      type: 'p',
      text: 'Dodajte webhook za **Microsoft Teams** (Workflows), **Slack**, **Discord**, **Google Chat**, **Mattermost** ili **opšti JSON**, i izaberite kada se šalje: kraj prevođenja, testova ili otklanjanja grešaka, samo neuspesi ako želite, za jedan radni prostor (njegova putanja) ili za sve. **Pošalji probnu poruku…** (paleta) ga proverava.',
    },
    {
      type: 'tip',
      text: 'Mreža: jedan zahtev po listi ili detalju, nikada po redu; pretrage čekaju pauzu u kucanju, a ograničenja brzine (429) se poštuju.',
    },
  ],
};
