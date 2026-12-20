import { describe, expect, it } from 'vitest';
import {
  encodeSend,
  fromBase64,
  LineBuffer,
  MAX_LINE_BYTES,
  parseHex,
  parsePlotLine,
  printable,
  toHex,
} from './lines';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('LineBuffer', () => {
  it('cuts lines at \\n and keeps the open one updated', () => {
    const buffer = new LineBuffer();
    const done = buffer.push(bytes('temperature:21.5\r\nhum'), 1000);
    expect(done.map((l) => l.text)).toEqual(['temperature:21.5']);
    expect(buffer.lines.map((l) => l.text)).toEqual(['temperature:21.5', 'hum']);
    buffer.push(bytes('idity:48\n'), 1100);
    expect(buffer.lines.map((l) => l.text)).toEqual(['temperature:21.5', 'humidity:48']);
    // The open line keeps the time of its first byte.
    expect(buffer.lines[1].at).toBe(1000);
    expect(buffer.lines[0].bytes.at(-1)).toBe(0x0a);
  });

  it('never cuts a UTF-8 sequence between two reads', () => {
    const buffer = new LineBuffer();
    const all = bytes('Température 21°C\n');
    buffer.push(all.subarray(0, 4), 1);
    buffer.push(all.subarray(4), 2);
    expect(buffer.lines.map((l) => l.text)).toEqual(['Température 21°C']);
  });

  it('collects plot samples and their labels', () => {
    const buffer = new LineBuffer();
    buffer.push(bytes('boot\nt:1,h:2\nt:3,h:4,p:5\n'), 1);
    expect(buffer.labels).toEqual(['t', 'h', 'p']);
    expect(buffer.samples.map((s) => s.values)).toEqual([
      { t: 1, h: 2 },
      { t: 3, h: 4, p: 5 },
    ]);
  });

  it('cuts a line without an end and drops the oldest lines', () => {
    const buffer = new LineBuffer();
    buffer.push(new Uint8Array(MAX_LINE_BYTES + 10).fill(0x41), 1);
    expect(buffer.lines.map((l) => l.bytes.length)).toEqual([MAX_LINE_BYTES, 10]);
  });

  it('shows a sent line before the open received line', () => {
    const buffer = new LineBuffer();
    buffer.push(bytes('ready\npartial'), 1);
    buffer.pushSent('status', 2);
    buffer.push(bytes(' end\n'), 3);
    expect(buffer.lines.map((l) => [l.text, !!l.sent])).toEqual([
      ['ready', false],
      ['status', true],
      ['partial end', false],
    ]);
  });

  it('clears and flushes', () => {
    const buffer = new LineBuffer();
    buffer.push(bytes('a\nb'), 1);
    buffer.flush();
    buffer.push(bytes('c\n'), 2);
    expect(buffer.lines.map((l) => l.text)).toEqual(['a', 'b', 'c']);
    const version = buffer.version;
    buffer.clear();
    expect(buffer.lines).toEqual([]);
    expect(buffer.version).toBeGreaterThan(version);
  });
});

describe('parsePlotLine', () => {
  it('reads the Arduino formats', () => {
    expect(parsePlotLine('temperature:21.5,humidity:48')).toEqual({
      temperature: 21.5,
      humidity: 48,
    });
    expect(parsePlotLine('12\t-3.5 1e3')).toEqual({ 1: 12, 2: -3.5, 3: 1000 });
    expect(parsePlotLine('rssi:-61 heap:182000')).toEqual({ rssi: -61, heap: 182000 });
  });

  it('ignores messages', () => {
    expect(parsePlotLine('Weather station ready')).toBeNull();
    expect(parsePlotLine('{"level":"info"}')).toBeNull();
    expect(parsePlotLine('')).toBeNull();
    expect(parsePlotLine('t:abc')).toBeNull();
  });
});

describe('bytes', () => {
  it('formats and parses hex', () => {
    expect(toHex(bytes('Hi\r\n'))).toBe('48 69 0D 0A');
    expect(printable(bytes('Hi\r\n'))).toBe('Hi..');
    expect(parseHex('0D 0a, 0x41')).toEqual([13, 10, 65]);
    expect(parseHex('zz')).toBeNull();
    expect(parseHex('48656C')).toEqual([0x48, 0x65, 0x6c]);
    expect(parseHex('486')).toBeNull();
    expect(parseHex('  ')).toBeNull();
  });

  it('encodes a line with its ending and decodes base64', () => {
    expect(encodeSend('ok', 'crlf')).toEqual([111, 107, 13, 10]);
    expect(encodeSend('ok', 'none')).toEqual([111, 107]);
    expect(Array.from(fromBase64('AP9B'))).toEqual([0, 255, 65]);
  });
});
