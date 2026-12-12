// التحكم بأجهزة MIDI (Web MIDI) مع خاصية "التعلّم"
// mapping: { target, kind: 'cc' | 'note', ch, num }

const BASE_TARGETS = [
  ['master', 'الماستر (فيدر)'],
  ['crossfader', 'الكروس فيدر (فيدر)'],
  ['blackout', 'إطفاء كامل (زر)'],
  ['freeze', 'تجميد (زر)'],
  ['autoFade', 'انتقال تلقائي (زر)'],
  ['cueGo', 'GO قائمة التشغيل (زر)'],
  ['cueStop', 'إيقاف القائمة (زر)'],
];
export const CONTINUOUS = new Set(['master', 'crossfader']);

export function midiTargets(places) {
  return [...BASE_TARGETS, ...Array.from({ length: places }, (_, i) => [`place:${i}`, `تشغيل مشهد ${i + 1} (زر)`])];
}

export function describe(m) {
  if (m.num == null) return '—';
  return `${m.kind === 'cc' ? 'CC' : 'نوتة'} ${m.num} · قناة ${m.ch + 1}`;
}

export function createMidi({ getMappings, setMappings, onValue, onTrigger, onChange }) {
  const st = { access: null, learn: -1, error: null, devices: [], lastCc: new Map(), activity: '' };

  function handle(e) {
    const [status, d1, d2 = 0] = e.data;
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
        st.access = await navigator.requestMIDIAccess();
        st.access.onstatechange = refresh;
        st.error = null;
        refresh();
      } catch (e) { st.error = 'تم رفض إذن MIDI.'; onChange(); }
    },
    learn(i) { st.learn = st.learn === i ? -1 : i; onChange(); },
  };
}
