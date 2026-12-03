// Packs dist/ into release/crossos-viewer-<version>.zip for the Chrome Web Store upload
// (manifest.json at the top level). Plain Node, so it works on Windows without a zip tool.
// Usage: npm run release   (builds with --release first)
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const { version } = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
const out = path.join(root, 'release', `crossos-viewer-${version}.zip`);

async function files(dir, prefix = '') {
  const list = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix + entry.name;
    if (entry.isDirectory()) list.push(...(await files(path.join(dir, entry.name), `${rel}/`)));
    else list.push(rel);
  }
  return list;
}

// Minimal ZIP writer (deflate, no zip64): enough for an extension package.
const locals = [];
const central = [];
let offset = 0;
const dosTime = 0x0000; // 00:00:00
const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1; // fixed date: reproducible packages
for (const rel of await files(dist)) {
  const data = await readFile(path.join(dist, rel));
  const deflated = zlib.deflateRawSync(data, { level: 9 });
  const name = Buffer.from(rel, 'utf8');
  const crc = zlib.crc32(data);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4); // version needed
  header.writeUInt16LE(0x0800, 6); // UTF-8 names
  header.writeUInt16LE(8, 8); // deflate
  header.writeUInt16LE(dosTime, 10);
  header.writeUInt16LE(dosDate, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(deflated.length, 18);
  header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(0, 28);
  locals.push(header, name, deflated);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(20, 4); // made by
  entry.writeUInt16LE(20, 6); // version needed
  entry.writeUInt16LE(0x0800, 8);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt16LE(dosTime, 12);
  entry.writeUInt16LE(dosDate, 14);
  entry.writeUInt32LE(crc, 16);
  entry.writeUInt32LE(deflated.length, 20);
  entry.writeUInt32LE(data.length, 24);
  entry.writeUInt16LE(name.length, 28);
  entry.writeUInt32LE(offset, 42);
  central.push(entry, name);
  offset += header.length + name.length + deflated.length;
}
const centralSize = central.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(central.length / 2, 8);
end.writeUInt16LE(central.length / 2, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, Buffer.concat([...locals, ...central, end]));
console.log(`Packed ${central.length / 2} files → ${path.relative(root, out)} (${((await stat(out)).size / 1024).toFixed(0)} KB). Upload this file in the Chrome Web Store dashboard.`);
