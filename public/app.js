// واجهة التحكم
import { EFFECTS, BLENDS, BEAT_MODES, TRANSITIONS, SCRIPT_SAMPLE_EN, PALETTES, MAX_PALETTES, gradientAt, setUserPalettes } from './shared/effects.js';
import { applyAction, VALUE_ACTIONS, PLACES, PAGE_SIZE, PAGES, placeChoices, uid, createShow, newLayer } from './shared/state.js';
import { createVideoSource, createEnginePlayer } from './video.js';
import { REMOTE_HELP } from './shared/remote.js';
import { CARD_ITEM_TYPES, CARD_MODES, normCard } from './shared/card.js';
import { createMidi, midiTargets, describe as describeMidi } from './midi.js';
import { createPatchUI } from './patch-ui.js';
import { createAudio } from './audio.js';
import { createTimeline } from './timeline.js';
import { tr, setLang, getLang, initialLang } from './i18n.js';
import { DEFAULT_MAP, TILES, FILTERS, DEPTH_MODES, normMap, normDepth, isMapped } from './shared/layerfx.js';
import { SCHED_ACTIONS, DAY_NAMES, STARTUP_ACTIONS, nextEvent } from './shared/schedule.js';
import { ensureRasters, RASTER, toB64 } from './raster.js';

setLang(initialLang());

const $ = (s) => document.querySelector(s);

let show = null;
let ws = null;
const ui = { tab: 'layers', deck: 'A', dirty: false, local: true, view3d: true, page: 0 };
document.getElementById('btn3d').onclick = () => { ui.view3d = !ui.view3d; updateTop(); };
let live = { cue: { active: false, index: -1 }, out: {} };

// ---------- أداة بناء عناصر ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  if (value !== undefined) el.value = value;
  return el;
}
const opts = (list, cur) => list.map(([v, t]) => h('option', { value: v, selected: String(v) === String(cur) }, t));

// ---------- الاتصال ----------
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { $('#conn').textContent = 'متصل'; $('#conn').classList.remove('off'); };
  ws.onclose = (ev) => {
    if (ev.code === 4001) { try { localStorage.removeItem('am-token'); } catch {} }
    $('#conn').textContent = 'غير متصل'; $('#conn').classList.add('off');
    setTimeout(connect, 1500);
  };
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') return drawFrames(ev.data);
    const m = JSON.parse(ev.data);
    if (patchUI.onMessage(m)) return;
    if (m.type === 'auth') return login.need();
    if (m.type === 'authFail') return login.fail(m);
    if (m.type === 'token') { try { localStorage.setItem('am-token', m.token); } catch {} return; }
    if (m.type === 'lockInfo') { setLocked(m.locked); return; }
    if (m.type === 'unlockFail') { toast(m.wait ? tr(`محاولات كتير غلط. استنى ${m.wait} ثانية وجرب تاني.`) : tr('الرقم السري غلط.')); return; }
    if (m.type === 'authInfo') { ui.auth = { enabled: m.enabled }; if (ui.tab === 'settings') renderAll(); return; }
    if (m.type === 'state') {
      login.hide();
      show = m.show; ui.local = m.local !== false;
      setUserPalettes(show.palettes || []);
      if (m.auth) ui.auth = m.auth;
      setLocked(!!m.locked, true);
      if (m.lan) ui.lan = m.lan;
      ui.media = m.media || []; setPlayers(m.players | 0);
      renderAll();
      if (show.midi.length) midi.enable();
    }
    else if (m.type === 'error') toast(m.message);
    else if (m.type === 'action') { show = applyAction(show, m.action); if (m.action.type === 'setVideo' || m.action.type === 'replaceShow') enginePlayer.sync(); scheduleRender(); }
    else if (m.type === 'live') updateLive(m);
    else if (m.type === 'players') { setPlayers(m.n); if (ui.tab === 'layers') scheduleRender(); }
    else if (m.type === 'media') { ui.media = m.list; if (ui.tab === 'layers') scheduleRender(); }
    else if (m.type === 'videoRestart') enginePlayer.restart();
    else if (m.type === 'tc') timeline.onEngineTc(m);
    else if (m.type === 'cardPlan') { ui.cardPlan = m; if (m.running) ui.cardProg = ui.cardProg || { done: 0, total: 1 }; if (ui.tab === 'card') scheduleRender(); }
    else if (m.type === 'cardProgress') { ui.cardProg = m; const el = $('#cardProg'); if (el && ui.tab === 'card') { el.value = m.done / Math.max(1, m.total); } else if (ui.tab === 'card') scheduleRender(); }
    else if (m.type === 'cardDone') {
      ui.cardProg = null;
      if (m.error) toast(tr('تعذّر التصدير: ') + String(m.error).split('\n').map((x) => tr(x)).join(' · '));
      else { if (ui.cardPlan) ui.cardPlan.last = m; toast(m.written ? tr('الكارت جاهز ✔') : tr('الكارت جاهز للتنزيل ✔')); }
      if (ui.tab === 'card') renderAll();
    }
    else if (m.type === 'rec') {
      const changed = !ui.rec || JSON.stringify(ui.rec.list) !== JSON.stringify(m.list) || !!ui.rec.recording !== !!m.recording || !!ui.rec.playing !== !!m.playing;
      ui.rec = m;
      if (ui.tab === 'auto') { if (changed) scheduleRender(); else updateRecStatus(); }
    }
    else if (m.type === 'oscStatus') { const el = $('#oscStatus'); if (el) el.textContent = m.error ? tr('خطأ: ') + m.error : m.on ? tr(`شغال على المنفذ ${m.port} · ${m.packets} رسالة`) : tr('مقفول'); }
  };
}

// ---------- الدخول بكلمة السر (للأجهزة التانية على الشبكة) ----------
const login = (() => {
  let box = null, triedToken = false;
  const token = () => { try { return localStorage.getItem('am-token') || ''; } catch { return ''; } };
  function show(msg) {
    if (!box) {
      const pw = h('input', { type: 'password', placeholder: 'كلمة السر', autocomplete: 'current-password' });
      const go = () => pw.value && send({ type: 'login', password: pw.value });
      pw.onkeydown = (e) => { if (e.key === 'Enter') go(); };
      box = h('div', { class: 'login-overlay' },
        h('div', { class: 'login-box' },
          h('h2', {}, '🔒 ArabMatrix'),
          h('p', {}, 'البرنامج محمي بكلمة سر. اكتبها علشان تتحكم من الجهاز ده.'),
          pw, h('button', { class: 'primary', onclick: go }, 'دخول'),
          h('p', { class: 'login-msg script-error' })));
      document.body.append(box);
      setTimeout(() => pw.focus(), 50);
    }
    box.querySelector('.login-msg').textContent = msg || '';
  }
  return {
    need() {
      // أول مرة نجرب التذكرة المحفوظة من دخول سابق
      if (!triedToken && token()) { triedToken = true; return send({ type: 'login', token: token() }); }
      show('');
    },
    fail(m) {
      if (m.byToken) { try { localStorage.removeItem('am-token'); } catch {} return show(''); }
      show(m.wait ? tr(`محاولات كتير غلط. استنى ${m.wait} ثانية وجرب تاني.`) : tr('كلمة السر غلط.'));
      const pw = box.querySelector('input'); pw.value = ''; pw.focus();
    },
    hide() { if (box) { box.remove(); box = null; } triedToken = false; },
  };
})();

function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), 4000);
}

function send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

// يطبّق الإجراء محليًا ويرسله للمحرّك
function act(a, rerender) {
  show = applyAction(show, a);
  if (a.type === 'setVideo') enginePlayer.sync();
  if (a.type === 'setCard' && ui.cardPlan) ui.cardPlan.stale = true;
  send({ type: 'action', action: a });
  if (rerender ?? !VALUE_ACTIONS.has(a.type)) renderAll();
  else updateTop();
}

// لا نعيد بناء اللوحة أثناء تعامل المستخدم مع عنصر فيها
function scheduleRender() {
  const ae = document.activeElement;
  if (ae && $('#panel').contains(ae) && /INPUT|SELECT|TEXTAREA/.test(ae.tagName)) ui.dirty = true;
  else renderAll();
}
$('#panel').addEventListener('focusout', () => { if (ui.dirty) { ui.dirty = false; setTimeout(renderAll, 0); } });

// ---------- المعاينة ----------
const offscreen = new Map();
function drawFrames(buf) {
  const dv = new DataView(buf);
  const w = dv.getUint16(1, true), hh = dv.getUint16(3, true), n = w * hh * 3;
  const bytes = new Uint8Array(buf, 5);
  const depth = show ? Math.max(1, show.matrix.d || 1) : 1;
  if (depth > 1 && hh % depth === 0) {
    // 3D: الباتش محتاج الشرايح فوق بعض (زي ما هي في الباتش)، غير كده 3D أو شبكة شرايح
    const h1 = hh / depth, show3 = (cv, rgb) => (ui.view3d ? draw3d(cv, rgb, w, h1, depth) : draw(cv, tileSlices(rgb, w, h1, depth), ...tileSize(w, h1, depth)));
    if (ui.tab === 'patch') draw($('#cvOut'), bytes.subarray(0, n), w, hh, true);
    else show3($('#cvOut'), bytes.subarray(0, n));
    show3($('#cvA'), bytes.subarray(n, 2 * n));
    show3($('#cvB'), bytes.subarray(2 * n, 3 * n));
    return;
  }
  draw($('#cvOut'), bytes.subarray(0, n), w, hh, true);
  draw($('#cvA'), bytes.subarray(n, 2 * n), w, hh);
  draw($('#cvB'), bytes.subarray(2 * n, 3 * n), w, hh);
}

// الشرايح في شبكة (بفاصل بكسل أسود) بدل ما تبقى فوق بعض
const tileSize = (w, h, d) => { const cols = Math.ceil(Math.sqrt(d)); return [cols * (w + 1) - 1, Math.ceil(d / cols) * (h + 1) - 1]; };
function tileSlices(rgb, w, h, d) {
  const cols = Math.ceil(Math.sqrt(d)), [W, H] = tileSize(w, h, d), out = new Uint8Array(W * H * 3);
  for (let z = 0; z < d; z++) {
    const ox = (z % cols) * (w + 1), oy = Math.floor(z / cols) * (h + 1);
    for (let y = 0; y < h; y++) out.set(rgb.subarray(((z * h + y) * w) * 3, ((z * h + y) * w + w) * 3), ((oy + y) * W + ox) * 3);
  }
  return out;
}

// معاينة 3D: الشرايح ورا بعض بإسقاط مائل، والأمامية (z=0) قدام. البكسلات المطفية شفافة
function draw3d(cv, rgb, w, h, d) {
  const dpr = window.devicePixelRatio || 1, ox = 0.55, oy = 0.4;
  const c = Math.max(2, Math.min((cv.clientWidth * dpr) / (w + (d - 1) * ox), 900 / (h + (d - 1) * oy)));
  const W = Math.ceil((w + (d - 1) * ox) * c), H = Math.ceil((h + (d - 1) * oy) * c);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#07080b'; ctx.fillRect(0, 0, W, H);
  const px = (x, z) => (x + z * ox) * c, py = (y, z) => (y + (d - 1 - z) * oy) * c;
  // حدود الحجم
  ctx.strokeStyle = 'rgba(120,140,170,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) { ctx.moveTo(px(x, 0), py(y, 0)); ctx.lineTo(px(x, d - 1), py(y, d - 1)); }
  for (const z of [0, d - 1]) ctx.rect(px(0, z), py(0, z), w * c, h * c);
  ctx.stroke();
  const s = Math.max(1, c * (d > 4 ? 0.42 : 0.7)); // نقط صغيرة علشان الشرايح اللي ورا تبان
  for (let z = d - 1; z >= 0; z--) {
    const fog = 0.45 + 0.55 * (1 - z / Math.max(1, d - 1));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = ((z * h + y) * w + x) * 3, r = rgb[j], g = rgb[j + 1], b = rgb[j + 2];
      if (r + g + b < 12) continue;
      ctx.fillStyle = `rgb(${r * fog | 0},${g * fog | 0},${b * fog | 0})`;
      ctx.fillRect(px(x, z) + (c - s) / 2, py(y, z) + (c - s) / 2, s, s);
    }
  }
}

