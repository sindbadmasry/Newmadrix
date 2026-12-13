// واجهة التحكم
import { EFFECTS, BLENDS, BEAT_MODES, TRANSITIONS, SCRIPT_SAMPLE_EN } from './shared/effects.js';
import { applyAction, VALUE_ACTIONS, PLACES, uid, createShow, newLayer } from './shared/state.js';
import { createVideoSource } from './video.js';
import { createMidi, midiTargets, describe as describeMidi } from './midi.js';
import { createPatchUI } from './patch-ui.js';
import { createAudio } from './audio.js';
import { createTimeline } from './timeline.js';
import { tr, setLang, getLang, initialLang } from './i18n.js';
import { SCHED_ACTIONS, DAY_NAMES, STARTUP_ACTIONS, nextEvent } from './shared/schedule.js';
import { fontCss, areaRows, textKey, clockKey, clockWords, DIGITS, CLOCK_SYMBOLS } from './shared/textfx.js';

setLang(initialLang());

const $ = (s) => document.querySelector(s);

let show = null;
let ws = null;
const ui = { tab: 'layers', deck: 'A', dirty: false, local: true };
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
      if (m.auth) ui.auth = m.auth;
      setLocked(!!m.locked, true);
      if (m.lan) ui.lan = m.lan;
      renderAll();
      if (show.midi.length) midi.enable();
    }
    else if (m.type === 'error') toast(m.message);
    else if (m.type === 'action') { show = applyAction(show, m.action); scheduleRender(); }
    else if (m.type === 'live') updateLive(m);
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
  draw($('#cvOut'), bytes.subarray(0, n), w, hh, true);
  draw($('#cvA'), bytes.subarray(n, 2 * n), w, hh);
  draw($('#cvB'), bytes.subarray(2 * n, 3 * n), w, hh);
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
  if (document.activeElement !== $('#crossfader')) $('#crossfader').value = show.crossfader;
  const tr = show.transition || { type: 'fade', soft: 0.2 };
  if (!$('#trType').options.length) $('#trType').replaceChildren(...opts(TRANSITIONS, tr.type));
  $('#trType').value = tr.type;
  if (document.activeElement !== $('#trSoft')) $('#trSoft').value = tr.soft;
  $('#trSoftBox').hidden = tr.type === 'fade';
  $('#matrixInfo').textContent = `${show.matrix.w} × ${show.matrix.h} بكسل`;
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
$('#crossfader').oninput = (e) => act({ type: 'setGlobal', key: 'crossfader', value: +e.target.value });
$('#btnAutoFade').onclick = () => send({ type: 'cmd', cmd: 'autoFade', dur: +$('#fadeTime').value });
$('#trType').onchange = (e) => act({ type: 'setTransition', key: 'type', value: e.target.value }, true);
$('#trSoft').oninput = (e) => act({ type: 'setTransition', key: 'soft', value: +e.target.value });
$('#btnLang').onclick = () => { setLang(getLang() === 'en' ? 'ar' : 'en'); location.reload(); };
$('#btnCut').onclick = () => act({ type: 'setGlobal', key: 'crossfader', value: show.crossfader < 0.5 ? 1 : 0 });
document.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { ui.deck = b.dataset.edit; ui.tab = 'layers'; renderAll(); }));
document.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => {
  const from = b.dataset.copy;
  act({ type: 'copyDeck', from, to: from === 'A' ? 'B' : 'A' });
}));
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => { ui.tab = b.dataset.tab; renderAll(); }));

// ---------- اللوحات ----------
function renderAll() {
  if (!show) return;
  ui.dirty = false;
  updateTop();
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  const panel = $('#panel');
  panel.replaceChildren(({ layers: renderLayers, storage: renderStorage, cues: renderCues, timeline: timeline.render, patch: patchUI.render, auto: renderAuto, settings: renderSettings })[ui.tab]());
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
    ));
  });
  return h('div', {},
    head,
    h('p', { class: 'hint' }, 'الطبقة الأعلى تُرسم فوق التي تحتها. استخدم "جمع" أو "الأفتح" لدمج مؤثرات خلفيتها سوداء (نص، نجوم، حلقات). ',
      '"قناع": الطبقة نفسها مش بتظهر، لكن مكان النور فيها بيحدد فين الطبقات اللي تحتها تظهر (مثلاً نص فوق قوس قزح = نص ملوّن). "قناع معكوس" العكس.'),
    list,
  );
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
        h('span', { class: 'muted', style: 'flex-basis:100%' }, 'المصدر مشترك بين كل طبقات الفيديو، ويُشغَّل من هذه النافذة (لازم تفضل مفتوحة).'));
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

