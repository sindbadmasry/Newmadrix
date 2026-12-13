// المناطق المنفصلة: كل منطقة مستطيل من المصفوفة بيعرض مشهد من البنك لوحده
// (مثلاً لافتة المحل فوق، وشريط فوق الباب بمحتوى تاني). المنطقة بتترسم فوق الخرج الرئيسي.
// كل مشهد في كل منطقة ليه ميكسر لوحده، علشان حالة المؤثرات (نار، نجوم...) متتلخبطش مع الـ Decks
import { Mixer } from './mixer.js';
import { runScript } from './script.js';

export class ZoneRenderer {
  constructor() {
    this.mixers = new Map(); // `${zone}|${place}` -> Mixer
    this.state = new Map();  // zone id -> { place, prev, t0 }
  }

  // يرسم مشهد في بافر بحجم المنطقة
  scene(key, layers, w, h, ctx) {
    let m = this.mixers.get(key);
    if (!m) { m = new Mixer(); this.mixers.set(key, m); }
    m.ensure(w, h);
    if (!layers) { m.A.fill(0); return m.A; }
    m.renderDeck({ layers }, m.A, { ...ctx, w, h, runScript });
    return m.A;
  }

  // out: الخرج الرئيسي (بعد الماستر)، m: الماستر (0 لو إطفاء كامل)
  apply(show, out, t, dt, audio, inputs, beat, m) {
    const W = show.matrix.w, H = show.matrix.h * Math.max(1, show.matrix.d | 0 || 1);
    const used = new Set(), live = new Set();
    for (const z of show.zones || []) {
      if (!z.on) continue;
      const x0 = Math.max(0, z.x | 0), y0 = Math.max(0, z.y | 0);
      const x1 = Math.min(W, x0 + (z.w | 0)), y1 = Math.min(H, y0 + (z.h | 0));
      if (x1 <= x0 || y1 <= y0) continue;
      const zw = x1 - x0, zh = y1 - y0;
      live.add(z.id);
      let st = this.state.get(z.id);
      if (!st) { st = { place: z.place, prev: null, t0: -1e9 }; this.state.set(z.id, st); }
      if (st.place !== z.place) { st.prev = st.place; st.place = z.place; st.t0 = t; }
      const fade = Math.max(0, Number(z.fade) || 0);
      let k = fade > 0 ? (t - st.t0) / fade : 1;
      if (k >= 1) { k = 1; st.prev = null; }
      const ctx = { t, dt, audio, inputs, beat };
      const layersOf = (p) => (p >= 0 && show.storage[p] ? show.storage[p].layers : null);
      const key = (p) => `${z.id}|${p}|${zw}x${zh}`;
      const cur = this.scene(key(st.place), layersOf(st.place), zw, zh, ctx);
      used.add(key(st.place));
      let prev = null;
      if (st.prev != null) { prev = this.scene(key(st.prev), layersOf(st.prev), zw, zh, ctx); used.add(key(st.prev)); }
      for (let y = 0; y < zh; y++) {
        let o = ((y0 + y) * W + x0) * 3, j = y * zw * 3;
        for (let x = 0; x < zw * 3; x++, o++, j++) out[o] = (prev ? prev[j] + (cur[j] - prev[j]) * k : cur[j]) * m;
      }
    }
    for (const id of this.mixers.keys()) if (!used.has(id)) this.mixers.delete(id);
    for (const id of this.state.keys()) if (!live.has(id)) this.state.delete(id);
  }
}