function draw(cv, rgb, w, hh, main) {
  let off = offscreen.get(cv);
  if (!off || off.w !== w || off.h !== hh) {
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    off = { c, ctx: c.getContext('2d'), img: new ImageData(w, hh), w, h: hh };
    offscreen.set(cv, off);
  }
  const d = off.img.data;
  for (let i = 0, j = 0; i < w * hh; i++, j += 3) {
    d[i * 4] = rgb[j]; d[i * 4 + 1] = rgb[j + 1]; d[i * 4 + 2] = rgb[j + 2]; d[i * 4 + 3] = 255;
  }
  off.ctx.putImageData(off.img, 0, 0);

  const dpr = window.devicePixelRatio || 1;
  const cell = Math.max(1, Math.floor((cv.clientWidth * dpr) / w));
  if (cv.width !== w * cell || cv.height !== hh * cell) { cv.width = w * cell; cv.height = hh * cell; }
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off.c, 0, 0, w * cell, hh * cell);
  if (cell >= 6) { // شكل لمبات LED
    ctx.strokeStyle = '#000'; ctx.lineWidth = Math.max(1, cell * 0.18);
    ctx.beginPath();
    for (let x = 0; x <= w; x++) { ctx.moveTo(x * cell, 0); ctx.lineTo(x * cell, hh * cell); }
    for (let y = 0; y <= hh; y++) { ctx.moveTo(0, y * cell); ctx.lineTo(w * cell, y * cell); }
    ctx.stroke();
  }
  // المعاينة ممكن تكون متصغّرة: نحسب حجم خانة المصفوفة الحقيقية للرسم فوقها
  if (main && ui.tab === 'patch' && show) patchUI.overlay(ctx, (w * cell) / show.matrix.w);
}

// ---------- الشريط العلوي ----------
function updateTop() {
  if (!show) return;
  const t = (id, on, label) => { const b = $(id); b.classList.toggle('on', !!on); if (label) b.textContent = label; };
  t('#btnOutput', show.output.enabled, show.output.enabled ? 'الإرسال: يعمل' : 'الإرسال: متوقف');
  t('#btnBlackout', show.blackout);
  t('#btnFreeze', show.freeze);
  if (document.activeElement !== $('#master')) $('#master').value = show.master;
  for (const d of ['A', 'B']) {
    const lv = show.decks[d].level ?? 1;
    if (document.activeElement !== $(`#level${d}`)) $(`#level${d}`).value = lv;
    $(`#levelV${d}`).textContent = `${Math.round(lv * 100)}%`;
  }
  if (document.activeElement !== $('#crossfader')) $('#crossfader').value = show.crossfader;
  const tr = show.transition || { type: 'fade', soft: 0.2 };
  if (!$('#trType').options.length) $('#trType').replaceChildren(...opts(TRANSITIONS, tr.type));
  $('#trType').value = tr.type;
  if (document.activeElement !== $('#trSoft')) $('#trSoft').value = tr.soft;
  $('#trSoftBox').hidden = tr.type === 'fade';
  const dep = show.matrix.d || 1;
  $('#matrixInfo').textContent = dep > 1 ? `${show.matrix.w} × ${show.matrix.h} × ${dep} بكسل` : `${show.matrix.w} × ${show.matrix.h} بكسل`;
  $('#btn3d').hidden = dep <= 1;
  $('#btn3d').classList.toggle('on', !!ui.view3d);
  document.querySelectorAll('.deck').forEach((d) => d.classList.toggle('editing', d.dataset.deck === ui.deck));
}

function updateLive(m) {
  onBeatLive(m.beat);
  const testChanged = (live.test && live.test.mode) !== (m.test && m.test.mode);
  live = m;
  if (testChanged && ui.tab === 'patch') scheduleRender();
  if (show) show.crossfader = m.crossfader;
  if (document.activeElement !== $('#crossfader')) $('#crossfader').value = m.crossfader;
  const o = m.out || {};
  $('#stats').textContent = `FPS ${m.fps} · ${o.pixels ?? 0} بكسل · ${o.universes ?? 0} يونيفرس · ${o.channels ?? 0} قناة · ${o.packets ?? 0} حزمة مُرسلة`
    + (o.error ? ` · ⚠ ${o.error}` : '');
  document.querySelectorAll('tr[data-cue]').forEach((tr) => tr.classList.toggle('current', +tr.dataset.cue === m.cue.index));
  const cs = $('#cueStatus');
  if (cs) cs.textContent = m.cue.active ? `يعمل — المشهد رقم ${m.cue.index + 1}` : 'متوقف';
  document.querySelectorAll('[data-script-error]').forEach((el) => {
    el.textContent = (m.scriptErrors || {})[el.dataset.scriptError] || '';
  });
  const is = $('#inputStatus');
  if (is && m.input) is.textContent = m.input.error ? `⚠ ${m.input.error}` : m.input.listening ? `يستمع · ${m.input.packets} حزمة مستقبلة` : 'متوقف';
}

$('#btnOutput').onclick = () => act({ type: 'setOutput', key: 'enabled', value: !show.output.enabled }, false);
$('#btnBlackout').onclick = () => act({ type: 'setGlobal', key: 'blackout', value: !show.blackout });
$('#btnFreeze').onclick = () => act({ type: 'setGlobal', key: 'freeze', value: !show.freeze });
$('#master').oninput = (e) => act({ type: 'setGlobal', key: 'master', value: +e.target.value });
for (const d of ['A', 'B']) $(`#level${d}`).oninput = (e) => { act({ type: 'setDeckLevel', deck: d, value: +e.target.value }); $(`#levelV${d}`).textContent = `${Math.round(e.target.value * 100)}%`; };
$('#crossfader').oninput = (e) => act({ type: 'setGlobal', key: 'crossfader', value: +e.target.value });
$('#btnAutoFade').onclick = () => send({ type: 'cmd', cmd: 'autoFade', dur: +$('#fadeTime').value });
$('#trType').onchange = (e) => act({ type: 'setTransition', key: 'type', value: e.target.value }, true);
$('#trSoft').oninput = (e) => act({ type: 'setTransition', key: 'soft', value: +e.target.value });
$('#btnLang').onclick = () => { setLang(getLang() === 'en' ? 'ar' : 'en'); location.reload(); };
$('#btnCut').onclick = () => act({ type: 'setGlobal', key: 'crossfader', value: show.crossfader < 0.5 ? 1 : 0 });
document.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { ui.deck = b.dataset.edit; ui.tab = 'layers'; renderAll(); }));
document.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => {
  const from = b.dataset.copy;
  act({ type: 'copyDeck', from, to: from === 'A' ? 'B' : 'A', ids: show.decks[from].layers.map(() => uid()) });
}));
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => { ui.tab = b.dataset.tab; renderAll(); }));

// ---------- اللوحات ----------
function renderAll() {
  if (!show) return;
  ui.dirty = false;
  updateTop();
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  const panel = $('#panel');
  panel.replaceChildren(({ layers: renderLayers, storage: renderStorage, cues: renderCues, timeline: timeline.render, patch: patchUI.render, auto: renderAuto, card: renderCard, settings: renderSettings })[ui.tab]());
  ensureBitmaps();
}

function renderLayers() {
  const deck = ui.deck;
  const layers = show.decks[deck].layers;
  const fxOptions = Object.entries(EFFECTS).map(([k, v]) => [k, v.name]);
  const addSel = h('select', {}, opts(fxOptions, 'rainbow'));
  const head = h('div', { class: 'row' },
    h('strong', {}, 'تعديل:'),
    ['A', 'B'].map((d) => h('button', { class: d === deck ? 'primary' : '', onclick: () => { ui.deck = d; renderAll(); } }, `Deck ${d}`)),
    h('span', { style: 'flex:1' }),
    templateSelect(deck),
    addSel,
    h('button', { onclick: () => {
      const id = uid();
      act({ type: 'addLayer', deck, effect: addSel.value, id });
      englishScript(deck, id, addSel.value);
    } }, '+ إضافة طبقة'),
  );
  const list = h('div', { class: 'layers' });
  if (!layers.length) list.append(h('p', { class: 'hint' }, 'لا توجد طبقات. أضف مؤثرًا من القائمة بالأعلى.'));
  // نعرض الطبقة العليا أولاً
  [...layers].reverse().forEach((l, ri) => {
    const idx = layers.length - ri;
    const fx = EFFECTS[l.effect];
    list.append(h('div', { class: 'layer' + (l.on ? '' : ' off') },
      h('div', { class: 'layer-head' },
        h('span', { class: 'num' }, `طبقة ${idx}`),
        h('label', {}, h('input', { type: 'checkbox', checked: l.on, onchange: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'on', value: e.target.checked }, true) }), ' تشغيل'),
        h('select', { onchange: (e) => {
          act({ type: 'setLayer', deck, id: l.id, key: 'effect', value: e.target.value }, true);
          englishScript(deck, l.id, e.target.value);
        } }, opts(fxOptions, l.effect)),
        h('label', {}, 'الدمج ', h('select', { onchange: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'blend', value: e.target.value }) }, opts(BLENDS, l.blend))),
        h('label', { class: 'param', style: 'min-width:200px' }, 'الشفافية',
          h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: l.opacity, oninput: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'opacity', value: +e.target.value }) })),
        h('label', { title: 'شفافية الطبقة تنبض مع الإيقاع' }, '🥁 ', h('select', { onchange: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'beat', value: e.target.value }) }, opts(BEAT_MODES, l.beat || 'none'))),
        h('label', { title: 'سرعة المؤثر تتبع الـ BPM (عند 120 BPM = السرعة العادية)' }, h('input', { type: 'checkbox', checked: !!l.tempo, onchange: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'tempo', value: e.target.checked }) }), ' السرعة مع BPM'),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'small', title: 'لأعلى', onclick: () => act({ type: 'moveLayer', deck, id: l.id, dir: 1 }) }, '▲'),
        h('button', { class: 'small', title: 'لأسفل', onclick: () => act({ type: 'moveLayer', deck, id: l.id, dir: -1 }) }, '▼'),
        h('button', { class: 'small del', title: 'حذف', onclick: () => act({ type: 'removeLayer', deck, id: l.id }) }, '✕'),
      ),
      h('div', { class: 'params' }, fx ? fx.params.filter((d) => !d.when || d.when(l.params)).map((d) => paramControl(deck, l, d)) : null),
      presetRow(deck, l),
      layerExtras(deck, l),
    ));
  });
  return h('div', {},
    head,
    h('p', { class: 'hint' }, 'الطبقة الأعلى تُرسم فوق التي تحتها. استخدم "جمع" أو "الأفتح" لدمج مؤثرات خلفيتها سوداء (نص، نجوم، حلقات). ',
      '"قناع": الطبقة نفسها مش بتظهر، لكن مكان النور فيها بيحدد فين الطبقات اللي تحتها تظهر (مثلاً نص فوق قوس قزح = نص ملوّن). "قناع معكوس" العكس.'),
    list,
    renderPalettes(),
  );
}