// تحويل النص إلى صورة بكسلات — يدعم العربية لأن المتصفح يتولى تشكيل الحروف
// الصورة بارتفاع المكان اللي النص هيظهر فيه علشان تبقى حادة
// فيها قناتين: الحروف نفسها، والإطار/الظل
const RTL = /[\u0590-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;
function areaHeight(p) { const [y0, y1] = areaRows(p.area, show.matrix.h); return Math.max(6, Math.min(160, y1 - y0)); }
const edgeRadius = (H) => Math.max(1, Math.round(H / 18));

// يحسب قناة الإطار/الظل من قناة الحروف
function edgePlane(fill, W, H, edge) {
  const out = new Uint8Array(W * H);
  if (edge === 'none') return null;
  const r = edgeRadius(H);
  if (edge === 'shadow') {
    for (let y = r; y < H; y++) for (let x = r; x < W; x++) out[y * W + x] = fill[(y - r) * W + x - r];
    return out;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 0;
    for (let dy = -r; dy <= r && m < 255; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= W || dx * dx + dy * dy > r * r + r) continue;
        const v = fill[yy * W + xx]; if (v > m) m = v;
      }
    }
    out[y * W + x] = m;
  }
  return out;
}

function canvasPlanes(c, W, H, edge) {
  const px = c.getContext('2d').getImageData(0, 0, W, H).data;
  const fill = new Uint8Array(W * H);
  for (let i = 0; i < fill.length; i++) fill[i] = px[i * 4 + 3];
  const e = edgePlane(fill, W, H, edge || 'none');
  if (!e) return fill;
  const both = new Uint8Array(W * H * 2); both.set(fill); both.set(e, W * H);
  return both;
}

function rasterizeText(p) {
  const H = areaHeight(p), edge = p.edge || 'none', pad = edge === 'none' ? 2 : edgeRadius(H) + 2;
  const lines = String(p.text ?? '').split('\n').slice(0, 4);
  while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
  const lh = H / lines.length, font = fontCss(p.font || 'cairo', Math.max(4, Math.round(lh * (p.size ?? 0.82))));
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = font;
  const widths = lines.map((l) => ctx.measureText(l || ' ').width);
  const W = Math.max(1, Math.ceil(Math.max(...widths)) + pad * 2);
  c.width = W; c.height = H;
  ctx = c.getContext('2d');
  ctx.font = font; ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  const info = lines.map((line, i) => {
    const rtl = RTL.test(line), lw = widths[i], x0 = (W - lw) / 2, x1 = x0 + lw;
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.fillText(line, rtl ? x1 : x0, lh * (i + 0.5) + 1);
    // عرض أول n حروف (لحركة "حرف حرف")
    const chars = Array.from(line), cuts = [0];
    for (let n = 1; n <= chars.length; n++) cuts.push(Math.ceil(ctx.measureText(chars.slice(0, n).join('')).width));
    return { rtl, x0: Math.floor(x0), x1: Math.ceil(x1), y0: Math.floor(lh * i), y1: Math.ceil(lh * (i + 1)), cuts };
  });
  return { v: 2, w: W, h: H, data: toB64(canvasPlanes(c, W, H, edge)), key: textKey(p, show.matrix.h), lines: info, rtl: info.some((l) => l.rtl) };
}

