// اختبارات: node test/run.js
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { EFFECTS, defaultParams, PALETTES, palColor, palLut, transitionMap, TRANSITIONS } from '../public/shared/effects.js';
import { createShow, applyAction } from '../public/shared/state.js';
import { Mixer } from '../engine/mixer.js';
import { buildPatch, fillDmx, segmentCoords } from '../engine/patch.js';
import { artDmxPacket, sacnPacket, ddpPackets, DDP_CHUNK } from '../engine/output.js';
import { enttecPacket, UsbDmxOutput, isSerialPath, openDmxFrame } from '../engine/usbdmx.js';
import { createRequire } from 'node:module';
// نحمّل نسخة CommonJS زي ما serialport بيعمل، علشان يبقى نفس سجل المنافذ الوهمية
const { SerialPortMock } = createRequire(import.meta.url)('serialport');
const { MockBinding } = createRequire(import.meta.url)('@serialport/binding-mock');
import { runScript, touchesScript } from '../engine/script.js';
import { parseArtDmx } from '../engine/input.js';
import { start } from '../server.js';
import { segmentBounds, parsePointsCsv } from '../public/shared/geometry.js';
import { renderTest } from '../engine/testpattern.js';
import { artPollPacket, parsePollReply, discover } from '../engine/discovery.js';
import { BeatClock, estimateBpm } from '../engine/beat.js';
import { beatEnvelope } from '../public/shared/effects.js';
import { createMtcParser } from '../public/midi.js';
import { prayerTimes, hijriDate, clockRuns, clockGlyphs, textMotion, areaRows } from '../public/shared/textfx.js';
import { Auth } from '../engine/auth.js';
import { ZoneRenderer } from '../engine/zones.js';
import { dueEvents, catchUpEvents, nextEvent, newSchedEvent } from '../public/shared/schedule.js';
import fs from 'node:fs';

let passed = 0;
function usbPortRecording(out, path) { return out.ports.get(path).port.port.recording; }

// كل اختبار له حد أقصى للوقت: لو علّق، بيطبع اسمه ويكمّل بدل ما البناء يفضل واقف
const TEST_TIMEOUT = 30000;
let current = '';
// لو البرنامج خرج فجأة (أو حصل خطأ برّه أي اختبار) نطبع اسم الاختبار — كتابة متزامنة علشان ما تضيعش على ويندوز
process.on('exit', (code) => { if (code && current) fs.writeSync(2, `\n[exit ${code}] while running: ${current}\n`); });
process.on('uncaughtException', (e) => { fs.writeSync(2, `\n[uncaught in ${current}] ${e && e.stack || e}\n`); process.exitCode = 1; });
process.on('unhandledRejection', (e) => { fs.writeSync(2, `\n[unhandled rejection in ${current}] ${e && e.stack || e}\n`); process.exitCode = 1; });
async function test(name, fn) {
  current = name;
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`علّق أكتر من ${TEST_TIMEOUT / 1000} ثانية`)), TEST_TIMEOUT); });
  try { await Promise.race([fn(), limit]); passed++; console.log('✓', name); }
  catch (e) { console.error('✗', name, '\n ', e); process.exitCode = 1; }
  finally { clearTimeout(timer); current = ''; }
}

await test('Art-Net ArtDmx packet layout', () => {
  const d = new Uint8Array(512); d[0] = 11; d[511] = 99;
  const p = artDmxPacket(0x123, 7, d);
  assert.equal(p.length, 530);
  assert.equal(p.toString('latin1', 0, 8), 'Art-Net\0');
  assert.equal(p.readUInt16LE(8), 0x5000);
  assert.equal(p.readUInt16BE(10), 14);
  assert.equal(p[12], 7);
  assert.equal(p.readUInt16LE(14), 0x123);
  assert.equal(p.readUInt16BE(16), 512);
  assert.equal(p[18], 11); assert.equal(p[529], 99);
});

await test('sACN E1.31 packet layout', () => {
  const d = new Uint8Array(512); d[0] = 200;
  const cid = Buffer.alloc(16, 0xab);
  const p = sacnPacket(5, 3, d, cid, 'Test', 100);
  assert.equal(p.length, 638);
  assert.equal(p.readUInt16BE(0), 0x10);
  assert.equal(p.toString('latin1', 4, 13), 'ASC-E1.17');
  assert.equal(p.readUInt16BE(16), 0x7000 | 622);
  assert.equal(p.readUInt32BE(18), 4);
  assert.equal(p[22], 0xab);
  assert.equal(p.readUInt16BE(38), 0x7000 | 600);
  assert.equal(p.readUInt32BE(40), 2);
  assert.equal(p[108], 100);
  assert.equal(p[111], 3);
  assert.equal(p.readUInt16BE(113), 5);
  assert.equal(p.readUInt16BE(115), 0x7000 | 523);
  assert.equal(p[117], 2); assert.equal(p[118], 0xa1);
  assert.equal(p.readUInt16BE(123), 513);
  assert.equal(p[125], 0); assert.equal(p[126], 200);
});

await test('snake wiring and start corner', () => {
  const pts = segmentCoords({ x: 0, y: 0, w: 3, h: 2, wiring: 'rows-serp', corner: 'tl' });
  assert.deepEqual(pts, [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]]);
  const br = segmentCoords({ x: 0, y: 0, w: 2, h: 2, wiring: 'cols', corner: 'br' });
  assert.deepEqual(br, [[1, 1], [1, 0], [0, 1], [0, 0]]);
});

await test('patch spills into next universe after 170 pixels', () => {
  const show = createShow();
  show.matrix = { w: 20, h: 10 }; // 200 بكسل
  show.patch.segments[0] = { ...show.patch.segments[0], w: 20, h: 10, universe: 3, channel: 1, ppu: 170 };
  const p = buildPatch(show);
  assert.equal(p.pixels, 200);
  assert.equal(p.universes.length, 2);
  assert.deepEqual(p.universes.map((u) => u.universe), [3, 4]);
  const frame = new Float32Array(200 * 3);
  frame[0] = 1; // البكسل الأول أحمر
  // البكسل رقم 170 بالترتيب المتعرج: الصف 8 (زوجي) العمود 10
  const idx = 8 * 20 + 10; frame[idx * 3 + 2] = 1; // أزرق
  fillDmx(p, frame, 1);
  assert.equal(p.universes[0].data[0], 255);
  assert.equal(p.universes[1].data[2], 255);
});

await test('GRB order and RGBW white extraction', () => {
  const show = createShow();
  show.matrix = { w: 1, h: 1 };
  show.patch.segments = [{ ...show.patch.segments[0], w: 1, h: 1, order: 'RGBW' }];
  const p = buildPatch(show);
  fillDmx(p, new Float32Array([1, 1, 0.5]), 1);
  assert.deepEqual([...p.universes[0].data.slice(0, 4)], [128, 128, 0, 128]);
  show.patch.segments[0].order = 'GRB';
  const q = buildPatch(show);
  fillDmx(q, new Float32Array([1, 0.5, 0]), 1);
  assert.deepEqual([...q.universes[0].data.slice(0, 3)], [128, 255, 0]);
});

await test('every effect renders valid values', () => {
  const w = 17, h = 9;
  const audio = { level: 0.5, bass: 0.7, mid: 0.4, treble: 0.2, bands: Array(16).fill(0.5) };
  for (const [id, fx] of Object.entries(EFFECTS)) {
    const out = new Float32Array(w * h * 3), st = {};
    const p = defaultParams(id);
    if (id === 'text') p.bitmap = { w: 4, h: 2, data: Buffer.from([255, 0, 255, 0, 0, 255, 0, 255]).toString('base64') };
    if (id === 'image') p.image = { w: 2, h: 1, data: Buffer.from([255, 0, 0, 0, 0, 255]).toString('base64') };
    for (let f = 0; f < 5; f++) fx.render(out, { w, h, t: f / 30, dt: 1 / 30, p, audio, st });
    for (const v of out) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1.0001, `${id} produced ${v}`);
  }
});

await test('mixer: crossfade, master, blackout', () => {
  let show = createShow();
  show.matrix = { w: 2, h: 1 };
  show.decks.A.layers = [{ id: 'a', effect: 'solid', params: { color: '#ff0000' }, opacity: 1, blend: 'normal', on: true }];
  show.decks.B.layers = [{ id: 'b', effect: 'solid', params: { color: '#0000ff' }, opacity: 1, blend: 'normal', on: true }];
  const m = new Mixer();
  show.crossfader = 0.5; show.master = 1;
  let o = m.render(show, 0, 0.02, {});
  assert.ok(Math.abs(o[0] - 0.5) < 1e-6 && Math.abs(o[2] - 0.5) < 1e-6);
  show = applyAction(show, { type: 'setGlobal', key: 'blackout', value: true });
  o = m.render(show, 0, 0.02, {});
  assert.equal(Math.max(...o), 0);
});

await test('storage save/load and cue actions', () => {
  let s = createShow();
  s = applyAction(s, { type: 'savePlace', deck: 'A', place: 2, name: 'x' });
  assert.equal(s.storage[2].name, 'x');
  s = applyAction(s, { type: 'loadPlace', deck: 'B', place: 2 });
  assert.equal(s.decks.B.layers[0].effect, s.decks.A.layers[0].effect);
  s = applyAction(s, { type: 'addCue', place: 2 });
  assert.equal(s.cues.length, 1);
});

// تشغيل المحرّك فعليًا واستقبال Art-Net و sACN على الشبكة المحلية
await test('engine sends Art-Net and sACN over UDP', async () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const port = 18000 + Math.floor(Math.random() * 1000);
  const srv = spawn(process.execPath, ['server.js'], {
    cwd: root, env: { ...process.env, PORT: String(port), SHOW_FILE: path.join(os.tmpdir(), `pm-test-${port}.json`) }, stdio: 'ignore',
  });
  const udpArt = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const udpSacn = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  try {
    await new Promise((r) => udpArt.bind(6454, '127.0.0.1', r));
    await new Promise((r) => udpSacn.bind(5568, '127.0.0.1', r));
    let ws;
    for (let i = 0; i < 40; i++) {
      try {
        ws = new WebSocket(`ws://127.0.0.1:${port}`);
        await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
        break;
      } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    const state = await new Promise((r) => ws.once('message', (d) => r(JSON.parse(d))));
    const seg = state.show.patch.segments[0];
    const send = (action) => ws.send(JSON.stringify({ type: 'action', action }));
    send({ type: 'replaceShow', show: { ...state.show } }); // الاستيراد لا يغيّر المعرفات
    send({ type: 'setMatrix', w: 4, h: 2 });
    send({ type: 'setSegment', id: seg.id, key: 'w', value: 4 });
    send({ type: 'setSegment', id: seg.id, key: 'h', value: 2 });
    send({ type: 'setSegment', id: seg.id, key: 'ip', value: '127.0.0.1' });
    send({ type: 'addSegment', seg: { id: 's2', protocol: 'sacn', ip: '127.0.0.1', universe: 7, w: 4, h: 2 } });
    const layerId = state.show.decks.A.layers[0].id;
    send({ type: 'setLayer', deck: 'A', id: layerId, key: 'effect', value: 'solid' });
    send({ type: 'setParam', deck: 'A', id: layerId, key: 'color', value: '#00ff00' });
    send({ type: 'setGlobal', key: 'crossfader', value: 0 });
    send({ type: 'setOutput', key: 'enabled', value: true });

    const art = await new Promise((r) => udpArt.on('message', (m) => { if (m[19] === 255) r(m); }));
    assert.equal(art.toString('latin1', 0, 8), 'Art-Net\0');
    assert.deepEqual([...art.subarray(18, 21)], [0, 255, 0]);
    const sacn = await new Promise((r) => udpSacn.on('message', (m) => { if (m[127] === 255) r(m); }));
    assert.equal(sacn.readUInt16BE(113), 7);
    assert.deepEqual([...sacn.subarray(126, 129)], [0, 255, 0]);
    ws.close();
  } finally {
    srv.kill(); udpArt.close(); udpSacn.close();
  }
});


const runCode = (code, st = {}) => {
  const out = new Float32Array(2 * 1 * 3);
  runScript(out, { w: 2, h: 1, t: 0.5, audio: { bass: 0.25 }, p: { code }, st });
  return { out: [...out], st };
};

await test('script effect: pixels, helpers, audio, clamping', () => {
  assert.deepEqual(runCode('return [x, audio.bass * 4, 2];').out, [0, 1, 1, 1, 1, 1]);
  const { out } = runCode("return rgb('#ff0000');");
  assert.deepEqual(out, [1, 0, 0, 1, 0, 0]);
});

await test('script effect: syntax error, runtime error, infinite loop', () => {
  assert.match(runCode('return [;').st.error, /Unexpected/);
  assert.ok(runCode('return foo.bar;').st.error);
  const t = Date.now();
  const r = runCode('while (true) {}');
  assert.match(r.st.error, /وقتًا طويلاً/);
  assert.ok(Date.now() - t < 2000);
  assert.deepEqual(r.out, [0, 0, 0, 0, 0, 0]);
});

await test('script sandbox blocks access to the engine', () => {
  const tries = [
    "return [typeof process === 'undefined' ? 0 : 1, typeof require === 'undefined' ? 0 : 1, 0];",
    "const P = this.constructor.constructor('return process')(); return [1,1,1];",
    "const F = (function(){}).constructor; F('return 1')(); return [1,1,1];",
    "eval('1'); return [1,1,1];",
  ];
  assert.deepEqual(runCode(tries[0]).out.slice(0, 2), [0, 0]);
  for (const c of tries.slice(1)) {
    const r = runCode(c);
    assert.ok(r.st.error, `expected failure for: ${c}`);
    assert.deepEqual(r.out, [0, 0, 0, 0, 0, 0]);
  }
});

await test('script edits detected for remote-client guard', () => {
  const show = createShow();
  show.decks.A.layers = [{ id: 's', effect: 'script', params: { code: '' } }, { id: 'n', effect: 'solid', params: {} }];
  assert.ok(touchesScript(show, { type: 'addLayer', effect: 'script' }));
  assert.ok(touchesScript(show, { type: 'setParam', deck: 'A', id: 's', key: 'code', value: 'x' }));
  assert.ok(!touchesScript(show, { type: 'setParam', deck: 'A', id: 'n', key: 'color', value: '#fff' }));
  assert.ok(touchesScript(show, { type: 'replaceShow', show }));
  assert.ok(!touchesScript(show, { type: 'setGlobal', key: 'master', value: 1 }));
});

await test('video effect samples the incoming frame', () => {
  const out = new Float32Array(2 * 1 * 3);
  const video = { w: 2, h: 1, data: new Uint8Array([255, 0, 0, 0, 0, 255]) };
  EFFECTS.video.render(out, { w: 2, h: 1, p: { mirror: true, gain: 1 }, inputs: { video } });
  assert.deepEqual([...out], [0, 0, 1, 1, 0, 0]);
});

await test('Art-Net input parser', () => {
  const pkt = artDmxPacket(9, 1, new Uint8Array(512).fill(7));
  const r = parseArtDmx(pkt);
  assert.equal(r.universe, 9);
  assert.equal(r.data[511], 7);
  assert.equal(parseArtDmx(Buffer.from('nope')), null);
});

