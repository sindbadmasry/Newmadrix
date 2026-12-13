// تشغيل مؤثرات السكريبت داخل بيئة معزولة (node:vm)
// - السياق بلا أي كائنات من المحرّك (لا process ولا require)
// - eval و new Function معطّلان داخل السياق
// - مهلة زمنية لكل إطار حتى لا يتجمد العرض بسبب حلقة لا نهائية
// ملاحظة: vm ليست حماية كاملة، لذلك المحرّك يقبل تعديل السكريبت من نفس الجهاز فقط.
import vm from 'node:vm';

const PRELUDE = `
"use strict";
function hsv(h, s = 1, v = 1) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), u = v * (1 - (1 - f) * s);
  return [[v, u, p], [q, v, p], [p, v, u], [p, q, v], [u, p, v], [v, p, q]][i % 6];
}
function rgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
function noise(x, y) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
`;

const FRAME = `
globalThis.__frame = function (w, h, t, audioJson) {
  const { beat, ...audio } = JSON.parse(audioJson);
  const n = w * h * 3;
  if (__out.length !== n) __out = new Float32Array(n);
  let i = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++, i += 3) {
    const c = __pixel(x, y, t, w, h, audio, beat);
    if (c) { __out[i] = +c[0] || 0; __out[i + 1] = +c[1] || 0; __out[i + 2] = +c[2] || 0; }
    else { __out[i] = 0; __out[i + 1] = 0; __out[i + 2] = 0; }
  }
  return __out;
};
`;

const CALL = new vm.Script('__frame(__w, __h, __t, __a)');

function compile(st, code) {
  if (st.code === code && (st.ctx || st.error)) return;
  st.code = code; st.ctx = null; st.error = null;
  const sandbox = Object.create(null);
  const ctx = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  try {
    new vm.Script(`${PRELUDE}\nlet __out = new Float32Array(0);\nconst __pixel = function (x, y, t, w, h, audio, beat) {\n${code}\n};\n${FRAME}`, { filename: 'script' })
      .runInContext(ctx, { timeout: 200 });
    st.ctx = ctx;
    st.sandbox = sandbox;
  } catch (e) {
    st.error = cleanError(e);
  }
}

function cleanError(e) {
  const msg = String((e && e.message) || e);
  if (/timed out/i.test(msg)) return 'الكود أخذ وقتًا طويلاً (حلقة لا تنتهي؟)';
  return msg;
}

export function runScript(out, { w, h, t, audio, p, st, beat }) {
  compile(st, String(p.code || ''));
  if (!st.ctx) { out.fill(0); return; }
  try {
    const s = st.sandbox;
    s.__w = w; s.__h = h; s.__t = t;
    const b = beat || { bpm: 120, pos: 0 };
    s.__a = JSON.stringify({
      level: +audio.level || 0, bass: +audio.bass || 0, mid: +audio.mid || 0, treble: +audio.treble || 0,
      beat: { bpm: +b.bpm || 0, pos: +b.pos || 0, phase: (+b.pos || 0) % 1, count: Math.floor(+b.pos || 0) },
    });
    const res = CALL.runInContext(st.ctx, { timeout: 60 });
    for (let i = 0; i < out.length; i++) {
      const v = res[i];
      out[i] = v > 0 ? (v < 1 ? v : 1) : 0;
    }
    st.error = null;
  } catch (e) {
    st.error = cleanError(e);
    out.fill(0);
  }
}

// هل هذا الإجراء يضيف أو يعدّل كود سكريبت؟
export function touchesScript(show, a) {
  const isScript = (l) => l && l.effect === 'script';
  switch (a.type) {
    case 'addLayer': return a.effect === 'script';
    case 'setLayer': return a.key === 'effect' && a.value === 'script';
    case 'setParam':
    case 'applyPreset': return isScript(show.decks[a.deck]?.layers.find((l) => l.id === a.id));
    case 'savePreset': return a.effect === 'script';
    case 'importPlaces': return Array.isArray(a.scenes) && a.scenes.some((sc) => sc && Array.isArray(sc.layers) && sc.layers.some(isScript));
    case 'setDeckLayers': return Array.isArray(a.layers) && a.layers.some(isScript);
    case 'replaceShow': {
      const s = a.show || {};
      const layers = [
        ...(s.decks?.A?.layers || []), ...(s.decks?.B?.layers || []),
        ...(s.storage || []).flatMap((p) => (p && p.layers) || []),
      ];
      return layers.some(isScript) || !!(s.presets && s.presets.script);
    }
    default: return false;
  }
}
