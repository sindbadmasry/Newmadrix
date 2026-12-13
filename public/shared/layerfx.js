// مكان الطبقة جوه الشاشة (Mapping) والفلاتر — مشتركة بين المحرّك والواجهة
// map: { x, y, w, h } كنسبة من الشاشة (0..1)، rot بالدرجات، tile: none|repeat|mirror، flipX، flipY
// filters: [{ type, k }] — k من 0 لـ 1 (قوة الفلتر)

export const DEFAULT_MAP = { x: 0, y: 0, w: 1, h: 1, rot: 0, tile: 'none', flipX: false, flipY: false };
export const TILES = [['none', 'من غير تكرار'], ['repeat', 'تكرار'], ['mirror', 'تكرار بمرآة']];

export const FILTERS = [
  ['blur', 'تنعيم (Blur)'], ['invert', 'عكس الألوان'], ['mirrorX', 'مرآة يمين/شمال'], ['mirrorY', 'مرآة فوق/تحت'],
  ['kaleido', 'كاليدوسكوب'], ['pixelate', 'بكسلات كبيرة'], ['hue', 'إزاحة الألوان'], ['gray', 'أبيض وأسود'],
  ['posterize', 'تقليل الألوان'], ['edges', 'حواف بس'],
];
const FILTER_IDS = new Set(FILTERS.map(([k]) => k));

export const isMapped = (m) => !!m && (m.x !== 0 || m.y !== 0 || m.w !== 1 || m.h !== 1 || m.rot || m.flipX || m.flipY);

export function normMap(m) {
  const n = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  m = m || {};
  return {
    x: n(m.x, 0, -1, 1), y: n(m.y, 0, -1, 1), w: n(m.w, 1, 0.01, 4), h: n(m.h, 1, 0.01, 4),
    rot: n(m.rot, 0, -360, 360), tile: ['repeat', 'mirror'].includes(m.tile) ? m.tile : 'none', flipX: !!m.flipX, flipY: !!m.flipY,
  };
}

export function normFilters(list) {
  return (Array.isArray(list) ? list : []).filter((f) => f && FILTER_IDS.has(f.type)).slice(0, 8)
    .map((f) => ({ type: f.type, k: Math.max(0, Math.min(1, Number(f.k ?? 0.5))), on: f.on !== false }));
}

// حجم البافر اللي المؤثر هيترسم فيه
export function mapSize(m, W, H) {
  return [Math.max(1, Math.round(m.w * W)), Math.max(1, Math.round(m.h * H))];
}

const wrap = (v, n, mode) => {
  if (mode === 'repeat') return ((v % n) + n) % n;
  // mirror: 0..n-1, n-1..0, ...
  const p = ((v % (2 * n)) + 2 * n) % (2 * n);
  return p < n ? p : 2 * n - 1 - p;
};

// ينقل src (بحجم المؤثر) لـ dst (الشاشة كلها) حسب المكان والدوران والتكرار
export function mapInto(dst, W, H, src, sw, sh, m) {
  dst.fill(0);
  const cx = (m.x + m.w / 2) * W, cy = (m.y + m.h / 2) * H;
  const a = (-m.rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const kx = sw / (m.w * W), ky = sh / (m.h * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      let u = (dx * ca - dy * sa) * kx + sw / 2, v = (dx * sa + dy * ca) * ky + sh / 2;
      if (m.flipX) u = sw - u;
      if (m.flipY) v = sh - v;
      let iu = Math.floor(u), iv = Math.floor(v);
      if (iu < 0 || iu >= sw || iv < 0 || iv >= sh) {
        if (m.tile === 'none') continue;
        iu = wrap(iu, sw, m.tile); iv = wrap(iv, sh, m.tile);
      }
      const s = (iv * sw + iu) * 3, d = (y * W + x) * 3;
      dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2];
    }
  }
}

// ---------- الفلاتر ----------
function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, mx ? d / mx : 0, mx];
}
function hsv2rgb(h, s, v) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}

