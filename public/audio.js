// تحليل الصوت: من الميكروفون أو من أغنية التايم لاين
// يرسل مستويات الترددات للمحرّك، ويكتشف ضربات الباص لحساب الـ BPM

export function createAudio({ onFrame, onOnset }) {
  const st = {
    ctx: null, an: null, freq: null, timer: null,
    micStream: null, micSrc: null, micOn: false,
    songSrc: null, songOn: false,
    avg: 0, prev: 0, lastOnset: 0,
  };

  function ensureCtx() {
    if (!st.ctx) {
      st.ctx = new AudioContext();
      st.an = st.ctx.createAnalyser();
      st.an.fftSize = 2048;
      st.an.smoothingTimeConstant = 0.5;
      st.freq = new Uint8Array(st.an.frequencyBinCount);
    }
    if (st.ctx.state === 'suspended') st.ctx.resume();
    return st.ctx;
  }

  function analyze() {
    st.an.getByteFrequencyData(st.freq);
    const F = st.freq, binHz = st.ctx.sampleRate / st.an.fftSize;
    const avg = (f1, f2) => {
      const a = Math.max(1, Math.floor(f1 / binHz)), b = Math.max(a, Math.min(F.length - 1, Math.ceil(f2 / binHz)));
      let s = 0; for (let i = a; i <= b; i++) s += F[i];
      return s / ((b - a + 1) * 255);
    };
    const bands = [];
    for (let i = 0; i < 16; i++) bands.push(avg(40 * Math.pow(400, i / 16), 40 * Math.pow(400, (i + 1) / 16)));
    const audio = { bass: avg(20, 150), mid: avg(150, 2000), treble: avg(2000, 10000), level: avg(20, 12000), bands };

    // كشف الضربة: طاقة الباص أعلى بوضوح من متوسطها القريب وبتزيد
    const e = avg(30, 140), now = performance.now() / 1000;
    if (e > st.avg * 1.3 + 0.03 && e > 0.15 && e > st.prev && now - st.lastOnset > 0.28) {
      st.lastOnset = now;
      onOnset();
    }
    st.prev = e;
    st.avg = st.avg * 0.93 + e * 0.07;
    onFrame(audio);
  }

  function update() {
    const active = st.micOn || st.songOn;
    if (active && !st.timer) st.timer = setInterval(analyze, 25);
    if (!active && st.timer) {
      clearInterval(st.timer); st.timer = null;
      onFrame({ level: 0, bass: 0, mid: 0, treble: 0, bands: [] });
    }
  }

  return {
    get micOn() { return st.micOn; },
    get ctx() { return st.ctx; },
    async toggleMic() {
      if (st.micOn) {
        st.micStream.getTracks().forEach((t) => t.stop());
        st.micSrc.disconnect();
        st.micOn = false; update();
        return false;
      }
      st.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      ensureCtx();
      st.micSrc = st.ctx.createMediaStreamSource(st.micStream);
      st.micSrc.connect(st.an); // للتحليل فقط، لا يخرج للسماعات
      st.micOn = true; update();
      return true;
    },
    // الأغنية: تخرج للسماعات وتدخل التحليل في نفس الوقت
    attachSong(el) {
      ensureCtx();
      if (st.songSrc) st.songSrc.disconnect();
      st.songSrc = st.ctx.createMediaElementSource(el);
      st.songSrc.connect(st.an);
      st.songSrc.connect(st.ctx.destination);
    },
    setSongPlaying(on) { if (on) ensureCtx(); st.songOn = on; update(); },
  };
}
