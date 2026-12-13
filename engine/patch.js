// الباتش: يحوّل بكسلات المصفوفة إلى قنوات DMX موزعة على Universes
import { segmentCoords } from '../public/shared/geometry.js';

export { segmentCoords };

const ORDERS = {
  RGB: [0, 1, 2], RBG: [0, 2, 1], GRB: [1, 0, 2], GBR: [1, 2, 0], BRG: [2, 0, 1], BGR: [2, 1, 0],
  RGBW: [0, 1, 2, 3], GRBW: [1, 0, 2, 3], W: [3],
};
export const ORDER_NAMES = Object.keys(ORDERS);

// يبني جدول التوزيع مرة واحدة عند تغيير الباتش أو حجم المصفوفة
// Art-Net / sACN: يونيفرسات 512 قناة مع انتقال تلقائي لليونيفرس التالي.
// DDP (WLED): مخزن واحد لكل IP، و"القناة" هي رقم أول بكسل.
// USB-DMX: يونيفرس واحد لكل منفذ، والزيادة عن 512 قناة تُهمَل.
export const MAX_DDP_BYTES = 1440 * 1000;

export function buildPatch(show) {
  const w = show.matrix.w, h = show.matrix.h * Math.max(1, show.matrix.d | 0 || 1); // في 3D الشرايح فوق بعض
  const universes = new Map(); // key -> { protocol, ip, universe, data, index }
  const map = []; // [pixelIndex, data(Uint8Array), slot, orderArray, universeIndex, segmentIndex]
  let channels = 0;
  const segs = show.patch.segments.map((s) => ({ s, order: ORDERS[s.order] || ORDERS.RGB, coords: segmentCoords(s) }));

  // DDP: نحسب حجم المخزن لكل IP أولاً
  const ddpSize = new Map();
  for (const { s, order, coords } of segs) {
    if (s.protocol !== 'ddp') continue;
    const end = (Math.max(1, s.channel | 0) - 1 + coords.length) * order.length;
    ddpSize.set(s.ip || '', Math.min(MAX_DDP_BYTES, Math.max(ddpSize.get(s.ip || '') || 0, end)));
  }
  const unit = (key, init) => {
    let u = universes.get(key);
    if (!u) { u = { ...init, index: universes.size }; universes.set(key, u); }
    return u;
  };
  const sink = new Uint8Array(4); // للبكسلات اللي خارج المدى

  segs.forEach(({ s, order, coords }, segIndex) => {
    const cpp = order.length;
    const push = (x, y, u, slot) => {
      const inside = x >= 0 && y >= 0 && x < w && y < h;
      const ok = slot + cpp <= u.data.length;
      map.push([inside ? y * w + x : -1, ok ? u.data : sink, ok ? slot : 0, order, u.index, segIndex]);
      channels += cpp;
    };
    if (s.protocol === 'ddp') {
      const ip = s.ip || '';
      const u = unit(`ddp|${ip}`, { protocol: 'ddp', ip, universe: 0, bpp: cpp, data: new Uint8Array(ddpSize.get(ip)) });
      const base = (Math.max(1, s.channel | 0) - 1) * cpp;
      coords.forEach(([x, y], k) => push(x, y, u, base + k * cpp));
      return;
    }
    const start = Math.max(0, Math.min(511, (s.channel | 0) - 1));
    if (s.protocol === 'usbdmx' || s.protocol === 'opendmx') {
      const u = unit(`${s.protocol}|${s.ip || ''}`, { protocol: s.protocol, ip: s.ip || '', universe: 0, data: new Uint8Array(512) });
      coords.forEach(([x, y], k) => push(x, y, u, start + k * cpp));
      return;
    }
    const ppu = Math.max(1, Math.min(Math.floor(512 / cpp), s.ppu | 0 || Math.floor(512 / cpp)));
    const firstCap = Math.min(ppu, Math.floor((512 - start) / cpp));
    coords.forEach(([x, y], k) => {
      let uni, slot;
      if (k < firstCap) { uni = s.universe | 0; slot = start + k * cpp; }
      else {
        const r = k - firstCap;
        uni = (s.universe | 0) + 1 + Math.floor(r / ppu);
        slot = (r % ppu) * cpp;
      }
      const u = unit(`${s.protocol}|${s.ip}|${uni}`, { protocol: s.protocol, ip: s.ip, universe: uni, data: new Uint8Array(512) });
      push(x, y, u, slot);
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
