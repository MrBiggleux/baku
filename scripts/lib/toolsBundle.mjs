// Offline bundle of the tools downloaded on first use (ADR 0003): a zip of the original
// archives, named `<name>-<version>-<platform>.<ext>`, that Baku imports with the same checks
// as a download (`baku_core::tools::ToolStore::import_bundle`). Pure functions, tested.
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';

/** 1980-01-01 00:00, the earliest DOS date (time in the low half). */
const DOS_DATE = 0x00210000;

const EXTENSIONS = {
  zip: 'zip',
  nupkg: 'nupkg',
  'tar-gz': 'tar.gz',
  'tar-bz2': 'tar.bz2',
  'tar-xz': 'tar.xz',
};

/**
 * Key of the archive of a platform in the manifest: the platform's own, else `any` (npm
 * packages, one archive for every platform, as `ToolSpec::package_for` in tools.rs); `null`.
 */
export function packageKey(tool, platform) {
  if (tool.platforms[platform]) return platform;
  return tool.platforms.any ? 'any' : null;
}

/** Name of an archive in a bundle (same as `bundle_file_name` in tools.rs). */
export function bundleFileName(tool, platform) {
  const pkg = tool.platforms[platform];
  return `${tool.name}-${tool.version}-${platform}.${EXTENSIONS[pkg.archive]}`;
}

/** Name of an npm dependency's tarball in a bundle (same as `dependency_file_name` in tools.rs). */
export function dependencyFileName(dependency) {
  return `npm-${dependency.name.replace(/^@/, '').replace('/', '-')}-${dependency.version}.tgz`;
}

/** Throws when a downloaded dependency is not the one pinned in the manifest. */
export function checkDependency(dependency, data) {
  const digest = sha256(data);
  if (data.length !== dependency.size || digest !== dependency.sha256.toLowerCase())
    throw new Error(
      `${dependency.name}: ${data.length} bytes, SHA-256 ${digest} (expected ${dependency.size} bytes, ${dependency.sha256})`,
    );
}

/** Lowercase hexadecimal SHA-256 of a buffer. */
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Throws when a downloaded archive is not the one pinned in the manifest. */
export function checkArchive(tool, platform, data) {
  const pkg = tool.platforms[platform];
  const digest = sha256(data);
  if (data.length !== pkg.size || digest !== pkg.sha256.toLowerCase())
    throw new Error(
      `${tool.name} ${platform}: ${data.length} bytes, SHA-256 ${digest} (expected ${pkg.size} bytes, ${pkg.sha256})`,
    );
}

/**
 * A zip of `files` ([{ name, data }]) without compression (the archives are compressed
 * already): local headers, data, central directory. Limited to 4 GB (no ZIP64).
 */
export function storedZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(DOS_DATE, 10); // time and date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBytes, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4); // made by
    entry.writeUInt16LE(20, 6); // version needed
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(0, 10);
    entry.writeUInt32LE(DOS_DATE, 12);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
