#!/usr/bin/env node
// مشغّل مستقل لتسجيلات ArabMatrix (.amrec): بيبعت Art-Net / sACN / DDP / USB-DMX
// من غير واجهة ومن غير ملف عرض — ينفع على Raspberry Pi أو أي جهاز عليه Node.js
//
//   node player.js show.amrec            تشغيل مرة واحدة
//   node player.js show.amrec --loop     تشغيل متكرر (لحد Ctrl+C)
//   node player.js show.amrec --info     معلومات التسجيل بس
//   --priority 100                       أولوية sACN
import { Output } from './engine/output.js';
import { RecPlayer, recordingInfo } from './engine/recorder.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };

if (!file || flag('help')) {
  console.log('ArabMatrix player — node player.js <file.amrec> [--loop] [--info] [--priority N]');
  process.exit(file ? 0 : 1);
}

const info = await recordingInfo(file).catch((e) => { console.error(`Cannot read ${file}: ${e.message}`); process.exit(1); });
console.log(`${file}: ${info.seconds.toFixed(1)} s, ${info.frames} frames, ${info.universes} universes`);
if (flag('info')) process.exit(0);

const output = new Output();
const priority = Number(opt('priority', 100)) || 100;
let frames = 0;
const player = new RecPlayer(file, {
  loop: flag('loop'),
  onFrame: (u) => { output.send(u, priority); frames++; },
  onError: (e) => { console.error(e.message); },
  onEnd: () => { console.log(`Done (${frames} frames sent).`); output.close(); process.exit(0); },
});
const stat = setInterval(() => {
  process.stdout.write(`\r${player.pos.toFixed(1)} s · loop ${player.loops + 1} · ${output.packets} packets${output.lastError ? ` · ${output.lastError}` : ''}   `);
}, 500);
process.on('SIGINT', () => { player.stop(); clearInterval(stat); output.close(); console.log('\nStopped.'); process.exit(0); });
