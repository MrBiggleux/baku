// Pure helpers of the boards store (ADR 0019): the active sketch, its board and its port.
import { describe, expect, it } from 'vitest';
import type { BoardPort, Sketch } from '../lib/boards/backend';
import { activeSketch, fqbnOf, platformOf, portOf, sketchBaud, type BoardsChoice } from './boards';

const sketch = (dir: string, defaults: Sketch['defaults'] = {}): Sketch => ({
  dir,
  name: dir.split('/').pop() || 'Root',
  main: `${dir ? `${dir}/` : ''}Blink.ino`,
  hasProjectFile: !!Object.keys(defaults).length,
  defaults,
});

const port = (address: string, fqbn?: string): BoardPort => ({
  address,
  label: address,
  protocol: 'serial',
  boards: fqbn ? [{ name: fqbn, fqbn }] : [],
});

const state = (sketches: Sketch[]) => ({
  sketches,
  listed: true,
  status: null,
  installing: null,
  boards: [],
  ports: [],
  running: null,
  result: null,
  watchStopped: false,
  cores: [],
  coresLoading: false,
  coreBusy: null,
});

const choice = (partial: Partial<BoardsChoice> = {}): BoardsChoice => ({
  sketch: null,
  fqbn: {},
  port: {},
  ...partial,
});

describe('boards store helpers', () => {
  it('takes the chosen sketch, else the root one, else the first', () => {
    const sketches = [sketch('examples/Fade'), sketch(''), sketch('Blink')];
    expect(activeSketch(state(sketches), choice())?.dir).toBe('');
    expect(activeSketch(state(sketches), choice({ sketch: 'Blink' }))?.dir).toBe('Blink');
    expect(activeSketch(state(sketches), choice({ sketch: 'gone' }))?.dir).toBe('');
    expect(activeSketch(state([sketch('a'), sketch('b')]), choice())?.dir).toBe('a');
    expect(activeSketch(state([]), choice())).toBeNull();
  });

  it('prefers the sketch.yaml board, then the last choice for the sketch', () => {
    const yaml = sketch('Blink', { fqbn: 'arduino:avr:uno' });
    expect(fqbnOf(yaml, choice({ fqbn: { Blink: 'esp32:esp32:esp32' } }))).toBe('arduino:avr:uno');
    expect(fqbnOf(sketch('Blink'), choice({ fqbn: { Blink: 'esp32:esp32:esp32' } }))).toBe(
      'esp32:esp32:esp32',
    );
    expect(fqbnOf(sketch('Blink'), choice())).toBeNull();
    expect(platformOf('arduino:avr:uno')).toBe('arduino:avr');
    expect(platformOf('esp32:esp32:esp32c3:CDCOnBoot=cdc')).toBe('esp32:esp32');
  });

  it('picks the port: the chosen one while plugged, else the one with the board', () => {
    const ports = [
      port('/dev/ttyS0'),
      port('/dev/ttyUSB0'),
      port('/dev/ttyACM0', 'arduino:avr:uno'),
    ];
    const blink = sketch('Blink', { port: '/dev/ttyUSB0' });
    expect(portOf(blink, choice(), ports, 'arduino:avr:uno')?.address).toBe('/dev/ttyUSB0');
    // Unplugged: the board's port.
    expect(
      portOf(sketch('Blink', { port: 'COM9' }), choice(), ports, 'arduino:avr:uno')?.address,
    ).toBe('/dev/ttyACM0');
    // Another board: any port with a board, else nothing.
    expect(portOf(sketch('Blink'), choice(), ports, 'esp32:esp32:esp32')?.address).toBe(
      '/dev/ttyACM0',
    );
    expect(portOf(sketch('Blink'), choice(), [port('/dev/ttyS0')], null)).toBeNull();
    expect(
      portOf(sketch('Blink'), choice({ port: { Blink: '/dev/ttyS0' } }), ports, null)?.address,
    ).toBe('/dev/ttyS0');
  });
});

describe('sketchBaud', () => {
  it('reads the speed of the first Serial.begin', () => {
    expect(sketchBaud('void setup() {\n  Serial.begin(115200);\n  Serial1.begin(9600);\n}')).toBe(
      115200,
    );
    expect(sketchBaud('SerialUSB . begin ( 57600 );')).toBe(57600);
    expect(sketchBaud('// no serial here')).toBeUndefined();
    expect(sketchBaud('Serial.begin(BAUD);')).toBeUndefined();
  });
});
