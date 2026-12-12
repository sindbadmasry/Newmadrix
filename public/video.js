// مصدر الفيديو: ملف فيديو أو كاميرا أو التقاط الشاشة
// يُصغَّر الإطار لحجم المصفوفة ويُرسل للمحرّك ~30 مرة في الثانية

export function createVideoSource({ getSize, sendBinary, onChange }) {
  const state = { el: null, stream: null, timer: null, label: '' };
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  function pump() {
    const el = state.el;
    if (!el || el.readyState < 2) return;
    const { w, h } = getSize();
    const W = Math.max(1, Math.min(256, w)), H = Math.max(1, Math.min(256, h));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.drawImage(el, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    const buf = new Uint8Array(5 + W * H * 3);
    buf[0] = 2; buf[1] = W & 255; buf[2] = W >> 8; buf[3] = H & 255; buf[4] = H >> 8;
    for (let i = 0, j = 5; i < W * H; i++, j += 3) { buf[j] = px[i * 4]; buf[j + 1] = px[i * 4 + 1]; buf[j + 2] = px[i * 4 + 2]; }
    sendBinary(buf);
  }

  async function begin(setup, label) {
    stop(false);
    const el = document.createElement('video');
    el.muted = true; el.loop = true; el.playsInline = true;
    await setup(el);
    await el.play();
    state.el = el; state.label = label;
    state.timer = setInterval(pump, 33);
    onChange();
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