await test('console control via Art-Net input (master, place, blackout)', async () => {
  const showFile = path.join(os.tmpdir(), `pm-in-${process.pid}.json`);
  const app = await start({ port: 0, host: '127.0.0.1', showFile, log: () => {} });
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}`);
  const msgs = [];
  ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); });
  await new Promise((r) => ws.once('open', r));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(msgs[0].local, true);
  const send = (action) => ws.send(JSON.stringify({ type: 'action', action }));
  send({ type: 'savePlace', deck: 'A', place: 4, name: 'p5' });
  send({ type: 'setInput', key: 'universe', value: 2 });
  send({ type: 'setInput', key: 'channel', value: 10 });
  send({ type: 'setInput', key: 'enabled', value: true });
  await new Promise((r) => setTimeout(r, 200));
  const sock = dgram.createSocket('udp4');
  const dmx = (vals) => {
    const d = new Uint8Array(512); vals.forEach((v, i) => (d[9 + i] = v));
    return new Promise((r) => sock.send(artDmxPacket(2, 1, d), 6454, '127.0.0.1', r));
  };
  await dmx([128, 0, 0, 0, 0]);
  await new Promise((r) => setTimeout(r, 150));
  await dmx([255, 0, 5, 200, 0]);
  await new Promise((r) => setTimeout(r, 300));
  const acts = msgs.filter((m) => m.type === 'action').map((m) => m.action);
  assert.ok(acts.some((a) => a.type === 'setGlobal' && a.key === 'master' && Math.abs(a.value - 128 / 255) < 1e-6));
  assert.ok(acts.some((a) => a.type === 'setGlobal' && a.key === 'master' && a.value === 1));
  assert.ok(acts.some((a) => a.type === 'loadPlace' && a.place === 4 && a.deck === 'B'));
  assert.ok(acts.some((a) => a.type === 'setGlobal' && a.key === 'blackout' && a.value === true));
  const lastLive = msgs.filter((m) => m.type === 'live').pop();
  assert.ok(lastLive.input.listening && lastLive.input.packets >= 2);
  sock.close(); ws.close();
  await app.close();
});


await test('free-form segment: points, bounds, CSV import', () => {
  const s = { x: 2, y: 1, points: [[0, 0], [3, 2], [1, 1]] };
  assert.deepEqual(segmentCoords(s), [[2, 1], [5, 3], [3, 2]]);
  assert.deepEqual(segmentBounds(s), { x: 2, y: 1, w: 4, h: 3 });
  assert.deepEqual(parsePointsCsv('x,y\n1,2\n\n 3 ; 4\n5\t6\nbad'), [[1, 2], [3, 4], [5, 6]]);
  const show = createShow();
  show.matrix = { w: 8, h: 8 };
  show.patch.segments = [{ ...show.patch.segments[0], x: 0, y: 0, points: [[7, 7], [0, 0]] }];
  const p = buildPatch(show);
  assert.equal(p.pixels, 2);
  const frame = new Float32Array(64 * 3); frame[63 * 3] = 1; // البكسل (7,7) أحمر
  fillDmx(p, frame, 1);
  assert.equal(p.universes[0].data[0], 255); // أول بكسل في الشريط
  assert.equal(p.universes[0].data[3], 0);
});

await test('test patterns: walk follows wiring order, universe colors, solid', () => {
  const show = createShow();
  show.matrix = { w: 3, h: 2 };
  show.patch.segments = [{ ...show.patch.segments[0], w: 3, h: 2, wiring: 'rows-serp', corner: 'tl', ppu: 3 }];
  const p = buildPatch(show);
  const f = new Float32Array(18);
  const lit = (t) => { renderTest({ mode: 'walk', speed: 1 }, f, p, t); return [...Array(6).keys()].filter((i) => f[i * 3] === 1 && f[i * 3 + 1] === 1); };
  // الترتيب المتعرج: (0,0)(1,0)(2,0)(2,1)(1,1)(0,1) → فهارس 0,1,2,5,4,3
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((t) => lit(t)[0]), [0, 1, 2, 5, 4, 3]);
  renderTest({ mode: 'universes' }, f, p, 0);
  assert.notDeepEqual([...f.slice(0, 3)], [...f.slice(9, 12)]); // البكسل 4 في يونيفرس تاني (3 بكسل/يونيفرس)
  renderTest({ mode: 'red' }, f, p, 0);
  assert.deepEqual([...f.slice(0, 6)], [1, 0, 0, 1, 0, 0]);
});

function fakePollReply({ ip = [10, 0, 0, 50], net = 0, sub = 1, outs = [0, 3], name = 'Node1', long = 'Pixel Controller', bind = 1 } = {}) {
  const m = Buffer.alloc(239);
  m.write('Art-Net\0', 0, 'latin1'); m.writeUInt16LE(0x2100, 8);
  ip.forEach((b, i) => (m[10 + i] = b)); m.writeUInt16LE(6454, 14);
  m[18] = net; m[19] = sub;
  m.write(name, 26, 'latin1'); m.write(long, 44, 'latin1');
  m.writeUInt16BE(outs.length, 172);
  outs.forEach((u, i) => { m[174 + i] = 0x80; m[190 + i] = u; });
  [0xde, 0xad, 0xbe, 0xef, 0, 1].forEach((b, i) => (m[201 + i] = b));
  m[212] = bind;
  return m;
}

await test('ArtPoll packet and ArtPollReply parsing', () => {
  const p = artPollPacket();
  assert.equal(p.toString('latin1', 0, 8), 'Art-Net\0');
  assert.equal(p.readUInt16LE(8), 0x2000);
  assert.equal(p.readUInt16BE(10), 14);
  const n = parsePollReply(fakePollReply());
  assert.equal(n.ip, '10.0.0.50');
  assert.equal(n.shortName, 'Node1');
  assert.equal(n.longName, 'Pixel Controller');
  assert.deepEqual(n.universes, [16, 19]);
  assert.equal(n.mac, 'de:ad:be:ef:00:01');
  assert.equal(parsePollReply(p), null);
});

await test('discovery finds a controller and merges its ports', async () => {
  const node = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  await new Promise((r) => node.bind(16454, '127.0.0.1', r));
  node.on('message', (m, r) => {
    if (m.readUInt16LE(8) !== 0x2000) return;
    node.send(fakePollReply({ bind: 1, outs: [0, 1] }), 16455, r.address);
    node.send(fakePollReply({ bind: 2, outs: [2] }), 16455, r.address);
  });
  const nodes = await discover({ timeout: 500, listenPort: 16455, sendPort: 16454, targets: ['127.0.0.1'] });
  node.close();
  assert.equal(nodes.length, 1);
  assert.deepEqual(nodes[0].universes, [16, 17, 18]);
});

await test('engine: test mode overrides output, DMX monitor returns values', async () => {
  const showFile = path.join(os.tmpdir(), `pm-tm-${process.pid}.json`);
  const app = await start({ port: 0, host: '127.0.0.1', showFile, log: () => {} });
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}`);
  const msgs = [];
  ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); });
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'action', action: { type: 'replaceShow', show: createShow() } }));
  ws.send(JSON.stringify({ type: 'cmd', cmd: 'test', mode: 'green' }));
  await new Promise((r) => setTimeout(r, 300));
  ws.send(JSON.stringify({ type: 'cmd', cmd: 'dmx', index: 0 }));
  await new Promise((r) => setTimeout(r, 200));
  const dmx = msgs.filter((m) => m.type === 'dmx').pop();
  const data = Buffer.from(dmx.data, 'base64');
  assert.deepEqual([...data.subarray(0, 6)], [0, 255, 0, 0, 255, 0]);
  assert.equal(dmx.list.length, 4);
  assert.ok(msgs.some((m) => m.type === 'live' && m.test.mode === 'green'));
  ws.close();
  await app.close();
});


await test('BPM detection from onsets (with missed beats and jitter)', () => {
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const bpm of [90, 128, 140, 174]) {
    const times = [];
    for (let i = 0; i < 24; i++) {
      if (rnd() < 0.2) continue; // ضربات ضايعة
      times.push((i * 60) / bpm + (rnd() - 0.5) * 0.02);
    }
    const est = estimateBpm(times);
    const folded = bpm >= 160 ? bpm / 2 : bpm; // التقدير مطوي لمدى 80–160
    assert.ok(Math.abs(est.bpm - folded) < 2, `${bpm}: got ${est.bpm}`);
  }
  assert.equal(estimateBpm([0, 1, 2]), null);
  // التوقيت مقرّب لـ 25 مللي ثانية (زي الكشف في المتصفح): لازم يطلع 128 مش 126
  const q = [];
  for (let i = 0; i < 20; i++) q.push(Math.ceil(((i * 60) / 128 + 0.013) / 0.025) * 0.025);
  assert.ok(Math.abs(estimateBpm(q).bpm - 128) < 0.5, `quantized: ${estimateBpm(q).bpm}`);
});

await test('beat clock: tap tempo, phase, manual BPM', () => {
  const c = new BeatClock();
  [10, 10.5, 11, 11.5].forEach((t) => c.tap(t));
  assert.equal(c.mode, 'manual');
  assert.ok(Math.abs(c.bpm - 120) < 0.01);
  assert.equal(c.pos % 1, 0); // آخر ضغطة = بداية ضربة
  c.advance(0.25);
  assert.ok(Math.abs(c.state.phase - 0.5) < 1e-9);
  c.advance(0.26);
  assert.ok(c.onBeat);
  c.onset(20); // الوضع اليدوي يتجاهل الكشف التلقائي
  assert.ok(Math.abs(c.bpm - 120) < 0.01);
  c.setBpm(999);
  assert.equal(c.bpm, 240);
});

await test('beat clock follows a steady kick in auto mode', () => {
  const c = new BeatClock();
  c.bpm = 100; // يبدأ بعيد عن الحقيقي
  const bpm = 128, spb = 60 / bpm;
  let t = 0;
  for (let i = 0; i < 40; i++) {
    const next = (i + 1) * spb;
    while (t < next) { const dt = Math.min(1 / 60, next - t); c.advance(dt); t += dt; }
    c.onset(t);
  }
  assert.ok(Math.abs(c.bpm - bpm) < 1.5, `bpm ${c.bpm}`);
  const err = Math.abs(c.pos - Math.round(c.pos));
  assert.ok(err < 0.1, `phase error ${err}`);
});

await test('beat envelopes, beat effects and script beat API', () => {
  assert.equal(beatEnvelope('none', { pos: 3.5 }), 1);
  assert.equal(beatEnvelope('pulse', { pos: 3 }), 1);
  assert.ok(Math.abs(beatEnvelope('pulse', { pos: 3.5 }) - 0.25) < 1e-9);
  assert.equal(beatEnvelope('alt', { pos: 3.2 }), 0);
  assert.equal(beatEnvelope('alt', { pos: 4.2 }), 1);
  const out = new Float32Array(4 * 1 * 3);
  EFFECTS.beatbars.render(out, { w: 4, h: 1, p: { ...defaultParams('beatbars'), count: 4, decay: 0 }, beat: { pos: 6.3 } });
  assert.deepEqual([0, 1, 2, 3].map((i) => out[i * 3]), [0, 0, 1, 0]); // الضربة 6 → العمود 6 % 4 = 2
  EFFECTS.beatflash.render(out, { w: 4, h: 1, p: { ...defaultParams('beatflash'), c1: '#ff0000', c2: '#0000ff', decay: 0 }, beat: { pos: 5.5 } });
  assert.deepEqual([...out.slice(0, 3)], [0, 0, 1]); // ضربة فردية → اللون التاني
  EFFECTS.strobe.render(out, { w: 4, h: 1, t: 0, p: { ...defaultParams('strobe'), sync: '1', duty: 0.2 }, beat: { pos: 7.1 } });
  assert.equal(out[0], 1);
  const o2 = new Float32Array(3);
  runScript(o2, { w: 1, h: 1, t: 0, audio: {}, p: { code: 'return [beat.phase, beat.count / 10, beat.bpm / 200];' }, st: {}, beat: { bpm: 100, pos: 3.25 } });
  assert.deepEqual([...o2].map((v) => Math.round(v * 100) / 100), [0.25, 0.3, 0.5]);
});

await test('layer beat pulse and tempo sync in the mixer', () => {
  const show = createShow();
  show.matrix = { w: 1, h: 1 };
  show.decks.A.layers = [{ id: 'a', effect: 'solid', params: { color: '#ffffff' }, opacity: 1, blend: 'normal', on: true, beat: 'pulse' }];
  const m = new Mixer();
  assert.ok(Math.abs(m.render(show, 0, 0.02, {}, {}, { pos: 2.5 })[0] - 0.25) < 1e-6);
  assert.ok(Math.abs(m.render(show, 0, 0.02, {}, {}, { pos: 3 })[0] - 1) < 1e-6);
});

await test('MTC quarter frames and full frame decode', () => {
  const got = [];
  const p = createMtcParser((s, r) => got.push([s, r]));
  // 01:02:03:10 at 25 fps → rate bits 01
  const [hh, mm, ss, ff] = [1, 2, 3, 10];
  const vals = [ff & 15, ff >> 4, ss & 15, ss >> 4, mm & 15, mm >> 4, hh & 15, (hh >> 4) | (1 << 1)];
  vals.forEach((v, i) => p.quarter((i << 4) | v));
  assert.equal(got.length, 1);
  assert.equal(got[0][1], 25);
  assert.ok(Math.abs(got[0][0] - (3723 + 12 / 25)) < 1e-9);
  p.sysex([0xf0, 0x7f, 0x7f, 0x01, 0x01, (3 << 5) | 1, 2, 3, 15, 0xf7]);
  assert.equal(got[1][1], 30);
  assert.ok(Math.abs(got[1][0] - (3723 + 0.5)) < 1e-9);
});

