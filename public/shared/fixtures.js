// مكتبة الأجهزة: ترتيب قنوات كل بكسل (أو كل جهاز)، حرف لكل قناة
//  R G B  أحمر/أخضر/أزرق       W أبيض (بيتطلع من الجزء المشترك بين الألوان)
//  A كهرماني (Amber)            U بنفسجي UV (من الجزء المشترك بين الأحمر والأزرق)
//  C M Y  سيان/ماجنتا/أصفر (لأجهزة CMY: 1 - اللون)
//  D ديمر: أعلى قيمة، والألوان بتتظبط بالنسبة له (دقة أحسن في الإضاءة الواطية)
//  S شتر/ستروب مفتوح (255)      F قناة ثابتة 255        0 قناة ثابتة صفر
export const LAYOUT_TOKENS = 'RGBWAUCMYDSF0';
const TOK = new Set(LAYOUT_TOKENS);

export const FIXTURES = [
  ['RGB', 'شريط / بكسل RGB (WS2811 وغيره)'],
  ['GRB', 'بكسل GRB (WS2812B)'],
  ['BGR', 'بكسل BGR'],
  ['RGBW', 'بكسل RGBW (SK6812)'],
  ['GRBW', 'بكسل GRBW'],
  ['W', 'لون واحد (أبيض)'],
  ['D', 'ديمر واحد (لمبة عادية)'],
  ['DRGB', 'بار LED: ديمر + RGB (4 قنوات)'],
  ['RGBD', 'بار LED: RGB + ديمر'],
  ['DRGBS', 'بار LED: ديمر + RGB + ستروب (5 قنوات)'],
  ['DRGBWS00', 'بار LED: ديمر + RGBW + ستروب (8 قنوات)'],
  ['RGBWA', 'بار LED: RGBW + كهرماني (5 قنوات)'],
  ['RGBWAU', 'بار LED: RGBWA + UV (6 قنوات)'],
  ['DRGBWAUS00', 'بار LED: ديمر + RGBWA + UV + ستروب (10 قنوات)'],
  ['DSRGBW0', 'كشاف Wash: ديمر + ستروب + RGBW (7 قنوات)'],
  ['CMY', 'جهاز CMY'],
];

// ترتيب صالح: حروف من القايمة بس (المسافات والشرط بتتشال)، من 1 لـ 32 قناة
export function normLayout(s) {
  const out = [...String(s || '').toUpperCase().replace(/[\s,\-_]/g, '')].filter((c) => TOK.has(c)).slice(0, 32).join('');
  return out || 'RGB';
}

// بيحوّل الترتيب لكود سريع للباتش
const CODE = { R: 0, G: 1, B: 2, W: 3, A: 4, U: 5, C: 6, M: 7, Y: 8, D: 9, S: 10, F: 11, 0: 12 };
export function compileLayout(s) {
  const str = normLayout(s), codes = Uint8Array.from([...str].map((c) => CODE[c]));
  const has = (c) => str.includes(c);
  // أسرع حالة: 3 قنوات ألوان بس
  const simple = codes.length === 3 && codes.every((c) => c <= 2) ? [...codes] : null;
  return { str, codes, length: codes.length, simple, w: has('W'), a: has('A'), u: has('U'), d: has('D') };
}

// قيم القنوات لبكسل واحد (r,g,b من 0 لـ 1) — out: مصفوفة 13 قيمة حسب CODE
export function channelValues(L, r, g, b, out) {
  let w = 0, a = 0, u = 0;
  if (L.w) { w = Math.min(r, g, b); r -= w; g -= w; b -= w; }
  if (L.a) { a = Math.min(r, g * 2); r -= a; g -= a / 2; } // الكهرماني ≈ أحمر + نص أخضر
  if (L.u) { u = Math.min(r, b); r -= u; b -= u; }
  let dim = 1;
  if (L.d) {
    dim = Math.max(r, g, b, w, a, u); // ديمر لوحده = السطوع
    if (dim > 0) { const k = 1 / dim; r *= k; g *= k; b *= k; w *= k; a *= k; u *= k; }
  }
  out[0] = r; out[1] = g; out[2] = b; out[3] = w; out[4] = a; out[5] = u;
  out[6] = 1 - r; out[7] = 1 - g; out[8] = 1 - b;
  out[9] = dim; out[10] = 1; out[11] = 1; out[12] = 0;
  return out;
}
