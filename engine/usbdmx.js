// خرج USB-DMX بأسلوب Enttec DMX USB Pro (والأجهزة المتوافقة معاه)
// الرسالة: 0x7E، النوع 6 (Output Only Send DMX)، الطول LSB/MSB، كود البداية 0 + 512 قناة، 0xE7
export function enttecPacket(data) {
  const n = 513;
  const p = Buffer.alloc(n + 5);
  p[0] = 0x7e; p[1] = 6; p[2] = n & 0xff; p[3] = n >> 8;
  p[4] = 0; // DMX start code
  Buffer.from(data.buffer, data.byteOffset, Math.min(512, data.length)).copy(p, 5);
  p[n + 4] = 0xe7;
  return p;
}

// Open DMX (شريحة FTDI من غير معالج): البرنامج نفسه بيعمل توقيت DMX.
// كل إطار: Break (الخط واطي ~1 مللي ثانية) ← Mark After Break ← كود البداية 0 + 512 قناة، بسرعة 250000 بود و 2 Stop bits.
export const OPEN_DMX_FPS = 40;
export function openDmxFrame(data) {
  const p = Buffer.alloc(513);
  Buffer.from(data.buffer, data.byteOffset, Math.min(512, data.length)).copy(p, 1);
  return p;
}

// نقبل أسماء منافذ تسلسلية حقيقية بس، علشان محدش يقدر يخلي البرنامج يفتح ملف عشوائي
export function isSerialPath(p) {
  return typeof p === 'string' && (/^COM\d{1,3}$/i.test(p) || /^\/dev\/(tty|cu)[A-Za-z0-9._-]+$/.test(p));
}

let modPromise = null;
function loadSerial() {
  // تحميل متأخر: لو مكتبة المنفذ التسلسلي مش متاحة يفضل باقي البرنامج شغال
  modPromise ||= import('serialport').catch((e) => ({ error: e }));
  return modPromise;
}

export async function listSerialPorts() {
  const m = await loadSerial();
  if (m.error) return { error: 'مكتبة المنفذ التسلسلي غير متاحة: ' + m.error.message, ports: [] };
  try {
    const ports = await m.SerialPort.list();
    return { ports: ports.map((p) => ({ path: p.path, name: [p.manufacturer, p.serialNumber].filter(Boolean).join(' ') })) };
  } catch (e) { return { error: 'تعذر قراءة قائمة المنافذ: ' + e.message + ' (تقدر تكتب اسم المنفذ يدويًا)', ports: [] }; }
}

// يدير منفذ واحد لكل مسار: يفتحه عند الحاجة، ويعيد المحاولة كل 3 ثواني لو المنفذ اتفصل.
// mode 'pro': Enttec Pro — بيبعت كل إطار جاي من المحرّك، ويتخطى الإطار لو الكتابة السابقة لسه مخلصتش.
// mode 'open': Open DMX — حلقة مستقلة بتبعت آخر قيم ~40 مرة في الثانية، وتقف لو المحرّك بطّل يبعت (الإرسال اتقفل).
export class UsbDmxOutput {
  constructor({ SerialPort, onError, mode = 'pro', fps = OPEN_DMX_FPS, breakMs = 1 } = {}) {
    this.SerialPort = SerialPort || null;
    this.onError = onError || (() => {});
    this.mode = mode === 'open' ? 'open' : 'pro';
    this.label = this.mode === 'open' ? 'Open DMX' : 'USB-DMX';
    this.period = 1000 / Math.max(1, fps);
    this.breakMs = breakMs;
    this.ports = new Map(); // path -> { port, busy, retryAt, open }
    this.packets = 0;
  }

  async ctor() {
    if (this.SerialPort) return this.SerialPort;
    const m = await loadSerial();
    if (m.error) throw new Error('مكتبة المنفذ التسلسلي غير متاحة');
    return (this.SerialPort = m.SerialPort);
  }

  send(path, data) {
    if (!isSerialPath(path)) { if (path) this.onError(`${this.label}: "${path}" مش اسم منفذ صحيح (مثال: COM3)`); return; }
    let e = this.ports.get(path);
    const now = Date.now();
    if (!e) { e = { port: null, busy: false, open: false, retryAt: 0, frame: Buffer.alloc(513), lastSend: 0 }; this.ports.set(path, e); }
    if (this.mode === 'open') { // الحلقة هي اللي بتبعت؛ هنا بنحدّث القيم بس
      Buffer.from(data.buffer, data.byteOffset, Math.min(512, data.length)).copy(e.frame, 1);
      e.lastSend = now;
    }
    if (!e.port) {
      if (e.opening || now < e.retryAt) return;
      e.opening = true;
      this.ctor().then((SP) => {
        const opts = { path, baudRate: 250000, autoOpen: false };
        if (this.mode === 'open') Object.assign(opts, { dataBits: 8, stopBits: 2, parity: 'none' });
        const port = new SP(opts);
        port.on('error', (err) => this.fail(path, err));
        port.on('close', () => this.fail(path, new Error('المنفذ اتقفل')));
        port.open((err) => {
          e.opening = false;
          if (err) return this.fail(path, err);
          e.port = port; e.open = true;
          if (this.mode === 'open') this.loop(path, e, port);
        });
      }).catch((err) => { e.opening = false; this.fail(path, err); });
      return;
    }
    if (this.mode === 'open' || !e.open || e.busy) return;
    e.busy = true;
    e.port.write(enttecPacket(data), (err) => { if (err) this.fail(path, err); });
    e.port.drain(() => { e.busy = false; });
    this.packets++;
  }

  // حلقة Open DMX: Break ← MAB ← 513 بايت ← استنى لحد الإطار الجاي
  loop(path, e, port) {
    const next = (delay) => { e.timer = setTimeout(tick, Math.max(0, delay)); };
    const tick = () => {
      if (e.port !== port || !e.open || this.ports.get(path) !== e) return;
      const t0 = Date.now();
      if (t0 - e.lastSend > 1000) return next(100); // الإرسال متوقف: ما نبعتش حاجة
      port.set({ brk: true }, (err) => {
        if (err) return this.fail(path, err);
        setTimeout(() => {
          port.set({ brk: false }, (err2) => {
            if (err2) return this.fail(path, err2);
            port.write(Buffer.from(e.frame), (err3) => { if (err3) this.fail(path, err3); });
            port.drain(() => { this.packets++; next(this.period - (Date.now() - t0)); });
          });
        }, this.breakMs);
      });
    };
    tick();
  }

  fail(path, err) {
    const e = this.ports.get(path);
    if (!e) return;
    clearTimeout(e.timer);
    this.onError(`${this.label} ${path}: ${err.message}`);
    const p = e.port;
    e.port = null; e.open = false; e.busy = false; e.opening = false; e.retryAt = Date.now() + 3000;
    if (p && p.isOpen) p.close(() => {});
  }

  // يقفل المنافذ اللي مبقتش مستخدمة في الباتش
  keep(paths) {
    for (const [path, e] of this.ports) {
      if (paths.has(path)) continue;
      clearTimeout(e.timer);
      this.ports.delete(path);
      if (e.port && e.port.isOpen) e.port.close(() => {});
    }
  }

  close() { this.keep(new Set()); }
}
