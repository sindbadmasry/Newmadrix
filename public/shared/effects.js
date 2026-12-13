// مكتبة المؤثرات — مشتركة بين المحرّك (Node) وواجهة التحكم (المتصفح)
// كل مؤثر: name, params[], render(out, ctx)
// out: Float32Array(w*h*3) بقيم 0..1
// ctx: { w, h, t, dt, p (القيم), audio, st (حالة خاصة بالطبقة) }

import { FONTS, TEXT_ANIMS, AREAS, EDGES, areaRows, textMotion, blitText, splitPlanes, revealFn,
  CLOCK_MODES, PRAYER_METHODS, clockRuns, clockGlyphs } from './textfx.js';

const TAU = Math.PI * 2;

export function hsv(h, s, v) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

export function hex(c) {
  const n = parseInt(String(c || '#000000').slice(1), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function set(out, i, r, g, b) {
  out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b;
}

// موضع نسبي 0..1 حسب الاتجاه
function position(dir, x, y, w, h) {
  switch (dir) {
    case 'v': return y / Math.max(1, h);
    case 'd': return (x + y) / Math.max(1, w + h);
    case 'r': {
      const cx = (w - 1) / 2, cy = (h - 1) / 2;
      return Math.hypot(x - cx, y - cy) / Math.max(1, Math.hypot(cx, cy));
    }
    default: return x / Math.max(1, w);
  }
}

// ---------- أدوات سرعة: تُحسب مرة وتُستخدم كل إطار ----------
// جدول ألوان قوس قزح بدل حساب hsv لكل بكسل
const HUE_N = 2048;
function makeHueLut(sat) {
  const l = new Float32Array(HUE_N * 3);
  for (let i = 0; i < HUE_N; i++) { const c = hsv(i / HUE_N, sat, 1); l[i * 3] = c[0]; l[i * 3 + 1] = c[1]; l[i * 3 + 2] = c[2]; }
  return l;
}
const HUE_FULL = makeHueLut(1);
function hueLut(st, sat) {
  if (sat >= 1) return HUE_FULL;
  if (st.lutSat !== sat) { st.lutSat = sat; st.lut = makeHueLut(Math.max(0, sat)); }
  return st.lut;
}
const hueIndex = (hue) => (Math.floor((hue - Math.floor(hue)) * HUE_N) % HUE_N) * 3;

// ---------- باليتات الألوان ----------
// كل باليتة دايرة ألوان: آخر لون بيرجع يتدرج لأول لون، علشان الحركة تفضل ناعمة
export const PALETTES = {
  rainbow: { name: 'قوس قزح', stops: null },
  ocean: { name: 'محيط', stops: ['#001060', '#0060ff', '#00e0ff', '#00ffa0'] },
  sunset: { name: 'غروب', stops: ['#ff0040', '#ff6a00', '#ffd000', '#ff00a0'] },
  lava: { name: 'حمم', stops: ['#300000', '#ff0000', '#ff8000', '#ffe040', '#ff2000'] },
  forest: { name: 'غابة', stops: ['#004010', '#20a000', '#a0ff00', '#006040'] },
  neon: { name: 'نيون', stops: ['#ff00ff', '#00ffff', '#ff0080', '#8000ff'] },
  ice: { name: 'ثلج', stops: ['#ffffff', '#80e0ff', '#0040ff', '#a0c0ff'] },
  party: { name: 'حفلة', stops: ['#5500ab', '#b5004b', '#e81700', '#ab7700', '#abab00', '#dd2200', '#8f0071', '#0007f9'] },
  warm: { name: 'دافي', stops: ['#ff3000', '#ffa040', '#ffe0a0', '#ff8000'] },
  mono: { name: 'أبيض وأسود', stops: ['#000000', '#ffffff'] },
};
export const PALETTE_OPTIONS = Object.entries(PALETTES).map(([k, v]) => [k, v.name]);
const PAL_PARAM = { k: 'pal', type: 'select', options: PALETTE_OPTIONS, d: 'rainbow', label: 'الباليتة' };

// ---------- باليتات المستخدم (محرّر التدرّج) ----------
// محفوظة في العرض: show.palettes = [{ id: 'u…', name, stops: [{ p: 0..1, c: '#rrggbb' }] }]
// المحرّك والواجهة بيسجّلوها هنا بنفس الترتيب، فتظهر في كل اختيارات "الباليتة"
const USER_PAL = 'u';
export const MAX_PALETTES = 32;
const HEX = /^#[0-9a-f]{6}$/i;
export function normPalette(p) {
  p = p || {};
  let stops = (Array.isArray(p.stops) ? p.stops : [])
    .map((x) => ({ p: Math.max(0, Math.min(1, Number(x && x.p) || 0)), c: HEX.test(x && x.c) ? x.c.toLowerCase() : '#ffffff' }))
    .slice(0, 16).sort((a, b) => a.p - b.p);
  if (stops.length < 2) stops = [{ p: 0, c: '#ff0000' }, { p: 0.5, c: '#0000ff' }];
  const id = typeof p.id === 'string' && /^u[a-z0-9]{1,15}$/.test(p.id) ? p.id : `${USER_PAL}${Math.random().toString(36).slice(2, 10)}`;
  return { id, name: String(p.name || '').slice(0, 40) || 'باليتة', stops };
}
// اللون عند مكان x (0..1) في تدرّج دايري: بعد آخر نقطة بيرجع يتدرج لأول نقطة
export function gradientAt(stops, x) {
  const n = stops.length;
  for (let i = 0; i < n; i++) {
    const a = stops[i], b = stops[(i + 1) % n];
    const pa = a.p, pb = i + 1 < n ? b.p : b.p + 1;
    const xx = x < stops[0].p ? x + 1 : x;
    if (xx >= pa && xx <= pb) { const k = pb > pa ? (xx - pa) / (pb - pa) : 0; const A = hex(a.c), B = hex(b.c); return [lerp(A[0], B[0], k), lerp(A[1], B[1], k), lerp(A[2], B[2], k)]; }
  }
  return hex(stops[0].c);
}
let userKeys = [];
export function setUserPalettes(list) {
  for (const k of userKeys) { delete PALETTES[k]; palCache.delete(k); }
  for (let i = PALETTE_OPTIONS.length - 1; i >= 0; i--) if (PALETTE_OPTIONS[i][0].startsWith(USER_PAL)) PALETTE_OPTIONS.splice(i, 1);
  userKeys = [];
  for (const p of (Array.isArray(list) ? list : []).slice(0, MAX_PALETTES)) {
    if (!p || !p.id || PALETTES[p.id]) continue;
    PALETTES[p.id] = { name: p.name, user: true, grad: p.stops };
    PALETTE_OPTIONS.push([p.id, `🎨 ${p.name}`]);
    userKeys.push(p.id);
  }
}

const palCache = new Map();
export function palLut(id) {
  const P = PALETTES[id];
  const pal = P && (P.stops || P.grad) ? id : 'rainbow';
  if (pal === 'rainbow') return HUE_FULL;
  let l = palCache.get(pal);
  if (l) return l;
  l = new Float32Array(HUE_N * 3);
  if (PALETTES[pal].grad) {
    const g = PALETTES[pal].grad;
    for (let i = 0; i < HUE_N; i++) { const c = gradientAt(g, i / HUE_N); l[i * 3] = c[0]; l[i * 3 + 1] = c[1]; l[i * 3 + 2] = c[2]; }
  } else {
    const stops = PALETTES[pal].stops.map(hex), n = stops.length;
    for (let i = 0; i < HUE_N; i++) {
      const f = (i / HUE_N) * n, a = Math.floor(f), k = f - a;
      const A = stops[a % n], B = stops[(a + 1) % n];
      l[i * 3] = lerp(A[0], B[0], k); l[i * 3 + 1] = lerp(A[1], B[1], k); l[i * 3 + 2] = lerp(A[2], B[2], k);
    }
  }
  palCache.set(pal, l);
  return l;
}
// لون واحد من الباليتة (x: أي رقم، الدايرة بتتكرر كل 1)
export function palColor(id, x) {
  const l = palLut(id), j = hueIndex(x);
  return [l[j], l[j + 1], l[j + 2]];
}

// موضع كل بكسل حسب الاتجاه (يتغير فقط لو الحجم أو الاتجاه اتغير)
function posMap(st, dir, w, h) {
  const key = `${dir}|${w}|${h}`;
  if (st.posKey !== key) {
    st.posKey = key;
    st.pos = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) st.pos[y * w + x] = position(dir, x, y, w, h);
  }
  return st.pos;
}

const DIRS = [
  ['h', 'أفقي'], ['v', 'رأسي'], ['d', 'قطري'], ['r', 'دائري'],
];

// فك ترميز base64 في المتصفح وفي Node
function b64(str) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'base64'));
  const bin = atob(str); const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}
