import { describe, expect, it } from 'vitest';
import { demoBackend } from './demo';

describe('demo backend', () => {
  it('returns copies, never its internal state', async () => {
    const a = await demoBackend.appInfo();
    a.version = 'changed';
    expect((await demoBackend.appInfo()).version).not.toBe('changed');
  });
});
