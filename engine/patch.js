// الباتش: يحوّل بكسلات المصفوفة إلى قنوات DMX موزعة على Universes
import { segmentCoords } from '../public/shared/geometry.js';

export { segmentCoords };

const ORDERS = {
  RGB: [0, 1, 2], RBG: [0, 2, 1], GRB: [1, 0, 2], GBR: [1, 2, 0], BRG: [2, 0, 1], BGR: [2, 1, 0],
  RGBW: [0, 1, 2, 3], GRBW: [1, 0, 2, 3], W: [3],
};
export const ORDER_NAMES = Object.keys(ORDERS);

// يبني جدول التوزيع مرة واحدة عند تغيير الباتش أو حجم المصفوفة
export function buildPatch(show) {
  const { w, h } = show.matrix;
  const universes = new Map(); // key -> { protocol, ip, universe, data }
  const map = []; // [pixelIndex, data(Uint8Array), slot, orderArray, universeIndex, segmentIndex]
  let channels = 0;

  show.patch.segments.forEach((s, segIndex) => {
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
      if (!u) { u = { protocol: s.protocol, ip: s.ip, universe: uni, data: new Uint8Array(512), index: universes.size }; universes.set(key, u); }
      const inside = x >= 0 && y >= 0 && x < w && y < h;
      map.push([inside ? y * w + x : -1, u.data, slot, order, u.index, segIndex]);
      channels += cpp;
    });
  });
  return { universes: [...universes.values()], map, channels, pixels: map.length };
}

export function fillDmx(patch, frame, gamma = 1) {
  const lut = gammaLut(gamma);
  const c = new Float32Array(4); // r g b w — مصفوفة واحدة لكل الإطار بدل مصفوفة لكل بكسل
  const to8 = (v) => lut[v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255)];
  for (const [px, data, slot, order] of patch.map) {
    if (px < 0) continue;
    const j = px * 3;
    c[0] = frame[j]; c[1] = frame[j + 1]; c[2] = frame[j + 2]; c[3] = 0;
    const n = order.length;
    if (n === 4 || order[0] === 3) { // استخراج الأبيض
      const wv = Math.min(c[0], c[1], c[2]);
      c[0] -= wv; c[1] -= wv; c[2] -= wv; c[3] = wv;
    }
    if (n === 3) {
      data[slot] = to8(c[order[0]]); data[slot + 1] = to8(c[order[1]]); data[slot + 2] = to8(c[order[2]]);
    } else for (let k = 0; k < n; k++) data[slot + k] = to8(c[order[k]]);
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
