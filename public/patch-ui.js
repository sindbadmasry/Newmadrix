// تبويب الباتش: الأجزاء، الرسم بالماوس، أنماط الاختبار، البحث عن الكنترولرات، مراقبة DMX
import { segmentCoords, segmentBounds, parsePointsCsv } from './shared/geometry.js';
import { hsv } from './shared/effects.js';
import { tr } from './i18n.js';

import { FIXTURES, normLayout } from './shared/fixtures.js';
const WIRINGS = [['rows-serp', 'صفوف متعرجة (Snake)'], ['rows', 'صفوف عادية'], ['cols-serp', 'أعمدة متعرجة'], ['cols', 'أعمدة عادية']];
const CORNERS = [['tl', 'أعلى يسار'], ['tr', 'أعلى يمين'], ['bl', 'أسفل يسار'], ['br', 'أسفل يمين']];
const TESTS = [
  ['off', 'إيقاف (العرض العادي)'],
  ['walk', 'نقطة متحركة بترتيب التوصيل'],
  ['segments', 'تمييز الأجزاء ونقطة البداية'],
  ['universes', 'لون مختلف لكل Universe'],
  ['white', 'أبيض كامل'], ['red', 'أحمر'], ['green', 'أخضر'], ['blue', 'أزرق'],
];
const PROTOCOLS = [['artnet', 'Art-Net'], ['sacn', 'sACN'], ['ddp', 'DDP (WLED)'], ['usbdmx', 'USB-DMX (Enttec Pro)'], ['opendmx', 'Open DMX (FTDI)']];
const SERIAL = (p) => p === 'usbdmx' || p === 'opendmx';
const GOLDEN = 0.618034;
const segColor = (i) => {
  const [r, g, b] = hsv(i * GOLDEN, 0.85, 1);
  return `rgb(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0})`;
};

