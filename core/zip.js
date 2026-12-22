// Minimal ZIP writer and tar.gz reader (no dependencies): `rig-forge feedback` packs a report, and
// tools/make-portable.mjs builds per-OS zips on any OS. Entries carry Unix modes, so a node binary or a .command
// launcher stays executable when macOS Archive Utility or `unzip` on Linux opens the zip built on Windows.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = zlib.crc32 || ((buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; });

function dosTime(d = new Date()) {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

// entries: [{name: 'a/b.txt', data: Buffer|string | file: path, mode?: 0o644|0o755}] ; directories are implied
export function zipBuffers(entries) {
  const parts = [];
  zipTo((b) => parts.push(b), entries);
  return Buffer.concat(parts);
}
// the same, written straight to a file one entry at a time (a portable package holds a ~100 MB node binary)
export function writeZip(outFile, entries) {
  const fd = fs.openSync(outFile, 'w');
  try { zipTo((b) => fs.writeSync(fd, b), entries); } finally { fs.closeSync(fd); }
  return fs.statSync(outFile).size;
}
function zipTo(write, entries) {
  const central = [];
  let offset = 0;
  const { time, date } = dosTime();
  for (const e of entries) {
    const name = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
    const raw = e.file ? fs.readFileSync(e.file) : Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const def = zlib.deflateRawSync(raw, { level: 9 });
    const stored = def.length >= raw.length;
    const body = stored ? raw : def, crc = crc32(raw) >>> 0, method = stored ? 0 : 8;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    write(lh); write(name); write(body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE((3 << 8) | 20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10); ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE((((e.mode ?? 0o644) | 0o100000) << 16) >>> 0, 38); // S_IFREG | mode, Unix "made by"
    ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + body.length;
    if (offset > 0xffffffff) throw new Error('zip over 4 GB (no zip64 here)');
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  if (entries.length > 0xffff) throw new Error('zip over 65535 files (no zip64 here)');
  write(cd); write(end);
}

// every file under dir (recursive) as zip entries under prefix; modes from the disk, or from modeFor(relPath)
export function dirEntries(dir, prefix = '', modeFor = null) {
  const out = [];
  const walk = (d, rel) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name), r = rel ? `${rel}/${f.name}` : f.name;
      if (f.isDirectory()) walk(p, r);
      else if (f.isFile()) {
        const m = modeFor?.(r) ?? (process.platform === 'win32' ? 0o644 : fs.statSync(p).mode & 0o777);
        out.push({ name: prefix ? `${prefix}/${r}` : r, file: p, mode: m });
      }
    }
  };
  walk(dir, '');
  return out;
}

// read a .tar.gz into [{name, data, mode}] (files only): enough for Node's release tarballs
export function untgz(buf) {
  const tar = zlib.gunzipSync(buf), files = [];
  let i = 0, longName = null;
  while (i + 512 <= tar.length) {
    const h = tar.subarray(i, i + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    let name = str(0, 100); const prefix = str(345, 500);
    if (prefix) name = `${prefix}/${name}`;
    const size = parseInt(str(124, 136).trim() || '0', 8), mode = parseInt(str(100, 108).trim() || '644', 8), type = String.fromCharCode(h[156] || 48);
    const data = tar.subarray(i + 512, i + 512 + size);
    if (type === 'L') longName = data.toString('utf8').replace(/\0.*$/s, '');
    else if (type === 'x') { const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8')); if (m) longName = m[1]; } // pax long path
    else {
      if (longName) { name = longName; longName = null; }
      if (type === '0' || type === '\0') files.push({ name, data: Buffer.from(data), mode: mode & 0o777 });
    }
    i += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
