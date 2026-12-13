// ArabMatrix — محرّك إضاءة LED بنظام Pixel Mapping
// يشغّل المؤثرات ويرسلها Art-Net / sACN، ويقدّم واجهة تحكم عبر المتصفح
// يعمل وحده (node server.js) أو من داخل تطبيق سطح المكتب (electron/main.js)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createShow, normalizeShow, applyAction } from './public/shared/state.js';
import { Mixer } from './engine/mixer.js';
import { buildPatch, fillDmx } from './engine/patch.js';
import { Output } from './engine/output.js';
import { listSerialPorts } from './engine/usbdmx.js';

function universeLabel(x) {
  if (x.protocol === 'ddp') return `DDP → ${x.ip || '(بدون IP)'} · ${x.data.length / x.bpp} بكسل`;
  if (x.protocol === 'usbdmx') return `USB-DMX → ${x.ip || '(بدون منفذ)'}`;
  if (x.protocol === 'opendmx') return `Open DMX → ${x.ip || '(بدون منفذ)'}`;
  return `${x.protocol === 'sacn' ? 'sACN' : 'Art-Net'} ${x.universe} → ${x.ip || 'Multicast'}`;
}
import { ArtnetInput } from './engine/input.js';
import { touchesScript } from './engine/script.js';
import { renderTest, TEST_MODES } from './engine/testpattern.js';
import { discover } from './engine/discovery.js';
import { BeatClock } from './engine/beat.js';
import { Auth } from './engine/auth.js';
import { ZoneRenderer } from './engine/zones.js';
import { dueEvents, catchUpEvents } from './public/shared/schedule.js';

// وضع العرض فقط: المسموح بس اللي مش بيغيّر حاجة (أو بيانات مشتقة زي صور النص)
const LOCKED_CMDS = new Set(['dmx', 'serialPorts', 'onset', 'unlock']);
const lockedAllowed = (a) => a.type === 'setParam' && (a.key === 'bitmap' || a.key === 'atlas');
import os from 'node:os';

