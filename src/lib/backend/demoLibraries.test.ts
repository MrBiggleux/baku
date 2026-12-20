import { afterEach, describe, expect, it } from 'vitest';
import { demoContent } from './demoFs';
import { demoLibraries, resetDemoLibraries } from './demoLibraries';
import { demoProcess } from './demoProcess';

const ROOT = '/demo/WeatherStation';

/** Resolves when the simulated process `id` exits. */
const exited = (id: string) =>
  new Promise<void>((resolve) => {
    const stop = demoProcess.listen((event) => {
      if (event.id === id && 'exit' in event) {
        stop();
        resolve();
      }
    });
  });

describe('demo Library manager', () => {
  afterEach(resetDemoLibraries);

  it('lists the installed libraries, with those of the AVR core for an AVR board', async () => {
    const mine = await demoLibraries.libraries(null);
    expect(mine.map((l) => l.name)).toEqual(['LiquidCrystal', 'Servo']);
    expect(mine[1]).toMatchObject({ installedVersion: '1.2.1', latestVersion: '1.2.2' });
    expect(mine[0].latestVersion).toBeUndefined();
    expect(mine[0].providesIncludes).toEqual(['LiquidCrystal.h']);
    const uno = await demoLibraries.libraries('arduino:avr:uno');
    expect(uno.map((l) => l.name)).toEqual(['EEPROM', 'LiquidCrystal', 'Servo', 'SPI', 'Wire']);
    expect(uno.find((l) => l.name === 'Wire')).toMatchObject({ location: 'platform' });
  });

  it('searches the index, installed libraries first', async () => {
    const found = await demoLibraries.librarySearch('lcd');
    expect(found.map((l) => l.name)).toEqual(['LiquidCrystal', 'LiquidCrystal I2C']);
    expect(found[1].installedVersion).toBeUndefined();
    expect(await demoLibraries.librarySearch('adafruit sensors')).toHaveLength(2);
  });

  it('installs and removes a library through a simulated task', async () => {
    const install = await demoLibraries.libraryRun('t1', 'install', 'ArduinoJson', null, ROOT);
    await exited(install);
    const [json] = await demoLibraries.librarySearch('ArduinoJson');
    expect(json).toMatchObject({ installedVersion: '7.2.1', location: 'user' });
    expect(json.examples).toHaveLength(2);
    const remove = await demoLibraries.libraryRun('t1', 'remove', 'ArduinoJson', null, ROOT);
    await exited(remove);
    const [removed] = await demoLibraries.librarySearch('ArduinoJson');
    expect(removed.installedVersion).toBeUndefined();
  }, 10_000);

  it('copies an example as a new sketch, renamed when the name is taken', async () => {
    const [lcd] = await demoLibraries.libraries(null);
    const hello = lcd.examples.find((p) => p.endsWith('/HelloWorld'))!;
    expect(await demoLibraries.exampleCopy(hello, ROOT)).toBe(`${ROOT}/HelloWorld`);
    expect(await demoLibraries.exampleCopy(hello, ROOT)).toBe(`${ROOT}/HelloWorld_2`);
    const text = await demoContent(ROOT, 'HelloWorld_2/HelloWorld_2.ino');
    expect(text).toContain('#include <LiquidCrystal.h>');
  });
});
