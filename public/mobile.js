// صفحة التحكم من الموبايل: المشاهد، الماستر، الإطفاء، قائمة التشغيل، ورسالة سريعة
import { applyAction, uid } from './shared/state.js';
import { tr, setLang, getLang, initialLang } from './i18n.js';
import { ensureRasters } from './raster.js';

setLang(initialLang());

const $ = (s) => document.querySelector(s);
let show = null, ws = null, locked = false;
let live = { cue: { active: false, index: -1 }, crossfader: 0 };
let fadeTime = 2, lastPlace = null;
const drafts = new Map(); // نص الرسالة اللي بيتكتب (علشان التحديثات متمسحوش)

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el[k] = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c);
  return el;
}

function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), 3000);
}
const send = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
function act(a, rerender = true) {
  show = applyAction(show, a);
  send({ type: 'action', action: a });
  if (rerender) render();
}
const vibrate = () => { try { navigator.vibrate && navigator.vibrate(15); } catch {} };

// ---------- الاتصال والدخول ----------
let loginBox = null, triedToken = false;
const token = () => { try { return localStorage.getItem('am-token') || ''; } catch { return ''; } };
function showLogin(msg) {
  if (!loginBox) {
    const pw = h('input', { type: 'password', placeholder: 'كلمة السر', autocomplete: 'current-password' });
    const go = () => pw.value && send({ type: 'login', password: pw.value });
    pw.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    loginBox = h('div', { class: 'login-overlay' }, h('div', { class: 'login-box' },
      h('h2', {}, '🔒 ArabMatrix'), h('p', {}, 'البرنامج محمي بكلمة سر. اكتبها علشان تتحكم من الجهاز ده.'),
      pw, h('button', { class: 'primary', onclick: go }, 'دخول'), h('p', { class: 'login-msg script-error' })));
    document.body.append(loginBox);
    setTimeout(() => pw.focus(), 50);
  }
  loginBox.querySelector('.login-msg').textContent = msg || '';
}

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { $('#conn').textContent = tr('متصل'); $('#conn').classList.remove('off'); };
  ws.onclose = (ev) => {
    if (ev.code === 4001) { try { localStorage.removeItem('am-token'); } catch {} }
    $('#conn').textContent = tr('غير متصل'); $('#conn').classList.add('off');
    setTimeout(connect, 1500);
  };
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') return drawPreview(ev.data);
    const m = JSON.parse(ev.data);
    switch (m.type) {
      case 'auth':
        if (!triedToken && token()) { triedToken = true; send({ type: 'login', token: token() }); } else showLogin('');
        break;
      case 'authFail':
        if (m.byToken) { try { localStorage.removeItem('am-token'); } catch {} showLogin(''); break; }
        showLogin(m.wait ? tr(`محاولات كتير غلط. استنى ${m.wait} ثانية وجرب تاني.`) : tr('كلمة السر غلط.'));
        break;
      case 'token': try { localStorage.setItem('am-token', m.token); } catch {} break;
      case 'state':
        if (loginBox) { loginBox.remove(); loginBox = null; }
        triedToken = false;
        show = m.show; locked = !!m.locked; render();
        break;
      case 'action': show = applyAction(show, m.action); scheduleRender(); break;
      case 'lockInfo': locked = m.locked; render(); toast(locked ? 'اتقفل التعديل' : 'اتفتح القفل'); break;
      case 'unlockFail': toast(m.wait ? tr(`محاولات كتير غلط. استنى ${m.wait} ثانية وجرب تاني.`) : tr('الرقم السري غلط.')); break;
      case 'error': toast(m.message); break;
      case 'live': {
        const was = JSON.stringify([live.cue, live.crossfader < 0.5]);
        live = m;
        if (was !== JSON.stringify([m.cue, m.crossfader < 0.5])) scheduleRender();
        break;
      }
    }
  };
}

