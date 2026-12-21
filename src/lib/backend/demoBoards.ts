/*
 * Demo engine: boards of the Arduino ecosystem (ADR 0019, E-M1). arduino-cli is "installed",
 * the AVR, Renesas and ESP32 cores with their boards, an UNO on `/dev/ttyACM0` and an ESP32
 * dev board (CP2102 bridge, no core identifies it) on `/dev/ttyUSB0`; Verify and Upload of the
 * WeatherStation sketch run in the Output panel through the simulated processes
 * (demoProcess.ts): the compiler's lines, a warning located in the sketch, the memory use, the
 * avrdude progress. A board unplugged by "watch" is simulated by nothing: the list is stable.
 * Nothing is ever run.
 */
import type {
  ArduinoCompileOptions,
  ArduinoCore,
  ArduinoRunResult,
  ArduinoStatus,
  ArduinoUploadOptions,
  Board,
  BoardPort,
  BoardsBackend,
  BoardsEvent,
  Sketch,
  SketchDefaults,
} from '../boards/backend';
import type { OutputEntry } from '../types';
import { DEMO_FILES } from './demoData';
import { demoLibraries } from './demoLibraries';
import { demoLine, demoProcess, demoSimulatedRun } from './demoProcess';

const RED = 1;
const GREEN = 2;
const YELLOW = 3;
const GREY = 8;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Root of the demo sketch workspace (demoData.ts). */
export const WEATHER_ROOT = '/demo/WeatherStation';

const listeners = new Set<(event: BoardsEvent) => void>();
const emit = (event: BoardsEvent) => {
  for (const listener of listeners) listener(structuredClone(event));
};

let status: ArduinoStatus = {
  installed: true,
  version: '1.5.1',
  privateData: false,
  dataDir: '/home/me/.arduino15',
};

/** The `sketch.yaml` keys of each demo sketch, as written by the selectors. */
const defaults = new Map<string, SketchDefaults>([
  [`${WEATHER_ROOT}`, { fqbn: 'arduino:avr:uno', port: '/dev/ttyACM0', protocol: 'serial' }],
]);

const BOARDS: Board[] = [
  {
    name: 'Arduino Mega or Mega 2560',
    fqbn: 'arduino:avr:mega',
    platform: 'arduino:avr',
    platformName: 'Arduino AVR Boards',
  },
  {
    name: 'Arduino Nano',
    fqbn: 'arduino:avr:nano',
    platform: 'arduino:avr',
    platformName: 'Arduino AVR Boards',
  },
  {
    name: 'Arduino Uno',
    fqbn: 'arduino:avr:uno',
    platform: 'arduino:avr',
    platformName: 'Arduino AVR Boards',
  },
  {
    name: 'Arduino UNO R4 Minima',
    fqbn: 'arduino:renesas_uno:minima',
    platform: 'arduino:renesas_uno',
    platformName: 'Arduino UNO R4 Boards',
  },
  {
    name: 'Arduino UNO R4 WiFi',
    fqbn: 'arduino:renesas_uno:unor4wifi',
    platform: 'arduino:renesas_uno',
    platformName: 'Arduino UNO R4 Boards',
  },
  {
    name: 'ESP32 Dev Module',
    fqbn: 'esp32:esp32:esp32',
    platform: 'esp32:esp32',
    platformName: 'esp32',
  },
  {
    name: 'ESP32C3 Dev Module',
    fqbn: 'esp32:esp32:esp32c3',
    platform: 'esp32:esp32',
    platformName: 'esp32',
  },
];

