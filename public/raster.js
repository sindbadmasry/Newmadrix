// رسم النصوص في المتصفح (تشكيل الحروف العربي بيحصل هنا) — مشترك بين الواجهة الكاملة وصفحة الموبايل
import { fontCss, areaRows, textKey, clockKey, clockWords, DIGITS, CLOCK_SYMBOLS } from './shared/textfx.js';

let matrixH = 16; // ارتفاع المصفوفة الحالي (بيتحدد قبل كل رسم)

// تحويل النص إلى صورة بكسلات — يدعم العربية لأن المتصفح يتولى تشكيل الحروف
// الصورة بارتفاع المكان اللي النص هيظهر فيه علشان تبقى حادة
// فيها قناتين: الحروف نفسها، والإطار/الظل
const RTL = /[\u0590-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;
function areaHeight(p) { const [y0, y1] = areaRows(p.area, matrixH); return Math.max(6, Math.min(160, y1 - y0)); }
const edgeRadius = (H) => Math.max(1, Math.round(H / 18));

// يحسب قناة الإطار/الظل من قناة الحروف
function edgePlane(fill, W, H, edge) {
  const out = new Uint8Array(W * H);
  if (edge === 'none') return null;
  const r = edgeRadius(H);
  if (edge === 'shadow') {
    for (let y = r; y < H; y++) for (let x = r; x < W; x++) out[y * W + x] = fill[(y - r) * W + x - r];
    return out;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 0;
    for (let dy = -r; dy <= r && m < 255; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= W || dx * dx + dy * dy > r * r + r) continue;
        const v = fill[yy * W + xx]; if (v > m) m = v;
      }
    }
    out[y * W + x] = m;
  }
  return out;
}

function canvasPlanes(c, W, H, edge) {
  const px = c.getContext('2d').getImageData(0, 0, W, H).data;
  const fill = new Uint8Array(W * H);
  for (let i = 0; i < fill.length; i++) fill[i] = px[i * 4 + 3];
  const e = edgePlane(fill, W, H, edge || 'none');
  if (!e) return fill;
  const both = new Uint8Array(W * H * 2); both.set(fill); both.set(e, W * H);
  return both;
}

function rasterizeText(p) {
  const H = areaHeight(p), edge = p.edge || 'none', pad = edge === 'none' ? 2 : edgeRadius(H) + 2;
  const lines = String(p.text ?? '').split('\n').slice(0, 4);
  while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
  const lh = H / lines.length, font = fontCss(p.font || 'cairo', Math.max(4, Math.round(lh * (p.size ?? 0.82))));
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = font;
  const widths = lines.map((l) => ctx.measureText(l || ' ').width);
  const W = Math.max(1, Math.ceil(Math.max(...widths)) + pad * 2);
  c.width = W; c.height = H;
  ctx = c.getContext('2d');
  ctx.font = font; ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  const info = lines.map((line, i) => {
    const rtl = RTL.test(line), lw = widths[i], x0 = (W - lw) / 2, x1 = x0 + lw;
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.fillText(line, rtl ? x1 : x0, lh * (i + 0.5) + 1);
    // عرض أول n حروف (لحركة "حرف حرف")
    const chars = Array.from(line), cuts = [0];
    for (let n = 1; n <= chars.length; n++) cuts.push(Math.ceil(ctx.measureText(chars.slice(0, n).join('')).width));
    return { rtl, x0: Math.floor(x0), x1: Math.ceil(x1), y0: Math.floor(lh * i), y1: Math.ceil(lh * (i + 1)), cuts };
  });
  return { v: 2, w: W, h: H, data: toB64(canvasPlanes(c, W, H, edge)), key: textKey(p, matrixH), lines: info, rtl: info.some((l) => l.rtl) };
}

