// Help topic of the .NET resource editors (issue #62): the `.resx` table, the `.settings` table
// and the effective configuration of appsettings, in the three languages (same blocks, checked
// by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Ressources et paramètres .NET',
  summary:
    'Les fichiers .resx en tableau, une colonne par culture ; les .settings ; la configuration effective d’appsettings.json par environnement.',
  keywords:
    'resx ressources traduction culture langue localisation manquante designer.cs resxfilecodegenerator publicresxfilecodegenerator settings paramètres app.config web.config connectionstrings appsettings configuration environnement development production json excel tsv copier coller image',
  blocks: [
    {
      type: 'p',
      text: 'Un fichier `.resx` s’ouvre en **tableau** : une ligne par clé, une colonne par culture (`Strings.resx`, `Strings.fr.resx`, `Strings.sr-Latn.resx`… côte à côte), le commentaire à la fin. **XML**, en haut à droite, montre le fichier dans l’éditeur de texte (choix gardé par fichier).',
    },
    {
      type: 'list',
      items: [
        'Une traduction absente est surlignée ; **Manquantes** ne garde que les clés incomplètes. La recherche porte sur les clés, les valeurs et les commentaires ; la liste d’ordre trie par nom.',
        '**Entrée** ou **F2** modifie la cellule (Maj+Entrée ajoute une ligne), **Échap** annule, **Suppr** supprime les clés choisies, **Inser** ajoute une clé. Renommer ou supprimer une clé le fait dans toutes les cultures.',
        '**Ajouter une culture** crée le fichier `.<culture>.resx` à l’enregistrement. Vider une traduction la retire de sa culture.',
        '{key:copyFile} et {key:pasteFile} copient et collent des lignes en TSV, comme Excel : nom, une colonne par culture, commentaire.',
        'Les images et fichiers liés sont affichés avec un aperçu et gardés tels quels ; un fichier lié peut être remplacé (menu de la ligne).',
        '**Trouver les utilisations** ouvre la propriété générée dans `Designer.cs` et montre ses références.',
      ],
    },
    {
      type: 'tip',
      text: 'Rien n’est écrit avant l’enregistrement ({key:save}) ; annuler et rétablir passent par les boutons de la barre ou les touches habituelles. La mise en forme du fichier, son en-tête et ce que Baku ne connaît pas restent intacts.',
    },
    { type: 'h', text: 'Designer.cs' },
    {
      type: 'p',
      text: 'Quand le projet le demande (`ResXFileCodeGenerator`, `PublicResXFileCodeGenerator` ou `StronglyTypedLanguage`), l’enregistrement régénère le `Designer.cs` comme Visual Studio : espace de noms du projet et du dossier (ou `CustomToolNamespace`), classe interne ou publique, `ResourceManager`, aperçu de chaque valeur. Le fichier projet n’est jamais modifié.',
    },
    { type: 'h', text: 'Paramètres (.settings)' },
    {
      type: 'p',
      text: '`Properties/Settings.settings` s’ouvre en tableau : nom, type (les types courants sont proposés, tout autre nom peut être tapé), portée (Application ou Utilisateur) et valeur, modifiée selon son type. L’enregistrement met à jour `App.config` (ou `Web.config`) et `Settings.Designer.cs`, comme Visual Studio.',
    },
    { type: 'h', text: 'Configuration effective' },
    {
      type: 'p',
      text: 'Sur `appsettings.json`, **Configuration** montre la configuration effective pour un environnement : le fichier de base fusionné avec `appsettings.<Environnement>.json`, chaque valeur avec son origine et la valeur qu’elle remplace. La vue est en lecture seule : modifiez le JSON.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: '.NET resources and settings',
  summary:
    '.resx files as a table, one column per culture; .settings files; the effective configuration of appsettings.json per environment.',
  keywords:
    'resx resources translation culture language localization missing designer.cs resxfilecodegenerator publicresxfilecodegenerator settings app.config web.config connectionstrings appsettings configuration environment development production json excel tsv copy paste image',
  blocks: [
    {
      type: 'p',
      text: 'A `.resx` file opens as a **table**: one row per key, one column per culture (`Strings.resx`, `Strings.fr.resx`, `Strings.sr-Latn.resx`… side by side), the comment last. **XML**, at the top right, shows the file in the text editor (remembered per file).',
    },
    {
      type: 'list',
      items: [
        'A missing translation is highlighted; **Missing** keeps the incomplete keys only. Search looks at keys, values and comments; the order list sorts by name.',
        '**Enter** or **F2** edits the cell (Shift+Enter adds a line), **Escape** cancels, **Delete** deletes the chosen keys, **Insert** adds a key. Renaming or deleting a key does it in every culture.',
        '**Add a culture** creates the `.<culture>.resx` file when saved. Clearing a translation removes it from its culture.',
        '{key:copyFile} and {key:pasteFile} copy and paste rows as TSV, as Excel does: name, one column per culture, comment.',
        'Images and linked files are shown with a preview and kept as they are; a linked file can be replaced (menu of the row).',
        '**Find usages** opens the generated property in `Designer.cs` and shows its references.',
      ],
    },
    {
      type: 'tip',
      text: 'Nothing is written before saving ({key:save}); undo and redo through the buttons of the bar or the usual keys. The file’s formatting, its header and what Baku does not know stay intact.',
    },
    { type: 'h', text: 'Designer.cs' },
    {
      type: 'p',
      text: 'When the project asks for it (`ResXFileCodeGenerator`, `PublicResXFileCodeGenerator` or `StronglyTypedLanguage`), saving regenerates the `Designer.cs` as Visual Studio does: namespace of the project and folder (or `CustomToolNamespace`), internal or public class, `ResourceManager`, a preview of each value. The project file is never changed.',
    },
    { type: 'h', text: 'Settings (.settings)' },
    {
      type: 'p',
      text: '`Properties/Settings.settings` opens as a table: name, type (the common types are offered, any other name can be typed), scope (Application or User) and value, edited according to its type. Saving updates `App.config` (or `Web.config`) and `Settings.Designer.cs`, as Visual Studio does.',
    },
    { type: 'h', text: 'Effective configuration' },
    {
      type: 'p',
      text: 'On `appsettings.json`, **Configuration** shows the effective configuration for an environment: the base file merged with `appsettings.<Environment>.json`, each value with where it comes from and the value it replaces. The view is read-only: edit the JSON.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: '.NET resursi i podešavanja',
  summary:
    '.resx datoteke kao tabela, jedna kolona po kulturi; .settings datoteke; stvarna konfiguracija appsettings.json po okruženju.',
  keywords:
    'resx resursi prevod kultura jezik lokalizacija nedostaje designer.cs resxfilecodegenerator publicresxfilecodegenerator settings podesavanja app.config web.config connectionstrings appsettings konfiguracija okruzenje development production json excel tsv kopiraj nalepi slika',
  blocks: [
    {
      type: 'p',
      text: '`.resx` datoteka se otvara kao **tabela**: jedan red po ključu, jedna kolona po kulturi (`Strings.resx`, `Strings.fr.resx`, `Strings.sr-Latn.resx`… jedna pored druge), komentar na kraju. **XML**, gore desno, prikazuje datoteku u uređivaču teksta (pamti se po datoteci).',
    },
    {
      type: 'list',
      items: [
        'Prevod koji nedostaje je istaknut; **Nedostaju** zadržava samo nepotpune ključeve. Pretraga obuhvata ključeve, vrednosti i komentare; lista redosleda sortira po imenu.',
        '**Enter** ili **F2** menja ćeliju (Shift+Enter dodaje red), **Escape** otkazuje, **Delete** briše izabrane ključeve, **Insert** dodaje ključ. Preimenovanje ili brisanje ključa važi za sve kulture.',
        '**Dodaj kulturu** pravi datoteku `.<kultura>.resx` pri čuvanju. Brisanje prevoda ga uklanja iz njegove kulture.',
        '{key:copyFile} i {key:pasteFile} kopiraju i lepe redove kao TSV, kao Excel: ime, jedna kolona po kulturi, komentar.',
        'Slike i povezane datoteke su prikazane sa pregledom i ostaju nepromenjene; povezana datoteka može da se zameni (meni reda).',
        '**Pronađi upotrebe** otvara generisano svojstvo u `Designer.cs` i prikazuje njegove reference.',
      ],
    },
    {
      type: 'tip',
      text: 'Ništa se ne upisuje pre čuvanja ({key:save}); poništavanje i ponavljanje dugmićima trake ili uobičajenim tasterima. Formatiranje datoteke, njeno zaglavlje i ono što Baku ne poznaje ostaju netaknuti.',
    },
    { type: 'h', text: 'Designer.cs' },
    {
      type: 'p',
      text: 'Kada projekat to traži (`ResXFileCodeGenerator`, `PublicResXFileCodeGenerator` ili `StronglyTypedLanguage`), čuvanje ponovo pravi `Designer.cs` kao Visual Studio: imenski prostor projekta i fascikle (ili `CustomToolNamespace`), interna ili javna klasa, `ResourceManager`, pregled svake vrednosti. Datoteka projekta se nikad ne menja.',
    },
    { type: 'h', text: 'Podešavanja (.settings)' },
    {
      type: 'p',
      text: '`Properties/Settings.settings` se otvara kao tabela: ime, tip (nude se uobičajeni tipovi, može se upisati bilo koje drugo ime), opseg (Aplikacija ili Korisnik) i vrednost, koja se menja prema tipu. Čuvanje ažurira `App.config` (ili `Web.config`) i `Settings.Designer.cs`, kao Visual Studio.',
    },
    { type: 'h', text: 'Stvarna konfiguracija' },
    {
      type: 'p',
      text: 'Na `appsettings.json`, **Konfiguracija** prikazuje stvarnu konfiguraciju za okruženje: osnovnu datoteku spojenu sa `appsettings.<Okruženje>.json`, svaku vrednost sa poreklom i vrednošću koju zamenjuje. Prikaz je samo za čitanje: menjajte JSON.',
    },
  ],
};
