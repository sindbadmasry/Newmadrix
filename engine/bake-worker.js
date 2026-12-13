// Worker: بيخبز كل عروض الكارت في خيط منفصل ويبلّغ بالتقدم
import { parentPort, workerData } from 'node:worker_threads';
import { bake } from './bake.js';

const { show, jobs, fps, bpm } = workerData;
if (process.env.AM_DEBUG_BAKE) process.stderr.write('bake worker started\n');
const totalFrames = jobs.reduce((a, j) => a + Math.max(1, Math.round(j.seconds * fps)), 0);
let doneBefore = 0;
try {
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    await bake(show, j.steps, j.file, {
      fps, bpm,
      onProgress: (n) => parentPort.postMessage({ type: 'progress', item: i, done: doneBefore + n, total: totalFrames }),
    });
    doneBefore += Math.max(1, Math.round(j.seconds * fps));
  }
  parentPort.postMessage({ type: 'done' });
} catch (e) {
  parentPort.postMessage({ type: 'error', message: e.message });
}
