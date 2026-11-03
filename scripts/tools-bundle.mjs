// Offline bundle of the language servers (ADR 0003), for machines without internet access:
// downloads the archives pinned in src-tauri/tools.json, checks their SHA-256 and writes them
// in one zip, imported in Baku with "Import language servers (offline bundle)".
//
//   npm run tools:bundle                                  # this platform
//   npm run tools:bundle -- --platform win-x64,osx-arm64  # others
//   npm run tools:bundle -- --from <folder> --out <zip>   # archives already downloaded
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  bundleFileName,
  checkArchive,
  checkDependency,
  dependencyFileName,
  packageKey,
  storedZip,
} from './lib/toolsBundle.mjs';

const RIDS = {
  'win32-x64': 'win-x64',
  'win32-arm64': 'win-arm64',
  'darwin-arm64': 'osx-arm64',
  'linux-x64': 'linux-x64',
  'linux-arm64': 'linux-arm64',
};

const { values } = parseArgs({
  options: {
    platform: { type: 'string', default: RIDS[`${process.platform}-${process.arch}`] },
    from: { type: 'string' },
    out: { type: 'string' },
  },
});
const platforms = values.platform.split(',').map((p) => p.trim());
const manifest = JSON.parse(
  readFileSync(new URL('../src-tauri/tools.json', import.meta.url), 'utf8'),
);

const files = [];

/** The archive `name` from `--from`, else downloaded from `url`. */
async function fetchArchive(name, url, size) {
  const local = values.from && join(values.from, name);
  if (local && existsSync(local)) return readFileSync(local);
  console.log(`Downloading ${name} (${(size / 1048576).toFixed(1)} MB)…`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
for (const tool of manifest.tools)
  for (const platform of platforms) {
    // The platform's own archive, or the one of every platform (npm packages: once).
    const key = packageKey(tool, platform);
    if (!key) {
      console.warn(`${tool.name}: no archive for ${platform}`);
      continue;
    }
    const pkg = tool.platforms[key];
    const name = bundleFileName(tool, key);
    if (files.some((f) => f.name === name)) continue;
    const data = await fetchArchive(name, pkg.url, pkg.size);
    checkArchive(tool, key, data);
    files.push({ name, data });
    // npm packages the tool loads (`dependencies`, issue #72).
    for (const dependency of tool.dependencies ?? []) {
      const depName = dependencyFileName(dependency);
      if (files.some((f) => f.name === depName)) continue;
      const depData = await fetchArchive(depName, dependency.url, dependency.size);
      checkDependency(dependency, depData);
      files.push({ name: depName, data: depData });
    }
  }
if (!files.length) throw new Error(`nothing to bundle for ${platforms.join(', ')}`);
const out = values.out ?? `baku-tools-${platforms.join('+')}.zip`;
writeFileSync(out, storedZip(files));
console.log(`${files.length} archive(s) checked, bundle written to ${out}`);
