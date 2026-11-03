// Help topic of the integrations (issue #49): Jira, Confluence, GitHub and webhooks, in the three
// languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Jira, Confluence, GitHub et webhooks',
  summary:
    'Vos tickets Jira, les pages Confluence, les issues, pull requests et Actions de GitHub, et des messages à la fin d’un build.',
  keywords:
    'intégration jira confluence github webhook teams slack discord jql ticket clé issue pull request pr revue commentaire vérification checks actions journal jeton trousseau atlassian cloud server data center',
  blocks: [
    {
      type: 'p',
      text: 'Chaque intégration est **désactivée** par défaut : activez-la dans **Réglages › Intégrations**, puis ajoutez un site ou un compte. Désactivée, elle ne fait rien (aucune requête, aucun lien dans l’éditeur).',
    },
    { type: 'h', text: 'Comptes' },
    {
      type: 'list',
      items: [
        '**Jira** et **Confluence** : l’adresse du site, l’hébergement choisi par vous (**Cloud**, ou **Server / Data Center**), puis l’authentification : e-mail et jeton d’API sur Cloud, jeton d’accès personnel ou identifiant et mot de passe en auto-hébergé. Un site Confluence peut reprendre le jeton du site Jira de même hôte.',
        '**GitHub** : github.com ou un GitHub Enterprise Server, avec un jeton d’accès personnel (ou la connexion par code quand elle est proposée).',
        'Les jetons et les adresses des webhooks vont au **trousseau du système**, jamais dans un fichier ; Baku n’affiche que « jeton enregistré ». **Tester la connexion** vérifie l’adresse et les identifiants.',
        'Un serveur du réseau local (Data Center interne, GitHub Enterprise) doit être déclaré **Réseau local** : sinon Baku refuse les adresses privées.',
      ],
    },
    { type: 'h', text: 'Jira' },
    {
      type: 'list',
      items: [
        'Le panneau **Jira** liste **mes tickets ouverts**, le résultat d’une **requête JQL**, d’une recherche ou d’un filtre enregistré. Le ticket de la branche courante (`feature/SHOP-142-…`) est proposé en tête.',
        'Le détail montre la description en Markdown et, quand le kit du Bestiaire le permet, les commentaires, le changement d’état, l’ajout d’un commentaire et le responsable.',
        'Dans l’éditeur, une clé comme `SHOP-142` (code, commentaire, chaîne) devient un lien vers le panneau, avec une info-bulle : titre, état, responsable. Les clés d’un document partent en une seule requête, mise en cache.',
        '**Copier un nom de branche** prépare la branche du ticket : créez-la dans Gitsune, qui gère les branches et l’historique.',
      ],
    },
    { type: 'h', text: 'Confluence' },
    {
      type: 'p',
      text: 'Le panneau **Confluence** recherche les pages et les billets (titre et texte) ; une page s’ouvre en **lecture seule** dans l’aperçu Markdown de Baku, ou dans le navigateur.',
    },
    { type: 'h', text: 'GitHub' },
    {
      type: 'list',
      items: [
        'Le dépôt est celui du remote `origin` de l’espace de travail. Onglets **Pull requests** (avec leurs vérifications), **Issues** (lire, commenter, créer) et **Actions** (exécutions, jobs).',
        '**Montrer les fils de revue dans l’éditeur** marque les lignes commentées d’une PR : le premier commentaire après le code, tout le fil au survol, avec **Résoudre**.',
        'Le journal d’un job passe par le moteur de logs de la sortie : couleurs, niveaux, et emplacements `fichier(ligne,colonne)` des erreurs de build.',
        'La fusion, la revue complète et l’historique restent dans Gitsune.',
      ],
    },
    { type: 'h', text: 'Webhooks' },
    {
      type: 'p',
      text: 'Pour l’espace de travail ouvert, ajoutez un webhook **Microsoft Teams** (Workflows), **Slack**, **Discord** ou **JSON générique**, et choisissez quand il part : fin d’un build, des tests ou d’une session de débogage, échecs seulement si vous le souhaitez. **Essayer** envoie un message de test.',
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
    'Your Jira issues, Confluence pages, GitHub issues, pull requests and Actions, and messages at the end of a build.',
  keywords:
    'integration jira confluence github webhook teams slack discord jql issue key pull request pr review comment checks actions log token keychain atlassian cloud server data center',
  blocks: [
    {
      type: 'p',
      text: 'Every integration is **off** by default: turn it on in **Settings › Integrations**, then add a site or an account. Off, it does nothing (no request, no link in the editor).',
    },
    { type: 'h', text: 'Accounts' },
    {
      type: 'list',
      items: [
        '**Jira** and **Confluence**: the address of the site, the hosting you choose (**Cloud**, or **Server / Data Center**), then the authentication: e-mail and API token on Cloud, personal access token or user name and password when self-hosted. A Confluence site can reuse the token of the Jira site of the same host.',
        '**GitHub**: github.com or a GitHub Enterprise Server, with a personal access token (or the device-code sign-in when offered).',
        'Tokens and webhook addresses go to the **system keychain**, never to a file; Baku only shows “token saved”. **Test the connection** checks the address and the credentials.',
        'A server of the local network (internal Data Center, GitHub Enterprise) must be declared **Local network**: otherwise Baku refuses private addresses.',
      ],
    },
    { type: 'h', text: 'Jira' },
    {
      type: 'list',
      items: [
        'The **Jira** panel lists **my open issues**, the result of a **JQL query**, a search or a saved filter. The issue of the current branch (`feature/SHOP-142-…`) is offered first.',
        'The details show the description in Markdown and, when the Bestiaire kit allows it, the comments, the status change, adding a comment and the assignee.',
        'In the editor, a key like `SHOP-142` (code, comment, string) becomes a link to the panel, with a hover card: title, status, assignee. The keys of a document go in one cached request.',
        '**Copy a branch name** prepares the branch of the issue: create it in Gitsune, which handles branches and history.',
      ],
    },
    { type: 'h', text: 'Confluence' },
    {
      type: 'p',
      text: 'The **Confluence** panel searches pages and blog posts (title and text); a page opens **read-only** in Baku’s Markdown preview, or in the browser.',
    },
    { type: 'h', text: 'GitHub' },
    {
      type: 'list',
      items: [
        'The repository is the one of the workspace’s `origin` remote. Tabs **Pull requests** (with their checks), **Issues** (read, comment, create) and **Actions** (runs, jobs).',
        '**Show review threads in the editor** marks the commented lines of a PR: the first comment after the code, the whole thread on hover, with **Resolve**.',
        'A job log goes through the log engine of the output: colours, levels, and `file(line,column)` locations of the build errors.',
        'Merging, full review and history stay in Gitsune.',
      ],
    },
    { type: 'h', text: 'Webhooks' },
    {
      type: 'p',
      text: 'For the open workspace, add a **Microsoft Teams** (Workflows), **Slack**, **Discord** or **generic JSON** webhook, and choose when it is sent: end of a build, of tests or of a debug session, failures only if you like. **Try** sends a test message.',
    },
    {
      type: 'tip',
      text: 'Network: one request per list or detail, never one per row; searches wait for a pause in typing, and rate limits (429) are respected.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Jira, Confluence, GitHub i webhookovi',
  summary:
    'Vaši Jira tiketi, Confluence stranice, GitHub issues, pull requestovi i Actions, i poruke na kraju builda.',
  keywords:
    'integracija jira confluence github webhook teams slack discord jql tiket ključ issue pull request pr revizija komentar provere actions dnevnik token privezak atlassian cloud server data center',
  blocks: [
    {
      type: 'p',
      text: 'Svaka integracija je podrazumevano **isključena**: uključite je u **Podešavanja › Integracije**, pa dodajte sajt ili nalog. Isključena, ne radi ništa (nijedan zahtev, nijedna veza u editoru).',
    },
    { type: 'h', text: 'Nalozi' },
    {
      type: 'list',
      items: [
        '**Jira** i **Confluence**: adresa sajta, hosting koji vi birate (**Cloud** ili **Server / Data Center**), zatim autentifikacija: e-pošta i API token na Cloudu, lični pristupni token ili korisničko ime i lozinka kod sopstvenog hostinga. Confluence sajt može da koristi token Jira sajta istog hosta.',
        '**GitHub**: github.com ili GitHub Enterprise Server, sa ličnim pristupnim tokenom (ili prijavom kodom kada je ponuđena).',
        'Tokeni i adrese webhookova idu u **sistemski privezak ključeva**, nikad u fajl; Baku prikazuje samo „token je sačuvan”. **Testiraj vezu** proverava adresu i akreditive.',
        'Server lokalne mreže (interni Data Center, GitHub Enterprise) mora biti označen kao **Lokalna mreža**: inače Baku odbija privatne adrese.',
      ],
    },
    { type: 'h', text: 'Jira' },
    {
      type: 'list',
      items: [
        'Panel **Jira** prikazuje **moje otvorene tikete**, rezultat **JQL upita**, pretrage ili sačuvanog filtera. Tiket trenutne grane (`feature/SHOP-142-…`) nudi se na vrhu.',
        'Detalji prikazuju opis u Markdownu i, kada Bestiaire kit to dozvoljava, komentare, promenu stanja, dodavanje komentara i zaduženu osobu.',
        'U editoru ključ kao `SHOP-142` (kod, komentar, string) postaje veza ka panelu, sa karticom pri prelasku mišem: naslov, stanje, zadužen. Ključevi dokumenta idu jednim keširanim zahtevom.',
        '**Kopiraj ime grane** priprema granu tiketa: napravite je u Gitsune-u, koji upravlja granama i istorijom.',
      ],
    },
    { type: 'h', text: 'Confluence' },
    {
      type: 'p',
      text: 'Panel **Confluence** pretražuje stranice i blog objave (naslov i tekst); stranica se otvara **samo za čitanje** u Baku Markdown pregledu, ili u pregledaču.',
    },
    { type: 'h', text: 'GitHub' },
    {
      type: 'list',
      items: [
        'Repozitorijum je onaj iz `origin` remote-a radnog prostora. Kartice **Pull requestovi** (sa proverama), **Issues** (čitanje, komentar, kreiranje) i **Actions** (pokretanja, poslovi).',
        '**Prikaži niti revizije u editoru** označava komentarisane linije PR-a: prvi komentar posle koda, cela nit pri prelasku mišem, sa **Reši**.',
        'Dnevnik posla prolazi kroz mehanizam logova izlaza: boje, nivoi i lokacije `fajl(linija,kolona)` grešaka builda.',
        'Spajanje, potpuna revizija i istorija ostaju u Gitsune-u.',
      ],
    },
    { type: 'h', text: 'Webhookovi' },
    {
      type: 'p',
      text: 'Za otvoreni radni prostor dodajte **Microsoft Teams** (Workflows), **Slack**, **Discord** ili **opšti JSON** webhook i izaberite kada se šalje: na kraju builda, testova ili sesije debagovanja, po želji samo pri neuspehu. **Isprobaj** šalje probnu poruku.',
    },
    {
      type: 'tip',
      text: 'Mreža: jedan zahtev po listi ili detalju, nikad po redu; pretrage čekaju pauzu u kucanju, a ograničenja brzine (429) se poštuju.',
    },
  ],
};
