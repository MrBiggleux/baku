// Help topic "Notes and Open in Baku": untitled notes kept by Baku (a scratchpad, store/notes.ts),
// their language detected, JSON and XML formatted, and "Open in Baku" in the file manager. In the
// three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Notes et « Ouvrir dans Baku »',
  summary:
    'Des notes sans fichier, enregistrées automatiquement et retrouvées au démarrage, qui reconnaissent et formatent le JSON et le XML ; Baku dans le menu contextuel de l’explorateur de fichiers.',
  keywords:
    'note notes bloc-notes scratchpad brouillon sans titre notepad++ nouveau fichier vide enregistrement automatique épingler json xml yaml sql formater minifier indenter enregistrer sous menu contextuel explorateur ouvrir dans baku clic droit dossier',
  blocks: [
    {
      type: 'p',
      text: 'Une **note** est un texte sans fichier, comme « new 1 » dans Notepad++ : **{key:newNote}**, **Notes : nouvelle note** (palette, {key:commandPalette}) ou **Nouvelle note** sur la [page d’accueil](#start). Elle s’ouvre dans l’onglet principal en cours, même sans espace de travail.',
    },
    {
      type: 'list',
      items: [
        'Elle est **enregistrée automatiquement** par Baku, dans ses données (jamais dans votre espace de travail), quelques instants après chaque frappe : rien à enregistrer.',
        'Elle **revient au démarrage** avec les éditeurs ouverts ; **épinglez** son onglet ([groupes d’éditeurs](#groups)) pour la garder en tête. Fermée, elle reste dans la liste **Notes** de la page d’accueil et dans la palette (**Notes : ouvrir…**) ; fermée vide, elle est supprimée.',
        'Son **langage est reconnu** à partir du texte : JSON, XML, HTML, YAML, SQL, Markdown, C#. La barre de la note l’indique ; un clic le change (il n’est alors plus détecté).',
        '**Formater** et **Minifier** indentent ou compactent le JSON et le XML (une seule annulation) ; un texte mal formé n’est pas modifié et l’endroit du problème est sélectionné.',
        '**Enregistrer sous…** ({key:save}) l’écrit dans un fichier : dans l’espace de travail, le fichier remplace la note ; ailleurs, la note reste.',
      ],
    },
    { type: 'h', text: 'Ouvrir dans Baku' },
    {
      type: 'p',
      text: '**Paramètres › Général › Ouvrir dans Baku** ajoute « Ouvrir dans Baku » au menu contextuel des fichiers, des dossiers et du fond d’un dossier, pour vous seul et sans droits d’administrateur. Un dossier s’ouvre comme espace de travail, une solution ou un projet comme solution, un autre fichier dans son dossier ; une fenêtre déjà ouverte le reçoit.',
    },
    {
      type: 'tip',
      text: 'Sous Windows 11, l’entrée est sous **Afficher d’autres options** (Maj + F10). Sous Linux, Dolphin, Nautilus (sous-menu **Scripts**) et Nemo la proposent. Sous macOS, utilisez **Ouvrir avec** du Finder.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Notes and “Open in Baku”',
  summary:
    'Notes without a file, saved automatically and back at the next start, that recognise and format JSON and XML; Baku in the context menu of the file manager.',
  keywords:
    'note notes notepad scratchpad draft untitled notepad++ new empty file autosave automatic save pin json xml yaml sql format minify pretty print indent save as context menu explorer file manager open in baku right click folder',
  blocks: [
    {
      type: 'p',
      text: 'A **note** is a text without a file, like “new 1” in Notepad++: **{key:newNote}**, **Notes: new note** (palette, {key:commandPalette}) or **New note** on the [start page](#start). It opens in the current main tab, even without a workspace.',
    },
    {
      type: 'list',
      items: [
        'It is **saved automatically** by Baku, in its own data (never in your workspace), a moment after each keystroke: nothing to save.',
        'It **comes back at the next start** with the open editors; **pin** its tab ([editor groups](#groups)) to keep it first. Closed, it stays in the **Notes** list of the start page and in the palette (**Notes: open…**); closed empty, it is deleted.',
        'Its **language is recognised** from the text: JSON, XML, HTML, YAML, SQL, Markdown, C#. The note’s bar shows it; a click changes it (it is then no longer detected).',
        '**Format** and **Minify** indent or compact JSON and XML (one undo step); a text that is not well-formed is left as it is and the place of the problem selected.',
        '**Save as…** ({key:save}) writes it to a file: in the workspace, the file replaces the note; elsewhere, the note stays.',
      ],
    },
    { type: 'h', text: 'Open in Baku' },
    {
      type: 'p',
      text: '**Settings › General › Open in Baku** adds “Open in Baku” to the context menu of files, folders and the background of a folder, for you only and without administrator rights. A folder opens as a workspace, a solution or a project as a solution, another file in its folder; a window already open receives it.',
    },
    {
      type: 'tip',
      text: 'On Windows 11, the item is under **Show more options** (Shift + F10). On Linux, Dolphin, Nautilus (**Scripts** submenu) and Nemo offer it. On macOS, use **Open With** in the Finder.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Beleške i „Otvori u Baku-u“',
  summary:
    'Beleške bez fajla, automatski sačuvane i vraćene pri sledećem pokretanju, koje prepoznaju i formatiraju JSON i XML; Baku u kontekstnom meniju menadžera fajlova.',
  keywords:
    'beleška beleške beležnica scratchpad nacrt bez naslova notepad++ novi prazan fajl automatsko čuvanje zakači json xml yaml sql formatiraj minifikuj uvlačenje sačuvaj kao kontekstni meni menadžer fajlova otvori u baku desni klik fascikla',
  blocks: [
    {
      type: 'p',
      text: '**Beleška** je tekst bez fajla, kao „new 1“ u Notepad++-u: **{key:newNote}**, **Beleške: nova beleška** (paleta, {key:commandPalette}) ili **Nova beleška** na [početnoj stranici](#start). Otvara se u tekućoj glavnoj kartici, čak i bez radnog prostora.',
    },
    {
      type: 'list',
      items: [
        'Baku je **čuva automatski**, u svojim podacima (nikada u vašem radnom prostoru), trenutak posle svakog pritiska tastera: ništa ne treba čuvati.',
        '**Vraća se pri sledećem pokretanju** sa otvorenim editorima; **zakačite** njenu karticu ([grupe editora](#groups)) da ostane prva. Zatvorena, ostaje na listi **Beleške** početne stranice i u paleti (**Beleške: otvori…**); zatvorena prazna, briše se.',
        'Njen **jezik se prepoznaje** iz teksta: JSON, XML, HTML, YAML, SQL, Markdown, C#. Traka beleške ga prikazuje; klik ga menja (tada se više ne prepoznaje).',
        '**Formatiraj** i **Minifikuj** uvlače ili sažimaju JSON i XML (jedan korak poništavanja); neispravan tekst se ne menja, a mesto problema se izabira.',
        '**Sačuvaj kao…** ({key:save}) je upisuje u fajl: u radnom prostoru fajl zamenjuje belešku; drugde beleška ostaje.',
      ],
    },
    { type: 'h', text: 'Otvori u Baku-u' },
    {
      type: 'p',
      text: '**Podešavanja › Opšte › Otvori u Baku-u** dodaje „Otvori u Baku-u“ u kontekstni meni fajlova, fascikli i pozadine fascikle, samo za vas i bez administratorskih prava. Fascikla se otvara kao radni prostor, rešenje ili projekat kao rešenje, drugi fajl u svojoj fascikli; već otvoren prozor ga prima.',
    },
    {
      type: 'tip',
      text: 'U Windows-u 11 stavka je pod **Prikaži više opcija** (Shift + F10). Na Linux-u je nude Dolphin, Nautilus (podmeni **Scripts**) i Nemo. Na macOS-u koristite **Otvori pomoću** u Finder-u.',
    },
  ],
};