// ---------- محرّر التدرّج: باليتات خاصة ----------
const rgbCss = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
function gradientCss(stops) {
  // التدرّج دايري: من 0 لأول نقطة ومن آخر نقطة لـ 1 هو نفس الحتة اللي بترجع للأول
  const parts = [[0, gradientAt(stops, 0)], ...stops.map((x) => [x.p, gradientAt(stops, x.p)]), [1, gradientAt(stops, 0.99999)]];
  return `linear-gradient(to right, ${parts.map(([p, c]) => `${rgbCss(c)} ${(p * 100).toFixed(2)}%`).join(', ')})`;
}
function renderPalettes() {
  const list = show.palettes || [];
  const sel = list.find((p) => p.id === ui.palSel) || list[0];
  const builtins = Object.entries(PALETTES).filter(([, v]) => v.stops && !v.user).map(([k, v]) => [k, v.name]);
  const fromSel = h('select', {}, [['', tr('تدرّج جديد')], ...builtins].map(([v, t]) => h('option', { value: v }, t)));
  const create = () => {
    const src = fromSel.value && PALETTES[fromSel.value];
    const stops = src ? src.stops.map((c, i, a) => ({ p: i / a.length, c })) : [{ p: 0, c: '#ff0000' }, { p: 0.33, c: '#ffff00' }, { p: 0.66, c: '#0040ff' }];
    const id = `u${uid()}`;
    ui.palSel = id; ui.palStop = 0; ui.palOpen = true;
    act({ type: 'addPalette', palette: { id, name: src ? tr(`${src.name} (نسخة)`) : tr(`باليتة ${list.length + 1}`), stops } });
  };
  const chips = h('div', { class: 'row pal-chips' }, list.map((p) => h('button', {
    class: 'pal-chip' + (sel && p.id === sel.id ? ' on' : ''), title: p.name, 'data-no-tr': '',
    onclick: () => { ui.palSel = p.id; ui.palStop = 0; renderAll(); },
  }, h('span', { class: 'sw', style: `background:${gradientCss(p.stops)}` }), p.name)));

  let editor = null;
  if (sel) {
    let stops = sel.stops.map((x) => ({ ...x }));
    let si = Math.max(0, Math.min(stops.length - 1, ui.palStop | 0));
    let pending = false;
    const push = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; act({ type: 'setPalette', id: sel.id, stops: stops.map((x) => ({ ...x })) }); }); };
    const bar = h('div', { class: 'grad-bar', dir: 'ltr', title: tr('اضغط على الشريط علشان تضيف نقطة لون، واسحب النقط علشان تحركها') });
    const color = h('input', { type: 'color' });
    const pos = h('input', { type: 'number', min: 0, max: 100, step: 1, style: 'width:70px' });
    const draw = () => {
      bar.style.background = gradientCss([...stops].sort((a, b) => a.p - b.p));
      bar.replaceChildren(...stops.map((x, i) => {
        const k = h('div', { class: 'stop' + (i === si ? ' on' : ''), style: `left:${x.p * 100}%;background:${x.c}` });
        k.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); e.preventDefault();
          si = i; ui.palStop = i; draw();
          const r = bar.getBoundingClientRect();
          const move = (ev) => { stops[i].p = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); draw(); push(); };
          const up = () => {
            window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
            const moved = stops[i]; ui.palStop = [...stops].sort((a, b) => a.p - b.p).indexOf(moved);
            act({ type: 'setPalette', id: sel.id, stops }); renderAll();
          };
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
        });
        return k;
      }));
      color.value = stops[si].c; pos.value = Math.round(stops[si].p * 100);
    };
    bar.addEventListener('pointerdown', (e) => {
      if (stops.length >= 16) return;
      const r = bar.getBoundingClientRect(), p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const c = gradientAt([...stops].sort((a, b) => a.p - b.p), p).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      stops.push({ p, c: `#${c}` });
      ui.palStop = [...stops].sort((a, b) => a.p - b.p).findIndex((x) => x.p === p);
      act({ type: 'setPalette', id: sel.id, stops }); renderAll();
    });
    color.addEventListener('input', () => { stops[si].c = color.value; draw(); push(); });
    pos.addEventListener('change', () => {
      stops[si].p = Math.max(0, Math.min(1, (+pos.value || 0) / 100));
      const moved = stops[si]; ui.palStop = [...stops].sort((a, b) => a.p - b.p).indexOf(moved);
      act({ type: 'setPalette', id: sel.id, stops }); renderAll();
    });
    draw();
    editor = h('div', { class: 'pal-edit' },
      h('div', { class: 'row' },
        h('label', {}, 'الاسم ', h('input', { value: sel.name, maxlength: 40, onchange: (e) => { act({ type: 'setPalette', id: sel.id, name: e.target.value }); renderAll(); } })),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'small', onclick: () => { const id = `u${uid()}`; ui.palSel = id; act({ type: 'addPalette', palette: { id, name: tr(`${sel.name} (نسخة)`), stops: sel.stops } }); }, disabled: list.length >= MAX_PALETTES }, 'نسخة'),
        h('button', { class: 'small del', onclick: () => { if (confirm(tr('مسح الباليتة؟ الطبقات اللي بتستخدمها هترجع لقوس قزح.'))) { ui.palSel = null; act({ type: 'removePalette', id: sel.id }); } } }, '✕ مسح'),
      ),
      bar,
      h('div', { class: 'row' },
        h('span', { class: 'muted' }, tr(`النقطة ${si + 1} من ${stops.length}`)),
        h('label', {}, 'اللون ', color),
        h('label', {}, 'المكان % ', pos),
        h('button', { class: 'small', disabled: stops.length <= 2, onclick: () => { stops.splice(si, 1); ui.palStop = Math.max(0, si - 1); act({ type: 'setPalette', id: sel.id, stops }); renderAll(); } }, '✕ مسح النقطة'),
      ),
    );
  }
  return h('details', { class: 'pal-editor', open: !!ui.palOpen, ontoggle: (e) => { ui.palOpen = e.currentTarget.open; } },
    h('summary', {}, 'محرّر الباليتات (تدرّج ألوان خاص)', list.length ? ` · ${list.length}` : ''),
    h('div', { class: 'row' },
      fromSel,
      h('button', { disabled: list.length >= MAX_PALETTES, onclick: create }, '+ باليتة'),
      h('span', { class: 'muted' }, 'الباليتات دي بتظهر في اختيار "الباليتة" في كل المؤثرات وعليها 🎨.'),
    ),
    list.length ? chips : null,
    editor,
  );
}

// ---------- مكان الطبقة والفلاتر ----------
const openExtras = new Set(); // الطبقات اللي لوحة المكان والفلاتر فيها مفتوحة
function layerExtras(deck, l) {
  const open = openExtras.has(l.id);
  const m = normMap(l.map || DEFAULT_MAP), fl = l.filters || [];
  const badge = [isMapped(l.map) ? '📐' : '', fl.length ? `✨${fl.length}` : ''].join(' ').trim();
  const head = h('button', { class: 'small', onclick: () => { open ? openExtras.delete(l.id) : openExtras.add(l.id); renderAll(); } },
    open ? '▾ ' : '▸ ', 'المكان والفلاتر', badge ? ` (${badge})` : '');
  if (!open) return h('div', { class: 'row extras' }, head);
  const setMap = (key, value) => { m[key] = value; act({ type: 'setLayerMap', deck, id: l.id, map: { ...m } }); };
  const pct = (key, label, min, max) => {
    const out = h('output', {}, `${Math.round(m[key] * 100)}%`);
    return h('label', { class: 'param' }, h('span', {}, label),
      h('input', { type: 'range', min, max, step: 0.01, value: m[key], oninput: (e) => { out.textContent = `${Math.round(e.target.value * 100)}%`; setMap(key, +e.target.value); } }), out);
  };
  const rotOut = h('output', {}, `${Math.round(m.rot)}°`);
  const setF = (list) => act({ type: 'setFilters', deck, id: l.id, filters: list }, true);
  const addSel = h('select', { onchange: (e) => { if (e.target.value) setF([...fl, { type: e.target.value, k: 0.5 }]); } },
    h('option', { value: '' }, '+ فلتر…'), opts(FILTERS, ''));
  return h('div', { class: 'extras open' }, head,
    h('div', { class: 'params' },
      pct('x', 'من الشمال', -1, 1), pct('y', 'من فوق', -1, 1), pct('w', 'العرض', 0.05, 2), pct('h', 'الارتفاع', 0.05, 2),
      h('label', { class: 'param' }, h('span', {}, 'الدوران'),
        h('input', { type: 'range', min: -180, max: 180, step: 1, value: m.rot, oninput: (e) => { rotOut.textContent = `${e.target.value}°`; setMap('rot', +e.target.value); } }), rotOut),
      h('label', { class: 'param' }, h('span', {}, 'برّه المكان'), h('select', { onchange: (e) => setMap('tile', e.target.value) }, opts(TILES, m.tile))),
      h('label', { class: 'param' }, h('span', {}, 'قلب يمين/شمال'), h('input', { type: 'checkbox', checked: m.flipX, onchange: (e) => setMap('flipX', e.target.checked) })),
      h('label', { class: 'param' }, h('span', {}, 'قلب فوق/تحت'), h('input', { type: 'checkbox', checked: m.flipY, onchange: (e) => setMap('flipY', e.target.checked) })),
      h('div', { class: 'param' }, h('button', { class: 'small', onclick: () => act({ type: 'setLayerMap', deck, id: l.id, map: DEFAULT_MAP }, true) }, 'الشاشة كلها (رجوع)')),
    ),
    (show.matrix.d || 1) > 1 && depthRow(deck, l),
    h('div', { class: 'filters' },
      fl.map((f, i) => {
        const out = h('output', {}, `${Math.round(f.k * 100)}%`);
        return h('div', { class: 'param filter' },
          h('input', { type: 'checkbox', checked: f.on !== false, onchange: (e) => setF(fl.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x))) }),
          h('span', {}, FILTERS.find(([k]) => k === f.type)?.[1] || f.type),
          h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: f.k, oninput: (e) => {
            out.textContent = `${Math.round(e.target.value * 100)}%`;
            act({ type: 'setFilters', deck, id: l.id, filters: fl.map((x, j) => (j === i ? { ...x, k: +e.target.value } : x)) }, false);
          } }), out,
          h('button', { class: 'small', title: 'لفوق', disabled: i === 0, onclick: () => { const L = [...fl]; [L[i - 1], L[i]] = [L[i], L[i - 1]]; setF(L); } }, '▲'),
          h('button', { class: 'small del', onclick: () => setF(fl.filter((_, j) => j !== i)) }, '✕'));
      }),
      h('div', { class: 'row' }, addSel, h('span', { class: 'muted' }, 'الفلاتر بتتطبق بالترتيب على الطبقة دي بس.')),
    ),
  );
}

// العمق في مصفوفة 3D: المؤثر العادي بيتوزع على الشرايح إزاي
function depthRow(deck, l) {
  if (EFFECTS[l.effect] && EFFECTS[l.effect].dim3) return h('p', { class: 'hint' }, '🧊 مؤثر 3D: بيرسم الحجم كله بنفسه.');
  const dp = normDepth(l.depth);
  const set = (k, v) => act({ type: 'setLayerDepth', deck, id: l.id, depth: { ...dp, [k]: v } }, k === 'mode');
  const out = h('output', {}, `${dp.delay.toFixed(2)} ث`);
  return h('div', { class: 'params' },
    h('label', { class: 'param' }, h('span', {}, '🧊 العمق'), h('select', { onchange: (e) => set('mode', e.target.value) }, opts(DEPTH_MODES, dp.mode))),
    dp.mode === 'delay' && h('label', { class: 'param' }, h('span', {}, 'التأخير بين الشرايح'),
      h('input', { type: 'range', min: 0.01, max: 1, step: 0.01, value: dp.delay, oninput: (e) => { out.textContent = `${(+e.target.value).toFixed(2)} ث`; set('delay', +e.target.value); } }), out));
}

// ---------- قوالب جاهزة للنصوص واللافتات ----------
// كل قالب بيرجّع طبقات الـ Deck (من تحت لفوق)؛ text = النص اللي المستخدم كتبه
const layer = (effect, params = {}, over = {}) => ({ ...newLayer(effect), ...over, params: { ...newLayer(effect).params, ...params } });
const TEMPLATES = [
  { id: 'ticker', name: 'شريط إعلانات', ask: 'نص الإعلان:', def: 'عروض اليوم: خصم 20% على كل المنتجات',
    make: (t) => [layer('text', { text: t, anim: 'scroll', color: '#ffd000', speed: -20 })] },
  { id: 'greet', name: 'تهنئة بنجوم', ask: 'نص التهنئة:', def: 'ألف مبروك',
    make: (t) => [layer('twinkle', { density: 0.25, random: true, pal: 'party' }, { opacity: 0.6 }),
      layer('text', { text: t, anim: 'enterstop', color: '#ffc000', edge: 'shadow', edgeColor: '#a03000', hold: 5 }, { blend: 'max' })] },
  { id: 'rainbowName', name: 'اسم بألوان قوس قزح', ask: 'الاسم:', def: 'أهلاً وسهلاً',
    make: (t) => [layer('rainbow', { speed: 0.4 }), layer('text', { text: t, anim: 'static' }, { blend: 'mask' })] },
  { id: 'shop', name: 'لافتة محل (سطرين)', ask: 'السطر الأول (اسم المحل):', ask2: 'السطر التاني:', def: 'اسم المحل', def2: 'أهلاً بكم',
    make: (t) => [layer('gradient', { c1: '#001a40', c2: '#2a0040', speed: 0.05 }),
      layer('text', { text: t, anim: 'static', color: '#ffffff', edge: 'outline', edgeColor: '#ff2000' })] },
  { id: 'typing', name: 'كتابة حرف حرف', ask: 'النص:', def: 'مرحباً بكم',
    make: (t) => [layer('text', { text: t, anim: 'typewriter', color: '#40ff60', hold: 4 })] },
  { id: 'clockDate', name: 'ساعة + تاريخ ميلادي', make: () => [
    layer('clock', { mode: 'time', area: 'top', color: '#ffffff' }), layer('clock', { mode: 'date', area: 'bottom', color: '#ffb000' }, { blend: 'add' })] },
  { id: 'clockHijri', name: 'ساعة + تاريخ هجري', make: () => [
    layer('clock', { mode: 'time', area: 'top', color: '#ffffff' }), layer('clock', { mode: 'hijri', area: 'bottom', color: '#40e0a0' }, { blend: 'add' })] },
  { id: 'mosque', name: 'لافتة مسجد (الساعة + الصلاة الجاية)', make: () => [
    layer('clock', { mode: 'time', area: 'top', color: '#ffffff', h12: true }), layer('clock', { mode: 'next', area: 'bottom', color: '#30ff80' }, { blend: 'add' })] },
];

function templateSelect(deck) {
  return h('select', { title: 'بيستبدل طبقات الـ Deck بقالب جاهز', onchange: (e) => {
    const tp = TEMPLATES.find((x) => x.id === e.target.value);
    e.target.value = '';
    if (!tp) return;
    if (show.decks[deck].layers.length && !confirm(`القالب هيستبدل كل طبقات Deck ${deck}. تكمل؟`)) return;
    let text = '';
    if (tp.ask) {
      text = prompt(tp.ask, tr(tp.def));
      if (text == null) return;
      if (tp.ask2) { const l2 = prompt(tp.ask2, tr(tp.def2)); if (l2 == null) return; if (l2.trim()) text += '\n' + l2; }
    }
    const layers = tp.make(text).map((l) => (l.effect === 'clock' && getLang() === 'en' ? { ...l, params: { ...l.params, lang: 'en', digits: 'en' } } : l));
    act({ type: 'setDeckLayers', deck, layers }, true);
    toast(`تم تطبيق قالب "${tr(tp.name)}"`);
  } }, h('option', { value: '' }, '📝 قوالب جاهزة…'), opts(TEMPLATES.map((x) => [x.id, x.name]), ''));
}