// ---------- المعاينة ----------
let off = null;
function drawPreview(buf) {
  const dv = new DataView(buf), w = dv.getUint16(1, true), hh = dv.getUint16(3, true);
  const rgb = new Uint8Array(buf, 5, w * hh * 3);
  if (!off || off.w !== w || off.h !== hh) {
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    off = { c, ctx: c.getContext('2d'), img: new ImageData(w, hh), w, h: hh };
  }
  const d = off.img.data;
  for (let i = 0, j = 0; i < w * hh; i++, j += 3) { d[i * 4] = rgb[j]; d[i * 4 + 1] = rgb[j + 1]; d[i * 4 + 2] = rgb[j + 2]; d[i * 4 + 3] = 255; }
  off.ctx.putImageData(off.img, 0, 0);
  const cv = $('#cvOut'), dpr = window.devicePixelRatio || 1;
  const cell = Math.max(1, Math.floor((cv.clientWidth * dpr) / w));
  if (cv.width !== w * cell || cv.height !== hh * cell) { cv.width = w * cell; cv.height = hh * cell; }
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off.c, 0, 0, w * cell, hh * cell);
}

// ---------- الواجهة ----------
let renderPending = false;
function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => { renderPending = false; render(); });
}

const onAir = () => (live.crossfader < 0.5 ? 'A' : 'B');

