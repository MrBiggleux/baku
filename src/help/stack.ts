// Help topic "Stack trace analysis": a production trace pasted, its frames found in the workspace, explained by the AI. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Analyse des piles d’appels',
  summary:
    'Coller une exception de production pour en ouvrir les cadres dans le code et la faire expliquer par l’IA.',
  keywords:
    'pile d’appels stack trace exception production journal log analyser coller cadres frames chemin machine de génération release pdb ia expliquer',
  blocks: [
    {
      type: 'p',
      text: '**Analyser une pile d’appels…** (palette, {key:commandPalette}) ouvre une fenêtre où coller une exception et sa pile : celle du presse-papiers y est déjà si elle en a la forme.',
    },
    {
      type: 'list',
      items: [
        'Les chemins de la machine de génération (`C:\\agent\\_work\\…\\Orders.cs:line 42`) sont retrouvés dans l’espace de travail par leur fin.',
        'Un cadre sans fichier (génération Release sans PDB) est retrouvé par son type et sa méthode, méthodes async comprises.',
        'Les cadres du framework sont repliés ; les vôtres s’ouvrent d’un clic sur leur ligne.',
        '**Expliquer avec l’IA** envoie la pile et les fichiers retrouvés : l’assistant lit le code et propose la correction.',
      ],
    },
    { type: 'tip', text: 'Une exception d’un scratch C# s’ouvre ici avec **Analyser la pile**.' },
  ],
};

export const en: HelpTopicContent = {
  title: 'Stack trace analysis',
  summary:
    'Paste a production exception to open its frames in the code and have the AI explain it.',
  keywords:
    'stack trace call stack exception production log analyse paste frames build machine path release pdb ai explain',
  blocks: [
    {
      type: 'p',
      text: '**Analyse a stack trace…** (palette, {key:commandPalette}) opens a window to paste an exception and its trace: the clipboard’s is already there when it looks like one.',
    },
    {
      type: 'list',
      items: [
        'The build machine’s paths (`C:\\agent\\_work\\…\\Orders.cs:line 42`) are found in the workspace by their end.',
        'A frame without a file (a Release build without its PDB) is found by its type and method, async methods included.',
        'Framework frames are folded; yours open their line with a click.',
        '**Explain with AI** sends the trace and the files found: the assistant reads the code and proposes the fix.',
      ],
    },
    { type: 'tip', text: 'An exception of a C# scratch opens here with **Analyse the trace**.' },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Analiza steka poziva',
  summary:
    'Nalepite izuzetak iz produkcije da biste otvorili njegove frejmove u kodu i da ga AI objasni.',
  keywords:
    'stek poziva stack trace izuzetak produkcija log analiza nalepi frejmovi putanja build mašine release pdb ai objasni',
  blocks: [
    {
      type: 'p',
      text: '**Analiziraj stek poziva…** (paleta, {key:commandPalette}) otvara prozor u koji se nalepljuje izuzetak sa stekom: onaj iz ostave je već tu ako tako izgleda.',
    },
    {
      type: 'list',
      items: [
        'Putanje build mašine (`C:\\agent\\_work\\…\\Orders.cs:line 42`) pronalaze se u radnom prostoru po svom kraju.',
        'Frejm bez datoteke (Release build bez PDB-a) pronalazi se po tipu i metodi, uključujući async metode.',
        'Frejmovi okvira su sklopljeni; vaši otvaraju svoj red klikom.',
        '**Objasni pomoću AI** šalje stek i pronađene datoteke: asistent čita kod i predlaže ispravku.',
      ],
    },
    { type: 'tip', text: 'Izuzetak iz C# scratch-a otvara se ovde sa **Analiziraj stek**.' },
  ],
};