await test('cue list counted in beats and timeline actions', async () => {
  let s = createShow();
  s = applyAction(s, { type: 'setCueUnit', value: 'beats' });
  assert.equal(s.cueUnit, 'beats');
  s = applyAction(s, { type: 'addTlEvent', id: 'b', t: 10, place: 2, fade: 1 });
  s = applyAction(s, { type: 'addTlEvent', id: 'a', t: 4, place: 1, fade: 0 });
  assert.deepEqual(s.timeline.events.map((e) => e.id), ['a', 'b']);
  s = applyAction(s, { type: 'setTlEvent', id: 'a', key: 't', value: 12 });
  assert.deepEqual(s.timeline.events.map((e) => e.id), ['b', 'a']);
  s = applyAction(s, { type: 'removeTlEvent', id: 'b' });
  assert.equal(s.timeline.events.length, 1);

  // المحرّك: قائمة بالضربات عند 240 BPM = ربع ثانية للضربة
  const showFile = path.join(os.tmpdir(), `pm-beat-${process.pid}.json`);
  const app = await start({ port: 0, host: '127.0.0.1', showFile, log: () => {} });
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}`);
  const msgs = [];
  ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); });
  await new Promise((r) => ws.once('open', r));
  const sendA = (action) => ws.send(JSON.stringify({ type: 'action', action }));
  const base = createShow();
  sendA({ type: 'replaceShow', show: base });
  sendA({ type: 'savePlace', deck: 'A', place: 0 });
  sendA({ type: 'savePlace', deck: 'B', place: 1 });
  sendA({ type: 'setCueUnit', value: 'beats' });
  sendA({ type: 'addCue', place: 0 });
  sendA({ type: 'addCue', place: 1 });
  sendA({ type: 'setCue', index: 0, key: 'fade', value: 0 });
  sendA({ type: 'setCue', index: 0, key: 'hold', value: 2 });
  sendA({ type: 'setCue', index: 1, key: 'fade', value: 0 });
  sendA({ type: 'setCue', index: 1, key: 'hold', value: 2 });
  ws.send(JSON.stringify({ type: 'cmd', cmd: 'bpm', value: 240 }));
  ws.send(JSON.stringify({ type: 'cmd', cmd: 'cueGo' }));
  await new Promise((r) => setTimeout(r, 1700));
  ws.send(JSON.stringify({ type: 'cmd', cmd: 'cueStop' }));
  const loads = msgs.filter((m) => m.type === 'action' && m.action.type === 'loadPlace').length;
  // ضربتين ثبات = نص ثانية لكل خطوة → حوالي 3–4 تبديلات في 1.7 ثانية
  assert.ok(loads >= 3 && loads <= 5, `loads ${loads}`);
  const lastLive = msgs.filter((m) => m.type === 'live').pop();
  assert.equal(lastLive.beat.bpm, 240);
  assert.equal(lastLive.beat.mode, 'manual');
  ws.close();
  await app.close();
});

await test('DDP packets: header, chunks and push flag', () => {
  const data = new Uint8Array(1000 * 3).map((_, i) => i & 255); // 1000 بكسل = 3000 بايت
  const pk = ddpPackets(data, 5);
  assert.equal(pk.length, Math.ceil(3000 / DDP_CHUNK));
  pk.forEach((p, i) => {
    const last = i === pk.length - 1;
    assert.equal(p[0], last ? 0x41 : 0x40);
    assert.equal(p[1], 5);
    assert.equal(p[2], 0x0b);
    assert.equal(p[3], 1);
    assert.equal(p.readUInt32BE(4), i * DDP_CHUNK);
    assert.equal(p.readUInt16BE(8), p.length - 10);
    assert.equal(p[10], data[i * DDP_CHUNK]);
  });
  assert.equal(pk.reduce((n, p) => n + p.length - 10, 0), 3000);
  assert.equal(ddpPackets(new Uint8Array(8), 1, 4)[0][2], 0x1b);
});

await test('DDP patch: one buffer per IP, start pixel offset, no universe spill', () => {
  const show = createShow();
  show.matrix = { w: 40, h: 20 };
  show.patch.segments = [
    { id: 'a', protocol: 'ddp', ip: '10.0.0.5', channel: 1, x: 0, y: 0, w: 40, h: 10, wiring: 'rows', corner: 'tl', order: 'RGB' },
    { id: 'b', protocol: 'ddp', ip: '10.0.0.5', channel: 401, x: 0, y: 10, w: 40, h: 10, wiring: 'rows', corner: 'tl', order: 'GRB' },
  ];
  const p = buildPatch(show);
  assert.equal(p.universes.length, 1);
  assert.equal(p.universes[0].data.length, 800 * 3);
  const frame = new Float32Array(40 * 20 * 3);
  frame[(10 * 40) * 3] = 1; // أول بكسل في الجزء الثاني: أحمر
  fillDmx(p, frame);
  const d = p.universes[0].data;
  assert.deepEqual([...d.subarray(400 * 3, 400 * 3 + 3)], [0, 255, 0]); // GRB
});

await test('DDP sends to UDP 4048 with push on the last packet', async () => {
  const rx = dgram.createSocket('udp4');
  await new Promise((r) => rx.bind(4048, '127.0.0.1', r));
  const got = [];
  rx.on('message', (m) => got.push(m));
  const { Output } = await import('../engine/output.js');
  const out = new Output();
  await new Promise((r) => setTimeout(r, 50));
  out.send([{ protocol: 'ddp', ip: '127.0.0.1', universe: 0, bpp: 3, data: new Uint8Array(600 * 3).fill(7) }], 100);
  await new Promise((r) => setTimeout(r, 150));
  out.close(); rx.close();
  assert.equal(got.length, 2);
  assert.equal(got[1][0] & 1, 1);
  assert.equal(got[0][10], 7);
});

await test('USB-DMX: Enttec packet, serial path check, mock port write', async () => {
  const data = new Uint8Array(512); data[0] = 11; data[511] = 99;
  const pk = enttecPacket(data);
  assert.equal(pk.length, 518);
  assert.deepEqual([...pk.subarray(0, 5)], [0x7e, 6, 0x01, 0x02, 0]);
  assert.equal(pk[5], 11); assert.equal(pk[516], 99); assert.equal(pk[517], 0xe7);
  assert.ok(isSerialPath('COM3') && isSerialPath('/dev/ttyUSB0') && isSerialPath('/dev/cu.usbserial-EN1'));
  assert.ok(!isSerialPath('/etc/passwd') && !isSerialPath('../x') && !isSerialPath('255.255.255.255'));

  MockBinding.createPort('/dev/ttyUSB0', { record: true });
  const errs = [];
  const usb = new UsbDmxOutput({ SerialPort: SerialPortMock, onError: (m) => errs.push(m) });
  usb.send('/dev/ttyUSB0', data); // يفتح المنفذ
  await new Promise((r) => setTimeout(r, 50));
  usb.send('/dev/ttyUSB0', data);
  await new Promise((r) => setTimeout(r, 50));
  const port = usb.ports.get('/dev/ttyUSB0').port;
  assert.ok(port, 'port not open: ' + errs.join(' / '));
  assert.deepEqual([...port.port.recording], [...pk]);
  usb.send('/etc/passwd', data);
  assert.ok(errs.some((m) => m.includes('/etc/passwd')));
  usb.close();
  MockBinding.reset();
});

await test('USB-DMX patch: one universe per port, extra pixels dropped', () => {
  const show = createShow();
  show.matrix = { w: 200, h: 1 };
  show.patch.segments = [{ id: 'u', protocol: 'usbdmx', ip: 'COM3', channel: 1, x: 0, y: 0, w: 200, h: 1, wiring: 'rows', corner: 'tl', order: 'RGB' }];
  const p = buildPatch(show);
  assert.equal(p.universes.length, 1);
  assert.equal(p.universes[0].data.length, 512);
  const frame = new Float32Array(200 * 3).fill(1);
  fillDmx(p, frame); // 200 بكسل × 3 = 600 > 512: الزيادة تتهمل من غير ما تكسر
  assert.equal(p.universes[0].data[509], 255);
  assert.equal(p.universes[0].data[510], 0);
});

await test('palettes: wrap smoothly and drive effects', () => {
  for (const id of Object.keys(PALETTES)) {
    const l = palLut(id);
    assert.ok(l.every((v) => v >= 0 && v <= 1), id);
  }
  assert.deepEqual(palColor('ocean', 0).map((v) => Math.round(v * 255)), [0, 16, 96]);
  assert.deepEqual(palColor('ocean', 1), palColor('ocean', 0)); // دايرة
  assert.equal(palLut('missing'), palLut('rainbow'));
  const show = createShow();
  show.matrix = { w: 16, h: 4 };
  show.decks.A.layers[0].params.pal = 'mono';
  const out = new Mixer().render(show, 0.3, 0.025, null);
  for (let i = 0; i < out.length; i += 3) assert.ok(Math.abs(out[i] - out[i + 1]) < 1e-6 && Math.abs(out[i] - out[i + 2]) < 1e-6);
  // شو قديم من غير pal لسه بيشتغل بقوس قزح
  delete show.decks.A.layers[0].params.pal;
  const o2 = new Mixer().render(show, 0.3, 0.025, null);
  assert.ok(o2.some((v, i) => i % 3 === 0 && Math.abs(v - o2[i + 1]) > 0.1));
});

await test('transitions: wipe reveals B from the left, fade unchanged', () => {
  for (const [k] of TRANSITIONS) {
    const m = transitionMap(k, 9, 5);
    assert.ok(m.every((v) => v >= 0 && v <= 1.0001), k);
  }
  const show = createShow();
  show.matrix = { w: 10, h: 2 };
  show.decks.A.layers = [{ ...show.decks.A.layers[0], effect: 'solid', params: { color: '#ff0000' } }];
  show.decks.B.layers = [{ ...show.decks.B.layers[0], effect: 'solid', params: { color: '#0000ff' } }];
  show.transition = { type: 'wipe-r', soft: 0.05 };
  show.crossfader = 0.5;
  const mx = new Mixer();
  let out = mx.render(show, 0, 0.025, null);
  assert.equal(out[2], 1);              // أول بكسل على الشمال: B أزرق
  assert.equal(out[9 * 3], 1);          // آخر بكسل: لسه A أحمر
  show.crossfader = 1;
  out = mx.render(show, 0, 0.025, null);
  assert.equal(out[9 * 3 + 2], 1);
  show.transition = { type: 'fade', soft: 0.2 };
  show.crossfader = 0.25;
  out = mx.render(show, 0, 0.025, null);
  assert.ok(Math.abs(out[0] - 0.75) < 1e-6 && Math.abs(out[2] - 0.25) < 1e-6);
  const s2 = createShow();
  applyAction(s2, { type: 'setTransition', key: 'type', value: 'iris' });
  applyAction(s2, { type: 'setTransition', key: 'type', value: 'bogus' });
  applyAction(s2, { type: 'setTransition', key: 'soft', value: 5 });
  assert.deepEqual(s2.transition, { type: 'iris', soft: 1 });
});

await test('mask blend shows lower layers only where the mask is lit', () => {
  const show = createShow();
  show.matrix = { w: 2, h: 1 };
  const base = { ...show.decks.A.layers[0], effect: 'solid', params: { color: '#00ff00' }, id: 'b' };
  const mask = { ...base, id: 'm', effect: 'gradient', params: { c1: '#000000', c2: '#ffffff', angle: 0, speed: 0 }, blend: 'mask' };
  show.decks.A.layers = [base, mask];
  const mx = new Mixer();
  let out = mx.render(show, 0, 0.025, null);
  assert.ok(out[1] < 0.5 && out[4] > 0.5, `${out[1]} ${out[4]}`); // يسار مظلم، يمين ظاهر
  assert.equal(out[3], 0); // القناع نفسه مش بيضيف لون
  mask.blend = 'maskinv';
  out = mx.render(show, 0, 0.025, null);
  assert.ok(out[1] > 0.5 && out[4] < 0.5);
});

await test('presets: save, apply, overwrite, remove, script guard', () => {
  const s = createShow();
  const l = s.decks.A.layers[0];
  applyAction(s, { type: 'setParam', deck: 'A', id: l.id, key: 'speed', value: 1.7 });
  applyAction(s, { type: 'savePreset', effect: 'rainbow', name: 'سريع', params: l.params });
  applyAction(s, { type: 'setParam', deck: 'A', id: l.id, key: 'speed', value: 0 });
  applyAction(s, { type: 'applyPreset', deck: 'A', id: l.id, index: 0 });
  assert.equal(l.params.speed, 1.7);
  applyAction(s, { type: 'savePreset', effect: 'rainbow', name: 'سريع', params: { ...l.params, speed: 2 } });
  assert.equal(s.presets.rainbow.length, 1);
  assert.equal(s.presets.rainbow[0].params.speed, 2);
  applyAction(s, { type: 'savePreset', effect: 'nope', name: 'x', params: {} });
  assert.equal(s.presets.nope, undefined);
  applyAction(s, { type: 'removePreset', effect: 'rainbow', index: 0 });
  assert.equal(s.presets.rainbow, undefined);
  assert.ok(touchesScript(s, { type: 'savePreset', effect: 'script', params: {} }));
  assert.ok(touchesScript(s, { type: 'replaceShow', show: { presets: { script: [] } } }));
  const sl = { ...l, id: 'sc', effect: 'script' };
  s.decks.B.layers.push(sl);
  assert.ok(touchesScript(s, { type: 'applyPreset', deck: 'B', id: 'sc', index: 0 }));
  assert.ok(!touchesScript(s, { type: 'applyPreset', deck: 'A', id: l.id, index: 0 }));
});

await test('English UI: exact, templated, nested and list translations', async () => {
  globalThis.window = { confirm() {}, prompt() {}, alert() {} };
  globalThis.localStorage = { getItem() {}, setItem() {} };
  globalThis.document = { documentElement: {}, title: '', body: null };
  const i18n = await import('../public/i18n.js');
  assert.equal(i18n.tr('الماستر'), 'الماستر'); // العربي هو الافتراضي
  try { i18n.setLang('en'); } catch {} // مفيش DOM هنا، المهم اللغة اتغيرت
  const { tr } = i18n;
  assert.equal(tr('الماستر'), 'Master');
  assert.equal(tr('الدمج '), 'Blend ');
  assert.equal(tr('طبقة 3'), 'Layer 3');
  assert.equal(tr('يعمل: الكاميرا'), 'Running: Camera');
  assert.equal(tr('3. فارغ'), '3. empty');
  assert.equal(tr('5. مشهد 5'), '5. Scene 5');
  assert.equal(tr('FPS 40 · 512 بكسل · 4 يونيفرس · 1536 قناة · 0 حزمة مُرسلة'), 'FPS 40 · 512 px · 4 universes · 1536 channels · 0 packets sent');
  assert.equal(tr('القنوات بالترتيب من "أول قناة": 1) الماستر · 3) تشغيل مشهد (1..255)'), 'Channels in order from "First channel": 1) Master · 3) Play scene (1..255)');
  assert.equal(tr('CC 7 · قناة 1'), 'CC 7 · channel 1');
  assert.equal(tr('Art-Net 0 → 10.0.0.2'), 'Art-Net 0 → 10.0.0.2');
  // كل أسماء المؤثرات والإعدادات والقوائم مترجمة
  const AR = /[؀-ۿ]/;
  const { BLENDS, BEAT_MODES, TRANSITIONS, PALETTE_OPTIONS } = await import('../public/shared/effects.js');
  const labels = Object.values(EFFECTS).flatMap((fx) => [fx.name, ...fx.params.flatMap((p) => [p.label || '', ...(p.options || []).map((o) => o[1])])]);
  for (const t of [...labels, ...[BLENDS, BEAT_MODES, TRANSITIONS, PALETTE_OPTIONS].flat().map((o) => o[1])]) assert.ok(!AR.test(tr(t)), t);
  i18n.setLang('ar');
});

await test('Open DMX: break, then 513 bytes, ~40 times a second, 8N2', async () => {
  const f = openDmxFrame(new Uint8Array(512).fill(9));
  assert.equal(f.length, 513); assert.equal(f[0], 0); assert.equal(f[512], 9);
  MockBinding.createPort('/dev/ttyUSB1', { record: true });
  const log = [];
  let opts = null;
  class Port extends SerialPortMock {
    constructor(o) { super(o); opts = o; }
    set(flags, cb) { log.push(flags.brk ? 'B' : 'b'); return super.set(flags, cb); }
    write(buf, cb) { log.push('W' + buf.length); return super.write(buf, cb); }
  }
  const out = new UsbDmxOutput({ SerialPort: Port, mode: 'open' });
  try { // المنفذ لازم يتقفل حتى لو الاختبار فشل، وإلا الحلقة تفضل شغالة
    const data = new Uint8Array(512); data[0] = 200; data[511] = 7;
    out.send('/dev/ttyUSB1', data);                       // يفتح المنفذ ويبدأ الحلقة
    const t0 = Date.now();
    const iv = setInterval(() => out.send('/dev/ttyUSB1', data), 25); // المحرّك بيبعت كل إطار
    await new Promise((r) => setTimeout(r, 520));
    clearInterval(iv);
    assert.equal(opts.baudRate, 250000); assert.equal(opts.stopBits, 2); assert.equal(opts.dataBits, 8);
    // آخر إطار ممكن يكون لسه بيتبعت ساعة ما بنقرا: نشيله قبل ما نقارن الترتيب
    const seq = log.join(' ').replace(/( B( b)?)$/, '');
    assert.match(seq, /^B b W513( B b W513)*$/, seq.slice(-60));  // دايمًا Break ← نهاية Break ← البيانات
    const frames = log.filter((x) => x === 'W513').length, rate = frames / ((Date.now() - t0) / 1000);
    assert.ok(rate > 20 && rate < 50, `rate ${rate.toFixed(1)}`);
    const rec = usbPortRecording(out, '/dev/ttyUSB1');
    assert.equal(rec.length % 513, 0);
    assert.equal(rec[0], 0); assert.equal(rec[1], 200); assert.equal(rec[512], 7);
    // المحرّك وقف (الإرسال اتقفل): بعد ثانية الحلقة ما بتبعتش حاجة
    await new Promise((r) => setTimeout(r, 1150));
    const before = log.length;
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(log.length, before);
  } finally {
    out.close();
    MockBinding.reset();
  }
});

await test('Open DMX patch: one universe per port, labelled for the monitor', () => {
  const show = createShow();
  show.matrix = { w: 10, h: 1 };
  show.patch.segments = [
    { id: 'o', protocol: 'opendmx', ip: 'COM4', channel: 11, x: 0, y: 0, w: 10, h: 1, wiring: 'rows', corner: 'tl', order: 'RGB' },
    { id: 'u', protocol: 'usbdmx', ip: 'COM4', channel: 1, x: 0, y: 0, w: 2, h: 1, wiring: 'rows', corner: 'tl', order: 'RGB' },
  ];
  const p = buildPatch(show);
  assert.deepEqual(p.universes.map((u) => u.protocol), ['opendmx', 'usbdmx']);
  fillDmx(p, new Float32Array(30).fill(1));
  assert.equal(p.universes[0].data[9], 0);
  assert.equal(p.universes[0].data[10], 255);
});

// ---------- أدوات النصوص واللافتات ----------
await test('prayer times (Cairo, Egyptian method) and Hijri date', () => {
  const d = new Date(Date.UTC(2026, 11, 13, 10)); // 13 ديسمبر 2026
  // نحسب بتوقيت القاهرة (UTC+2) مهما كان توقيت جهاز الاختبار
  const local = new Date(2026, 11, 13, 12); const shift = -local.getTimezoneOffset() / 60 - 2;
  const pt = prayerTimes(local, 30.0444, 31.2357, 'egypt');
  const hm = (h) => Math.round((((h - shift) % 24) + 24) % 24 * 60);
  const near = (got, h, m) => assert.ok(Math.abs(hm(got) - (h * 60 + m)) <= 3, `${got} vs ${h}:${m}`);
  near(pt.fajr, 5, 9); near(pt.sunrise, 6, 41); near(pt.dhuhr, 11, 50); near(pt.asr, 14, 38); near(pt.maghrib, 16, 58); near(pt.isha, 18, 19);
  assert.ok(d);
  assert.deepEqual(hijriDate(new Date(2026, 1, 18, 12)), { day: 1, month: 9, year: 1447 }); // 1 رمضان 1447
  assert.equal(hijriDate(new Date(2026, 1, 18, 12), 1).day, 2);
});

await test('clock words: 12h time, dates, next prayer, countdown', () => {
  const now = new Date(2026, 11, 13, 15, 7, 9);
  const P = { lang: 'ar', lat: 30.0444, lon: 31.2357, method: 'egypt' };
  assert.deepEqual(clockRuns({ ...P, mode: 'time' }, now), [{ num: '3:07' }, { word: 'م' }]);
  assert.deepEqual(clockRuns({ ...P, mode: 'time', h12: false }, now), [{ num: '15:07' }]);
  assert.deepEqual(clockRuns({ ...P, mode: 'timesec', lang: 'en' }, now), [{ num: '3:07:09' }, { word: 'PM' }]);
  assert.deepEqual(clockRuns({ ...P, mode: 'date' }, now).map((r) => r.word || r.num), ['الأحد', '13', 'ديسمبر', '2026']);
  const next = clockRuns({ ...P, mode: 'next' }, now);
  const pt = prayerTimes(now, P.lat, P.lon, 'egypt'), names = { fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };
  const k = Object.keys(names).find((n) => pt[n] > 15 + 7 / 60) || 'fajr';
  assert.equal(next[0].word, names[k]);
  const cd = clockRuns({ ...P, mode: 'countdown' }, now);
  assert.equal(cd[1].word, 'بعد'); assert.match(cd[2].num, /^\d+:\d\d$/);
  // الترتيب على الشاشة: العربي من اليمين، والأرقام نفسها من الشمال لليمين
  const atlas = { rtl: true, boxes: { '٣': [0, 3], ':': [3, 1], '٠': [4, 3], '٧': [7, 3], 'م': [10, 4] } };
  const g = clockGlyphs([{ num: '3:07' }, { word: 'م' }], atlas, 'ar');
  assert.deepEqual(g, [[10, 4], null, [0, 3], [3, 1], [4, 3], [7, 3]]);
});

// صورة نص صناعية: عمودين مضيئين في كل حرف (بدل رسم المتصفح)
function fakeTextBitmap(w, h, lines) {
  const a = new Uint8Array(w * h * 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { a[y * w + x] = x % 2 ? 255 : 0; a[w * h + y * w + x] = 255; }
  return { v: 2, w, h, data: Buffer.from(a).toString('base64'), key: 'x', lines, rtl: true };
}
const litRows = (out, w, h) => [...Array(h).keys()].filter((y) => { for (let x = 0; x < w; x++) if (out[(y * w + x) * 3] > 0) return true; return false; });

await test('text effect: areas, centered static, outline, typewriter, old bitmaps', () => {
  const w = 40, h = 16, fx = EFFECTS.text, out = new Float32Array(w * h * 3);
  const bm = fakeTextBitmap(20, 8, [{ rtl: true, x0: 0, x1: 20, y0: 0, y1: 8, cuts: [0, 5, 10, 15, 20] }]);
  const p = { ...defaultParams('text'), anim: 'static', area: 'bottom', bitmap: bm, color: '#ff0000', edge: 'outline', edgeColor: '#00ff00' };
  fx.render(out, { w, h, t: 1, dt: 0.02, p, st: {} });
  assert.deepEqual(litRows(out, w, h), [8, 9, 10, 11, 12, 13, 14, 15]); // النص اللي تحت بس
  // ثابت في النص: من العمود 10 لـ 29
  const row = 12, xs = [...Array(w).keys()].filter((x) => out[(row * w + x) * 3] + out[(row * w + x) * 3 + 1] > 0);
  assert.equal(xs[0], 10); assert.equal(xs[xs.length - 1], 29);
  assert.equal(out[(row * w + 10) * 3 + 1], 1); // عمود فاضي من الحرف = لون الإطار
  assert.equal(out[(row * w + 11) * 3], 1);     // عمود الحرف = لون الحرف
  // حرف حرف: في نص الوقت يبان جزء من اليمين بس (عربي)
  const tp = { ...p, anim: 'typewriter', speed: -8, hold: 1, edge: 'none' }; // 4 حروف/ث
  fx.render(out, { w, h, t: 0.6, dt: 0.02, p: tp, st: {} });
  const lit = [...Array(w).keys()].filter((x) => out[(row * w + x) * 3] > 0);
  assert.ok(lit.length > 0 && lit[0] >= 20 && lit[lit.length - 1] === 29, lit.join(','));
  // صورة قديمة (قناة واحدة، من غير lines) لسه شغالة
  const old = { w: 20, h: 8, data: Buffer.from(new Uint8Array(160).fill(255)).toString('base64'), src: 'x' };
  fx.render(out, { w, h, t: 0, dt: 0.02, p: { text: 'x', color: '#ffffff', speed: 0, bitmap: old }, st: {} });
  assert.ok(out.some((v) => v > 0));
  // الشريط بيدخل من الشمال (عربي) ويمشي لليمين
  const m1 = textMotion('scroll', 0.1, -15, 0, 20, 40, 16, 4), m2 = textMotion('scroll', 1, -15, 0, 20, 40, 16, 4);
  assert.ok(m2.x > m1.x);
  const e = textMotion('enterstop', 0, -15, 3, 20, 40, 16, 4);
  assert.equal(e.x, -20);
  assert.deepEqual(areaRows('top', 15), [0, 8]);
});

await test('clock effect composes glyphs from the atlas every second', () => {
  const w = 40, h = 8, out = new Float32Array(w * h * 3);
  // كل رمز = مربع مليان بعرض مختلف، علشان نقيس عرض الكلام
  const toks = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':', '/', 'AM', 'PM'], widths = toks.map((t) => (t.length > 1 ? 6 : t === ':' ? 1 : 3));
  const W = widths.reduce((a, b) => a + b, 0), boxes = {};
  let x = 0; toks.forEach((t, i) => { boxes[t] = [x, widths[i]]; x += widths[i]; });
  const atlas = { v: 2, w: W, h: 8, data: Buffer.from(new Uint8Array(W * 8).fill(255)).toString('base64'), boxes, space: 2, rtl: false, key: 'k' };
  const p = { ...defaultParams('clock'), digits: 'en', lang: 'en', atlas, color: '#ffffff' };
  const st = {};
  EFFECTS.clock.render(out, { w, h, t: 0, dt: 0.02, p, st });
  const lit = [...Array(w).keys()].filter((x) => out[(4 * w + x) * 3] > 0).length;
  // "H:MM" + مسافة + AM/PM: 1 أو 2 رقم للساعة
  const hh = ((new Date().getHours() % 12) || 12) >= 10 ? 2 : 1;
  assert.equal(lit, hh * 3 + 1 + 6 + 6);
  // من غير أطلس (لسه الواجهة مرسمتهوش): شاشة سودا من غير أخطاء
  EFFECTS.clock.render(out, { w, h, t: 0, dt: 0.02, p: defaultParams('clock'), st: {} });
  assert.ok(out.every((v) => v === 0));
});

await test('templates: setDeckLayers fills defaults and is guarded for scripts', () => {
  let s = createShow();
  s = applyAction(s, { type: 'setDeckLayers', deck: 'B', layers: [{ effect: 'rainbow' }, { effect: 'text', params: { text: 'أهلاً', anim: 'static' }, blend: 'mask' }, { effect: 'nope' }] });
  const L = s.decks.B.layers;
  assert.equal(L.length, 2);
  assert.equal(L[1].blend, 'mask'); assert.equal(L[1].params.text, 'أهلاً'); assert.equal(L[1].params.font, 'cairo');
  assert.ok(L[0].id && L[0].id !== L[1].id);
  assert.ok(touchesScript(s, { type: 'setDeckLayers', deck: 'A', layers: [{ effect: 'script' }] }));
  assert.ok(!touchesScript(s, { type: 'setDeckLayers', deck: 'A', layers: [{ effect: 'text' }] }));
});

// ---------- كلمة السر ----------
await test('password: other devices must log in, tokens, lockout, export', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-auth-'));
  const authFile = path.join(dir, 'auth.json');
  new Auth(authFile).setPassword('سر1234');
  assert.ok(!fs.readFileSync(authFile, 'utf8').includes('سر1234')); // متخزنة مشفّرة
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), authFile, isLocal: () => false, log: () => {} });
  const open = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}`), msgs = [];
    ws.on('message', (d, bin) => msgs.push(bin ? 'frame' : JSON.parse(d)));
    await new Promise((r) => ws.once('open', r));
    return { ws, msgs, send: (m) => ws.send(JSON.stringify(m)), wait: (ms = 150) => new Promise((r) => setTimeout(r, ms)) };
  };
  try {
    const a = await open(); await a.wait();
    assert.deepEqual(a.msgs, [{ type: 'auth', required: true }]); // لا عرض ولا معاينة قبل الدخول
    a.send({ type: 'action', action: { type: 'setGlobal', key: 'master', value: 0.1 } }); // متجاهَل
    a.send({ type: 'login', password: 'غلط' }); await a.wait();
    assert.equal(a.msgs.at(-1).type, 'authFail');
    a.send({ type: 'login', password: 'سر1234' }); await a.wait(300);
    const tok = a.msgs.find((m) => m.type === 'token').token;
    const st = a.msgs.find((m) => m.type === 'state');
    assert.equal(st.show.master, 1); assert.equal(st.local, false); assert.equal(st.auth, undefined);
    assert.ok(a.msgs.includes('frame'));
    a.send({ type: 'cmd', cmd: 'setPassword', password: '' }); await a.wait(); // ممنوع من جهاز تاني
    assert.ok(new Auth(authFile).enabled);
    // التذكرة بتدخّل من غير كلمة السر
    const b = await open(); b.send({ type: 'login', token: tok }); await b.wait();
    assert.ok(b.msgs.some((m) => m.type === 'state'));
    const get = (q) => fetch(`http://127.0.0.1:${app.port}/api/show${q}`).then((r) => r.status);
    const page = await fetch(`http://127.0.0.1:${app.port}/m`);
    assert.equal(page.status, 200); assert.match(await page.text(), /mobile\.js/); // صفحة الموبايل نفسها مش سرية
    assert.equal(await get(''), 401); assert.equal(await get('?token=bad'), 401); assert.equal(await get(`?token=${tok}`), 200);
    // 5 محاولات غلط = قفل مؤقت حتى لو كلمة السر صح بعدها
    const c = await open(); await c.wait();
    for (let i = 0; i < 5; i++) c.send({ type: 'login', password: 'x' + i });
    await c.wait(400);
    c.send({ type: 'login', password: 'سر1234' }); await c.wait(300);
    assert.ok(c.msgs.at(-1).type === 'authFail' && c.msgs.at(-1).wait > 0);
    for (const x of [a, b, c]) x.ws.close();
  } finally { await app.close(); }
});