export function createPatchUI(app) {
  const { h, opts } = app;
  const st = {
    sel: null, draw: null, drag: null,
    nodes: null, searching: false,
    dmxIndex: 0, dmxList: [], cells: null, dmxSelect: null,
    serial: null, serialAsked: 0,
  };
  const segs = () => app.show.patch.segments;
  const findSeg = (id) => segs().find((s) => s.id === id);
  const setSeg = (id, key, value, rerender) => app.act({ type: 'setSegment', id, key, value }, rerender);

  // ---------- مراقبة DMX: نطلب القيم كل 300 مللي ثانية والتبويب مفتوح ----------
  setInterval(() => {
    if (app.ui.tab === 'patch' && st.cells) app.send({ type: 'cmd', cmd: 'dmx', index: st.dmxIndex });
  }, 300);

  function onMessage(m) {
    if (m.type === 'serialPorts') {
      st.serial = m;
      if (app.ui.tab === 'patch') app.renderAll();
      return true;
    }
    if (m.type === 'discovered') {
      st.nodes = m.nodes; st.searching = false;
      if (app.ui.tab === 'patch') app.renderAll();
      return true;
    }
    if (m.type === 'dmx') {
      if (!st.cells) return true;
      if (st.dmxSelect && st.dmxList.join() !== m.list.join()) {
        st.dmxList = m.list;
        st.dmxSelect.replaceChildren(...opts(m.list.map((t, i) => [i, t]), m.index));
      }
      const bin = atob(m.data || '');
      for (let i = 0; i < 512; i++) {
        const v = i < bin.length ? bin.charCodeAt(i) : 0;
        const c = st.cells[i];
        if (c.v === v) continue;
        c.v = v;
        c.el.textContent = v;
        c.el.style.background = v ? `rgba(62,166,255,${0.15 + (v / 255) * 0.85})` : '';
      }
      return true;
    }
    return false;
  }

  // ---------- الرسم فوق الخرج الرئيسي ----------
  function overlay(ctx, cell) {
    segs().forEach((s, i) => {
      const color = segColor(i), sel = s.id === st.sel || s.id === st.draw;
      const b = segmentBounds(s);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(sel ? 3 : 2, cell * (sel ? 0.35 : 0.2));
      ctx.setLineDash(Array.isArray(s.points) ? [cell * 0.6, cell * 0.4] : []);
      ctx.strokeRect(b.x * cell, b.y * cell, b.w * cell, b.h * cell);
      ctx.setLineDash([]);

      // مسار التوصيل
      const pts = segmentCoords(s);
      if (pts.length > 1 && pts.length <= 8000) {
        ctx.globalAlpha = 0.55; ctx.lineWidth = Math.max(1, cell * 0.08);
        ctx.beginPath();
        pts.forEach(([x, y], k) => (k ? ctx.lineTo : ctx.moveTo).call(ctx, (x + 0.5) * cell, (y + 0.5) * cell));
        ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (pts.length) {
        const [sx, sy] = pts[0];
        ctx.fillStyle = color; ctx.beginPath();
        ctx.arc((sx + 0.5) * cell, (sy + 0.5) * cell, Math.max(3, cell * 0.38), 0, Math.PI * 2); ctx.fill();
      }
      if (s.id === st.draw && cell >= 14) {
        ctx.fillStyle = '#fff'; ctx.font = `${Math.max(9, cell * 0.45)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        pts.forEach(([x, y], k) => ctx.fillText(k + 1, (x + 0.5) * cell, (y + 0.5) * cell));
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      }
      ctx.fillStyle = color;
      ctx.font = `bold ${Math.max(11, cell * 0.8)}px sans-serif`;
      ctx.fillText(`${s.name} · U${s.universe}`, b.x * cell + 4, b.y * cell - 4 > 10 ? b.y * cell - 4 : (b.y + b.h) * cell - 4);
      if (sel && !Array.isArray(s.points)) { // مقبض تغيير الحجم
        ctx.fillStyle = '#fff';
        const hs = Math.max(6, cell * 0.5);
        ctx.fillRect((b.x + b.w) * cell - hs, (b.y + b.h) * cell - hs, hs, hs);
      }
    });
  }

  // ---------- السحب بالماوس ----------
  function attachCanvas(cv) {
    const toCell = (e) => {
      const r = cv.getBoundingClientRect(), { w, h } = app.show.matrix;
      return [Math.floor(((e.clientX - r.left) / r.width) * w), Math.floor(((e.clientY - r.top) / r.height) * h)];
    };
    const hit = (cx, cy) => {
      const list = segs();
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i], b = segmentBounds(s);
        if (cx >= b.x && cy >= b.y && cx < b.x + b.w && cy < b.y + b.h) {
          const corner = !Array.isArray(s.points) && cx === b.x + b.w - 1 && cy === b.y + b.h - 1;
          return { s, mode: corner ? 'resize' : 'move' };
        }
      }
      return null;
    };
    const addPoint = (cx, cy) => {
      const s = findSeg(st.draw);
      if (!s) { st.draw = null; return; }
      const { w, h } = app.show.matrix;
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) return;
      const px = cx - s.x, py = cy - s.y;
      if (px < 0 || py < 0) return;
      if (s.points.some(([x, y]) => x === px && y === py)) return; // كل بكسل مرة واحدة
      setSeg(s.id, 'points', [...s.points, [px, py]], false);
    };

    cv.addEventListener('mousedown', (e) => {
      if (app.ui.tab !== 'patch' || !app.show) return;
      e.preventDefault();
      const [cx, cy] = toCell(e);
      if (st.draw) { addPoint(cx, cy); st.drag = { mode: 'draw' }; return; }
      const t = hit(cx, cy);
      st.sel = t ? t.s.id : null;
      if (t) {
        const s = t.s;
        st.drag = { mode: t.mode, id: s.id, cx, cy, x: s.x, y: s.y, w: s.w, h: s.h, moved: false };
      } else app.renderAll();
    });
    window.addEventListener('mousemove', (e) => {
      if (app.ui.tab !== 'patch' || !app.show) return;
      const [cx, cy] = toCell(e);
      const d = st.drag;
      if (!d) {
        if (e.target === cv) {
          const t = st.draw ? null : hit(cx, cy);
          cv.style.cursor = st.draw ? 'crosshair' : t ? (t.mode === 'resize' ? 'nwse-resize' : 'move') : 'default';
        }
        return;
      }
      if (d.mode === 'draw') { addPoint(cx, cy); return; }
      const s = findSeg(d.id);
      if (!s) return;
      if (d.mode === 'move') {
        const nx = Math.max(0, d.x + cx - d.cx), ny = Math.max(0, d.y + cy - d.cy);
        if (nx !== s.x) { setSeg(s.id, 'x', nx, false); d.moved = true; }
        if (ny !== s.y) { setSeg(s.id, 'y', ny, false); d.moved = true; }
      } else {
        const nw = Math.max(1, d.w + cx - d.cx), nh = Math.max(1, d.h + cy - d.cy);
        if (nw !== s.w) { setSeg(s.id, 'w', nw, false); d.moved = true; }
        if (nh !== s.h) { setSeg(s.id, 'h', nh, false); d.moved = true; }
      }
    });
    window.addEventListener('mouseup', () => {
      if (!st.drag) return;
      st.drag = null;
      app.renderAll();
    });
  }

  // ---------- التبويب ----------
  function render() {
    const show = app.show, live = app.live, o = live.out || {};
    const test = (live.test && live.test.mode) || 'off';
    const num = (s, key, attrs = {}) => h('input', { type: 'number', value: s[key], ...attrs, onchange: (e) => setSeg(s.id, key, +e.target.value, true) });
    const txt = (s, key, attrs = {}) => h('input', { type: 'text', value: s[key], ...attrs, onchange: (e) => setSeg(s.id, key, e.target.value.trim(), true) });
    // ترتيب القنوات: جهاز من المكتبة أو ترتيب حر
    const layoutSel = (s) => {
      const cur = s.order || 'RGB', known = FIXTURES.some(([k]) => k === cur);
      return h('select', { class: 'layout-sel', title: tr('ترتيب القنوات') + ': ' + cur, onchange: (e) => {
        let v = e.target.value;
        if (v === '*') {
          const r = prompt(tr('ترتيب القنوات (حرف لكل قناة):\nR G B أحمر/أخضر/أزرق · W أبيض · A كهرماني · U بنفسجي UV · C M Y · D ديمر · S ستروب مفتوح · F ثابت 255 · 0 ثابت صفر\nمثال: DRGBWS00'), cur);
          if (r == null) return app.renderAll();
          v = normLayout(r);
        }
        setSeg(s.id, 'order', v, true);
      } },
      FIXTURES.map(([k, name]) => h('option', { value: k, selected: k === cur }, `${k} — `, name)),
      !known && h('option', { value: cur, selected: true }, cur),
      h('option', { value: '*' }, 'ترتيب حر…'));
    };
    const sel = (s, key, list) => h('select', { onchange: (e) => setSeg(s.id, key, e.target.value, true) }, opts(list, s[key]));
    const confirmReplace = () => confirm('استبدال الباتش الحالي بباتش تلقائي يغطي المصفوفة كاملة؟');

    const csvInput = (s) => h('input', { type: 'file', accept: '.csv,.txt', hidden: true, onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const pts = parsePointsCsv(await f.text());
      if (!pts.length) return app.toast('الملف لا يحتوي على نقاط بصيغة x,y');
      setSeg(s.id, 'points', pts, true);
      app.toast(`تم استيراد ${pts.length} بكسل`);
    } });

    const rows = segs().map((s, i) => {
      const free = Array.isArray(s.points);
      const csv = free ? csvInput(s) : null;
      return h('tr', { class: s.id === st.sel || s.id === st.draw ? 'current' : '', onclick: (e) => { if (e.target.tagName === 'TD') { st.sel = s.id; app.renderAll(); } } },
        h('td', {}, h('span', { class: 'swatch', style: `background:${segColor(i)}` }), txt(s, 'name', { style: 'width:80px' })),
        h('td', {}, h('select', { onchange: (e) => {
          const v = e.target.value;
          if (SERIAL(v) && !/^(COM\d|\/dev\/)/i.test(s.ip || '')) setSeg(s.id, 'ip', '', false);
          if (v === 'sacn' && s.ip === '255.255.255.255') setSeg(s.id, 'ip', '', false);
          setSeg(s.id, 'protocol', v, true);
        } }, opts(PROTOCOLS, s.protocol))),
        h('td', {}, SERIAL(s.protocol)
          ? txt(s, 'ip', { style: 'width:130px', placeholder: 'COM3', dir: 'ltr', list: 'serial-ports', title: 'منفذ جهاز USB-DMX' })
          : txt(s, 'ip', { style: 'width:130px', placeholder: s.protocol === 'ddp' ? 'IP الكنترولر' : 'Multicast', dir: 'ltr' })),
        h('td', {}, s.protocol === 'ddp' || SERIAL(s.protocol)
          ? h('span', { class: 'muted', title: s.protocol === 'ddp' ? 'DDP مش بيستخدم Universes' : 'جهاز USB-DMX أو Open DMX بيطلع Universe واحد' }, '—')
          : num(s, 'universe', { min: 0, max: 32767 })),
        h('td', {}, s.protocol === 'ddp'
          ? num(s, 'channel', { min: 1, title: 'رقم أول بكسل على الكنترولر' })
          : num(s, 'channel', { min: 1, max: 512 })),
        h('td', {}, num(s, 'x', { min: 0 })),
        h('td', {}, num(s, 'y', { min: 0 })),
        free
          ? h('td', { colspan: 4 }, h('div', { class: 'row' },
            h('span', { class: 'muted' }, `جزء حر · ${s.points.length} بكسل`),
            h('button', { class: 'small' + (st.draw === s.id ? ' primary' : ''), onclick: () => { st.draw = st.draw === s.id ? null : s.id; st.sel = s.id; app.renderAll(); } }, st.draw === s.id ? 'إنهاء الرسم' : '✎ رسم'),
            h('button', { class: 'small', disabled: !s.points.length, onclick: () => setSeg(s.id, 'points', s.points.slice(0, -1), true) }, 'تراجع'),
            h('button', { class: 'small', onclick: () => csv.click() }, 'استيراد CSV'), csv,
            h('button', { class: 'small del', disabled: !s.points.length, onclick: () => confirm('مسح كل نقاط الجزء؟') && setSeg(s.id, 'points', [], true) }, 'مسح')))
          : [
            h('td', {}, num(s, 'w', { min: 1 })),
            h('td', {}, num(s, 'h', { min: 1 })),
            h('td', {}, sel(s, 'wiring', WIRINGS)),
            h('td', {}, sel(s, 'corner', CORNERS)),
          ],
        h('td', {}, layoutSel(s)),
        h('td', {}, s.protocol === 'ddp' || SERIAL(s.protocol) ? h('span', { class: 'muted' }, '—') : num(s, 'ppu', { min: 1, max: 512 })),
        h('td', {}, h('button', { class: 'small del', onclick: () => { if (st.draw === s.id) st.draw = null; app.act({ type: 'removeSegment', id: s.id }); } }, '✕')),
      );
    });

    // جدول الكنترولرات المكتشفة
    let nodesBox;
    if (st.searching) nodesBox = h('p', { class: 'muted' }, 'جاري البحث على الشبكة...');
    else if (st.nodes && !st.nodes.length) nodesBox = h('p', { class: 'muted' }, 'لم يتم العثور على أي كنترولر. تأكد أن الكنترولر شغال وعلى نفس الشبكة، وأن جدار الحماية يسمح للبرنامج.');
    else if (st.nodes) {
      nodesBox = h('table', {},
        h('thead', {}, h('tr', {}, ['الاسم', 'IP', 'Universes', 'MAC', 'تطبيق على جزء'].map((t) => h('th', {}, t)))),
        h('tbody', {}, st.nodes.map((n) => {
          const target = h('select', {}, opts(segs().map((s) => [s.id, s.name]), st.sel || segs()[0]?.id));
          return h('tr', {},
            h('td', {}, h('strong', {}, n.shortName || '—'), h('div', { class: 'muted' }, n.longName)),
            h('td', {}, n.ip),
            h('td', {}, n.universes.length ? n.universes.join('، ') : '—'),
            h('td', { class: 'muted', dir: 'ltr' }, n.mac),
            h('td', {}, segs().length ? [target, ' ', h('button', { class: 'small', onclick: () => {
              const id = target.value;
              app.act({ type: 'setSegment', id, key: 'protocol', value: 'artnet' }, false);
              app.act({ type: 'setSegment', id, key: 'ip', value: n.ip }, false);
              if (n.universes.length) app.act({ type: 'setSegment', id, key: 'universe', value: n.universes[0] }, false);
              st.sel = id; app.renderAll();
              app.toast(`تم ضبط الجزء على ${n.ip}`);
            } }, 'تطبيق')] : h('span', { class: 'muted' }, 'أضف جزءًا أولاً')),
          );
        })));
    }

    // منافذ USB-DMX: نسأل المحرك عن المنافذ المتاحة لو فيه جزء USB-DMX
    const usb = segs().some((s) => SERIAL(s.protocol));
    if (usb && Date.now() - st.serialAsked > 5000) { st.serialAsked = Date.now(); app.send({ type: 'cmd', cmd: 'serialPorts' }); }
    const serialList = h('datalist', { id: 'serial-ports' }, ((st.serial && st.serial.ports) || []).map((p) => h('option', { value: p.path }, p.name || p.path)));
    const protoHint = segs().some((s) => s.protocol === 'ddp' || SERIAL(s.protocol)) && h('p', { class: 'hint' },
      'DDP: اكتب IP كنترولر WLED، و"القناة" هنا هي رقم أول بكسل (1 = أول بكسل). كل البكسلات بتتبعت لنفس الـ IP من غير Universes. ',
      'USB-DMX: اختار منفذ الجهاز (زي COM3) لأي جهاز متوافق مع Enttec DMX USB Pro، والحد 512 قناة لكل جهاز. ',
      'Open DMX: للكابلات البسيطة اللي فيها شريحة FTDI من غير معالج؛ البرنامج نفسه بيظبط توقيت DMX (حوالي 40 إطار في الثانية). ',
      st.serial && st.serial.error ? h('strong', {}, st.serial.error) : '',
      st.serial && !st.serial.error && usb ? (st.serial.ports.length ? `المنافذ المتاحة: ${st.serial.ports.map((p) => p.path).join('، ')}` : 'مفيش منافذ USB متوصلة دلوقتي.') : '');

    // شبكة مراقبة DMX
    const grid = h('div', { class: 'dmx-grid', dir: 'ltr' });
    st.cells = [];
    for (let i = 0; i < 512; i++) {
      const el = h('span', { title: `قناة ${i + 1}` }, '0');
      grid.append(el); st.cells.push({ el, v: 0 });
    }
    st.dmxSelect = h('select', { onchange: (e) => { st.dmxIndex = +e.target.value; st.cells.forEach((c) => { c.v = -1; }); } },
      opts(st.dmxList.map((t, i) => [i, t]), st.dmxIndex));

    return h('div', {},
      h('div', { class: 'row' },
        h('button', { onclick: () => confirmReplace() && app.act({ type: 'autoPatch', protocol: 'artnet', id: app.uid() }) }, 'باتش تلقائي Art-Net'),
        h('button', { onclick: () => confirmReplace() && app.act({ type: 'autoPatch', protocol: 'sacn', id: app.uid() }) }, 'باتش تلقائي sACN'),
        h('button', { onclick: () => app.act({ type: 'addSegment', seg: { id: app.uid(), name: tr(`خرج ${segs().length + 1}`), w: show.matrix.w, h: show.matrix.h } }) }, '+ جزء مستطيل'),
        h('button', { onclick: () => {
          const id = app.uid();
          st.draw = id; st.sel = id;
          app.act({ type: 'addSegment', seg: { id, name: tr(`حر ${segs().length + 1}`), x: 0, y: 0, w: 1, h: 1, points: [] } });
          app.toast('ارسم البكسلات بالترتيب على الخرج الرئيسي (اضغط واسحب)');
        } }, '+ جزء حر (رسم)'),
        h('span', { class: 'muted' }, `الإجمالي: ${o.pixels ?? 0} بكسل · ${o.universes ?? 0} يونيفرس · ${o.channels ?? 0} قناة`),
      ),
      h('fieldset', { class: 'test-box' + (test !== 'off' ? ' active' : '') }, h('legend', {}, 'أنماط الاختبار'),
        h('div', { class: 'row' },
          h('select', { onchange: (e) => app.send({ type: 'cmd', cmd: 'test', mode: e.target.value }) }, opts(TESTS, test)),
          h('label', {}, 'السرعة ', h('input', { type: 'number', min: 1, max: 200, value: (live.test && live.test.speed) || 10, onchange: (e) => app.send({ type: 'cmd', cmd: 'test', mode: test, speed: +e.target.value }) }), ' بكسل/ث'),
          test !== 'off' && h('button', { class: 'primary', onclick: () => app.send({ type: 'cmd', cmd: 'test', mode: 'off' }) }, 'إيقاف الاختبار'),
          !app.show.output.enabled && h('span', { class: 'muted' }, 'شغّل "الإرسال" من الأعلى لتشوف الاختبار على الأجهزة.'),
        ),
        h('p', { class: 'hint' }, 'النقطة المتحركة تمشي بنفس ترتيب توصيل البكسلات: لو مشيت في مكان غلط على الأجهزة، يبقى التوصيل أو نقطة البداية محتاجين تعديل.'),
      ),
      h('p', { class: 'hint' },
        'اسحب أي جزء على الخرج الرئيسي لتحريكه، واسحب المربع الأبيض في ركنه لتغيير حجمه. ',
        'الخط الرفيع يوضح ترتيب التوصيل، والدائرة هي أول بكسل. ',
        '"الجزء الحر" لأي شكل: ارسم البكسلات بالترتيب أو استورد ملف CSV فيه سطر "x,y" لكل بكسل.'),
      h('div', { style: 'overflow-x:auto' }, h('table', {},
        h('thead', {}, h('tr', {}, ['الاسم', 'البروتوكول', 'IP', 'Universe', 'القناة', 'X', 'Y', 'العرض', 'الارتفاع', 'التوصيل', 'البداية', 'الجهاز / القنوات', 'بكسل/يونيفرس', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows),
      )), serialList, protoHint,
      h('div', { class: 'grid2', style: 'margin-top:14px' },
        h('fieldset', {}, h('legend', {}, 'البحث عن الكنترولرات (Art-Net)'),
          h('div', { class: 'row' },
            h('button', { disabled: st.searching, onclick: () => { st.searching = true; st.nodes = null; app.send({ type: 'cmd', cmd: 'discover' }); app.renderAll(); } }, st.searching ? 'جاري البحث...' : '🔍 بحث في الشبكة')),
          nodesBox,
        ),
        h('fieldset', { style: 'grid-column: span 2' }, h('legend', {}, 'مراقبة DMX'),
          h('div', { class: 'row' }, h('span', {}, 'Universe:'), st.dmxSelect,
            h('span', { class: 'muted' }, 'القيم اللي بتتبعت للقنوات 1–512 (حتى لو الإرسال متوقف). في DDP بيظهر أول 512 بايت.')),
          grid,
        ),
      ),
    );
  }

  return { render, overlay, onMessage, attachCanvas, get drawing() { return st.draw; } };
}
