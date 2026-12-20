/*
 * Demo engine: the Library manager of the boards (ADR 0019, E-M3). A small index (LCD, sensors,
 * servo, JSON, LEDs), LiquidCrystal and Servo installed in the sketchbook (Servo with an update),
 * Wire, SPI and EEPROM in the AVR core; installs, updates and removals run in the Output panel
 * through the simulated processes, and the catalogue follows them. An example is copied into the
 * workspace as a new sketch of the simulated file system (demoFs.ts). Nothing is ever run.
 */
import type { ArduinoLibrary, BoardsBackend } from '../boards/backend';
import type { OutputEntry } from '../types';
import { demoFs, isFile } from './demoFs';
import { demoProcess, demoSimulatedRun } from './demoProcess';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const plain = (text: string): OutputEntry => ({ text });

const SKETCHBOOK = '/home/me/Arduino/libraries';
const AVR = '/home/me/.arduino15/packages/arduino/hardware/avr/1.8.6/libraries';

const library = (
  name: string,
  change: Partial<ArduinoLibrary> & { sentence: string; latestVersion: string },
): ArduinoLibrary => ({
  name,
  author: 'Arduino',
  maintainer: 'Arduino <info@arduino.cc>',
  paragraph: '',
  website: `https://github.com/arduino-libraries/${name}`,
  category: 'Other',
  architectures: ['*'],
  examples: [],
  providesIncludes: [],
  availableVersions: [],
  ...change,
});

const examples = (dir: string, names: string[]) => names.map((n) => `${dir}/examples/${n}`);

/** What an installed copy brings: its folder, examples and headers (lost on removal). */
interface Installed {
  installedVersion: string;
  location: string;
  installDir: string;
  examples: string[];
  providesIncludes: string[];
}

const INDEX: ArduinoLibrary[] = [
  library('LiquidCrystal', {
    sentence: 'Allows communication with alphanumerical liquid crystal displays (LCDs).',
    category: 'Display',
    latestVersion: '1.0.7',
    availableVersions: ['1.0.5', '1.0.6', '1.0.7'],
  }),
  library('LiquidCrystal I2C', {
    author: 'Frank de Brabander',
    maintainer: 'Marco Schwartz',
    sentence: 'A library for I2C LCD displays.',
    website: 'https://github.com/marcoschwartz/LiquidCrystal_I2C',
    category: 'Display',
    architectures: ['avr'],
    latestVersion: '1.1.2',
    availableVersions: ['1.1.1', '1.1.2'],
  }),
  library('Servo', {
    sentence: 'Allows Arduino boards to control a variety of servo motors.',
    category: 'Device Control',
    latestVersion: '1.2.2',
    availableVersions: ['1.1.8', '1.2.0', '1.2.1', '1.2.2'],
  }),
  library('Adafruit BME280 Library', {
    author: 'Adafruit',
    maintainer: 'Adafruit <info@adafruit.com>',
    sentence: 'Arduino library for BME280 sensors.',
    website: 'https://github.com/adafruit/Adafruit_BME280_Library',
    category: 'Sensors',
    latestVersion: '2.2.4',
    availableVersions: ['2.2.2', '2.2.3', '2.2.4'],
  }),
  library('DHT sensor library', {
    author: 'Adafruit',
    maintainer: 'Adafruit <info@adafruit.com>',
    sentence: 'Arduino library for DHT11, DHT22, etc Temp & Humidity Sensors',
    website: 'https://github.com/adafruit/DHT-sensor-library',
    category: 'Sensors',
    latestVersion: '1.4.6',
    availableVersions: ['1.4.4', '1.4.5', '1.4.6'],
  }),
  library('ArduinoJson', {
    author: 'Benoit Blanchon',
    maintainer: 'Benoit Blanchon <blog.benoitblanchon.fr>',
    sentence: 'A simple and efficient JSON library for embedded C++.',
    website: 'https://arduinojson.org',
    category: 'Data Processing',
    latestVersion: '7.2.1',
    availableVersions: ['6.21.5', '7.1.0', '7.2.0', '7.2.1'],
  }),
  library('FastLED', {
    author: 'Daniel Garcia',
    maintainer: 'Daniel Garcia <dgarcia@fastled.io>',
    sentence: 'Multi-platform library for controlling dozens of different types of LEDs.',
    website: 'https://github.com/FastLED/FastLED',
    category: 'Display',
    latestVersion: '3.9.4',
    availableVersions: ['3.7.8', '3.9.3', '3.9.4'],
  }),
  library('Adafruit NeoPixel', {
    author: 'Adafruit',
    maintainer: 'Adafruit <info@adafruit.com>',
    sentence: 'Arduino library for controlling single-wire-based LED pixels and strip.',
    website: 'https://github.com/adafruit/Adafruit_NeoPixel',
    category: 'Display',
    latestVersion: '1.12.3',
    availableVersions: ['1.12.1', '1.12.2', '1.12.3'],
  }),
];