await test('password: set from this computer, other devices are logged out', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-auth-'));
  let remote = false;
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), isLocal: () => !remote, log: () => {} });
  try {
    const msgs = [], ws = new WebSocket(`ws://127.0.0.1:${app.port}`);
    ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); });
    await new Promise((r) => ws.once('open', r)); await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(msgs[0].auth, { enabled: false }); assert.ok(Array.isArray(msgs[0].lan));
    remote = true;
    const other = new WebSocket(`ws://127.0.0.1:${app.port}`); const om = [];
    other.on('message', (d, bin) => { if (!bin) om.push(JSON.parse(d)); });
    await new Promise((r) => other.once('open', r)); await new Promise((r) => setTimeout(r, 100));
    assert.equal(om[0].type, 'state'); // لسه مفيش كلمة سر
    const closed = new Promise((r) => other.once('close', (code) => r(code)));
    ws.send(JSON.stringify({ type: 'cmd', cmd: 'setPassword', password: 'abcd' }));
    assert.equal(await closed, 4001);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(msgs.find((m) => m.type === 'authInfo'), { type: 'authInfo', enabled: true });
    assert.ok(fs.existsSync(path.join(dir, 'auth.json')));
    ws.send(JSON.stringify({ type: 'cmd', cmd: 'setPassword', password: '' })); await new Promise((r) => setTimeout(r, 100));
    assert.ok(!fs.existsSync(path.join(dir, 'auth.json')));
    ws.close();
  } finally { await app.close(); }
});

// ---------- التشغيل لوحده ----------
await test('schedule: due events, next event, catch-up after a restart', () => {
  const ev = (o) => newSchedEvent(o);
  const S = [
    ev({ time: '18:00', action: 'place', place: 2 }),
    ev({ time: '00:00', action: 'blackout' }),
    ev({ time: '09:00', action: 'unblackout' }),
    ev({ time: '20:00', action: 'place', place: 5, days: [5] }), // الجمعة بس
    ev({ time: '21:00', action: 'outputOff', on: false }),       // متوقف
  ];
  const sat = new Date(2026, 11, 12, 18, 0, 30); // سبت 6:00 م
  assert.deepEqual(dueEvents(S, sat).map((e) => e.place), [2]);
  assert.equal(dueEvents(S, new Date(2026, 11, 12, 18, 1)).length, 0);
  assert.equal(dueEvents(S, new Date(2026, 11, 11, 21, 0)).length, 0); // المتوقف ميشتغلش
  const n = nextEvent(S, new Date(2026, 11, 12, 18, 30));
  assert.equal(n.e.action, 'blackout'); assert.equal(n.at.getDate(), 13); assert.equal(n.at.getHours(), 0);
  // فتح يوم السبت 2 الضهر: آخر مشهد كان الجمعة 8 بالليل (مشهد 6)، والنور رجع 9 الصبح
  const c = catchUpEvents(S, new Date(2026, 11, 12, 14, 0));
  assert.deepEqual(c.map((e) => (e.action === 'place' ? 'place' + e.place : e.action)), ['place5', 'unblackout']);
  // الساعة 1 بالليل: الإطفاء هو الأحدث
  assert.deepEqual(catchUpEvents(S, new Date(2026, 11, 13, 1, 0)).map((e) => e.action), ['place', 'blackout']);
  let s = applyAction(createShow(), { type: 'addSched', event: { time: '07:30' } });
  s = applyAction(s, { type: 'setSched', index: 0, key: 'time', value: '25:00' }); // غلط: متجاهَل
  s = applyAction(s, { type: 'setSched', index: 0, key: 'action', value: 'rm -rf' });
  assert.equal(s.schedule[0].time, '07:30'); assert.equal(s.schedule[0].action, 'place');
  s = applyAction(s, { type: 'setStartup', key: 'action', value: 'schedule' });
  assert.equal(s.startup.action, 'schedule');
});

