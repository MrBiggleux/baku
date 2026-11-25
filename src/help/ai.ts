// Help topic of the AI chat panel (issue #58), in the three languages (same blocks, checked by
// help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Assistant IA',
  summary:
    'Une conversation sur votre code : explications, corrections et tests proposés en diff, avec le contexte que vous choisissez. Désactivé par défaut.',
  keywords:
    'confluence jira spécification couverture exigences revue ia ai intelligence artificielle assistant chat conversation sortie output expliquer échec build restore nuget tests claude openai gemini copilot ollama lm studio modèle local clé api trousseau contexte puces @ diff hunk outil commit gitsune masquage secrets baku_ai',
  blocks: [
    {
      type: 'p',
      text: 'Le panneau **Assistant IA** (palette {key:commandPalette} : « Afficher le panneau : Assistant IA ») parle de votre code avec le fournisseur de votre choix. Il est **désactivé par défaut** : rien n’est envoyé, ni code ni fichier, tant que vous ne l’activez pas dans [Réglages](#appearance) › IA.',
    },
    { type: 'h', text: 'Activer et choisir un fournisseur' },
    {
      type: 'steps',
      items: [
        'Ouvrez Réglages › **IA**, activez l’IA, puis choisissez le fournisseur : Claude, OpenAI, Gemini (clé d’API), GitHub Copilot (la CLI `copilot`, connectée par un code), un modèle local (LM Studio, Ollama, Jan, llama.cpp) ou un point d’accès compatible OpenAI.',
        'Collez la clé et **Enregistrer** : elle part dans le trousseau du système, jamais dans un fichier, et Baku ne la relit jamais dans l’interface. **Vérifier** la teste.',
        'Choisissez le modèle : son prix par million de jetons est affiché.',
      ],
    },
    { type: 'h', text: 'Contexte : ce qui part avec le message' },
    {
      type: 'list',
      items: [
        'Les **puces** sous le message montrent tout ce qui est envoyé : le fichier de l’éditeur actif, sa sélection, ses diagnostics (Liste d’erreurs et serveur de langage). Un clic sur **×** en retire une avant l’envoi.',
        'Tapez **@** pour ajouter un fichier (recherche floue, ↑ ↓ puis Entrée), ou **+** pour les éditeurs ouverts, les symboles du fichier courant ou tous les diagnostics.',
        'Les secrets reconnaissables (mots de passe, jetons, clés, chaînes de connexion, e-mails) sont masqués avant l’envoi. Un modèle local reçoit moins de contexte.',
      ],
    },
    { type: 'h', text: 'Pages Confluence, tickets Jira et revue de couverture' },
    {
      type: 'list',
      items: [
        'Avec les greffons **Confluence** ou **Jira** activés, le bouton **+** propose « Page Confluence… » et « Ticket Jira… », et **@** les propose après les fichiers. On cherche (titre, texte, adresse ; clé, `jql: …`), puis on choisit : seul le document choisi est lu, et sa puce montre sa taille.',
        '**Couverture** lance une revue de couverture de la spécification : choisissez les documents et le code examiné (les modifications de la branche par rapport à sa branche de base par défaut, un dossier ou toute la solution), puis **Lancer la revue**. La carte montre l’avancement ; **Arrêter** garde ce qui est fait.',
        'La revue numérote les exigences, cherche des preuves avec les outils de lecture et donne un verdict par exigence (couverte, partielle, absente, incertaine) avec des emplacements `fichier:ligne`. Sa vue filtre et trie, montre le texte de la spécification à côté des preuves (un clic ouvre le fichier), exporte en Markdown, copie le tableau, et publie en commentaire sur la page ou le ticket après confirmation.',
      ],
    },
    {
      type: 'tip',
      text: 'La revue vérifie la **présence**, pas l’exactitude : c’est une aide avant une relecture, pas une validation.',
    },
    { type: 'h', text: 'Actions et outils' },
    {
      type: 'list',
      items: [
        '**Expliquer**, **Corriger** (le diagnostic des puces), **Tests** (tests unitaires dans le framework du projet) et **Commit** ; aussi dans la palette (« IA : … »).',
        'L’assistant peut lire des fichiers, chercher, aller à une définition, lister les références et les diagnostics : chaque appel s’affiche dans la conversation.',
        'Générer la solution ou exécuter les tests demande votre accord à chaque fois (**Autoriser** / **Refuser**) ; seul un résumé de la sortie lui est renvoyé.',
        'Avec GitHub Copilot CLI, pas d’outils : seulement le contexte des puces.',
      ],
    },
    { type: 'h', text: 'Modifications proposées' },
    {
      type: 'steps',
      items: [
        'Une modification n’est jamais écrite par l’assistant : elle apparaît comme une carte avec ses fichiers et leurs lignes ajoutées et supprimées.',
        '**Relire** ouvre le diff (côte à côte ou en ligne) ; décochez les hunks que vous ne voulez pas garder.',
        'Appliquez fichier par fichier, ou tous d’un coup : plusieurs fichiers passent par l’aperçu du renommage, où l’on peut encore en décocher. Un document ouvert est modifié dans son éditeur (**{key:mod} + Z** l’annule) ; **Annuler** sur la carte rétablit aussi les fichiers fermés.',
      ],
    },
    {
      type: 'tip',
      text: '**Commit** rédige un message d’après `git diff` : **Envoyer à Gitsune** le préremplit dans sa zone de commit (avec la clé Jira de la branche), sinon **Copier pour Gitsune**, puis collez-le ; Gitsune fait le commit.',
    },
    {
      type: 'tip',
      text: '**Expliquer** dans la barre de la **Sortie** (ou « IA : expliquer la sortie ») envoie un résumé du canal affiché : les erreurs une seule fois, les avertissements regroupés par code (les 44 NU1903 d’une solution deviennent une ligne), les tests en échec avec leur message et les dernières lignes. L’assistant donne la cause d’abord, puis la correction, adaptée au type de sortie (génération, restauration NuGet, tests, script npm). Après un échec, le bouton devient **Expliquer l’échec**, et la notification d’une génération ou d’une restauration en échec sans erreur de compilation le propose aussi.',
    },
    { type: 'h', text: 'Historique et poste géré' },
    {
      type: 'list',
      items: [
        'Les conversations sont gardées par espace de travail, sur ce poste seulement (bouton Historique du panneau, **Effacer l’historique**).',
        'La variable d’environnement `BAKU_AI` l’emporte sur les réglages : `off` désactive l’IA, `local` n’autorise que le modèle local.',
      ],
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'AI assistant',
  summary:
    'A conversation about your code: explanations, fixes and tests proposed as diffs, with the context you choose. Off by default.',
  keywords:
    'confluence jira specification spec coverage requirements review ai artificial intelligence assistant chat conversation output explain failure build restore nuget tests claude openai gemini copilot ollama lm studio local model api key keychain context chips @ diff hunk tool commit gitsune redaction secrets baku_ai',
  blocks: [
    {
      type: 'p',
      text: 'The **AI assistant** panel (palette {key:commandPalette}: “Show panel: AI assistant”) talks about your code with the provider you choose. It is **off by default**: nothing is sent, no code nor file, until you turn it on in [Settings](#appearance) › AI.',
    },
    { type: 'h', text: 'Turn it on and choose a provider' },
    {
      type: 'steps',
      items: [
        'Open Settings › **AI**, turn AI on, then choose the provider: Claude, OpenAI, Gemini (API key), GitHub Copilot (the `copilot` CLI, signed in with a code), a local model (LM Studio, Ollama, Jan, llama.cpp) or an OpenAI-compatible endpoint.',
        'Paste the key and **Save**: it goes to the system keychain, never to a file, and Baku never reads it back into the UI. **Check** tests it.',
        'Choose the model: its price per million tokens is shown.',
      ],
    },
    { type: 'h', text: 'Context: what goes with the message' },
    {
      type: 'list',
      items: [
        'The **chips** under the message show everything that is sent: the active editor’s file, its selection, its diagnostics (Error List and language server). Click **×** to remove one before sending.',
        'Type **@** to add a file (fuzzy search, ↑ ↓ then Enter), or **+** for the open editors, the symbols of the current file or all diagnostics.',
        'Recognisable secrets (passwords, tokens, keys, connection strings, e-mail addresses) are masked before sending. A local model gets less context.',
      ],
    },
    { type: 'h', text: 'Confluence pages, Jira issues and spec coverage' },
    {
      type: 'list',
      items: [
        'With the **Confluence** or **Jira** plugin enabled, the **+** button offers “Confluence page…” and “Jira issue…”, and **@** offers them after the files. Search (title, text, address; key, `jql: …`), then pick: only the document you pick is read, and its chip shows its size.',
        '**Coverage** starts a spec coverage review: choose the documents and the code reviewed (the branch changes against its base branch by default, a folder or the whole solution), then **Start the review**. The card shows the progress; **Stop** keeps what is done.',
        'The review numbers the requirements, looks for evidence with the read tools and gives a verdict per requirement (covered, partial, missing, unclear) with `file:line` places. Its view filters and sorts, shows the spec text next to the evidence (a click opens the file), exports as Markdown, copies the table, and posts it as a comment on the page or the issue after confirmation.',
      ],
    },
    {
      type: 'tip',
      text: 'The review checks **presence**, not correctness: it is an aid before a review, not a validation.',
    },
    { type: 'h', text: 'Actions and tools' },
    {
      type: 'list',
      items: [
        '**Explain**, **Fix** (the diagnostic in the chips), **Tests** (unit tests in the project’s framework) and **Commit**; also in the palette (“AI: …”).',
        'The assistant can read files, search, go to a definition, list references and diagnostics: each call shows in the conversation.',
        'Building the solution or running the tests asks for your consent each time (**Allow** / **Decline**); only a summary of the output is sent back to it.',
        'With GitHub Copilot CLI, no tools: only the context of the chips.',
      ],
    },
    { type: 'h', text: 'Proposed edits' },
    {
      type: 'steps',
      items: [
        'An edit is never written by the assistant: it shows as a card with its files and their added and removed lines.',
        '**Review** opens the diff (side by side or inline); untick the hunks you do not want to keep.',
        'Apply file by file, or all at once: several files go through the rename preview, where you can still untick some. An open document is changed in its editor (**{key:mod} + Z** undoes it); **Undo** on the card also restores closed files.',
      ],
    },
    {
      type: 'tip',
      text: '**Commit** writes a message from `git diff`: **Send to Gitsune** prefills it in its commit box (with the Jira key of the branch), else **Copy for Gitsune**, then paste it; Gitsune makes the commit.',
    },
    {
      type: 'tip',
      text: '**Explain** in the **Output** toolbar (or “AI: explain the output”) sends a digest of the channel shown: each error once, the warnings grouped by code (the 44 NU1903 of a solution become one line), the failing tests with their message and the last lines. The assistant gives the cause first, then the fix, suited to the kind of output (build, NuGet restore, tests, npm script). After a failure the button becomes **Explain the failure**, and the notification of a build or restore failing without a compiler error offers it too.',
    },
    { type: 'h', text: 'History and managed workstations' },
    {
      type: 'list',
      items: [
        'Conversations are kept per workspace, on this machine only (History button of the panel, **Clear the history**).',
        'The `BAKU_AI` environment variable wins over the settings: `off` turns AI off, `local` only allows the local model.',
      ],
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'AI asistent',
  summary:
    'Razgovor o vašem kodu: objašnjenja, ispravke i testovi predloženi kao diff, sa kontekstom koji vi birate. Podrazumevano isključen.',
  keywords:
    'confluence jira specifikacija pokrivenost zahtevi pregled ai veštačka inteligencija asistent čet razgovor claude openai gemini copilot ollama lm studio lokalni model api ključ privezak kontekst oznake @ diff deo alat komit gitsune sakrivanje tajne baku_ai',
  blocks: [
    {
      type: 'p',
      text: 'Panel **AI asistent** (paleta {key:commandPalette}: „Prikaži panel: AI asistent”) razgovara o vašem kodu sa dobavljačem koga izaberete. **Podrazumevano je isključen**: ništa se ne šalje, ni kôd ni datoteka, dok ga ne uključite u [Podešavanja](#appearance) › AI.',
    },
    { type: 'h', text: 'Uključivanje i izbor dobavljača' },
    {
      type: 'steps',
      items: [
        'Otvorite Podešavanja › **AI**, uključite AI, zatim izaberite dobavljača: Claude, OpenAI, Gemini (API ključ), GitHub Copilot (CLI `copilot`, prijavljen kodom), lokalni model (LM Studio, Ollama, Jan, llama.cpp) ili pristupnu tačku kompatibilnu sa OpenAI.',
        'Nalepite ključ i **Sačuvaj**: ide u sistemski privezak, nikad u datoteku, i Baku ga nikad ne vraća u interfejs. **Proveri** ga testira.',
        'Izaberite model: prikazana je njegova cena po milion tokena.',
      ],
    },
    { type: 'h', text: 'Kontekst: šta ide sa porukom' },
    {
      type: 'list',
      items: [
        '**Oznake** ispod poruke pokazuju sve što se šalje: datoteku aktivnog editora, njen izbor, njenu dijagnostiku (Lista grešaka i jezički server). Klik na **×** uklanja oznaku pre slanja.',
        'Otkucajte **@** da dodate datoteku (približna pretraga, ↑ ↓ pa Enter), ili **+** za otvorene editore, simbole trenutne datoteke ili svu dijagnostiku.',
        'Prepoznatljive tajne (lozinke, tokeni, ključevi, nizovi za povezivanje, e-adrese) sakrivaju se pre slanja. Lokalni model dobija manje konteksta.',
      ],
    },
    { type: 'h', text: 'Confluence stranice, Jira tiketi i pregled pokrivenosti' },
    {
      type: 'list',
      items: [
        'Kada su dodaci **Confluence** ili **Jira** uključeni, dugme **+** nudi „Confluence stranica…” i „Jira tiket…”, a **@** ih nudi posle datoteka. Pretražite (naslov, tekst, adresa; ključ, `jql: …`), zatim izaberite: čita se samo izabrani dokument, a njegova oznaka pokazuje veličinu.',
        '**Pokrivenost** pokreće pregled pokrivenosti specifikacije: izaberite dokumente i kôd koji se pregleda (podrazumevano izmene grane u odnosu na osnovnu granu, fasciklu ili celo rešenje), zatim **Pokreni pregled**. Kartica pokazuje napredak; **Zaustavi** čuva urađeno.',
        'Pregled numeriše zahteve, traži dokaze alatima za čitanje i daje ocenu za svaki zahtev (pokriven, delimično, nedostaje, nejasno) sa mestima `datoteka:red`. Njegov prikaz filtrira i sortira, pokazuje tekst specifikacije pored dokaza (klik otvara datoteku), izvozi kao Markdown, kopira tabelu i objavljuje je kao komentar na stranici ili tiketu posle potvrde.',
      ],
    },
    {
      type: 'tip',
      text: 'Pregled proverava **prisustvo**, ne ispravnost: to je pomoć pre pregleda, ne potvrda.',
    },
    { type: 'h', text: 'Akcije i alati' },
    {
      type: 'list',
      items: [
        '**Objasni**, **Ispravi** (dijagnostiku iz oznaka), **Testovi** (jedinični testovi u okviru projekta) i **Komit**; i u paleti („AI: …”).',
        'Asistent može da čita datoteke, pretražuje, ide na definiciju, prikazuje reference i dijagnostiku: svaki poziv se vidi u razgovoru.',
        'Izgradnja rešenja ili pokretanje testova svaki put traži vašu saglasnost (**Dozvoli** / **Odbij**); asistentu se vraća samo sažetak izlaza.',
        'Sa GitHub Copilot CLI nema alata: samo kontekst oznaka.',
      ],
    },
    { type: 'h', text: 'Predložene izmene' },
    {
      type: 'steps',
      items: [
        'Asistent nikad sam ne upisuje izmenu: ona se prikazuje kao kartica sa datotekama i njihovim dodatim i uklonjenim redovima.',
        '**Pregledaj** otvara diff (jedno pored drugog ili u redu); odčekirajte delove koje ne želite da zadržite.',
        'Primenite datoteku po datoteku ili sve odjednom: više datoteka prolazi kroz pregled preimenovanja, gde se još neke mogu odčekirati. Otvoren dokument se menja u svom editoru (**{key:mod} + Z** ga poništava); **Poništi** na kartici vraća i zatvorene datoteke.',
      ],
    },
    {
      type: 'tip',
      text: '**Komit** piše poruku iz `git diff`: **Pošalji Gitsune-u** je popunjava u polju za komit (sa Jira ključem grane), inače **Kopiraj za Gitsune**, pa je nalepite; Gitsune pravi komit.',
    },
    {
      type: 'tip',
      text: '**Objasni** na traci panela **Izlaz** (ili „AI: objasni izlaz”) šalje sažetak prikazanog kanala: svaku grešku jednom, upozorenja grupisana po kodu (44 NU1903 jednog rešenja postaju jedan red), neuspele testove sa porukom i poslednje redove. Asistent prvo daje uzrok, pa ispravku, prilagođenu vrsti izlaza (build, NuGet restore, testovi, npm skripta). Posle neuspeha dugme postaje **Objasni neuspeh**, a nudi ga i obaveštenje o buildu ili restore-u koji nije uspeo bez greške kompajlera.',
    },
    { type: 'h', text: 'Istorija i upravljani računari' },
    {
      type: 'list',
      items: [
        'Razgovori se čuvaju po radnom prostoru, samo na ovom računaru (dugme Istorija u panelu, **Obriši istoriju**).',
        'Promenljiva okruženja `BAKU_AI` je jača od podešavanja: `off` isključuje AI, `local` dozvoljava samo lokalni model.',
      ],
    },
  ],
};
