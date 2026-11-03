import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  bundleFileName,
  checkArchive,
  checkDependency,
  dependencyFileName,
  packageKey,
  sha256,
  storedZip,
} from './toolsBundle.mjs';

const manifest = JSON.parse(
  readFileSync(new URL('../../src-tauri/tools.json', import.meta.url), 'utf8'),
);

describe('tools bundle', () => {
  it('names the archives as Baku looks for them', () => {
    const roslyn = manifest.tools.find((t) => t.name === 'roslyn');
    expect(bundleFileName(roslyn, 'win-x64')).toBe(`roslyn-${roslyn.version}-win-x64.nupkg`);
    // npm packages: one archive for every platform.
    const server = manifest.tools.find((t) => t.name === 'typescript-language-server');
    expect(packageKey(server, 'win-x64')).toBe('any');
    expect(packageKey(roslyn, 'win-x64')).toBe('win-x64');
    expect(packageKey(roslyn, 'linux-riscv64')).toBeNull();
    expect(bundleFileName(server, 'any')).toBe(
      `typescript-language-server-${server.version}-any.tar.gz`,
    );
  });

  it('names and checks the npm dependencies of a tool', () => {
    const servers = manifest.tools.find((t) => t.name === 'vscode-langservers-extracted');
    const l10n = servers.dependencies.find((d) => d.name === '@vscode/l10n');
    expect(dependencyFileName(l10n)).toBe(`npm-vscode-l10n-${l10n.version}.tgz`);
    const data = Buffer.from('tarball');
    const dependency = { name: 'x', size: data.length, sha256: sha256(data) };
    expect(() => checkDependency(dependency, data)).not.toThrow();
    expect(() => checkDependency(dependency, Buffer.from('other!'))).toThrow(/SHA-256/);
  });

  it('checks size and digest', () => {
    const data = Buffer.from('archive');
    const tool = {
      name: 'demo',
      platforms: { 'linux-x64': { size: data.length, sha256: sha256(data) } },
    };
    expect(() => checkArchive(tool, 'linux-x64', data)).not.toThrow();
    expect(() => checkArchive(tool, 'linux-x64', Buffer.from('other!!'))).toThrow(/SHA-256/);
  });

  it('writes a valid stored zip', () => {
    const files = [
      { name: 'a.nupkg', data: Buffer.from('first') },
      { name: 'dir/b.tar.gz', data: Buffer.from('second file') },
    ];
    const zip = storedZip(files);
    // End of central directory: entry count and directory offset.
    const end = zip.length - 22;
    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    let at = zip.readUInt32LE(end + 16);
    for (const file of files) {
      expect(zip.readUInt32LE(at)).toBe(0x02014b50);
      const size = zip.readUInt32LE(at + 20);
      const nameLength = zip.readUInt16LE(at + 28);
      const local = zip.readUInt32LE(at + 42);
      expect(zip.toString('utf8', at + 46, at + 46 + nameLength)).toBe(file.name);
      expect(zip.readUInt32LE(local)).toBe(0x04034b50);
      const start = local + 30 + zip.readUInt16LE(local + 26);
      const data = zip.subarray(start, start + size);
      expect(data.equals(file.data)).toBe(true);
      expect(zip.readUInt32LE(at + 16)).toBe(crc32(data));
      at += 46 + nameLength;
    }
  });
});