function decoded(st, key, obj) {
  if (!obj || !obj.data) return null;
  if (st[key + 'Src'] !== obj.data) { st[key + 'Src'] = obj.data; st[key] = b64(obj.data); }
  return st[key];
}

export const SCRIPT_SAMPLE = `// متاح: x, y (مكان البكسل) · t (الزمن بالثواني) · w, h (حجم المصفوفة)
// audio.bass · audio.mid · audio.treble · audio.level  (من 0 إلى 1)
// beat.bpm · beat.pos (رقم الضربة العشري) · beat.phase (0→1 داخل الضربة) · beat.count
// دوال مساعدة: hsv(h, s, v) · rgb('#ff0000') · lerp(a, b, k) · clamp(v) · noise(x, y)
// ارجع [أحمر, أخضر, أزرق] كل قيمة من 0 إلى 1
const d = Math.hypot(x - w / 2, y - h / 2);
return hsv(d / 25 - t * 0.2, 1, 0.5 + 0.5 * Math.sin(d * 0.8 - t * 5));`;

export const SCRIPT_SAMPLE_EN = `// Available: x, y (pixel position) · t (time in seconds) · w, h (matrix size)
// audio.bass · audio.mid · audio.treble · audio.level  (0 to 1)
// beat.bpm · beat.pos (beat number with fraction) · beat.phase (0→1 within the beat) · beat.count
// Helpers: hsv(h, s, v) · rgb('#ff0000') · lerp(a, b, k) · clamp(v) · noise(x, y)
// Return [red, green, blue], each from 0 to 1
const d = Math.hypot(x - w / 2, y - h / 2);
return hsv(d / 25 - t * 0.2, 1, 0.5 + 0.5 * Math.sin(d * 0.8 - t * 5));`;

// ---------- أدوات للمؤثرات الجديدة ----------
// نقطة ناعمة (موزعة على 4 بكسلات) بتتجمع فوق اللي موجود
function plot(B, w, h, x, y, r, g, b, k) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const X = x0 + i, Y = y0 + j;
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const a = (i ? fx : 1 - fx) * (j ? fy : 1 - fy) * k, o = (Y * w + X) * 3;
    B[o] += r * a; B[o + 1] += g * a; B[o + 2] += b * a;
  }
}
// مسافة (تقريبية) من حدود الشكل، سالب جوّه؛ الشكل حجمه 1
const SHAPE_SDF = {
  circle: (u, v) => Math.hypot(u, v) - 1,
  square: (u, v) => Math.max(Math.abs(u), Math.abs(v)) - 0.8,
  diamond: (u, v) => (Math.abs(u) + Math.abs(v)) * 0.8 - 0.8,
  triangle: (u, v) => Math.max(Math.abs(u) * 0.866 + v * 0.5, -v) - 0.5,
  star: (u, v) => {
    const a = Math.atan2(u, -v), r = Math.hypot(u, v), seg = TAU / 5;
    const k = Math.abs(((a % seg) + seg) % seg - seg / 2) / (seg / 2); // 0 عند الطرف، 1 في النص
    return r - (0.45 + 0.55 * (1 - k) ** 1.5);
  },
  heart: (u, v) => {
    const x = u * 1.1, y = -v * 1.1 + 0.25, q = x * x + y * y - 0.6;
    return (q * q * q - x * x * y * y * y) * 2.2;
  },
};
// ضوضاء ناعمة 3 أبعاد (value noise) — نفس النتيجة كل مرة
function hash3(x, y, z) {
  let n = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function noise3(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const fx = x - X, fy = y - Y, fz = z - Z;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), s = fz * fz * (3 - 2 * fz);
  const L = (a, b, k) => a + (b - a) * k;
  const c = (i, j, k) => hash3(X + i, Y + j, Z + k);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), s);
}