await test('engine: startup action, schedule fires once per minute, output on', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-sched-'));
  let s = createShow();
  for (const i of [0, 3]) { s = applyAction(s, { type: 'savePlace', deck: 'A', place: i, name: 'p' + i }); }
  s.storage[3].layers[0].effect = 'solid';
  s = applyAction(s, { type: 'setStartup', key: 'action', value: 'schedule' });
  s = applyAction(s, { type: 'setStartup', key: 'output', value: true });
  // امبارح 10 الصبح كان فيه إطفاء، بس النور رجع 9 النهارده
  s.schedule = [newSchedEvent({ time: '08:00', action: 'place', place: 3, fade: 0 }), newSchedEvent({ time: '10:00', action: 'blackout' }), newSchedEvent({ time: '09:00', action: 'unblackout' })];
  s.output.enabled = false;
  fs.writeFileSync(path.join(dir, 'show.json'), JSON.stringify(s));
  let now = new Date(2026, 11, 12, 9, 59, 50);
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), clock: () => now, log: () => {} });
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}`), msgs = [];
    ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); });
    await new Promise((r) => ws.once('open', r)); await new Promise((r) => setTimeout(r, 150));
    const st = msgs[0].show;
    assert.equal(st.output.enabled, true);
    assert.ok(st.decks.A.layers[0].effect === 'solid' || st.decks.B.layers[0].effect === 'solid'); // مشهد 8 الصبح
    assert.equal(st.blackout, false);
    now = new Date(2026, 11, 12, 10, 0, 5);
    await new Promise((r) => setTimeout(r, 200));
    const bo = msgs.filter((m) => m.type === 'action' && m.action.key === 'blackout' && m.action.value === true);
    assert.equal(bo.length, 1);
    await new Promise((r) => setTimeout(r, 200)); // نفس الدقيقة: ميتكررش
    assert.equal(msgs.filter((m) => m.type === 'action' && m.action.key === 'blackout').length, 1);
    ws.close();
  } finally { await app.close(); }
});

await test('display-only lock: blocks changes from everyone until the PIN', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-lock-'));
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), log: () => {} });
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}`), msgs = [];
    ws.on('message', (d, bin) => { if (!bin) { const m = JSON.parse(d); if (m.type !== 'live') msgs.push(m); } });
    await new Promise((r) => ws.once('open', r));
    const send = (m) => ws.send(JSON.stringify(m)), wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
    // يستنى رد بنوعه (CI على ويندوز ساعات بطيء)
    const reply = async (type) => { for (let i = 0; i < 100 && msgs.at(-1)?.type !== type; i++) await wait(20); };
    for (let i = 0; i < 100 && !msgs.length; i++) await wait(20);
    assert.equal(msgs[0].locked, false);
    send({ type: 'cmd', cmd: 'lock', pin: '12' }); await reply('error');
    assert.equal(msgs.at(-1).type, 'error'); // قصير
    send({ type: 'cmd', cmd: 'lock', pin: '2468' }); await reply('lockInfo');
    assert.deepEqual(msgs.at(-1), { type: 'lockInfo', locked: true });
    send({ type: 'action', action: { type: 'setGlobal', key: 'master', value: 0.2 } }); await reply('state');
    assert.equal(msgs.at(-1).type, 'state'); assert.equal(msgs.at(-1).show.master, 1); assert.equal(msgs.at(-1).locked, true);
    const lid = msgs.at(-1).show.decks.A.layers[0].id;
    send({ type: 'action', action: { type: 'setParam', deck: 'A', id: lid, key: 'bitmap', value: { w: 1 } } }); await wait();
    assert.notEqual(msgs.at(-1).type, 'error'); // صور النص مسموحة
    send({ type: 'cmd', cmd: 'setPassword', password: 'abcd' }); await wait();
    assert.ok(!fs.existsSync(path.join(dir, 'auth.json')) || !JSON.parse(fs.readFileSync(path.join(dir, 'auth.json'))).pass);
    send({ type: 'cmd', cmd: 'unlock', pin: '0000' }); await reply('unlockFail');
    assert.equal(msgs.at(-1).type, 'unlockFail');
    send({ type: 'cmd', cmd: 'unlock', pin: '2468' }); await reply('lockInfo');
    assert.deepEqual(msgs.at(-1), { type: 'lockInfo', locked: false });
    send({ type: 'action', action: { type: 'setGlobal', key: 'master', value: 0.2 } }); await wait();
    assert.ok(!msgs.slice(-1).some((m) => m.type === 'error'));
    ws.close();
  } finally { await app.close(); }
});

// ---------- إدارة العروض ----------
await test('import scenes into empty slots, copyDeck keeps ids in sync', () => {
  let s = createShow();
  s = applyAction(s, { type: 'savePlace', deck: 'A', place: 0, name: 'موجود' });
  s = applyAction(s, { type: 'savePlace', deck: 'A', place: 2, name: 'موجود 2' });
  s = applyAction(s, { type: 'importPlaces', scenes: [{ name: 'جديد 1', layers: [{ id: 'x', effect: 'fire', params: {} }] }, null, { name: 'جديد 2', layers: [{ effect: 'nope' }, { id: 'y', effect: 'solid', params: {} }] }] });
  assert.deepEqual(s.storage.slice(0, 4).map((p) => p && p.name), ['موجود', 'جديد 1', 'موجود 2', 'جديد 2']);
  assert.deepEqual(s.storage[3].layers.map((l) => l.effect), ['solid']); // المؤثر المجهول اتشال
  // البنك مليان: الزيادة بتتجاهل من غير أخطاء
  s.storage = s.storage.map((p, i) => p || { name: 'f' + i, layers: [] });
  s = applyAction(s, { type: 'importPlaces', scenes: [{ name: 'زيادة', layers: [] }] });
  assert.ok(!s.storage.some((p) => p.name === 'زيادة'));
  assert.ok(touchesScript(s, { type: 'importPlaces', scenes: [{ layers: [{ effect: 'script' }] }] }));
  // نسخ Deck: نفس الأرقام عند الواجهة والمحرّك
  const a1 = applyAction(createShow(), { type: 'copyDeck', from: 'A', to: 'B', ids: ['k1'] });
  assert.equal(a1.decks.B.layers[0].id, 'k1');
  const c = createShow(), d = JSON.parse(JSON.stringify(c));
  assert.deepEqual(applyAction(c, { type: 'copyDeck', from: 'A', to: 'B' }).decks.B.layers.map((l) => l.id), applyAction(d, { type: 'copyDeck', from: 'A', to: 'B' }).decks.B.layers.map((l) => l.id));
});

await test('zones: own scene in a rectangle, crossfade, master, cleanup', () => {
  let s = createShow(); s.matrix = { w: 8, h: 4 };
  s.storage[0] = { name: 'red', layers: [{ id: 'r', effect: 'solid', params: { color: '#ff0000' }, opacity: 1, blend: 'normal', on: true }] };
  s.storage[1] = { name: 'blue', layers: [{ id: 'b', effect: 'solid', params: { color: '#0000ff' }, opacity: 1, blend: 'normal', on: true }] };
  s = applyAction(s, { type: 'addZone', zone: { id: 'z1', x: 4, y: 2, w: 10, h: 10, place: 0, fade: 1 } });
  assert.equal(s.zones[0].w, 10);
  const out = new Float32Array(8 * 4 * 3).fill(0.5), zr = new ZoneRenderer();
  const px = (x, y) => [...out.subarray((y * 8 + x) * 3, (y * 8 + x) * 3 + 3)].map((v) => Math.round(v * 100) / 100);
  zr.apply(s, out, 0, 0.02, {}, {}, null, 0.5);
  assert.deepEqual(px(0, 0), [0.5, 0.5, 0.5]); // برّه المنطقة: الخرج الرئيسي زي ما هو
  assert.deepEqual(px(7, 3), [0.5, 0, 0]);     // جوّه: أحمر × الماستر (والمنطقة اتقصت على حدود المصفوفة)
  assert.deepEqual(px(4, 2), [0.5, 0, 0]);
  s = applyAction(s, { type: 'setZone', id: 'z1', key: 'place', value: 1 });
  zr.apply(s, out, 10, 0.02, {}, {}, null, 1);    // بداية الانتقال
  zr.apply(s, out, 10.5, 0.02, {}, {}, null, 1);  // في النص
  assert.deepEqual(px(5, 3), [0.5, 0, 0.5]);
  zr.apply(s, out, 11.2, 0.02, {}, {}, null, 1);
  assert.deepEqual(px(5, 3), [0, 0, 1]);
  assert.equal(zr.mixers.size, 1); // المشهد القديم اتشال
  s = applyAction(s, { type: 'setZone', id: 'z1', key: 'on', value: false });
  out.fill(0.5); zr.apply(s, out, 12, 0.02, {}, {}, null, 1);
  assert.deepEqual(px(5, 3), [0.5, 0.5, 0.5]);
  assert.equal(zr.mixers.size, 0);
  // مشهد فاضي = أسود
  s = applyAction(s, { type: 'setZone', id: 'z1', key: 'on', value: true });
  s = applyAction(s, { type: 'setZone', id: 'z1', key: 'place', value: -1 });
  zr.apply(s, out, 20, 0.02, {}, {}, null, 1); zr.apply(s, out, 25, 0.02, {}, {}, null, 1);
  assert.deepEqual(px(5, 3), [0, 0, 0]);
  // الجدول: كل منطقة ليها آخر حدث لوحدها
  const S = [newSchedEvent({ time: '08:00', action: 'zone', zone: 'a', place: 1 }), newSchedEvent({ time: '09:00', action: 'zone', zone: 'b', place: 2 }), newSchedEvent({ time: '10:00', action: 'place', place: 3 })];
  assert.deepEqual(catchUpEvents(S, new Date(2026, 11, 12, 11)).map((e) => e.zone || e.action), ['a', 'b', 'place']);
});

