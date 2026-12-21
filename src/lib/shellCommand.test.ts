import { describe, expect, it } from 'vitest';
import { commandLine } from './shellCommand';

describe('commandLine', () => {
  const program = 'C:\\Tools\\arduino-cli.exe';
  const args = ['debug', '-b', 'arduino:samd:mkr1000', "C:\\Users\\Ana\\Sketch's blink"];

  it('quotes every word for the POSIX shells', () => {
    expect(commandLine('bash', '/opt/arduino-cli', ['debug', "/w/it's here"])).toBe(
      `'/opt/arduino-cli' 'debug' '/w/it'\\''s here'`,
    );
  });

  it('calls the quoted program with & in PowerShell', () => {
    expect(commandLine('pwsh', program, args)).toBe(
      `& 'C:\\Tools\\arduino-cli.exe' 'debug' '-b' 'arduino:samd:mkr1000' 'C:\\Users\\Ana\\Sketch''s blink'`,
    );
  });

  it('only uses double quotes in cmd', () => {
    expect(commandLine('cmd', program, ['debug', 'a "b"'])).toBe(
      `"C:\\Tools\\arduino-cli.exe" "debug" "a ""b"""`,
    );
  });

  it('escapes backslashes and quotes for fish', () => {
    expect(commandLine('fish', '/opt/cli', ["it's", 'a\\b'])).toBe(`'/opt/cli' 'it\\'s' 'a\\\\b'`);
  });
});
