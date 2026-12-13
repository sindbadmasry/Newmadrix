// التحكم بأجهزة MIDI (Web MIDI) مع خاصية "التعلّم"
// mapping: { target, kind: 'cc' | 'note', ch, num }

const BASE_TARGETS = [
  ['master', 'الماستر (فيدر)'],
  ['crossfader', 'الكروس فيدر (فيدر)'],
  ['levelA', 'سطوع Deck A (فيدر)'],
  ['levelB', 'سطوع Deck B (فيدر)'],
  ['blackout', 'إطفاء كامل (زر)'],
  ['freeze', 'تجميد (زر)'],
  ['autoFade', 'انتقال تلقائي (زر)'],
  ['cueGo', 'GO قائمة التشغيل (زر)'],
  ['cueStop', 'إيقاف القائمة (زر)'],
];
export const CONTINUOUS = new Set(['master', 'crossfader', 'levelA', 'levelB']);

// places: عدد الخانات، أو قايمة بأرقام الخانات اللي تظهر
export function midiTargets(places) {
  const list = Array.isArray(places) ? places : Array.from({ length: places }, (_, i) => i);
  return [...BASE_TARGETS, ...list.map((i) => [`place:${i}`, `تشغيل مشهد ${i + 1} (زر)`])];
}

export function describe(m) {
  if (m.num == null) return '—';
  return `${m.kind === 'cc' ? 'CC' : 'نوتة'} ${m.num} · قناة ${m.ch + 1}`;
}

const MTC_RATES = [24, 25, 29.97, 30];

// MIDI Timecode: 8 رسائل Quarter Frame تكوّن الوقت الكامل (تغطي إطارين)
export function createMtcParser(onTimecode) {
  const parts = new Array(8).fill(0);
  return {
    quarter(d1) {
      const piece = d1 >> 4;
      parts[piece] = d1 & 0x0f;
      if (piece !== 7) return;
      const rate = MTC_RATES[(parts[7] >> 1) & 3];
      const f = parts[0] | (parts[1] << 4), sec = parts[2] | (parts[3] << 4), min = parts[4] | (parts[5] << 4);
      const hr = parts[6] | ((parts[7] & 1) << 4);
      onTimecode(hr * 3600 + min * 60 + sec + (f + 2) / rate, rate);
    },
    // Full Frame: F0 7F <dev> 01 01 hh mm ss ff F7 (عند القفز لمكان جديد)
    sysex(d) {
      if (d.length < 10 || d[1] !== 0x7f || d[3] !== 0x01 || d[4] !== 0x01) return;
      const rate = MTC_RATES[(d[5] >> 5) & 3];
      onTimecode((d[5] & 0x1f) * 3600 + d[6] * 60 + d[7] + d[8] / rate, rate);
    },
  };
}

export function createMidi({ getMappings, setMappings, onValue, onTrigger, onChange, onTimecode = () => {} }) {
  const st = { access: null, learn: -1, error: null, devices: [], lastCc: new Map(), activity: '' };
  const mtc = createMtcParser(onTimecode);

  function handle(e) {
    const [status, d1, d2 = 0] = e.data;
    if (status === 0xf1) return mtc.quarter(d1);
    if (status === 0xf0) return mtc.sysex(e.data);
    const type = status & 0xf0, ch = status & 0x0f;
    let kind, num = d1, value, press;
    if (type === 0xb0) { kind = 'cc'; value = d2 / 127; const prev = st.lastCc.get(`${ch}:${num}`) ?? 0; press = d2 >= 64 && prev < 64; st.lastCc.set(`${ch}:${num}`, d2); }
    else if (type === 0x90 && d2 > 0) { kind = 'note'; value = d2 / 127; press = true; }
    else if (type === 0x80 || type === 0x90) { kind = 'note'; value = 0; press = false; }
    else return;

    st.activity = describe({ kind, ch, num });
    if (st.learn >= 0) {
      const list = getMappings().map((m) => ({ ...m }));
      if (list[st.learn]) { Object.assign(list[st.learn], { kind, ch, num }); setMappings(list); }
      st.learn = -1;
      onChange();
      return;
    }
    for (const m of getMappings()) {
      if (m.kind !== kind || m.ch !== ch || m.num !== num) continue;
      if (CONTINUOUS.has(m.target)) onValue(m.target, value);
      else if (press) onTrigger(m.target);
    }
    onChange(true);
  }

  function refresh() {
    st.devices = [];
    for (const input of st.access.inputs.values()) {
      input.onmidimessage = handle;
      st.devices.push(input.name);
    }
    onChange();
  }

  return {
    state: st,
    async enable() {
      if (st.access) return;
      if (!navigator.requestMIDIAccess) { st.error = 'المتصفح لا يدعم MIDI (استخدم Chrome أو Edge أو نسخة سطح المكتب).'; onChange(); return; }
      try {
        // sysex لاستقبال Full Frame من الـ Timecode، ولو اترفض نكمل بدونه
        try { st.access = await navigator.requestMIDIAccess({ sysex: true }); }
        catch { st.access = await navigator.requestMIDIAccess(); }
        st.access.onstatechange = refresh;
        st.error = null;
        refresh();
      } catch (e) { st.error = 'تم رفض إذن MIDI.'; onChange(); }
    },
    learn(i) { st.learn = st.learn === i ? -1 : i; onChange(); },
  };
}
