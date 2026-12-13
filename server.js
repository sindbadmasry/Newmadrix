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
import { OscServer } from './engine/osc.js';
import { RecWriter, RecPlayer } from './engine/recorder.js';
import { exportCard, planCard, copyCardTo, safeName } from './engine/card.js';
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
// اسم ملف تسجيل آمن
export function recName(n) {
  n = path.basename(String(n || '')).replace(/\.amrec$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120);
  return n && !n.startsWith('.') ? `${n}.amrec` : '';
}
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
  const recDir = path.join(path.dirname(showFile), 'recordings');
  const exportDir = path.join(path.dirname(showFile), 'exports');
  const cardJob = { running: false, last: null };
  const listRecs = () => {
    try {
      return fs.readdirSync(recDir).filter((n) => n.endsWith('.amrec') && recName(n) === n)
        .map((name) => { const s = fs.statSync(path.join(recDir, name)); return { name, size: s.size, at: s.mtimeMs }; }).sort((a, b) => b.at - a.at);
    } catch { return []; }
  };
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
    if (st.action === 'recording' && st.rec) playStart(st.rec, true);
    if (st.action === 'schedule') for (const e of catchUpEvents(show.schedule, clock())) runEvent(e, true);
    // الحدث اللي ميعاده الدقيقة دي اتطبق خلاص بالـ catch-up
    const d = clock(); schedMinute = `${d.toDateString()} ${d.getHours()}:${d.getMinutes()}`;
  }

  // ---------- Timecode خارجي (MTC / LTC من الواجهة، Art-Net Timecode، OSC) ----------
  // المحرّك نفسه بيشغّل أحداث التايم لاين، فالتزامن شغال حتى من غير واجهة
  const tc = { time: 0, at: -1e9, rate: 0, src: '', last: -1, lastSent: 0 };
  const tcRunning = () => now() - tc.at < 0.35;
  const tcPos = () => Math.max(0, tc.time - (Number(show.timeline.offset) || 0) + (tcRunning() ? now() - tc.at : 0));
  function onTimecode(src, time, rate) {
    if (show.timeline.source !== src || !Number.isFinite(time)) return;
    tc.time = time; tc.at = now(); tc.rate = rate || 0; tc.src = src;
  }
  function chaseTimecode(t) {
    if (show.timeline.source === 'song') { tc.last = -1; return; }
    const run = tcRunning(), pos = tcPos();
    if (run) {
      const events = show.timeline.events;
      if (tc.last < 0 || pos < tc.last - 0.05 || pos - tc.last > 1) {
        // قفزة (أو أول ما الـ Timecode يبدأ): آخر حدث قبل المكان الجديد فورًا
        const prev = events.filter((e) => e.t <= pos).sort((a, b) => a.t - b.t).pop();
        if (prev) { cue.active = false; goPlace(prev.place | 0, 0); }
      } else {
        for (const e of [...events].sort((a, b) => a.t - b.t)) if (e.t > tc.last && e.t <= pos) { cue.active = false; goPlace(e.place | 0, Number(e.fade) || 0); }
      }
      tc.last = pos;
    } else tc.last = -1;
    if (t - tc.lastSent > 0.1) { tc.lastSent = t; broadcast({ type: 'tc', pos, running: run, rate: tc.rate, src: show.timeline.source }); }
  }

  // ---------- التحكم عن بعد (OSC و HTTP) ----------
  // بيرجع true لو الأمر اتفهم
  function control(cmd, args = []) {
    const n = (i, d = 0) => (Number.isFinite(Number(args[i])) ? Number(args[i]) : d);
    const on = (i) => (args.length ? n(i) >= 0.5 : true);
    const clamp = (v) => Math.max(0, Math.min(1, v));
    const parts = cmd.split('/').filter(Boolean);
    if (auth.locked) return false;
    switch (parts[0]) {
      case 'master': show.master = clamp(n(0, show.master)); broadcastValue('master', show.master); return true;
      case 'crossfader': fade = null; show.crossfader = clamp(n(0, show.crossfader)); broadcastValue('crossfader', show.crossfader); return true;
      case 'blackout': case 'freeze': show[parts[0]] = on(0); broadcastValue(parts[0], show[parts[0]]); return true;
      case 'output': engineAction({ type: 'setOutput', key: 'enabled', value: on(0) }); return true;
      case 'level': { // /level/A 0.5  أو  /level/B 0.5 — سطوع الـ Deck
        const d = String(parts[1] || '').toUpperCase();
        if (d !== 'A' && d !== 'B') return false;
        engineAction({ type: 'setDeckLevel', deck: d, value: clamp(n(0, show.decks[d].level ?? 1)) }); return true;
      }
      case 'place': {
        // /place 3 [fade]  أو  /place/3 (زرار: بيشتغل لما القيمة 1)
        if (parts[1]) { if (args.length && n(0) < 0.5) return true; cue.active = false; goPlace(Number(parts[1]) - 1, n(0) > 1 ? n(0) : 0); return true; }
        cue.active = false; goPlace(n(0) - 1, args.length > 1 ? n(1) : 0); return true;
      }
      case 'autofade': // القيمة = زمن الانتقال؛ صفر = سيبان الزرار
        if (args.length && n(0) <= 0) return true;
        startFade(show.crossfader < 0.5 ? 1 : 0, args.length ? n(0) : 2); return true;
      case 'cue':
        if (args.length && n(0) < 0.5) return true;
        if (parts[1] === 'go') { cue.active = true; cueStart(cue.index < 0 ? 0 : cue.index + 1); return true; }
        if (parts[1] === 'stop') { cue.active = false; return true; }
        return false;
      case 'tap': if (args.length && n(0) < 0.5) return true; beat.tap(now()); return true;
      case 'bpm': beat.setBpm(n(0, beat.bpm)); beat.mode = 'manual'; return true;
      case 'zone': {
        const z = show.zones[(Number(parts[1]) || 0) - 1];
        if (!z || parts[2] !== 'place') return false;
        engineAction({ type: 'setZone', id: z.id, key: 'place', value: n(0) >= 1 ? n(0) - 1 : -1 }); return true;
      }
      case 'layer': {
        const deck = show.decks[parts[1] === 'B' || parts[1] === 'b' ? 'B' : 'A'];
        const l = deck && deck.layers[(Number(parts[2]) || 0) - 1];
        if (!l) return false;
        if (parts[3] === 'opacity') { engineAction({ type: 'setLayer', deck: parts[1] === 'B' || parts[1] === 'b' ? 'B' : 'A', id: l.id, key: 'opacity', value: clamp(n(0, l.opacity)) }); return true; }
        if (parts[3] === 'on') { engineAction({ type: 'setLayer', deck: parts[1] === 'B' || parts[1] === 'b' ? 'B' : 'A', id: l.id, key: 'on', value: on(0) }); return true; }
        return false;
      }
      case 'tc': onTimecode('osc', n(0), 0); return true;
      case 'rec':
        if (parts[1] === 'start') { if (!args.length || n(0) >= 0.5) recStart(); return true; }
        if (parts[1] === 'stop') { if (!args.length || n(0) >= 0.5) { recStop(); playStop(); } return true; }
        return false;
    }
    return false;
  }
  const osc = new OscServer(({ address, args }) => {
    if (!address.startsWith('/am/')) return;
    control(address.slice(4), args);
  });
  const syncOsc = () => osc.setPort(!!show.remote.osc, show.remote.oscPort);
  syncOsc();

  // ---------- التسجيل والتشغيل المستقل ----------
  const rec = { writer: null, name: '', player: null, playName: '', frame: null, loop: false };
  const recInfo = () => ({
    type: 'rec', list: listRecs(),
    recording: rec.writer ? { name: rec.name, secs: rec.writer.ms / 1000, bytes: rec.writer.bytes, error: rec.writer.error || null } : null,
    playing: rec.player ? { name: rec.playName, secs: rec.player.pos, loop: rec.loop } : null,
  });
  const sendRec = () => broadcast(recInfo());
  async function recStop() {
    if (!rec.writer) return;
    const w = rec.writer; rec.writer = null;
    await w.close();
    sendRec();
  }
  function recStart(name) {
    if (rec.writer || rec.player) return 'وقّف التسجيل أو التشغيل الحالي الأول';
    const file = recName(name || `تسجيل ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}`);
    if (!file) return 'اسم مش صالح';
    fs.mkdirSync(recDir, { recursive: true });
    rec.writer = new RecWriter(path.join(recDir, file), { fps: show.fps });
    rec.name = file;
    sendRec();
    return null;
  }
  function playStop() {
    if (!rec.player) return;
    rec.player.stop(); rec.player = null; rec.frame = null;
    sendRec();
  }
  function playStart(name, loop) {
    const file = recName(name);
    if (!file || !fs.existsSync(path.join(recDir, file))) return 'التسجيل مش موجود';
    if (rec.writer) return 'وقّف التسجيل الأول';
    playStop();
    rec.loop = !!loop; rec.playName = file;
    const p = new RecPlayer(path.join(recDir, file), {
      loop, onFrame: (u) => { rec.frame = u; },
      onEnd: () => { if (rec.player === p) playStop(); },
      onError: (e) => { log('تعذّر تشغيل التسجيل:', e.message); if (rec.player === p) playStop(); },
    });
    rec.player = p;
    sendRec();
    return null;
  }

  // ---------- التحكم من كونسول إضاءة (Art-Net In) ----------
  const dmxIn = { last: [], fadeTime: 2 };
  const artIn = new ArtnetInput({
    onPollReply: (m) => { for (const fn of pollListeners) fn(m); },
    onTimecode: (x) => onTimecode('artnet', x.time, x.fps),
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
  const syncArtIn = () => artIn.setEnabled(show.input.enabled || show.timeline.source === 'artnet');
  syncArtIn();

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
    chaseTimecode(t);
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
    if (rec.writer) rec.writer.write(patch.universes, t);
    // أثناء تشغيل تسجيل: الخرج من التسجيل بدل المؤثرات
    if (show.output.enabled) output.send(rec.player && rec.frame ? rec.frame : patch.universes, Number(show.output.sacnPriority) || 100);
    if ((rec.writer || rec.player) && t - (rec.lastSent || 0) > 1) { rec.lastSent = t; sendRec(); }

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
    const { w } = show.matrix, d = Math.max(1, show.matrix.d | 0 || 1), h1 = show.matrix.h, h = h1 * d;
    const step = Math.max(1, Math.ceil(Math.sqrt((w * h) / PREVIEW_MAX)));
    // في 3D بناخد الصفوف من كل شريحة لوحدها علشان الشرايح تفضل متساوية في المعاينة
    const rows = [];
    for (let z = 0; z < d; z++) for (let y = 0; y < h1; y += step) rows.push(z * h1 + y);
    const pw = Math.ceil(w / step), ph = rows.length, n = pw * ph * 3;
    const buf = Buffer.allocUnsafe(5 + n * 3);
    buf[0] = 1; buf.writeUInt16LE(pw, 1); buf.writeUInt16LE(ph, 3);
    [frame, mixer.A, mixer.B].forEach((src, k) => {
      let o = 5 + k * n;
      for (const y of rows) {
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
    if (url === '/api/status' || url.startsWith('/api/do/')) {
      // HTTP API: للـ Stream Deck وأنظمة التحكم. من متصفح لموقع تاني ممنوع (حماية من CSRF)
      const site = req.headers['sec-fetch-site'];
      const origin = req.headers.origin;
      if ((site && !['same-origin', 'none'].includes(site)) || (origin && origin !== `http://${req.headers.host}`)) { res.writeHead(403); return res.end('cross-site'); }
      const tok = new URL(req.url, 'http://x').searchParams.get('token') || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (auth.enabled && !isLocal(req.socket.remoteAddress) && !auth.hasToken(tok)) { res.writeHead(401); return res.end('password required'); }
      res.setHeader('content-type', 'application/json');
      if (url === '/api/status') {
        return res.end(JSON.stringify({
          master: show.master, levels: { A: show.decks.A.level ?? 1, B: show.decks.B.level ?? 1 }, blackout: show.blackout, freeze: show.freeze, crossfader: show.crossfader, output: show.output.enabled,
          locked: auth.locked, bpm: Math.round(beat.bpm * 10) / 10, fps: stats.fps, cue: { active: cue.active, index: cue.index },
          places: show.storage.map((p, i) => (p ? { n: i + 1, name: p.name } : null)).filter(Boolean),
          zones: show.zones.map((z, i) => ({ n: i + 1, name: z.name, place: z.place + 1 })),
          timecode: { source: show.timeline.source, running: tcRunning(), pos: tcPos() },
          recording: !!rec.writer, playing: rec.player ? rec.playName : null,
        }));
      }
      const q = new URL(req.url, 'http://x').searchParams;
      const args = ['value', 'fade'].filter((k) => q.has(k)).map((k) => Number(q.get(k)));
      const ok = control(url.slice(8), args);
      res.writeHead(ok ? 200 : auth.locked ? 423 : 404);
      return res.end(JSON.stringify({ ok }));
    }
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
    if (url.startsWith('/exports/')) {
      if (!allowed()) { res.writeHead(401); return res.end(); }
      const raw = url.slice(9), name = safeName(raw.replace(/\.zip$/, ''));
      const file = path.join(exportDir, `${name}.zip`);
      if (`${name}.zip` !== raw || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': fs.statSync(file).size, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}.zip` });
      return fs.createReadStream(file).pipe(res);
    }
    if (url.startsWith('/recordings/')) {
      if (!allowed()) { res.writeHead(401); return res.end(); }
      const name = recName(url.slice(12));
      const file = name && path.join(recDir, name);
      if (!name || name !== url.slice(12) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` });
      return fs.createReadStream(file).pipe(res);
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
        if (a.type === 'replaceShow' || a.type === 'setInput' || a.type === 'setTimeline') { syncArtIn(); if (a.type !== 'setTimeline') dmxIn.last = []; }
        if (a.type === 'replaceShow' || a.type === 'setRemote') syncOsc();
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
        if (m.cmd === 'tc' && ['mtc', 'ltc'].includes(m.src)) onTimecode(m.src, Number(m.time), Number(m.rate) || 0);
        if (m.cmd === 'oscStatus') ws.send(JSON.stringify({ type: 'oscStatus', on: !!osc.sock, port: osc.port, error: osc.error, packets: osc.packets }));
        if (m.cmd === 'recStart') { const e = recStart(m.name); if (e) ws.send(JSON.stringify({ type: 'error', message: e })); }
        if (m.cmd === 'recStop') recStop();
        if (m.cmd === 'recPlay') { const e = playStart(m.name, m.loop); if (e) ws.send(JSON.stringify({ type: 'error', message: e })); }
        if (m.cmd === 'recPlayStop') playStop();
        if (m.cmd === 'recList') ws.send(JSON.stringify(recInfo()));
        if (m.cmd === 'recDelete') {
          const name = recName(m.name);
          if (name && name !== rec.name && name !== rec.playName) fs.rm(path.join(recDir, name), { force: true }, sendRec);
        }
        if (m.cmd === 'cardPlan') {
          const p = planCard(show, show.card, { recDir, bpm: beat.bpm });
          const ips = [...new Set(patch.universes.filter((u) => u.protocol === 'artnet' || u.protocol === 'sacn' || u.protocol === 'ddp').map((u) => u.ip || ''))];
          ws.send(JSON.stringify({ type: 'cardPlan', errors: p.errors, items: p.items.map((it) => ({ label: it.label, seconds: it.seconds })), ips, serial: patch.universes.some((u) => u.protocol === 'usbdmx' || u.protocol === 'opendmx'), last: cardJob.last, running: cardJob.running }));
        }
        if (m.cmd === 'cardExport') {
          if (cardJob.running) return ws.send(JSON.stringify({ type: 'error', message: 'فيه تصدير شغال دلوقتي' }));
          const dest = ws.isLocal && typeof m.dest === 'string' && m.dest.trim() ? m.dest.trim() : null;
          cardJob.running = true;
          let lastSent = 0;
          broadcast({ type: 'cardProgress', done: 0, total: 1 });
          exportCard(show, show.card, {
            outDir: exportDir, recDir, fps: Math.max(10, Math.min(60, show.fps | 0 || 40)), bpm: beat.bpm,
            onProgress: (done, total) => { const t = Date.now(); if (t - lastSent > 250 || done >= total) { lastSent = t; broadcast({ type: 'cardProgress', done, total }); } },
          }).then((r) => {
            let written = null;
            if (dest) written = copyCardTo(r.dir, dest);
            cardJob.last = { name: r.name, zip: `/exports/${encodeURIComponent(r.name)}.zip`, zipSize: r.zipSize, items: r.items, written, at: Date.now() };
            broadcast({ type: 'cardDone', ...cardJob.last });
          }).catch((e) => {
            broadcast({ type: 'cardDone', error: e.message });
          }).finally(() => { cardJob.running = false; });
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
          playStop();
          if (rec.writer) rec.writer.close();
          artIn.close();
          osc.close();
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