// في الواجهة الإنجليزي، مثال السكريبت يبقى بتعليقات إنجليزي
function englishScript(deck, id, effect) {
  if (effect === 'script' && getLang() === 'en') act({ type: 'setParam', deck, id, key: 'code', value: SCRIPT_SAMPLE_EN }, true);
}

// الإعدادات المحفوظة لكل مؤثر: تطبيق، حفظ الحالي، حذف
const presetSel = new Map(); // آخر إعداد اتطبق على كل طبقة
function presetRow(deck, l) {
  const list = (show.presets && show.presets[l.effect]) || [];
  const sel = presetSel.get(l.id);
  const pick = h('select', { onchange: (e) => {
    if (e.target.value === '') return;
    presetSel.set(l.id, +e.target.value);
    act({ type: 'applyPreset', deck, id: l.id, index: +e.target.value }, true);
    toast(`تم تطبيق "${list[+e.target.value].name}"`);
  } }, h('option', { value: '' }, list.length ? `اختار إعداد (${list.length})` : 'مفيش إعدادات محفوظة'), opts(list.map((p, i) => [i, p.name]), sel != null && sel < list.length ? sel : ''));
  return h('div', { class: 'row presets' },
    h('span', { class: 'muted' }, 'الإعدادات المحفوظة:'), pick,
    h('button', { class: 'small', onclick: () => {
      const name = prompt('اسم الإعداد:', `${tr(EFFECTS[l.effect]?.name || '')} ${list.length + 1}`);
      if (!name) return;
      act({ type: 'savePreset', effect: l.effect, name: name.trim(), params: l.params }, true);
      toast('تم الحفظ');
    } }, '💾 حفظ الحالي'),
    list.length ? h('button', { class: 'small del', onclick: () => {
      const i = pick.value === '' ? -1 : +pick.value;
      if (i < 0) return toast('اختار الإعداد اللي عايز تحذفه الأول');
      if (confirm(`حذف "${list[i].name}"؟`)) presetSel.delete(l.id), act({ type: 'removePreset', effect: l.effect, index: i }, true);
    } }, 'حذف') : null,
  );
}

function paramControl(deck, l, d) {
  const v = l.params[d.k];
  const set = (value) => {
    // لو فيه إعدادات بتظهر وتختفي حسب الاختيار ده، نعيد رسم اللوحة
    act({ type: 'setParam', deck, id: l.id, key: d.k, value }, d.type === 'select' && EFFECTS[l.effect]?.params.some((x) => x.when) ? true : undefined);
    if (RASTER[l.effect] && d.type !== 'text') { clearTimeout(rasterTimer); rasterTimer = setTimeout(ensureBitmaps, 150); }
  };
  switch (d.type) {
    case 'range': {
      const out = h('output', {}, fmt(v));
      return h('label', { class: 'param' }, h('span', {}, d.label),
        h('input', { type: 'range', min: d.min, max: d.max, step: d.step, value: v, oninput: (e) => { out.textContent = fmt(+e.target.value); set(+e.target.value); } }), out);
    }
    case 'color':
      return h('label', { class: 'param' }, h('span', {}, d.label), h('input', { type: 'color', value: v, oninput: (e) => set(e.target.value) }));
    case 'select':
      return h('label', { class: 'param' }, h('span', {}, d.label), h('select', { onchange: (e) => set(e.target.value) }, opts(d.options, v)));
    case 'number':
      return h('label', { class: 'param' }, h('span', {}, d.label), h('input', { type: 'number', step: d.step || 'any', value: v ?? d.d, onchange: (e) => set(+e.target.value) }));
    case 'bool':
      return h('label', { class: 'param' }, h('span', {}, d.label), h('input', { type: 'checkbox', checked: !!v, onchange: (e) => set(e.target.checked) }));
    case 'text': {
      let timer;
      return h('label', { class: 'param', style: 'grid-column:1/-1' }, h('span', {}, d.label),
        h('textarea', { rows: 1, value: v, oninput: (e) => {
          set(e.target.value);
          clearTimeout(timer);
          timer = setTimeout(ensureBitmaps, 150);
        } }));
    }
    case 'image':
      return h('label', { class: 'param', style: 'grid-column:1/-1' }, h('span', {}, d.label),
        h('input', { type: 'file', accept: 'image/*', onchange: async (e) => {
          const f = e.target.files[0]; if (!f) return;
          set(await imageToRgb(f));
        } }),
        h('span', { class: 'muted' }, v ? `محمّلة (${v.w}×${v.h})` : 'لا توجد صورة'));
    case 'video':
      return h('div', { class: 'param', style: 'grid-column:1/-1' }, h('span', {}, d.label),
        h('span', { class: 'muted' }, video.active ? `يعمل: ${video.label}` : 'لا يوجد مصدر'),
        h('span', { class: 'filebtn' }, h('button', { onclick: (e) => e.currentTarget.nextSibling.click() }, '🎞 ملف فيديو'),
          h('input', { type: 'file', accept: 'video/*', hidden: true, onchange: (e) => { const f = e.target.files[0]; if (f) video.file(f).catch((err) => toast('تعذّر تشغيل الفيديو: ' + err.message)); } })),
        h('button', { onclick: () => video.camera().catch(() => toast('تعذّر فتح الكاميرا')) }, '📷 الكاميرا'),
        h('button', { onclick: () => video.screen().catch(() => toast('تم إلغاء التقاط الشاشة')) }, '🖥 الشاشة'),
        video.active && h('button', { class: 'del', onclick: () => video.stop() }, 'إيقاف'),
        h('span', { class: 'muted', style: 'flex-basis:100%' }, 'المصدر اليدوي مشترك بين كل طبقات الفيديو، ويُشغَّل من هذه النافذة (لازم تفضل مفتوحة).'),
        engineVideoBox());
    case 'code': {
      const ta = h('textarea', { class: 'code', rows: 9, dir: 'ltr', spellcheck: 'false', value: v, disabled: !ui.local,
        onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); set(ta.value); } } });
      return h('div', { class: 'param code-param', style: 'grid-column:1/-1' },
        ta,
        h('div', { class: 'row' },
          h('button', { class: 'primary', disabled: !ui.local, onclick: () => set(ta.value) }, 'تطبيق الكود (Ctrl+Enter)'),
          h('span', { class: 'script-error', 'data-script-error': l.id }),
          !ui.local && h('span', { class: 'muted' }, 'تعديل الكود متاح فقط من الجهاز اللي شغال عليه البرنامج.')));
    }
    default:
      return null;
  }
}
const fmt = (n) => (Math.abs(n) >= 10 ? Math.round(n) : Math.round(n * 100) / 100);

async function imageToRgb(file) {
  const bmp = await createImageBitmap(file);
  const w = Math.min(256, show.matrix.w), hh = Math.min(256, show.matrix.h);
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0, w, hh);
  const px = ctx.getImageData(0, 0, w, hh).data;
  const rgb = new Uint8Array(w * hh * 3);
  for (let i = 0; i < w * hh; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; }
  return { w, h: hh, data: toB64(rgb) };
}

let rasterTimer;
const ensureBitmaps = () => ensureRasters(() => show, (a) => act(a, false));

// ---------- تصدير واستيراد المشاهد ----------
function download(name, obj) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function exportScene(i) {
  const pl = show.storage[i];
  const safe = pl.name.replace(/[\\/:*?"<>|]+/g, '').trim() || `scene-${i + 1}`;
  const used = new Set(pl.layers.map((l) => l.params && l.params.pal));
  download(`${safe}.scene.json`, { kind: 'arabmatrix-scene', version: 1, matrix: show.matrix, scene: pl, palettes: (show.palettes || []).filter((p) => used.has(p.id)) });
}

// ملف مشهد واحد بيتضاف على طول؛ ملف عرض كامل بنختار منه المشاهد
async function importScenesFile(f) {
  let data;
  try { data = JSON.parse(await f.text()); } catch { return toast('الملف ده مش ملف عرض أو مشهد'); }
  const scenes = data && data.kind === 'arabmatrix-scene' && data.scene ? [data.scene]
    : Array.isArray(data && data.storage) ? data.storage.filter(Boolean) : null;
  if (!scenes || !scenes.length) return toast('مفيش مشاهد في الملف ده');
  const empty = show.storage.filter((p) => !p).length;
  if (!empty) return toast('مفيش خانات فاضية في بنك المشاهد. امسح مشاهد الأول.');
  const doImport = (list) => {
    if (list.length > empty) return toast(tr(`اخترت ${list.length} مشهد وفيه ${empty} خانة فاضية بس`));
    const used = new Set(list.flatMap((sc) => (sc.layers || []).map((l) => l && l.params && l.params.pal)));
    act({ type: 'importPlaces', scenes: list, palettes: (Array.isArray(data.palettes) ? data.palettes : []).filter((p) => p && used.has(p.id)) });
    toast(tr(`اتضاف ${list.length} مشهد`));
  };
  if (scenes.length === 1) return doImport(scenes);
  const checks = scenes.map((sc) => h('input', { type: 'checkbox', checked: true }));
  const box = h('div', { class: 'login-overlay' }, h('div', { class: 'login-box modal' },
    h('h2', {}, '📥 استيراد مشاهد'),
    h('p', {}, tr(`اختار المشاهد اللي عايزها (فيه ${empty} خانة فاضية). العرض الحالي مش هيتغير.`)),
    h('div', { class: 'modal-list' }, scenes.map((sc, i) => h('label', {}, checks[i], ' ', h('span', { 'data-no-tr': '' }, sc.name || `${i + 1}`), h('span', { class: 'muted' }, tr(` · ${(sc.layers || []).length} طبقة`))))),
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: () => { box.remove(); doImport(scenes.filter((_, i) => checks[i].checked)); } }, 'استيراد'),
      h('button', { onclick: () => box.remove() }, 'إلغاء'))));
  document.body.append(box);
}

// ---------- المناطق المنفصلة ----------
function renderZones() {
  const { w: W, h: H } = show.matrix;
  const sceneOpts = [[-1, tr('(بدون — من الخرج الرئيسي)')], ...show.storage.map((p, i) => (p ? [i, `${i + 1}. ${p.name}`] : null)).filter(Boolean)];
  const map = h('div', { class: 'zone-map', style: `aspect-ratio:${W}/${H}` },
    show.zones.filter((z) => z.on).map((z, i) => h('div', { class: 'zone-box', style: `left:${(z.x / W) * 100}%;top:${(z.y / H) * 100}%;width:${(z.w / W) * 100}%;height:${(z.h / H) * 100}%` }, h('span', { 'data-no-tr': '' }, z.name))));
  const rows = show.zones.map((z) => {
    const set = (key, value, rerender = true) => act({ type: 'setZone', id: z.id, key, value }, rerender);
    const num = (key, max) => h('input', { type: 'number', min: key === 'w' || key === 'h' ? 1 : 0, max, value: z[key], style: 'width:64px', onchange: (e) => set(key, +e.target.value) });
    return h('tr', { class: z.on ? '' : 'off' },
      h('td', {}, h('input', { type: 'checkbox', checked: z.on, onchange: (e) => set('on', e.target.checked) })),
      h('td', {}, h('input', { type: 'text', value: z.name, style: 'width:110px', 'data-no-tr': '', onchange: (e) => set('name', e.target.value) })),
      h('td', { class: 'nowrap' }, num('x', W - 1), ' ', num('y', H - 1)),
      h('td', { class: 'nowrap' }, num('w', W), ' × ', num('h', H)),
      h('td', {}, h('select', { onchange: (e) => set('place', +e.target.value) }, opts(sceneOpts, z.place))),
      h('td', {}, h('input', { type: 'number', min: 0, max: 60, step: 0.5, value: z.fade, style: 'width:60px', onchange: (e) => set('fade', +e.target.value, false) })),
      h('td', {}, h('button', { class: 'small del', onclick: () => act({ type: 'removeZone', id: z.id }) }, '✕')));
  });
  const add = (over) => act({ type: 'addZone', zone: { id: uid(), ...over } });
  return h('fieldset', { style: 'margin-top:16px' }, h('legend', {}, '🔲 مناطق منفصلة'),
    h('div', { class: 'row' },
      h('button', { onclick: () => add({}) }, '+ منطقة'),
      h('button', { onclick: () => add({ name: tr('شريط تحت'), x: 0, y: H - Math.max(1, Math.round(H / 4)), w: W, h: Math.max(1, Math.round(H / 4)) }) }, '+ شريط تحت'),
      h('button', { onclick: () => add({ name: tr('النص اليمين'), x: Math.floor(W / 2), y: 0, w: W - Math.floor(W / 2), h: H }) }, '+ النص اليمين'),
    ),
    show.zones.length ? h('div', { class: 'zones-wrap' }, map,
      h('table', { class: 'sched' }, h('thead', {}, h('tr', {}, ['', 'الاسم', 'المكان (x، y)', 'الحجم', 'المشهد', 'انتقال (ث)', ''].map((t) => h('th', {}, t)))), h('tbody', {}, rows))) : null,
    h('p', { class: 'hint' }, `كل منطقة جزء من الشاشة (بالبكسل، المصفوفة ${W}×${H}) بيعرض مشهد من البنك لوحده، فوق الخرج الرئيسي — مثلاً لافتة المحل في الشاشة كلها وشريط عروض تحت بمحتوى تاني. الماستر والإطفاء الكامل بيأثروا على كل المناطق. تقدر تغيّر مشهد أي منطقة من الموبايل أو من جدول المواعيد.`),
  );
}

