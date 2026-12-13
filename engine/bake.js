// "خَبز" العروض: بيحسب المشاهد وقائمة التشغيل فريم فريم (أسرع من الوقت الحقيقي) ويكتبها تسجيل .amrec
// بيشتغل في Worker منفصل علشان الخرج المباشر ما يتأثرش
import { Mixer } from './mixer.js';
import { ZoneRenderer } from './zones.js';
import { buildPatch, fillDmx } from './patch.js';
import { RecWriter } from './recorder.js';
import { BeatClock } from './beat.js';
import { applyAction } from '../public/shared/state.js';
import { setUserPalettes } from '../public/shared/effects.js';

// خطوات العرض: [{ place, fade, hold }] بالثواني
export function stepsFor(show, item, bpm = 120) {
  if (item.type === 'scene') return [{ place: item.place, fade: 0, hold: item.seconds }];
  if (item.type === 'cues') {
    const spb = show.cueUnit === 'beats' ? 60 / bpm : 1;
    const cues = (show.cues || []).filter((c) => show.storage[c.place]);
    if (!cues.length) return [];
    const steps = [];
    for (let k = 0; k < item.cycles; k++) for (const c of cues) {
      steps.push({ place: c.place, fade: steps.length ? Math.max(0, Number(c.fade) || 0) * spb : 0, hold: Math.max(0.1, Number(c.hold) || 0) * spb });
    }
    // في الآخر انتقال راجع لأول مشهد، علشان لما العرض يتكرر ما يبقاش فيه قفزة
    const f = Math.max(0, Number(cues[0].fade) || 0) * spb;
    if (f > 0) steps.push({ place: cues[0].place, fade: f, hold: 0 });
    return steps;
  }
  return [];
}

export const stepsSeconds = (steps) => steps.reduce((a, s) => a + s.fade + s.hold, 0);

export async function bake(show, steps, file, { fps = 40, bpm = 120, onProgress } = {}) {
  let s = JSON.parse(JSON.stringify(show));
  setUserPalettes(s.palettes || []); // باليتات المستخدم (الـ Worker له نسخة لوحده من القايمة)
  Object.assign(s, { master: 1, blackout: false, freeze: false, crossfader: 0 });
  s.decks = { A: { layers: [] }, B: { layers: [] } };
  const mixer = new Mixer(), zones = new ZoneRenderer(), beat = new BeatClock();
  beat.mode = 'manual'; beat.setBpm(bpm);
  const patch = buildPatch(s), gamma = Number(s.output.gamma) || 1;
  const writer = new RecWriter(file, { fps });
  const audio = { level: 0, bass: 0, mid: 0, treble: 0, bands: [] };
  const dt = 1 / fps, total = Math.round(stepsSeconds(steps) * fps);
  let t = 0, n = 0;
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    let from = s.crossfader, to = from;
    if (i === 0) { s = applyAction(s, { type: 'loadPlace', deck: 'A', place: st.place }); s.crossfader = to = from = 0; }
    else {
      const target = s.crossfader < 0.5 ? 'B' : 'A';
      s = applyAction(s, { type: 'loadPlace', deck: target, place: st.place });
      to = target === 'B' ? 1 : 0;
    }
    const frames = Math.round((st.fade + st.hold) * fps);
    for (let k = 0; k < frames; k++, n++) {
      s.crossfader = st.fade > 0 ? from + (to - from) * Math.min(1, (k * dt) / st.fade) : to;
      const out = mixer.render(s, t, dt, audio, {}, beat.state);
      if (s.zones.length) zones.apply(s, out, t, dt, audio, {}, beat.state, 1);
      fillDmx(patch, out, gamma);
      writer.write(patch.universes, t);
      t += dt; beat.advance(dt);
      if (n % 40 === 0) { onProgress?.(n, total); await new Promise((r) => setImmediate(r)); }
    }
  }
  if (!n) writer.write(patch.universes, 0); // عرض فاضي: فريم أسود واحد (القنوات لسه أصفار)
  await writer.close();
  onProgress?.(total, total);
  return { frames: n, seconds: n / fps };
}
