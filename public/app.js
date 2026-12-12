// واجهة التحكم
import { EFFECTS, BLENDS } from './shared/effects.js';
import { applyAction, VALUE_ACTIONS, PLACES, uid, createShow } from './shared/state.js';
import { createVideoSource } from './video.js';
import { createMidi, midiTargets, describe as describeMidi } from './midi.js';

const $ = (s) => document.querySelector(s);
const ORDERS = ['RGB', 'RBG', 'GRB', 'GBR', 'BRG', 'BGR', 'RGBW', 'GRBW', 'W'];
const WIRINGS = [['rows-serp', 'صفوف متعرجة (Snake)'], ['rows', 'صفوف عادية'], ['cols-serp', 'أعمدة متعرجة'], ['cols', 'أعمدة عادية']];
const CORNERS = [['tl', 'أعلى يسار'], ['tr', 'أعلى يمين'], ['bl', 'أسفل يسار'], ['br', 'أسفل يمين']];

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
  ws.onclose = () => {
    $('#conn').textContent = 'غير متصل'; $('#conn').classList.add('off');
    setTimeout(connect, 1500);
  };
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') return drawFrames(ev.data);
    const m = JSON.parse(ev.data);
    if (m.type === 'state') {
      show = m.show; ui.local = m.local !== false; renderAll();
      if (show.midi.length) midi.enable();
    }
    else if (m.type === 'error') toast(m.message);
    else if (m.type === 'action') { show = applyAction(show, m.action); scheduleRender(); }
    else if (m.type === 'live') updateLive(m);
  };
}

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
  if (main && ui.tab === 'patch' && show) drawPatchOverlay(ctx, cell);
}

function drawPatchOverlay(ctx, cell) {
  const colors = ['#ffd000', '#00e5ff', '#ff4dd2', '#7dff4d', '#ff8a3d'];
  show.patch.segments.forEach((s, i) => {
    const c = colors[i % colors.length];
    ctx.strokeStyle = c; ctx.lineWidth = Math.max(2, cell * 0.25);
    ctx.strokeRect(s.x * cell, s.y * cell, s.w * cell, s.h * cell);
    const sx = s.corner === 'tr' || s.corner === 'br' ? s.x + s.w - 1 : s.x;
    const sy = s.corner === 'bl' || s.corner === 'br' ? s.y + s.h - 1 : s.y;
    ctx.fillStyle = c; ctx.beginPath();
    ctx.arc((sx + 0.5) * cell, (sy + 0.5) * cell, Math.max(3, cell * 0.4), 0, Math.PI * 2); ctx.fill();
    ctx.font = `${Math.max(11, cell)}px sans-serif`;
    ctx.fillText(`${s.name} U${s.universe}`, s.x * cell + 4, (s.y + s.h) * cell - 4);
  });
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
  $('#matrixInfo').textContent = `${show.matrix.w} × ${show.matrix.h} بكسل`;
  document.querySelectorAll('.deck').forEach((d) => d.classList.toggle('editing', d.dataset.deck === ui.deck));
}

function updateLive(m) {
  live = m;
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
  panel.replaceChildren(({ layers: renderLayers, storage: renderStorage, cues: renderCues, patch: renderPatch, settings: renderSettings })[ui.tab]());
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
    addSel,
    h('button', { onclick: () => act({ type: 'addLayer', deck, effect: addSel.value, id: uid() }) }, '+ إضافة طبقة'),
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
        h('select', { onchange: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'effect', value: e.target.value }, true) }, opts(fxOptions, l.effect)),
        h('label', {}, 'الدمج ', h('select', { onchange: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'blend', value: e.target.value }) }, opts(BLENDS, l.blend))),
        h('label', { class: 'param', style: 'min-width:200px' }, 'الشفافية',
          h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: l.opacity, oninput: (e) => act({ type: 'setLayer', deck, id: l.id, key: 'opacity', value: +e.target.value }) })),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'small', title: 'لأعلى', onclick: () => act({ type: 'moveLayer', deck, id: l.id, dir: 1 }) }, '▲'),
        h('button', { class: 'small', title: 'لأسفل', onclick: () => act({ type: 'moveLayer', deck, id: l.id, dir: -1 }) }, '▼'),
        h('button', { class: 'small del', title: 'حذف', onclick: () => act({ type: 'removeLayer', deck, id: l.id }) }, '✕'),
      ),
      h('div', { class: 'params' }, fx ? fx.params.map((d) => paramControl(deck, l, d)) : null),
    ));
  });
  return h('div', {},
    head,
    h('p', { class: 'hint' }, 'الطبقة الأعلى تُرسم فوق التي تحتها. استخدم "جمع" أو "الأفتح" لدمج مؤثرات خلفيتها سوداء (نص، نجوم، حلقات).'),
    list,
  );
}

