import { describe, expect, it } from 'vitest';
import type { ArduinoLibrary } from './backend';
import {
  addIncludes,
  exampleLabel,
  exampleName,
  headersOf,
  isRemovable,
  isUpdatable,
  withIncludes,
} from './libraries';

const library = (change: Partial<ArduinoLibrary>): ArduinoLibrary => ({
  name: 'LiquidCrystal',
  author: '',
  maintainer: '',
  sentence: '',
  paragraph: '',
  website: '',
  category: '',
  architectures: [],
  examples: [],
  providesIncludes: [],
  ...change,
});

describe('library manager', () => {
  it('knows the headers, updates and removals of a library', () => {
    expect(headersOf(library({ providesIncludes: ['LiquidCrystal.h'] }))).toEqual([
      'LiquidCrystal.h',
    ]);
    expect(headersOf(library({ name: 'Adafruit BME280 Library' }))).toEqual([
      'Adafruit_BME280_Library.h',
    ]);
    expect(isUpdatable(library({ installedVersion: '1.2.1', latestVersion: '1.2.2' }))).toBe(true);
    expect(isUpdatable(library({ latestVersion: '1.2.2' }))).toBe(false);
    expect(isRemovable(library({ installedVersion: '1.0', location: 'platform' }))).toBe(false);
    expect(isRemovable(library({ installedVersion: '1.0', location: 'user' }))).toBe(true);
    expect(isRemovable(library({}))).toBe(false);
  });

  it('labels the examples', () => {
    expect(exampleLabel('/home/me/Arduino/libraries/LiquidCrystal/examples/HelloWorld')).toBe(
      'HelloWorld',
    );
    expect(exampleLabel('C:\\Arduino\\libraries\\X\\examples\\Advanced\\Plotter\\')).toBe(
      'Advanced/Plotter',
    );
    expect(exampleLabel('/somewhere/Blink')).toBe('Blink');
    expect(exampleName('C:\\a\\examples\\Advanced\\Plotter')).toBe('Plotter');
  });

  it('adds the includes after the last one of the top block', () => {
    const source = '#include <Wire.h>\n#include "Sensors.h"\n\nvoid setup() {}\n';
    expect(addIncludes(source, ['LiquidCrystal.h'])).toEqual({
      line: 3,
      text: '#include <LiquidCrystal.h>\n',
    });
    expect(addIncludes(source, ['Wire.h', 'Sensors.h'])).toBeNull();
    expect(withIncludes(source, ['Servo.h', 'Servo.h'])).toBe(
      '#include <Wire.h>\n#include "Sensors.h"\n#include <Servo.h>\n\nvoid setup() {}\n',
    );
    // An include further down (inside the code) does not move the place.
    expect(addIncludes('#include <A.h>\nint x;\n#include <B.h>\n', ['C.h'])?.line).toBe(2);
    // Directives of the block (#define) are part of it.
    expect(addIncludes('#define LED 13\n#include <A.h>\nvoid f();\n', ['C.h'])?.line).toBe(3);
  });

  it('adds the first include after the comments that open the file', () => {
    const source = '/*\n  Blink\n*/\n// by me\nvoid setup() {}\n';
    expect(withIncludes(source, ['Servo.h'])).toBe(
      '/*\n  Blink\n*/\n// by me\n\n#include <Servo.h>\n\nvoid setup() {}\n',
    );
    expect(withIncludes('void setup() {}\n', ['Servo.h'])).toBe(
      '#include <Servo.h>\n\nvoid setup() {}\n',
    );
    expect(withIncludes('', ['Servo.h'])).toBe('#include <Servo.h>\n');
    expect(withIncludes('// a\r\nvoid f();\r\n', ['A.h'])).toBe(
      '// a\r\n\r\n#include <A.h>\r\n\r\nvoid f();\r\n',
    );
  });
});