export const EFFECTS = {
  solid: {
    name: 'لون ثابت',
    params: [{ k: 'color', type: 'color', d: '#ff0040', label: 'اللون' }],
    render(out, { w, h, p }) {
      const [r, g, b] = hex(p.color);
      for (let i = 0; i < w * h; i++) set(out, i, r, g, b);
    },
  },

  rainbow: {
    name: 'قوس قزح',
    params: [
      { k: 'speed', type: 'range', min: -2, max: 2, step: 0.01, d: 0.3, label: 'السرعة' },
      { k: 'scale', type: 'range', min: 0.1, max: 5, step: 0.1, d: 1, label: 'التكرار' },
      { k: 'sat', type: 'range', min: 0, max: 1, step: 0.01, d: 1, label: 'التشبّع' },
      { k: 'dir', type: 'select', options: DIRS, d: 'h', label: 'الاتجاه' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, p, st }) {
      const lut = p.pal && p.pal !== 'rainbow' ? palLut(p.pal) : hueLut(st, p.sat), P = posMap(st, p.dir, w, h), off = -t * p.speed, sc = p.scale;
      for (let i = 0, n = w * h; i < n; i++) {
        const j = hueIndex(P[i] * sc + off), o = i * 3;
        out[o] = lut[j]; out[o + 1] = lut[j + 1]; out[o + 2] = lut[j + 2];
      }
    },
  },

  plasma: {
    name: 'بلازما',
    params: [
      { k: 'speed', type: 'range', min: 0, max: 5, step: 0.01, d: 1, label: 'السرعة' },
      { k: 'scale', type: 'range', min: 0.2, max: 5, step: 0.1, d: 1.5, label: 'الحجم' },
      { k: 'hue', type: 'range', min: 0, max: 1, step: 0.01, d: 0, label: 'إزاحة اللون' },
      { k: 'range', type: 'range', min: 0.05, max: 1, step: 0.01, d: 1, label: 'مدى الألوان' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, p, st }) {
      const k = (p.scale * 6) / Math.max(w, h), tt = t * p.speed;
      const key = `${w}|${h}|${k}`;
      if (st.key !== key) { // المسافات وجداول الصفوف/الأعمدة تتحسب مرة واحدة
        st.key = key;
        st.d = new Float32Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) st.d[y * w + x] = Math.hypot(x * k - 3, y * k - 3);
        st.sx = new Float32Array(w); st.sy = new Float32Array(h);
      }
      const { d, sx, sy } = st;
      for (let x = 0; x < w; x++) sx[x] = Math.sin(x * k + tt);
      for (let y = 0; y < h; y++) sy[y] = Math.sin((y * k + tt) / 2);
      const hue = p.hue + 0.5 * p.range, rs = p.range / 8, L = palLut(p.pal);
      for (let y = 0; y < h; y++) {
        const Yt = y * k + tt, syv = sy[y];
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const v = sx[x] + syv + Math.sin((x * k + Yt) / 2) + Math.sin(d[i] + tt);
          const j = hueIndex(hue + v * rs), o = i * 3;
          out[o] = L[j]; out[o + 1] = L[j + 1]; out[o + 2] = L[j + 2];
        }
      }
    },
  },

  wave: {
    name: 'موجة لونين',
    params: [
      { k: 'c1', type: 'color', d: '#0040ff', label: 'اللون 1' },
      { k: 'c2', type: 'color', d: '#ff00c8', label: 'اللون 2' },
      { k: 'speed', type: 'range', min: -3, max: 3, step: 0.01, d: 0.5, label: 'السرعة' },
      { k: 'count', type: 'range', min: 0.2, max: 8, step: 0.1, d: 1.5, label: 'عدد الموجات' },
      { k: 'sharp', type: 'range', min: 0, max: 1, step: 0.01, d: 0, label: 'الحدّة' },
      { k: 'dir', type: 'select', options: DIRS, d: 'h', label: 'الاتجاه' },
    ],
    render(out, { w, h, t, p, st }) {
      const a = hex(p.c1), b = hex(p.c2), P = posMap(st, p.dir, w, h), off = t * p.speed;
      for (let i = 0, n = w * h; i < n; i++) {
        let k = 0.5 + 0.5 * Math.sin(TAU * (P[i] * p.count - off));
        if (p.sharp > 0) k = lerp(k, k > 0.5 ? 1 : 0, p.sharp);
        set(out, i, lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
      }
    },
  },

  gradient: {
    name: 'تدرّج دوّار',
    params: [
      { k: 'c1', type: 'color', d: '#ff6a00', label: 'اللون 1' },
      { k: 'c2', type: 'color', d: '#00d4ff', label: 'اللون 2' },
      { k: 'angle', type: 'range', min: 0, max: 360, step: 1, d: 0, label: 'الزاوية' },
      { k: 'speed', type: 'range', min: -2, max: 2, step: 0.01, d: 0.2, label: 'سرعة الدوران' },
    ],
    render(out, { w, h, t, p }) {
      const A = hex(p.c1), B = hex(p.c2);
      const a = (p.angle * Math.PI) / 180 + t * p.speed * TAU;
      const ca = Math.cos(a), sa = Math.sin(a), cx = (w - 1) / 2, cy = (h - 1) / 2;
      const m = Math.max(1, Math.hypot(w, h) / 2);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const k = clamp01(((x - cx) * ca + (y - cy) * sa) / m / 2 + 0.5);
        set(out, y * w + x, lerp(A[0], B[0], k), lerp(A[1], B[1], k), lerp(A[2], B[2], k));
      }
    },
  },

  pulses: {
    name: 'حلقات نابضة',
    params: [
      { k: 'color', type: 'color', d: '#00ffa0', label: 'اللون' },
      { k: 'speed', type: 'range', min: 0, max: 3, step: 0.01, d: 0.5, label: 'السرعة' },
      { k: 'count', type: 'range', min: 1, max: 8, step: 1, d: 3, label: 'العدد' },
      { k: 'width', type: 'range', min: 0.3, max: 10, step: 0.1, d: 2, label: 'السُمك' },
      { k: 'rainbow', type: 'bool', d: false, label: 'ألوان متغيرة' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, p, st }) {
      const cx = (w - 1) / 2, cy = (h - 1) / 2, maxR = Math.hypot(cx, cy) + p.width;
      const key = `${w}|${h}`;
      if (st.key !== key) { // المسافة من المركز لكل بكسل
        st.key = key;
        st.d = new Float32Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) st.d[y * w + x] = Math.hypot(x - cx, y - cy);
      }
      const base = hex(p.color), n = Math.max(1, Math.round(p.count)), inv = 1 / p.width;
      const R = new Float32Array(n), C = new Float32Array(n * 3);
      for (let q = 0; q < n; q++) {
        const ph = (t * p.speed + q / n) % 1, fade = 1 - ph;
        const c = p.rainbow ? palColor(p.pal, q / n + t * 0.1) : base;
        R[q] = ph * maxR;
        C[q * 3] = c[0] * fade; C[q * 3 + 1] = c[1] * fade; C[q * 3 + 2] = c[2] * fade;
      }
      const D = st.d;
      for (let i = 0, m = w * h; i < m; i++) {
        const d = D[i];
        let r = 0, g = 0, b = 0;
        for (let q = 0; q < n; q++) {
          const k = 1 - Math.abs(d - R[q]) * inv;
          if (k > 0) { r += C[q * 3] * k; g += C[q * 3 + 1] * k; b += C[q * 3 + 2] * k; }
        }
        const o = i * 3;
        out[o] = r < 1 ? r : 1; out[o + 1] = g < 1 ? g : 1; out[o + 2] = b < 1 ? b : 1;
      }
    },
  },

  fire: {
    name: 'نار',
    params: [
      { k: 'cooling', type: 'range', min: 0.2, max: 3, step: 0.05, d: 1, label: 'التبريد' },
      { k: 'sparks', type: 'range', min: 0, max: 1, step: 0.01, d: 0.6, label: 'الشرر' },
      { k: 'palette', type: 'select', options: [['fire', 'نار'], ['blue', 'أزرق'], ['green', 'أخضر'], ['purple', 'بنفسجي']], d: 'fire', label: 'الألوان' },
    ],
    render(out, { w, h, dt, p, st }) {
      if (!st.heat || st.heat.length !== w * h) st.heat = new Float32Array(w * h);
      const H = st.heat, cool = p.cooling * dt * 60 * (2.5 / Math.max(4, h));
      for (let i = 0; i < w * h; i++) H[i] = Math.max(0, H[i] - Math.random() * cool * 0.12);
      for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) {
        const below = (y + 1) * w, b2 = Math.min(h - 1, y + 2) * w;
        H[y * w + x] = (H[below + x] + H[below + Math.max(0, x - 1)] + H[below + Math.min(w - 1, x + 1)] + H[b2 + x]) / 4.02;
      }
      for (let x = 0; x < w; x++) if (Math.random() < p.sparks) H[(h - 1) * w + x] = Math.min(1, H[(h - 1) * w + x] + Math.random() * 0.9);
      for (let i = 0; i < w * h; i++) {
        const k = Math.min(1, H[i] * 1.6);
        let r = clamp01(k * 3), g = clamp01(k * 3 - 1), b = clamp01(k * 3 - 2);
        if (p.palette === 'blue') [r, g, b] = [b, g, r];
        else if (p.palette === 'green') [r, g, b] = [g * 0.6, r, b];
        else if (p.palette === 'purple') [r, g, b] = [r, b, r * 0.9];
        set(out, i, r, g, b);
      }
    },
  },

  twinkle: {
    name: 'نجوم متلألئة',
    params: [
      { k: 'color', type: 'color', d: '#ffffff', label: 'اللون' },
      { k: 'density', type: 'range', min: 0, max: 3, step: 0.01, d: 0.5, label: 'الكثافة' },
      { k: 'fade', type: 'range', min: 0.2, max: 10, step: 0.1, d: 2, label: 'سرعة الانطفاء' },
      { k: 'random', type: 'bool', d: false, label: 'ألوان عشوائية' },
      PAL_PARAM,
    ],
    render(out, { w, h, dt, p, st }) {
      const n = w * h;
      if (!st.v || st.v.length !== n) { st.v = new Float32Array(n); st.c = new Float32Array(n * 3); }
      const base = hex(p.color), decay = Math.exp(-p.fade * dt), chance = p.density * dt, L = palLut(p.pal);
      for (let i = 0; i < n; i++) {
        st.v[i] *= decay;
        if (Math.random() < chance) {
          st.v[i] = 1;
          if (p.random) { const j = hueIndex(Math.random()); st.c[i * 3] = L[j]; st.c[i * 3 + 1] = L[j + 1]; st.c[i * 3 + 2] = L[j + 2]; }
          else { st.c[i * 3] = base[0]; st.c[i * 3 + 1] = base[1]; st.c[i * 3 + 2] = base[2]; }
        }
        const v = st.v[i];
        set(out, i, st.c[i * 3] * v, st.c[i * 3 + 1] * v, st.c[i * 3 + 2] * v);
      }
    },
  },

  rain: {
    name: 'مطر رقمي',
    params: [
      { k: 'color', type: 'color', d: '#00ff40', label: 'اللون' },
      { k: 'speed', type: 'range', min: 1, max: 60, step: 1, d: 15, label: 'السرعة' },
      { k: 'trail', type: 'range', min: 0.5, max: 10, step: 0.1, d: 3, label: 'طول الذيل' },
      { k: 'dir', type: 'select', options: [['down', 'لأسفل'], ['up', 'لأعلى']], d: 'down', label: 'الاتجاه' },
    ],
    render(out, { w, h, dt, p, st }) {
      if (!st.trail || st.trail.length !== w * h) {
        st.trail = new Float32Array(w * h);
        st.drops = Array.from({ length: w }, () => ({ y: -Math.random() * h, s: 0.5 + Math.random() }));
      }
      const T = st.trail, c = hex(p.color);
      for (let i = 0; i < T.length; i++) T[i] *= Math.exp(-dt * (10 / p.trail));
      for (let x = 0; x < w; x++) {
        const d = st.drops[x];
        d.y += p.speed * d.s * dt;
        if (d.y > h + 2) { d.y = -Math.random() * h; d.s = 0.5 + Math.random(); }
        const yy = Math.floor(d.y);
        if (yy >= 0 && yy < h) T[(p.dir === 'up' ? h - 1 - yy : yy) * w + x] = 1;
      }
      for (let i = 0; i < w * h; i++) {
        const v = T[i], white = v > 0.95 ? 0.6 : 0;
        set(out, i, Math.min(1, c[0] * v + white), Math.min(1, c[1] * v + white), Math.min(1, c[2] * v + white));
      }
    },
  },

  strobe: {
    name: 'ستروب',
    params: [
      { k: 'color', type: 'color', d: '#ffffff', label: 'اللون' },
      { k: 'rate', type: 'range', min: 0.5, max: 25, step: 0.1, d: 8, label: 'التردد (Hz)' },
      { k: 'duty', type: 'range', min: 0.02, max: 0.9, step: 0.01, d: 0.15, label: 'مدة الوميض' },
      { k: 'sync', type: 'select', options: [['off', 'حر (بالتردد)'], ['1', 'مرة كل ضربة'], ['2', 'مرتين كل ضربة'], ['4', '4 كل ضربة'], ['0.5', 'كل ضربتين']], d: 'off', label: 'مع الإيقاع' },
    ],
    render(out, { w, h, t, p, beat }) {
      const phase = p.sync !== 'off' && beat ? (beat.pos * Number(p.sync)) % 1 : (t * p.rate) % 1;
      const on = phase < p.duty;
      const [r, g, b] = on ? hex(p.color) : [0, 0, 0];
      for (let i = 0; i < w * h; i++) set(out, i, r, g, b);
    },
  },

  text: {
    name: 'نص متحرك',
    params: [
      { k: 'text', type: 'text', d: 'مرحبا LED', label: 'النص (Enter = سطر جديد)' },
      { k: 'font', type: 'select', options: FONTS, d: 'cairo', label: 'الخط' },
      { k: 'anim', type: 'select', options: TEXT_ANIMS, d: 'scroll', label: 'الحركة' },
      { k: 'color', type: 'color', d: '#ffd000', label: 'اللون' },
      { k: 'speed', type: 'range', min: -60, max: 60, step: 1, d: -15, label: 'السرعة (بكسل/ث)' },
      { k: 'hold', type: 'range', min: 0, max: 20, step: 0.5, d: 3, label: 'مدة الوقوف (ث)', when: (p) => ['enterstop', 'typewriter'].includes(p.anim) },
      { k: 'size', type: 'range', min: 0.4, max: 1.2, step: 0.01, d: 0.82, label: 'حجم الحروف' },
      { k: 'area', type: 'select', options: AREAS, d: 'full', label: 'المكان' },
      { k: 'edge', type: 'select', options: EDGES, d: 'none', label: 'إطار / ظل' },
      { k: 'edgeColor', type: 'color', d: '#ff0000', label: 'لون الإطار', when: (p) => p.edge && p.edge !== 'none' },
      { k: 'rainbow', type: 'bool', d: false, label: 'ألوان متغيرة' },
      PAL_PARAM,
      { k: 'bitmap', type: 'hidden', d: null },
    ],
    render(out, { w, h, t, p, st }) {
      out.fill(0);
      const bm = p.bitmap, data = decoded(st, 'bm', bm);
      if (!data) return;
      const [y0, y1] = areaRows(p.area, h);
      const img = splitPlanes(bm, data);
      const k = bm.h / (y1 - y0), tw = bm.w / k;
      const chars = (bm.lines || []).reduce((n, l) => n + l.cuts.length - 1, 0) || String(p.text || '').length;
      const anim = p.anim || 'scroll';
      const pos = textMotion(anim, t, p.speed ?? -15, p.hold ?? 3, tw, w, y1 - y0, chars);
      // النص الأعرض من الشاشة في الحركات الثابتة بيصغر علشان يبان كله
      if (anim !== 'scroll' && anim !== 'wave') { const fit = Math.min(1, (w - 2) / tw); pos.scale *= fit; if (anim !== 'enterstop') pos.x = (w - tw) / 2; }
      const c = hex(p.color);
      const colorAt = p.rainbow ? (x) => palColor(p.pal, x / w + t * 0.2) : () => c;
      blitText(out, w, y0, y1, img, k, pos, colorAt, hex(p.edgeColor || '#ff0000'), revealFn(bm, pos.reveal));
    },
  },

  clock: {
    name: 'ساعة وتاريخ ومواقيت صلاة',
    params: [
      { k: 'mode', type: 'select', options: CLOCK_MODES, d: 'time', label: 'يعرض' },
      { k: 'h12', type: 'bool', d: true, label: 'نظام 12 ساعة', when: (p) => !['date', 'hijri', 'countdown'].includes(p.mode) },
      { k: 'digits', type: 'select', options: [['ar', 'أرقام عربية ١٢٣'], ['en', 'أرقام 123']], d: 'ar', label: 'الأرقام' },
      { k: 'lang', type: 'select', options: [['ar', 'عربي'], ['en', 'English']], d: 'ar', label: 'اللغة' },
      { k: 'font', type: 'select', options: FONTS, d: 'cairo', label: 'الخط' },
      { k: 'color', type: 'color', d: '#00e0ff', label: 'اللون' },
      { k: 'size', type: 'range', min: 0.4, max: 1.2, step: 0.01, d: 0.82, label: 'حجم الحروف' },
      { k: 'area', type: 'select', options: AREAS, d: 'full', label: 'المكان' },
      { k: 'edge', type: 'select', options: EDGES, d: 'none', label: 'إطار / ظل' },
      { k: 'edgeColor', type: 'color', d: '#ff0000', label: 'لون الإطار', when: (p) => p.edge && p.edge !== 'none' },
      { k: 'speed', type: 'range', min: -60, max: 60, step: 1, d: -15, label: 'سرعة الشريط' },
      { k: 'rainbow', type: 'bool', d: false, label: 'ألوان متغيرة' },
      PAL_PARAM,
      { k: 'lat', type: 'number', d: 30.0444, step: 0.0001, label: 'خط العرض', when: (p) => ['next', 'countdown', 'prayers'].includes(p.mode) },
      { k: 'lon', type: 'number', d: 31.2357, step: 0.0001, label: 'خط الطول', when: (p) => ['next', 'countdown', 'prayers'].includes(p.mode) },
      { k: 'method', type: 'select', options: PRAYER_METHODS, d: 'egypt', label: 'طريقة الحساب', when: (p) => ['next', 'countdown', 'prayers'].includes(p.mode) },
      { k: 'asr', type: 'select', options: [['shafi', 'العصر: الجمهور'], ['hanafi', 'العصر: الحنفي']], d: 'shafi', label: 'حساب العصر', when: (p) => ['next', 'countdown', 'prayers'].includes(p.mode) },
      { k: 'hadj', type: 'range', min: -2, max: 2, step: 1, d: 0, label: 'تعديل الهجري (أيام)', when: (p) => p.mode === 'hijri' },
      { k: 'cycle', type: 'range', min: 2, max: 15, step: 1, d: 4, label: 'تبديل المواقيت كل (ث)', when: (p) => p.mode === 'prayers' },
      { k: 'atlas', type: 'hidden', d: null },
    ],
    render(out, { w, h, t, p, st }) {
      out.fill(0);
      const at = p.atlas, data = decoded(st, 'at', at);
      if (!data || !at.boxes) return;
      const [y0, y1] = areaRows(p.area, h);
      const src = splitPlanes(at, data);
      // نركّب الكلام مرة كل ثانية بس
      const now = new Date(), sec = Math.floor(now.getTime() / 1000);
      if (st.clkSec !== sec || st.clkSrc !== st.atSrc || st.clkMode !== p.mode) {
        st.clkSec = sec; st.clkSrc = st.atSrc; st.clkMode = p.mode;
        const glyphs = clockGlyphs(clockRuns(p, now), at, p.digits);
        const gap = at.space || Math.ceil(at.h / 4);
        const W = Math.max(1, glyphs.reduce((s, g) => s + (g ? g[1] + (at.kern || 0) : gap - (at.kern || 0)), 0));
        if (!st.clk || st.clk.w !== W || st.clk.h !== at.h) st.clk = { w: W, h: at.h, fill: new Uint8Array(W * at.h), edge: src.edge ? new Uint8Array(W * at.h) : null };
        const img = st.clk;
        img.fill.fill(0); if (img.edge) img.edge.fill(0);
        let x = 0;
        for (const g of glyphs) {
          if (!g) { x += gap - (at.kern || 0); continue; }
          for (let y = 0; y < at.h; y++) {
            const so = y * at.w + g[0], d = y * W + x;
            img.fill.set(src.fill.subarray(so, so + g[1]), d);
            if (img.edge && src.edge) img.edge.set(src.edge.subarray(so, so + g[1]), d);
          }
          x += g[1] + (at.kern || 0);
        }
      }
      const img = st.clk, k = at.h / (y1 - y0), tw = img.w / k;
      const anim = tw > w + 1 && p.speed !== 0 ? 'scroll' : 'static';
      const pos = textMotion(anim, t, p.speed ?? -15, 0, tw, w, y1 - y0, 1);
      const c = hex(p.color);
      const colorAt = p.rainbow ? (x) => palColor(p.pal, x / w + t * 0.2) : () => c;
      blitText(out, w, y0, y1, img, k, pos, colorAt, hex(p.edgeColor || '#ff0000'), null);
    },
  },

  image: {
    name: 'صورة',
    params: [
      { k: 'image', type: 'image', d: null, label: 'الصورة' },
      { k: 'scrollX', type: 'range', min: -40, max: 40, step: 1, d: 0, label: 'تحريك أفقي' },
      { k: 'scrollY', type: 'range', min: -40, max: 40, step: 1, d: 0, label: 'تحريك رأسي' },
    ],
    render(out, { w, h, t, p, st }) {
      out.fill(0);
      const im = p.image, data = decoded(st, 'img', im);
      if (!data) return;
      const ox = t * p.scrollX, oy = t * p.scrollY;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let u = ((x - ox) / w) % 1, v = ((y - oy) / h) % 1;
        if (u < 0) u += 1; if (v < 0) v += 1;
        const j = (Math.floor(v * im.h) * im.w + Math.floor(u * im.w)) * 3;
        set(out, y * w + x, data[j] / 255, data[j + 1] / 255, data[j + 2] / 255);
      }
    },
  },

  equalizer: {
    name: 'إكولايزر (صوت)',
    params: [
      { k: 'c1', type: 'color', d: '#00ff00', label: 'لون الأسفل' },
      { k: 'c2', type: 'color', d: '#ff0000', label: 'لون الأعلى' },
      { k: 'gain', type: 'range', min: 0.2, max: 5, step: 0.1, d: 1.5, label: 'الحساسية' },
      { k: 'mirror', type: 'bool', d: false, label: 'مرآة من المنتصف' },
    ],
    render(out, { w, h, p, audio, st }) {
      const bands = audio.bands || [];
      const n = bands.length || 16;
      if (!st.peak || st.peak.length !== w) st.peak = new Float32Array(w);
      const A = hex(p.c1), B = hex(p.c2);
      out.fill(0);
      for (let x = 0; x < w; x++) {
        const lvl = clamp01((bands[Math.min(n - 1, Math.floor((x / w) * n))] || 0) * p.gain);
        st.peak[x] = Math.max(lvl, st.peak[x] * 0.9);
        const v = st.peak[x];
        for (let y = 0; y < h; y++) {
          let pos;
          if (p.mirror) pos = Math.abs(y - (h - 1) / 2) / (h / 2);
          else pos = (h - 1 - y) / h;
          if (pos > v) continue;
          const k = clamp01(pos);
          set(out, y * w + x, lerp(A[0], B[0], k), lerp(A[1], B[1], k), lerp(A[2], B[2], k));
        }
      }
    },
  },

  soundpulse: {
    name: 'نبض الصوت',
    params: [
      { k: 'color', type: 'color', d: '#ff0060', label: 'اللون' },
      { k: 'band', type: 'select', options: [['bass', 'باص'], ['mid', 'متوسط'], ['treble', 'حاد'], ['level', 'الكل']], d: 'bass', label: 'الترددات' },
      { k: 'gain', type: 'range', min: 0.2, max: 5, step: 0.1, d: 1.5, label: 'الحساسية' },
      { k: 'hueShift', type: 'bool', d: false, label: 'تغيير اللون مع الإيقاع' },
    ],
    render(out, { w, h, t, p, audio, st }) {
      const v = clamp01((audio[p.band] || 0) * p.gain);
      st.v = Math.max(v, (st.v || 0) * 0.85);
      const c = p.hueShift ? hsv(t * 0.1 + st.v * 0.3, 1, 1) : hex(p.color);
      for (let i = 0; i < w * h; i++) set(out, i, c[0] * st.v, c[1] * st.v, c[2] * st.v);
    },
  },
  beatflash: {
    name: 'وميض الإيقاع',
    params: [
      { k: 'c1', type: 'color', d: '#ff0050', label: 'اللون 1' },
      { k: 'c2', type: 'color', d: '#00b4ff', label: 'اللون 2' },
      { k: 'every', type: 'select', options: [['1', 'كل ضربة'], ['2', 'كل ضربتين'], ['4', 'كل مازورة (4)']], d: '1', label: 'التكرار' },
      { k: 'decay', type: 'range', min: 0.5, max: 12, step: 0.1, d: 4, label: 'سرعة الانطفاء' },
      { k: 'alternate', type: 'bool', d: true, label: 'تبديل اللونين' },
    ],
    render(out, { w, h, p, beat }) {
      const B = beat || { pos: 0 }, every = Number(p.every) || 1;
      const n = Math.floor(B.pos / every), local = (B.pos / every) % 1;
      const k = Math.exp(-local * p.decay);
      const c = p.alternate && n % 2 ? hex(p.c2) : hex(p.c1);
      for (let i = 0; i < w * h; i++) set(out, i, c[0] * k, c[1] * k, c[2] * k);
    },
  },

  beatbars: {
    name: 'أعمدة الإيقاع',
    params: [
      { k: 'color', type: 'color', d: '#ffffff', label: 'اللون' },
      { k: 'count', type: 'range', min: 2, max: 16, step: 1, d: 4, label: 'عدد الأعمدة' },
      { k: 'dir', type: 'select', options: [['h', 'أفقي'], ['v', 'رأسي']], d: 'h', label: 'الاتجاه' },
      { k: 'order', type: 'select', options: [['seq', 'بالترتيب'], ['bounce', 'ذهاب وعودة'], ['random', 'عشوائي']], d: 'seq', label: 'الترتيب' },
      { k: 'decay', type: 'range', min: 0, max: 12, step: 0.1, d: 3, label: 'سرعة الانطفاء' },
      { k: 'rainbow', type: 'bool', d: false, label: 'ألوان متغيرة' },
      PAL_PARAM,
    ],
    render(out, { w, h, p, beat }) {
      const B = beat || { pos: 0 }, n = Math.max(1, Math.round(p.count));
      const cnt = Math.floor(B.pos), k = Math.exp(-(B.pos % 1) * p.decay);
      let idx;
      if (p.order === 'bounce') { const m = Math.max(1, 2 * n - 2); const q = cnt % m; idx = q < n ? q : m - q; }
      else if (p.order === 'random') idx = Math.floor(Math.abs(Math.sin(cnt * 12.9898) * 43758.5453) % n);
      else idx = cnt % n;
      const c = p.rainbow ? palColor(p.pal, cnt * 0.618) : hex(p.color);
      out.fill(0);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const bar = Math.floor(((p.dir === 'v' ? y / h : x / w)) * n);
        if (bar === idx) set(out, y * w + x, c[0] * k, c[1] * k, c[2] * k);
      }
    },
  },

  shapes: {
    name: 'أشكال',
    params: [
      { k: 'shape', type: 'select', options: [['circle', 'دايرة'], ['square', 'مربع'], ['triangle', 'مثلث'], ['star', 'نجمة'], ['heart', 'قلب'], ['diamond', 'معيّن']], d: 'star', label: 'الشكل' },
      { k: 'color', type: 'color', d: '#ffd000', label: 'اللون' },
      { k: 'size', type: 'range', min: 0.05, max: 1.5, step: 0.01, d: 0.7, label: 'الحجم' },
      { k: 'spin', type: 'range', min: -2, max: 2, step: 0.01, d: 0.2, label: 'سرعة الدوران' },
      { k: 'pulse', type: 'range', min: 0, max: 1, step: 0.01, d: 0.2, label: 'النبض' },
      { k: 'fill', type: 'bool', d: true, label: 'مليان' },
      { k: 'line', type: 'range', min: 0.02, max: 0.4, step: 0.01, d: 0.1, label: 'سُمك الحدود', when: (p) => !p.fill },
      { k: 'rainbow', type: 'bool', d: false, label: 'ألوان متغيرة' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, p }) {
      const cx = (w - 1) / 2, cy = (h - 1) / 2, R = (Math.min(w, h) / 2) * p.size * (1 + p.pulse * 0.3 * Math.sin(t * TAU));
      const a = t * p.spin * TAU, ca = Math.cos(a), sa = Math.sin(a), inv = 1 / Math.max(0.5, R), aa = 1.2 * inv;
      const sd = SHAPE_SDF[p.shape] || SHAPE_SDF.circle;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (x - cx) * inv, dy = (y - cy) * inv;
        const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        const d = sd(u, v);
        const k = p.fill ? clamp01(0.5 - d / aa) : clamp01(0.5 - (Math.abs(d) - p.line / 2) / aa);
        const c = p.rainbow ? palColor(p.pal, Math.atan2(v, u) / TAU + t * 0.2) : hex(p.color);
        set(out, y * w + x, c[0] * k, c[1] * k, c[2] * k);
      }
    },
  },

  metaballs: {
    name: 'فقاعات سايحة',
    params: [
      { k: 'count', type: 'range', min: 2, max: 12, step: 1, d: 5, label: 'العدد' },
      { k: 'speed', type: 'range', min: 0, max: 3, step: 0.01, d: 0.6, label: 'السرعة' },
      { k: 'size', type: 'range', min: 0.05, max: 0.6, step: 0.01, d: 0.22, label: 'الحجم' },
      { k: 'glow', type: 'range', min: 0, max: 1, step: 0.01, d: 0.4, label: 'التوهج' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, p }) {
      const n = Math.round(p.count), tt = t * p.speed, r = p.size * Math.min(w, h), r2 = r * r;
      const bx = new Float32Array(n), by = new Float32Array(n);
      for (let q = 0; q < n; q++) {
        bx[q] = (0.5 + 0.42 * Math.sin(tt * (0.6 + q * 0.13) + q * 2.1)) * (w - 1);
        by[q] = (0.5 + 0.42 * Math.cos(tt * (0.5 + q * 0.17) + q * 1.3)) * (h - 1);
      }
      const L = palLut(p.pal);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let f = 0;
        for (let q = 0; q < n; q++) { const dx = x - bx[q], dy = y - by[q]; f += r2 / (dx * dx + dy * dy + 0.5); }
        const g = clamp01(f), inside = clamp01((f - 1) * 4), k = Math.max(inside, g * g * g * p.glow);
        const j = hueIndex(x / w * 0.35 + y / h * 0.15 + tt * 0.05), o = (y * w + x) * 3;
        out[o] = L[j] * k; out[o + 1] = L[j + 1] * k; out[o + 2] = L[j + 2] * k;
      }
    },
  },

  fireworks: {
    name: 'صواريخ',
    params: [
      { k: 'rate', type: 'range', min: 0.1, max: 5, step: 0.05, d: 1, label: 'صواريخ في الثانية' },
      { k: 'size', type: 'range', min: 0.1, max: 1, step: 0.01, d: 0.4, label: 'حجم الانفجار' },
      { k: 'gravity', type: 'range', min: 0, max: 2, step: 0.01, d: 0.5, label: 'الجاذبية' },
      { k: 'trail', type: 'range', min: 0.5, max: 12, step: 0.1, d: 4, label: 'سرعة الانطفاء' },
      { k: 'beat', type: 'bool', d: false, label: 'صاروخ مع كل ضربة' },
      PAL_PARAM,
    ],
    render(out, { w, h, dt, p, st, beat }) {
      const n = w * h;
      if (!st.buf || st.buf.length !== n * 3) { st.buf = new Float32Array(n * 3); st.parts = []; st.rockets = []; st.lastBeat = -1; }
      const B = st.buf, decay = Math.exp(-p.trail * dt), S = Math.min(w, h);
      for (let i = 0; i < B.length; i++) B[i] *= decay;
      let launch = !p.beat && Math.random() < p.rate * dt;
      if (p.beat && beat && beat.count !== st.lastBeat) { if (st.lastBeat >= 0) launch = true; st.lastBeat = beat.count; }
      if (launch && st.rockets.length < 8) {
        st.rockets.push({ x: (0.15 + Math.random() * 0.7) * (w - 1), y: h - 1, vy: -(0.6 + Math.random() * 0.4) * h * 1.3, top: (0.15 + Math.random() * 0.4) * h, hue: Math.random() });
      }
      const g = p.gravity * h * 0.8;
      st.rockets = st.rockets.filter((r) => {
        r.y += r.vy * dt;
        if (r.y <= r.top) {
          const cnt = 14 + Math.floor(S * 1.5), sp = p.size * S * 2;
          for (let q = 0; q < cnt && st.parts.length < 600; q++) {
            const a = Math.random() * TAU, v = sp * (0.4 + Math.random() * 0.6);
            st.parts.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c: palColor(p.pal, r.hue + Math.random() * 0.08) });
          }
          return false;
        }
        plot(B, w, h, r.x, r.y, 1, 0.8, 0.5, 1);
        return true;
      });
      st.parts = st.parts.filter((q) => {
        q.vy += g * dt; q.vx *= 0.98; q.vy *= 0.98; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt * 0.7;
        if (q.life <= 0) return false;
        plot(B, w, h, q.x, q.y, q.c[0], q.c[1], q.c[2], q.life);
        return true;
      });
      for (let i = 0; i < B.length; i++) out[i] = B[i] < 1 ? B[i] : 1;
    },
  },

  swarm: {
    name: 'سرب',
    params: [
      { k: 'count', type: 'range', min: 1, max: 60, step: 1, d: 20, label: 'العدد' },
      { k: 'speed', type: 'range', min: 0.1, max: 5, step: 0.05, d: 1, label: 'السرعة' },
      { k: 'trail', type: 'range', min: 0.5, max: 20, step: 0.1, d: 5, label: 'سرعة الانطفاء' },
      { k: 'color', type: 'color', d: '#00e0ff', label: 'اللون' },
      { k: 'rainbow', type: 'bool', d: true, label: 'ألوان متغيرة' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, dt, p, st }) {
      const n = w * h, N = Math.round(p.count);
      if (!st.buf || st.buf.length !== n * 3) { st.buf = new Float32Array(n * 3); st.b = []; }
      while (st.b.length < N) st.b.push({ x: Math.random() * w, y: Math.random() * h, vx: Math.random() - 0.5, vy: Math.random() - 0.5, h: Math.random() });
      st.b.length = N;
      const B = st.buf, decay = Math.exp(-p.trail * dt), S = Math.max(w, h) * 0.25 * p.speed;
      for (let i = 0; i < B.length; i++) B[i] *= decay;
      // الهدف بيلف في الشاشة، والسرب بيتبعه وبيتجمع
      const tx = (0.5 + 0.4 * Math.sin(t * 0.7 * p.speed)) * w, ty = (0.5 + 0.4 * Math.sin(t * 1.1 * p.speed + 1)) * h;
      let mx = 0, my = 0; for (const b of st.b) { mx += b.x; my += b.y; } mx /= N || 1; my /= N || 1;
      const base = hex(p.color);
      for (const b of st.b) {
        b.vx += ((tx - b.x) * 0.6 + (mx - b.x) * 0.3 + (Math.random() - 0.5) * w * 0.8) * dt;
        b.vy += ((ty - b.y) * 0.6 + (my - b.y) * 0.3 + (Math.random() - 0.5) * h * 0.8) * dt;
        const v = Math.hypot(b.vx, b.vy); if (v > S) { b.vx *= S / v; b.vy *= S / v; }
        b.x += b.vx * dt * 2; b.y += b.vy * dt * 2;
        if (b.x < 0 || b.x > w - 1) { b.vx = -b.vx * 0.5; b.x = Math.max(0, Math.min(w - 1, b.x)); }
        if (b.y < 0 || b.y > h - 1) { b.vy = -b.vy * 0.5; b.y = Math.max(0, Math.min(h - 1, b.y)); }
        const c = p.rainbow ? palColor(p.pal, b.h + t * 0.05) : base;
        plot(B, w, h, b.x, b.y, c[0], c[1], c[2], 1);
      }
      for (let i = 0; i < B.length; i++) out[i] = B[i] < 1 ? B[i] : 1;
    },
  },

  spiral: {
    name: 'دوامة',
    params: [
      { k: 'arms', type: 'range', min: 1, max: 12, step: 1, d: 3, label: 'عدد الأذرع' },
      { k: 'twist', type: 'range', min: -10, max: 10, step: 0.1, d: 3, label: 'اللفّ' },
      { k: 'speed', type: 'range', min: -3, max: 3, step: 0.01, d: 0.5, label: 'السرعة' },
      { k: 'sharp', type: 'range', min: 0, max: 1, step: 0.01, d: 0.3, label: 'الحدّة' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, p }) {
      const cx = (w - 1) / 2, cy = (h - 1) / 2, m = 1 / Math.max(1, Math.min(w, h) / 2), L = palLut(p.pal), arms = Math.round(p.arms);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) * m, a = Math.atan2(dy, dx);
        let k = 0.5 + 0.5 * Math.sin(arms * a + r * p.twist * TAU / 2 - t * p.speed * TAU);
        if (p.sharp > 0) k = lerp(k, k > 0.5 ? 1 : 0, p.sharp);
        const j = hueIndex(a / TAU + r * 0.3 + t * 0.05), o = (y * w + x) * 3;
        out[o] = L[j] * k; out[o + 1] = L[j + 1] * k; out[o + 2] = L[j + 2] * k;
      }
    },
  },

  radar: {
    name: 'رادار',
    params: [
      { k: 'color', type: 'color', d: '#00ff60', label: 'اللون' },
      { k: 'speed', type: 'range', min: -3, max: 3, step: 0.01, d: 0.5, label: 'لفّات في الثانية' },
      { k: 'tail', type: 'range', min: 0.02, max: 1, step: 0.01, d: 0.3, label: 'طول الذيل' },
      { k: 'rings', type: 'bool', d: true, label: 'دواير' },
      { k: 'blips', type: 'bool', d: true, label: 'نقط بتظهر' },
    ],
    render(out, { w, h, t, dt, p, st }) {
      const cx = (w - 1) / 2, cy = (h - 1) / 2, R = Math.max(1, Math.min(w, h) / 2), c = hex(p.color);
      const sweep = (((t * p.speed) % 1) + 1) % 1, dirn = p.speed >= 0 ? 1 : -1;
      if (!st.blips) st.blips = [];
      if (p.blips && Math.random() < 0.8 * dt) st.blips.push({ a: Math.random(), r: 0.2 + Math.random() * 0.75, life: 0 });
      st.blips = st.blips.filter((b) => b.life < 3).slice(-12);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) / R;
        const a = (Math.atan2(dy, dx) / TAU + 1) % 1;
        let behind = ((sweep - a) * dirn + 2) % 1, k = behind < p.tail ? 1 - behind / p.tail : 0;
        if (r > 1.02) k = 0;
        if (p.rings) { const ring = Math.abs(r * 3 - Math.round(r * 3)); if (ring < 0.08 && r < 1.02) k = Math.max(k, 0.25); }
        if (p.blips) for (const b of st.blips) {
          const bx = cx + Math.cos(b.a * TAU) * b.r * R, by = cy + Math.sin(b.a * TAU) * b.r * R;
          const age = ((sweep - b.a) * dirn + 2) % 1;
          const d = Math.hypot(x - bx, y - by); if (d < 1.2) k = Math.max(k, (1 - d / 1.2) * (1 - age));
        }
        set(out, y * w + x, c[0] * k, c[1] * k, c[2] * k);
      }
      for (const b of st.blips) b.life += dt;
    },
  },

  ripples: {
    name: 'نقط مية',
    params: [
      { k: 'rate', type: 'range', min: 0.1, max: 8, step: 0.05, d: 1.5, label: 'نقط في الثانية' },
      { k: 'speed', type: 'range', min: 1, max: 60, step: 1, d: 12, label: 'سرعة الموجة' },
      { k: 'width', type: 'range', min: 0.5, max: 6, step: 0.1, d: 1.5, label: 'السُمك' },
      { k: 'life', type: 'range', min: 0.3, max: 5, step: 0.1, d: 1.6, label: 'العمر' },
      { k: 'beat', type: 'bool', d: false, label: 'نقطة مع كل ضربة' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, dt, p, st, beat }) {
      if (!st.drops) { st.drops = []; st.lastBeat = -1; }
      let add = !p.beat && Math.random() < p.rate * dt;
      if (p.beat && beat && beat.count !== st.lastBeat) { if (st.lastBeat >= 0) add = true; st.lastBeat = beat.count; }
      if (add && st.drops.length < 24) st.drops.push({ x: Math.random() * (w - 1), y: Math.random() * (h - 1), t0: t, c: palColor(p.pal, Math.random()) });
      st.drops = st.drops.filter((d) => t - d.t0 < p.life && t >= d.t0);
      const inv = 1 / p.width;
      out.fill(0);
      for (const d of st.drops) {
        const age = t - d.t0, R = age * p.speed, fade = 1 - age / p.life;
        const x0 = Math.max(0, Math.floor(d.x - R - p.width)), x1 = Math.min(w - 1, Math.ceil(d.x + R + p.width));
        const y0 = Math.max(0, Math.floor(d.y - R - p.width)), y1 = Math.min(h - 1, Math.ceil(d.y + R + p.width));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const k = (1 - Math.abs(Math.hypot(x - d.x, y - d.y) - R) * inv) * fade;
          if (k <= 0) continue;
          const o = (y * w + x) * 3;
          out[o] = Math.min(1, out[o] + d.c[0] * k); out[o + 1] = Math.min(1, out[o + 1] + d.c[1] * k); out[o + 2] = Math.min(1, out[o + 2] + d.c[2] * k);
        }
      }
    },
  },

  clouds: {
    name: 'سحاب ودخان',
    params: [
      { k: 'scale', type: 'range', min: 0.2, max: 5, step: 0.05, d: 1.2, label: 'الحجم' },
      { k: 'speed', type: 'range', min: 0, max: 3, step: 0.01, d: 0.3, label: 'السرعة' },
      { k: 'detail', type: 'range', min: 1, max: 5, step: 1, d: 3, label: 'التفاصيل' },
      { k: 'contrast', type: 'range', min: 0.2, max: 3, step: 0.05, d: 1.2, label: 'التباين' },
      { k: 'mode', type: 'select', options: [['pal', 'ألوان الباليتة'], ['bright', 'إضاءة بس']], d: 'pal', label: 'الشكل' },
      { k: 'color', type: 'color', d: '#ffffff', label: 'اللون', when: (p) => p.mode === 'bright' },
      PAL_PARAM,
    ],
    render(out, { w, h, t, p }) {
      const s = (p.scale * 4) / Math.max(w, h), z = t * p.speed, oct = Math.round(p.detail), L = palLut(p.pal), c = hex(p.color);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let v = 0, amp = 0.5, f = 1;
        for (let o = 0; o < oct; o++) { v += amp * noise3(x * s * f + z * 0.7, y * s * f, z + o * 7.1); amp *= 0.5; f *= 2; }
        v = clamp01(0.5 + (v - 0.5) * p.contrast * 1.6);
        const o = (y * w + x) * 3;
        if (p.mode === 'bright') { out[o] = c[0] * v; out[o + 1] = c[1] * v; out[o + 2] = c[2] * v; }
        else { const j = hueIndex(v * 0.8 + z * 0.05); out[o] = L[j]; out[o + 1] = L[j + 1]; out[o + 2] = L[j + 2]; }
      }
    },
  },

  // ---------- مؤثرات 3D (بتشتغل على كل الحجم؛ في الشاشة العادية بتبان كقطاع) ----------
  sphere3d: {
    name: '3D كرة',
    dim3: true,
    params: [
      { k: 'speed', type: 'range', min: 0, max: 3, step: 0.01, d: 0.5, label: 'السرعة' },
      { k: 'size', type: 'range', min: 0.1, max: 1.5, step: 0.01, d: 0.9, label: 'الحجم' },
      { k: 'shell', type: 'range', min: 0.05, max: 1, step: 0.01, d: 0.25, label: 'سُمك القشرة' },
      { k: 'pulse', type: 'bool', d: true, label: 'بتكبر وتصغر' },
      PAL_PARAM,
    ],
    render(out, { w, h, d = 1, t, p }) {
      const cx = (w - 1) / 2, cy = (h - 1) / 2, cz = (d - 1) / 2, R0 = Math.max(w, h, d) / 2;
      const R = R0 * p.size * (p.pulse ? 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * p.speed * TAU)) : 1);
      const sh = Math.max(0.5, p.shell * R0), L = palLut(p.pal);
      for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const r = Math.hypot(x - cx, y - cy, (z - cz) * (d > 1 ? 1 : 0));
        const k = clamp01(1 - Math.abs(r - R) / sh);
        const j = hueIndex(r / (R0 * 2) + t * 0.1), o = ((z * h + y) * w + x) * 3;
        out[o] = L[j] * k; out[o + 1] = L[j + 1] * k; out[o + 2] = L[j + 2] * k;
      }
    },
  },

  plane3d: {
    name: '3D سطح بيلف',
    dim3: true,
    params: [
      { k: 'speed', type: 'range', min: -3, max: 3, step: 0.01, d: 0.4, label: 'السرعة' },
      { k: 'spin', type: 'range', min: -2, max: 2, step: 0.01, d: 0.15, label: 'سرعة الدوران' },
      { k: 'width', type: 'range', min: 0.3, max: 6, step: 0.1, d: 1.2, label: 'السُمك' },
      { k: 'color', type: 'color', d: '#00c8ff', label: 'اللون' },
      { k: 'rainbow', type: 'bool', d: false, label: 'ألوان متغيرة' },
      PAL_PARAM,
    ],
    render(out, { w, h, d = 1, t, p }) {
      const a = t * p.spin * TAU, b = t * p.spin * 0.7 * TAU;
      const nx = Math.cos(a) * Math.cos(b), ny = Math.sin(b), nz = Math.sin(a) * Math.cos(b);
      const cx = (w - 1) / 2, cy = (h - 1) / 2, cz = (d - 1) / 2, span = Math.hypot(w, h, d) / 2;
      const pos = Math.sin(t * p.speed * TAU) * span, inv = 1 / p.width;
      const c = p.rainbow ? palColor(p.pal, t * 0.1) : hex(p.color);
      for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dist = (x - cx) * nx + (y - cy) * ny + (z - cz) * nz - pos;
        const k = clamp01(1 - Math.abs(dist) * inv), o = ((z * h + y) * w + x) * 3;
        out[o] = c[0] * k; out[o + 1] = c[1] * k; out[o + 2] = c[2] * k;
      }
    },
  },

  noise3d: {
    name: '3D سحاب',
    dim3: true,
    params: [
      { k: 'scale', type: 'range', min: 0.2, max: 5, step: 0.05, d: 1.5, label: 'الحجم' },
      { k: 'speed', type: 'range', min: 0, max: 3, step: 0.01, d: 0.4, label: 'السرعة' },
      { k: 'contrast', type: 'range', min: 0.2, max: 3, step: 0.05, d: 1.6, label: 'التباين' },
      PAL_PARAM,
    ],
    render(out, { w, h, d = 1, t, p }) {
      const s = (p.scale * 4) / Math.max(w, h, d), tt = t * p.speed, L = palLut(p.pal);
      for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const v0 = 0.65 * noise3(x * s + tt, y * s, z * s + tt * 0.5) + 0.35 * noise3(x * s * 2, y * s * 2 + tt, z * s * 2 + 9);
        const v = clamp01(0.5 + (v0 - 0.5) * p.contrast * 1.6), k = clamp01(v * 1.6 - 0.3);
        const j = hueIndex(v + tt * 0.05), o = ((z * h + y) * w + x) * 3;
        out[o] = L[j] * k; out[o + 1] = L[j + 1] * k; out[o + 2] = L[j + 2] * k;
      }
    },
  },

  rain3d: {
    name: '3D مطر',
    dim3: true,
    params: [
      { k: 'color', type: 'color', d: '#60c0ff', label: 'اللون' },
      { k: 'density', type: 'range', min: 0.05, max: 3, step: 0.05, d: 0.6, label: 'الكثافة' },
      { k: 'speed', type: 'range', min: 1, max: 60, step: 1, d: 14, label: 'السرعة' },
      { k: 'trail', type: 'range', min: 0.5, max: 8, step: 0.1, d: 3, label: 'طول الذيل' },
    ],
    render(out, { w, h, d = 1, dt, p, st }) {
      if (!st.drops) st.drops = [];
      const cols = w * d;
      if (Math.random() < p.density * cols * dt * 0.2 && st.drops.length < 2000) {
        st.drops.push({ x: Math.floor(Math.random() * w), z: Math.floor(Math.random() * d), y: -1, v: p.speed * (0.7 + Math.random() * 0.6) });
      }
      const c = hex(p.color);
      out.fill(0);
      st.drops = st.drops.filter((q) => {
        q.y += q.v * dt;
        for (let i = 0; i < Math.ceil(p.trail) + 1; i++) {
          const y = Math.floor(q.y) - i;
          if (y < 0 || y >= h) continue;
          const k = clamp01(1 - i / p.trail), o = ((q.z * h + y) * w + q.x) * 3;
          out[o] = Math.max(out[o], c[0] * k); out[o + 1] = Math.max(out[o + 1], c[1] * k); out[o + 2] = Math.max(out[o + 2], c[2] * k);
        }
        return q.y - p.trail < h;
      });
    },
  },

  video: {
    name: 'فيديو / كاميرا',
    params: [
      { k: 'source', type: 'video', d: null, label: 'المصدر' },
      { k: 'mirror', type: 'bool', d: false, label: 'عكس أفقي' },
      { k: 'gain', type: 'range', min: 0, max: 2, step: 0.01, d: 1, label: 'الإضاءة' },
    ],
    render(out, { w, h, p, inputs }) {
      const v = inputs && inputs.video;
      if (!v) { out.fill(0); return; }
      for (let y = 0; y < h; y++) {
        const sy = Math.min(v.h - 1, Math.floor((y / h) * v.h));
        for (let x = 0; x < w; x++) {
          const xx = p.mirror ? w - 1 - x : x;
          const j = (sy * v.w + Math.min(v.w - 1, Math.floor((xx / w) * v.w))) * 3;
          set(out, y * w + x, clamp01((v.data[j] / 255) * p.gain), clamp01((v.data[j + 1] / 255) * p.gain), clamp01((v.data[j + 2] / 255) * p.gain));
        }
      }
    },
  },

  script: {
    name: 'سكريبت (برمجة)',
    params: [{ k: 'code', type: 'code', d: SCRIPT_SAMPLE, label: 'الكود' }],
    // التنفيذ الفعلي داخل المحرّك في بيئة معزولة (engine/script.js)
    render(out, ctx) {
      if (ctx.runScript) ctx.runScript(out, ctx);
      else out.fill(0);
    },
  },
};

