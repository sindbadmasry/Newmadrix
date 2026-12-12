// التايم لاين: برمجة عرض على أغنية أو على Timecode خارجي (MTC)
// كل حدث = تشغيل مشهد من البنك في وقت محدد بزمن انتقال

const fmtTime = (t) => {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
};

// حفظ الأغنية في المتصفح حتى لا تحتاج تحميلها كل مرة
const DB = 'pixelmapper', STORE = 'songs';
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction(STORE, mode), r = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(r && r.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}

export function createTimeline(app) {
  const { h, opts } = app;
  const st = {
    el: null, name: '', peaks: null, duration: 0,
    recording: false, lastPos: 0, playing: false,
    mtc: { time: 0, at: 0, rate: 0 },
    canvas: null, timeEl: null, sel: null,
  };
  const tl = () => app.show.timeline;

  // ---------- الأغنية ----------
  async function loadSong(blob, name, save = true) {
    if (st.el) { st.el.pause(); URL.revokeObjectURL(st.el.src); }
    const el = new Audio(URL.createObjectURL(blob));
    el.preload = 'auto';
    el.addEventListener('play', () => { st.playing = true; app.audio.setSongPlaying(true); app.rerender(); });
    el.addEventListener('pause', () => { st.playing = false; app.audio.setSongPlaying(false); app.rerender(); });
    el.addEventListener('loadedmetadata', () => { st.duration = el.duration; });
    app.audio.attachSong(el);
    st.el = el; st.name = name; st.lastPos = 0; st.peaks = null;
    if (save) {
      idb('readwrite', (s) => s.put({ name, blob }, 'current')).catch(() => {});
      app.act({ type: 'setTimeline', key: 'song', value: name });
    }
    try {
      const ac = new OfflineAudioContext(1, 1, 44100);
      const buf = await ac.decodeAudioData(await blob.arrayBuffer());
      st.duration = buf.duration;
      const data = buf.getChannelData(0), N = 1600, step = Math.max(1, Math.floor(data.length / N));
      st.peaks = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        let m = 0;
        for (let j = i * step, e = Math.min(data.length, j + step); j < e; j += 4) m = Math.max(m, Math.abs(data[j]));
        st.peaks[i] = m;
      }
    } catch { app.toast('تعذّر قراءة الملف الصوتي'); }
    app.rerender();
  }

  // تحميل آخر أغنية محفوظة عند فتح البرنامج
  idb('readonly', (s) => s.get('current')).then((rec) => {
    if (rec && rec.blob) loadSong(rec.blob, rec.name, false);
  }).catch(() => {});

  // ---------- التشغيل ----------
  const source = () => (tl().source === 'mtc' ? 'mtc' : 'song');
  function position() {
    if (source() === 'mtc') return Math.max(0, st.mtc.time - (Number(tl().offset) || 0) + (st.mtcRunning() ? (performance.now() - st.mtc.at) / 1000 : 0));
    return st.el ? st.el.currentTime : 0;
  }
  st.mtcRunning = () => performance.now() - st.mtc.at < 300;
  const running = () => (source() === 'mtc' ? st.mtcRunning() : st.playing);

  function fire(e, fade) {
    app.send({ type: 'cmd', cmd: 'goPlace', place: e.place, dur: fade ?? e.fade });
  }

  function loop() {
    requestAnimationFrame(loop);
    if (!app.show) return;
    const pos = position();
    if (running()) {
      const events = tl().events;
      if (pos < st.lastPos - 0.05 || pos - st.lastPos > 1) {
        // قفزة (تقديم أو ترجيع): نطبّق آخر حدث قبل المكان الجديد فورًا
        const prev = events.filter((e) => e.t <= pos).pop();
        if (prev) fire(prev, 0);
      } else {
        for (const e of events) if (e.t > st.lastPos && e.t <= pos) fire(e);
      }
    }
    st.lastPos = pos;
    if (app.ui.tab === 'timeline') drawFrame(pos);
  }
  requestAnimationFrame(loop);

  // ---------- الرسم ----------
  function drawFrame(pos) {
    if (st.timeEl) st.timeEl.textContent = `${fmtTime(pos)} / ${fmtTime(st.duration)}`;
    const cv = st.canvas;
    if (!cv || !cv.isConnected) return;
    const dpr = window.devicePixelRatio || 1, W = Math.max(100, cv.clientWidth * dpr), H = 140 * dpr;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0d0f14'; ctx.fillRect(0, 0, W, H);
    const dur = st.duration || Math.max(60, ...tl().events.map((e) => e.t + 10));
    const X = (t) => (t / dur) * W;
    // الموجة الصوتية
    if (st.peaks) {
      ctx.fillStyle = '#2b4f7a';
      const n = st.peaks.length;
      for (let i = 0; i < n; i++) {
        const a = st.peaks[i] * (H / 2 - 6);
        ctx.fillRect((i / n) * W, H / 2 - a, Math.max(1, W / n), a * 2 || 1);
      }
      ctx.fillStyle = 'rgba(62,166,255,0.35)';
      ctx.fillRect(0, 0, X(pos), H);
    } else {
      ctx.fillStyle = '#8a93a6'; ctx.font = `${13 * dpr}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(source() === 'mtc' ? 'التزامن مع MTC — في انتظار Timecode' : 'حمّل أغنية لعرض الموجة', W / 2, H / 2);
      ctx.textAlign = 'start';
    }
    // الأحداث
    ctx.font = `bold ${11 * dpr}px sans-serif`;
    tl().events.forEach((e) => {
      const x = X(e.t);
      ctx.fillStyle = e.id === st.sel ? '#ffd000' : '#ff9f1c';
      ctx.fillRect(x - dpr, 0, 2 * dpr, H);
      ctx.fillRect(x - dpr, 0, 22 * dpr, 16 * dpr);
      ctx.fillStyle = '#000';
      ctx.fillText(String(e.place + 1), x + 3 * dpr, 12 * dpr);
    });
    // مؤشر التشغيل
    ctx.fillStyle = '#fff';
    ctx.fillRect(X(pos) - dpr, 0, 2 * dpr, H);
  }

  // ---------- MTC ----------
  function onTimecode(seconds, rate) {
    st.mtc = { time: seconds, at: performance.now(), rate };
  }

  // ---------- التسجيل والأحداث ----------
  function go(place) {
    const fade = +document.querySelector('#fadeTime').value || 0;
    app.send({ type: 'cmd', cmd: 'goPlace', place, dur: fade });
    if (st.recording && running()) {
      const t = Math.round(position() * 100) / 100;
      app.act({ type: 'addTlEvent', id: app.uid(), t, place, fade });
      st.lastPos = t; // لا نعيد تشغيل الحدث اللي اتسجل حالًا
    }
  }

  function render() {
    const show = app.show, T = tl();
    const places = show.storage.map((p, i) => [i, p ? `${i + 1}. ${p.name}` : `${i + 1}. (فارغ)`]);
    const filled = show.storage.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
    const isMtc = source() === 'mtc';

    const file = h('input', { type: 'file', accept: 'audio/*', hidden: true, onchange: (e) => {
      const f = e.target.files[0]; if (f) loadSong(f, f.name);
      e.target.value = '';
    } });
    st.canvas = h('canvas', { class: 'waveform', onclick: (e) => {
      if (isMtc || !st.el) return;
      const r = e.currentTarget.getBoundingClientRect();
      st.el.currentTime = ((e.clientX - r.left) / r.width) * (st.duration || 0);
    } });
    st.timeEl = h('span', { class: 'tl-time' }, '00:00.00');

    const rows = T.events.map((e) => h('tr', { class: e.id === st.sel ? 'current' : '' },
      h('td', {}, h('input', { type: 'number', min: 0, step: 0.01, value: e.t, onchange: (ev) => app.act({ type: 'setTlEvent', id: e.id, key: 't', value: +ev.target.value }, true) })),
      h('td', {}, h('select', { onchange: (ev) => app.act({ type: 'setTlEvent', id: e.id, key: 'place', value: +ev.target.value }) }, opts(places, e.place))),
      h('td', {}, h('input', { type: 'number', min: 0, step: 0.1, value: e.fade, onchange: (ev) => app.act({ type: 'setTlEvent', id: e.id, key: 'fade', value: +ev.target.value }) })),
      h('td', {},
        !isMtc && st.el && h('button', { class: 'small', title: 'اذهب لهذا الوقت', onclick: () => { st.el.currentTime = e.t; st.sel = e.id; app.rerender(); } }, '⏵'), ' ',
        h('button', { class: 'small del', onclick: () => app.act({ type: 'removeTlEvent', id: e.id }) }, '✕')),
    ));

    return h('div', {},
      h('div', { class: 'row' },
        h('label', {}, 'المصدر ', h('select', { onchange: (e) => {
          app.act({ type: 'setTimeline', key: 'source', value: e.target.value }, true);
          if (e.target.value === 'mtc') { app.midi.enable(); st.el && st.el.pause(); }
        } }, opts([['song', 'الأغنية'], ['mtc', 'MIDI Timecode (MTC)']], T.source))),
        isMtc
          ? [h('label', {}, 'إزاحة (ثانية) ', h('input', { type: 'number', step: 0.01, value: T.offset, onchange: (e) => app.act({ type: 'setTimeline', key: 'offset', value: +e.target.value }) })),
            h('span', { class: 'muted' }, st.mtcRunning() ? `MTC يعمل (${st.mtc.rate} إطار/ث)` : 'لا يوجد MTC — شغّل برنامج الصوت وفعّل إرسال MTC')]
          : [h('button', { onclick: () => file.click() }, '📂 تحميل أغنية'), file,
            h('span', { class: 'muted' }, st.name || (T.song ? `آخر أغنية: ${T.song} (حمّلها مرة أخرى)` : 'لا توجد أغنية'))],
      ),
      h('div', { class: 'row tl-transport' },
        !isMtc && h('button', { class: 'primary', disabled: !st.el, onclick: () => (st.playing ? st.el.pause() : st.el.play()) }, st.playing ? '⏸ إيقاف مؤقت' : '▶ تشغيل'),
        !isMtc && h('button', { disabled: !st.el, onclick: () => { st.el.pause(); st.el.currentTime = 0; } }, '⏮ البداية'),
        h('button', { class: 'toggle danger' + (st.recording ? ' on' : ''), onclick: () => { st.recording = !st.recording; app.rerender(); } }, st.recording ? '⏺ يسجّل...' : '⏺ تسجيل'),
        st.timeEl,
      ),
      st.canvas,
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('strong', {}, 'المشاهد:'),
        filled.length ? filled.map((i) => h('button', { class: 'tl-go', onclick: () => go(i) }, `${i + 1}. ${show.storage[i].name}`))
          : h('span', { class: 'muted' }, 'احفظ مشاهد في البنك أولاً.'),
      ),
      h('p', { class: 'hint' },
        'للبرمجة السريعة: شغّل الأغنية، فعّل "تسجيل"، واضغط أزرار المشاهد في اللحظة المناسبة — كل ضغطة تتسجل كحدث. ',
        'بعدها تقدر تعدّل الأوقات بالضبط من الجدول. اضغط على الموجة للانتقال لأي مكان في الأغنية.'),
      h('div', { class: 'row' },
        h('strong', {}, `الأحداث (${T.events.length})`),
        h('span', { style: 'flex:1' }),
        h('button', { disabled: !filled.length, onclick: () => app.act({ type: 'addTlEvent', id: app.uid(), t: Math.round(position() * 100) / 100, place: filled[0] ?? 0, fade: 1 }) }, '+ حدث عند المؤشر'),
        h('button', { class: 'del', disabled: !T.events.length, onclick: () => confirm('مسح كل الأحداث؟') && app.act({ type: 'clearTimeline' }) }, 'مسح الكل'),
      ),
      h('table', {},
        h('thead', {}, h('tr', {}, ['الوقت (ث)', 'المشهد', 'الانتقال (ث)', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 4, class: 'muted' }, 'لا توجد أحداث بعد.')))),
    );
  }

  return { render, onTimecode, get recording() { return st.recording; } };
}