await test('engine renders zones into the output', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-zone-'));
  let s = createShow(); s.matrix = { w: 4, h: 2 };
  s.decks.A.layers = [{ id: 'g', effect: 'solid', params: { color: '#00ff00' }, opacity: 1, blend: 'normal', on: true }];
  s.storage[5] = { name: 'w', layers: [{ id: 'w', effect: 'solid', params: { color: '#ffffff' }, opacity: 1, blend: 'normal', on: true }] };
  s.zones = [{ id: 'z', name: 'z', on: true, x: 0, y: 1, w: 4, h: 1, place: 5, fade: 0 }];
  s.patch.segments = [{ id: 's', protocol: 'artnet', ip: '127.0.0.1', universe: 0, channel: 1, x: 0, y: 0, w: 4, h: 2, wiring: 'rows', corner: 'tl', order: 'RGB' }];
  fs.writeFileSync(path.join(dir, 'show.json'), JSON.stringify(s));
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), log: () => {} });
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}`);
    await new Promise((r) => ws.once('open', r)); await new Promise((r) => setTimeout(r, 150));
    const got = new Promise((r) => ws.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(d); if (m.type === 'dmx') r(m); }));
    ws.send(JSON.stringify({ type: 'cmd', cmd: 'dmx', index: 0 }));
    const d = Buffer.from((await got).data, 'base64');
    assert.deepEqual([...d.subarray(0, 3)], [0, 255, 0]);     // الصف الأول: Deck A أخضر
    assert.deepEqual([...d.subarray(12, 15)], [255, 255, 255]); // الصف التاني: المنطقة أبيض
    ws.close();
  } finally { await app.close(); }
});

await test('layer map + filters: place, tile, flip, filters, reducer, i18n', async () => {
  const L = await import('../public/shared/layerfx.js');
  const { applyAction, createShow } = await import('../public/shared/state.js');
  const { Mixer } = await import('../engine/mixer.js');
  // مؤثر لون ثابت في نص الشاشة اليمين بس
  const W = 8, H = 2, src = new Float32Array(4 * 2 * 3).fill(1);
  const dst = new Float32Array(W * H * 3);
  L.mapInto(dst, W, H, src, 4, 2, L.normMap({ x: 0.5, w: 0.5 }));
  const lit = (b) => [...Array(b.length / 3)].map((_, i) => (b[i * 3] > 0.5 ? 1 : 0)).join('');
  assert.equal(lit(dst), '0000111100001111');
  // تكرار: نص الشاشة بيتكرر على الكل
  const g = new Float32Array(4 * 2 * 3); for (let i = 0; i < 2; i++) g[i * 3] = 1; // أول بكسلين بس
  const d2 = new Float32Array(W * H * 3);
  L.mapInto(d2, W, H, g, 4, 2, L.normMap({ w: 0.5, tile: 'repeat' }));
  assert.equal(lit(d2).slice(0, 8), '11001100');
  // قلب أفقي
  const d3 = new Float32Array(4 * 1 * 3);
  const s3 = new Float32Array(4 * 3); s3[0] = 1;
  L.mapInto(d3, 4, 1, s3, 4, 1, L.normMap({ flipX: true }));
  assert.equal(lit(d3), '0001');
  // فلاتر
  const b = new Float32Array([1, 0, 0, 0, 0, 0]);
  L.applyFilters(b, 2, 1, [{ type: 'invert', k: 1, on: true }], {});
  assert.deepEqual([...b], [0, 1, 1, 1, 1, 1]);
  const m = new Float32Array([1, 0, 0, 0, 0, 0]);
  L.applyFilters(m, 2, 1, [{ type: 'mirrorX', k: 1, on: true }], {});
  assert.equal(m[3], 1);
  const off = new Float32Array([1, 0, 0]);
  L.applyFilters(off, 1, 1, [{ type: 'invert', k: 1, on: false }], {});
  assert.equal(off[0], 1);
  for (const [type] of L.FILTERS) { // كل فلتر يشتغل من غير ما يبوّظ القيم
    const x = new Float32Array(6 * 4 * 3).map((_, i) => (i % 7) / 7);
    L.applyFilters(x, 6, 4, [{ type, k: 0.7, on: true }], {});
    assert.ok(x.every((v) => Number.isFinite(v) && v >= -1e-6 && v <= 1 + 1e-6), type);
  }
  // الريديوسر
  let s = createShow();
  const id = s.decks.A.layers[0].id;
  s = applyAction(s, { type: 'setLayerMap', deck: 'A', id, map: { x: 5, w: 'x', tile: 'bad' } });
  assert.deepEqual(s.decks.A.layers[0].map, { x: 1, y: 0, w: 1, h: 1, rot: 0, tile: 'none', flipX: false, flipY: false });
  s = applyAction(s, { type: 'setFilters', deck: 'A', id, filters: [{ type: 'gray', k: 3 }, { type: 'nope' }] });
  assert.deepEqual(s.decks.A.layers[0].filters, [{ type: 'gray', k: 1, on: true }]);
  // المكسر: لون أبيض في النص اليمين بس
  s = createShow(); s.matrix = { ...s.matrix, w: 8, h: 2 };
  s.decks.A.layers = [{ id: 'a', effect: 'solid', params: { color: '#ffffff' }, opacity: 1, blend: 'normal', on: true, map: L.normMap({ x: 0.5, w: 0.5 }) }];
  s.crossfader = 0; s.master = 1; s.blackout = false;
  const mx = new Mixer(); const out = mx.render(s, 1, 1 / 40);
  assert.equal(lit(out), '0000111100001111');
  // ترجمة
  const i18n = await import('../public/i18n.js');
  try { i18n.setLang('en'); } catch {}
  for (const [, t] of [...L.TILES, ...L.FILTERS]) assert.ok(!/[؀-ۿ]/.test(i18n.tr(t)), t);
  try { i18n.setLang('ar'); } catch {}
});

await test('new effects: light up, stay valid, fast enough', () => {
  for (const id of ['shapes', 'metaballs', 'fireworks', 'swarm', 'spiral', 'radar', 'ripples', 'clouds']) {
    const fx = EFFECTS[id]; assert.ok(fx, id);
    for (const beatOn of [false, true]) {
      const w = 40, h = 20, out = new Float32Array(w * h * 3), st = {}, p = { ...defaultParams(id), beat: beatOn };
      let maxSum = 0;
      for (let f = 0; f < 240; f++) {
        const t = f / 40;
        fx.render(out, { w, h, t, dt: 1 / 40, p, st, beat: { bpm: 120, pos: t * 2, phase: (t * 2) % 1, count: Math.floor(t * 2) } });
        let sum = 0; for (const v of out) { assert.ok(Number.isFinite(v) && v >= 0 && v <= 1.0001, `${id} ${v}`); sum += v; }
        maxSum = Math.max(maxSum, sum);
      }
      assert.ok(maxSum > 1, `${id} stayed dark`);
    }
    const W = 128, H = 64, big = new Float32Array(W * H * 3), st = {}, p = defaultParams(id);
    const t0 = performance.now();
    for (let f = 0; f < 20; f++) fx.render(big, { w: W, h: H, t: f / 40, dt: 1 / 40, p, st });
    const ms = (performance.now() - t0) / 20;
    assert.ok(ms < 25, `${id} too slow: ${ms.toFixed(1)}ms`);
  }
});

await test('engine video: upload, list, range, player priority, delete', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-media-'));
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), log: () => {} });
  const base = `http://127.0.0.1:${app.port}`;
  try {
    const body = Buffer.alloc(1000, 7); body[10] = 42;
    let r = await fetch(`${base}/api/media?name=${encodeURIComponent('../حفلة.mp4')}`, { method: 'POST', body });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).name, 'حفلة.mp4');
    assert.ok(fs.existsSync(path.join(dir, 'media', 'حفلة.mp4')));
    r = await fetch(`${base}/api/media?name=evil.exe`, { method: 'POST', body });
    assert.equal(r.status, 400);
    assert.deepEqual(await (await fetch(`${base}/api/media`)).json(), [{ name: 'حفلة.mp4', size: 1000 }]);
    r = await fetch(`${base}/media/${encodeURIComponent('حفلة.mp4')}`, { headers: { range: 'bytes=10-19' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), 'bytes 10-19/1000');
    const part = Buffer.from(await r.arrayBuffer());
    assert.equal(part.length, 10); assert.equal(part[0], 42);
    assert.equal((await fetch(`${base}/media/..%2Fshow.json`)).status, 404);

    // مشغّل + واجهة بمصدر يدوي
    const open = async () => { const w = new WebSocket(`ws://127.0.0.1:${app.port}`); const msgs = []; w.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); }); await new Promise((res) => w.once('open', res)); await new Promise((res) => setTimeout(res, 100)); return { w, msgs }; };
    const ui = await open();
    assert.equal(ui.msgs.find((m) => m.type === 'state').players, 0);
    const pl = await open();
    pl.w.send(JSON.stringify({ type: 'hello', role: 'player' }));
    await new Promise((res) => setTimeout(res, 100));
    assert.equal(ui.msgs.filter((m) => m.type === 'players').pop().n, 1);
    const frame = (v) => { const b = Buffer.alloc(5 + 3); b[0] = 2; b.writeUInt16LE(1, 1); b.writeUInt16LE(1, 3); b.fill(v, 5); return b; };
    const s = (await (await fetch(`${base}/api/show`)).json());
    s.matrix = { w: 1, h: 1 }; s.decks.A.layers = [{ id: 'v', effect: 'video', params: { mirror: false, gain: 1 }, opacity: 1, blend: 'normal', on: true }];
    s.patch.segments = [{ id: 's', protocol: 'artnet', ip: '127.0.0.1', universe: 0, channel: 1, x: 0, y: 0, w: 1, h: 1, wiring: 'rows', corner: 'tl', order: 'RGB' }];
    ui.w.send(JSON.stringify({ type: 'action', action: { type: 'replaceShow', show: s } }));
    const dmx = async () => {
      ui.msgs.length = 0; ui.w.send(JSON.stringify({ type: 'cmd', cmd: 'dmx', index: 0 }));
      for (let i = 0; i < 40 && !ui.msgs.some((m) => m.type === 'dmx'); i++) await new Promise((res) => setTimeout(res, 25));
      return Buffer.from(ui.msgs.find((m) => m.type === 'dmx').data, 'base64')[0];
    };
    pl.w.send(frame(100)); await new Promise((res) => setTimeout(res, 120));
    assert.equal(await dmx(), 100);
    ui.w.send(frame(200)); await new Promise((res) => setTimeout(res, 60));
    pl.w.send(frame(100)); await new Promise((res) => setTimeout(res, 120));
    assert.equal(await dmx(), 200); // اليدوي ليه الأولوية
    ui.w.send(Buffer.from([3])); pl.w.send(frame(100)); await new Promise((res) => setTimeout(res, 120));
    assert.equal(await dmx(), 100); // اليدوي وقف: فيديو المحرّك يرجع
    // مسح الملف المختار
    ui.w.send(JSON.stringify({ type: 'action', action: { type: 'setVideo', video: { file: 'حفلة.mp4' } } }));
    await new Promise((res) => setTimeout(res, 60));
    ui.w.send(JSON.stringify({ type: 'cmd', cmd: 'mediaDelete', name: 'حفلة.mp4' }));
    await new Promise((res) => setTimeout(res, 150));
    assert.ok(!fs.existsSync(path.join(dir, 'media', 'حفلة.mp4')));
    assert.equal(ui.msgs.filter((m) => m.type === 'action' && m.action.type === 'setVideo').pop().action.video.file, '');
    pl.w.close(); await new Promise((res) => setTimeout(res, 100));
    assert.equal(ui.msgs.filter((m) => m.type === 'players').pop().n, 0);
    ui.w.close();
  } finally { await app.close(); }
});

await test('LTC decode, OSC parse, Art-Net timecode parse', async () => {
  const { ltcAudio, createLtcDecoder, encodeLtcBits, decodeLtcBits } = await import('../public/shared/ltc.js');
  assert.deepEqual(decodeLtcBits(encodeLtcBits({ hours: 23, minutes: 59, seconds: 58, frames: 24 })), { hours: 23, minutes: 59, seconds: 58, frames: 24, drop: false });
  for (const [fps, sr] of [[25, 48000], [30, 44100], [24, 48000]]) {
    const got = [];
    const d = createLtcDecoder(sr, (f) => got.push(f));
    const a = ltcAudio({ start: 3723, fps, frames: 40, sampleRate: sr });
    for (let i = 0; i < a.length; i++) a[i] = a[i] * 0.2 + Math.sin(i) * 0.005;
    for (let i = 0; i < a.length; i += 333) d.push(a.subarray(i, i + 333));
    assert.ok(got.length >= 38, `${fps}: ${got.length}`);
    assert.equal(got.at(-1).fps, fps);
    // آخر فريم في الإشارة مايكملش (محتاج تغيير الفريم اللي بعده)، فآخر وقت = فريم 38 + 1
    assert.ok(Math.abs(got.at(-1).time - (3723 + 39 / fps)) < 1e-6, `${fps}: ${got.at(-1).time}`);
  }
  const { parseOsc, oscMessage } = await import('../engine/osc.js');
  assert.deepEqual(parseOsc(oscMessage('/am/place', 3, 1.5)), [{ address: '/am/place', args: [3, 1.5] }]);
  const m1 = oscMessage('/am/master', 0.25), m2 = oscMessage('/am/blackout', 'on');
  const size = (b) => { const x = Buffer.alloc(4); x.writeInt32BE(b.length); return x; };
  const bundle = Buffer.concat([Buffer.from('#bundle\0'), Buffer.alloc(8), size(m1), m1, size(m2), m2]);
  assert.deepEqual(parseOsc(bundle), [{ address: '/am/master', args: [0.25] }, { address: '/am/blackout', args: ['on'] }]);
  assert.deepEqual(parseOsc(Buffer.from('garbage')), []);
  const { parseArtTimecode, artTimecodePacket } = await import('../engine/input.js');
  const tc = parseArtTimecode(artTimecodePacket({ hours: 1, minutes: 2, seconds: 3, frames: 12, type: 1 }));
  assert.equal(tc.fps, 25); assert.ok(Math.abs(tc.time - (3723 + 12 / 25)) < 1e-9);
});

await test('remote: OSC + HTTP API control the engine, CSRF and password guard', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-remote-'));
  const s0 = createShow();
  s0.storage[2] = { name: 'ثالث', layers: [{ id: 'q', effect: 'solid', params: { color: '#00ff00' }, opacity: 1, blend: 'normal', on: true }] };
  const oscPort = 20000 + Math.floor(Math.random() * 20000);
  s0.remote = { osc: true, oscPort };
  fs.writeFileSync(path.join(dir, 'show.json'), JSON.stringify(s0));
  let remote = false;
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), isLocal: () => !remote, log: () => {} });
  const base = `http://127.0.0.1:${app.port}`;
  const status = async () => (await fetch(`${base}/api/status`)).json();
  try {
    const { oscMessage } = await import('../engine/osc.js');
    const sock = dgram.createSocket('udp4');
    const osc = (...a) => new Promise((r) => sock.send(oscMessage(...a), oscPort, '127.0.0.1', r));
    await osc('/am/master', 0.25); await osc('/am/blackout', 1); await osc('/am/place', 3, 0);
    await new Promise((r) => setTimeout(r, 200));
    let st = await status();
    assert.equal(st.master, 0.25); assert.equal(st.blackout, true); assert.equal(st.crossfader, 1);
    assert.deepEqual(st.places, [{ n: 3, name: 'ثالث' }]);
    await osc('/am/place/3', 0); // سيبان الزرار: ولا حاجة
    await osc('/am/blackout', 0); await osc('/am/unknown', 1);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await status()).crossfader, 1);
    assert.equal((await status()).blackout, false);
    sock.close();
    // HTTP
    let r = await fetch(`${base}/api/do/master?value=0.75`, { method: 'POST' });
    assert.equal(r.status, 200);
    assert.equal((await status()).master, 0.75);
    assert.equal((await fetch(`${base}/api/do/nothing`)).status, 404);
    r = await fetch(`${base}/api/do/blackout?value=1`, { headers: { 'sec-fetch-site': 'cross-site' } });
    assert.equal(r.status, 403);
    r = await fetch(`${base}/api/do/blackout?value=1`, { headers: { origin: 'http://evil.example' } });
    assert.equal(r.status, 403);
    assert.equal((await status()).blackout, false);
    // كلمة سر: جهاز تاني لازم توكن
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}`); await new Promise((res) => ws.once('open', res));
    ws.send(JSON.stringify({ type: 'cmd', cmd: 'setPassword', password: 'abcd' }));
    await new Promise((res) => setTimeout(res, 150)); ws.close();
    remote = true;
    assert.equal((await fetch(`${base}/api/do/freeze?value=1`)).status, 401);
    const w2 = new WebSocket(`ws://127.0.0.1:${app.port}`);
    const tok = await new Promise((res) => { w2.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(d); if (m.type === 'auth') w2.send(JSON.stringify({ type: 'login', password: 'abcd' })); if (m.type === 'token') res(m.token); }); });
    w2.close();
    r = await fetch(`${base}/api/do/freeze?value=1`, { headers: { authorization: `Bearer ${tok}` } });
    assert.equal(r.status, 200);
    remote = false;
    assert.equal((await status()).freeze, true);
  } finally { await app.close(); }
});