// تفاعل الطبقة مع الإيقاع
export const BEAT_MODES = [
  ['none', 'بدون'], ['pulse', 'نبض كل ضربة'], ['pulse2', 'نبض كل ضربتين'], ['bar', 'نبض كل مازورة'], ['alt', 'ضربة وضربة'],
];

export function beatEnvelope(mode, beat) {
  if (!beat || mode === 'none' || !mode) return 1;
  const pos = beat.pos;
  if (mode === 'pulse') return Math.pow(1 - (pos % 1), 2);
  if (mode === 'pulse2') return Math.pow(1 - ((pos / 2) % 1), 2);
  if (mode === 'bar') return Math.pow(1 - ((pos / 4) % 1), 2);
  if (mode === 'alt') return Math.floor(pos) % 2 ? 0 : 1;
  return 1;
}

export const BLENDS = [
  ['normal', 'عادي'], ['add', 'جمع'], ['max', 'الأفتح'], ['multiply', 'ضرب'], ['subtract', 'طرح'],
  ['mask', 'قناع'], ['maskinv', 'قناع معكوس'],
];

// أنواع الانتقال بين Deck A و Deck B
export const TRANSITIONS = [
  ['fade', 'ذوبان (Crossfade)'], ['wipe-r', 'مسح لليمين'], ['wipe-l', 'مسح لليسار'], ['wipe-d', 'مسح لتحت'], ['wipe-u', 'مسح لفوق'],
  ['iris', 'دايرة من النص'], ['iris-in', 'دايرة للنص'], ['diamond', 'معيّن'], ['clock', 'عقارب الساعة'],
  ['blinds', 'شرائح'], ['dissolve', 'نقط عشوائية'],
];