function renderStorage() {
  const grid = h('div', { class: 'places' });
  const page = Math.max(0, Math.min(PAGES - 1, ui.page | 0));
  const countIn = (pg) => show.storage.slice(pg * PAGE_SIZE, (pg + 1) * PAGE_SIZE).filter(Boolean).length;
  const pager = h('div', { class: 'row pages' }, h('span', { class: 'muted' }, 'الصفحة:'),
    ...Array.from({ length: PAGES }, (_, pg) => {
      const n = countIn(pg);
      return h('button', { dir: 'ltr', class: 'small' + (pg === page ? ' primary' : '') + (n ? ' has' : ''), title: tr(`${n} مشهد`), onclick: () => { ui.page = pg; renderAll(); } },
        `${pg + 1}`, n ? h('sup', {}, ` ${n}`) : null);
    }));
  for (let i = page * PAGE_SIZE; i < (page + 1) * PAGE_SIZE; i++) {
    const pl = show.storage[i];
    grid.append(h('div', { class: 'place' + (pl ? '' : ' empty') },
      h('div', { class: 'pname' }, `${i + 1}. ${pl ? pl.name : 'فارغ'}`),
      h('div', { class: 'pbtns' },
        pl && h('button', { class: 'go', title: 'تحميل في الـ Deck غير الظاهر والانتقال إليه', onclick: () => send({ type: 'cmd', cmd: 'goPlace', place: i, dur: +$('#fadeTime').value }) }, 'GO'),
        pl && h('button', { class: 'la', onclick: () => act({ type: 'loadPlace', deck: 'A', place: i }) }, '← A'),
        pl && h('button', { class: 'lb', onclick: () => act({ type: 'loadPlace', deck: 'B', place: i }) }, '← B'),
        h('button', { onclick: () => {
          if (pl && !confirm(`استبدال "${pl.name}" بمحتوى Deck ${ui.deck}؟`)) return;
          act({ type: 'savePlace', deck: ui.deck, place: i, name: pl?.name || tr(`مشهد ${i + 1}`) });
        } }, `حفظ ${ui.deck}`),
        pl && h('button', { onclick: () => { const n = prompt('اسم المشهد', pl.name); if (n) act({ type: 'renamePlace', place: i, name: n }); } }, '✎'),
        pl && h('button', { title: 'تصدير المشهد ده لوحده في ملف', onclick: () => exportScene(i) }, '⬇'),
        pl && h('button', { class: 'del', onclick: () => confirm('حذف المشهد؟') && act({ type: 'clearPlace', place: i }) }, '✕'),
      ),
    ));
  }
  const empty = show.storage.filter((p) => !p).length;
  return h('div', {},
    h('div', { class: 'row' },
      h('span', { class: 'filebtn' }, h('button', { onclick: (e) => e.currentTarget.nextSibling.click() }, '📥 استيراد مشاهد من ملف'),
        h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importScenesFile(f); } })),
      h('span', { class: 'muted' }, tr(`${empty} خانة فاضية`)),
    ),
    pager,
    h('p', { class: 'hint' }, `زر "حفظ ${ui.deck}" يخزن كل طبقات Deck ${ui.deck} الحالية في الخانة. "← A" و"← B" يحمّلان المشهد في الـ Deck. حمّل المشهد في الـ Deck غير الظاهر ثم استخدم الانتقال التلقائي.`),
    grid,
    renderZones(),
  );
}

function renderCues() {
  const rows = show.cues.map((c, i) => h('tr', { 'data-cue': i, class: live.cue.index === i ? 'current' : '' },
    h('td', {}, i + 1),
    h('td', {}, h('select', { onchange: (e) => act({ type: 'setCue', index: i, key: 'place', value: +e.target.value }) }, opts(placeChoices(show.storage, c.place), c.place))),
    h('td', {}, h('input', { type: 'number', min: 0, step: 0.1, value: c.fade, onchange: (e) => act({ type: 'setCue', index: i, key: 'fade', value: +e.target.value }) })),
    h('td', {}, h('input', { type: 'number', min: 0.1, step: 0.1, value: c.hold, onchange: (e) => act({ type: 'setCue', index: i, key: 'hold', value: +e.target.value }) })),
    h('td', {},
      h('button', { class: 'small', onclick: () => send({ type: 'cmd', cmd: 'cuePlayFrom', index: i }) }, '▶'), ' ',
      h('button', { class: 'small', onclick: () => act({ type: 'moveCue', index: i, dir: -1 }) }, '▲'), ' ',
      h('button', { class: 'small', onclick: () => act({ type: 'moveCue', index: i, dir: 1 }) }, '▼'), ' ',
      h('button', { class: 'small del', onclick: () => act({ type: 'removeCue', index: i }) }, '✕')),
  ));
  return h('div', {},
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: () => send({ type: 'cmd', cmd: 'cueGo' }) }, 'GO ▶'),
      h('button', { onclick: () => send({ type: 'cmd', cmd: 'cueStop' }) }, 'إيقاف ■'),
      h('span', { id: 'cueStatus', class: 'muted' }, live.cue.active ? `يعمل — المشهد رقم ${live.cue.index + 1}` : 'متوقف'),
      h('span', { style: 'flex:1' }),
      h('label', {}, 'الوحدة ', h('select', { onchange: (e) => act({ type: 'setCueUnit', value: e.target.value }) }, opts([['sec', 'ثواني'], ['beats', 'ضربات (مع الإيقاع)']], show.cueUnit))),
      h('button', { onclick: () => act({ type: 'addCue', place: show.storage.findIndex(Boolean) >= 0 ? show.storage.findIndex(Boolean) : 0 }) }, '+ إضافة خطوة'),
    ),
    h('p', { class: 'hint' }, 'كل خطوة تحمّل مشهدًا من البنك إلى الـ Deck غير الظاهر، ثم تنتقل إليه خلال "زمن الانتقال"، وتبقى عليه مدة "الثبات" ثم تنتقل للخطوة التالية. القائمة تتكرر تلقائيًا.'),
    h('table', {},
      h('thead', {}, h('tr', {}, ['#', 'المشهد', ...(show.cueUnit === 'beats' ? ['الانتقال (ضربات)', 'الثبات (ضربات)'] : ['الانتقال (ث)', 'الثبات (ث)']), ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'القائمة فارغة. احفظ مشاهد في البنك أولاً ثم أضف خطوات.'))),
    ),
  );
}

function renderSettings() {
  const wIn = h('input', { type: 'number', min: 1, max: 1024, value: show.matrix.w });
  const hIn = h('input', { type: 'number', min: 1, max: 1024, value: show.matrix.h });
  const dIn = h('input', { type: 'number', min: 1, max: 64, value: show.matrix.d || 1, title: 'العمق: عدد الشرايح (1 = شاشة عادية)' });
  const num = (label, val, attrs, onchange) => h('label', { class: 'param' }, h('span', {}, label), h('input', { type: 'number', value: val, ...attrs, onchange }));
  return h('div', { class: 'grid2' },
    h('fieldset', {}, h('legend', {}, 'المصفوفة'),
      h('div', { class: 'param' }, h('span', {}, 'العرض × الارتفاع × العمق'), wIn, '×', hIn, '×', dIn,
        h('button', { onclick: () => act({ type: 'setMatrix', w: +wIn.value, h: +hIn.value, d: +dIn.value }) }, 'تطبيق')),
      h('p', { class: 'hint' }, 'بعد تغيير الحجم استخدم "باتش تلقائي" من تبويب الباتش، أو عدّل الأجزاء يدويًا.'),
      h('p', { class: 'hint' }, 'العمق أكبر من 1 = مصفوفة 3D (مكعب LED): الشرايح بتتعامل في الباتش كأنها فوق بعض — الشريحة z بتبدأ من الصف z × الارتفاع. المؤثرات العادية بتتوزع على الشرايح حسب إعداد "العمق" في كل طبقة، ومؤثرات 3D بترسم الحجم كله.'),
      num('معدل الإطارات (FPS)', show.fps, { min: 1, max: 120 }, (e) => act({ type: 'setGlobal', key: 'fps', value: +e.target.value })),
    ),
    h('fieldset', {}, h('legend', {}, 'الخرج'),
      num('جاما (Gamma)', show.output.gamma, { min: 1, max: 3, step: 0.1 }, (e) => act({ type: 'setOutput', key: 'gamma', value: +e.target.value })),
      num('أولوية sACN', show.output.sacnPriority, { min: 0, max: 200 }, (e) => act({ type: 'setOutput', key: 'sacnPriority', value: +e.target.value })),
      h('p', { class: 'hint' }, 'جاما 2.2 تقريبًا تعطي ألوانًا أدق على أغلب شرائط LED. الإرسال يبدأ من زر "الإرسال" في الأعلى.'),
    ),
    h('fieldset', {}, h('legend', {}, 'ملف العرض'),
      h('div', { class: 'row' },
        h('a', { href: '/api/show' + (localStorage.getItem('am-token') && !ui.local ? `?token=${localStorage.getItem('am-token')}` : ''), download: 'show.json' }, h('button', {}, 'تصدير العرض')),
        h('button', { onclick: () => $('#fileImport').click() }, 'استيراد عرض'),
        h('button', { class: 'del', onclick: () => confirm('عرض جديد فارغ؟ سيُحذف العرض الحالي.') && act({ type: 'replaceShow', show: createShow() }) }, 'عرض جديد'),
      ),
      h('p', { class: 'hint' }, 'العرض يُحفظ تلقائيًا على الجهاز اللي شغال عليه المحرّك.'),
    ),
    renderSecurity(),
    renderRemote(),
    renderMidiSettings(),
    h('fieldset', {}, h('legend', {}, 'التحكم من كونسول إضاءة (Art-Net In)'),
      h('label', { class: 'param' }, h('span', {}, 'تفعيل'), h('input', { type: 'checkbox', checked: show.input.enabled, onchange: (e) => act({ type: 'setInput', key: 'enabled', value: e.target.checked }, true) })),
      num('Universe', show.input.universe, { min: 0, max: 32767 }, (e) => act({ type: 'setInput', key: 'universe', value: +e.target.value })),
      num('أول قناة', show.input.channel, { min: 1, max: 508 }, (e) => act({ type: 'setInput', key: 'channel', value: +e.target.value })),
      h('div', { class: 'param' }, h('span', {}, 'الحالة'), h('span', { id: 'inputStatus', class: 'muted' }, '—')),
      h('p', { class: 'hint' }, `القنوات بالترتيب من "أول قناة": ${INPUT_CHANNELS.map((c, i) => `${i + 1}) ${c}`).join(' · ')}`),
    ),
  );
}

// ---------- التشغيل لوحده: مع ويندوز، عند الفتح، الجدول، القفل ----------
let desk = null; // إعدادات نسخة سطح المكتب (لو شغالين جواها)
if (window.desktop && window.desktop.getStartup) window.desktop.getStartup().then((d) => { desk = d; if (ui.tab === 'auto') renderAll(); }).catch(() => {});

