// Help topic of the boards of the Arduino ecosystem (ADR 0019, E-M1), in the three languages
// (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Cartes Arduino',
  summary:
    'Ouvrir un sketch, choisir la carte et le port dans la barre de titre, vérifier et téléverser ; Arduino CLI installé au premier usage.',
  keywords:
    'arduino sketch ino carte board port série usb vérifier compiler téléverser upload arduino-cli cœur core esp32 uno pico sketch.yaml',
  blocks: [
    {
      type: 'p',
      text: 'Ouvrez le **dossier d’un sketch** (un dossier `Blink` qui contient `Blink.ino`), ou un dossier qui en contient plusieurs : la barre de titre montre alors le sketch, la **carte** et le **port**, puis **Vérifier** et **Téléverser**. Les fichiers `.ino`, `.cpp` et `.h` sont colorés comme du C++.',
    },
    { type: 'h', text: 'Arduino CLI' },
    {
      type: 'p',
      text: 'Baku compile et téléverse avec **Arduino CLI**, l’outil de l’IDE Arduino, téléchargé une fois au premier usage (bouton *Installer Arduino CLI* de la barre de titre, environ 17 Mo). Il garde ses cœurs et bibliothèques dans le dossier **Arduino15** standard, partagé avec l’IDE Arduino : rien n’est téléchargé deux fois. Le réglage *Dossier de données privé* (Réglages › Général) lui donne un dossier propre à Baku.',
    },
    { type: 'h', text: 'Carte et port' },
    {
      type: 'list',
      items: [
        'La liste des **cartes** vient des cœurs installés (Arduino AVR, UNO R4, ESP32, Raspberry Pi Pico…). Une carte dont le cœur manque est signalée : *Installer arduino:avr* l’installe dans le panneau Sortie.',
        'Les **ports** sont suivis en continu : brancher une carte l’ajoute avec son nom quand un cœur la reconnaît (par son identifiant USB), sinon le port reste proposé avec le nom du périphérique USB.',
        'Les choix sont écrits dans le `sketch.yaml` du sketch (`default_fqbn`, `default_port`), le fichier que l’IDE Arduino et arduino-cli lisent aussi : l’équipe les partage par git.',
      ],
    },
    { type: 'h', text: 'Vérifier et téléverser' },
    {
      type: 'list',
      items: [
        '**Vérifier** compile le sketch pour la carte choisie : la sortie du compilateur va dans le panneau Sortie, ses erreurs et avertissements dans la **Liste d’erreurs** (un clic ouvre la ligne), la mémoire utilisée (programme, variables) à la fin.',
        '**Téléverser** compile puis envoie le sketch sur le port choisi. Une carte à USB natif (UNO R4, Leonardo, Pico) change parfois de port après son redémarrage : Baku suit le nouveau port.',
        'Le bouton **Arrêter** interrompt la compilation ou le téléversement en cours.',
      ],
    },
    {
      type: 'tip',
      text: 'Sous Linux, le port série demande d’appartenir au groupe `dialout` (Debian, Ubuntu) ou `uucp` (Arch) ; sous Windows, les clones à puce CH340 ou CP210x ont besoin du pilote de leur fabricant.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Arduino boards',
  summary:
    'Open a sketch, choose the board and the port in the title bar, verify and upload; Arduino CLI installed on first use.',
  keywords:
    'arduino sketch ino board port serial usb verify compile upload arduino-cli core esp32 uno pico sketch.yaml',
  blocks: [
    {
      type: 'p',
      text: 'Open the **folder of a sketch** (a `Blink` folder holding `Blink.ino`), or a folder holding several: the title bar then shows the sketch, the **board** and the **port**, then **Verify** and **Upload**. `.ino`, `.cpp` and `.h` files are highlighted as C++.',
    },
    { type: 'h', text: 'Arduino CLI' },
    {
      type: 'p',
      text: 'Baku compiles and uploads with **Arduino CLI**, the tool of the Arduino IDE, downloaded once on first use (*Install Arduino CLI* button of the title bar, about 17 MB). It keeps its cores and libraries in the standard **Arduino15** folder, shared with the Arduino IDE: nothing is downloaded twice. The *Private data folder* setting (Settings › General) gives it a folder of Baku’s own.',
    },
    { type: 'h', text: 'Board and port' },
    {
      type: 'list',
      items: [
        'The list of **boards** comes from the installed cores (Arduino AVR, UNO R4, ESP32, Raspberry Pi Pico…). A board whose core is missing is flagged: *Install arduino:avr* installs it in the Output panel.',
        '**Ports** are followed continuously: plugging a board adds it with its name when a core recognises it (by its USB id), otherwise the port stays offered with the name of the USB device.',
        'Choices are written to the sketch’s `sketch.yaml` (`default_fqbn`, `default_port`), the file the Arduino IDE and arduino-cli read too: the team shares them through git.',
      ],
    },
    { type: 'h', text: 'Verify and upload' },
    {
      type: 'list',
      items: [
        '**Verify** compiles the sketch for the chosen board: the compiler’s output goes to the Output panel, its errors and warnings to the **Error List** (a click opens the line), the memory use (program, variables) at the end.',
        '**Upload** compiles, then sends the sketch to the chosen port. A native USB board (UNO R4, Leonardo, Pico) sometimes changes port after its reset: Baku follows the new port.',
        'The **Stop** button interrupts the running compile or upload.',
      ],
    },
    {
      type: 'tip',
      text: 'On Linux, the serial port needs the user in the `dialout` group (Debian, Ubuntu) or `uucp` (Arch); on Windows, clones with a CH340 or CP210x chip need their maker’s driver.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Arduino ploče',
  summary:
    'Otvorite skeč, izaberite ploču i port u naslovnoj traci, proverite i otpremite; Arduino CLI se instalira pri prvoj upotrebi.',
  keywords:
    'arduino skeč ino ploča board port serijski usb proveri kompajliraj otpremi upload arduino-cli jezgro core esp32 uno pico sketch.yaml',
  blocks: [
    {
      type: 'p',
      text: 'Otvorite **fasciklu skeča** (fasciklu `Blink` sa fajlom `Blink.ino`), ili fasciklu koja ih sadrži više: naslovna traka tada prikazuje skeč, **ploču** i **port**, pa **Proveri** i **Otpremi**. Fajlovi `.ino`, `.cpp` i `.h` se boje kao C++.',
    },
    { type: 'h', text: 'Arduino CLI' },
    {
      type: 'p',
      text: 'Baku kompajlira i otprema pomoću **Arduino CLI-ja**, alata Arduino IDE-a, preuzetog jednom pri prvoj upotrebi (dugme *Instaliraj Arduino CLI* u naslovnoj traci, oko 17 MB). On čuva svoja jezgra i biblioteke u standardnoj fascikli **Arduino15**, zajedničkoj sa Arduino IDE-om: ništa se ne preuzima dvaput. Podešavanje *Privatna fascikla podataka* (Podešavanja › Opšte) daje mu Bakuovu fasciklu.',
    },
    { type: 'h', text: 'Ploča i port' },
    {
      type: 'list',
      items: [
        'Lista **ploča** dolazi iz instaliranih jezgara (Arduino AVR, UNO R4, ESP32, Raspberry Pi Pico…). Ploča čije jezgro nedostaje se označava: *Instaliraj arduino:avr* ga instalira u panelu Izlaz.',
        '**Portovi** se prate stalno: priključivanje ploče je dodaje sa njenim imenom kada je jezgro prepozna (po USB identifikatoru), inače port ostaje ponuđen sa imenom USB uređaja.',
        'Izbori se upisuju u `sketch.yaml` skeča (`default_fqbn`, `default_port`), fajl koji čitaju i Arduino IDE i arduino-cli: tim ih deli kroz git.',
      ],
    },
    { type: 'h', text: 'Provera i otpremanje' },
    {
      type: 'list',
      items: [
        '**Proveri** kompajlira skeč za izabranu ploču: izlaz kompajlera ide u panel Izlaz, njegove greške i upozorenja u **Listu grešaka** (klik otvara liniju), iskorišćena memorija (program, promenljive) na kraju.',
        '**Otpremi** kompajlira, pa šalje skeč na izabrani port. Ploča sa nativnim USB-om (UNO R4, Leonardo, Pico) ponekad promeni port posle resetovanja: Baku prati novi port.',
        'Dugme **Zaustavi** prekida kompajliranje ili otpremanje u toku.',
      ],
    },
    {
      type: 'tip',
      text: 'Na Linuxu serijski port traži članstvo u grupi `dialout` (Debian, Ubuntu) ili `uucp` (Arch); na Windowsu klonovima sa čipom CH340 ili CP210x treba drajver proizvođača.',
    },
  ],
};
