import { describe, expect, it } from 'vitest';
import { demoArduinoForTests, formatArduino } from './demoArduino';

const { completion, diagnostics, symbols, signatureHelp } = demoArduinoForTests;

const SKETCH = `#include <LiquidCrystal.h>
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
unsigned long last = 0;

void setup() {
  Serial.begin(115200);
}

void loop() {
  float unused = 1.5;
  Serial.prinln("x");
}
`;

describe('demo Arduino language server', () => {
  it('completes the members of Serial and the Arduino API', () => {
    const at = SKETCH.indexOf('Serial.begin') + 'Serial.'.length;
    const labels = completion(SKETCH, at).items.map((i) => i.filterText);
    expect(labels).toContain('println');
    expect(labels).not.toContain('pinMode');
    const globals = completion('void f() {\n  pin', 'void f() {\n  pin'.length).items;
    expect(globals.map((i) => i.filterText)).toEqual(['pinMode']);
  });

  it('reports clangd diagnostics', () => {
    const messages = diagnostics(SKETCH).map((d) => (d as { message: string }).message);
    expect(messages).toEqual([
      "No member named 'prinln' in 'HardwareSerial'",
      "Unused variable 'unused'",
    ]);
  });

  it('lists the symbols and the signatures', () => {
    const names = symbols(SKETCH).map((s) => (s as { name: string }).name);
    expect(names).toEqual(['lcd', 'last', 'setup', 'loop']);
    const at = SKETCH.indexOf('115200');
    const help = signatureHelp(SKETCH, at);
    expect(help?.signatures[0].label).toBe('begin(unsigned long baud) -> void');
  });

  it('formats with the Arduino style', () => {
    expect(formatArduino('void f() {\nif (a) {\nb();   \n}\n}')).toBe(
      'void f() {\n  if (a) {\n    b();\n  }\n}',
    );
    expect(formatArduino('class A {\npublic:\nint x;\n};')).toBe(
      'class A {\n public:\n  int x;\n};',
    );
  });
});
