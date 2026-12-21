// Engine calls of the boards of the Arduino ecosystem (ADR 0019, E-M1): `backend.boards`,
// implemented by src-tauri/src/arduino.rs (`tauri.ts`) and the simulated boards of the demo
// (`demoBoards.ts`). Types only: the engines import this module.
import type { InstallProgress, ProcessSpec } from '../types';

/** The `default_*` keys of a `sketch.yaml` (`baku_core::arduino::sketch::SketchDefaults`). */
export interface SketchDefaults {
  fqbn?: string | null;
  port?: string | null;
  protocol?: string | null;
  profile?: string | null;
  /** Names of the `profiles` (read only). */
  profiles?: string[];
}

/** A sketch of a root: a folder whose `.ino` has its name. */
export interface Sketch {
  /** Its folder, relative to the root, `/` separators (`''` for the root itself). */
  dir: string;
  name: string;
  /** Its main file, relative to the root (`Blink/Blink.ino`). */
  main: string;
  hasProjectFile: boolean;
  defaults: SketchDefaults;
}

/** A board of an installed core (`board listall`). */
export interface Board {
  name: string;
  fqbn: string;
  /** Core (`arduino:avr`). */
  platform: string;
  /** Core name (`Arduino AVR Boards`). */
  platformName: string;
}

/** An installed core (`core list`). */
export interface ArduinoCore {
  id: string;
  name: string;
  maintainer: string;
  /** Names of its boards. */
  boards: string[];
  deprecated: boolean;
  installedVersion?: string;
  latestVersion?: string;
}

/** What the Boards manager does to a core. */
export type CoreAction = 'install' | 'upgrade' | 'remove';

/** A library, installed or from the index (`baku_core::arduino::cli::Library`). */
export interface ArduinoLibrary {
  name: string;
  author: string;
  maintainer: string;
  /** One-line description. */
  sentence: string;
  paragraph: string;
  website: string;
  category: string;
  architectures: string[];
  installedVersion?: string;
  /** The index's latest release, when newer than the installed one (or not installed). */
  latestVersion?: string;
  availableVersions?: string[];
  /** `user` (sketchbook), `platform` (of a core), `ide` (built in)… */
  location?: string;
  installDir?: string;
  /** Folders of its examples (absolute paths). */
  examples: string[];
  /** Headers a sketch includes to use it (`LiquidCrystal.h`). */
  providesIncludes: string[];
}

/** A board identified on a port. */
export interface BoardMatch {
  name: string;
  fqbn: string;
}

/** A port of the selector: arduino-cli's detection merged with the serial ports of the OS. */
export interface BoardPort {
  /** `/dev/ttyACM0`, `COM3`, an address for a network port. */
  address: string;
  label: string;
  /** `serial`, `network`… */
  protocol: string;
  /** Boards arduino-cli identified on it; the first one is the likely one. */
  boards: BoardMatch[];
  vid?: string;
  pid?: string;
  serialNumber?: string;
  manufacturer?: string;
  product?: string;
}

/** A port as arduino-cli reports it after an upload (`updated_upload_port`). */
export interface ArduinoPort {
  address: string;
  label: string;
  protocol: string;
}

export interface ArduinoStatus {
  installed: boolean;
  version?: string;
  /** Baku keeps its own data folder (cores, libraries) instead of the standard Arduino15. */
  privateData: boolean;
  dataDir: string;
}

/** What to compile: a board, or a profile of the `sketch.yaml`. */
export interface ArduinoCompileOptions {
  fqbn?: string;
  profile?: string;
  /** gcc warning level: `none`, `default`, `more`, `all`. */
  warnings?: string;
  clean?: boolean;
  exportBinaries?: boolean;
  /** `--optimize-for-debug`: the build a debug session runs (E-M4). */
  optimizeForDebug?: boolean;
}

export interface ArduinoUploadOptions extends ArduinoCompileOptions {
  port: string;
  protocol?: string;
  programmer?: string;
  verify?: boolean;
}

/** Size of a section of the executable (`text`: program storage, `data`: dynamic memory). */
export interface SectionSize {
  name: string;
  size: number;
  maxSize: number;
}