// يطبّق الفلاتر على buf (الشاشة كلها) بالترتيب؛ st.tmp بافر مساعد
export function applyFilters(buf, W, H, filters, st) {
  const n = W * H * 3;
  if (!st.ftmp || st.ftmp.length !== n) st.ftmp = new Float32Array(n);
  const t = st.ftmp;
  for (const f of filters) {
    if (f.on === false) continue;
    const k = f.k;
    switch (f.type) {
      case 'invert':
        for (let i = 0; i < n; i++) buf[i] += (1 - buf[i] - buf[i]) * k;
        break;
      case 'gray':
        for (let i = 0; i < n; i += 3) {
          const l = buf[i] * 0.3 + buf[i + 1] * 0.59 + buf[i + 2] * 0.11;
          buf[i] += (l - buf[i]) * k; buf[i + 1] += (l - buf[i + 1]) * k; buf[i + 2] += (l - buf[i + 2]) * k;
        }
        break;
      case 'posterize': {
        const lv = Math.max(2, Math.round(8 - k * 6));
        for (let i = 0; i < n; i++) buf[i] = Math.round(buf[i] * (lv - 1)) / (lv - 1);
        break;
      }
      case 'hue':
        for (let i = 0; i < n; i += 3) {
          if (!(buf[i] || buf[i + 1] || buf[i + 2])) continue;
          const [h, s, v] = rgb2hsv(buf[i], buf[i + 1], buf[i + 2]);
          const c = hsv2rgb(h + k, s, v);
          buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
        }
        break;
      case 'mirrorX': case 'mirrorY': case 'kaleido': {
        const mx = f.type !== 'mirrorY', my = f.type !== 'mirrorX';
        t.set(buf);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const sx = mx && x >= W / 2 ? W - 1 - x : x, sy = my && y >= H / 2 ? H - 1 - y : y;
          const d = (y * W + x) * 3, s = (sy * W + sx) * 3;
          buf[d] = t[s]; buf[d + 1] = t[s + 1]; buf[d + 2] = t[s + 2];
        }
        break;
      }
      case 'pixelate': {
        const b = Math.max(1, Math.round(1 + k * Math.min(W, H) / 4));
        if (b <= 1) break;
        for (let y0 = 0; y0 < H; y0 += b) for (let x0 = 0; x0 < W; x0 += b) {
          let r = 0, g = 0, bl = 0, c = 0;
          for (let y = y0; y < Math.min(H, y0 + b); y++) for (let x = x0; x < Math.min(W, x0 + b); x++) { const i = (y * W + x) * 3; r += buf[i]; g += buf[i + 1]; bl += buf[i + 2]; c++; }
          r /= c; g /= c; bl /= c;
          for (let y = y0; y < Math.min(H, y0 + b); y++) for (let x = x0; x < Math.min(W, x0 + b); x++) { const i = (y * W + x) * 3; buf[i] = r; buf[i + 1] = g; buf[i + 2] = bl; }
        }
        break;
      }
      case 'blur': { // تمويه صندوقي أفقي ثم رأسي
        const r = Math.max(1, Math.round(k * 4));
        const pass = (src, dst, horiz) => {
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let a0 = 0, a1 = 0, a2 = 0, c = 0;
            for (let j = -r; j <= r; j++) {
              const xx = horiz ? x + j : x, yy = horiz ? y : y + j;
              if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
              const i = (yy * W + xx) * 3; a0 += src[i]; a1 += src[i + 1]; a2 += src[i + 2]; c++;
            }
            const o = (y * W + x) * 3; dst[o] = a0 / c; dst[o + 1] = a1 / c; dst[o + 2] = a2 / c;
          }
        };
        pass(buf, t, true); pass(t, buf, false);
        break;
      }
      case 'edges': {
        t.set(buf);
        const lum = (i) => t[i] * 0.3 + t[i + 1] * 0.59 + t[i + 2] * 0.11;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 3, c = lum(i);
          const e = Math.max(
            x > 0 ? Math.abs(c - lum(i - 3)) : 0, x < W - 1 ? Math.abs(c - lum(i + 3)) : 0,
            y > 0 ? Math.abs(c - lum(i - W * 3)) : 0, y < H - 1 ? Math.abs(c - lum(i + W * 3)) : 0);
          const g = Math.min(1, e * (1 + k * 8));
          buf[i] = t[i] * g; buf[i + 1] = t[i + 1] * g; buf[i + 2] = t[i + 2] * g;
        }
        break;
      }
    }
  }
}

// ---------- العمق (مصفوفات 3D) ----------
// المصفوفة 3D = شرايح فوق بعض: الشريحة z بتاخد الصفوف z*h .. z*h+h-1 (الأمامية z=0)
// المؤثر العادي (2D) بيترسم مرة واحدة ويتوزع على الشرايح حسب "العمق":
export const DEPTH_MODES = [
  ['copy', 'نفس الصورة في كل الشرايح'], ['delay', 'الصورة بتمشي للخلف (تأخير)'], ['fade', 'بتخفت للخلف'],
  ['front', 'الشريحة الأمامية بس'], ['back', 'الشريحة الخلفية بس'],
];
const DEPTH_IDS = new Set(DEPTH_MODES.map(([k]) => k));
export function normDepth(x) {
  x = x || {};
  const delay = Number(x.delay);
  return { mode: DEPTH_IDS.has(x.mode) ? x.mode : 'copy', delay: Number.isFinite(delay) ? Math.max(0.01, Math.min(2, delay)) : 0.1 };
}

// بتوزّع صورة 2D (w×h) على d شرايح في dst (w×h·d)
export function expandDepth(dst, src, w, h, d, depth, st, t) {
  const n = w * h * 3, mode = depth ? depth.mode : 'copy';
  if (mode === 'delay') {
    // تاريخ آخر الصور: الشريحة z بتعرض الصورة اللي كانت من z × التأخير
    const dl = depth.delay;
    const keep = Math.max(2, Math.min(400, Math.ceil(((d - 1) * dl + 0.2) * 60), Math.floor(4e7 / (n * 4)) || 2));
    if (!st.hist || st.histN !== n) { st.hist = []; st.histN = n; }
    const H = st.hist;
    if (H.length && t < H[H.length - 1].t) H.length = 0; // الوقت رجع لورا: نبدأ من جديد
    const rec = H.length >= keep ? H.shift() : { buf: new Float32Array(n), t: 0 };
    rec.buf.set(src); rec.t = t; H.push(rec);
    let j = H.length - 1;
    for (let z = 0; z < d; z++) {
      const want = t - z * dl + 1e-6;
      while (j >= 0 && H[j].t > want) j--;
      if (j >= 0) dst.set(H[j].buf, z * n); else dst.fill(0, z * n, z * n + n);
    }
    return;
  }
  for (let z = 0; z < d; z++) {
    const o = z * n;
    if (mode === 'front' && z > 0) { dst.fill(0, o, o + n); continue; }
    if (mode === 'back' && z < d - 1) { dst.fill(0, o, o + n); continue; }
    if (mode === 'fade') { const k = 1 - z / d; for (let i = 0; i < n; i++) dst[o + i] = src[i] * k; continue; }
    dst.set(src, o);
  }
}