// عناوين الجهاز على الشبكة (علشان تفتح البرنامج من موبايل أو لابتوب تاني)
function lanAddresses(port) {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}/m`);
  }
  return out;
}

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogv': 'video/ogg', '.mkv': 'video/x-matroska',
};
export const MEDIA_EXT = new Set(['.mp4', '.m4v', '.webm', '.mov', '.ogv', '.mkv']);
// اسم ملف آمن جوه مجلد media (من غير مسارات)
export function mediaName(n) {
  n = path.basename(String(n || '')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return n && !n.startsWith('.') && MEDIA_EXT.has(path.extname(n).toLowerCase()) ? n.slice(0, 200) : '';
}
const PATCH_ACTIONS = new Set(['setMatrix', 'addSegment', 'setSegment', 'removeSegment', 'autoPatch', 'replaceShow']);
const isLoopback = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';

export function start({ port = 8080, host = '0.0.0.0', showFile = path.join(ROOT, 'data', 'show.json'), authFile, isLocal = isLoopback, clock = () => new Date(), log = console.log } = {}) {
  const auth = new Auth(authFile || path.join(path.dirname(showFile), 'auth.json'));
  const mediaDir = path.join(path.dirname(showFile), 'media');
  const listMedia = () => {
    try {
      return fs.readdirSync(mediaDir).filter((n) => mediaName(n) === n)
        .map((name) => ({ name, size: fs.statSync(path.join(mediaDir, name)).size })).sort((a, b) => a.name.localeCompare(b.name));
    } catch { return []; }
  };
  // ---------- تحميل / حفظ العرض ----------
  let show;
  try { show = normalizeShow(JSON.parse(fs.readFileSync(showFile, 'utf8'))); }
  catch { show = createShow(); }

  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 800);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    try {
      fs.mkdirSync(path.dirname(showFile), { recursive: true });
      fs.writeFileSync(showFile, JSON.stringify(show));
    } catch (e) { log('تعذّر حفظ العرض:', e.message); }
  }

  // ---------- المحرّك ----------
  const mixer = new Mixer();
  const zones = new ZoneRenderer();
  const output = new Output();
  let patch = buildPatch(show);
  let audio = { level: 0, bass: 0, mid: 0, treble: 0, bands: [] };
  const inputs = { video: null };
  let manualVideoAt = -1e9; // آخر مرة واجهة بعتت فيديو يدوي (كاميرا/ملف) — ليه الأولوية على فيديو المحرّك
  let fade = null; // { from, to, start, dur }
  const cue = { active: false, index: -1, nextAt: 0, nextBeat: 0 };
  const stats = { fps: 0, frames: 0, lastStat: Date.now() };
  const t0 = performance.now();
  const now = () => (performance.now() - t0) / 1000;
  let running = true;
  const test = { mode: 'off', speed: 10 };
  const beat = new BeatClock();
  let testFrame = new Float32Array(0);
  const pollListeners = new Set();

  function startFade(to, dur) {
    if (!(dur > 0)) { show.crossfader = to; fade = null; return; }
    fade = { from: show.crossfader, to, start: now(), dur };
  }

  function engineAction(a) {
    show = applyAction(show, a);
    broadcast({ type: 'action', action: a });
    scheduleSave();
  }

  // يحمّل مشهدًا في الـ Deck غير الظاهر وينتقل إليه
  function goPlace(place, dur) {
    if (!show.storage[place]) return;
    const target = show.crossfader < 0.5 ? 'B' : 'A';
    engineAction({ type: 'loadPlace', deck: target, place });
    startFade(target === 'B' ? 1 : 0, dur);
  }

  function cueStart(index) {
    if (!show.cues.length) { cue.active = false; return; }
    index = ((index % show.cues.length) + show.cues.length) % show.cues.length;
    const c = show.cues[index];
    const target = show.crossfader < 0.5 ? 'B' : 'A';
    const fade = Math.max(0, Number(c.fade) || 0), hold = Number(c.hold) || 0;
    // بالضربات: الانتقال والثبات يُحسبان بعدد الضربات حسب الـ BPM الحالي
    const spb = show.cueUnit === 'beats' ? 60 / beat.bpm : 1;
    if (show.storage[c.place]) engineAction({ type: 'loadPlace', deck: target, place: c.place });
    startFade(target === 'B' ? 1 : 0, fade * spb);
    cue.index = index;
    cue.nextAt = now() + fade + Math.max(0.1, hold);
    cue.nextBeat = Math.round(beat.pos) + fade + Math.max(1, hold);
  }

  // ---------- جدول المواعيد والتشغيل عند الفتح ----------
  function runEvent(e, instant) {
    const fadeDur = instant ? 0 : Math.max(0, Number(e.fade) || 0);
    switch (e.action) {
      case 'place': cue.active = false; goPlace(e.place | 0, fadeDur); break;
      case 'cues': cue.active = true; cue.index = -1; cueStart(0); break;
      case 'cueStop': cue.active = false; break;
      case 'blackout': show.blackout = true; broadcastValue('blackout', true); break;
      case 'unblackout': show.blackout = false; broadcastValue('blackout', false); break;
      case 'zone': if (show.zones.some((z) => z.id === e.zone)) engineAction({ type: 'setZone', id: e.zone, key: 'place', value: e.place | 0 }); break;
      case 'outputOn': case 'outputOff': engineAction({ type: 'setOutput', key: 'enabled', value: e.action === 'outputOn' }); break;
    }
    scheduleSave();
  }
  let schedMinute = '';
  function checkSchedule() {
    const d = clock(), key = `${d.toDateString()} ${d.getHours()}:${d.getMinutes()}`;
    if (key === schedMinute) return;
    schedMinute = key;
    for (const e of dueEvents(show.schedule, d)) runEvent(e, false);
  }
  function startupRun() {
    const st = show.startup || {};
    if (st.output && !show.output.enabled) engineAction({ type: 'setOutput', key: 'enabled', value: true });
    if (st.action === 'place') runEvent({ action: 'place', place: st.place }, true);
    if (st.action === 'cues') runEvent({ action: 'cues' }, true);
    if (st.action === 'schedule') for (const e of catchUpEvents(show.schedule, clock())) runEvent(e, true);
    // الحدث اللي ميعاده الدقيقة دي اتطبق خلاص بالـ catch-up
    const d = clock(); schedMinute = `${d.toDateString()} ${d.getHours()}:${d.getMinutes()}`;
  }

  // ---------- التحكم من كونسول إضاءة (Art-Net In) ----------
  const dmxIn = { last: [], fadeTime: 2 };
  const artIn = new ArtnetInput({
    onPollReply: (m) => { for (const fn of pollListeners) fn(m); },
    isOwn: (r) => {
      try { return r.port === output.sock.address().port; } catch { return false; }
    },
    onDmx: (universe, data) => {
      if (!show.input.enabled || universe !== (show.input.universe | 0)) return;
      const base = Math.max(0, (show.input.channel | 0) - 1);
      const v = [0, 1, 2, 3, 4].map((i) => data[base + i] ?? 0);
      const first = dmxIn.last.length === 0;
      const changed = (i) => dmxIn.last[i] !== v[i];
      if (changed(4)) dmxIn.fadeTime = (v[4] / 255) * 10;
      if (changed(0)) { show.master = v[0] / 255; broadcastValue('master', show.master); }
      // أول حزمة تسجّل القيم فقط حتى لا يقفز الكروس فيدر أو يتشغّل مشهد فجأة
      if (!first) {
        if (changed(1)) { fade = null; show.crossfader = v[1] / 255; }
        if (changed(2) && v[2] >= 1 && v[2] <= show.storage.length) goPlace(v[2] - 1, dmxIn.fadeTime);
      }
      if (changed(3)) { show.blackout = v[3] >= 128; broadcastValue('blackout', show.blackout); }
      dmxIn.last = v;
    },
  });
  artIn.setEnabled(show.input.enabled);

  function broadcastValue(key, value) {
    broadcast({ type: 'action', action: { type: 'setGlobal', key, value } });
  }

  // ---------- حلقة الرسم ----------
  let last = now();
  let lastPreview = 0;
  function tick() {
    if (!running) return;
    const t = now(), dt = Math.min(0.1, t - last);
    last = t;

    if (fade) {
      const k = Math.min(1, (t - fade.start) / fade.dur);
      show.crossfader = fade.from + (fade.to - fade.from) * k;
      if (k >= 1) fade = null;
    }
    beat.advance(dt);
    checkSchedule();
    if (cue.active && (show.cueUnit === 'beats' ? beat.pos >= cue.nextBeat : t >= cue.nextAt)) cueStart(cue.index + 1);

    let frame = mixer.render(show, t, dt, audio, inputs, beat.state);
    if (!show.freeze && show.zones.length) zones.apply(show, frame, t, dt, audio, inputs, beat.state, show.blackout ? 0 : show.master);
    if (test.mode !== 'off') {
      if (testFrame.length !== frame.length) testFrame = new Float32Array(frame.length);
      frame = renderTest(test, testFrame, patch, t);
    }

    // نملأ قنوات DMX دائمًا (لشاشة المراقبة)، ونرسل فقط لو الإرسال شغال
    // أنماط الاختبار بدون جاما حتى تظهر القيم كما هي (255)
    fillDmx(patch, frame, test.mode !== 'off' ? 1 : Number(show.output.gamma) || 1);
    if (show.output.enabled) output.send(patch.universes, Number(show.output.sacnPriority) || 100);

    if (t - lastPreview >= 1 / 30 && wss.clients.size) {
      lastPreview = t;
      sendPreview(frame);
    }

    stats.frames++;
    const ms = Date.now();
    if (ms - stats.lastStat >= 250) {
      stats.fps = Math.round((stats.frames * 1000) / (ms - stats.lastStat));
      stats.frames = 0; stats.lastStat = ms;
      broadcast({
        type: 'live', crossfader: show.crossfader, fps: stats.fps,
        cue: { active: cue.active, index: cue.index },
        out: { packets: output.packets, error: output.lastError, universes: patch.universes.length, channels: patch.channels, pixels: patch.pixels },
        input: { packets: artIn.packets, error: artIn.error, listening: !!artIn.sock },
        scriptErrors: mixer.errors,
        test,
        beat: beat.state,
      });
    }

    const interval = 1000 / Math.max(1, Math.min(120, show.fps || 40));
    setTimeout(tick, Math.max(1, interval - (now() - t) * 1000));
  }

  // المعاينة تتصغّر للمصفوفات الكبيرة (حد أقصى ~16 ألف بكسل لكل صورة)
  // الخرج للأجهزة يفضل بالدقة الكاملة — ده بس اللي بيتعرض في الواجهة
  const PREVIEW_MAX = 16384;
  function sendPreview(frame) {
    const { w, h } = show.matrix;
    const step = Math.max(1, Math.ceil(Math.sqrt((w * h) / PREVIEW_MAX)));
    const pw = Math.ceil(w / step), ph = Math.ceil(h / step), n = pw * ph * 3;
    const buf = Buffer.allocUnsafe(5 + n * 3);
    buf[0] = 1; buf.writeUInt16LE(pw, 1); buf.writeUInt16LE(ph, 3);
    [frame, mixer.A, mixer.B].forEach((src, k) => {
      let o = 5 + k * n;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          const j = (y * w + x) * 3;
          buf[o++] = src[j] * 255 + 0.5; buf[o++] = src[j + 1] * 255 + 0.5; buf[o++] = src[j + 2] * 255 + 0.5;
        }
      }
    });
    for (const c of wss.clients) if (c.authed && c.readyState === 1 && c.bufferedAmount < 2e6) c.send(buf);
  }

  // ---------- الخادم ----------
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (url === '/api/show') {
      const token = new URL(req.url, 'http://x').searchParams.get('token');
      if (auth.enabled && !isLocal(req.socket.remoteAddress) && !auth.hasToken(token)) { res.writeHead(401); return res.end('password required'); }
      res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="show.json"' });
      return res.end(JSON.stringify(show, null, 1));
    }
    const allowed = () => !auth.enabled || isLocal(req.socket.remoteAddress) || auth.hasToken(new URL(req.url, 'http://x').searchParams.get('token'));
    if (url === '/api/media') {
      if (!allowed()) { res.writeHead(401); return res.end('password required'); }
      if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(listMedia())); }
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      if (auth.locked) { res.writeHead(423); return res.end('locked'); }
      const name = mediaName(new URL(req.url, 'http://x').searchParams.get('name'));
      if (!name) { res.writeHead(400); return res.end('bad name'); }
      fs.mkdirSync(mediaDir, { recursive: true });
      const tmp = path.join(mediaDir, `.${name}.${process.pid}.part`);
      const outF = fs.createWriteStream(tmp);
      let size = 0, failed = false;
      req.on('data', (c) => { size += c.length; if (size > 4 * 1024 ** 3 && !failed) { failed = true; req.destroy(); } });
      req.pipe(outF);
      outF.on('finish', () => {
        if (failed) { fs.rm(tmp, () => {}); return; }
        fs.rename(tmp, path.join(mediaDir, name), (e) => {
          res.writeHead(e ? 500 : 200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(e ? { error: e.message } : { name, size }));
          if (!e) broadcast({ type: 'media', list: listMedia() });
        });
      });
      req.on('error', () => fs.rm(tmp, () => {}));
      return;
    }
    if (url.startsWith('/media/')) {
      if (!allowed()) { res.writeHead(401); return res.end(); }
      const name = mediaName(url.slice(7));
      const file = name && path.join(mediaDir, name);
      let st; try { st = file && fs.statSync(file); } catch {}
      if (!st) { res.writeHead(404); return res.end('not found'); }
      const type = MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m && (m[1] || m[2])) { // الفيديو بيطلب أجزاء (للّف والتقديم)
        let a = m[1] ? +m[1] : st.size - +m[2], b = m[1] && m[2] ? +m[2] : st.size - 1;
        a = Math.max(0, a); b = Math.min(st.size - 1, b);
        if (a > b) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
        res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1 });
        return fs.createReadStream(file, { start: a, end: b }).pipe(res);
      }
      res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': st.size });
      return fs.createReadStream(file).pipe(res);
    }
    const page = url === '/' ? 'index.html' : url === '/m' || url === '/m/' ? 'mobile.html' : url === '/player' ? 'player.html' : url; // /m = صفحة الموبايل
    const file = path.normalize(path.join(PUBLIC, page));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(data);
    });
  });

  const wss = new WebSocketServer({ server, maxPayload: 32 * 1024 * 1024 });

  function broadcast(msg, except) {
    const s = JSON.stringify(msg);
    for (const c of wss.clients) if (c !== except && c.authed && c.readyState === 1) c.send(s);
  }

  const players = () => [...wss.clients].filter((c) => c.isPlayer && c.authed && c.readyState === 1).length;
  const sendPlayers = () => broadcast({ type: 'players', n: players() });
  function sendState(ws) {
    ws.send(JSON.stringify({
      type: 'state', show, local: ws.isLocal, locked: auth.locked, players: players(), media: listMedia(),
      ...(ws.isLocal ? { auth: { enabled: auth.enabled }, lan: lanAddresses(server.address().port) } : {}),
    }));
  }

  wss.on('connection', (ws, req) => {
    ws.isLocal = isLocal(req.socket.remoteAddress);
    ws.ip = req.socket.remoteAddress;
    ws.authed = ws.isLocal || !auth.enabled;
    if (ws.authed) sendState(ws);
    else ws.send(JSON.stringify({ type: 'auth', required: true }));
    ws.on('close', () => { if (ws.isPlayer) { inputs.video = null; sendPlayers(); } });
    ws.on('message', (raw, isBinary) => {
      // جهاز تاني لسه مدخلش كلمة السر: مفيش غير رسالة الدخول
      if (!ws.authed) {
        if (isBinary || raw.length > 4096) return;
        let m; try { m = JSON.parse(raw); } catch { return; }
        if (m.type !== 'login') return;
        const r = auth.login(ws.ip, { password: m.password, token: m.token });
        if (!r.ok) return ws.send(JSON.stringify({ type: 'authFail', wait: r.wait || 0, byToken: !m.password }));
        ws.authed = true;
        if (r.token) ws.send(JSON.stringify({ type: 'token', token: r.token }));
        return sendState(ws);
      }
      if (isBinary) {
        // إطار فيديو من الواجهة: [2][w][h][rgb...] أو [3] لإيقاف المصدر
        // فيديو المحرّك (من المشغّل) بيقف لو فيه مصدر يدوي شغال من واجهة
        const b = raw, engineSrc = ws.isPlayer || ws.enginePlayer;
        if (auth.locked && !engineSrc) return;
        if (b[0] === 2 && b.length >= 5) {
          if (engineSrc && now() - manualVideoAt < 1000) return;
          const w = b.readUInt16LE(1), h = b.readUInt16LE(3);
          if (b.length === 5 + w * h * 3) {
            inputs.video = { w, h, data: new Uint8Array(b.buffer, b.byteOffset + 5, w * h * 3) };
            if (!engineSrc) manualVideoAt = now();
          }
        } else if (b[0] === 3) {
          if (!engineSrc) manualVideoAt = -1e9;
          if (!engineSrc || now() - manualVideoAt >= 1000) inputs.video = null;
        } else if (b[0] === 4) ws.enginePlayer = true;  // الواجهة هتشغّل فيديو المحرّك (مفيش مشغّل مخفي)
        else if (b[0] === 5) ws.enginePlayer = false;
        return;
      }
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.type === 'hello' && m.role === 'player') { ws.isPlayer = true; sendPlayers(); return; }
      if (m.type === 'action') {
        const a = m.action;
        if (auth.locked && !lockedAllowed(a)) {
          ws.send(JSON.stringify({ type: 'error', message: 'البرنامج مقفول (وضع العرض فقط). افتح القفل الأول.' }));
          sendState(ws);
          return;
        }
        if (!ws.isLocal && touchesScript(show, a)) {
          ws.send(JSON.stringify({ type: 'error', message: 'تعديل السكريبت مسموح فقط من نفس الجهاز اللي شغال عليه البرنامج.' }));
          sendState(ws);
          return;
        }
        show = applyAction(show, a);
        if (PATCH_ACTIONS.has(a.type)) patch = buildPatch(show);
        if (a.type === 'setGlobal' && a.key === 'crossfader') fade = null;
        if (a.type === 'replaceShow' || a.type === 'setInput') { artIn.setEnabled(show.input.enabled); dmxIn.last = []; }
        if (a.type === 'replaceShow') { for (const c of wss.clients) if (c.authed && c.readyState === 1) sendState(c); }
        else broadcast({ type: 'action', action: a }, ws); // المرسِل طبّقه محليًا بالفعل
        scheduleSave();
      } else if (m.type === 'audio') {
        audio = m.audio;
      } else if (m.type === 'cmd') {
        if (auth.locked && !LOCKED_CMDS.has(m.cmd)) return ws.send(JSON.stringify({ type: 'error', message: 'البرنامج مقفول (وضع العرض فقط). افتح القفل الأول.' }));
        if (m.cmd === 'lock') {
          if (!auth.setLock(m.pin)) return ws.send(JSON.stringify({ type: 'error', message: 'الرقم السري لازم يكون 4 حروف أو أكتر' }));
          broadcast({ type: 'lockInfo', locked: true });
        }
        if (m.cmd === 'unlock') {
          const r = auth.unlock(ws.ip, typeof m.pin === 'string' ? m.pin : '');
          if (r.ok) broadcast({ type: 'lockInfo', locked: false });
          else ws.send(JSON.stringify({ type: 'unlockFail', wait: r.wait || 0 }));
        }
        if (m.cmd === 'mediaDelete') {
          const name = mediaName(m.name);
          if (name) fs.rm(path.join(mediaDir, name), { force: true }, () => broadcast({ type: 'media', list: listMedia() }));
          if (name && show.video.file === name) { const a = { type: 'setVideo', video: { file: '' } }; show = applyAction(show, a); broadcast({ type: 'action', action: a }); scheduleSave(); }
        }
        if (m.cmd === 'videoRestart') broadcast({ type: 'videoRestart' });
        if (m.cmd === 'autoFade') startFade(show.crossfader < 0.5 ? 1 : 0, Number(m.dur) || 0);
        if (m.cmd === 'goPlace') goPlace(m.place | 0, Number(m.dur) || 0);
        if (m.cmd === 'cueGo') { cue.active = true; cueStart(cue.index < 0 ? 0 : cue.index + 1); }
        if (m.cmd === 'cuePlayFrom') { cue.active = true; cueStart(m.index | 0); }
        if (m.cmd === 'cueStop') { cue.active = false; }
        if (m.cmd === 'tap') beat.tap(now());
        if (m.cmd === 'onset') beat.onset(now());
        if (m.cmd === 'bpm') { beat.setBpm(m.value); beat.mode = 'manual'; }
        if (m.cmd === 'beatMode' && ['auto', 'manual'].includes(m.mode)) beat.mode = m.mode;
        if (m.cmd === 'beatAlign') beat.align(1);
        if (m.cmd === 'test' && TEST_MODES.includes(m.mode)) {
          test.mode = m.mode;
          if (m.speed > 0) test.speed = Math.min(200, Number(m.speed));
        }
        if (m.cmd === 'dmx') {
          const i = Math.max(0, Math.min(patch.universes.length - 1, m.index | 0));
          const u = patch.universes[i];
          ws.send(JSON.stringify({
            type: 'dmx', index: i,
            list: patch.universes.map(universeLabel),
            data: u ? Buffer.from(u.data.subarray(0, 512)).toString('base64') : '',
          }));
        }
        if (m.cmd === 'setPassword' && ws.isLocal) {
          auth.setPassword(m.password);
          // أي جهاز تاني كان داخل لازم يدخل بكلمة السر الجديدة
          for (const c of wss.clients) if (!c.isLocal) c.close(4001, 'password changed');
          for (const c of wss.clients) if (c.isLocal && c.readyState === 1) c.send(JSON.stringify({ type: 'authInfo', enabled: auth.enabled }));
        }
        if (m.cmd === 'serialPorts') {
          listSerialPorts().then((r) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'serialPorts', ...r })); });
        }
        if (m.cmd === 'discover') {
          discover({
            register: (fn) => { pollListeners.add(fn); return () => pollListeners.delete(fn); },
          }).then((nodes) => {
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'discovered', nodes }));
          });
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const actual = server.address().port;
      log(`ArabMatrix يعمل: افتح http://localhost:${actual}`);
      startupRun();
      tick();
      resolve({
        port: actual,
        close() {
          running = false;
          saveNow();
          artIn.close();
          output.close();
          for (const c of wss.clients) c.terminate();
          return new Promise((r) => server.close(() => r()));
        },
      });
    });
  });
}

// تشغيل مباشر: node server.js
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start({
    port: Number(process.env.PORT) || 8080,
    host: process.env.HOST || '0.0.0.0',
    showFile: process.env.SHOW_FILE || path.join(ROOT, 'data', 'show.json'),
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
