// Help topic "Classic ASP.NET and AngularJS": IIS Express runs, configuration transforms, AngularJS navigation. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'ASP.NET classique et AngularJS',
  summary:
    'Exécuter une application ASP.NET classique sous IIS Express, prévisualiser les transformations de web.config et naviguer dans un projet AngularJS.',
  keywords:
    'iis express asp.net mvc 5 web forms web api 2 .net framework web.config web.release.config transformation xdt app.config angularjs angular 1 contrôleur composant directive service filtre templateurl ng-controller legacy',
  blocks: [
    { type: 'h', text: 'IIS Express' },
    {
      type: 'p',
      text: 'Une application ASP.NET classique (MVC 5, Web Forms) est générée puis servie par **IIS Express** avec **Exécuter sans débogage** ({key:runWithoutDebugging}), à l’adresse `IISUrl` de son projet ; le navigateur s’ouvre quand elle répond. Le débogueur de Baku ne suit pas le .NET Framework : F5 le rappelle.',
    },
    { type: 'h', text: 'Transformations de configuration' },
    {
      type: 'p',
      text: 'Dans un `Web.Release.config` (ou `App.Debug.config`), **Aperçu de la transformation de configuration** montre le `Web.config` et ce qu’il deviendra, en diff : Insert, Replace, Remove, SetAttributes, RemoveAttributes, Match et Condition. Ce que l’aperçu ne sait pas appliquer (XPath) est signalé.',
    },
    { type: 'h', text: 'AngularJS' },
    {
      type: 'list',
      items: [
        '**Aller à la définition** ({key:goToDefinition}) dans un template : `ng-controller`, un élément de composant (`<report-list>`), une directive, un filtre (`| money`), un `ng-include`.',
        'Dans le code : `templateUrl` ouvre le template, `controller:` le contrôleur, un service injecté sa déclaration.',
        '**Nouveau fichier › Composant AngularJS** crée le composant et son template.',
      ],
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Classic ASP.NET and AngularJS',
  summary:
    'Run a classic ASP.NET application under IIS Express, preview web.config transformations and navigate an AngularJS project.',
  keywords:
    'iis express asp.net mvc 5 web forms web api 2 .net framework web.config web.release.config transformation xdt app.config angularjs angular 1 controller component directive service filter templateurl ng-controller legacy',
  blocks: [
    { type: 'h', text: 'IIS Express' },
    {
      type: 'p',
      text: 'A classic ASP.NET application (MVC 5, Web Forms) is built then served by **IIS Express** with **Run without debugging** ({key:runWithoutDebugging}), at its project’s `IISUrl`; the browser opens once it answers. Baku’s debugger does not follow the .NET Framework: F5 says so.',
    },
    { type: 'h', text: 'Configuration transformations' },
    {
      type: 'p',
      text: 'In a `Web.Release.config` (or `App.Debug.config`), **Preview the configuration transformation** shows the `Web.config` and what it becomes, as a diff: Insert, Replace, Remove, SetAttributes, RemoveAttributes, Match and Condition. What the preview cannot apply (XPath) is reported.',
    },
    { type: 'h', text: 'AngularJS' },
    {
      type: 'list',
      items: [
        '**Go to definition** ({key:goToDefinition}) in a template: `ng-controller`, a component element (`<report-list>`), a directive, a filter (`| money`), an `ng-include`.',
        'In code: `templateUrl` opens the template, `controller:` the controller, an injected service its declaration.',
        '**New file › AngularJS component** creates the component and its template.',
      ],
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Klasični ASP.NET i AngularJS',
  summary:
    'Pokretanje klasične ASP.NET aplikacije pod IIS Express-om, pregled transformacija web.config-a i navigacija kroz AngularJS projekat.',
  keywords:
    'iis express asp.net mvc 5 web forms web api 2 .net framework web.config web.release.config transformacija xdt app.config angularjs angular 1 kontroler komponenta direktiva servis filter templateurl ng-controller legacy',
  blocks: [
    { type: 'h', text: 'IIS Express' },
    {
      type: 'p',
      text: 'Klasična ASP.NET aplikacija (MVC 5, Web Forms) pravi se pa je služi **IIS Express** sa **Pokreni bez otklanjanja grešaka** ({key:runWithoutDebugging}), na adresi `IISUrl` projekta; pregledač se otvara kad odgovori. Baku-ov debager ne prati .NET Framework: F5 to kaže.',
    },
    { type: 'h', text: 'Transformacije konfiguracije' },
    {
      type: 'p',
      text: 'U `Web.Release.config` (ili `App.Debug.config`), **Pregled transformacije konfiguracije** prikazuje `Web.config` i ono što postaje, kao diff: Insert, Replace, Remove, SetAttributes, RemoveAttributes, Match i Condition. Ono što pregled ne ume da primeni (XPath) se prijavljuje.',
    },
    { type: 'h', text: 'AngularJS' },
    {
      type: 'list',
      items: [
        '**Idi na definiciju** ({key:goToDefinition}) u šablonu: `ng-controller`, element komponente (`<report-list>`), direktiva, filter (`| money`), `ng-include`.',
        'U kodu: `templateUrl` otvara šablon, `controller:` kontroler, ubačeni servis njegovu deklaraciju.',
        '**Nova datoteka › AngularJS komponenta** pravi komponentu i njen šablon.',
      ],
    },
  ],
};
