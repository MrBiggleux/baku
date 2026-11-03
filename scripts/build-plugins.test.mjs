// The committed bundles of the built-in connector plugins match their sources (issue #56): a
// change of `src/plugins/builtin/` needs `npm run plugins:build`.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { BUILTIN_PLUGINS, bundle, bundlePath } from './build-plugins.mjs';

describe('built-in plugin bundles', () => {
  for (const name of BUILTIN_PLUGINS)
    it(`${name}: one module without imports, up to date`, async () => {
      const code = await bundle(name);
      expect(code).not.toMatch(/^import /m);
      expect(code).toContain('definePlugin');
      const committed = await readFile(bundlePath(name), 'utf8');
      expect(committed === code, `${bundlePath(name)}: npm run plugins:build`).toBe(true);
    }, 30_000);
});
