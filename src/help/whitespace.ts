// Help topic of the hidden symbols, indentation and `.editorconfig` (issue #63), in the three
// languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Espaces et indentation',
  summary:
    'Afficher les espaces, tabulations et caractères invisibles ; indentation, fins de ligne et encodage, réglages par langage et .editorconfig.',
  keywords:
    'espaces tabulations blancs invisibles caractères de contrôle insécable largeur nulle unicode guides indentation règles colonnes fins de ligne lf crlf encodage utf-8 bom utf-16 editorconfig indent_style indent_size tab_width end_of_line charset trim_trailing_whitespace insert_final_newline réindenter convertir détecter',
  blocks: [
    {
      type: 'p',
      text: '**Réglages › Éditeur** ({key:settings}) choisit les symboles que l’éditeur montre : les **espaces** (points) et les **tabulations** (flèches) jamais, sauf entre les mots, dans la sélection, en fin de ligne ou toujours ; les **caractères invisibles** (caractères de contrôle, espace insécable, espace de largeur nulle) encadrés ; les **guides d’indentation**, simples ou colorés par paire d’accolades ; des **règles verticales** aux colonnes de votre choix (80, 120).',
    },
    {
      type: 'list',
      items: [
        '**Afficher les espaces** : {key:toggleWhitespace} dans l’éditeur, la commande de la palette ({key:commandPalette}) ou le menu de l’indentation dans la barre d’état ; une seconde fois revient au mode choisi.',
        '**Afficher les caractères invisibles** : commande de la palette, menu de l’indentation, ou l’interrupteur des réglages.',
        'Les couleurs des espaces, des guides et des caractères invisibles suivent la palette choisie dans l’[apparence](#appearance), lisibles aussi en contraste élevé.',
      ],
    },
    { type: 'h', text: 'La barre d’état' },
    {
      type: 'list',
      items: [
        '**Espaces : 4** ou **Tabulations : 4** : l’indentation du fichier ; l’infobulle dit d’où elle vient (.editorconfig, réglages du langage, de l’éditeur, détectée). Un clic propose d’indenter avec des espaces ou des tabulations (1 à 8), de détecter l’indentation, de **convertir** celle de tout le fichier, et les réglages.',
        '**UTF-8**, **UTF-8 BOM**, **UTF-16** : l’encodage du fichier, gardé à l’enregistrement ; un clic l’enregistre aussitôt dans un autre.',
        '**LF** ou **CRLF** : les fins de ligne ; un clic les convertit (annulable, le fichier devient modifié).',
      ],
    },
    {
      type: 'p',
      text: 'Dans la palette, **Réindenter la sélection** et **Réindenter le document** recalculent l’indentation d’après les accolades et les balises (C#, TypeScript, CSS, JSON, HTML, XML…) ; **Convertir l’indentation en espaces / tabulations** et **Changer les fins de ligne** y sont aussi.',
    },
    { type: 'h', text: 'Indentation et enregistrement' },
    {
      type: 'list',
      items: [
        '**Réglages généraux** : espaces ou tabulations, largeur d’une tabulation, taille de l’indentation, détection d’après le contenu ; à l’enregistrement, **supprimer les espaces en fin de ligne** et **terminer par une fin de ligne**, après la mise en forme si elle est activée.',
        '**Par langage** : C#, TypeScript / JavaScript, JSON, XML, Razor, Markdown, YAML, CSS, HTML peuvent remplacer chacun de ces réglages (YAML : deux espaces ; Markdown garde ses espaces en fin de ligne, qui y font un saut de ligne).',
        'La **détection** ne s’applique que si ni `.editorconfig` ni le langage ne fixent l’indentation.',
      ],
    },
    { type: 'h', text: '.editorconfig' },
    {
      type: 'p',
      text: 'Les fichiers `.editorconfig` du dossier du fichier et de ses parents (jusqu’à `root = true`) **l’emportent sur les réglages** : `indent_style`, `indent_size`, `tab_width`, `end_of_line` et `charset` (appliqués à l’enregistrement), `trim_trailing_whitespace`, `insert_final_newline`, avec leurs sections (`[*.cs]`, `[src/**]`, `{a,b}`). Ils sont lus une fois, puis relus quand ils changent sur le disque.',
    },
    {
      type: 'code',
      title: '.editorconfig',
      code: 'root = true\n\n[*]\nindent_style = space\nindent_size = 4\nend_of_line = lf\ninsert_final_newline = true\ntrim_trailing_whitespace = true\n\n[*.{json,yml,ts}]\nindent_size = 2',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Whitespace and indentation',
  summary:
    'Show spaces, tabs and invisible characters; indentation, line endings and encoding, per-language settings and .editorconfig.',
  keywords:
    'whitespace spaces tabs invisible control characters no-break zero-width unicode guides indentation rulers columns line endings lf crlf encoding utf-8 bom utf-16 editorconfig indent_style indent_size tab_width end_of_line charset trim_trailing_whitespace insert_final_newline reindent convert detect',
  blocks: [
    {
      type: 'p',
      text: '**Settings › Editor** ({key:settings}) chooses the symbols the editor shows: **spaces** (dots) and **tabs** (arrows) never, except between words, in the selection, at the end of lines or always; **invisible characters** (control characters, no-break space, zero-width space) boxed; **indentation guides**, plain or coloured by bracket pair; **vertical rulers** at the columns of your choice (80, 120).',
    },
    {
      type: 'list',
      items: [
        '**Show whitespace**: {key:toggleWhitespace} in the editor, the palette command ({key:commandPalette}) or the indentation menu of the status bar; once more goes back to the chosen mode.',
        '**Show invisible characters**: palette command, indentation menu, or the switch in the settings.',
        'The colours of the whitespace, the guides and the invisible characters follow the palette chosen in the [appearance](#appearance), readable in high contrast too.',
      ],
    },
    { type: 'h', text: 'The status bar' },
    {
      type: 'list',
      items: [
        '**Spaces: 4** or **Tab size: 4**: the indentation of the file; the tooltip says where it comes from (.editorconfig, language settings, editor settings, detected). A click offers to indent using spaces or tabs (1 to 8), to detect the indentation, to **convert** the whole file’s, and the settings.',
        '**UTF-8**, **UTF-8 BOM**, **UTF-16**: the encoding of the file, kept on save; a click saves it at once in another one.',
        '**LF** or **CRLF**: the line endings; a click converts them (undoable, the file becomes modified).',
      ],
    },
    {
      type: 'p',
      text: 'In the palette, **Reindent selection** and **Reindent document** compute the indentation again from the brackets and tags (C#, TypeScript, CSS, JSON, HTML, XML…); **Convert indentation to spaces / tabs** and **Change line endings** are there too.',
    },
    { type: 'h', text: 'Indentation and saving' },
    {
      type: 'list',
      items: [
        '**General settings**: spaces or tabs, tab width, indentation size, detection from the content; on save, **trim trailing whitespace** and **insert a final newline**, after the formatting when it is on.',
        '**Per language**: C#, TypeScript / JavaScript, JSON, XML, Razor, Markdown, YAML, CSS, HTML can each replace any of these settings (YAML: two spaces; Markdown keeps its trailing spaces, which break a line there).',
        '**Detection** only applies when neither `.editorconfig` nor the language sets the indentation.',
      ],
    },
    { type: 'h', text: '.editorconfig' },
    {
      type: 'p',
      text: 'The `.editorconfig` files of the file’s folder and its parents (up to `root = true`) **win over the settings**: `indent_style`, `indent_size`, `tab_width`, `end_of_line` and `charset` (applied on save), `trim_trailing_whitespace`, `insert_final_newline`, with their sections (`[*.cs]`, `[src/**]`, `{a,b}`). They are read once, then again when they change on disk.',
    },
    {
      type: 'code',
      title: '.editorconfig',
      code: 'root = true\n\n[*]\nindent_style = space\nindent_size = 4\nend_of_line = lf\ninsert_final_newline = true\ntrim_trailing_whitespace = true\n\n[*.{json,yml,ts}]\nindent_size = 2',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Razmaci i uvlačenje',
  summary:
    'Prikaz razmaka, tabulatora i nevidljivih znakova; uvlačenje, krajevi redova i kodiranje, podešavanja po jeziku i .editorconfig.',
  keywords:
    'razmaci tabulatori beline nevidljivi kontrolni znakovi neprelomni nulte sirine unicode vodiči uvlačenje lenjiri kolone krajevi redova lf crlf kodiranje utf-8 bom utf-16 editorconfig indent_style indent_size tab_width end_of_line charset trim_trailing_whitespace insert_final_newline ponovo uvuci pretvori prepoznaj',
  blocks: [
    {
      type: 'p',
      text: '**Podešavanja › Uređivač** ({key:settings}) bira simbole koje uređivač prikazuje: **razmake** (tačke) i **tabulatore** (strelice) nikad, osim između reči, u izboru, na kraju reda ili uvek; **nevidljive znakove** (kontrolni znakovi, neprelomni razmak, razmak nulte širine) uokvirene; **vodiče uvlačenja**, obične ili obojene po paru zagrada; **vertikalne lenjire** na kolonama po izboru (80, 120).',
    },
    {
      type: 'list',
      items: [
        '**Prikaži razmake**: {key:toggleWhitespace} u uređivaču, komanda palete ({key:commandPalette}) ili meni uvlačenja na statusnoj traci; još jednom vraća izabrani režim.',
        '**Prikaži nevidljive znakove**: komanda palete, meni uvlačenja, ili prekidač u podešavanjima.',
        'Boje razmaka, vodiča i nevidljivih znakova prate paletu izabranu u [izgledu](#appearance), čitljive i u visokom kontrastu.',
      ],
    },
    { type: 'h', text: 'Statusna traka' },
    {
      type: 'list',
      items: [
        '**Razmaci: 4** ili **Tabulator: 4**: uvlačenje fajla; opis kaže odakle dolazi (.editorconfig, podešavanja jezika, uređivača, prepoznato). Klik nudi uvlačenje razmacima ili tabulatorima (1 do 8), prepoznavanje uvlačenja, **pretvaranje** uvlačenja celog fajla i podešavanja.',
        '**UTF-8**, **UTF-8 BOM**, **UTF-16**: kodiranje fajla, zadržano pri čuvanju; klik ga odmah čuva u drugom.',
        '**LF** ili **CRLF**: krajevi redova; klik ih pretvara (može se poništiti, fajl postaje izmenjen).',
      ],
    },
    {
      type: 'p',
      text: 'U paleti, **Ponovo uvuci izbor** i **Ponovo uvuci dokument** ponovo računaju uvlačenje prema zagradama i oznakama (C#, TypeScript, CSS, JSON, HTML, XML…); tu su i **Pretvori uvlačenje u razmake / tabulatore** i **Promeni krajeve redova**.',
    },
    { type: 'h', text: 'Uvlačenje i čuvanje' },
    {
      type: 'list',
      items: [
        '**Opšta podešavanja**: razmaci ili tabulatori, širina tabulatora, veličina uvlačenja, prepoznavanje iz sadržaja; pri čuvanju, **uklanjanje razmaka na kraju reda** i **završni kraj reda**, posle formatiranja ako je uključeno.',
        '**Po jeziku**: C#, TypeScript / JavaScript, JSON, XML, Razor, Markdown, YAML, CSS, HTML mogu svaki da zamene bilo koje od ovih podešavanja (YAML: dva razmaka; Markdown zadržava razmake na kraju reda, koji tu prelamaju red).',
        '**Prepoznavanje** važi samo kada ni `.editorconfig` ni jezik ne određuju uvlačenje.',
      ],
    },
    { type: 'h', text: '.editorconfig' },
    {
      type: 'p',
      text: 'Fajlovi `.editorconfig` iz fascikle fajla i njenih roditelja (do `root = true`) **imaju prednost nad podešavanjima**: `indent_style`, `indent_size`, `tab_width`, `end_of_line` i `charset` (primenjeni pri čuvanju), `trim_trailing_whitespace`, `insert_final_newline`, sa svojim odeljcima (`[*.cs]`, `[src/**]`, `{a,b}`). Čitaju se jednom, pa ponovo kada se promene na disku.',
    },
    {
      type: 'code',
      title: '.editorconfig',
      code: 'root = true\n\n[*]\nindent_style = space\nindent_size = 4\nend_of_line = lf\ninsert_final_newline = true\ntrim_trailing_whitespace = true\n\n[*.{json,yml,ts}]\nindent_size = 2',
    },
  ],
};
