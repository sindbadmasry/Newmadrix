// تسجيل خرج DMX وتشغيله تاني (جوه البرنامج أو بالمشغّل المستقل player.js)
// الملف .amrec مضغوط gzip، وجواه سجلات: [نوع 1 بايت][طول 4 بايت][البيانات]
//   نوع 1 = هيدر JSON: { kind, version, fps, universes: [{ protocol, ip, universe, bpp, len }] }
//   نوع 2 = فريم: [الوقت بالملّي ثانية 4 بايت][بيانات كل اليونيفرسات ورا بعض بالترتيب]
// الهيدر بيتكرر لو الباتش اتغير أثناء التسجيل
import fs from 'node:fs';
import zlib from 'node:zlib';

const MAGIC = Buffer.from('AMREC1\n');

const metaOf = (universes) => universes.map((u) => ({ protocol: u.protocol, ip: u.ip || '', universe: u.universe | 0, bpp: u.bpp || 3, len: u.data.length }));
const record = (type, payload) => { const h = Buffer.alloc(5); h[0] = type; h.writeUInt32BE(payload.length, 1); return [h, payload]; };

export class RecWriter {
  constructor(file, { fps = 40 } = {}) {
    this.file = file; this.fps = fps;
    this.out = fs.createWriteStream(file);
    this.gz = zlib.createGzip({ level: 4 });
    this.gz.pipe(this.out);
    this.gz.write(MAGIC);
    this.lastUniverses = null; this.frames = 0; this.bytes = 0; this.t0 = null; this.ms = 0;
    this.out.on('error', (e) => { this.error = e.message; });
  }
  write(universes, t) {
    if (this.error) return;
    if (this.t0 == null) this.t0 = t;
    if (universes !== this.lastUniverses) {
      this.lastUniverses = universes;
      const head = Buffer.from(JSON.stringify({ kind: 'arabmatrix-rec', version: 1, fps: this.fps, universes: metaOf(universes) }));
      for (const b of record(1, head)) this.gz.write(b);
    }
    let n = 4; for (const u of universes) n += u.data.length;
    const p = Buffer.allocUnsafe(n);
    this.ms = Math.max(0, Math.round((t - this.t0) * 1000));
    p.writeUInt32BE(this.ms, 0);
    let o = 4; for (const u of universes) { p.set(u.data, o); o += u.data.length; }
    for (const b of record(2, p)) this.gz.write(b);
    this.frames++; this.bytes += n + 5;
  }
  close() {
    return new Promise((res) => { this.out.once('close', res); this.out.once('error', res); this.gz.end(); });
  }
}

// بيقرا الملف سجل سجل من غير ما يحمّله كله في الذاكرة
export async function* readRecording(file) {
  const gz = fs.createReadStream(file).pipe(zlib.createGunzip());
  let buf = Buffer.alloc(0), magic = false, meta = null;
  for await (const chunk of gz) {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    if (!magic) {
      if (buf.length < MAGIC.length) continue;
      if (!buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('not an ArabMatrix recording');
      buf = buf.subarray(MAGIC.length); magic = true;
    }
    while (buf.length >= 5) {
      const type = buf[0], len = buf.readUInt32BE(1);
      if (buf.length < 5 + len) break;
      const p = buf.subarray(5, 5 + len);
      buf = buf.subarray(5 + len);
      if (type === 1) {
        meta = JSON.parse(p.toString('utf8'));
        if (meta.kind !== 'arabmatrix-rec') throw new Error('bad header');
        yield { type: 'header', meta };
      } else if (type === 2 && meta) {
        const ms = p.readUInt32BE(0);
        let o = 4;
        const universes = meta.universes.map((u) => { const data = new Uint8Array(p.subarray(o, o + u.len)); o += u.len; return { ...u, data }; });
        yield { type: 'frame', ms, universes };
      }
    }
  }
}

// معلومات سريعة: المدة وعدد الفريمات واليونيفرسات
export async function recordingInfo(file) {
  let frames = 0, ms = 0, universes = 0;
  for await (const r of readRecording(file)) {
    if (r.type === 'header') universes = Math.max(universes, r.meta.universes.length);
    else { frames++; ms = r.ms; }
  }
  return { frames, seconds: ms / 1000, universes };
}

// تشغيل بتوقيت حقيقي: onFrame(universes) مع كل فريم في ميعاده
export class RecPlayer {
  constructor(file, { loop = false, onFrame, onEnd, onError, now = () => performance.now() } = {}) {
    Object.assign(this, { file, loop, onFrame, onEnd, onError, now });
    this.stopped = false; this.pos = 0; this.loops = 0;
    this.done = this.run();
  }
  async run() {
    try {
      do {
        const start = this.now();
        for await (const r of readRecording(this.file)) {
          if (this.stopped) return;
          if (r.type !== 'frame') continue;
          const wait = start + r.ms - this.now();
          if (wait > 1) await new Promise((res) => { this.timer = setTimeout(res, wait); });
          if (this.stopped) return;
          this.pos = r.ms / 1000;
          this.onFrame(r.universes);
        }
        this.loops++;
      } while (this.loop && !this.stopped);
    } catch (e) { if (!this.stopped) this.onError?.(e); }
    if (!this.stopped) this.onEnd?.();
  }
  stop() { this.stopped = true; clearTimeout(this.timer); }
}