function placeOptions(cur) {
  return placeChoices(show.storage, cur);
}
const dayFmt = (d) => d.toLocaleString(getLang() === 'en' ? 'en-GB' : 'ar-EG', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
function describeEvent(e) {
  const name = tr(SCHED_ACTIONS.find(([k]) => k === e.action)?.[1] || '');
  if (e.action === 'zone') return `${name}: ${show.zones.find((z) => z.id === e.zone)?.name || '?'} ← ${show.storage[e.place]?.name || `${e.place + 1}`}`;
  return e.action === 'place' ? `${name}: ${show.storage[e.place]?.name || `${e.place + 1}`}` : name;
}

// ---------- كارت التشغيل المستقل (الوحدة 1: التصدير) ----------
const fmtDur = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
function renderCard() {
  const c = normCard(show.card), setC = (patch, rerender = true) => act({ type: 'setCard', card: { ...c, ...patch } }, rerender);
  const setItem = (i, patch, rerender = true) => setC({ items: c.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }, rerender);
  const plan = ui.cardPlan;
  if (!plan || plan.stale) setTimeout(() => send({ type: 'cmd', cmd: 'cardPlan' }), 0);
  const recs = (ui.rec && ui.rec.list) || [];
  if (!ui.rec) setTimeout(() => send({ type: 'cmd', cmd: 'recList' }), 0);
  const filled = show.storage.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  const rows = c.items.map((it, i) => h('tr', {},
    h('td', {}, `${i + 1}`),
    h('td', {}, h('select', { onchange: (e) => setItem(i, { type: e.target.value }) }, opts(CARD_ITEM_TYPES, it.type))),
    h('td', {}, it.type === 'scene' ? h('select', { onchange: (e) => setItem(i, { place: +e.target.value }) }, opts(placeOptions(it.place), it.place))
      : it.type === 'rec' ? h('select', { onchange: (e) => setItem(i, { rec: e.target.value }) }, opts([['', tr('اختار تسجيل')], ...recs.map((r) => [r.name, r.name])], it.rec))
        : h('span', { class: 'muted' }, tr(`${show.cues.length} خطوة`))),
    h('td', {}, it.type === 'scene' ? h('input', { type: 'number', min: 1, max: 21600, value: it.seconds, style: 'width:80px', onchange: (e) => setItem(i, { seconds: +e.target.value }) })
      : it.type === 'cues' ? h('label', {}, h('input', { type: 'number', min: 1, max: 100, value: it.cycles, style: 'width:60px', onchange: (e) => setItem(i, { cycles: +e.target.value }) }), ' ', tr('لفّة'))
        : h('span', { class: 'muted' }, '—')),
    h('td', {}, h('input', { type: 'number', min: 0, max: 1000, value: it.repeat, style: 'width:60px', title: tr('0 = بلا نهاية'), onchange: (e) => setItem(i, { repeat: +e.target.value }) })),
    h('td', {}, h('input', { type: 'text', value: it.name, placeholder: tr('الاسم (اختياري)'), style: 'width:140px', onchange: (e) => setItem(i, { name: e.target.value }) })),
    h('td', {},
      h('button', { class: 'small', disabled: i === 0, onclick: () => { const L = [...c.items]; [L[i - 1], L[i]] = [L[i], L[i - 1]]; setC({ items: L }); } }, '▲'), ' ',
      h('button', { class: 'small del', onclick: () => setC({ items: c.items.filter((_, j) => j !== i) }) }, '✕')),
  ));
  const prog = ui.cardProg, last = plan && plan.last;
  const ips = (plan && plan.ips) || [];
  const tk = (() => { try { return !ui.local && localStorage.getItem('am-token') ? `?token=${encodeURIComponent(localStorage.getItem('am-token'))}` : ''; } catch { return ''; } })();
  const destIn = h('input', { type: 'text', dir: 'ltr', placeholder: tr('مثلًا E:\\ أو /media/usb'), style: 'width:220px', value: ui.cardDest || '', oninput: (e) => { ui.cardDest = e.target.value; } });
  const doExport = (dest) => {
    if (dest && !confirm(tr(`هيتكتب فولدر ARABMATRIX على ${dest} (ولو موجود هيتمسح القديم). نكمّل؟`))) return;
    ui.cardProg = { done: 0, total: 1 };
    send({ type: 'cmd', cmd: 'cardExport', dest: dest || '' });
    renderAll();
  };
  return h('div', { class: 'grid2' },
    h('fieldset', { style: 'grid-column:1/-1' }, h('legend', {}, '💾 كارت التشغيل المستقل — العروض'),
      h('p', { class: 'hint' }, 'البرنامج بيحسب العروض دي فريم فريم ويحطها على كارت SD أو فلاشة. المشغّل المستقل (Raspberry Pi أو أي جهاز) بيشغّلها لوحده ويبعتها Art-Net للكونترولرات من غير كمبيوتر. المؤثرات اللي محتاجة صوت أو كاميرا أو فيديو مباشر مش بتتسجل.'),
      h('div', { class: 'row' },
        h('label', {}, 'اسم الكارت ', h('input', { type: 'text', value: c.name, style: 'width:180px', onchange: (e) => setC({ name: e.target.value }, false) })),
        h('span', { style: 'flex:1' }),
        h('button', { disabled: !filled.length, onclick: () => setC({ items: [...c.items, { type: 'scene', place: filled[0] ?? 0, seconds: 60, repeat: 1 }] }) }, '+ مشهد'),
        h('button', { disabled: !show.cues.length, onclick: () => setC({ items: [...c.items, { type: 'cues', cycles: 1, repeat: 1 }] }) }, '+ قائمة التشغيل'),
        h('button', { disabled: !recs.length, onclick: () => setC({ items: [...c.items, { type: 'rec', rec: recs[0]?.name || '', repeat: 1 }] }) }, '+ تسجيل'),
        h('button', { disabled: !filled.length, title: tr('كل المشاهد اللي في البنك، كل واحد دقيقة'), onclick: () => setC({ items: [...c.items, ...filled.map((p) => ({ type: 'scene', place: p, seconds: 60, repeat: 1 }))] }) }, '+ كل المشاهد'),
      ),
      c.items.length ? h('table', {},
        h('thead', {}, h('tr', {}, ['#', 'النوع', 'المحتوى', 'المدة (ث)', 'التكرار', 'الاسم', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows)) : h('p', { class: 'muted' }, 'أضف عروض للكارت.'),
      plan && plan.errors.length ? h('p', { class: 'script-error' }, plan.errors.join(' · ')) : null,
      plan && plan.items.length ? h('p', { class: 'muted' }, tr(`المدة الكلية لدورة واحدة: ${fmtDur(plan.items.reduce((a, x) => a + x.seconds, 0))}`)) : null,
    ),
    h('fieldset', {}, h('legend', {}, 'التشغيل على الكارت'),
      h('label', { class: 'param' }, h('span', {}, 'الترتيب'), h('select', { onchange: (e) => setC({ mode: e.target.value }) }, opts(CARD_MODES, c.mode))),
      c.mode === 'sequence' && h('label', { class: 'param' }, h('span', {}, 'يرجع للأول في الآخر'), h('input', { type: 'checkbox', checked: c.loop, onchange: (e) => setC({ loop: e.target.checked }) })),
      h('label', { class: 'param' }, h('span', {}, c.mode === 'single' ? 'العرض' : 'يبدأ من'), h('select', { onchange: (e) => setC({ startItem: +e.target.value }) }, opts(c.items.map((it, i) => [i, `${i + 1}. ${plan?.items[i]?.label || it.name || ''}`]), c.startItem))),
      h('label', { class: 'param' }, h('span', {}, 'يشتغل أول ما الجهاز يفتح'), h('input', { type: 'checkbox', checked: c.autostart, onchange: (e) => setC({ autostart: e.target.checked }) })),
      h('label', { class: 'param' }, h('span', {}, 'السطوع'), h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: c.brightness, onchange: (e) => setC({ brightness: +e.target.value }, false) }), h('output', {}, `${Math.round(c.brightness * 100)}%`)),
      h('label', { class: 'param' }, h('span', {}, 'جدول المواعيد'), h('input', { type: 'checkbox', checked: c.schedule, onchange: (e) => setC({ schedule: e.target.checked }) })),
      h('p', { class: 'hint' }, tr(`جدول المواعيد بيتنقل من تبويب "التشغيل لوحده" (${show.schedule.length} ميعاد): تشغيل مشهد = تشغيل العرض بتاعه لو موجود على الكارت، والإطفاء = إيقاف، ورجوع النور = يكمّل.`)),
    ),
    h('fieldset', {}, h('legend', {}, 'الكونترولرات والتحكم'),
      ips.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'IP في الباتش'), h('th', {}, 'IP على الكارت'))),
        h('tbody', {}, ips.map((ip) => h('tr', {}, h('td', { dir: 'ltr' }, ip || tr('(بث)')),
          h('td', {}, h('input', { type: 'text', dir: 'ltr', value: c.remap[ip] || '', placeholder: tr('زي ما هو'), style: 'width:140px', onchange: (e) => setC({ remap: { ...c.remap, [ip]: e.target.value.trim() } }, false) })))))) : null,
      plan && plan.serial ? h('p', { class: 'hint' }, 'الباتش فيه USB-DMX: المشغّل المستقل هيبعت على نفس اسم المنفذ، فلو مختلف على جهاز المشغّل غيّره من صفحة المشغّل.') : null,
      h('label', { class: 'param' }, h('span', {}, 'صفحة التحكم (منفذ)'), h('input', { type: 'number', min: 0, max: 65535, value: c.webPort, style: 'width:90px', onchange: (e) => setC({ webPort: +e.target.value }, false) })),
      h('label', { class: 'param' }, h('span', {}, 'رقم سري للصفحة'), h('input', { type: 'text', value: c.pin, placeholder: tr('من غير'), style: 'width:110px', onchange: (e) => setC({ pin: e.target.value }, false) })),
      h('label', { class: 'param' }, h('span', {}, 'منفذ OSC (0 = مقفول)'), h('input', { type: 'number', min: 0, max: 65535, value: c.oscPort, style: 'width:90px', onchange: (e) => setC({ oscPort: +e.target.value }, false) })),
      h('p', { class: 'hint' }, 'لو الكونترولرات على الموقع عناوينها غير اللي في الباتش، اكتب العنوان الجديد. صفحة التحكم في المشغّل: http://<IP المشغّل>:<المنفذ>'),
    ),
    h('fieldset', { style: 'grid-column:1/-1' }, h('legend', {}, 'التصدير'),
      prog ? h('div', { class: 'row' }, h('span', {}, 'جاري حساب العروض… '), h('progress', { id: 'cardProg', max: 1, value: prog.done / Math.max(1, prog.total), style: 'width:300px' }))
        : h('div', { class: 'row' },
          h('button', { class: 'primary', disabled: !c.items.length || (plan && plan.errors.length > 0), onclick: () => doExport('') }, '📦 تصدير (ملف zip)'),
          ui.local && window.desktop && window.desktop.pickFolder
            ? h('button', { disabled: !c.items.length, onclick: async () => { const d = await window.desktop.pickFolder(); if (d) doExport(d); } }, '💾 كتابة على الكارت مباشرة…')
            : ui.local ? [destIn, h('button', { disabled: !c.items.length, onclick: () => destIn.value.trim() && doExport(destIn.value.trim()) }, '💾 كتابة على الكارت')] : null),
      last && last.zip ? h('p', {}, h('a', { href: last.zip + tk, download: `${last.name}.zip` }, h('button', {}, tr(`⬇ تنزيل ${last.name}.zip (${fmtMB(last.zipSize)})`))),
        last.written ? h('span', { class: 'ok' }, tr(` ✔ اتكتب على: ${last.written}`)) : null) : null,
      h('p', { class: 'hint' }, 'لو نزّلت ملف zip: فكّه على أول الكارت أو الفلاشة (لازم فولدر ARABMATRIX يبقى على أول الكارت). على Raspberry Pi ممكن كمان تحط فولدر ARABMATRIX في قسم boot على نفس كارت النظام، وده بيتفتح عادي من ويندوز.'),
    ),
  );
}