/** Cores of the simulated package indexes (`core search`); the installed ones come first. */
const CORES: ArduinoCore[] = [
  {
    id: 'arduino:avr',
    name: 'Arduino AVR Boards',
    maintainer: 'Arduino',
    boards: [
      'Arduino Uno',
      'Arduino Nano',
      'Arduino Mega or Mega 2560',
      'Arduino Leonardo',
      'Arduino Micro',
    ],
    deprecated: false,
    installedVersion: '1.8.6',
    latestVersion: '1.8.6',
  },
  {
    id: 'arduino:renesas_uno',
    name: 'Arduino UNO R4 Boards',
    maintainer: 'Arduino',
    boards: ['Arduino UNO R4 Minima', 'Arduino UNO R4 WiFi'],
    deprecated: false,
    installedVersion: '1.4.1',
    latestVersion: '1.5.0',
  },
  {
    id: 'esp32:esp32',
    name: 'esp32',
    maintainer: 'Espressif Systems',
    boards: ['ESP32 Dev Module', 'ESP32C3 Dev Module', 'ESP32S3 Dev Module'],
    deprecated: false,
    installedVersion: '3.3.2',
    latestVersion: '3.3.2',
  },
  {
    id: 'arduino:mbed_nano',
    name: 'Arduino Mbed OS Nano Boards',
    maintainer: 'Arduino',
    boards: ['Arduino Nano 33 BLE', 'Arduino Nano RP2040 Connect'],
    deprecated: false,
    latestVersion: '4.4.1',
  },
  {
    id: 'rp2040:rp2040',
    name: 'Raspberry Pi Pico/RP2040/RP2350',
    maintainer: 'Earle F. Philhower, III',
    boards: ['Raspberry Pi Pico', 'Raspberry Pi Pico W', 'Raspberry Pi Pico 2'],
    deprecated: false,
    latestVersion: '4.6.1',
  },
  {
    id: 'STMicroelectronics:stm32',
    name: 'STM32 MCU based boards',
    maintainer: 'STMicroelectronics',
    boards: ['Nucleo-64', 'Nucleo-144', 'Generic STM32F1 series'],
    deprecated: false,
    latestVersion: '2.10.1',
  },
  {
    id: 'arduino:sam',
    name: 'Arduino SAM Boards (32-bits ARM Cortex-M3)',
    maintainer: 'Arduino',
    boards: ['Arduino Due (Programming Port)', 'Arduino Due (Native USB Port)'],
    deprecated: true,
    latestVersion: '1.6.12',
  },
];

const PORTS: BoardPort[] = [
  {
    address: '/dev/ttyACM0',
    label: '/dev/ttyACM0',
    protocol: 'serial',
    boards: [{ name: 'Arduino Uno', fqbn: 'arduino:avr:uno' }],
    vid: '0x2341',
    pid: '0x0043',
    serialNumber: '85735313838351F0E0E1',
    manufacturer: 'Arduino (www.arduino.cc)',
    product: 'Arduino Uno',
  },
  {
    address: '/dev/ttyUSB0',
    label: '/dev/ttyUSB0',
    protocol: 'serial',
    boards: [],
    vid: '0x10c4',
    pid: '0xea60',
    serialNumber: '0001',
    manufacturer: 'Silicon Labs',
    product: 'CP2102 USB to UART Bridge Controller',
  },
  { address: '/dev/ttyS0', label: '/dev/ttyS0', protocol: 'serial', boards: [] },
];

const plain = (text: string, extra: Omit<OutputEntry, 'text' | 'ansi'> = {}): OutputEntry => ({
  text,
  ...extra,
});

/** The compiler's output of the demo sketch for a board: one warning, then the memory use. */
function compileSteps(sketchDir: string, fqbn: string) {
  const avr = fqbn.startsWith('arduino:avr');
  const main = `${sketchDir}/WeatherStation.ino`;
  return [
    {
      lines: [
        plain(`Compiling sketch for ${fqbn}…`),
        demoLine([{ text: 'Detecting libraries used…', fg: GREY }]),
        demoLine([{ text: 'Compiling sketch…', fg: GREY }]),
      ],
      wait: 700,
    },
    {
      lines: [
        plain(`${main}: In function 'void loop()':`, { stderr: true }),
        plain(`${main}:33:9: warning: unused variable 'pressure'`, {
          stderr: true,
          level: 'WARN',
          file: main,
          line: 33,
          column: 9,
          code: 'warning',
          message: "unused variable 'pressure'",
        }),
        demoLine([{ text: 'Compiling libraries…', fg: GREY }]),
        demoLine([{ text: 'Compiling core…', fg: GREY }]),
        demoLine([{ text: 'Linking everything together…', fg: GREY }]),
      ],
      wait: 900,
    },
    {
      lines: avr
        ? [
            plain(
              'Sketch uses 5 318 bytes (16%) of program storage space. Maximum is 32 256 bytes.',
            ),
            plain(
              'Global variables use 412 bytes (20%) of dynamic memory, leaving 1 636 bytes for local variables. Maximum is 2 048 bytes.',
            ),
            plain('program storage: 5318 / 32256 bytes (16%)'),
            plain('dynamic memory: 412 / 2048 bytes (20%)'),
          ]
        : [
            plain(
              'Sketch uses 284 312 bytes (21%) of program storage space. Maximum is 1 310 720 bytes.',
            ),
            plain(
              'Global variables use 21 428 bytes (6%) of dynamic memory, leaving 306 252 bytes for local variables. Maximum is 327 680 bytes.',
            ),
            plain('program storage: 284312 / 1310720 bytes (21%)'),
            plain('dynamic memory: 21428 / 327680 bytes (6%)'),
          ],
      wait: 100,
    },
  ];
}

