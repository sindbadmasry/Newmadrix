#!/usr/bin/env node
// ArabMatrix — المشغّل المستقل للكارت (SD / فلاشة)
// بيدوّر على فولدر ARABMATRIX في أي كارت أو فلاشة متركّبة، ويشغّل العروض ويبعتها
// Art-Net / sACN / DDP / USB-DMX للكونترولرات — من غير واجهة ومن غير كمبيوتر.
//
//   node standalone/arabmatrix-player.js                  يدوّر على الكارت لوحده
//   node standalone/arabmatrix-player.js --card E:\       كارت في مكان محدد
//   node standalone/arabmatrix-player.js --check E:\      يتأكد من الكارت بس
//   --automount     (Linux بصلاحية root) يركّب الفلاشات لوحده
//   --web 8090      منفذ صفحة التحكم (0 = مقفولة) — بيغلب على اللي في الكارت
//   --data <فولدر>  مكان الكارت اللي بيترفع من صفحة التحكم (الافتراضي ~/.arabmatrix-player)
// الكارت المرفوع من صفحة التحكم بيتقدّم على الفلاشة، لحد ما يتمسح من نفس الصفحة.
import { Output } from '../engine/output.js';
import { OscServer } from '../engine/osc.js';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { CardPlayer, candidateRoots, findCards, cardDirIn, loadCard, automount, installUploadedCard, localIps } from './lib.js';
import { startWeb } from './web.js';
import { recordingInfo } from '../engine/recorder.js';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (n) => args.includes(`--${n}`);
const log = (...m) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...m);

// --check: يتأكد من الكارت ويطبع اللي عليه
if (flag('check')) {
  const root = opt('check');
  const dir = (root && (cardDirIn(root) || (root.toUpperCase().endsWith('ARABMATRIX') ? root : null))) || findCards(candidateRoots())[0];
  if (!dir) { console.error('No ARABMATRIX card found.'); process.exit(1); }
  try {
    const card = loadCard(dir), c = card.cfg;
    console.log(`Card "${c.name}" at ${dir}`);
    for (const [i, it] of c.items.entries()) {
      const info = await recordingInfo(it.path);
      console.log(`  ${i + 1}. ${it.name} — ${info.seconds.toFixed(1)} s, ${info.universes} universes${it.repeat !== 1 ? `, repeat ${it.repeat || '∞'}` : ''}`);
    }
    console.log(`  mode ${c.mode}${c.loop ? ', loop' : ''}, start ${c.startItem + 1}, brightness ${Math.round(c.brightness * 100)}%, schedule ${c.schedule.length} events`);
    if (card.problems.length) { console.log(`  problems: ${card.problems.join(', ')}`); process.exit(2); }
    process.exit(0);
  } catch (e) { console.error(`Bad card: ${e.message}`); process.exit(1); }
}

const output = new Output();
const player = new CardPlayer({ output, log });
const fixed = opt('card');
const dataDir = path.resolve(opt('data') || path.join(os.homedir(), '.arabmatrix-player'));
try { fs.mkdirSync(dataDir, { recursive: true }); } catch (e) { log(`data folder ${dataDir}: ${e.message}`); }
const uploadedDir = () => cardDirIn(dataDir);
let swapping = false;
let current = null, web = null, webPort = -1, osc = null;

function applyServices() {
  const c = player.card && player.card.cfg;
  const wantWeb = opt('web') !== undefined ? Number(opt('web')) : c ? c.web.port : 8090;
  if (wantWeb !== webPort) {
    if (web) web.close();
    web = wantWeb > 0 ? startWeb(player, {
      port: wantWeb, log, tmpDir: dataDir,
      getPin: () => (player.card ? player.card.cfg.web.pin : ''),
      extra: () => ({ uploaded: !!(current && current.dir === uploadedDir()) }),
      onUpload: async (zip) => {
        swapping = true;
        try {
          const card = await installUploadedCard(zip, dataDir, { beforeSwap: () => { player.unload(); current = null; } });
          await scan();
          return { name: card.cfg.name };
        } finally { swapping = false; }
      },
      onForget: () => { const d = uploadedDir(); if (d) { player.unload(); current = null; fs.rmSync(d, { recursive: true, force: true }); log('uploaded card removed'); scan().catch(() => {}); } },
    }) : null;
    webPort = wantWeb;
    if (web) {
      const ips = localIps();
      log(`control page: ${(ips.length ? ips : ['<this device>']).map((ip) => `http://${ip}:${wantWeb}/`).join('  ')}  (on this device: http://localhost:${wantWeb}/)`);
    }
  }
  const wantOsc = c ? c.osc.port : 0;
  if (!osc) osc = new OscServer(({ address, args: a }) => {
    const v = a.length ? Number(a[0]) : 1;
    if (address === '/am/next' && v >= 0.5) player.next();
    else if (address === '/am/prev' && v >= 0.5) player.prev();
    else if (address === '/am/stop' && v >= 0.5) player.stop('stopped');
    else if (address === '/am/play') player.play(a.length ? (Number(a[0]) | 0) - 1 : player.index);
    else if (/^\/am\/play\/\d+$/.test(address) && v >= 0.5) player.play(Number(address.split('/')[3]) - 1);
    else if (address === '/am/brightness' || address === '/am/master') player.setBrightness(v);
  });
  osc.setPort(wantOsc > 0, wantOsc);
}

async function scan(fromTimer = false) {
  if (fromTimer && swapping) return;
  if (flag('automount')) await automount({ log });
  const dir = uploadedDir() || (fixed ? (cardDirIn(fixed) || (fixed.toUpperCase().endsWith('ARABMATRIX') ? fixed : null)) : findCards(candidateRoots())[0]);
  let stamp = null;
  try { if (dir) stamp = loadCard(dir).stamp; } catch (e) { if (!current || current.dir !== dir) log(`card at ${dir}: ${e.message}`); }
  if (!stamp) {
    if (current) { log('card removed'); player.unload(); current = null; applyServices(); }
    return;
  }
  if (current && current.stamp === stamp) return;
  try {
    const card = loadCard(dir);
    current = card;
    player.load(card);
    applyServices();
  } catch (e) { log(`card error: ${e.message}`); }
}

log(`ArabMatrix player started (${process.platform}) — waiting for a card (ARABMATRIX folder), or upload one from the control page…`);
applyServices();
await scan();
setInterval(() => { scan(true).catch((e) => log(e.message)); }, 3000);
setInterval(() => player.tick(), 1000);
const bye = () => { player.stop('exit'); setTimeout(() => { output.close(); process.exit(0); }, 400); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