/** What the library's install brings (its examples and headers), by name. */
const CONTENTS: Record<string, { examples: string[]; providesIncludes: string[] }> = {
  LiquidCrystal: {
    examples: ['HelloWorld', 'Autoscroll', 'Blink', 'Cursor', 'Scroll', 'SerialDisplay'],
    providesIncludes: ['LiquidCrystal.h'],
  },
  'LiquidCrystal I2C': {
    examples: ['HelloWorld', 'CustomChars', 'SerialDisplay'],
    providesIncludes: ['LiquidCrystal_I2C.h'],
  },
  Servo: { examples: ['Knob', 'Sweep'], providesIncludes: ['Servo.h'] },
  'Adafruit BME280 Library': {
    examples: ['bme280test', 'advancedsettings'],
    providesIncludes: ['Adafruit_BME280.h'],
  },
  'DHT sensor library': { examples: ['DHTtester'], providesIncludes: ['DHT.h', 'DHT_U.h'] },
  ArduinoJson: {
    examples: ['JsonParserExample', 'JsonGeneratorExample'],
    providesIncludes: ['ArduinoJson.h'],
  },
  FastLED: { examples: ['Blink', 'Cylon', 'DemoReel100'], providesIncludes: ['FastLED.h'] },
  'Adafruit NeoPixel': {
    examples: ['simple', 'strandtest'],
    providesIncludes: ['Adafruit_NeoPixel.h'],
  },
};

const folderOf = (name: string) => `${SKETCHBOOK}/${name.replace(/\s+/g, '_')}`;
const installedAs = (name: string, version: string): Installed => ({
  installedVersion: version,
  location: 'user',
  installDir: folderOf(name),
  examples: examples(folderOf(name), CONTENTS[name]?.examples ?? []),
  providesIncludes: CONTENTS[name]?.providesIncludes ?? [],
});

/** Libraries of the sketchbook, by name (the demo starts with two). */
const installed = new Map<string, Installed>([
  ['LiquidCrystal', installedAs('LiquidCrystal', '1.0.7')],
  ['Servo', installedAs('Servo', '1.2.1')],
]);

/** Libraries of the AVR core (`lib list --all --fqbn arduino:avr:…`). */
const PLATFORM: ArduinoLibrary[] = [
  library('EEPROM', {
    sentence: 'Enables reading and writing to the permanent board storage.',
    category: 'Data Storage',
    latestVersion: '',
    installedVersion: '2.0',
    examples: examples(`${AVR}/EEPROM`, ['eeprom_clear', 'eeprom_read', 'eeprom_write']),
    providesIncludes: ['EEPROM.h'],
  }),
  library('SPI', {
    sentence: 'Enables the communication with devices that use the SPI Bus.',
    category: 'Communication',
    latestVersion: '',
    installedVersion: '1.0',
    examples: examples(`${AVR}/SPI`, ['BarometricPressureSensor', 'DigitalPotControl']),
    providesIncludes: ['SPI.h'],
  }),
  library('Wire', {
    sentence: 'This library allows you to communicate with I2C and Two Wire Interface devices.',
    category: 'Communication',
    latestVersion: '',
    installedVersion: '1.0',
    examples: examples(`${AVR}/Wire`, [
      'master_reader',
      'master_writer',
      'slave_receiver',
      'slave_sender',
    ]),
    providesIncludes: ['Wire.h'],
  }),
].map((l) => ({
  ...l,
  latestVersion: undefined,
  location: 'platform',
  installDir: `${AVR}/${l.name}`,
}));

/** A library of the index as the engine answers: completed by its installed copy. */
function answer(entry: ArduinoLibrary): ArduinoLibrary {
  const mine = installed.get(entry.name);
  if (!mine) return structuredClone(entry);
  return structuredClone({
    ...entry,
    ...mine,
    latestVersion: entry.latestVersion !== mine.installedVersion ? entry.latestVersion : undefined,
  });
}

