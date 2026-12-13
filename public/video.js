// مصدر الفيديو: ملف فيديو أو كاميرا أو التقاط الشاشة
// يُصغَّر الإطار لحجم المصفوفة ويُرسل للمحرّك ~30 مرة في الثانية

// إطار واحد من عنصر فيديو، مصغّر لحجم المصفوفة، بصيغة المحرّك: [2][w][h][rgb...]
export function framePump(getSize) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return (el) => {
    if (!el || el.readyState < 2) return null;
    const { w, h } = getSize();
    const W = Math.max(1, Math.min(256, w)), H = Math.max(1, Math.min(256, h));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.drawImage(el, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    const buf = new Uint8Array(5 + W * H * 3);
    buf[0] = 2; buf[1] = W & 255; buf[2] = W >> 8; buf[3] = H & 255; buf[4] = H >> 8;
    for (let i = 0, j = 5; i < W * H; i++, j += 3) { buf[j] = px[i * 4]; buf[j + 1] = px[i * 4 + 1]; buf[j + 2] = px[i * 4 + 2]; }
    return buf;
  };
}

export function createVideoSource({ getSize, sendBinary, onChange }) {
  const state = { el: null, stream: null, timer: null, label: '' };
  const grab = framePump(getSize);

  function pump() {
    const buf = grab(state.el);
    if (buf) sendBinary(buf);
  }

  async function begin(setup, label) {
    stop(false);
    const el = document.createElement('video');
    el.muted = true; el.loop = true; el.playsInline = true;
    await setup(el);
    await el.play();
    state.el = el; state.label = label;
    onChange(); // قبل أول إطار: الواجهة تبطّل تشغيل فيديو المحرّك
    state.timer = setInterval(pump, 33);
  }

  function stop(notify = true) {
    clearInterval(state.timer); state.timer = null;
    if (state.el) { state.el.pause(); if (state.el.src) URL.revokeObjectURL(state.el.src); }
    if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
    const had = !!state.el;
    state.el = null; state.stream = null; state.label = '';
    if (had) sendBinary(new Uint8Array([3]));
    if (notify) onChange();
  }

  return {
    get label() { return state.label; },
    get active() { return !!state.el; },
    file: (f) => begin((el) => { el.src = URL.createObjectURL(f); }, f.name),
    camera: () => begin(async (el) => {
      state.stream = await navigator.mediaDevices.getUserMedia({ video: true });
      el.srcObject = state.stream;
    }, 'الكاميرا'),
    screen: () => begin(async (el) => {
      state.stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      state.stream.getVideoTracks()[0].addEventListener('ended', () => stop());
      el.srcObject = state.stream;
    }, 'الشاشة'),
    stop,
  };
}

// فيديو المحرّك: ملف محفوظ عند المحرّك (show.video) بيتشغل في الصفحة دي ويتبعت للمحرّك.
// بيشتغل في نافذة مخفية في نسخة سطح المكتب، أو في أي واجهة مفتوحة لو مفيش مشغّل مخفي.
export function createEnginePlayer({ getShow, getSize, sendBinary, token = () => '' }) {
  const grab = framePump(getSize);
  let el = null, cur = '', timer = null, enabled = false;
  function stop() {
    clearInterval(timer); timer = null;
    if (el) { el.pause(); el.removeAttribute('src'); el.load(); el = null; sendBinary(new Uint8Array([3])); }
    cur = '';
  }
  function sync() {
    const v = enabled && getShow() && getShow().video;
    const want = v && v.on && v.file ? v.file : '';
    if (!want) return stop();
    if (want !== cur) {
      stop();
      cur = want;
      el = document.createElement('video');
      el.muted = true; el.playsInline = true; el.crossOrigin = 'anonymous';
      const t = token();
      el.src = `/media/${encodeURIComponent(want)}${t ? `?token=${encodeURIComponent(t)}` : ''}`;
      el.play().catch(() => {});
      timer = setInterval(() => { const b = grab(el); if (b) sendBinary(b); }, 33);
    }
    el.loop = v.loop !== false;
    const rate = Math.max(0.1, Math.min(4, Number(v.rate) || 1));
    if (el.playbackRate !== rate) el.playbackRate = rate;
    if (el.paused && !el.ended) el.play().catch(() => {});
  }
  return {
    sync,
    setEnabled(on) { enabled = !!on; sync(); },
    get playing() { return !!el; },
    restart() { if (el) { el.currentTime = 0; el.play().catch(() => {}); } },
  };
}