function paramControl(deck, l, d) {
  const v = l.params[d.k];
  const set = (value) => act({ type: 'setParam', deck, id: l.id, key: d.k, value });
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
    case 'bool':
      return h('label', { class: 'param' }, h('span', {}, d.label), h('input', { type: 'checkbox', checked: !!v, onchange: (e) => set(e.target.checked) }));
    case 'text': {
      let timer;
      return h('label', { class: 'param', style: 'grid-column:1/-1' }, h('span', {}, d.label),
        h('textarea', { rows: 1, value: v, oninput: (e) => {
          set(e.target.value);
          clearTimeout(timer);
          timer = setTimeout(() => act({ type: 'setParam', deck, id: l.id, key: 'bitmap', value: rasterizeText(e.target.value) }), 120);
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
// النص يُرسم بنفس ارتفاع المصفوفة ليكون حادًا
const textHeight = () => Math.max(8, Math.min(128, show.matrix.h));
function rasterizeText(text) {
  const H = textHeight(), font = `bold ${Math.round(H * 0.82)}px "Segoe UI", Tahoma, "Noto Sans Arabic", sans-serif`;
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = font;
  const W = Math.max(1, Math.ceil(ctx.measureText(text || ' ').width) + 4);
  c.width = W; c.height = H;
  ctx = c.getContext('2d');
  ctx.font = font; ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  const rtl = /[֐-ࣿ]/.test(text);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  ctx.fillText(text || '', rtl ? W - 2 : 2, H / 2 + 1);
  const px = ctx.getImageData(0, 0, W, H).data;
  const a = new Uint8Array(W * H);
  for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3];
  return { w: W, h: H, data: toB64(a), src: text };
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

// أي طبقة نص بدون صورة مولّدة (أو نصها تغيّر) نولّد لها الصورة
function ensureBitmaps() {
  for (const deck of ['A', 'B']) for (const l of show.decks[deck].layers) {
    if (l.effect === 'text' && (!l.params.bitmap || l.params.bitmap.src !== l.params.text || l.params.bitmap.h !== textHeight())) {
      act({ type: 'setParam', deck, id: l.id, key: 'bitmap', value: rasterizeText(l.params.text) }, false);
    }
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
          act({ type: 'savePlace', deck: ui.deck, place: i, name: pl?.name });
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
      h('button', { onclick: () => act({ type: 'addCue', place: show.storage.findIndex(Boolean) >= 0 ? show.storage.findIndex(Boolean) : 0 }) }, '+ إضافة خطوة'),
    ),
    h('p', { class: 'hint' }, 'كل خطوة تحمّل مشهدًا من البنك إلى الـ Deck غير الظاهر، ثم تنتقل إليه خلال "زمن الانتقال"، وتبقى عليه مدة "الثبات" ثم تنتقل للخطوة التالية. القائمة تتكرر تلقائيًا.'),
    h('table', {},
      h('thead', {}, h('tr', {}, ['#', 'المشهد', 'الانتقال (ث)', 'الثبات (ث)', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'القائمة فارغة. احفظ مشاهد في البنك أولاً ثم أضف خطوات.'))),
    ),
  );
}

function renderPatch() {
  const seg = (s, key, type = 'number', extra = {}) => h('input', {
    type, value: s[key], ...extra,
    onchange: (e) => act({ type: 'setSegment', id: s.id, key, value: type === 'number' ? +e.target.value : e.target.value }, true),
  });
  const sel = (s, key, list) => h('select', { onchange: (e) => act({ type: 'setSegment', id: s.id, key, value: e.target.value }, true) }, opts(list, s[key]));
  const o = live.out || {};
  return h('div', {},
    h('div', { class: 'row' },
      h('button', { onclick: () => confirm('استبدال الباتش الحالي بباتش تلقائي يغطي المصفوفة كاملة؟') && act({ type: 'autoPatch', protocol: 'artnet', id: uid() }) }, 'باتش تلقائي Art-Net'),
      h('button', { onclick: () => confirm('استبدال الباتش الحالي بباتش تلقائي يغطي المصفوفة كاملة؟') && act({ type: 'autoPatch', protocol: 'sacn', id: uid() }) }, 'باتش تلقائي sACN'),
      h('button', { onclick: () => act({ type: 'addSegment', seg: { id: uid(), name: `خرج ${show.patch.segments.length + 1}`, w: show.matrix.w, h: show.matrix.h } }) }, '+ إضافة جزء'),
      h('span', { class: 'muted' }, `الإجمالي: ${o.pixels ?? 0} بكسل · ${o.universes ?? 0} يونيفرس · ${o.channels ?? 0} قناة`),
    ),
    h('p', { class: 'hint' },
      'كل "جزء" مستطيل من المصفوفة متوصّل بكنترولر واحد. البكسلات تُرقّم حسب التوصيل ونقطة البداية (الدائرة الملونة على الخرج الرئيسي). ',
      'لو البكسلات زادت عن سعة اليونيفرس تكمّل تلقائيًا في اليونيفرس التالي. ',
      'عنوان IP: 255.255.255.255 = بث لكل الشبكة (Art-Net). لـ sACN اتركه فارغًا للإرسال Multicast.'),
    h('div', { style: 'overflow-x:auto' }, h('table', {},
      h('thead', {}, h('tr', {}, ['الاسم', 'البروتوكول', 'IP', 'Universe', 'القناة', 'X', 'Y', 'العرض', 'الارتفاع', 'التوصيل', 'البداية', 'ترتيب الألوان', 'بكسل/يونيفرس', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, show.patch.segments.map((s) => h('tr', {},
        h('td', {}, seg(s, 'name', 'text', { style: 'width:90px' })),
        h('td', {}, sel(s, 'protocol', [['artnet', 'Art-Net'], ['sacn', 'sACN']])),
        h('td', {}, seg(s, 'ip', 'text', { style: 'width:130px', placeholder: 'Multicast' })),
        h('td', {}, seg(s, 'universe', 'number', { min: 0, max: 32767 })),
        h('td', {}, seg(s, 'channel', 'number', { min: 1, max: 512 })),
        h('td', {}, seg(s, 'x', 'number', { min: 0 })),
        h('td', {}, seg(s, 'y', 'number', { min: 0 })),
        h('td', {}, seg(s, 'w', 'number', { min: 1 })),
        h('td', {}, seg(s, 'h', 'number', { min: 1 })),
        h('td', {}, sel(s, 'wiring', WIRINGS)),
        h('td', {}, sel(s, 'corner', CORNERS)),
        h('td', {}, sel(s, 'order', ORDERS.map((x) => [x, x]))),
        h('td', {}, seg(s, 'ppu', 'number', { min: 1, max: 512 })),
        h('td', {}, h('button', { class: 'small del', onclick: () => act({ type: 'removeSegment', id: s.id }) }, '✕')),
      ))),
    )),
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
        h('a', { href: '/api/show', download: 'show.json' }, h('button', {}, 'تصدير العرض')),
        h('button', { onclick: () => $('#fileImport').click() }, 'استيراد عرض'),
        h('button', { class: 'del', onclick: () => confirm('عرض جديد فارغ؟ سيُحذف العرض الحالي.') && act({ type: 'replaceShow', show: createShow() }) }, 'عرض جديد'),
      ),
      h('p', { class: 'hint' }, 'العرض يُحفظ تلقائيًا على الجهاز اللي شغال عليه المحرّك.'),
    ),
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

// ---------- تحليل الصوت ----------
const mic = { on: false };
$('#btnMic').onclick = async () => {
  if (mic.on) {
    clearInterval(mic.timer); mic.stream.getTracks().forEach((t) => t.stop()); mic.ctx.close();
    mic.on = false; $('#btnMic').classList.remove('on'); $('#audioMeter').style.width = '0';
    send({ type: 'audio', audio: { level: 0, bass: 0, mid: 0, treble: 0, bands: [] } });
    return;
  }
  try {
    mic.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch {
    alert('تعذّر فتح الميكروفون. لازم تفتح الواجهة من نفس الجهاز (localhost) أو عبر HTTPS، وتسمح للمتصفح باستخدام الميكروفون.');
    return;
  }
  mic.ctx = new AudioContext();
  const src = mic.ctx.createMediaStreamSource(mic.stream);
  mic.an = mic.ctx.createAnalyser(); mic.an.fftSize = 2048; mic.an.smoothingTimeConstant = 0.55;
  src.connect(mic.an);
  mic.freq = new Uint8Array(mic.an.frequencyBinCount);
  mic.on = true; $('#btnMic').classList.add('on');
  mic.timer = setInterval(sendAudio, 33);
};

function sendAudio() {
  mic.an.getByteFrequencyData(mic.freq);
  const binHz = mic.ctx.sampleRate / mic.an.fftSize, F = mic.freq;
  const avg = (f1, f2) => {
    const a = Math.max(1, Math.floor(f1 / binHz)), b = Math.max(a, Math.min(F.length - 1, Math.ceil(f2 / binHz)));
    let s = 0; for (let i = a; i <= b; i++) s += F[i];
    return s / ((b - a + 1) * 255);
  };
  const bands = [];
  for (let i = 0; i < 16; i++) bands.push(avg(40 * Math.pow(400, i / 16), 40 * Math.pow(400, (i + 1) / 16)));
  const audio = { bass: avg(20, 150), mid: avg(150, 2000), treble: avg(2000, 10000), level: avg(20, 12000), bands };
  $('#audioMeter').style.width = `${Math.min(100, audio.level * 250)}%`;
  send({ type: 'audio', audio });
}

// ---------- الفيديو و MIDI ----------
const video = createVideoSource({
  getSize: () => show.matrix,
  sendBinary: (buf) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 4e6) ws.send(buf); },
  onChange: () => { if (ui.tab === 'layers') scheduleRender(); },
});

const midi = createMidi({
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
