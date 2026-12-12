// الميكسر: يرسم طبقات كل Deck ثم يمزج A و B بالـ Crossfader
import { EFFECTS, beatEnvelope } from '../public/shared/effects.js';
import { runScript } from './script.js';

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
        fx.render(this.tmp, { ...ctx, t, p: layer.params, st });
      } catch (e) {
        continue; // مؤثر معطوب لا يوقف العرض كله
      }
      if (st.error) this.errors[layer.id] = st.error;
      blend(dst, this.tmp, opacity, layer.blend);
    }
    return alive;
  }

  render(show, t, dt, audio, inputs = {}, beat = null) {
    const { w, h } = show.matrix;
    this.ensure(w, h);
    this.errors = {};
    const ctx = { w, h, t, dt, audio, inputs, runScript, beat };
    const a = this.renderDeck(show.decks.A, this.A, ctx);
    const b = this.renderDeck(show.decks.B, this.B, ctx);
    // تنظيف حالات الطبقات المحذوفة
    for (const id of this.layerState.keys()) if (!a.has(id) && !b.has(id)) this.layerState.delete(id);

    if (show.freeze) return this.out;
    const x = show.crossfader, m = show.blackout ? 0 : show.master;
    const { A, B, out } = this;
    for (let i = 0; i < out.length; i++) out[i] = (A[i] * (1 - x) + B[i] * x) * m;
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
    default:
      for (let i = 0; i < n; i++) d[i] += (s[i] - d[i]) * o;
  }
}
