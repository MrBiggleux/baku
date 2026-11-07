// Inventory of the third-party libraries shipped in Baku, shown in Settings › About ›
// "Licences and components": the npm packages the UI bundles (the `dependencies` of
// package.json and theirs, read in node_modules) and the Rust crates the application links (the
// normal dependencies reachable from `src-tauri`, every platform, from `cargo metadata`). Build
// tools, dev dependencies and the kit's own path crates are left out. Written to
// src/lib/thirdParty.generated.json; run `npm run licenses` after a dependency change.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'src/lib/thirdParty.generated.json');

/** `git+https://github.com/x/y.git` → `https://github.com/x/y`. */
function repositoryUrl(value) {
  const url = typeof value === 'string' ? value : value?.url;
  if (!url) return undefined;
  const clean = url
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@/, 'https://')
    .replace(/\.git$/, '');
  if (/^github:/.test(clean)) return `https://github.com/${clean.slice(7)}`;
  if (/^[\w-]+\/[\w.-]+$/.test(clean)) return `https://github.com/${clean}`;
  return /^https?:\/\//.test(clean) ? clean : undefined;
}

/** The `license` field, else what the package's licence file says (MIT, ISC, BSD, Apache). */
function licenseOf(pkg, dir) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(' OR ');
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const text = file ? readFileSync(join(dir, file), 'utf8').slice(0, 400) : '';
  if (/MIT License/i.test(text)) return 'MIT';
  if (/ISC License/i.test(text)) return 'ISC';
  if (/Apache License,?\s+Version 2\.0/i.test(text)) return 'Apache-2.0';
  if (/BSD/i.test(text)) return 'BSD';
  return 'UNKNOWN';
}

/** Dependencies replaced at build time, never shipped (vite.config.ts aliases: Mermaid's ELK). */
const NOT_SHIPPED = new Set(['elkjs']);

/** Production packages: package.json's dependencies, then theirs (nearest node_modules first). */
function npmPackages() {
  const found = new Map();
  const visit = (name, from) => {
    if (NOT_SHIPPED.has(name)) return;
    let dir = from;
    for (;;) {
      const candidate = join(dir, 'node_modules', name, 'package.json');
      if (existsSync(candidate)) {
        const pkg = JSON.parse(readFileSync(candidate, 'utf8'));
        const key = `${pkg.name}@${pkg.version}`;
        if (found.has(key)) return;
        found.set(key, {
          name: pkg.name,
          version: pkg.version,
          license: licenseOf(pkg, dirname(candidate)),
          url: repositoryUrl(pkg.repository) ?? pkg.homepage,
        });
        const base = dirname(candidate);
        for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies }))
          visit(dep, base);
        return;
      }
      if (dir === root) return;
      dir = dirname(dir);
    }
  };
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  for (const name of Object.keys(manifest.dependencies ?? {})) visit(name, root);
  return [...found.values()];
}

/** Crates linked into the application: normal dependencies reachable from src-tauri. */
function cargoCrates() {
  const metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--format-version', '1', '--locked'], {
      cwd: root,
      maxBuffer: 256 * 1024 * 1024,
      encoding: 'utf8',
    }),
  );
  const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
  const packages = new Map(metadata.packages.map((p) => [p.id, p]));
  const app = metadata.packages.find((p) => p.manifest_path.includes('src-tauri'));
  const seen = new Set();
  const stack = [app.id];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? [])
      if (dep.dep_kinds.some((k) => k.kind === null)) stack.push(dep.pkg);
  }
  return [...seen]
    .map((id) => packages.get(id))
    .filter((p) => p && p.source) // path crates (Baku's own, the kit's) are Baku's code
    .map((p) => ({
      name: p.name,
      version: p.version,
      license:
        p.license ?? (p.license_file ? `see ${p.license_file.split(/[\\/]/).pop()}` : 'UNKNOWN'),
      url: p.repository ?? p.homepage ?? `https://crates.io/crates/${p.name}`,
    }));
}

const byName = (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version);
const inventory = {
  npm: npmPackages().sort(byName),
  cargo: cargoCrates().sort(byName),
};
writeFileSync(out, `${JSON.stringify(inventory, null, 1)}\n`);
console.log(`third-party: ${inventory.npm.length} npm packages, ${inventory.cargo.length} crates`);