// أطلس الساعة: كل الأرقام والكلمات اللي ممكن تظهر، مرسومة جنب بعض
function rasterizeAtlas(p) {
  const H = areaHeight(p), edge = p.edge || 'none', pad = edge === 'none' ? 1 : edgeRadius(H) + 1;
  const lang = p.lang === 'en' ? 'en' : 'ar';
  const tokens = [...new Set([...(DIGITS[p.digits] || DIGITS.en), ...CLOCK_SYMBOLS, ...clockWords(p.mode, lang)])];
  const font = fontCss(p.font || 'cairo', Math.max(4, Math.round(H * (p.size ?? 0.82))));
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = font;
  const ws = tokens.map((t) => Math.ceil(ctx.measureText(t).width) + pad * 2);
  const space = Math.max(2, Math.round(ctx.measureText(' ').width));
  const W = Math.max(1, ws.reduce((a, b) => a + b, 0));
  c.width = W; c.height = H;
  ctx = c.getContext('2d');
  ctx.font = font; ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  let x = 0;
  const slots = tokens.map((t, i) => {
    const rtl = RTL.test(t);
    ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = 'center';
    ctx.fillText(t, x + ws[i] / 2, H / 2 + 1);
    const s = [x, ws[i]]; x += ws[i];
    return s;
  });
  // نقص كل رمز على حدود الحبر الفعلي (الخط بيسيب فراغ كبير حوالين الأرقام)
  // والأرقام كلها بنفس العرض علشان الساعة متتهزش لما الرقم يتغير
  const planes = canvasPlanes(c, W, H, edge), n = W * H, ink = (xx) => {
    for (let y = 0; y < H; y++) if (planes[y * W + xx] || (planes.length > n && planes[n + y * W + xx])) return true;
    return false;
  };
  const bounds = slots.map(([sx, sw]) => {
    let a = sx, b = sx + sw - 1;
    while (a < b && !ink(a)) a++;
    while (b > a && !ink(b)) b--;
    return [a, b - a + 1];
  });
  const digits = DIGITS[p.digits] || DIGITS.en;
  const dw = Math.max(...tokens.map((t, i) => (digits.includes(t) ? bounds[i][1] : 0)));
  const boxes = {};
  tokens.forEach((t, i) => {
    let [a, wd] = bounds[i];
    if (digits.includes(t) && wd < dw) { a = Math.max(slots[i][0], Math.round(a - (dw - wd) / 2)); wd = Math.min(dw, slots[i][0] + slots[i][1] - a); }
    boxes[t] = [a, wd];
  });
  const kern = Math.max(1, Math.round(H / 14));
  return { v: 2, w: W, h: H, data: toB64(planes), key: clockKey(p, show.matrix.h), boxes, space: space + kern, kern, rtl: lang === 'ar' };
}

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

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// أي طبقة نص أو ساعة صورتها قديمة (النص أو الخط أو الحجم اتغير) نرسمها تاني
// بنستنى الخط يتحمّل الأول علشان الرسم ميطلعش بخط الجهاز
const RASTER = {
  text: { param: 'bitmap', key: textKey, make: rasterizeText, sample: (p) => p.text || 'a' },
  clock: { param: 'atlas', key: clockKey, make: rasterizeAtlas, sample: () => 'ابت 123' },
};
const rasterBusy = new Set();
let rasterTimer;
function ensureBitmaps() {
  for (const deck of ['A', 'B']) for (const l of show.decks[deck].layers) {
    const R = RASTER[l.effect];
    if (!R) continue;
    const key = R.key(l.params, show.matrix.h), cur = l.params[R.param];
    if (cur && cur.key === key) continue;
    const job = `${l.id}|${key}`;
    if (rasterBusy.has(job)) continue;
    rasterBusy.add(job);
    const font = fontCss(l.params.font || 'cairo', 24);
    document.fonts.load(font, R.sample(l.params)).catch(() => {}).then(() => {
      rasterBusy.delete(job);
      const now = show.decks[deck].layers.find((x) => x.id === l.id);
      if (!now || now.effect !== l.effect || R.key(now.params, show.matrix.h) !== key) return; // اتغيرت تاني في الأثناء
      act({ type: 'setParam', deck, id: l.id, key: R.param, value: R.make(now.params) }, false);
    });
  }
}

function renderStorage() {
  const grid = h('div', { class: 'places' });
  for (let i = 0; i < PLACES; i++) {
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
        pl && h('button', { class: 'del', onclick: () => confirm('حذف المشهد؟') && act({ type: 'clearPlace', place: i }) }, '✕'),
      ),
    ));
  }
  return h('div', {},
    h('p', { class: 'hint' }, `زر "حفظ ${ui.deck}" يخزن كل طبقات Deck ${ui.deck} الحالية في الخانة. "← A" و"← B" يحمّلان المشهد في الـ Deck. حمّل المشهد في الـ Deck غير الظاهر ثم استخدم الانتقال التلقائي.`),
    grid,
  );
}

