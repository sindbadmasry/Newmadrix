// اختبارات: node test/run.js
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { EFFECTS, defaultParams } from '../public/shared/effects.js';
import { createShow, applyAction } from '../public/shared/state.js';
import { Mixer } from '../engine/mixer.js';
import { buildPatch, fillDmx, segmentCoords } from '../engine/patch.js';
import { artDmxPacket, sacnPacket } from '../engine/output.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('✓', name); }
  catch (e) { console.error('✗', name, '\n ', e); process.exitCode = 1; }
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

console.log(`\n${passed} اختبار ناجح`);
