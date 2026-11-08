import { describe, expect, it } from 'vitest';
import { guessTool } from './guess';

describe('guessTool', () => {
  it('sends a selection to the tool it belongs in', () => {
    expect(guessTool(' {"a": 1}')).toBe('json');
    expect(guessTool('[1,2]')).toBe('json');
    expect(guessTool('<configuration/>')).toBe('xml');
    expect(guessTool('Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig')).toBe('jwt');
    expect(guessTool('{0F8FAD5B-D9CB-469F-A165-70867728950E}')).toBe('guid');
    expect(guessTool('#1e90ff')).toBe('color');
    expect(guessTool('#FF1E90FF')).toBe('color');
    expect(guessTool('rgb(1 2 3)')).toBe('color');
    expect(guessTool('0xFF')).toBe('bases');
    expect(guessTool('1704164645')).toBe('time');
    expect(guessTool('638397614450000000')).toBe('time');
    expect(guessTool('2024-01-02T03:04:05Z')).toBe('time');
    expect(guessTool('42')).toBe('bases');
    expect(guessTool('SGVsbG8gd29ybGQ=')).toBe('encode');
    expect(guessTool('a%20b')).toBe('encode');
  });
});