/** Text of an example sketch: a short program that uses its library. */
function exampleText(path: string): string {
  const name = path.split('/').pop() ?? 'Example';
  const libraryName =
    PLATFORM.find((l) => path.startsWith(`${l.installDir}/`))?.name ??
    [...installed.entries()].find(([, i]) => path.startsWith(`${i.installDir}/`))?.[0] ??
    '';
  const header =
    PLATFORM.find((l) => l.name === libraryName)?.providesIncludes[0] ??
    CONTENTS[libraryName]?.providesIncludes[0];
  if (libraryName === 'LiquidCrystal' && name === 'HelloWorld')
    return [
      '/*',
      '  LiquidCrystal Library - Hello World',
      '',
      '  Demonstrates the use of a 16x2 LCD display: prints "Hello World!"',
      '  and shows the time since the board was reset.',
      '*/',
      '',
      '#include <LiquidCrystal.h>',
      '',
      '// The interface pins of the LCD.',
      'const int rs = 12, en = 11, d4 = 5, d5 = 4, d6 = 3, d7 = 2;',
      'LiquidCrystal lcd(rs, en, d4, d5, d6, d7);',
      '',
      'void setup() {',
      '  lcd.begin(16, 2);',
      '  lcd.print("hello, world!");',
      '}',
      '',
      'void loop() {',
      '  lcd.setCursor(0, 1);',
      '  lcd.print(millis() / 1000);',
      '}',
      '',
    ].join('\n');
  return [
    '/*',
    `  ${libraryName || 'Arduino'} - ${name}`,
    '*/',
    '',
    ...(header ? [`#include <${header}>`, ''] : []),
    'void setup() {',
    '  Serial.begin(9600);',
    `  Serial.println("${name}");`,
    '}',
    '',
    'void loop() {',
    '}',
    '',
  ].join('\n');
}

/** Install / update / remove lines of arduino-cli, as `lib install` prints them. */
function steps(action: 'install' | 'upgrade' | 'remove', name: string, version: string) {
  if (action === 'remove')
    return [
      { lines: [plain(`Uninstalling ${name}@${version}...`)], wait: 400 },
      { lines: [plain(`Library ${name} uninstalled`)], wait: 50 },
    ];
  return [
    { lines: [plain(`Downloading ${name}@${version}...`)], wait: 500 },
    {
      lines: [plain(`${name}@${version} downloaded`), plain(`Installing ${name}@${version}...`)],
      wait: 600,
    },
    { lines: [plain(`Installed ${name}@${version}`)], wait: 50 },
  ];
}

type LibraryMethods = Pick<
  BoardsBackend,
  'libraries' | 'librarySearch' | 'libraryRun' | 'exampleCopy'
>;

export const demoLibraries: LibraryMethods = {
  async libraries(fqbn) {
    await sleep(120);
    const mine = INDEX.filter((l) => installed.has(l.name)).map(answer);
    const all = fqbn?.startsWith('arduino:avr:') ? [...mine, ...structuredClone(PLATFORM)] : mine;
    return all.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  },
  async librarySearch(query) {
    await sleep(220);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = INDEX.filter((l) =>
      words.every((w) =>
        [l.name, l.sentence, l.author, l.category].some((text) => text.toLowerCase().includes(w)),
      ),
    ).map(answer);
    return found.sort((a, b) => Number(!a.installedVersion) - Number(!b.installedVersion));
  },
  async libraryRun(tabId, action, name, version, cwd) {
    const entry = INDEX.find((l) => l.name === name);
    const target =
      action === 'remove'
        ? (installed.get(name)?.installedVersion ?? '')
        : (version ?? entry?.latestVersion ?? '');
    const verb = action === 'remove' ? 'uninstall' : action;
    const id = demoSimulatedRun(
      tabId,
      {
        program: 'arduino-cli',
        args: ['lib', verb, action === 'install' && version ? `${name}@${version}` : name],
        cwd,
      },
      steps(action, name, target),
      entry ? 0 : 1,
    );
    // The simulated sketchbook follows the run.
    const stop = demoProcess.listen((event) => {
      if (event.id !== id || !('exit' in event)) return;
      stop();
      if (!entry || event.exit.killed) return;
      if (action === 'remove') installed.delete(name);
      else installed.set(name, installedAs(name, target));
    });
    return id;
  },
  async exampleCopy(source, destRoot) {
    await sleep(80);
    const name = source.split('/').pop() ?? 'Example';
    let target = name;
    for (let n = 2; isFile(destRoot, `${target}/${target}.ino`); n++) target = `${name}_${n}`;
    await demoFs.createFile(destRoot, `${target}/${target}.ino`, exampleText(source));
    return `${destRoot}/${target}`;
  },
};

/** For the tests: the simulated sketchbook back to its start. */
export function resetDemoLibraries() {
  installed.clear();
  installed.set('LiquidCrystal', installedAs('LiquidCrystal', '1.0.7'));
  installed.set('Servo', installedAs('Servo', '1.2.1'));
}