// أطلس الساعة: كل الأرقام والكلمات اللي ممكن تظهر، مرسومة جنب بعض
function rasterizeAtlas(p) {
  const H = areaHeight(p), edge = p.edge || 'none', pad = edge === 'none' ? 1 : edgeRadius(H) + 1;
  const lang = p.lang === 'en' ? 'en' : 'ar';
  const tokens = [...new Set([...(DIGITS[p.digits] || DIGITS.en), ...CLOCK_SYMBOLS, ...clockWords(p.mode, lang)])];
  const font = fontCss(p.font || 'cairo', Math.max(4, Math.round(H * (p.size ?? 0.82))));
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = font;
  const ws = tokens.map((t) => Math.ceil(ctx.measureText(t).width) + pad * 2);
  const space = Math.max(2, Math.round(ctx.measureText(' ').width));
  const W = Math.max(1, ws.reduce((a, b) => a + b, 0));
  c.width = W; c.height = H;
  ctx = c.getContext('2d');
  ctx.font = font; ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  let x = 0;
  const slots = tokens.map((t, i) => {
    const rtl = RTL.test(t);
    ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = 'center';
    ctx.fillText(t, x + ws[i] / 2, H / 2 + 1);
    const s = [x, ws[i]]; x += ws[i];
    return s;
  });
  // نقص كل رمز على حدود الحبر الفعلي (الخط بيسيب فراغ كبير حوالين الأرقام)
  // والأرقام كلها بنفس العرض علشان الساعة متتهزش لما الرقم يتغير
  const planes = canvasPlanes(c, W, H, edge), n = W * H, ink = (xx) => {
    for (let y = 0; y < H; y++) if (planes[y * W + xx] || (planes.length > n && planes[n + y * W + xx])) return true;
    return false;
  };
  const bounds = slots.map(([sx, sw]) => {
    let a = sx, b = sx + sw - 1;
    while (a < b && !ink(a)) a++;
    while (b > a && !ink(b)) b--;
    return [a, b - a + 1];
  });
  const digits = DIGITS[p.digits] || DIGITS.en;
  const dw = Math.max(...tokens.map((t, i) => (digits.includes(t) ? bounds[i][1] : 0)));
  const boxes = {};
  tokens.forEach((t, i) => {
    let [a, wd] = bounds[i];
    if (digits.includes(t) && wd < dw) { a = Math.max(slots[i][0], Math.round(a - (dw - wd) / 2)); wd = Math.min(dw, slots[i][0] + slots[i][1] - a); }
    boxes[t] = [a, wd];
  });
  const kern = Math.max(1, Math.round(H / 14));
  return { v: 2, w: W, h: H, data: toB64(planes), key: clockKey(p, matrixH), boxes, space: space + kern, kern, rtl: lang === 'ar' };
}

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// أي طبقة نص أو ساعة صورتها قديمة (النص أو الخط أو الحجم اتغير) نرسمها تاني
// بنستنى الخط يتحمّل الأول علشان الرسم ميطلعش بخط الجهاز
export const RASTER = {
  text: { param: 'bitmap', key: textKey, make: rasterizeText, sample: (p) => p.text || 'a' },
  clock: { param: 'atlas', key: clockKey, make: rasterizeAtlas, sample: () => 'ابت 123' },
};
const rasterBusy = new Set();
// getShow() → العرض الحالي، apply(action) → يطبّق ويبعت للمحرّك
export function ensureRasters(getShow, apply) {
  const show = getShow();
  matrixH = show.matrix.h;
  for (const deck of ['A', 'B']) for (const l of show.decks[deck].layers) {
    const R = RASTER[l.effect];
    if (!R) continue;
    const key = R.key(l.params, show.matrix.h), cur = l.params[R.param];
    if (cur && cur.key === key) continue;
    const job = `${l.id}|${key}`;
    if (rasterBusy.has(job)) continue;
    rasterBusy.add(job);
    const font = fontCss(l.params.font || 'cairo', 24);
    document.fonts.load(font, R.sample(l.params)).catch(() => {}).then(() => {
      rasterBusy.delete(job);
      const cur2 = getShow(), now = cur2.decks[deck].layers.find((x) => x.id === l.id);
      if (!now || now.effect !== l.effect || R.key(now.params, cur2.matrix.h) !== key) return; // اتغيرت تاني في الأثناء
      matrixH = cur2.matrix.h;
      apply({ type: 'setParam', deck, id: l.id, key: R.param, value: R.make(now.params) });
    });
  }
}