function render() {
  if (!show) return;
  // متعيدش الرسم وانت بتكتب أو بتحرك الماستر
  const ae = document.activeElement;
  if (ae && ae.closest && ae.closest('#app') && (ae.tagName === 'TEXTAREA' || ae.type === 'range')) {
    const m = $('#mMaster'); if (m && ae !== m) m.value = show.master;
    return;
  }
  document.body.classList.toggle('locked', locked);
  const app = $('#app');
  const toggle = (label, on, cls, onclick) => h('button', { class: `big ${cls}${on ? ' on' : ''}`, onclick: () => { vibrate(); onclick(); } }, label);
  const masterOut = h('output', {}, `${Math.round(show.master * 100)}%`);

  const places = show.storage.map((p, i) => (p ? h('button', {
    class: lastPlace === i ? 'live' : '',
    onclick: () => { vibrate(); lastPlace = i; send({ type: 'cmd', cmd: 'goPlace', place: i, dur: fadeTime }); render(); },
  }, h('span', { class: 'n' }, String(i + 1)), h('span', { 'data-no-tr': '' }, p.name)) : null)).filter(Boolean);

  const deck = onAir();
  const texts = show.decks[deck].layers.filter((l) => l.effect === 'text');

  app.replaceChildren(...[
    locked ? h('div', { class: 'm-lock' }, h('span', {}, '🔒 وضع العرض فقط — التعديل مقفول'),
      h('button', { onclick: () => { const pin = prompt('الرقم السري لفتح القفل:'); if (pin) send({ type: 'cmd', cmd: 'unlock', pin }); } }, 'فتح القفل')) : null,

    h('section', { class: 'm-sec' },
      h('div', { class: 'm-row' },
        toggle(show.blackout ? '💡 رجوع النور' : '⏻ إطفاء كامل', show.blackout, 'danger', () => act({ type: 'setGlobal', key: 'blackout', value: !show.blackout })),
        toggle(show.output.enabled ? 'الإرسال: شغال' : 'الإرسال: متوقف', show.output.enabled, 'ok', () => act({ type: 'setOutput', key: 'enabled', value: !show.output.enabled })),
        toggle('❄ تجميد', show.freeze, '', () => act({ type: 'setGlobal', key: 'freeze', value: !show.freeze })),
      ),
      h('label', { class: 'm-master' }, h('span', {}, 'الماستر'),
        h('input', { id: 'mMaster', type: 'range', min: 0, max: 1, step: 0.01, value: show.master, oninput: (e) => {
          masterOut.textContent = `${Math.round(e.target.value * 100)}%`;
          act({ type: 'setGlobal', key: 'master', value: +e.target.value }, false);
        } }), masterOut),
      ...['A', 'B'].map((d) => {
        const out = h('output', {}, `${Math.round((show.decks[d].level ?? 1) * 100)}%`);
        return h('label', { class: 'm-master' }, h('span', {}, `Deck ${d}`),
          h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: show.decks[d].level ?? 1, oninput: (e) => {
            out.textContent = `${Math.round(e.target.value * 100)}%`;
            act({ type: 'setDeckLevel', deck: d, value: +e.target.value }, false);
          } }), out);
      }),
    ),

    h('section', { class: 'm-sec' },
      h('h3', {}, '🎬 المشاهد'),
      h('div', { class: 'm-chips' }, h('span', {}, 'زمن الانتقال:'),
        [0, 1, 2, 5].map((t) => h('button', { class: fadeTime === t ? 'on' : '', onclick: () => { fadeTime = t; render(); } }, tr(`${t} ث`)))),
      places.length ? h('div', { class: 'm-scenes' }, places)
        : h('p', { class: 'hint' }, 'مفيش مشاهد محفوظة. احفظ مشاهد في "بنك المشاهد" من الواجهة الكاملة.'),
    ),

    show.zones.some((z) => z.on) ? h('section', { class: 'm-sec' },
      h('h3', {}, '🔲 المناطق'),
      show.zones.filter((z) => z.on).map((z) => h('label', { class: 'm-zone' }, h('span', { 'data-no-tr': '' }, z.name),
        h('select', { onchange: (e) => { vibrate(); act({ type: 'setZone', id: z.id, key: 'place', value: +e.target.value }); } },
          [[-1, tr('(بدون — من الخرج الرئيسي)')], ...show.storage.map((p, i) => (p ? [i, `${i + 1}. ${p.name}`] : null)).filter(Boolean)]
            .map(([v, t]) => h('option', { value: v, selected: v === z.place ? true : null, 'data-no-tr': '' }, t))))),
    ) : null,

    show.cues.length ? h('section', { class: 'm-sec' },
      h('h3', {}, '▶ قائمة التشغيل'),
      h('div', { class: 'm-row' },
        h('button', { class: 'big ok' + (live.cue.active ? ' on' : ''), onclick: () => { vibrate(); send({ type: 'cmd', cmd: 'cueGo' }); } }, live.cue.active ? '⏭ التالي' : '▶ تشغيل'),
        h('button', { class: 'big', onclick: () => { vibrate(); send({ type: 'cmd', cmd: 'cueStop' }); } }, '■ إيقاف'),
      ),
      h('div', { class: 'm-status' }, live.cue.active ? `يعمل — المشهد رقم ${live.cue.index + 1}` : 'متوقف'),
    ) : null,

    h('section', { class: 'm-sec' },
      h('h3', {}, '💬 رسالة سريعة'),
      texts.length ? texts.map((l, i) => {
        const key = `${deck}|${l.id}`;
        const ta = h('textarea', { dir: 'auto', value: drafts.has(key) ? drafts.get(key) : l.params.text, oninput: (e) => drafts.set(key, e.target.value) });
        return h('div', { class: 'm-msg' }, texts.length > 1 ? h('div', { class: 'm-status' }, tr(`نص ${i + 1}`)) : null, ta,
          h('div', { class: 'm-row', style: 'margin-top:8px' },
            h('button', { class: 'big on', onclick: () => {
              vibrate(); drafts.delete(key);
              act({ type: 'setParam', deck, id: l.id, key: 'text', value: ta.value }, false);
              ensureRasters(() => show, (a) => act(a, false));
              toast('اتعرضت الرسالة'); ta.blur(); render();
            } }, '✓ اعرض على الشاشة')));
      }) : [
        h('p', { class: 'hint' }, 'المشهد اللي ظاهر دلوقتي مفيهوش نص. اكتب رسالة وهتتضاف فوقه كشريط متحرك.'),
        (() => {
          const ta = h('textarea', { dir: 'auto', placeholder: 'اكتب الرسالة هنا', value: drafts.get('new') || '', oninput: (e) => drafts.set('new', e.target.value) });
          return h('div', { class: 'm-msg' }, ta, h('div', { class: 'm-row', style: 'margin-top:8px' },
            h('button', { class: 'big on', onclick: () => {
              if (!ta.value.trim()) return toast('اكتب الرسالة الأول');
              vibrate(); drafts.delete('new');
              const id = uid();
              act({ type: 'addLayer', deck, effect: 'text', id }, false);
              act({ type: 'setParam', deck, id, key: 'text', value: ta.value }, false);
              act({ type: 'setLayer', deck, id, key: 'blend', value: 'max' }, false);
              ensureRasters(() => show, (a) => act(a, false));
              toast('اتعرضت الرسالة'); ta.blur(); render();
            } }, '+ اعرض فوق المشهد')));
        })(),
      ],
    ),

    h('p', { class: 'm-foot' }, h('a', { href: '/' }, 'الواجهة الكاملة ←')),
  ].filter(Boolean));
}

$('#btnLang').onclick = () => { setLang(getLang() === 'en' ? 'ar' : 'en'); location.reload(); };
connect();