// خريطة لكل بكسل: إمتى (من 0 لـ 1) البكسل ده يقلب من A لـ B
export function transitionMap(type, w, h) {
  const m = new Float32Array(w * h);
  const cx = (w - 1) / 2, cy = (h - 1) / 2, R = Math.max(1e-6, Math.hypot(cx, cy));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v;
    switch (type) {
      case 'wipe-r': v = x / Math.max(1, w - 1); break;
      case 'wipe-l': v = 1 - x / Math.max(1, w - 1); break;
      case 'wipe-d': v = y / Math.max(1, h - 1); break;
      case 'wipe-u': v = 1 - y / Math.max(1, h - 1); break;
      case 'iris': v = Math.hypot(x - cx, y - cy) / R; break;
      case 'iris-in': v = 1 - Math.hypot(x - cx, y - cy) / R; break;
      case 'diamond': v = (Math.abs(x - cx) + Math.abs(y - cy)) / Math.max(1e-6, cx + cy); break;
      case 'clock': v = (Math.atan2(x - cx, cy - y) / TAU + 1) % 1; break;
      case 'blinds': { const band = Math.max(2, Math.round(h / 6)); v = (y % band) / band; break; }
      case 'dissolve': { const r = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; v = r - Math.floor(r); break; }
      default: v = 0;
    }
    m[y * w + x] = v;
  }
  return m;
}

export function defaultParams(effectId) {
  const fx = EFFECTS[effectId] || EFFECTS.solid;
  const p = {};
  for (const d of fx.params) p[d.k] = d.d;
  return p;
}
