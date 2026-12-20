// Help topic of the Serial Monitor, the Serial Plotter and the USB Devices view (ADR 0019,
// E-M2), in the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts
// and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Moniteur série et périphériques USB',
  summary:
    'Lire et écrire sur le port série d’une carte, tracer ses valeurs, envoyer ses lignes vers les journaux ; les périphériques USB branchés.',
  keywords:
    'série serial moniteur monitor traceur plotter courbes bauds baud dtr rts hexadécimal hex usb périphérique device vid pid hotplug branchement journaux logs',
  blocks: [
    {
      type: 'p',
      text: 'Le panneau **Moniteur série** s’ouvre avec le bouton de câble de la barre des cartes, ou la palette ({key:commandPalette}) : *Moniteur série : ouvrir le port de la carte*. À la première ouverture d’un port, la vitesse est celle du `Serial.begin(…)` du sketch ; ensuite, les réglages de chaque port sont retenus. Le bouton **+** ouvre n’importe quel autre port : chaque port a son onglet, et plusieurs restent ouverts à la fois.',
    },
    { type: 'h', text: 'Réglages et envoi' },
    {
      type: 'list',
      items: [
        'La **vitesse** (de 300 à 2 000 000 bauds) et, dans le menu des réglages, les bits de données, la parité, les bits d’arrêt et le contrôle de flux ; un changement s’applique au port ouvert sans le fermer.',
        '**DTR** et **RTS** pilotent ces deux signaux ; **Redémarrer la carte** envoie une impulsion DTR, comme le circuit de remise à zéro des cartes UNO ou ESP32.',
        'Le champ du bas envoie une ligne (Entrée) avec la **fin de ligne** choisie (aucune, LF, CR, CR LF) ; ↑ et ↓ rappellent l’historique. Le bouton **0x** envoie des octets écrits en hexadécimal (`48 65 6C`).',
      ],
    },
    { type: 'h', text: 'Lecture' },
    {
      type: 'list',
      items: [
        'Les vues **Texte**, **Hexa** (octets et caractères) et **Courbes**. L’**horodatage** date chaque ligne à la milliseconde ; les envois apparaissent dans le flux, précédés de ›.',
        'Le **défilement automatique** suit les nouvelles lignes ; remonter le met en pause. {key:find} cherche dans les lignes (Entrée et Maj+Entrée passent d’une ligne à l’autre).',
        'Les 50 000 dernières lignes sont gardées ; **Enregistrer** les écrit dans un fichier, **Effacer** les vide.',
        'Une vitesse différente de celle de la carte donne des caractères illisibles : choisissez celle du sketch.',
      ],
    },
    { type: 'h', text: 'Traceur' },
    {
      type: 'p',
      text: 'La vue **Courbes** trace les lignes numériques au format de l’IDE Arduino : des valeurs séparées par des virgules, des tabulations ou des espaces, chacune seule (`21.5`) ou nommée (`temperature:21.5,humidity:40`). Chaque série a sa couleur et son tracé (plein, tirets, pointillés) ; la légende la masque ou l’affiche et donne sa dernière valeur. Le bouton **Figer** arrête l’image, le **tableau des valeurs** en est l’équivalent au clavier et au lecteur d’écran.',
    },
    { type: 'h', text: 'Vers les journaux' },
    {
      type: 'p',
      text: '**Envoyer vers les journaux** copie les lignes du port dans un canal du panneau Sortie, lu par le moteur de journaux : les niveaux (`ERROR`, `WARN`…) et les lignes JSON sont reconnus, et les filtres de la vue structurée s’appliquent, à côté des journaux de l’application.',
    },
    { type: 'h', text: 'Téléversement' },
    {
      type: 'p',
      text: 'Pendant un **Téléverser**, le moniteur libère le port de la carte (l’onglet indique *Libéré*), puis le rouvre à la fin, sur le nouveau port si la carte en a changé. Un port déjà ouvert par un autre programme (IDE Arduino, terminal) est refusé avec un message clair.',
    },
    { type: 'h', text: 'Périphériques USB' },
    {
      type: 'list',
      items: [
        'Le panneau **Périphériques USB** (palette : *Périphériques USB : afficher la liste*, ou le bouton USB du moniteur) liste les périphériques branchés, les cartes d’abord, avec leurs ports série : un clic sur un port ouvre le moniteur.',
        'Le détail d’un périphérique donne ses identifiants VID:PID, son numéro de série, sa vitesse, ses versions et ses interfaces (CDC, HID, stockage…), lus sans l’ouvrir.',
        'La liste suit les branchements : un périphérique branché est marqué *nouveau* quelques secondes et annoncé au lecteur d’écran ; une carte en mode chargeur (Pico en BOOTSEL) y apparaît même sans port série.',
      ],
    },
    {
      type: 'tip',
      text: 'Un port perdu (carte débranchée) garde ses lignes : **Reconnecter** le rouvre dès qu’elle revient. Sous Linux, un port refusé demande d’appartenir au groupe `dialout` (Debian, Ubuntu) ou `uucp` (Arch).',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Serial Monitor and USB devices',
  summary:
    'Read from and write to a board’s serial port, plot its values, send its lines to the logs; the USB devices plugged in.',
  keywords:
    'serial monitor plotter plot curves baud dtr rts hexadecimal hex usb device vid pid hotplug plug logs',
  blocks: [
    {
      type: 'p',
      text: 'The **Serial Monitor** panel opens with the cable button of the boards toolbar, or from the palette ({key:commandPalette}): *Serial Monitor: open the board’s port*. The first time a port is opened, its speed is the one of the sketch’s `Serial.begin(…)`; after that, each port’s settings are remembered. The **+** button opens any other port: each port has its own tab, and several stay open at once.',
    },
    { type: 'h', text: 'Settings and sending' },
    {
      type: 'list',
      items: [
        'The **speed** (300 to 2,000,000 baud) and, in the settings menu, the data bits, parity, stop bits and flow control; a change applies to the open port without closing it.',
        '**DTR** and **RTS** drive these two signals; **Restart the board** sends a DTR pulse, as the reset circuit of the UNO or ESP32 boards does.',
        'The field at the bottom sends a line (Enter) with the chosen **line ending** (none, LF, CR, CR LF); ↑ and ↓ recall the history. The **0x** button sends bytes typed in hexadecimal (`48 65 6C`).',
      ],
    },
    { type: 'h', text: 'Reading' },
    {
      type: 'list',
      items: [
        'The **Text**, **Hex** (bytes and characters) and **Plot** views. **Timestamps** date each line to the millisecond; what is sent shows in the flow, after ›.',
        '**Autoscroll** follows the new lines; scrolling up pauses it. {key:find} searches the lines (Enter and Shift+Enter go from one line to the next).',
        'The last 50,000 lines are kept; **Save** writes them to a file, **Clear** empties them.',
        'A speed other than the board’s gives unreadable characters: choose the sketch’s.',
      ],
    },
    { type: 'h', text: 'Plotter' },
    {
      type: 'p',
      text: 'The **Plot** view draws the numeric lines in the Arduino IDE’s format: values separated by commas, tabs or spaces, each bare (`21.5`) or named (`temperature:21.5,humidity:40`). Each series has its colour and its stroke (solid, dashes, dots); the legend hides or shows it and gives its last value. **Freeze** stops the picture; the **table of the values** is its keyboard and screen reader equivalent.',
    },
    { type: 'h', text: 'To the logs' },
    {
      type: 'p',
      text: '**Send to Logs** copies the port’s lines to a channel of the Output panel, read by the log engine: levels (`ERROR`, `WARN`…) and JSON lines are recognised, and the filters of the structured view apply, next to the application’s logs.',
    },
    { type: 'h', text: 'Uploads' },
    {
      type: 'p',
      text: 'During an **Upload**, the monitor releases the board’s port (the tab says *Released*), then opens it again at the end, on the new port if the board moved. A port already open in another program (Arduino IDE, a terminal) is refused with a clear message.',
    },
    { type: 'h', text: 'USB devices' },
    {
      type: 'list',
      items: [
        'The **USB Devices** panel (palette: *USB Devices: show the list*, or the monitor’s USB button) lists the devices plugged in, the boards first, with their serial ports: clicking a port opens the monitor.',
        'A device’s details give its VID:PID ids, its serial number, its speed, its versions and its interfaces (CDC, HID, storage…), read without opening it.',
        'The list follows the plugs: a device plugged in is marked *new* for a few seconds and announced to screen readers; a board in bootloader mode (a Pico in BOOTSEL) shows even without a serial port.',
      ],
    },
    {
      type: 'tip',
      text: 'A lost port (board unplugged) keeps its lines: **Reconnect** opens it again as soon as it is back. On Linux, a refused port needs membership of the `dialout` group (Debian, Ubuntu) or `uucp` (Arch).',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Serijski monitor i USB uređaji',
  summary:
    'Čitanje i pisanje na serijski port ploče, grafik njenih vrednosti, slanje njenih redova u logove; priključeni USB uređaji.',
  keywords:
    'serijski serial monitor grafik plotter krive baud dtr rts heksadecimalno hex usb uređaj vid pid hotplug priključivanje logovi',
  blocks: [
    {
      type: 'p',
      text: 'Panel **Serijski monitor** otvara se dugmetom kabla na traci ploča ili iz palete ({key:commandPalette}): *Serijski monitor: otvori port ploče*. Pri prvom otvaranju porta brzina je ona iz `Serial.begin(…)` u sketchu; posle toga se podešavanja svakog porta pamte. Dugme **+** otvara bilo koji drugi port: svaki port ima svoju karticu, i više njih ostaje otvoreno istovremeno.',
    },
    { type: 'h', text: 'Podešavanja i slanje' },
    {
      type: 'list',
      items: [
        '**Brzina** (od 300 do 2.000.000 bauda) i, u meniju podešavanja, bitovi podataka, parnost, stop bitovi i kontrola toka; promena se primenjuje na otvoreni port bez zatvaranja.',
        '**DTR** i **RTS** upravljaju ovim signalima; **Ponovo pokreni ploču** šalje DTR impuls, kao kolo za resetovanje UNO ili ESP32 ploča.',
        'Polje na dnu šalje red (Enter) sa izabranim **krajem reda** (bez, LF, CR, CR LF); ↑ i ↓ vraćaju istoriju. Dugme **0x** šalje bajtove upisane heksadecimalno (`48 65 6C`).',
      ],
    },
    { type: 'h', text: 'Čitanje' },
    {
      type: 'list',
      items: [
        'Prikazi **Tekst**, **Heks** (bajtovi i znakovi) i **Grafik**. **Vremenske oznake** datiraju svaki red na milisekundu; poslato se vidi u toku, posle ›.',
        '**Automatsko pomeranje** prati nove redove; pomeranje nagore ga pauzira. {key:find} pretražuje redove (Enter i Shift+Enter prelaze s reda na red).',
        'Čuva se poslednjih 50.000 redova; **Sačuvaj** ih upisuje u fajl, **Obriši** ih prazni.',
        'Brzina različita od brzine ploče daje nečitljive znakove: izaberite onu iz sketcha.',
      ],
    },
    { type: 'h', text: 'Grafik' },
    {
      type: 'p',
      text: 'Prikaz **Grafik** crta brojčane redove u formatu Arduino IDE-a: vrednosti razdvojene zarezima, tabulatorima ili razmacima, svaka sama (`21.5`) ili imenovana (`temperature:21.5,humidity:40`). Svaka serija ima svoju boju i liniju (puna, crtice, tačke); legenda je skriva ili prikazuje i daje njenu poslednju vrednost. **Zamrzni** zaustavlja sliku; **tabela vrednosti** je njen ekvivalent za tastaturu i čitač ekrana.',
    },
    { type: 'h', text: 'U logove' },
    {
      type: 'p',
      text: '**Pošalji u logove** kopira redove porta u kanal panela Izlaz, koji čita mehanizam logova: nivoi (`ERROR`, `WARN`…) i JSON redovi se prepoznaju, a filteri strukturisanog prikaza se primenjuju, pored logova aplikacije.',
    },
    { type: 'h', text: 'Otpremanje' },
    {
      type: 'p',
      text: 'Tokom **Otpremanja** monitor oslobađa port ploče (kartica kaže *Oslobođeno*), a zatim ga ponovo otvara na kraju, na novom portu ako ga je ploča promenila. Port koji je već otvorio drugi program (Arduino IDE, terminal) odbija se uz jasnu poruku.',
    },
    { type: 'h', text: 'USB uređaji' },
    {
      type: 'list',
      items: [
        'Panel **USB uređaji** (paleta: *USB uređaji: prikaži listu*, ili USB dugme monitora) prikazuje priključene uređaje, prvo ploče, sa njihovim serijskim portovima: klik na port otvara monitor.',
        'Detalji uređaja daju njegove VID:PID identifikatore, serijski broj, brzinu, verzije i interfejse (CDC, HID, memorija…), pročitane bez otvaranja.',
        'Lista prati priključivanja: priključen uređaj je nekoliko sekundi označen kao *novo* i najavljen čitaču ekrana; ploča u režimu bootloadera (Pico u BOOTSEL) pojavljuje se i bez serijskog porta.',
      ],
    },
    {
      type: 'tip',
      text: 'Izgubljen port (ploča isključena) čuva svoje redove: **Ponovo poveži** ga otvara čim se vrati. Na Linuxu, odbijen port zahteva članstvo u grupi `dialout` (Debian, Ubuntu) ili `uucp` (Arch).',
    },
  ],
};