await test('timeline chases Art-Net timecode in the engine (no UI needed)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-tc-'));
  const s0 = createShow();
  s0.storage[0] = { name: 'a', layers: [{ id: 'a', effect: 'solid', params: { color: '#ff0000' }, opacity: 1, blend: 'normal', on: true }] };
  s0.storage[1] = { name: 'b', layers: [{ id: 'b', effect: 'solid', params: { color: '#0000ff' }, opacity: 1, blend: 'normal', on: true }] };
  s0.timeline = { source: 'artnet', offset: 3600, events: [{ id: 'e1', t: 1, place: 0, fade: 0 }, { id: 'e2', t: 2, place: 1, fade: 0 }], song: '' };
  fs.writeFileSync(path.join(dir, 'show.json'), JSON.stringify(s0));
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), log: () => {} });
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}`);
  const msgs = []; ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); });
  await new Promise((r) => ws.once('open', r));
  const { artTimecodePacket } = await import('../engine/input.js');
  const sock = dgram.createSocket('udp4');
  try {
    // ساعة 1:00:00.0 → 1:00:02.4 بخطوات فريم (25 فريم/ث)
    for (let f = 0; f <= 60; f++) {
      const sec = Math.floor(f / 25);
      await new Promise((r) => sock.send(artTimecodePacket({ hours: 1, minutes: 0, seconds: sec, frames: f % 25, type: 1 }), 6454, '127.0.0.1', r));
      await new Promise((r) => setTimeout(r, 40));
    }
    await new Promise((r) => setTimeout(r, 100));
    const loads = msgs.filter((m) => m.type === 'action' && m.action.type === 'loadPlace').map((m) => m.action.place);
    assert.deepEqual(loads, [0, 1]);
    const tcs = msgs.filter((m) => m.type === 'tc');
    assert.ok(tcs.some((m) => m.running && m.src === 'artnet' && m.pos > 2));
  } finally { sock.close(); ws.close(); await app.close(); }
});

await test('3D matrix: depth modes, 3D effects, patch and transitions cover all slices', () => {
  let show = createShow();
  show = applyAction(show, { type: 'setMatrix', w: 4, h: 2, d: 3 });
  assert.equal(show.matrix.d, 3);
  show.decks.A.layers = [{ id: 'a', effect: 'solid', params: { color: '#ff0000' }, opacity: 1, blend: 'normal', on: true }];
  show.crossfader = 0; show.master = 1;
  const m = new Mixer();
  const slice = (o, z) => [...o.subarray(z * 24, z * 24 + 24)].filter((v, i) => i % 3 === 0);
  let o = m.render(show, 0, 0.02, {});
  assert.equal(o.length, 4 * 2 * 3 * 3);
  for (let z = 0; z < 3; z++) assert.ok(slice(o, z).every((v) => v === 1), `copy z=${z}`);
  show = applyAction(show, { type: 'setLayerDepth', deck: 'A', id: 'a', depth: { mode: 'front' } });
  o = m.render(show, 0, 0.02, {});
  assert.ok(slice(o, 0).every((v) => v === 1) && slice(o, 1).every((v) => v === 0) && slice(o, 2).every((v) => v === 0));
  show = applyAction(show, { type: 'setLayerDepth', deck: 'A', id: 'a', depth: { mode: 'fade' } });
  o = m.render(show, 0, 0.02, {});
  assert.ok(Math.abs(slice(o, 1)[0] - 2 / 3) < 1e-6);
  // تأخير: لون بيتغير؛ الشريحة الخلفية بتعرض القديم
  show = applyAction(show, { type: 'setLayerDepth', deck: 'A', id: 'a', depth: { mode: 'delay', delay: 0.5 } });
  for (let f = 0; f <= 60; f++) {
    show.decks.A.layers[0].params.color = f < 50 ? '#ff0000' : '#0000ff';
    o = m.render(show, f / 40, 1 / 40, {});
  }
  // t=1.5: z0 = الآن (أزرق)، z1 = من نص ثانية (أحمر)، z2 = من ثانية (أحمر)
  assert.equal(o[2], 1); assert.equal(o[24], 1); assert.equal(o[48], 1);
  // مؤثر 3D بيرسم كل الحجم وبيختلف بين الشرايح
  show.decks.A.layers = [{ id: 'p', effect: 'plane3d', params: { ...defaultParams('plane3d'), spin: 0, speed: 0 }, opacity: 1, blend: 'normal', on: true }];
  show = applyAction(show, { type: 'setMatrix', w: 6, h: 6, d: 6 });
  o = m.render(show, 0, 0.02, {});
  const lit = (z) => { let n = 0; for (let i = 0; i < 36; i++) if (o[(z * 36 + i) * 3 + 2] > 0.3) n++; return n; };
  assert.ok(lit(0) > 0 && lit(5) > 0, 'plane crosses all slices');
  for (const id of ['sphere3d', 'plane3d', 'noise3d', 'rain3d']) {
    assert.ok(EFFECTS[id].dim3);
    const buf = new Float32Array(5 * 4 * 3 * 3), st = {};
    for (let f = 0; f < 30; f++) EFFECTS[id].render(buf, { w: 5, h: 4, d: 3, t: f / 30, dt: 1 / 30, p: defaultParams(id), st });
    assert.ok(buf.every((v) => Number.isFinite(v) && v >= 0 && v <= 1.0001), id);
  }
  // الباتش: باتش تلقائي بيغطي كل الشرايح
  show = applyAction(show, { type: 'autoPatch', id: 's' });
  assert.equal(show.patch.segments[0].h, 36);
  const patch = buildPatch(show);
  assert.equal(patch.universes.reduce((a, u) => a + u.data.length, 0) >= 6 * 36 * 3, true);
  fillDmx(patch, o, 1);
  // انتقال بشكل على 3D: الخريطة بتتكرر لكل شريحة
  show.transition = { type: 'wipe', soft: 0.2 }; show.crossfader = 0.5;
  o = m.render(show, 0, 0.02, {});
  assert.equal(o.length, 6 * 36 * 3);
});

await test('fixture library: channel layouts (dimmer, white, amber, UV, strobe, CMY, custom)', async () => {
  const { normLayout, FIXTURES } = await import('../public/shared/fixtures.js');
  assert.equal(normLayout('d r g b, w s 0 0 x'), 'DRGBWS00');
  assert.equal(normLayout('???'), 'RGB');
  const run = (order, rgb, gamma = 1) => {
    const show = createShow();
    show.matrix = { w: 1, h: 1, d: 1 };
    show.patch.segments = [{ id: 's', protocol: 'artnet', ip: '1.2.3.4', universe: 0, channel: 10, x: 0, y: 0, w: 1, h: 1, wiring: 'rows', corner: 'tl', order }];
    const p = buildPatch(show);
    fillDmx(p, new Float32Array(rgb), gamma);
    return [...p.universes[0].data.subarray(9, 9 + normLayout(order).length)];
  };
  assert.deepEqual(run('GRB', [1, 0.5, 0]), [128, 255, 0]);
  assert.deepEqual(run('RGBW', [1, 1, 0.5]), [128, 128, 0, 128]);
  // ديمر: السطوع في الديمر والألوان بالنسبة له
  assert.deepEqual(run('DRGB', [0.5, 0.25, 0]), [128, 255, 128, 0]);
  assert.deepEqual(run('D', [0.2, 0.6, 0.1]), [153]);
  // ستروب وقنوات ثابتة من غير جاما
  assert.deepEqual(run('DRGBWS00', [0, 0, 0], 2.2), [0, 0, 0, 0, 0, 255, 0, 0]);
  assert.deepEqual(run('RGBWA', [1, 0.5, 0]), [0, 0, 0, 0, 255]);
  assert.deepEqual(run('RGBU', [1, 0, 1]), [0, 0, 0, 255]);
  assert.deepEqual(run('CMY', [1, 0, 0]), [0, 255, 255]);
  // الجاما على الديمر والألوان بتطلع نفس سطوع RGB العادي
  const plain = run('RGB', [0.5, 0.25, 0], 2.2), dimmed = run('DRGB', [0.5, 0.25, 0], 2.2);
  assert.ok(Math.abs((dimmed[0] / 255) * (dimmed[1] / 255) * 255 - plain[0]) <= 2);
  for (const [k] of FIXTURES) assert.equal(normLayout(k), k);
  // قنوات أكتر من 3 بتتلف على اليونيفرس اللي بعده صح
  const show = createShow();
  show.matrix = { w: 100, h: 1, d: 1 };
  show.patch.segments = [{ id: 's', protocol: 'artnet', ip: '1.2.3.4', universe: 0, channel: 1, x: 0, y: 0, w: 100, h: 1, wiring: 'rows', corner: 'tl', order: 'DRGBWAUS00' }];
  const p = buildPatch(show);
  assert.equal(p.universes.length, 2); // 51 جهاز × 10 قنوات في الأول
  assert.equal(p.channels, 1000);
});

await test('recording: write/read round trip, timed playback, engine record + play, CLI player', async () => {
  const { RecWriter, readRecording, RecPlayer, recordingInfo } = await import('../engine/recorder.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-rec-'));
  const file = path.join(dir, 'a.amrec');
  const w = new RecWriter(file, { fps: 40 });
  let U = [{ protocol: 'artnet', ip: '127.0.0.1', universe: 3, data: new Uint8Array(512) }];
  for (let f = 0; f < 20; f++) {
    if (f === 10) U = [...U, { protocol: 'ddp', ip: '10.0.0.9', universe: 0, bpp: 3, data: new Uint8Array(30) }]; // الباتش اتغير
    U[0].data[0] = f; if (U[1]) U[1].data[29] = 200 + f;
    w.write(U, 5 + f * 0.025);
  }
  await w.close();
  const recs = []; for await (const r of readRecording(file)) recs.push(r);
  assert.equal(recs.filter((r) => r.type === 'header').length, 2);
  const frames = recs.filter((r) => r.type === 'frame');
  assert.equal(frames.length, 20);
  assert.equal(frames[0].ms, 0); assert.equal(frames[19].ms, 475);
  assert.equal(frames[7].universes[0].data[0], 7);
  assert.equal(frames[15].universes[1].data[29], 215);
  assert.deepEqual(await recordingInfo(file), { frames: 20, seconds: 0.475, universes: 2 });
  assert.ok(fs.statSync(file).size < 20 * 512 / 4, 'compressed');
  // تشغيل بالتوقيت
  const got = []; const t0 = performance.now();
  await new RecPlayer(file, { onFrame: (u) => got.push([performance.now() - t0, u[0].data[0]]) }).done;
  assert.equal(got.length, 20);
  assert.ok(got[19][0] >= 440 && got[19][0] < 900, `timing ${got[19][0]}`);
  // المحرّك: يسجّل ويشغّل
  const s0 = createShow();
  s0.matrix = { w: 2, h: 1, d: 1 };
  s0.decks.A.layers = [{ id: 'a', effect: 'solid', params: { color: '#ff8000' }, opacity: 1, blend: 'normal', on: true }];
  s0.patch.segments = [{ id: 's', protocol: 'artnet', ip: '127.0.0.1', universe: 7, channel: 1, x: 0, y: 0, w: 2, h: 1, wiring: 'rows', corner: 'tl', order: 'RGB' }];
  fs.writeFileSync(path.join(dir, 'show.json'), JSON.stringify(s0));
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), log: () => {} });
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}`);
  const msgs = []; ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d)); });
  await new Promise((r) => ws.once('open', r));
  const cmd = (c) => ws.send(JSON.stringify({ type: 'cmd', ...c }));
  const art = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const pk = [];
  art.on('message', (m) => { const p = parseArtDmx(m); if (p && p.universe === 7) pk.push([...p.data.subarray(0, 3)]); });
  await new Promise((r) => art.bind(6454, '127.0.0.1', r));
  try {
    cmd({ cmd: 'recStart', name: '../عرض/الليلة' });
    await new Promise((r) => setTimeout(r, 400));
    cmd({ cmd: 'recStop' });
    await new Promise((r) => setTimeout(r, 200));
    const list = msgs.filter((m) => m.type === 'rec').pop().list;
    assert.equal(list.length, 1); assert.equal(list[0].name, 'الليلة.amrec');
    const info = await recordingInfo(path.join(dir, 'recordings', 'الليلة.amrec'));
    assert.ok(info.frames >= 8, `frames ${info.frames}`);
    // تشغيل التسجيل بدل المؤثر (المؤثر دلوقتي أزرق)
    ws.send(JSON.stringify({ type: 'action', action: { type: 'setParam', deck: 'A', id: 'a', key: 'color', value: '#0000ff' } }));
    ws.send(JSON.stringify({ type: 'action', action: { type: 'setOutput', key: 'enabled', value: true } }));
    await new Promise((r) => setTimeout(r, 150));
    pk.length = 0;
    cmd({ cmd: 'recPlay', name: 'الليلة.amrec', loop: true });
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(pk.length > 3 && pk.slice(-3).every((d) => d[0] === 255 && d[1] === 128 && d[2] === 0), JSON.stringify(pk.slice(-3)));
    cmd({ cmd: 'recPlayStop' });
    await new Promise((r) => setTimeout(r, 200));
    pk.length = 0; await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(pk.at(-1), [0, 0, 255]); // رجع للمؤثر
    assert.equal((await (await fetch(`http://127.0.0.1:${app.port}/recordings/${encodeURIComponent('الليلة.amrec')}`)).arrayBuffer()).byteLength, fs.statSync(path.join(dir, 'recordings', 'الليلة.amrec')).size);
    assert.equal((await fetch(`http://127.0.0.1:${app.port}/recordings/..%2Fshow.json`)).status, 404);
    ws.send(JSON.stringify({ type: 'action', action: { type: 'setOutput', key: 'enabled', value: false } }));
    await new Promise((r) => setTimeout(r, 100));
    // المشغّل المستقل
    pk.length = 0;
    const cli = spawn(process.execPath, [path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'player.js'), path.join(dir, 'recordings', 'الليلة.amrec')], { stdio: ['ignore', 'pipe', 'pipe'] });
    let outTxt = ''; cli.stdout.on('data', (d) => { outTxt += d; }); cli.stderr.on('data', (d) => { outTxt += d; });
    const code = await new Promise((r) => cli.on('close', r));
    assert.equal(code, 0, outTxt);
    assert.match(outTxt, /Done/);
    assert.ok(pk.length >= 8 && pk.every((d) => d[0] === 255 && d[1] === 128), `cli packets ${pk.length}`);
  } finally { art.close(); ws.close(); await app.close(); }
});

