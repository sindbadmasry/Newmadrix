// الميكسر: يرسم طبقات كل Deck ثم يمزج A و B بالـ Crossfader
import { EFFECTS, beatEnvelope, transitionMap } from '../public/shared/effects.js';
import { runScript } from './script.js';
import { isMapped, mapSize, mapInto, applyFilters, expandDepth } from '../public/shared/layerfx.js';

export class Mixer {
  constructor() {
    this.layerState = new Map(); // حالة داخلية لكل طبقة (نار، نجوم...)
    this.size = 0;
    this.errors = {}; // أخطاء السكريبت لكل طبقة
  }

  ensure(w, h) {
    const n = w * h * 3;
    if (this.size !== n) {
      this.size = n;
      this.tmp = new Float32Array(n);
      this.A = new Float32Array(n);
      this.B = new Float32Array(n);
      this.out = new Float32Array(n);
      this.layerState.clear();
    }
  }

  renderDeck(deck, dst, ctx) {
    dst.fill(0);
    const alive = new Set();
    for (const layer of deck.layers) {
      alive.add(layer.id);
      if (!layer.on || layer.opacity <= 0) continue;
      const opacity = layer.opacity * beatEnvelope(layer.beat, ctx.beat);
      if (opacity <= 0) continue;
      const fx = EFFECTS[layer.effect];
      if (!fx) continue;
      let st = this.layerState.get(layer.id);
      if (!st || st.effect !== layer.effect) { st = { effect: layer.effect }; this.layerState.set(layer.id, st); }
      this.tmp.fill(0);
      try {
        const t = layer.tempo && ctx.beat ? ctx.beat.pos / 2 : ctx.t;
        const { w, h, d } = ctx, n2 = w * h * 3;
        const filters = layer.filters && layer.filters.length ? layer.filters : null;
        if (d > 1 && fx.dim3) {
          // مؤثر 3D: بيرسم كل الحجم مرة واحدة، والفلاتر على كل شريحة لوحدها
          fx.render(this.tmp, { ...ctx, t, p: layer.params, st });
          if (filters) for (let z = 0; z < d; z++) applyFilters(this.tmp.subarray(z * n2, z * n2 + n2), w, h, filters, st);
        } else {
          // مؤثر 2D: بيترسم بحجم شريحة واحدة، ولو فيه عمق بيتوزع على الشرايح
          let flat = this.tmp;
          if (d > 1) { if (!st.flat || st.flat.length !== n2) st.flat = new Float32Array(n2); flat = st.flat; flat.fill(0); }
          const m = layer.map;
          if (isMapped(m)) {
            // المؤثر بيترسم بحجم المكان بتاعه، وبعدين بيتنقل للشاشة (دوران، تكرار، قلب)
            const [sw, sh] = mapSize(m, w, h);
            if (!st.mbuf || st.mbuf.length !== sw * sh * 3) st.mbuf = new Float32Array(sw * sh * 3);
            st.mbuf.fill(0);
            fx.render(st.mbuf, { ...ctx, w: sw, h: sh, d: 1, t, p: layer.params, st });
            mapInto(flat, w, h, st.mbuf, sw, sh, m);
          } else fx.render(flat, { ...ctx, d: 1, t, p: layer.params, st });
          if (filters) applyFilters(flat, w, h, filters, st);
          if (d > 1) expandDepth(this.tmp, flat, w, h, d, layer.depth, st, t);
        }
      } catch (e) {
        continue; // مؤثر معطوب لا يوقف العرض كله
      }
      if (st.error) this.errors[layer.id] = st.error;
      blend(dst, this.tmp, opacity, layer.blend);
    }
    // سطوع الـ Deck لوحده
    const lv = deck.level ?? 1;
    if (lv < 0.999) for (let i = 0; i < dst.length; i++) dst[i] *= lv;
    return alive;
  }

  render(show, t, dt, audio, inputs = {}, beat = null) {
    const { w, h } = show.matrix, d = Math.max(1, show.matrix.d | 0 || 1);
    this.ensure(w, h * d);
    this.errors = {};
    const ctx = { w, h, d, t, dt, audio, inputs, runScript, beat };
    const a = this.renderDeck(show.decks.A, this.A, ctx);
    const b = this.renderDeck(show.decks.B, this.B, ctx);
    // تنظيف حالات الطبقات المحذوفة
    for (const id of this.layerState.keys()) if (!a.has(id) && !b.has(id)) this.layerState.delete(id);

    if (show.freeze) return this.out;
    const x = show.crossfader, m = show.blackout ? 0 : show.master;
    const { A, B, out } = this;
    const tr = show.transition || {};
    if (!tr.type || tr.type === 'fade' || x <= 0 || x >= 1) {
      for (let i = 0; i < out.length; i++) out[i] = (A[i] * (1 - x) + B[i] * x) * m;
      return out;
    }
    // انتقال بشكل: كل بكسل بيقلب من A لـ B في وقته حسب الخريطة، والنعومة بتحدد عرض الحافة
    const key = `${tr.type}|${w}|${h}|${d}`;
    if (this.trKey !== key) {
      // في 3D كل شريحة بتاخد نفس شكل الانتقال
      this.trKey = key;
      const one = transitionMap(tr.type, w, h);
      this.trMap = new Float32Array(one.length * d);
      for (let z = 0; z < d; z++) this.trMap.set(one, z * one.length);
    }
    const T = this.trMap, soft = Math.max(0.01, Math.min(1, tr.soft ?? 0.2)), xs = x * (1 + soft);
    for (let i = 0, o = 0; i < T.length; i++, o += 3) {
      let k = (xs - T[i]) / soft;
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      out[o] = (A[o] + (B[o] - A[o]) * k) * m;
      out[o + 1] = (A[o + 1] + (B[o + 1] - A[o + 1]) * k) * m;
      out[o + 2] = (A[o + 2] + (B[o + 2] - A[o + 2]) * k) * m;
    }
    return out;
  }
}

function blend(d, s, o, mode) {
  const n = d.length;
  switch (mode) {
    case 'add':
      for (let i = 0; i < n; i++) d[i] = Math.min(1, d[i] + s[i] * o);
      break;
    case 'max':
      for (let i = 0; i < n; i++) { const m = d[i] > s[i] ? d[i] : s[i]; d[i] += (m - d[i]) * o; }
      break;
    case 'multiply':
      for (let i = 0; i < n; i++) d[i] += (d[i] * s[i] - d[i]) * o;
      break;
    case 'subtract':
      for (let i = 0; i < n; i++) d[i] = Math.max(0, d[i] - s[i] * o);
      break;
    case 'mask':
    case 'maskinv': { // سطوع الطبقة دي بيحدد فين الطبقات اللي تحتها تظهر
      const inv = mode === 'maskinv';
      for (let i = 0; i < n; i += 3) {
        let v = s[i] > s[i + 1] ? s[i] : s[i + 1];
        if (s[i + 2] > v) v = s[i + 2];
        if (inv) v = 1 - v;
        const k = 1 - o + o * v;
        d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
      }
      break;
    }
    default:
      for (let i = 0; i < n; i++) d[i] += (s[i] - d[i]) * o;
  }
}
