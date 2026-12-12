// أنماط الاختبار: تستبدل الخرج مؤقتًا للتأكد من التوصيل والباتش
import { hsv } from '../public/shared/effects.js';

export const TEST_MODES = ['off', 'walk', 'segments', 'universes', 'white', 'red', 'green', 'blue'];
const SOLID = { white: [1, 1, 1], red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1] };
const GOLDEN = 0.618034;

// بكسلات كل جزء بترتيب التوصيل (تُحسب مرة لكل باتش)
function segmentPixels(patch) {
  if (patch._segPixels) return patch._segPixels;
  const segs = [];
  for (const [px, , , , , seg] of patch.map) (segs[seg] ||= []).push(px);
  patch._segPixels = segs.filter(Boolean);
  return patch._segPixels;
}

export function renderTest(test, frame, patch, t) {
  frame.fill(0);
  const put = (px, c, k = 1) => {
    if (px < 0) return;
    frame[px * 3] = c[0] * k; frame[px * 3 + 1] = c[1] * k; frame[px * 3 + 2] = c[2] * k;
  };

  if (SOLID[test.mode]) {
    const c = SOLID[test.mode];
    for (let i = 0; i < frame.length; i += 3) { frame[i] = c[0]; frame[i + 1] = c[1]; frame[i + 2] = c[2]; }
    return frame;
  }

  if (test.mode === 'universes') {
    for (const [px, , , , u] of patch.map) put(px, hsv(u * GOLDEN, 1, 1));
    return frame;
  }

  const segs = segmentPixels(patch);
  if (test.mode === 'segments') {
    // كل جزء بلون خافت، وأول بكسل (نقطة البداية) أبيض
    segs.forEach((list, i) => {
      const c = hsv(i * GOLDEN, 1, 1);
      list.forEach((px) => put(px, c, 0.3));
      put(list[0], [1, 1, 1]);
    });
    return frame;
  }

  if (test.mode === 'walk') {
    // نقطة بيضاء تمشي في كل جزء بترتيب التوصيل، وخلفها ذيل بلون الجزء
    const step = Math.floor(t * Math.max(0.5, Number(test.speed) || 10));
    segs.forEach((list, i) => {
      const n = list.length, k = step % n, c = hsv(i * GOLDEN, 1, 1);
      for (let j = 1; j <= 4 && j < n; j++) put(list[(k - j + n) % n], c, 1 - j / 5);
      put(list[k], [1, 1, 1]);
    });
  }
  return frame;
}