function sections(fqbn: string) {
  return fqbn.startsWith('arduino:avr')
    ? [
        { name: 'text', size: 5318, maxSize: 32256 },
        { name: 'data', size: 412, maxSize: 2048 },
      ]
    : [
        { name: 'text', size: 284312, maxSize: 1310720 },
        { name: 'data', size: 21428, maxSize: 327680 },
      ];
}

function uploadSteps(port: string, fqbn: string) {
  const avr = fqbn.startsWith('arduino:avr');
  return [
    { lines: [plain(`Uploading to ${port}…`)], wait: 500 },
    {
      lines: avr
        ? [
            plain('avrdude: AVR device initialized and ready to accept instructions', {
              stderr: true,
            }),
            plain('avrdude: Device signature = 0x1e950f (probably m328p)', { stderr: true }),
            plain('avrdude: writing flash (5318 bytes):', { stderr: true }),
            demoLine(
              [
                {
                  text: 'Writing | ################################################## | 100% 0.86s',
                  fg: GREEN,
                },
              ],
              { stderr: true },
            ),
            plain('avrdude: 5318 bytes of flash written', { stderr: true }),
            plain('avrdude: verifying flash memory against WeatherStation.ino.hex:', {
              stderr: true,
            }),
            demoLine(
              [
                {
                  text: 'Reading | ################################################## | 100% 0.68s',
                  fg: GREEN,
                },
              ],
              { stderr: true },
            ),
            plain('avrdude: 5318 bytes of flash verified', { stderr: true }),
            plain('', { stderr: true }),
            plain('avrdude done.  Thank you.', { stderr: true }),
          ]
        : [
            plain('esptool.py v4.8.1', { stderr: true }),
            plain('Serial port /dev/ttyUSB0', { stderr: true }),
            plain('Connecting....', { stderr: true }),
            plain('Chip is ESP32-D0WD-V3 (revision v3.1)', { stderr: true }),
            demoLine([{ text: 'Writing at 0x00010000... (100 %)', fg: GREEN }], { stderr: true }),
            plain('Hash of data verified.', { stderr: true }),
            plain('Hard resetting via RTS pin...', { stderr: true }),
          ],
      wait: 300,
    },
  ];
}

/** A run whose structured result follows its exit event, as the engine sends it. */
function run(
  tabId: string,
  sketchDir: string,
  kind: 'compile' | 'upload',
  args: string[],
  steps: { lines: OutputEntry[]; wait?: number }[],
  result: Omit<ArduinoRunResult, 'id' | 'kind' | 'killed'>,
): string {
  const id = demoSimulatedRun(
    tabId,
    { program: 'arduino-cli', args, cwd: sketchDir },
    steps,
    result.success ? 0 : 1,
  );
  const stop = demoProcess.listen((event) => {
    if (event.id !== id || !('exit' in event)) return;
    stop();
    emit({
      kind: 'run-result',
      result: {
        id,
        kind,
        killed: event.exit.killed,
        ...result,
        success: result.success && !event.exit.killed,
      },
    });
  });
  return id;
}

