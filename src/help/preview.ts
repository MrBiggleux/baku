// Help topic "Component preview and React": the live preview of React, Angular, AngularJS and Blazor components, React templates and snippets, a new React project. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Aperçu des composants et React',
  summary:
    'Voir le rendu réel du composant en cours de développement, comme le concepteur XAML, et créer des composants et projets React.',
  keywords:
    'aperçu preview rendu composant react angular angularjs vite hot reload propriétés props json actions xaml concepteur designer storybook tsx jsx snippets rfc usestate projet vite modèle',
  blocks: [
    {
      type: 'p',
      text: 'Le panneau **Aperçu** (palette, « Aperçu : afficher l’aperçu du composant ») rend le composant du fichier ouvert **avec la chaîne d’outils du projet**, comme dans l’application : ses styles, ses alias, ses plugins.',
    },
    {
      type: 'table',
      head: ['Framework', 'Rendu par'],
      rows: [
        ['React (.tsx, .jsx)', 'le Vite du projet et sa configuration'],
        [
          'Angular autonome (.component.ts)',
          'Vite avec @analogjs/vite-plugin-angular (à ajouter au projet)',
        ],
        ['AngularJS (.component.js)', 'une page avec angular.js et les scripts du module'],
        [
          'Blazor (.razor, .NET 8 ou plus récent)',
          'une petite application Blazor qui référence le projet du composant, lancée par dotnet watch',
        ],
      ],
    },
    {
      type: 'list',
      items: [
        'Les **propriétés** se modifient en JSON et s’appliquent en direct, sans recharger ; elles sont préremplies d’après le type des props, les @Input, les bindings ou les `[Parameter]` d’un composant Blazor (un `EventCallback` devient une action, un `RenderFragment` un texte).',
        'Une valeur `"action"` devient une fonction : ses appels et leurs arguments s’affichent dans **Actions**.',
        'Largeur téléphone, tablette ou bureau, fond clair, sombre ou damier ; **Ouvrir dans le navigateur** pour les outils de développement.',
        'Une modification **enregistrée** du composant s’applique aussitôt (rechargement à chaud de Vite).',
      ],
    },
    {
      type: 'tip',
      text: 'Un `src/baku.preview.tsx` qui exporte `PreviewWrapper` entoure chaque aperçu React (routeur, store, contexte).',
    },
    { type: 'h', text: 'React' },
    {
      type: 'list',
      items: [
        '**Nouveau fichier** : composant React (avec son module CSS et son test), hook, contexte.',
        'Snippets `rfc`, `us`, `ue`, `um`, `ucb`, `ur`, `uctx` dans les fichiers .tsx et .jsx.',
        '**Nouveau projet** : React + TypeScript (Vite), React (Vite), React + SWC ; dépendances installées et projet ajouté à la solution (`.esproj`).',
      ],
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Component preview and React',
  summary:
    'See the real rendering of the component being developed, like the XAML designer, and create React components and projects.',
  keywords:
    'preview rendering component react angular angularjs vite hot reload props json actions xaml designer storybook tsx jsx snippets rfc usestate project vite template',
  blocks: [
    {
      type: 'p',
      text: 'The **Preview** panel (palette, “Preview: show the component preview”) renders the open file’s component **with the project’s toolchain**, as in the application: its styles, aliases and plugins.',
    },
    {
      type: 'table',
      head: ['Framework', 'Rendered by'],
      rows: [
        ['React (.tsx, .jsx)', 'the project’s Vite and its config'],
        [
          'Standalone Angular (.component.ts)',
          'Vite with @analogjs/vite-plugin-angular (to add to the project)',
        ],
        ['AngularJS (.component.js)', 'a page with angular.js and the module’s scripts'],
        [
          'Blazor (.razor, .NET 8 or newer)',
          'a small Blazor application that references the component’s project, run by dotnet watch',
        ],
      ],
    },
    {
      type: 'list',
      items: [
        'The **props** are edited as JSON and applied live, without reloading; they are prefilled from the props type, the @Inputs, the bindings or a Blazor component’s `[Parameter]`s (an `EventCallback` becomes an action, a `RenderFragment` a text).',
        'An `"action"` value becomes a function: its calls and arguments show in **Actions**.',
        'Phone, tablet or desktop width, light, dark or checked background; **Open in the browser** for the developer tools.',
        'A **saved** change of the component applies at once (Vite’s hot reload).',
      ],
    },
    {
      type: 'tip',
      text: 'A `src/baku.preview.tsx` exporting `PreviewWrapper` wraps every React preview (router, store, context).',
    },
    { type: 'h', text: 'React' },
    {
      type: 'list',
      items: [
        '**New file**: React component (with its CSS module and its test), hook, context.',
        'Snippets `rfc`, `us`, `ue`, `um`, `ucb`, `ur`, `uctx` in .tsx and .jsx files.',
        '**New project**: React + TypeScript (Vite), React (Vite), React + SWC; dependencies installed and the project added to the solution (`.esproj`).',
      ],
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Pregled komponenti i React',
  summary:
    'Stvarni prikaz komponente u razvoju, kao XAML dizajner, i pravljenje React komponenti i projekata.',
  keywords:
    'pregled preview prikaz komponenta react angular angularjs vite hot reload svojstva props json akcije xaml dizajner storybook tsx jsx snippets rfc usestate projekat vite šablon',
  blocks: [
    {
      type: 'p',
      text: 'Panel **Pregled** (paleta, „Pregled: prikaži pregled komponente”) iscrtava komponentu otvorene datoteke **lancem alata projekta**, kao u aplikaciji: njegovim stilovima, aliasima i dodacima.',
    },
    {
      type: 'table',
      head: ['Okvir', 'Iscrtava'],
      rows: [
        ['React (.tsx, .jsx)', 'Vite projekta i njegova konfiguracija'],
        [
          'Samostalni Angular (.component.ts)',
          'Vite sa @analogjs/vite-plugin-angular (dodati u projekat)',
        ],
        ['AngularJS (.component.js)', 'stranica sa angular.js i skriptama modula'],
        [
          'Blazor (.razor, .NET 8 ili noviji)',
          'mala Blazor aplikacija koja referencira projekat komponente, pokrenuta pomoću dotnet watch',
        ],
      ],
    },
    {
      type: 'list',
      items: [
        '**Svojstva** se uređuju kao JSON i primenjuju uživo, bez ponovnog učitavanja; unapred su popunjena prema tipu svojstava, @Input-ima, vezama ili `[Parameter]` svojstvima Blazor komponente (`EventCallback` postaje akcija, `RenderFragment` tekst).',
        'Vrednost `"action"` postaje funkcija: njeni pozivi i argumenti se prikazuju u **Akcijama**.',
        'Širina telefona, tableta ili desktopa, svetla, tamna ili šahovska pozadina; **Otvori u pregledaču** za razvojne alate.',
        '**Sačuvana** izmena komponente se odmah primenjuje (Vite hot reload).',
      ],
    },
    {
      type: 'tip',
      text: '`src/baku.preview.tsx` koji izvozi `PreviewWrapper` obavija svaki React pregled (ruter, store, tema).',
    },
    { type: 'h', text: 'React' },
    {
      type: 'list',
      items: [
        '**Nova datoteka**: React komponenta (sa CSS modulom i testom), hook, kontekst.',
        'Snippets `rfc`, `us`, `ue`, `um`, `ucb`, `ur`, `uctx` u .tsx i .jsx datotekama.',
        '**Novi projekat**: React + TypeScript (Vite), React (Vite), React + SWC; zavisnosti se instaliraju i projekat se dodaje u rešenje (`.esproj`).',
      ],
    },
  ],
};