/** Structured result of a Verify or Upload (`baku_core::arduino::runs::RunResult`). */
export interface ArduinoRunResult {
  id: string;
  kind: 'compile' | 'upload';
  success: boolean;
  killed: boolean;
  sections: SectionSize[];
  errors: number;
  warnings: number;
  updatedPort?: ArduinoPort;
  error?: string;
}

/** Events of the boards (`baku://boards`). */
export type BoardsEvent =
  | { kind: 'download'; tabId: string; progress: InstallProgress | null }
  | { kind: 'ports'; ports: BoardPort[] }
  | { kind: 'watch-stopped'; error: string | null }
  | { kind: 'run-result'; result: ArduinoRunResult };

export interface BoardsBackend {
  /**
   * The settings "private data folder" (decision E3) and "additional board manager URLs", at
   * start-up and when they change.
   */
  configure(privateData: boolean, additionalUrls: string[]): Promise<void>;
  /** Whether arduino-cli is installed, its version, the data folder. */
  status(): Promise<ArduinoStatus>;
  /** Downloads arduino-cli (progress to `tabId` through `onEvent`) and the package indexes. */
  install(tabId: string): Promise<ArduinoStatus>;
  cancelInstall(tabId: string): Promise<void>;
  /** Downloads the package indexes again. */
  updateIndex(): Promise<void>;
  /** Sketches of a root (the workspace, an attached folder). */
  sketches(root: string): Promise<Sketch[]>;
  /** Writes the `default_*` keys of a sketch's `sketch.yaml` (absolute folder). */
  setDefaults(sketchDir: string, defaults: SketchDefaults): Promise<void>;
  /** Boards of the installed cores; `arduino-cli-missing` before the installation. */
  boards(): Promise<Board[]>;
  /** Installed cores. */
  cores(): Promise<ArduinoCore[]>;
  /** Every core of the package indexes (installed ones first). */
  coreSearch(): Promise<ArduinoCore[]>;
  /** Ports of the machine with the boards detected on them (serial ports alone without the CLI). */
  ports(): Promise<BoardPort[]>;
  /** Installs, upgrades or removes a core (`arduino:avr`) as a task of the tab; returns the process id. */
  coreRun(tabId: string, action: CoreAction, core: string, cwd: string): Promise<string>;
  /** Installed libraries; with a board, also those of its core (Wire, SPI…). */
  libraries(fqbn: string | null): Promise<ArduinoLibrary[]>;
  /** Libraries of the index matching a query, completed by their installed copies. */
  librarySearch(query: string): Promise<ArduinoLibrary[]>;
  /**
   * Installs (`version`, else the latest), upgrades or removes a library as a task of the tab;
   * returns the process id.
   */
  libraryRun(
    tabId: string,
    action: CoreAction,
    name: string,
    version: string | null,
    cwd: string,
  ): Promise<string>;
  /**
   * The `arduino-cli debug` command of a sketch for a board (GDB over the core's OpenOCD), run by
   * the UI in an integrated terminal: the fallback for a board probe-rs cannot debug.
   */
  debugCommand(sketchDir: string, fqbn: string): Promise<ProcessSpec>;
  /** Copies an example sketch into `destRoot` as a new sketch; returns its absolute folder. */
  exampleCopy(source: string, destRoot: string): Promise<string>;
  /** Follows the ports for a tab (`ports` events); the watch ends with the last tab. */
  watch(tabId: string): Promise<void>;
  unwatch(tabId: string): Promise<void>;
  /**
   * Verify: compiles a sketch (absolute folder) for a tab; returns the run id. Its output comes
   * through `onProcessEvent` like a task's, its result through `onEvent` (`run-result`).
   */
  compile(
    tabId: string,
    sketchDir: string,
    options: ArduinoCompileOptions,
    firstLine: string,
  ): Promise<string>;
  /** Upload: sends the compiled sketch to the board on `options.port`; returns the run id. */
  upload(
    tabId: string,
    sketchDir: string,
    options: ArduinoUploadOptions,
    firstLine: string,
  ): Promise<string>;
  /** Stops a Verify / Upload run; its exit event follows. */
  stopRun(id: string): Promise<void>;
  /** Stops the runs of a closed main tab, and its share of the watch. */
  stopTab(tabId: string): Promise<void>;
  /** Events of the boards. Returns the function that stops listening. */
  onEvent(listener: (event: BoardsEvent) => void): () => void;
}