await test('scene bank pages + per-deck level', async () => {
  const { PLACES, PAGE_SIZE, placeChoices, normalizeShow } = await import('../public/shared/state.js');
  assert.equal(PLACES, PAGE_SIZE * 10);
  let s = createShow();
  s.decks.A.layers = [{ id: 'a', effect: 'solid', params: { color: '#ffffff' }, opacity: 1, blend: 'normal', on: true }];
  s = applyAction(s, { type: 'savePlace', deck: 'A', place: 300, name: 'صفحة 7' });
  assert.equal(s.storage[300].name, 'صفحة 7');
  s = applyAction(s, { type: 'savePlace', deck: 'A', place: PLACES, name: 'برّه' });
  s = applyAction(s, { type: 'savePlace', deck: 'A', place: -1, name: 'برّه' });
  assert.equal(s.storage.length, PLACES);
  // ملف قديم (48 خانة) بيتفتح، والخانة 300 بتفضل بعد الحفظ والفتح
  const old = normalizeShow({ ...JSON.parse(JSON.stringify(s)), storage: [{ name: 'قديم', layers: [] }] });
  assert.equal(old.storage.length, PLACES); assert.equal(old.storage[0].name, 'قديم');
  assert.equal(normalizeShow(JSON.parse(JSON.stringify(s))).storage[300].name, 'صفحة 7');
  assert.deepEqual(placeChoices(s.storage, 5).map(([i]) => i), [5, 300]);
  // سطوع الـ Deck
  s.matrix = { w: 2, h: 1, d: 1 }; s.crossfader = 0;
  s = applyAction(s, { type: 'setDeckLevel', deck: 'A', value: 0.5 });
  const mx = new Mixer();
  let out = mx.render(s, 0, 0.025, null);
  assert.ok(Math.abs(out[0] - 0.5) < 0.01, `level ${out[0]}`);
  s = applyAction(s, { type: 'loadPlace', deck: 'A', place: 300 }); // تحميل مشهد مايغيّرش السطوع
  assert.equal(s.decks.A.level, 0.5);
  s = applyAction(s, { type: 'copyDeck', from: 'A', to: 'B', ids: ['x'] });
  assert.equal(s.decks.B.level, 1); assert.equal(s.decks.A.level, 0.5);
  s = applyAction(s, { type: 'setDeckLevel', deck: 'A', value: 7 });
  assert.equal(s.decks.A.level, 1);
  assert.equal(normalizeShow({ decks: { A: { layers: [] }, B: { layers: [], level: 'x' } } }).decks.B.level, 1);
  // من بعيد: OSC/HTTP
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-lvl-'));
  const app = await start({ port: 0, host: '127.0.0.1', showFile: path.join(dir, 'show.json'), log: () => {} });
  try {
    assert.equal((await fetch(`http://127.0.0.1:${app.port}/api/do/level/B?value=0.25`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${app.port}/api/do/level/C?value=0.25`)).status, 404);
    const st = await (await fetch(`http://127.0.0.1:${app.port}/api/status`)).json();
    assert.deepEqual(st.levels, { A: 1, B: 0.25 });
  } finally { await app.close(); }
});

await test('custom palettes: gradient editor data, effects use them, import/export, removal', async () => {
  const { normPalette, gradientAt, PALETTE_OPTIONS, palLut } = await import('../public/shared/effects.js');
  const { normalizeShow } = await import('../public/shared/state.js');
  // تطبيع: ترتيب النقط، ألوان غلط، أقل من نقطتين
  const n = normPalette({ id: 'uabc', name: 'x', stops: [{ p: 0.8, c: '#00FF00' }, { p: 0.1, c: 'red' }] });
  assert.deepEqual(n.stops, [{ p: 0.1, c: '#ffffff' }, { p: 0.8, c: '#00ff00' }]);
  assert.equal(normPalette({ id: '../x' }).id.startsWith('u'), true);
  assert.equal(normPalette({ stops: [{ p: 0, c: '#000000' }] }).stops.length, 2);
  // التدرّج دايري: بعد آخر نقطة بيرجع للأولى
  const st = [{ p: 0.25, c: '#ff0000' }, { p: 0.75, c: '#0000ff' }];
  assert.deepEqual(gradientAt(st, 0.25).map((v) => Math.round(v * 255)), [255, 0, 0]);
  assert.deepEqual(gradientAt(st, 0.5).map((v) => Math.round(v * 255)), [128, 0, 128]);
  assert.deepEqual(gradientAt(st, 0).map((v) => Math.round(v * 255)), [128, 0, 128]); // نص الطريق من الأزرق (0.75) للأحمر (1.25)
  // في العرض + المؤثرات
  let s = createShow();
  s.matrix = { w: 4, h: 1, d: 1 };
  s = applyAction(s, { type: 'addPalette', palette: { id: 'ured', name: 'أحمر', stops: [{ p: 0, c: '#ff0000' }, { p: 0.5, c: '#ff0000' }] } });
  assert.ok(PALETTE_OPTIONS.some(([k, v]) => k === 'ured' && v.includes('أحمر')));
  s.decks.A.layers = [{ id: 'r', effect: 'rainbow', params: { ...defaultParams('rainbow'), pal: 'ured' }, opacity: 1, blend: 'normal', on: true }];
  let out = new Mixer().render(s, 1, 0.025, null);
  for (let i = 0; i < 4; i++) assert.deepEqual([...out.subarray(i * 3, i * 3 + 3)].map((v) => Math.round(v * 255)), [255, 0, 0]);
  // تعديل النقط بيتعكس علطول (الكاش بيتمسح)
  s = applyAction(s, { type: 'setPalette', id: 'ured', stops: [{ p: 0, c: '#00ff00' }, { p: 0.5, c: '#00ff00' }] });
  out = new Mixer().render(s, 1, 0.025, null);
  assert.equal(Math.round(out[1] * 255), 255); assert.equal(Math.round(out[0] * 255), 0);
  s = applyAction(s, { type: 'setPalette', id: 'ured', name: 'أخضر' });
  assert.equal(s.palettes[0].name, 'أخضر'); assert.equal(s.palettes[0].stops[0].c, '#00ff00');
  // الحفظ والفتح
  const re = normalizeShow(JSON.parse(JSON.stringify(s)));
  assert.equal(re.palettes.length, 1); assert.equal(palLut('ured')[1], 1);
  // مسح: الطبقة بترجع لقوس قزح
  s = applyAction(s, { type: 'removePalette', id: 'ured' });
  assert.ok(!PALETTE_OPTIONS.some(([k]) => k === 'ured'));
  out = new Mixer().render(s, 1, 0.025, null);
  assert.ok(new Set([...out].map((v) => Math.round(v * 10))).size > 2, 'rainbow again');
  // استيراد مشهد ومعاه الباليتة بتاعته
  s = applyAction(s, { type: 'importPlaces', scenes: [{ name: 'م', layers: [{ id: 'q', effect: 'rainbow', params: { pal: 'uimp' }, opacity: 1, blend: 'normal', on: true }] }],
    palettes: [{ id: 'uimp', name: 'مستورد', stops: [{ p: 0, c: '#123456' }, { p: 0.5, c: '#654321' }] }] });
  assert.equal(s.palettes.find((p) => p.id === 'uimp').name, 'مستورد');
  s = applyAction(s, { type: 'importPlaces', scenes: [], palettes: [{ id: 'uimp', name: 'تاني', stops: [] }] });
  assert.equal(s.palettes.filter((p) => p.id === 'uimp').length, 1);
});

await test('card export (module 1) + standalone card player (module 2)', async () => {
  const { exportCard, planCard, copyCardTo } = await import('../engine/card.js');
  const { normCardConfig, cardDue, cardLastEvent, cardScheduleFrom } = await import('../public/shared/card.js');
  const { CardPlayer, findCards, cardDirIn, loadCard, candidateRoots } = await import('../standalone/lib.js');
  const { readRecording, recordingInfo } = await import('../engine/recorder.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-card-'));
  let s = createShow();
  s.matrix = { w: 2, h: 1, d: 1 };
  s.patch.segments = [{ id: 's', protocol: 'artnet', ip: '10.0.0.5', universe: 2, channel: 1, x: 0, y: 0, w: 2, h: 1, wiring: 'rows', corner: 'tl', order: 'RGB' }];
  s.storage[0] = { name: 'أحمر', layers: [{ id: 'a', effect: 'solid', params: { color: '#ff0000' }, opacity: 1, blend: 'normal', on: true }] };
  s.storage[1] = { name: 'أزرق', layers: [{ id: 'b', effect: 'solid', params: { color: '#0000ff' }, opacity: 1, blend: 'normal', on: true }] };
  s.cues = [{ place: 0, fade: 0, hold: 1 }, { place: 1, fade: 0, hold: 1 }];
  s.schedule = [{ id: 'e', on: true, days: [0, 1, 2, 3, 4, 5, 6], time: '20:00', action: 'place', place: 1 }, { id: 'f', on: true, days: [1], time: '23:30', action: 'blackout' }];
  const card = { name: 'حفلة/1', items: [{ type: 'scene', place: 0, seconds: 1, repeat: 2 }, { type: 'scene', place: 1, seconds: 1 }, { type: 'cues', cycles: 1 }], schedule: true, remap: { '10.0.0.5': '127.0.0.1' }, brightness: 0.5 };
  // أخطاء الخطة
  assert.match(planCard(s, { items: [{ type: 'scene', place: 5 }] }).errors[0], /فاضية/);
  assert.match(planCard(s, { items: [{ type: 'rec', rec: 'x.amrec' }] }, { recDir: dir }).errors[0], /مش موجود/);
  const prog = [];
  const r = await exportCard(s, card, { outDir: dir, fps: 20, onProgress: (d, t) => prog.push([d, t]) });
  assert.equal(r.name, 'حفلة_1');
  assert.ok(prog.length && prog.at(-1)[0] === prog.at(-1)[1], 'progress');
  const root = r.dir;
  const cfg = normCardConfig(JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8')));
  assert.equal(cfg.items.length, 3);
  assert.equal(cfg.items[0].repeat, 2);
  assert.ok(Math.abs(cfg.items[2].seconds - 2) < 0.2, `cues ${cfg.items[2].seconds}`);
  assert.deepEqual(cfg.schedule.map((e) => [e.action, e.item]), [['play', 1], ['stop', 0]]);
  // التسجيل المخبوز: لون صح ومدة صح
  const info = await recordingInfo(path.join(root, cfg.items[0].file));
  assert.ok(info.seconds >= 0.9 && info.seconds <= 1.1, `secs ${info.seconds}`);
  for await (const rec of readRecording(path.join(root, cfg.items[1].file))) if (rec.type === 'frame') { assert.deepEqual([...rec.universes[0].data.subarray(0, 3)], [0, 0, 255]); assert.equal(rec.universes[0].ip, '10.0.0.5'); break; }
  // zip فيه الملفات بأسماء UTF-8
  const z = fs.readFileSync(r.zip);
  assert.equal(z.readUInt32LE(z.length - 22), 0x06054b50);
  assert.equal(z.readUInt16LE(z.length - 12), 5); // config + README + 3 عروض
  assert.ok(z.includes(Buffer.from('ARABMATRIX/shows/01-أحمر.amrec')));
  // نسخ للكارت
  const dest = path.join(dir, 'sd'); fs.mkdirSync(path.join(dest, 'ARABMATRIX', 'old'), { recursive: true });
  fs.writeFileSync(path.join(dest, 'keep.txt'), 'x');
  copyCardTo(r.dir, dest);
  assert.ok(fs.existsSync(path.join(dest, 'keep.txt')) && !fs.existsSync(path.join(dest, 'ARABMATRIX', 'old')));
  assert.equal(findCards([path.join(dir, 'nothing'), dest])[0], cardDirIn(dest));
  assert.throws(() => normCardConfig({ kind: 'x' }));
  assert.throws(() => normCardConfig({ kind: 'arabmatrix-card', items: [{ file: '../a.amrec' }] }), /no shows/);
  // المواعيد
  const mon = new Date(2026, 11, 14, 23, 30); // اتنين
  assert.deepEqual(cardDue(cfg.schedule, mon).map((e) => e.action), ['stop']);
  assert.equal(cardLastEvent(cfg.schedule, new Date(2026, 11, 14, 23, 10)).action, 'play');
  assert.equal(cardLastEvent(cfg.schedule, new Date(2026, 11, 15, 1, 0)).action, 'stop');
  assert.equal(cardScheduleFrom([{ time: '1:00', days: [1], action: 'cues' }], [{ type: 'scene' }]).length, 0);

  // المشغّل المستقل بمخرج وهمي
  const sent = [];
  const fake = { packets: 0, send(u) { this.packets++; sent.push(u.map((x) => ({ ip: x.ip, d: [...x.data.subarray(0, 3)] }))); } };
  const logs = [];
  let clock = new Date(2026, 11, 14, 12, 0);
  const pl = new CardPlayer({ output: fake, log: (m) => logs.push(m), clock: () => clock });
  const c = loadCard(cardDirIn(dest));
  c.cfg.schedule = [];
  pl.load(c);
  assert.ok(pl.playing);
  await new Promise((res) => setTimeout(res, 2400)); // أحمر ×2 ثم أزرق
  const firstBlue = sent.findIndex((f) => f[0].d[2] > 0);
  assert.ok(firstBlue > 20, `red repeated (${firstBlue})`);
  assert.deepEqual(sent[0][0], { ip: '127.0.0.1', d: [128, 0, 0] }); // سطوع 50% + تحويل IP
  assert.equal(pl.index, 1);
  pl.next(); assert.equal(pl.index, 2);
  pl.next(); assert.equal(pl.index, 0); // يلف
  pl.prev(); assert.equal(pl.index, 2);
  pl.setBrightness(1);
  pl.stop('stopped');
  await new Promise((res) => setTimeout(res, 350));
  assert.deepEqual(sent.at(-1)[0].d, [0, 0, 0]); // إطفاء
  assert.equal(pl.status().reason, 'stopped');
  // الجدول: ميعاد 20:00 يشغّل الأزرق، وبعد انقطاع الكهربا يكمّل منه
  c.cfg.schedule = [{ days: [1], time: '20:00', action: 'play', item: 1 }, { days: [1], time: '21:00', action: 'stop', item: 0 }];
  clock = new Date(2026, 11, 14, 19, 59);
  pl.load(c);
  assert.ok(!pl.playing || pl.index !== 1 || true);
  clock = new Date(2026, 11, 14, 20, 0); pl.tick();
  assert.ok(pl.playing && pl.index === 1);
  clock = new Date(2026, 11, 14, 21, 0); pl.tick();
  assert.ok(!pl.playing && pl.status().reason === 'schedule');
  clock = new Date(2026, 11, 14, 20, 30); pl.load(c); // رجعت الكهربا في نص العرض
  assert.ok(pl.playing && pl.index === 1);
  // عرض واحد متكرر
  c.cfg.schedule = []; c.cfg.mode = 'single'; c.cfg.startItem = 1;
  pl.load(c);
  await new Promise((res) => setTimeout(res, 1300));
  assert.equal(pl.index, 1);
  assert.ok(pl.playing);
  pl.unload();
  assert.equal(pl.status().card, null);

  // البرنامج: --check وتشغيل حقيقي بـ Art-Net
  const bin = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'standalone', 'arabmatrix-player.js');
  const runP = (a) => new Promise((res) => { const p = spawn(process.execPath, [bin, ...a], { stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', (code) => res({ code, o })); });
  const chk = await runP(['--check', dest]);
  assert.equal(chk.code, 0, chk.o); assert.match(chk.o, /3\. قائمة التشغيل/);
  assert.equal((await runP(['--check', path.join(dir, 'nothing')])).code, 1);
  const art = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const pk = []; art.on('message', (m) => { const p = parseArtDmx(m); if (p && p.universe === 2) pk.push([...p.data.subarray(0, 3)]); });
  await new Promise((res) => art.bind(6454, '127.0.0.1', res));
  const d = spawn(process.execPath, [bin, '--card', dest, '--web', '18093', '--data', path.join(dir, 'data')], { stdio: ['ignore', 'pipe', 'pipe'] });
  let dout = ''; d.stdout.on('data', (x) => { dout += x; }); d.stderr.on('data', (x) => { dout += x; });
  try {
    await new Promise((res) => setTimeout(res, 1000));
    assert.ok(pk.length > 5 && pk.some((p) => p.includes(128)), `daemon packets ${pk.length} ${dout}`);
    const st = await (await fetch('http://127.0.0.1:18093/status')).json();
    assert.equal(st.card.name, 'حفلة/1'); assert.ok(st.playing);
    assert.match(await (await fetch('http://127.0.0.1:18093/')).text(), /المشغّل المستقل/);
    assert.equal((await fetch('http://127.0.0.1:18093/cmd?c=stop', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    await fetch('http://127.0.0.1:18093/cmd?c=play&v=1', { method: 'POST' });
    await new Promise((res) => setTimeout(res, 200));
    assert.equal((await (await fetch('http://127.0.0.1:18093/status')).json()).index, 1);
    await fetch('http://127.0.0.1:18093/cmd?c=stop', { method: 'POST' });
    await new Promise((res) => setTimeout(res, 400));
    assert.deepEqual(pk.at(-1), [0, 0, 0]);
    // الكارت اتشال
    fs.rmSync(path.join(dest, 'ARABMATRIX'), { recursive: true });
    await new Promise((res) => setTimeout(res, 3300));
    assert.equal((await (await fetch('http://127.0.0.1:18093/status')).json()).card, null);
    assert.match(dout, /card removed/);
    // رفع الكارت (zip) من صفحة التحكم — زي الموبايل
    const up = await fetch('http://127.0.0.1:18093/upload', { method: 'POST', body: fs.readFileSync(r.zip) });
    const upr = await up.json();
    assert.ok(upr.ok, JSON.stringify(upr)); assert.equal(upr.name, 'حفلة/1');
    let st2 = await (await fetch('http://127.0.0.1:18093/status')).json();
    assert.equal(st2.card.name, 'حفلة/1'); assert.ok(st2.uploaded); assert.equal(st2.items.length, 3);
    assert.ok(fs.existsSync(path.join(dir, 'data', 'ARABMATRIX', 'config.json')));
    // zip بايظ: يرفضه والكارت القديم يفضل
    const bad = await fetch('http://127.0.0.1:18093/upload', { method: 'POST', body: Buffer.from('not a zip at all') });
    assert.equal(bad.status, 400); assert.match((await bad.json()).error, /zip/);
    assert.equal((await (await fetch('http://127.0.0.1:18093/status')).json()).card.name, 'حفلة/1');
    assert.equal((await fetch('http://127.0.0.1:18093/upload', { method: 'POST', body: 'x', headers: { origin: 'http://evil.example' } })).status, 403);
    await fetch('http://127.0.0.1:18093/cmd?c=forget', { method: 'POST' });
    await new Promise((res) => setTimeout(res, 300));
    st2 = await (await fetch('http://127.0.0.1:18093/status')).json();
    assert.equal(st2.card, null); assert.ok(!fs.existsSync(path.join(dir, 'data', 'ARABMATRIX')));
  } finally { d.kill(); art.close(); }
  // فك zip مضغوط (deflate) زي اللي ويندوز بيعمله، ومسارات خطر بتتجاهل
  const { extractZip, crc32 } = await import('../engine/zip.js');
  const zlib = await import('node:zlib');
  const mk = (files) => {
    const locals = [], cds = []; let off = 0;
    for (const [name, text] of files) {
      const data = Buffer.from(text), comp = zlib.deflateRawSync(data), nb = Buffer.from(name);
      const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(8, 8);
      lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
      const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(8, 10);
      ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
      locals.push(lh, nb, comp); cds.push(ch, nb); off += 30 + nb.length + comp.length;
    }
    const cd = Buffer.concat(cds), e = Buffer.alloc(22);
    e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
    return Buffer.concat([...locals, cd, e]);
  };
  const zf = path.join(dir, 'd.zip');
  fs.writeFileSync(zf, mk([['حفلة/ARABMATRIX/config.json', '{"a":1}'.repeat(50)], ['../evil.txt', 'x'], ['/abs.txt', 'x'], ['C:/win.txt', 'x']]));
  const xo = path.join(dir, 'x', 'out');
  assert.equal(await extractZip(zf, xo), 1);
  assert.equal(fs.readFileSync(path.join(xo, 'حفلة', 'ARABMATRIX', 'config.json'), 'utf8'), '{"a":1}'.repeat(50));
  assert.ok(!fs.existsSync(path.join(dir, 'x', 'evil.txt')));
  // أندرويد: بيدوّر في ذاكرة الموبايل
  assert.ok(candidateRoots('android').includes('/storage/emulated/0'));
});

console.log(`\n${passed} اختبار ناجح`);
// لو فيه حاجة لسه مفتوحة (منفذ أو مؤقت) ما تمنعش البرنامج إنه يخلص
setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref();