export const demoBoards: BoardsBackend = {
  async configure(privateData) {
    status = {
      ...status,
      privateData,
      dataDir: privateData ? '/home/me/.local/share/baku/arduino/data' : '/home/me/.arduino15',
    };
  },
  async status() {
    return structuredClone(status);
  },
  async install(tabId) {
    // Already installed in the demo: a short "download" so the status bar shows it once.
    emit({ kind: 'download', tabId, progress: null });
    await sleep(300);
    emit({ kind: 'download', tabId, progress: { phase: 'download', received: 1, total: 1 } });
    status = { ...status, installed: true, version: '1.5.1' };
    return structuredClone(status);
  },
  async cancelInstall() {},
  async updateIndex() {
    await sleep(400);
  },
  async sketches(root): Promise<Sketch[]> {
    if (!DEMO_FILES[root]) throw { code: 'not-found', subject: root };
    if (root !== WEATHER_ROOT) return [];
    // Examples copied by the Library manager (demoLibraries.ts): `<name>/<name>.ino`.
    const copied = DEMO_FILES[root]
      .map((f) => /^([^/]+)\/\1\.ino$/.exec(f.path)?.[1])
      .filter((name): name is string => !!name)
      .sort()
      .map((name) => ({
        dir: name,
        name,
        main: `${name}/${name}.ino`,
        hasProjectFile: false,
        defaults: structuredClone(defaults.get(`${root}/${name}`) ?? {}),
      }));
    return [
      {
        dir: '',
        name: 'WeatherStation',
        main: 'WeatherStation.ino',
        hasProjectFile: true,
        defaults: structuredClone(defaults.get(root) ?? {}),
      },
      ...copied,
    ];
  },
  async setDefaults(sketchDir, next) {
    const current = defaults.get(sketchDir) ?? {};
    defaults.set(sketchDir, { ...current, ...next });
  },
  async boards() {
    if (!status.installed) throw { code: 'arduino-cli-missing' };
    return structuredClone(BOARDS);
  },
  async cores() {
    return structuredClone(CORES.filter((c) => c.installedVersion));
  },
  async coreSearch() {
    await sleep(150);
    return structuredClone(CORES);
  },
  async ports() {
    await sleep(80);
    return structuredClone(PORTS);
  },
  async coreRun(tabId, action, core, cwd) {
    const found = CORES.find((c) => c.id === core);
    const verb = action === 'remove' ? 'uninstall' : action;
    const steps =
      action === 'remove'
        ? [
            {
              lines: [plain(`Uninstalling ${core}@${found?.installedVersion ?? ''}...`)],
              wait: 500,
            },
            { lines: [plain(`Platform ${core} uninstalled`)], wait: 50 },
          ]
        : [
            { lines: [plain('Downloading packages...')], wait: 600 },
            {
              lines: [
                plain(`${core}@${found?.latestVersion ?? ''} downloaded`),
                plain('Installing platform...'),
              ],
              wait: 900,
            },
            {
              lines: [plain(`Platform ${core}@${found?.latestVersion ?? ''} installed`)],
              wait: 50,
            },
          ];
    const id = demoSimulatedRun(
      tabId,
      { program: 'arduino-cli', args: ['core', verb, core], cwd },
      steps,
      0,
    );
    // The simulated catalogue follows the run.
    const stop = demoProcess.listen((event) => {
      if (event.id !== id || !('exit' in event)) return;
      stop();
      if (found && !event.exit.killed)
        found.installedVersion = action === 'remove' ? undefined : found.latestVersion;
    });
    return id;
  },
  // `arduino-cli debug` in a terminal (E-M4b): the command the engine would give.
  async debugCommand(sketchDir, fqbn) {
    return {
      program: '/home/dev/.local/share/baku/tools/arduino-cli/1.5.1/arduino-cli',
      args: ['--no-color', 'debug', '-b', fqbn, sketchDir],
      cwd: sketchDir,
    };
  },
  // Library manager (E-M3): demoLibraries.ts.
  ...demoLibraries,
  async watch() {},
  async unwatch() {},
  async compile(tabId, sketchDir, options: ArduinoCompileOptions) {
    const fqbn = options.fqbn ?? 'arduino:avr:uno';
    await sleep(60);
    return run(
      tabId,
      sketchDir,
      'compile',
      [
        'compile',
        '--fqbn',
        fqbn,
        ...(options.optimizeForDebug ? ['--optimize-for-debug'] : []),
        sketchDir,
      ],
      compileSteps(sketchDir, fqbn),
      { success: true, sections: sections(fqbn), errors: 0, warnings: 1 },
    );
  },
  async upload(tabId, sketchDir, options: ArduinoUploadOptions) {
    const fqbn = options.fqbn ?? 'arduino:avr:uno';
    await sleep(60);
    if (!PORTS.some((p) => p.address === options.port)) {
      return run(
        tabId,
        sketchDir,
        'upload',
        ['upload', '--port', options.port, sketchDir],
        [
          {
            lines: [
              demoLine(
                [{ text: `Error during Upload: no device found on ${options.port}`, fg: RED }],
                {
                  stderr: true,
                  level: 'ERROR',
                },
              ),
            ],
          },
        ],
        {
          success: false,
          sections: [],
          errors: 0,
          warnings: 0,
          error: `no device found on ${options.port}`,
        },
      );
    }
    return run(
      tabId,
      sketchDir,
      'upload',
      ['upload', '--fqbn', fqbn, '--port', options.port, sketchDir],
      uploadSteps(options.port, fqbn),
      { success: true, sections: [], errors: 0, warnings: 0 },
    );
  },
  stopRun: demoProcess.stop,
  async stopTab(tabId) {
    await demoProcess.stopTab(tabId);
  },
  onEvent(listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** For the screenshots: a yellow "watch stopped" is never sent; the UNO stays plugged. */
export const DEMO_BOARD_COLOURS = { RED, GREEN, YELLOW, GREY };
