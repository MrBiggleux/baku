#!/usr/bin/env node
// Checks, before `npm run publication` (a release built here rather than by release.yml), that this
// machine can build and sign it: tools, state of the repository, update key pair, and on macOS the
// certificate and the notarisation credentials (docs/SIGNATURE.md). Shows no value: only names of
// variables and what is wrong.
//
//   npm run release:check                  (asks Apple whether the credentials are accepted)
//   npm run release:check -- --offline     (without asking Apple)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkApple, checkUpdateKey, notarisation, signedBy } from './lib/releaseEnv.mjs';

const { env, platform } = process;
const windows = platform === 'win32';
const report = [];
const add = (level, text) => report.push({ level, text });

/** Output of a program; `null` when it is missing or fails. */
function run(program, args) {
  const result = spawnSync(program, args, { encoding: 'utf8', timeout: 60_000 });
  return result.status === 0 ? result.stdout.trim() : null;
}

// Tools.
if (run('dotnet', ['--list-sdks'])) add('ok', '.NET SDK found.');
else add('error', '.NET SDK not found (https://dot.net).');
if (run('cargo', ['--version'])) add('ok', 'Rust found.');
else add('error', 'Rust not found (https://rustup.rs).');
if (run('gh', ['auth', 'status'])) add('ok', 'GitHub CLI signed in.');
else add('warn', 'GitHub CLI missing or signed out: `--release` will not work (gh auth login).');

// The published commit is the one that is built.
if (run('git', ['status', '--porcelain'])) add('warn', 'The working tree has uncommitted changes.');
if (!run('git', ['branch', '-r', '--contains', 'HEAD']))
  add('error', 'The current commit is not on GitHub: push it first.');
if (/^[-+]/m.test(run('git', ['submodule', 'status']) ?? ''))
  add('error', 'vendor/bestiaire is not at the pinned commit: git submodule update --init');

// Update key: a real signature, checked with the public key that Baku will carry.
const key = checkUpdateKey(env);
report.push(...key);
if (!key.some((l) => l.level === 'error')) {
  const folder = mkdtempSync(path.join(tmpdir(), 'baku-release-'));
  try {
    const file = path.join(folder, 'sample.txt');
    writeFileSync(file, 'baku');
    // The script of the CLI rather than `npx`: no shell, on Windows too.
    const cli = path.resolve('node_modules/@tauri-apps/cli/tauri.js');
    spawnSync(process.execPath, [cli, 'signer', 'sign', file], { stdio: 'ignore' });
    const signature = `${file}.sig`;
    if (!existsSync(signature))
      add('error', 'Signing failed: wrong private key or wrong password.');
    else if (
      !signedBy(env.BAKU_UPDATE_PUBKEY, readFileSync(signature, 'utf8'), Buffer.from('baku'))
    )
      add('error', 'BAKU_UPDATE_PUBKEY and TAURI_SIGNING_PRIVATE_KEY are not the same pair.');
    else add('ok', 'The two update keys are a pair and the password is right.');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (platform === 'darwin') {
  const apple = checkApple(env, {
    identities: run('security', ['find-identity', '-v', '-p', 'codesigning']) ?? '',
    keyFile: existsSync(env.APPLE_API_KEY_PATH ?? ''),
  });
  report.push(...apple);
  const mode = notarisation(env);
  if (!apple.some((l) => l.level === 'error') && !process.argv.includes('--offline')) {
    const credentials =
      mode === 'api-key'
        ? [
            '--key',
            env.APPLE_API_KEY_PATH,
            '--key-id',
            env.APPLE_API_KEY,
            '--issuer',
            env.APPLE_API_ISSUER,
          ]
        : [
            '--apple-id',
            env.APPLE_ID,
            '--password',
            env.APPLE_PASSWORD,
            '--team-id',
            env.APPLE_TEAM_ID,
          ];
    if (run('xcrun', ['notarytool', 'history', ...credentials]) === null)
      add('error', 'Apple refused the notarisation credentials (or could not be reached).');
    else add('ok', 'Apple accepts the notarisation credentials.');
  }
}
if (windows && !existsSync('src-tauri/tauri.windows.conf.json'))
  add('warn', 'No Authenticode certificate configured: SmartScreen will warn (docs/SIGNATURE.md).');

const mark = { ok: '✔', warn: '⚠', error: '✖' };
for (const { level, text } of report) console.log(`${mark[level]} ${text}`);
const errors = report.filter((l) => l.level === 'error').length;
console.log(errors ? `\n${errors} problem(s) to fix before publishing.` : '\nReady to publish.');
process.exit(errors ? 1 : 0);