function renderCues() {
  const filled = show.storage.map((p, i) => [i, p ? `${i + 1}. ${p.name}` : `${i + 1}. (فارغ)`]);
  const rows = show.cues.map((c, i) => h('tr', { 'data-cue': i, class: live.cue.index === i ? 'current' : '' },
    h('td', {}, i + 1),
    h('td', {}, h('select', { onchange: (e) => act({ type: 'setCue', index: i, key: 'place', value: +e.target.value }) }, opts(filled, c.place))),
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
  const num = (label, val, attrs, onchange) => h('label', { class: 'param' }, h('span', {}, label), h('input', { type: 'number', value: val, ...attrs, onchange }));
  return h('div', { class: 'grid2' },
    h('fieldset', {}, h('legend', {}, 'المصفوفة'),
      h('div', { class: 'param' }, h('span', {}, 'العرض × الارتفاع'), wIn, '×', hIn,
        h('button', { onclick: () => act({ type: 'setMatrix', w: +wIn.value, h: +hIn.value }) }, 'تطبيق')),
      h('p', { class: 'hint' }, 'بعد تغيير الحجم استخدم "باتش تلقائي" من تبويب الباتش، أو عدّل الأجزاء يدويًا.'),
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

function placeOptions() {
  return show.storage.map((p, i) => [i, `${i + 1}. ${p ? p.name : tr('(فارغ)')}`]);
}
const dayFmt = (d) => d.toLocaleString(getLang() === 'en' ? 'en-GB' : 'ar-EG', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
function describeEvent(e) {
  const name = tr(SCHED_ACTIONS.find(([k]) => k === e.action)?.[1] || '');
  return e.action === 'place' ? `${name}: ${show.storage[e.place]?.name || `${e.place + 1}`}` : name;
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
        e.action === 'place' ? h('select', { onchange: (ev) => set('place', +ev.target.value, true) }, opts(placeOptions(), e.place)) : null),
      h('td', {}, e.action === 'place' ? h('input', { type: 'number', min: 0, max: 60, step: 0.5, value: e.fade, style: 'width:70px', onchange: (ev) => set('fade', +ev.target.value) }) : null),
      h('td', {}, h('button', { class: 'small del', onclick: () => act({ type: 'removeSched', index: i }) }, '✕')),
    );
  });
  const pin1 = h('input', { type: 'password', placeholder: 'رقم سري للقفل', autocomplete: 'new-password', inputmode: 'numeric' });
  const pin2 = h('input', { type: 'password', placeholder: 'اكتبه تاني', autocomplete: 'new-password', inputmode: 'numeric' });
  return h('div', { class: 'grid2' },
    h('fieldset', {}, h('legend', {}, 'أول ما البرنامج يفتح'),
      h('label', { class: 'param' }, h('span', {}, 'يشغّل'), h('select', { onchange: (e) => act({ type: 'setStartup', key: 'action', value: e.target.value }, true) }, opts(STARTUP_ACTIONS, st.action))),
      st.action === 'place' ? h('label', { class: 'param' }, h('span', {}, 'المشهد'), h('select', { onchange: (e) => act({ type: 'setStartup', key: 'place', value: +e.target.value }) }, opts(placeOptions(), st.place))) : null,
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
    ui.lan && ui.lan.length ? h('p', { class: 'hint' }, 'افتح البرنامج من موبايل أو جهاز تاني على نفس الشبكة: ', h('span', { dir: 'ltr', 'data-no-tr': '' }, ui.lan.join('  ·  '))) : null,
    h('p', { class: 'hint' }, 'الجهاز ده نفسه مش بيحتاج كلمة سر. كلمة السر بتتخزن مشفّرة، وتغييرها بيخرّج كل الأجهزة التانية.'),
  );
}

const INPUT_CHANNELS = ['الماستر', 'الكروس فيدر', 'تشغيل مشهد (1..48)', 'إطفاء كامل (فوق 50%)', 'زمن الانتقال (0..10 ث)'];

function renderMidiSettings() {
  const st = midi.state;
  const targets = midiTargets(PLACES);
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
  onChange: () => { if (ui.tab === 'layers') scheduleRender(); },
});

const midi = createMidi({
  onTimecode: (seconds, rate) => timeline.onTimecode(seconds, rate),
  getMappings: () => show.midi,
  setMappings: (list) => act({ type: 'setMidi', midi: list }),
  onValue: (target, v) => {
    act({ type: 'setGlobal', key: target, value: v });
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
