#!/usr/bin/env node
// Files of a release, in release.yml:
//   node scripts/release-assets.mjs collect <folder>   copies the installers of this version there
//   node scripts/release-assets.mjs sign <folder>      writes the `.sig` of each one, and checks it
//                                                      with the public key that Baku carries
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { estInstallateur, porteLaVersion } from './lib/publication.mjs';
import { checkUpdateKey, signedBy } from './lib/releaseEnv.mjs';

const [command, folder] = process.argv.slice(2);

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

function collect() {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  mkdirSync(folder, { recursive: true });
  const files = readdirSync('target', { recursive: true })
    .map(String)
    .filter((file) => /(^|[\\/])release[\\/]bundle[\\/]/.test(file))
    .filter((file) => estInstallateur(path.basename(file)))
    .filter((file) => porteLaVersion(path.basename(file), version));
  if (!files.length) fail(`No installer of version ${version} in target/.`);
  for (const file of files) {
    copyFileSync(path.join('target', file), path.join(folder, path.basename(file)));
    console.log(`✔ ${path.basename(file)}`);
  }
}

function sign() {
  const problems = checkUpdateKey(process.env).filter((l) => l.level === 'error');
  if (problems.length) fail(problems.map((l) => l.text).join('\n✖ '));
  const files = readdirSync(folder).filter(estInstallateur);
  // One installer per system at least: a release missing a system would never reach its users.
  for (const [system, extension] of [
    ['Windows', '-setup.exe'],
    ['Linux', '.AppImage'],
    ['macOS', '.dmg'],
  ])
    if (!files.some((file) => file.endsWith(extension))) fail(`No ${system} installer.`);
  // The script of the CLI rather than `npx`: no shell between the file name and the signer.
  const cli = path.resolve('node_modules/@tauri-apps/cli/tauri.js');
  for (const file of files) {
    const full = path.join(folder, file);
    spawnSync(process.execPath, [cli, 'signer', 'sign', full], { stdio: 'ignore' });
    if (!existsSync(`${full}.sig`)) fail(`${file}: wrong private key or wrong password.`);
    const signature = readFileSync(`${full}.sig`, 'utf8');
    if (!signedBy(process.env.BAKU_UPDATE_PUBKEY, signature, readFileSync(full)))
      fail(`${file}: BAKU_UPDATE_PUBKEY is not the public key of TAURI_SIGNING_PRIVATE_KEY.`);
    console.log(`✔ ${file}.sig`);
  }
}

if (!folder || !['collect', 'sign'].includes(command))
  fail('Usage: node scripts/release-assets.mjs collect|sign <folder>');
if (command === 'collect') collect();
else sign();
