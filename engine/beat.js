// ساعة الإيقاع: تحسب الـ BPM ومكان الضربة الحالية
// المصادر: كشف تلقائي من الصوت (ضربات الباص) أو TAP أو رقم يدوي

const MIN_BPM = 40, MAX_BPM = 240;
const clampBpm = (b) => Math.max(MIN_BPM, Math.min(MAX_BPM, b));

export class BeatClock {
  constructor() {
    this.bpm = 120;
    this.pos = 0;        // عدد الضربات منذ البداية (رقم عشري)
    this.onBeat = false; // هل حصلت ضربة في الإطار الحالي
    this.mode = 'auto';  // auto | manual
    this.taps = [];
    this.onsets = [];
    this.confidence = 0;
  }

  advance(dt) {
    const prev = this.pos;
    this.pos += (dt * this.bpm) / 60;
    this.onBeat = Math.floor(this.pos) > Math.floor(prev);
  }

  // "الآن ضربة": نحرّك المرحلة نحو أقرب ضربة بنسبة amount
  align(amount) {
    const err = this.pos - Math.round(this.pos);
    this.pos -= err * amount;
  }

  setBpm(v) {
    const b = Number(v);
    if (b > 0) this.bpm = clampBpm(b);
  }

  // TAP: متوسط الفترات بين آخر الضغطات، وكل ضغطة = ضربة
  tap(now) {
    if (this.taps.length && now - this.taps[this.taps.length - 1] > 2) this.taps = [];
    this.taps.push(now);
    if (this.taps.length > 8) this.taps.shift();
    this.mode = 'manual';
    if (this.taps.length >= 2) {
      const n = this.taps.length - 1;
      this.bpm = clampBpm((60 * n) / (this.taps[n] - this.taps[0]));
    }
    this.align(1);
  }

  // ضربة مكتشفة من الصوت (وضع تلقائي فقط)
  onset(now) {
    if (this.mode !== 'auto') return;
    this.onsets.push(now);
    while (this.onsets.length && now - this.onsets[0] > 10) this.onsets.shift();
    const est = estimateBpm(this.onsets);
    if (est) {
      this.confidence = est.confidence;
      // تغيير كبير: قفزة مباشرة، تغيير صغير: تنعيم
      this.bpm = Math.abs(est.bpm - this.bpm) > 3 && est.confidence > 0.3 ? est.bpm : this.bpm * 0.7 + est.bpm * 0.3;
    }
    const err = this.pos - Math.round(this.pos);
    if (Math.abs(err) < 0.3) this.align(0.25);
  }

  get state() {
    return {
      bpm: Math.round(this.bpm * 10) / 10,
      pos: this.pos,
      phase: this.pos - Math.floor(this.pos),
      count: Math.floor(this.pos),
      onBeat: this.onBeat,
      mode: this.mode,
      confidence: Math.round(this.confidence * 100) / 100,
    };
  }
}

// تقدير الـ BPM من أوقات الضربات: كل الفترات بين الأزواج تُطوى لمدى 80–160
// ونختار القيمة الأكثر تكرارًا (هيستوجرام ناعم)
export function estimateBpm(times) {
  if (times.length < 6) return null;
  const hist = new Float32Array(MAX_BPM + 2);
  let total = 0;
  for (let i = 0; i < times.length; i++) {
    for (let j = i + 1; j < times.length && j < i + 8; j++) {
      const d = times[j] - times[i];
      if (d < 0.25 || d > 2.5) continue;
      let b = 60 / d;
      while (b < 80) b *= 2;
      while (b >= 160) b /= 2;
      const w = 1 / (j - i); // الفترات القريبة أوثق
      for (let k = -2; k <= 2; k++) {
        const bin = Math.round(b) + k;
        hist[bin] += w * Math.exp(-(k * k) / 2);
      }
      total += w;
    }
  }
  let best = 0;
  for (let b = 80; b < 160; b++) if (hist[b] > hist[best]) best = b;
  if (!best || !total) return null;
  // متوسط موزون حول القمة لدقة أعلى من 1 BPM
  let s = 0, ws = 0;
  for (let b = best - 2; b <= best + 2; b++) { s += b * hist[b]; ws += hist[b]; }
  const rough = s / ws;
  return { bpm: refineBpm(times, rough), confidence: Math.min(1, hist[best] / (total * 2.5)) };
}

// تدقيق: نرقّم كل ضربة حسب التقدير المبدئي ثم نرسم أفضل خط مستقيم (المربعات الصغرى)
// ميل الخط = طول الضربة الحقيقي. ده بيلغي خطأ تقريب توقيت الكشف (كل 25 مللي ثانية)
function refineBpm(times, rough) {
  const P = 60 / rough, t0 = times[0];
  const pts = [];
  for (const t of times) {
    const k = Math.round((t - t0) / P);
    if (Math.abs((t - t0) / P - k) < 0.25) pts.push([k, t]); // نتجاهل الضربات الشاذة (بين الضربات)
  }
  if (pts.length < 6 || pts[pts.length - 1][0] < 4) return rough;
  const n = pts.length;
  let sk = 0, st = 0, skk = 0, skt = 0;
  for (const [k, t] of pts) { sk += k; st += t; skk += k * k; skt += k * t; }
  const slope = (n * skt - sk * st) / (n * skk - sk * sk);
  if (!(slope > 0)) return rough;
  const bpm = 60 / slope;
  return Math.abs(bpm - rough) / rough < 0.04 ? bpm : rough; // التدقيق لا يغيّر التقدير كثيرًا
}
