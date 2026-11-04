// Checks that the Bestiaire kit (git submodule `vendor/bestiaire`, ADR 0004) is checked out
// before running the UI: without it, imports of `@bestiaire/*` fail with "Cannot find module".
import { existsSync } from 'node:fs';

const marker = new URL('../vendor/bestiaire/packages/log-render/src/index.ts', import.meta.url);
if (!existsSync(marker)) {
  console.error(
    [
      'The Bestiaire kit is missing (git submodule vendor/bestiaire).',
      'Run once in the repository:',
      '  git submodule update --init',
      'and, so that `git pull` keeps it up to date:',
      '  git config submodule.recurse true',
    ].join('\n'),
  );
  process.exit(1);
}
