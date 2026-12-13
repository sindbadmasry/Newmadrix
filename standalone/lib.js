// الوحدة 2: المشغّل المستقل — بيلاقي الكارت، ويشغّل قائمة التشغيل والمواعيد، ويبعت Art-Net / sACN
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { extractZip } from '../engine/zip.js';
import { RecPlayer } from '../engine/recorder.js';
import { CARD_DIR, normCardConfig, cardDue, cardLastEvent } from '../public/shared/card.js';

// ---------- البحث عن الكارت ----------
const subdirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)); } catch { return []; } };

// الأماكن اللي الكارت ممكن يتركّب فيها
export function candidateRoots(platform = process.platform) {
  if (platform === 'win32') return 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`);
  if (platform === 'darwin') return subdirs('/Volumes');
  if (platform === 'android') { // موبايل أندرويد (Termux): الذاكرة الداخلية وفولدر التنزيلات وكارت الـ SD لو يتقري
    const home = os.homedir();
    return [
      '/storage/emulated/0', '/storage/emulated/0/Download', '/sdcard', '/sdcard/Download',
      path.join(home, 'storage', 'shared'), path.join(home, 'storage', 'downloads'),
      ...subdirs('/storage').filter((d) => !/\/(emulated|self)$/.test(d)),
      ...subdirs(path.join(home, 'storage')).filter((d) => /external/.test(d)),
    ];
  }
  return [
    '/boot/firmware', '/boot', // كارت نظام الـ Raspberry Pi نفسه (القسم اللي بيتفتح من ويندوز)
    '/run/arabmatrix', ...subdirs('/run/arabmatrix'),
    ...subdirs('/media'), ...subdirs('/media').flatMap(subdirs),
    ...subdirs('/mnt'), ...subdirs('/run/media').flatMap(subdirs),
  ];
}

// فولدر ARABMATRIX (بأي حالة حروف) جوه root وفيه config.json
export function cardDirIn(root) {
  let names;
  try { names = fs.readdirSync(root); } catch { return null; }
  const n = names.find((x) => x.toUpperCase() === CARD_DIR);
  if (!n) return null;
  const dir = path.join(root, n);
  return fs.existsSync(path.join(dir, 'config.json')) ? dir : null;
}

export function findCards(roots) {
  const out = [];
  for (const r of roots) { const d = cardDirIn(r); if (d && !out.includes(d)) out.push(d); }
  return out;
}

// بيقرا الكارت ويتأكد منه: { cfg, dir, stamp, problems }
export function loadCard(dir) {
  const file = path.join(dir, 'config.json');
  const raw = fs.readFileSync(file, 'utf8');
  const cfg = normCardConfig(JSON.parse(raw.replace(/^﻿/, '')));
  const problems = [];
  cfg.items = cfg.items.filter((it) => {
    const p = path.join(dir, it.file);
    if (!fs.existsSync(p)) { problems.push(`missing ${it.file}`); return false; }
    it.path = p;
    return true;
  });
  if (!cfg.items.length) throw new Error(`no playable shows (${problems.join(', ')})`);
  cfg.startItem = Math.min(cfg.startItem, cfg.items.length - 1);
  return { cfg, dir, stamp: `${dir}|${fs.statSync(file).mtimeMs}`, problems };
}

// ---------- كارت مرفوع من صفحة التحكم ----------
// بيفك الـ zip في فولدر مؤقت، يتأكد إنه كارت سليم، وبعدين بيحطه مكان القديم في dataDir/ARABMATRIX
function findCardIn(root, depth = 2) {
  const d = cardDirIn(root);
  if (d) return d;
  if (fs.existsSync(path.join(root, 'config.json'))) return root; // الـ zip فيه محتوى الفولدر من غير الفولدر نفسه
  if (depth > 0) for (const sub of subdirs(root)) { const x = findCardIn(sub, depth - 1); if (x) return x; }
  return null;
}

export async function installUploadedCard(zipFile, dataDir, { beforeSwap = () => {} } = {}) {
  const incoming = path.join(dataDir, '.incoming');
  fs.rmSync(incoming, { recursive: true, force: true });
  try {
    await extractZip(zipFile, incoming);
    const found = findCardIn(incoming);
    if (!found) throw new Error('no ARABMATRIX card (config.json) in the zip');
    const card = loadCard(found); // بيرمي خطأ لو الكارت بايظ
    if (card.problems.length) throw new Error(`the card is incomplete: ${card.problems.join(', ')}`);
    await beforeSwap();
    const target = path.join(dataDir, CARD_DIR);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(found, target);
    return loadCard(target);
  } finally {
    fs.rmSync(incoming, { recursive: true, force: true });
  }
}

// عناوين الجهاز على الشبكة (علشان نعرف نفتح صفحة التحكم). أندرويد الجديد ساعات بيمنعها.
export function localIps() {
  try {
    return Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  } catch { return []; }
}

// ---------- تركيب الفلاشات تلقائيًا (Linux، بصلاحية root) ----------
// بيركّب أي قسم في فلاشة أو كارت خارجي "قراءة بس" في /run/arabmatrix/<الاسم>
// (mmcblk0 = كارت النظام نفسه، وده بيتقرا من /boot/firmware)
export async function automount({ log = () => {} } = {}) {
  if (process.platform !== 'linux') return;
  let parts, mounts;
  try { parts = fs.readFileSync('/proc/partitions', 'utf8'); mounts = fs.readFileSync('/proc/mounts', 'utf8'); } catch { return; }
  const devs = parts.split('\n').map((l) => l.trim().split(/\s+/)[3]).filter((d) => d && (/^sd[a-z]+\d+$/.test(d) || /^mmcblk[1-9]p\d+$/.test(d)));
  const mounted = new Set(mounts.split('\n').map((l) => l.split(' ')[0]));
  const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 15000 }, (e) => res(!e)));
  for (const d of devs) {
    if (mounted.has(`/dev/${d}`)) continue;
    const dir = path.join('/run/arabmatrix', d);
    fs.mkdirSync(dir, { recursive: true });
    if (await run('mount', ['-o', 'ro', `/dev/${d}`, dir])) log(`mounted /dev/${d} at ${dir}`);
    else try { fs.rmdirSync(dir); } catch {}
  }
  // الفلاشة اتشالت: نفك التركيب
  for (const line of mounts.split('\n')) {
    const [dev, at] = line.split(' ');
    if (!at || !at.startsWith('/run/arabmatrix/')) continue;
    if (!devs.includes(path.basename(dev))) { await run('umount', ['-l', at]); try { fs.rmdirSync(at); } catch {} log(`unmounted ${at}`); }
  }
}

// ---------- المشغّل ----------
export class CardPlayer {
  constructor({ output, clock = () => new Date(), log = () => {}, now } = {}) {
    Object.assign(this, { output, clock, log, now });
    this.card = null; this.rp = null;
    this.index = 0; this.rep = 0; this.playing = false; this.stopReason = 'no card';
    this.brightness = 1; this.lastUniverses = null; this.frames = 0; this.schedMinute = '';
    this.remap = {};
  }

  // كارت جديد (أو اتغيّر)
  load(card) {
    this.stop('reload', false);
    this.card = card;
    const c = card.cfg;
    this.brightness = c.brightness;
    this.remap = c.outputs.remap || {};
    this.index = c.startItem;
    this.log(`card "${c.name}": ${c.items.length} shows${card.problems.length ? ` (${card.problems.join(', ')})` : ''}`);
    // بعد انقطاع الكهربا: لو فيه جدول، نطبّق آخر حدث كان المفروض حصل
    const last = c.schedule.length ? cardLastEvent(c.schedule, this.clock()) : null;
    const d = this.clock(); this.schedMinute = `${d.toDateString()} ${d.getHours()}:${d.getMinutes()}`;
    if (last) this.runEvent(last);
    else if (c.autostart) this.play(c.startItem);
    else this.stopReason = 'waiting';
  }

  unload() { this.stop('card removed'); this.card = null; }

  play(i = this.index) {
    if (!this.card) return;
    const items = this.card.cfg.items;
    this.stopRec();
    this.index = ((i % items.length) + items.length) % items.length;
    this.rep = 0; this.playing = true; this.stopReason = null;
    this.startRec();
  }
  next() { if (this.card) this.play(this.index + 1); }
  prev() { if (this.card) this.play(this.index - 1); }

  startRec() {
    const it = this.card.cfg.items[this.index];
    const forever = it.repeat === 0 || this.card.cfg.mode === 'single';
    const p = new RecPlayer(it.path, {
      loop: forever, now: this.now,
      onFrame: (u) => this.send(u),
      onEnd: () => { if (this.rp === p) this.itemEnded(); },
      onError: (e) => { this.log(`error in ${it.file}: ${e.message}`); if (this.rp === p) { this.rp = null; setTimeout(() => this.playing && this.itemEnded(), 1000); } },
    });
    this.rp = p;
    this.log(`▶ ${this.index + 1}. ${it.name}`);
  }

  itemEnded() {
    const c = this.card.cfg, it = c.items[this.index];
    this.rp = null;
    if (++this.rep < it.repeat) { this.startRec(); return; }
    if (this.index + 1 < c.items.length) { this.index++; this.rep = 0; this.startRec(); return; }
    if (c.loop) { this.index = 0; this.rep = 0; this.startRec(); return; }
    this.stop('end');
  }

  stopRec() { if (this.rp) { this.rp.stop(); this.rp = null; } }

  // إيقاف = إطفاء: بنبعت أصفار كام مرة علشان الكونترولر ما يفضلش على آخر فريم
  stop(reason = 'stopped', blackout = true) {
    this.stopRec();
    this.playing = false; this.stopReason = reason;
    if (blackout && this.lastUniverses) {
      const zero = this.lastUniverses.map((u) => ({ ...u, data: new Uint8Array(u.data.length) }));
      for (let k = 0; k < 3; k++) setTimeout(() => this.output.send(zero, this.prio()), k * 100);
    }
  }

  prio() { return this.card ? this.card.cfg.outputs.sacnPriority : 100; }

  setBrightness(v) { this.brightness = Math.max(0, Math.min(1, Number(v) || 0)); }

  send(universes) {
    const k = this.brightness, remap = this.remap;
    const out = universes.map((u) => {
      const ip = Object.prototype.hasOwnProperty.call(remap, u.ip) && remap[u.ip] ? remap[u.ip] : u.ip;
      if (k >= 0.999 && ip === u.ip) return u;
      let data = u.data;
      if (k < 0.999) { data = new Uint8Array(u.data.length); for (let i = 0; i < data.length; i++) data[i] = u.data[i] * k + 0.5; }
      return { ...u, ip, data };
    });
    this.lastUniverses = out;
    this.frames++;
    this.output.send(out, this.prio());
  }

  runEvent(e) {
    if (e.action === 'play') this.play(e.item);
    else if (e.action === 'stop') this.stop('schedule');
    else if (e.action === 'resume' && !this.playing) this.play(this.index);
  }

  // كل ثانية تقريبًا
  tick() {
    if (!this.card) return;
    const d = this.clock(), key = `${d.toDateString()} ${d.getHours()}:${d.getMinutes()}`;
    if (key === this.schedMinute) return;
    this.schedMinute = key;
    for (const e of cardDue(this.card.cfg.schedule, d)) this.runEvent(e);
  }

  status() {
    const c = this.card && this.card.cfg;
    return {
      card: c ? { name: c.name, dir: this.card.dir, created: c.created, problems: this.card.problems, schedule: c.schedule.length } : null,
      items: c ? c.items.map((it) => ({ name: it.name, seconds: it.seconds, repeat: it.repeat })) : [],
      index: this.index, playing: this.playing, reason: this.stopReason,
      pos: this.rp ? this.rp.pos : 0, brightness: this.brightness, frames: this.frames,
      packets: this.output.packets || 0, error: this.output.lastError || null,
    };
  }
}
