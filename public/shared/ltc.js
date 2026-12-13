// LTC (SMPTE Linear Timecode): فك الإشارة الصوتية لوقت
// كل فريم = 80 بت بترميز biphase-mark: فيه تغيير في الإشارة عند بداية كل بت،
// والـ 1 فيه تغيير زيادة في نص البت. آخر 16 بت كلمة مزامنة ثابتة.

const SYNC = [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1]; // بت 64..79

const bcd = (bits, at, n) => { let v = 0; for (let i = 0; i < n; i++) v |= bits[at + i] << i; return v; };

// بتاخد 80 بت (بت 0 الأول) وترجع الوقت
export function decodeLtcBits(bits) {
  return {
    frames: bcd(bits, 0, 4) + 10 * bcd(bits, 8, 2),
    seconds: bcd(bits, 16, 4) + 10 * bcd(bits, 24, 3),
    minutes: bcd(bits, 32, 4) + 10 * bcd(bits, 40, 3),
    hours: bcd(bits, 48, 4) + 10 * bcd(bits, 56, 2),
    drop: !!bits[10],
  };
}

export function encodeLtcBits({ hours = 0, minutes = 0, seconds = 0, frames = 0, drop = false }) {
  const bits = new Array(80).fill(0);
  const put = (at, n, v) => { for (let i = 0; i < n; i++) bits[at + i] = (v >> i) & 1; };
  put(0, 4, frames % 10); put(8, 2, Math.floor(frames / 10)); bits[10] = drop ? 1 : 0;
  put(16, 4, seconds % 10); put(24, 3, Math.floor(seconds / 10));
  put(32, 4, minutes % 10); put(40, 3, Math.floor(minutes / 10));
  put(48, 4, hours % 10); put(56, 2, Math.floor(hours / 10));
  // بت التوازن (27 في 25 فريم، 59 في الباقي) علشان عدد الأصفار يبقى زوجي — مش لازم للفك
  SYNC.forEach((b, i) => { bits[64 + i] = b; });
  return bits;
}

// صوت LTC (للاختبارات ولمولّد الاختبار): بيرجع عينات بين -amp و +amp
export function ltcAudio({ start = 0, fps = 25, frames = 50, sampleRate = 48000, amp = 0.5 }) {
  const perBit = sampleRate / (fps * 80), out = new Float32Array(Math.ceil(frames * 80 * perBit) + 1);
  let level = amp, pos = 0, total = Math.round(start * fps);
  for (let f = 0; f < frames; f++, total++) {
    const fr = total % fps, s = Math.floor(total / fps);
    const bits = encodeLtcBits({ frames: fr, seconds: s % 60, minutes: Math.floor(s / 60) % 60, hours: Math.floor(s / 3600) % 24 });
    for (const b of bits) {
      level = -level; // تغيير عند بداية كل بت
      const end = pos + perBit, mid = pos + perBit / 2;
      for (let i = Math.round(pos); i < Math.round(end); i++) {
        if (b && i === Math.round(mid)) level = -level;
        out[i] = level;
      }
      pos = end;
    }
  }
  return out;
}

const FPS_LIST = [24, 25, 30];

// مفكّك LTC: ادّيله العينات على دفعات، وبينادي onFrame({ time, fps, ... }) مع كل فريم كامل
export function createLtcDecoder(sampleRate, onFrame) {
  let state = 0, last = 0, n = 0, bitLen = sampleRate / 2000, half = false, peak = 0.05;
  const bits = new Uint8Array(80);
  let count = 0, maxFrame = 0;
  function pushBit(b) {
    bits.copyWithin(0, 1); bits[79] = b; count++;
    if (count < 80) return;
    for (let i = 0; i < 16; i++) if (bits[64 + i] !== SYNC[i]) return;
    const t = decodeLtcBits(bits);
    if (t.frames > 39 || t.seconds > 59 || t.minutes > 59 || t.hours > 23) return;
    maxFrame = Math.max(maxFrame * 0.999, t.frames);
    // السرعة من طول البت، وبنثبتها على أقرب قيمة معروفة
    const raw = sampleRate / bitLen / 80;
    let fps = FPS_LIST.reduce((a, f) => (Math.abs(f - raw) < Math.abs(a - raw) ? f : a), 25);
    if (t.drop) fps = 30;
    if (maxFrame >= fps) fps = Math.ceil(maxFrame + 1);
    // الفريم بيتفك في آخره، فالوقت الحقيقي بعده بفريم
    const time = t.hours * 3600 + t.minutes * 60 + t.seconds + (t.frames + 1) / fps;
    onFrame({ ...t, fps, time });
  }
  return {
    push(samples) {
      for (let i = 0; i < samples.length; i++, n++) {
        const v = samples[i], a = v < 0 ? -v : v;
        peak = a > peak ? a : peak * 0.99995 + 0.00005 * 0.05;
        const th = peak * 0.25;
        const s = v > th ? 1 : v < -th ? -1 : state;
        if (s === state) continue;
        state = s;
        const d = n - last; last = n;
        if (d > bitLen * 0.75) { // بت كامل = 0
          if (d < bitLen * 1.6) { bitLen = bitLen * 0.9 + d * 0.1; pushBit(0); }
          else bitLen = bitLen * 0.5 + Math.min(d, sampleRate / 1000) * 0.5; // فجوة طويلة: نبدأ من الأول
          half = false;
        } else if (d > bitLen * 0.25) { // نص بت
          bitLen = bitLen * 0.9 + d * 2 * 0.1;
          if (half) { pushBit(1); half = false; } else half = true;
        }
      }
    },
  };
}
