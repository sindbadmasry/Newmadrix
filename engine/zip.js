// ملف zip بسيط (من غير ضغط — التسجيلات مضغوطة أصلًا) علشان تنزيل الكارت ملف واحد
import fs from 'node:fs';
import path from 'node:path';

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(buf, crc = 0) {
  crc = ~crc >>> 0;
  for (let i = 0; i < buf.length; i++) crc = CRC[(crc ^ buf[i]) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else if (e.isFile()) out.push({ abs: p, rel: path.relative(base, p).split(path.sep).join('/') });
  }
  return out;
}

async function fileCrc(file) {
  let c = 0;
  for await (const chunk of fs.createReadStream(file)) c = crc32(chunk, c);
  return c;
}

// بيضغط محتوى الفولدر dir (المسارات جوه الـ zip نسبية له) في outFile
export async function writeZip(dir, outFile) {
  const files = listFiles(dir);
  const out = fs.createWriteStream(outFile);
  const write = (b) => new Promise((res, rej) => out.write(b, (e) => (e ? rej(e) : res())));
  const central = [];
  let offset = 0;
  const dosTime = (() => {
    const d = new Date();
    return [((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff];
  })();
  for (const f of files) {
    const size = fs.statSync(f.abs).size;
    if (size >= 0xffffffff) throw new Error(`${f.rel} is too large for zip`);
    const crc = await fileCrc(f.abs), name = Buffer.from(f.rel, 'utf8');
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); // UTF-8 names
    h.writeUInt16LE(0, 8); h.writeUInt16LE(dosTime[0], 10); h.writeUInt16LE(dosTime[1], 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(size, 18); h.writeUInt32LE(size, 22);
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    await write(h); await write(name);
    for await (const chunk of fs.createReadStream(f.abs)) await write(chunk);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(0, 10); c.writeUInt16LE(dosTime[0], 12); c.writeUInt16LE(dosTime[1], 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(size, 20); c.writeUInt32LE(size, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + size;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  await write(cd); await write(end);
  await new Promise((res, rej) => { out.end(res); out.on('error', rej); });
  return { files: files.length, size: offset + cd.length + 22 };
}
