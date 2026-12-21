// Help topic of the boards of the Arduino ecosystem (ADR 0019, E-M1), in the three languages
// (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Cartes Arduino',
  summary:
    'Ouvrir un sketch, choisir la carte et le port dans la barre de titre, vérifier, téléverser et déboguer par une sonde, avec l’aide à la saisie, les bibliothèques et leurs exemples ; Arduino CLI installé au premier usage.',
  keywords:
    'arduino sketch ino carte board port série usb vérifier compiler téléverser upload arduino-cli cœur core esp32 uno pico sketch.yaml complétion intellisense clangd arduino-language-server définition formater bibliothèque library include exemple example déboguer débogage debug sonde probe probe-rs point d’arrêt breakpoint rtt gdb openocd cmsis-dap j-link st-link swd jtag registres',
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
    { type: 'h', text: 'Déboguer sur la carte' },
    {
      type: 'list',
      items: [
        '**Déboguer** (barre de titre, ou {key:debugStart} dans un sketch sans projet) compile le sketch pour le débogage (`--optimize-for-debug`), l’écrit sur la carte par une **sonde de débogage** (CMSIS-DAP, J-Link, ST-Link, USB-JTAG des ESP32) et s’arrête à vos points d’arrêt : pas à pas, pile des appels, variables, espions et registres, comme pour un programme.',
        'Il repose sur **probe-rs** (MIT ou Apache-2.0), téléchargé à la première utilisation (7 à 23 Mo, empreinte vérifiée). La puce vient de la carte (UNO R4, Nano 33 BLE, Portenta, GIGA, Raspberry Pi Pico, ESP32-C3 et S3…), sinon des informations de débogage du cœur.',
        'La sortie **RTT** du sketch (SEGGER RTT, sans port série) va dans la Sortie de la session, à côté des messages de probe-rs.',
        'Les cartes **AVR** (UNO R3, Nano, Mega) ne se déboguent pas : leurs puces n’ont pas de port de débogage que probe-rs atteigne.',
        'Une configuration de lancement de type **Arduino (sonde)** (*Configurations de lancement…*) choisit le sketch, la carte, la puce, la sonde (`VID:PID`), la vitesse, une **connexion sous reset** pour un sketch qui dort, ou un **attachement** qui laisse le sketch tourner sur la carte.',
        'Pour une carte dont probe-rs ne connaît pas la puce, **Déboguer avec GDB dans un terminal** (bouton de l’échec, ou palette : *Cartes : déboguer le sketch avec GDB dans un terminal*) lance `arduino-cli debug` : GDB sur l’OpenOCD du cœur, dans un terminal intégré.',
      ],
    },
    { type: 'h', text: 'Aide à la saisie' },
    {
      type: 'list',
      items: [
        'Les fichiers `.ino`, `.cpp` et `.h` d’un sketch ont la **complétion** (`Serial.`, les fonctions Arduino, les bibliothèques incluses), les **erreurs pendant la frappe**, l’**info-bulle** avec la documentation, l’aide aux paramètres, **Atteindre la définition** (jusque dans le cœur et les bibliothèques), le **plan** du fichier et le **renommage**.',
        'Elle vient d’**arduino-language-server** et de **clangd** (version Arduino), téléchargés au premier fichier ouvert (environ 20 Mo), qui préparent le sketch avec Arduino CLI pour la carte choisie : choisissez d’abord la carte, et installez son cœur. Changer de carte relance le serveur du sketch.',
        '**Mettre en forme le document** applique le style Arduino (indentation de 2 espaces), ou le `.clang-format` du dossier du sketch s’il en a un.',
      ],
    },
    { type: 'h', text: 'Bibliothèques et exemples' },
    {
      type: 'list',
      items: [
        'Le panneau **Bibliothèques** (palette {key:commandPalette} : *Cartes : gérer les bibliothèques*) montre les bibliothèques installées, et celles du cœur de la carte choisie (Wire, SPI, EEPROM…). Tapez dans la recherche pour parcourir l’index des bibliothèques Arduino : **Installer**, **Mettre à jour**, **Supprimer** ou installer une autre version (menu **…**) tournent dans le panneau Sortie.',
        '**Inclure dans le sketch** ajoute les lignes `#include` de la bibliothèque au fichier du sketch ouvert (sinon à son `.ino` principal), après les inclusions du haut du fichier ; **{key:mod} + Z** les retire.',
        '**Exemples** copie un exemple de la bibliothèque dans l’espace de travail comme un nouveau sketch (`HelloWorld`, puis `HelloWorld_2`…), l’ouvre et le choisit dans la barre de titre : l’original n’est jamais modifié.',
        'Après une installation, le serveur de l’aide à la saisie redémarre pour voir les nouveaux en-têtes.',
      ],
    },
    { type: 'h', text: 'Gestionnaire de cartes' },
    {
      type: 'list',
      items: [
        'Le panneau **Cartes** (palette {key:commandPalette} : *Cartes : gérer les cœurs*) liste les cœurs des index de paquets, les installés d’abord, avec leurs cartes, leur version installée et la dernière disponible : **Installer**, **Mettre à jour**, **Supprimer** tournent dans le panneau Sortie.',
        'Les cœurs tiers (ESP32, Raspberry Pi Pico, STM32…) viennent des **URL supplémentaires** de Réglages › Général › Cartes Arduino, une adresse par ligne, comme dans l’IDE Arduino ; le bouton d’actualisation du panneau retélécharge les index.',
        '**Nouveau fichier › Sketch Arduino** crée le dossier du sketch avec son `.ino` (le nom du dossier, lettres, chiffres et `_`) et un `sketch.yaml` ; l’ouvrir comme espace de travail fait apparaître la barre d’outils.',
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
    'Open a sketch, choose the board and the port in the title bar, verify, upload and debug through a probe, with code assistance, libraries and their examples; Arduino CLI installed on first use.',
  keywords:
    'arduino sketch ino board port serial usb verify compile upload arduino-cli core esp32 uno pico sketch.yaml completion intellisense clangd arduino-language-server definition format library libraries include example debug debugger debugging probe probe-rs breakpoint rtt gdb openocd cmsis-dap j-link st-link swd jtag registers',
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
    { type: 'h', text: 'Debug on the board' },
    {
      type: 'list',
      items: [
        '**Debug** (title bar, or {key:debugStart} in a sketch without project) compiles the sketch for debugging (`--optimize-for-debug`), writes it to the board through a **debug probe** (CMSIS-DAP, J-Link, ST-Link, ESP32 USB-JTAG) and stops at your breakpoints: steps, call stack, variables, watches and registers, as for a program.',
        'It comes from **probe-rs** (MIT or Apache-2.0), downloaded on first use (7 to 23 MB, digest checked). The chip comes from the board (UNO R4, Nano 33 BLE, Portenta, GIGA, Raspberry Pi Pico, ESP32-C3 and S3…), else from the core’s debug information.',
        'The sketch’s **RTT** output (SEGGER RTT, without serial port) goes to the session’s Output, beside the messages of probe-rs.',
        '**AVR** boards (UNO R3, Nano, Mega) cannot be debugged: their chips have no debug port that probe-rs reaches.',
        'A launch configuration of type **Arduino (probe)** (*Launch configurations…*) chooses the sketch, the board, the chip, the probe (`VID:PID`), the speed, a **connect under reset** for a sketch that sleeps, or an **attach** that leaves the running sketch on the board.',
        'For a board whose chip probe-rs does not know, **Debug with GDB in a terminal** (button of the failure, or palette: *Boards: debug the sketch with GDB in a terminal*) runs `arduino-cli debug`: GDB over the core’s OpenOCD, in an integrated terminal.',
      ],
    },
    { type: 'h', text: 'Code assistance' },
    {
      type: 'list',
      items: [
        'The `.ino`, `.cpp` and `.h` files of a sketch get **completion** (`Serial.`, the Arduino functions, the included libraries), **errors as you type**, **hover** with the documentation, parameter help, **Go to Definition** (into the core and the libraries too), the file’s **outline** and **rename**.',
        'It comes from **arduino-language-server** and **clangd** (Arduino build), downloaded when the first file opens (about 20 MB), which prepare the sketch with Arduino CLI for the chosen board: choose the board first, and install its core. Changing the board restarts the sketch’s server.',
        '**Format document** applies the Arduino style (2-space indentation), or the `.clang-format` of the sketch folder when it has one.',
      ],
    },
    { type: 'h', text: 'Libraries and examples' },
    {
      type: 'list',
      items: [
        'The **Libraries** panel (palette {key:commandPalette}: *Boards: manage the libraries*) shows the installed libraries, and those of the chosen board’s core (Wire, SPI, EEPROM…). Type in the search to browse the index of Arduino libraries: **Install**, **Update**, **Remove** or installing another version (**…** menu) run in the Output panel.',
        '**Include in the sketch** adds the library’s `#include` lines to the open sketch file (else to its main `.ino`), after the includes at the top of the file; **{key:mod} + Z** takes them back.',
        '**Examples** copies an example of the library into the workspace as a new sketch (`HelloWorld`, then `HelloWorld_2`…), opens it and chooses it in the title bar: the original is never changed.',
        'After an installation, the code assistance server restarts to see the new headers.',
      ],
    },
    { type: 'h', text: 'Boards manager' },
    {
      type: 'list',
      items: [
        'The **Boards** panel (palette {key:commandPalette}: *Boards: manage the cores*) lists the cores of the package indexes, installed ones first, with their boards, their installed version and the latest available: **Install**, **Update** and **Remove** run in the Output panel.',
        'Third-party cores (ESP32, Raspberry Pi Pico, STM32…) come from the **additional URLs** of Settings › General › Arduino boards, one address per line, as in the Arduino IDE; the panel’s refresh button downloads the indexes again.',
        '**New file › Arduino sketch** creates the sketch folder with its `.ino` (the folder’s name: letters, digits and `_`) and a `sketch.yaml`; opening it as a workspace shows the toolbar.',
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
    'Otvorite skeč, izaberite ploču i port u naslovnoj traci, proverite, otpremite i debagujte preko sonde, uz pomoć pri pisanju koda, biblioteke i njihove primere; Arduino CLI se instalira pri prvoj upotrebi.',
  keywords:
    'arduino skeč ino ploča board port serijski usb proveri kompajliraj otpremi upload arduino-cli jezgro core esp32 uno pico sketch.yaml biblioteka library include primer example debagovanje debug sonda probe probe-rs tačka prekida breakpoint rtt gdb openocd cmsis-dap j-link st-link swd jtag registri',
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
    { type: 'h', text: 'Debagovanje na ploči' },
    {
      type: 'list',
      items: [
        '**Debaguj** (naslovna traka, ili {key:debugStart} u skeču bez projekta) kompajlira skeč za debagovanje (`--optimize-for-debug`), upisuje ga na ploču preko **sonde za debagovanje** (CMSIS-DAP, J-Link, ST-Link, USB-JTAG kod ESP32) i zaustavlja se na vašim tačkama prekida: korak po korak, stek poziva, promenljive, nadzor i registri, kao za program.',
        'Zasniva se na alatu **probe-rs** (MIT ili Apache-2.0), preuzetom pri prvoj upotrebi (7 do 23 MB, otisak proveren). Čip se određuje prema ploči (UNO R4, Nano 33 BLE, Portenta, GIGA, Raspberry Pi Pico, ESP32-C3 i S3…), inače prema informacijama za debagovanje jezgra.',
        '**RTT** izlaz skeča (SEGGER RTT, bez serijskog porta) ide u Izlaz sesije, pored poruka alata probe-rs.',
        '**AVR** ploče (UNO R3, Nano, Mega) ne mogu da se debaguju: njihovi čipovi nemaju port za debagovanje do kog probe-rs dopire.',
        'Konfiguracija pokretanja tipa **Arduino (sonda)** (*Konfiguracije pokretanja…*) bira skeč, ploču, čip, sondu (`VID:PID`), brzinu, **povezivanje pod resetom** za skeč koji spava, ili **pridruživanje** koje ostavlja skeč da radi na ploči.',
        'Za ploču čiji čip probe-rs ne poznaje, **Debaguj pomoću GDB-a u terminalu** (dugme neuspeha, ili paleta: *Ploče: debaguj skeč pomoću GDB-a u terminalu*) pokreće `arduino-cli debug`: GDB preko OpenOCD-a jezgra, u integrisanom terminalu.',
      ],
    },
    { type: 'h', text: 'Pomoć pri pisanju koda' },
    {
      type: 'list',
      items: [
        'Datoteke `.ino`, `.cpp` i `.h` skeča imaju **dovršavanje** (`Serial.`, Arduino funkcije, uključene biblioteke), **greške tokom kucanja**, **opis pri prelasku mišem** sa dokumentacijom, pomoć za parametre, **Idi na definiciju** (i u jezgro i biblioteke), **pregled** datoteke i **preimenovanje**.',
        'Dolazi od **arduino-language-server** i **clangd** (Arduino verzija), preuzetih pri otvaranju prve datoteke (oko 20 MB), koji pripremaju skeč pomoću Arduino CLI za izabranu ploču: prvo izaberite ploču i instalirajte njeno jezgro. Promena ploče ponovo pokreće server skeča.',
        '**Formatiraj dokument** primenjuje Arduino stil (uvlačenje od 2 razmaka), ili `.clang-format` iz fascikle skeča ako postoji.',
      ],
    },
    { type: 'h', text: 'Biblioteke i primeri' },
    {
      type: 'list',
      items: [
        'Panel **Biblioteke** (paleta {key:commandPalette}: *Ploče: upravljaj bibliotekama*) prikazuje instalirane biblioteke i one iz jezgra izabrane ploče (Wire, SPI, EEPROM…). Kucajte u pretrazi da biste pregledali indeks Arduino biblioteka: **Instaliraj**, **Ažuriraj**, **Ukloni** ili instaliranje druge verzije (meni **…**) rade u panelu Izlaz.',
        '**Uključi u skeč** dodaje redove `#include` biblioteke u otvorenu datoteku skeča (inače u njegov glavni `.ino`), posle uključivanja na vrhu datoteke; **{key:mod} + Z** ih vraća.',
        '**Primeri** kopira primer biblioteke u radni prostor kao novi skeč (`HelloWorld`, zatim `HelloWorld_2`…), otvara ga i bira na naslovnoj traci: original se nikada ne menja.',
        'Posle instalacije, server pomoći pri pisanju koda se ponovo pokreće da bi video nova zaglavlja.',
      ],
    },
    { type: 'h', text: 'Upravljač pločama' },
    {
      type: 'list',
      items: [
        'Panel **Ploče** (paleta {key:commandPalette}: *Ploče: upravljaj jezgrima*) navodi jezgra iz indeksa paketa, prvo instalirana, sa njihovim pločama, instaliranom verzijom i najnovijom dostupnom: **Instaliraj**, **Ažuriraj** i **Ukloni** se izvršavaju u panelu Izlaz.',
        'Jezgra trećih strana (ESP32, Raspberry Pi Pico, STM32…) dolaze sa **dodatnih URL-ova** iz Podešavanja › Opšte › Arduino ploče, jedna adresa po redu, kao u Arduino IDE-u; dugme za osvežavanje u panelu ponovo preuzima indekse.',
        '**Novi fajl › Arduino skeč** pravi fasciklu skeča sa njenim `.ino` (ime fascikle: slova, cifre i `_`) i `sketch.yaml`; otvaranje kao radnog prostora prikazuje traku sa alatkama.',
      ],
    },
    {
      type: 'tip',
      text: 'Na Linuxu serijski port traži članstvo u grupi `dialout` (Debian, Ubuntu) ili `uucp` (Arch); na Windowsu klonovima sa čipom CH340 ili CP210x treba drajver proizvođača.',
    },
  ],
};