// ---------- التسجيل والتشغيل المستقل ----------
const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fmtMB = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
function recStatusText() {
  const r = ui.rec;
  if (!r) return '…';
  if (r.recording) return tr(`⏺ بيسجّل ${r.recording.name} — ${fmtSecs(r.recording.secs)} · ${fmtMB(r.recording.bytes)} قبل الضغط`) + (r.recording.error ? ` · ${r.recording.error}` : '');
  if (r.playing) return tr(`▶ بيشغّل ${r.playing.name} — ${fmtSecs(r.playing.secs)}`) + (r.playing.loop ? ' 🔁' : '');
  return tr('مفيش تسجيل أو تشغيل دلوقتي');
}
function updateRecStatus() { const el = $('#recStatus'); if (el) el.textContent = recStatusText(); }
function renderRecordings() {
  if (!ui.rec) setTimeout(() => send({ type: 'cmd', cmd: 'recList' }), 0);
  const r = ui.rec || { list: [] }, busy = !!(r.recording || r.playing);
  const nameIn = h('input', { type: 'text', placeholder: 'اسم التسجيل (اختياري)', style: 'width:200px' });
  const tk = (() => { try { return !ui.local && localStorage.getItem('am-token') ? `?token=${encodeURIComponent(localStorage.getItem('am-token'))}` : ''; } catch { return ''; } })();
  return h('fieldset', { style: 'grid-column:1/-1' }, h('legend', {}, '⏺ تسجيل الخرج والتشغيل المستقل'),
    h('div', { class: 'row' },
      r.recording
        ? h('button', { class: 'toggle danger on', onclick: () => send({ type: 'cmd', cmd: 'recStop' }) }, '⏹ إيقاف التسجيل')
        : [nameIn, h('button', { class: 'toggle danger', disabled: busy, onclick: () => send({ type: 'cmd', cmd: 'recStart', name: nameIn.value.trim() }) }, '⏺ تسجيل')],
      r.playing && h('button', { onclick: () => send({ type: 'cmd', cmd: 'recPlayStop' }) }, '⏹ إيقاف التشغيل'),
      h('span', { id: 'recStatus', class: 'muted' }, recStatusText()),
    ),
    r.list.length ? h('table', {}, h('thead', {}, h('tr', {}, ['التسجيل', 'الحجم', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, r.list.map((x) => h('tr', { class: r.playing && r.playing.name === x.name ? 'current' : '' },
        h('td', { 'data-no-tr': '' }, x.name), h('td', {}, fmtMB(x.size)),
        h('td', {},
          h('button', { class: 'small', disabled: !!r.recording, onclick: () => send({ type: 'cmd', cmd: 'recPlay', name: x.name, loop: false }) }, '▶ تشغيل'), ' ',
          h('button', { class: 'small', disabled: !!r.recording, onclick: () => send({ type: 'cmd', cmd: 'recPlay', name: x.name, loop: true }) }, '🔁 متكرر'), ' ',
          h('a', { href: `/recordings/${encodeURIComponent(x.name)}${tk}`, download: x.name }, h('button', { class: 'small' }, '⬇ تنزيل')), ' ',
          h('button', { class: 'small del', disabled: busy && (r.playing?.name === x.name || r.recording?.name === x.name), onclick: () => confirm(tr('مسح التسجيل؟')) && send({ type: 'cmd', cmd: 'recDelete', name: x.name }) }, '✕')))))) : null,
    h('p', { class: 'hint' }, 'التسجيل بيحفظ قنوات DMX اللي خارجة بالظبط (كل المؤثرات والمشاهد والانتقالات). التشغيل بيبعتها زي ما هي بدل المؤثرات — لازم "الإرسال" يكون شغال. ',
      'ممكن كمان تشغّله من غير البرنامج خالص على أي جهاز عليه Node.js (زي Raspberry Pi): ', h('code', { dir: 'ltr', 'data-no-tr': '' }, 'node player.js show.amrec --loop')),
  );
}

function renderAuto() {
  const st = show.startup;
  const ne = nextEvent(show.schedule, new Date());
  const rows = show.schedule.map((e, i) => {
    const set = (key, value, rerender) => act({ type: 'setSched', index: i, key, value }, rerender);
    return h('tr', { class: e.on ? '' : 'off' },
      h('td', {}, h('input', { type: 'checkbox', checked: e.on, onchange: (ev) => set('on', ev.target.checked, true) })),
      h('td', { class: 'days' }, DAY_NAMES.map((d, k) => h('label', { class: 'day' + (e.days.includes(k) ? ' on' : '') },
        h('input', { type: 'checkbox', checked: e.days.includes(k), onchange: (ev) => set('days', ev.target.checked ? [...e.days, k] : e.days.filter((x) => x !== k), true) }), d))),
      h('td', {}, h('input', { type: 'time', value: e.time, onchange: (ev) => set('time', ev.target.value, true) })),
      h('td', {}, h('select', { onchange: (ev) => set('action', ev.target.value, true) }, opts(SCHED_ACTIONS, e.action)),
        e.action === 'zone' ? h('select', { onchange: (ev) => set('zone', ev.target.value, true) }, opts([['', tr('اختار المنطقة')], ...show.zones.map((z) => [z.id, z.name])], e.zone || '')) : null,
        e.action === 'place' || e.action === 'zone' ? h('select', { onchange: (ev) => set('place', +ev.target.value, true) }, opts(placeOptions(e.place), e.place)) : null),
      h('td', {}, e.action === 'place' ? h('input', { type: 'number', min: 0, max: 60, step: 0.5, value: e.fade, style: 'width:70px', onchange: (ev) => set('fade', +ev.target.value) }) : null),
      h('td', {}, h('button', { class: 'small del', onclick: () => act({ type: 'removeSched', index: i }) }, '✕')),
    );
  });
  const pin1 = h('input', { type: 'password', placeholder: 'رقم سري للقفل', autocomplete: 'new-password', inputmode: 'numeric' });
  const pin2 = h('input', { type: 'password', placeholder: 'اكتبه تاني', autocomplete: 'new-password', inputmode: 'numeric' });
  return h('div', { class: 'grid2' },
    h('fieldset', {}, h('legend', {}, 'أول ما البرنامج يفتح'),
      h('label', { class: 'param' }, h('span', {}, 'يشغّل'), h('select', { onchange: (e) => act({ type: 'setStartup', key: 'action', value: e.target.value }, true) }, opts(STARTUP_ACTIONS, st.action))),
      st.action === 'place' ? h('label', { class: 'param' }, h('span', {}, 'المشهد'), h('select', { onchange: (e) => act({ type: 'setStartup', key: 'place', value: +e.target.value }) }, opts(placeOptions(st.place), st.place))) : null,
      st.action === 'recording' ? h('label', { class: 'param' }, h('span', {}, 'التسجيل'), h('select', { onchange: (e) => act({ type: 'setStartup', key: 'rec', value: e.target.value }) },
        opts([['', tr('اختار تسجيل')], ...((ui.rec && ui.rec.list) || []).map((r) => [r.name, r.name])], st.rec || ''))) : null,
      h('label', { class: 'param' }, h('span', {}, 'يبدأ الإرسال لوحده'), h('input', { type: 'checkbox', checked: st.output, onchange: (e) => act({ type: 'setStartup', key: 'output', value: e.target.checked }) })),
      h('p', { class: 'hint' }, '"اللي المفروض شغال حسب الجدول": لو الكهربا قطعت ورجعت، البرنامج بيشوف آخر مواعيد في الجدول ويشغّل اللي المفروض يكون شغال دلوقتي.'),
    ),
    h('fieldset', {}, h('legend', {}, 'التشغيل مع ويندوز'),
      desk && desk.supported ? [
        h('label', { class: 'param' }, h('span', {}, 'يفتح لوحده مع ويندوز'), h('input', { type: 'checkbox', checked: desk.autostart, onchange: (e) => { desk.autostart = e.target.checked; window.desktop.setStartup({ autostart: e.target.checked }); } })),
        h('label', { class: 'param' }, h('span', {}, 'يفتح مصغّر'), h('input', { type: 'checkbox', checked: desk.minimized, onchange: (e) => { desk.minimized = e.target.checked; window.desktop.setStartup({ minimized: e.target.checked }); } })),
        h('p', { class: 'hint' }, 'مع "يبدأ الإرسال لوحده" والجدول، الشاشة بتشتغل لوحدها كل ما الكمبيوتر يفتح من غير ما حد يلمسه. فعّل كمان الدخول التلقائي لويندوز من غير كلمة سر.'),
      ] : h('p', { class: 'hint' }, 'الاختيار ده موجود في نسخة ويندوز المثبّتة أو المحمولة (ArabMatrix.exe)، مش في المتصفح.'),
    ),
    renderRecordings(),
    h('fieldset', { style: 'grid-column:1/-1' }, h('legend', {}, 'جدول المواعيد'),
      h('div', { class: 'row' },
        h('span', { class: 'muted' }, ne ? `الحدث الجاي: ${describeEvent(ne.e)} — ${dayFmt(ne.at)}` : 'مفيش مواعيد.'),
        h('span', { style: 'flex:1' }),
        h('button', { onclick: () => act({ type: 'addSched' }) }, '+ إضافة ميعاد'),
      ),
      rows.length ? h('table', { class: 'sched' }, h('thead', {}, h('tr', {}, ['', 'الأيام', 'الساعة', 'يعمل إيه', 'انتقال (ث)', ''].map((t) => h('th', {}, t)))), h('tbody', {}, rows)) : null,
      h('p', { class: 'hint' }, 'مثال: 6 المغرب تشغيل مشهد، 12 بالليل إطفاء كامل، 9 الصبح رجوع النور. الوقت من ساعة الكمبيوتر اللي شغال عليه البرنامج، والجدول بيشتغل حتى لو النافذة مقفولة أو مصغّرة.'),
    ),
    h('fieldset', { style: 'grid-column:1/-1' }, h('legend', {}, '🔒 وضع العرض فقط'),
      h('div', { class: 'param' }, h('span', {}, 'قفل التعديل'), pin1, pin2,
        h('button', { class: 'primary', onclick: () => {
          if (pin1.value.length < 4) return toast('الرقم السري لازم يكون 4 حروف أو أكتر');
          if (pin1.value !== pin2.value) return toast('الرقمين مش زي بعض');
          send({ type: 'cmd', cmd: 'lock', pin: pin1.value });
        } }, '🔒 قفل')),
      h('p', { class: 'hint' }, 'العرض والجدول بيفضلوا شغالين، بس محدش يقدر يغيّر حاجة (من الجهاز ده ولا من الموبايل) غير لما يكتب الرقم السري. احفظه كويس.'),
    ),
  );
}

function setLocked(on, silent) {
  ui.locked = on;
  document.body.classList.toggle('locked', on);
  let bar = $('#lockBar');
  if (on && !bar) {
    bar = h('div', { id: 'lockBar', class: 'lock-bar' },
      h('span', {}, '🔒 وضع العرض فقط — التعديل مقفول'),
      h('button', { onclick: () => { const pin = prompt('الرقم السري لفتح القفل:'); if (pin) send({ type: 'cmd', cmd: 'unlock', pin }); } }, 'فتح القفل'));
    document.body.append(bar);
  } else if (!on && bar) bar.remove();
  if (!silent) { toast(on ? 'اتقفل التعديل' : 'اتفتح القفل'); renderAll(); }
}

// كلمة السر بتتغير بس من الجهاز اللي شغال عليه البرنامج
function renderSecurity() {
  const on = !!(ui.auth && ui.auth.enabled);
  if (!ui.local) return h('fieldset', {}, h('legend', {}, '🔒 التحكم من الأجهزة التانية'), h('p', { class: 'hint' }, 'إعدادات كلمة السر متاحة بس من الجهاز اللي شغال عليه البرنامج.'));
  const p1 = h('input', { type: 'password', placeholder: 'كلمة السر الجديدة', autocomplete: 'new-password' });
  const p2 = h('input', { type: 'password', placeholder: 'اكتبها تاني', autocomplete: 'new-password' });
  return h('fieldset', {}, h('legend', {}, '🔒 التحكم من الأجهزة التانية'),
    h('div', { class: 'param' }, h('span', {}, 'الحالة'), h('strong', { class: on ? 'ok' : 'script-error' }, on ? 'محمي بكلمة سر' : 'مفتوح: أي حد على نفس الشبكة يقدر يتحكم')),
    h('div', { class: 'param' }, h('span', {}, on ? 'تغيير كلمة السر' : 'كلمة سر'), p1, p2,
      h('button', { class: 'primary', onclick: () => {
        if (p1.value.length < 4) return toast('كلمة السر لازم تكون 4 حروف أو أكتر');
        if (p1.value !== p2.value) return toast('الكلمتين مش زي بعض');
        send({ type: 'cmd', cmd: 'setPassword', password: p1.value });
        toast('تم حفظ كلمة السر. الأجهزة التانية هتحتاج تدخلها.');
      } }, 'حفظ')),
    on && h('button', { class: 'del', onclick: () => confirm('إلغاء كلمة السر؟ أي حد على الشبكة هيقدر يتحكم.') && send({ type: 'cmd', cmd: 'setPassword', password: '' }) }, 'إلغاء كلمة السر'),
    ui.lan && ui.lan.length ? h('p', { class: 'hint' }, 'صفحة التحكم من الموبايل (افتحها من أي موبايل على نفس الشبكة): ', h('span', { dir: 'ltr', 'data-no-tr': '' }, ui.lan.join('  ·  '))) : null,
    h('p', { class: 'hint' }, h('a', { href: '/m', target: '_blank' }, '📱 جرّب صفحة الموبايل هنا')),
    h('p', { class: 'hint' }, 'الجهاز ده نفسه مش بيحتاج كلمة سر. كلمة السر بتتخزن مشفّرة، وتغييرها بيخرّج كل الأجهزة التانية.'),
  );
}

function renderRemote() {
  setTimeout(() => send({ type: 'cmd', cmd: 'oscStatus' }), 300);
  const host = (ui.lan && ui.lan[0] ? ui.lan[0].replace(/\/m$/, '') : location.origin);
  return h('fieldset', { style: 'grid-column:1/-1' }, h('legend', {}, '📡 التحكم عن بعد (OSC و HTTP)'),
    h('div', { class: 'row' },
      h('label', {}, h('input', { type: 'checkbox', checked: show.remote.osc, onchange: (e) => act({ type: 'setRemote', key: 'osc', value: e.target.checked }, true) }), ' استقبال OSC'),
      h('label', {}, 'المنفذ (UDP) ', h('input', { type: 'number', min: 1, max: 65535, value: show.remote.oscPort, style: 'width:90px', onchange: (e) => act({ type: 'setRemote', key: 'oscPort', value: +e.target.value }, true) })),
      h('span', { id: 'oscStatus', class: 'muted' }, '…'),
    ),
    h('p', { class: 'hint' }, 'OSC من غير كلمة سر: شغّله بس على شبكة موثوقة. كل العناوين بتبدأ بـ /am/ — مثلًا /am/place 3 أو /am/master 0.5. ',
      'الـ HTTP API محمي بكلمة السر (للأجهزة التانية): ', h('span', { dir: 'ltr', 'data-no-tr': '' }, `${host}/api/do/place?value=3&fade=2`), ' · ',
      h('span', { dir: 'ltr', 'data-no-tr': '' }, `${host}/api/status`)),
    h('table', { class: 'remote-help' },
      h('thead', {}, h('tr', {}, h('th', {}, 'OSC: /am/… · HTTP: /api/do/…'), h('th', {}, ''))),
      h('tbody', {}, REMOTE_HELP.map(([a, d]) => h('tr', {}, h('td', { dir: 'ltr' }, h('code', { 'data-no-tr': '' }, a)), h('td', {}, d))))),
  );
}

const INPUT_CHANNELS = ['الماستر', 'الكروس فيدر', 'تشغيل مشهد (1..255)', 'إطفاء كامل (فوق 50%)', 'زمن الانتقال (0..10 ث)'];

function renderMidiSettings() {
  const st = midi.state;
  // أزرار المشاهد: الصفحة الأولى + أي مشهد مليان + اللي متربط فعلًا (مش 480 اختيار)
  const keep = new Set([...Array(PAGE_SIZE).keys(), ...show.storage.map((p, i) => (p ? i : -1)).filter((i) => i >= 0),
    ...show.midi.map((m) => /^place:(\d+)$/.exec(m.target)).filter(Boolean).map((x) => +x[1])]);
  const targets = midiTargets([...keep].sort((a, b) => a - b));
  const setList = (list) => act({ type: 'setMidi', midi: list });
  const rows = show.midi.map((m, i) => h('tr', {},
    h('td', {}, h('select', { onchange: (e) => setList(show.midi.map((x, j) => (j === i ? { ...x, target: e.target.value } : x))) }, opts(targets, m.target))),
    h('td', {}, describeMidi(m)),
    h('td', {},
      h('button', { class: 'small' + (st.learn === i ? ' primary' : ''), onclick: () => midi.learn(i) }, st.learn === i ? 'حرّك أي زر...' : 'تعلّم'), ' ',
      h('button', { class: 'small del', onclick: () => setList(show.midi.filter((_, j) => j !== i)) }, '✕')),
  ));
  return h('fieldset', { style: 'grid-column:1/-1' }, h('legend', {}, 'التحكم بـ MIDI'),
    h('div', { class: 'row' },
      st.access ? h('span', { class: 'muted' }, st.devices.length ? `الأجهزة: ${st.devices.join('، ')}` : 'لا يوجد جهاز MIDI متصل')
        : h('button', { onclick: () => midi.enable() }, 'تفعيل MIDI'),
      st.error && h('span', { class: 'script-error' }, st.error),
      h('span', { class: 'muted', id: 'midiActivity' }, st.activity ? `آخر إشارة: ${st.activity}` : ''),
      h('span', { style: 'flex:1' }),
      h('button', { onclick: () => { setList([...show.midi, { target: 'master', kind: 'cc', ch: 0, num: null }]); midi.enable(); midi.learn(show.midi.length - 1); } }, '+ إضافة تحكم'),
    ),
    h('p', { class: 'hint' }, 'اضغط "تعلّم" ثم حرّك الفيدر أو اضغط الزر في جهاز الـ MIDI ليتم ربطه. التحكم بالـ MIDI يعمل طالما هذه النافذة مفتوحة.'),
    h('table', {}, h('thead', {}, h('tr', {}, ['الوظيفة', 'التحكم', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 3, class: 'muted' }, 'لا يوجد ربط بعد.')))),
  );
}

$('#fileImport').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { act({ type: 'replaceShow', show: JSON.parse(await f.text()) }); }
  catch { alert('ملف غير صالح'); }
  e.target.value = '';
};

