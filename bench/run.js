// قياس أداء المحرّك: node bench/run.js
import { EFFECTS, defaultParams } from '../public/shared/effects.js';
import { createShow, newLayer } from '../public/shared/state.js';
import { Mixer } from '../engine/mixer.js';
import { buildPatch, fillDmx } from '../engine/patch.js';

const SIZES = [[64, 32], [200, 100], [400, 200]];
const FX = process.argv[2] ? process.argv[2].split(',') : Object.keys(EFFECTS).filter((k) => !['script', 'video', 'image', 'text'].includes(k));
const audio = { level: 0.5, bass: 0.5, mid: 0.4, treble: 0.3, bands: Array(16).fill(0.5) };
const beat = { pos: 3.3, bpm: 120 };

function time(fn, n) {
  for (let i = 0; i < 3; i++) fn(i); // تسخين
  const t = performance.now();
  for (let i = 0; i < n; i++) fn(i);
  return (performance.now() - t) / n;
}

for (const [w, h] of SIZES) {
  const px = w * h, n = px > 40000 ? 10 : 30;
  console.log(`\n=== ${w}×${h} = ${px} بكسل ===`);
  const rows = [];
  for (const id of FX) {
    const out = new Float32Array(px * 3), st = {}, p = defaultParams(id);
    rows.push([id, time((i) => EFFECTS[id].render(out, { w, h, t: i / 40, dt: 1 / 40, p, audio, st, beat, inputs: {} }), n)]);
  }
  rows.sort((a, b) => b[1] - a[1]);
  console.log(rows.map(([k, v]) => `${k.padEnd(11)} ${v.toFixed(2)} ms`).join('\n'));

  const show = createShow();
  show.matrix = { w, h };
  show.decks.A.layers = [newLayer('plasma'), { ...newLayer('twinkle'), blend: 'add' }];
  show.decks.B.layers = [newLayer('rainbow')];
  show.crossfader = 0.5;
  show.patch.segments[0] = { ...show.patch.segments[0], w, h };
  const m = new Mixer(), patch = buildPatch(show);
  const mix = time((i) => m.render(show, i / 40, 1 / 40, audio, {}, beat), n);
  const frame = m.render(show, 0, 1 / 40, audio, {}, beat);
  const dmx = time(() => fillDmx(patch, frame, 2.2), n);
  const prev = {};
  prev.ms = time(() => {
    const step = Math.max(1, Math.ceil(Math.sqrt(px / 16384))), pw = Math.ceil(w / step), ph = Math.ceil(h / step), nn = pw * ph * 3;
    const buf = Buffer.allocUnsafe(5 + nn * 3);
    [frame, m.A, m.B].forEach((src, k) => {
      let o = 5 + k * nn;
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const j = (y * w + x) * 3; buf[o++] = src[j] * 255 + 0.5; buf[o++] = src[j + 1] * 255 + 0.5; buf[o++] = src[j + 2] * 255 + 0.5; }
    });
    prev.kb = buf.length / 1024;
  }, n);
  console.log(`-- إطار كامل (3 طبقات + مزج): ${mix.toFixed(2)} ms · DMX (${patch.universes.length} يونيفرس): ${dmx.toFixed(2)} ms · المعاينة: ${prev.ms.toFixed(2)} ms (${prev.kb.toFixed(0)} KB/إطار)`);
  console.log(`-- المجموع ${(mix + dmx + prev.ms).toFixed(1)} ms → أقصى FPS تقريبًا ${Math.floor(1000 / (mix + dmx + prev.ms))}`);
}
