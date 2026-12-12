// الباتش: يحوّل بكسلات المصفوفة إلى قنوات DMX موزعة على Universes

export function segmentCoords(s) {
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

const ORDERS = {
  RGB: [0, 1, 2], RBG: [0, 2, 1], GRB: [1, 0, 2], GBR: [1, 2, 0], BRG: [2, 0, 1], BGR: [2, 1, 0],
  RGBW: [0, 1, 2, 3], GRBW: [1, 0, 2, 3], W: [3],
};
export const ORDER_NAMES = Object.keys(ORDERS);

// يبني جدول التوزيع مرة واحدة عند تغيير الباتش أو حجم المصفوفة
export function buildPatch(show) {
  const { w, h } = show.matrix;
  const universes = new Map(); // key -> { protocol, ip, universe, data }
  const map = []; // [pixelIndex, data(Uint8Array), slot, orderArray]
  let channels = 0;

  for (const s of show.patch.segments) {
    const order = ORDERS[s.order] || ORDERS.RGB;
    const cpp = order.length;
    const start = Math.max(0, Math.min(511, (s.channel | 0) - 1));
    const ppu = Math.max(1, Math.min(Math.floor(512 / cpp), s.ppu | 0 || Math.floor(512 / cpp)));
    const firstCap = Math.min(ppu, Math.floor((512 - start) / cpp));
    const coords = segmentCoords(s);

    coords.forEach(([x, y], k) => {
      let uni, slot;
      if (k < firstCap) { uni = s.universe | 0; slot = start + k * cpp; }
      else {
        const r = k - firstCap;
        uni = (s.universe | 0) + 1 + Math.floor(r / ppu);
        slot = (r % ppu) * cpp;
      }
      const key = `${s.protocol}|${s.ip}|${uni}`;
      let u = universes.get(key);
      if (!u) { u = { protocol: s.protocol, ip: s.ip, universe: uni, data: new Uint8Array(512) }; universes.set(key, u); }
      const inside = x >= 0 && y >= 0 && x < w && y < h;
      map.push([inside ? y * w + x : -1, u.data, slot, order]);
      channels += cpp;
    });
  }
  return { universes: [...universes.values()], map, channels, pixels: map.length };
}

export function fillDmx(patch, frame, gamma = 1) {
  const lut = gammaLut(gamma);
  for (const [px, data, slot, order] of patch.map) {
    if (px < 0) continue;
    const j = px * 3;
    let r = frame[j], g = frame[j + 1], b = frame[j + 2];
    const rgbw = [r, g, b, 0];
    if (order.length === 4 || order[0] === 3) {
      const wv = Math.min(r, g, b); // استخراج الأبيض
      rgbw[0] -= wv; rgbw[1] -= wv; rgbw[2] -= wv; rgbw[3] = wv;
    }
    for (let c = 0; c < order.length; c++) data[slot + c] = lut[Math.round(Math.min(1, Math.max(0, rgbw[order[c]])) * 255)];
  }
}

let lutCache = { g: null, lut: null };
function gammaLut(g) {
  if (lutCache.g === g) return lutCache.lut;
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) lut[i] = Math.round(Math.pow(i / 255, g) * 255);
  lutCache = { g, lut };
  return lut;
}