// ---------- الصوت والإيقاع ----------
const audio = createAudio({
  onFrame: (a) => {
    $('#audioMeter').style.width = `${Math.min(100, a.level * 250)}%`;
    send({ type: 'audio', audio: a });
  },
  onOnset: () => send({ type: 'cmd', cmd: 'onset' }),
});
$('#btnMic').onclick = async () => {
  try { $('#btnMic').classList.toggle('on', await audio.toggleMic()); }
  catch { toast('تعذّر فتح الميكروفون. لازم تفتح الواجهة من نفس الجهاز (localhost) أو عبر HTTPS وتسمح باستخدامه.'); }
};

// مؤشر الإيقاع: المحرّك يرسل الحالة 4 مرات/ث، والواجهة تكمل الحركة بين الرسائل
const beatView = { pos: 0, bpm: 120, at: performance.now() };
function onBeatLive(b) {
  if (!b) return;
  beatView.pos = b.pos; beatView.bpm = b.bpm; beatView.at = performance.now();
  if (document.activeElement !== $('#bpmInput')) $('#bpmInput').value = b.bpm.toFixed(1);
  $('#btnBeatAuto').classList.toggle('on', b.mode === 'auto');
  $('#btnBeatAuto').title = b.mode === 'auto' ? `كشف تلقائي من الصوت · الثقة ${Math.round(b.confidence * 100)}%` : 'يدوي (TAP أو رقم)';
}
const beatDots = [...document.querySelectorAll('#beatDots i')];
(function beatLoop() {
  requestAnimationFrame(beatLoop);
  const pos = beatView.pos + ((performance.now() - beatView.at) / 1000) * (beatView.bpm / 60);
  const n = Math.floor(pos) % 4, on = pos % 1 < 0.18;
  beatDots.forEach((d, i) => d.classList.toggle('on', i === n && on));
})();
const tap = () => {
  send({ type: 'cmd', cmd: 'tap' });
  $('#btnTap').classList.add('on'); setTimeout(() => $('#btnTap').classList.remove('on'), 90);
};
$('#btnTap').onclick = tap;
$('#bpmInput').onchange = (e) => send({ type: 'cmd', cmd: 'bpm', value: +e.target.value });
$('#btnBeatAuto').onclick = () => send({ type: 'cmd', cmd: 'beatMode', mode: $('#btnBeatAuto').classList.contains('on') ? 'manual' : 'auto' });
// اختصار لوحة المفاتيح: T = TAP (لو مش بتكتب في خانة)
window.addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 't' || e.key === 'T' || e.key === 'ف') { e.preventDefault(); tap(); }
});

// ---------- التايم لاين ----------
const timeline = createTimeline({
  h, opts, act, send, toast, uid, ui, audio,
  get show() { return show; },
  get midi() { return midi; },
  rerender: () => { if (ui.tab === 'timeline') scheduleRender(); },
});

// ---------- تبويب الباتش ----------
const patchUI = createPatchUI({
  h, opts, act, send, toast, uid, renderAll, ui,
  get show() { return show; },
  get live() { return live; },
});
patchUI.attachCanvas($('#cvOut'));

// ---------- الفيديو و MIDI ----------
const video = createVideoSource({
  getSize: () => show.matrix,
  sendBinary: (buf) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 4e6) ws.send(buf); },
  onChange: () => { updatePlayerRole(); if (ui.tab === 'layers') scheduleRender(); },
});

// فيديو المحرّك: لو مفيش مشغّل مخفي (نسخة سطح المكتب) الواجهة دي بتشغّله بنفسها
const sendBin = (buf) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 4e6) ws.send(buf); };
const enginePlayer = createEnginePlayer({
  getShow: () => show, getSize: () => show.matrix, sendBinary: sendBin,
  token: () => { try { return ui.local ? '' : localStorage.getItem('am-token') || ''; } catch { return ''; } },
});
let playerRole = null;
function setPlayers(n) { ui.players = n; playerRole = null; updatePlayerRole(); }
// الواجهة بتشغّل فيديو المحرّك بس لو مفيش مشغّل مخفي ومفيش مصدر يدوي شغال منها
function updatePlayerRole() {
  const mine = !ui.players && !video.active;
  if (mine === playerRole) return;
  playerRole = mine;
  if (!mine) enginePlayer.setEnabled(false);
  sendBin(new Uint8Array([mine ? 4 : 5]));
  if (mine) enginePlayer.setEnabled(true);
}

// رفع ملف فيديو للمحرّك
async function uploadMedia(f) {
  const t = (() => { try { return localStorage.getItem('am-token') || ''; } catch { return ''; } })();
  toast(tr('جاري رفع الفيديو…'));
  const r = await fetch(`/api/media?name=${encodeURIComponent(f.name)}${t && !ui.local ? `&token=${encodeURIComponent(t)}` : ''}`, { method: 'POST', body: f });
  if (!r.ok) throw new Error(r.status === 400 ? tr('نوع الملف مش مدعوم (mp4 / webm / mov / mkv)') : String(r.status));
  const j = await r.json();
  act({ type: 'setVideo', video: { file: j.name, on: true } });
}

function engineVideoBox() {
  const v = show.video, media = ui.media || [];
  const mb = (n) => `${(n / 1048576).toFixed(n > 1048576 * 10 ? 0 : 1)} MB`;
  return h('div', { class: 'param engine-video', style: 'grid-column:1/-1' },
    h('b', {}, '🎞 فيديو المحرّك'),
    h('select', { onchange: (e) => act({ type: 'setVideo', video: { file: e.target.value } }) },
      h('option', { value: '' }, '— من غير فيديو —'),
      media.map((m) => h('option', { value: m.name, selected: m.name === v.file }, m.name, ` (${mb(m.size)})`))),
    h('span', { class: 'filebtn' }, h('button', { onclick: (e) => e.currentTarget.nextSibling.click() }, '⬆ رفع فيديو'),
      h('input', { type: 'file', accept: 'video/*', hidden: true, onchange: (e) => { const f = e.target.files[0]; if (f) uploadMedia(f).catch((err) => toast(tr('تعذّر رفع الفيديو: ') + err.message)); } })),
    h('label', {}, h('input', { type: 'checkbox', checked: v.on, onchange: (e) => act({ type: 'setVideo', video: { on: e.target.checked } }) }), 'تشغيل'),
    h('label', {}, h('input', { type: 'checkbox', checked: v.loop, onchange: (e) => act({ type: 'setVideo', video: { loop: e.target.checked } }) }), 'تكرار'),
    h('label', {}, 'السرعة ', h('select', { onchange: (e) => act({ type: 'setVideo', video: { rate: +e.target.value } }) },
      opts([[0.25, '0.25×'], [0.5, '0.5×'], [1, '1×'], [1.5, '1.5×'], [2, '2×']], v.rate))),
    h('button', { class: 'small', disabled: !v.file, onclick: () => send({ type: 'cmd', cmd: 'videoRestart' }) }, '⏮ من الأول'),
    v.file && h('button', { class: 'small del', onclick: () => { if (confirm(tr('مسح الملف من المحرّك؟'))) send({ type: 'cmd', cmd: 'mediaDelete', name: v.file }); } }, 'مسح الملف'),
    h('span', { class: 'muted', style: 'flex-basis:100%' }, ui.players
      ? 'بيشتغل من المشغّل المخفي في البرنامج، حتى لو قفلت الواجهة. الكاميرا أو الملف اليدوي ليهم الأولوية لو اشتغلوا.'
      : 'مفيش مشغّل مخفي: الواجهة دي هي اللي بتشغّله دلوقتي. افتح صفحة /player على جهاز المحرّك أو استخدم نسخة سطح المكتب علشان يشتغل من غير واجهة.'));
}

const midi = createMidi({
  onTimecode: (seconds, rate) => timeline.onTimecode(seconds, rate),
  getMappings: () => show.midi,
  setMappings: (list) => act({ type: 'setMidi', midi: list }),
  onValue: (target, v) => {
    if (target === 'levelA' || target === 'levelB') act({ type: 'setDeckLevel', deck: target.slice(5), value: v });
    else act({ type: 'setGlobal', key: target, value: v });
  },
  onTrigger: (target) => {
    const fade = +$('#fadeTime').value;
    if (target === 'blackout' || target === 'freeze') act({ type: 'setGlobal', key: target, value: !show[target] });
    else if (target === 'autoFade') send({ type: 'cmd', cmd: 'autoFade', dur: fade });
    else if (target === 'cueGo' || target === 'cueStop') send({ type: 'cmd', cmd: target });
    else if (target.startsWith('place:')) send({ type: 'cmd', cmd: 'goPlace', place: +target.slice(6), dur: fade });
  },
  onChange: (light) => {
    const a = $('#midiActivity');
    if (light) { if (a) a.textContent = `آخر إشارة: ${midi.state.activity}`; return; }
    if (ui.tab === 'settings') scheduleRender();
  },
});

connect();
