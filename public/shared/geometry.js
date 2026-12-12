// ترتيب البكسلات داخل كل جزء من الباتش — مشترك بين المحرّك والواجهة

// جزء مستطيل: حسب التوصيل ونقطة البداية
// جزء حر: قائمة نقاط بالترتيب (s.points) مُزاحة بـ s.x و s.y
export function segmentCoords(s) {
  if (Array.isArray(s.points)) return s.points.map(([x, y]) => [s.x + x, s.y + y]);
  const pts = [];
  const rows = String(s.wiring).startsWith('rows');
  const serp = String(s.wiring).endsWith('serp');
  const outer = rows ? s.h : s.w, inner = rows ? s.w : s.h;
  const right = s.corner === 'tr' || s.corner === 'br';
  const bottom = s.corner === 'bl' || s.corner === 'br';
  for (let o = 0; o < outer; o++) {
    for (let i = 0; i < inner; i++) {
      const ii = serp && o % 2 ? inner - 1 - i : i;
      let lx = rows ? ii : o, ly = rows ? o : ii;
      if (right) lx = s.w - 1 - lx;
      if (bottom) ly = s.h - 1 - ly;
      pts.push([s.x + lx, s.y + ly]);
    }
  }
  return pts;
}

// المستطيل المحيط بالجزء (لسحبه بالماوس)
export function segmentBounds(s) {
  if (!Array.isArray(s.points)) return { x: s.x, y: s.y, w: s.w, h: s.h };
  if (!s.points.length) return { x: s.x, y: s.y, w: 1, h: 1 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of s.points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: s.x + x0, y: s.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// قراءة نقاط من نص CSV: كل سطر "x,y" (يتجاهل العناوين والأسطر الفارغة)
export function parsePointsCsv(text) {
  const pts = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.trim().match(/^(-?\d+)\s*[,;\t ]\s*(-?\d+)/);
    if (m) pts.push([Math.max(0, +m[1]), Math.max(0, +m[2])]);
  }
  return pts;
}
