import { describe, expect, it } from 'vitest';
import { satisfies } from './semver';

describe('npm version ranges', () => {
  it('reads the usual ranges', () => {
    expect(satisfies('4.17.20', '<4.17.21')).toBe(true);
    expect(satisfies('4.17.21', '<4.17.21')).toBe(false);
    expect(satisfies('1.5.0', '>=1.0.0 <2.0.0')).toBe(true);
    expect(satisfies('1.5.0', '>= 1.0.0 < 1.5.0')).toBe(false);
    expect(satisfies('18.3.1', '^18.2.0')).toBe(true);
    expect(satisfies('19.0.0', '^18.2.0')).toBe(false);
    expect(satisfies('0.2.9', '^0.2.3')).toBe(true);
    expect(satisfies('0.3.0', '^0.2.3')).toBe(false);
    expect(satisfies('1.2.9', '~1.2.3')).toBe(true);
    expect(satisfies('1.3.0', '~1.2')).toBe(false);
    expect(satisfies('2.4.0', '2.x')).toBe(true);
    expect(satisfies('1.0.0', '1.2.3 - 2.0.0')).toBe(false);
    expect(satisfies('2.0.0', '1.2.3 - 2.0.0')).toBe(true);
    expect(satisfies('0.27.2', '>=0.8.1 <0.28.0 || >=1.0.0 <1.6.0')).toBe(true);
    expect(satisfies('1.7.0', '>=0.8.1 <0.28.0 || >=1.0.0 <1.6.0')).toBe(false);
    expect(satisfies('1.2.0-beta.2', '<1.2.0')).toBe(true);
    expect(satisfies('3.0.0', '*')).toBe(true);
    expect(satisfies('not-a-version', '*')).toBe(false);
  });
});
