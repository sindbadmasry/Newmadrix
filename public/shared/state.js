// حالة العرض + الإجراءات — نفس الكود يعمل في المحرّك وفي الواجهة
import { EFFECTS, defaultParams, TRANSITIONS } from './effects.js';
import { normMap, normFilters, normDepth } from './layerfx.js';
import { normCard } from './card.js';
import { SCHED_ACTIONS, STARTUP_ACTIONS, newSchedEvent, parseTime } from './schedule.js';

export const PLACES = 48;

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}

export function newLayer(effect = 'rainbow') {
  return { id: uid(), effect, params: defaultParams(effect), opacity: 1, blend: 'normal', on: true, beat: 'none', tempo: false };
}

export function newSegment(over = {}) {
  return {
    id: uid(), name: 'خرج 1', protocol: 'artnet', ip: '255.255.255.255',
    universe: 0, channel: 1, x: 0, y: 0, w: 32, h: 16,
    wiring: 'rows-serp', corner: 'tl', order: 'RGB', ppu: 170, ...over,
  };
}

// منطقة جديدة: الافتراضي النص اللي تحت من الشاشة
export function newZone(s, over = {}) {
  const { w, h } = s.matrix;
  return { id: uid(), name: `منطقة ${s.zones.length + 1}`, on: true, x: 0, y: Math.floor(h / 2), w, h: Math.max(1, h - Math.floor(h / 2)), place: -1, fade: 1, ...over };
}

export function createShow() {
  return {
    version: 1,
    matrix: { w: 32, h: 16, d: 1 }, // d = العمق (عدد الشرايح في 3D)
    fps: 40,
    master: 1, blackout: false, freeze: false,
    crossfader: 0,
    decks: {
      A: { layers: [newLayer('rainbow')] },
      B: { layers: [newLayer('plasma')] },
    },
    storage: Array(PLACES).fill(null),
    cues: [],
    patch: { segments: [newSegment()] },
    output: { enabled: false, gamma: 1, sacnPriority: 100 },
    input: { enabled: false, universe: 0, channel: 1 },
    midi: [], // [{ target, kind: 'cc'|'note', ch, num }]
    cueUnit: 'sec', // sec | beats
    timeline: { events: [], source: 'song', offset: 0, song: '' }, // events: [{ id, t, place, fade }]
    transition: { type: 'fade', soft: 0.2 },
    presets: {}, // effect -> [{ name, params }]
    startup: { action: 'none', place: 0, output: false }, // البرنامج يعمل إيه أول ما يفتح
    schedule: [], // جدول المواعيد: شوف shared/schedule.js
    zones: [], // مناطق منفصلة: كل منطقة جزء من الشاشة بيعرض مشهد من البنك لوحده
    video: { file: '', on: true, loop: true, rate: 1 }, // فيديو المحرّك (ملف في مجلد media)
    remote: { osc: false, oscPort: 8000 }, // التحكم عن بعد بـ OSC
    card: normCard({}), // إعدادات تصدير كارت التشغيل المستقل
  };
}

// يكمل أي حقول ناقصة في ملف عرض قديم أو مستورد
export function normalizeShow(s) {
  const d = createShow();
  const out = { ...d, ...s };
  out.matrix = { ...d.matrix, ...(s.matrix || {}) };
  out.decks = { A: s.decks?.A || d.decks.A, B: s.decks?.B || d.decks.B };
  out.storage = Array.from({ length: PLACES }, (_, i) => (s.storage || [])[i] || null);
  out.patch = { segments: s.patch?.segments || d.patch.segments };
  out.output = { ...d.output, ...(s.output || {}) };
  out.cues = s.cues || [];
  out.input = { ...d.input, ...(s.input || {}) };
  out.midi = Array.isArray(s.midi) ? s.midi : [];
  out.cueUnit = s.cueUnit === 'beats' ? 'beats' : 'sec';
  out.timeline = { ...d.timeline, ...(s.timeline || {}) };
  if (!Array.isArray(out.timeline.events)) out.timeline.events = [];
  out.transition = { ...d.transition, ...(s.transition || {}) };
  out.presets = s.presets && typeof s.presets === 'object' && !Array.isArray(s.presets) ? s.presets : {};
  out.startup = { ...d.startup, ...(s.startup || {}) };
  out.schedule = Array.isArray(s.schedule) ? s.schedule : [];
  out.zones = Array.isArray(s.zones) ? s.zones : [];
  out.video = normVideo({ ...d.video, ...(s.video || {}) });
  out.remote = { ...d.remote, ...(s.remote || {}) };
  out.card = normCard(s.card);
  return out;
}

const clone = (o) => JSON.parse(JSON.stringify(o));
export const normVideo = (v) => ({
  file: typeof v.file === 'string' ? v.file.slice(0, 200) : '', on: v.on !== false, loop: v.loop !== false,
  rate: Math.max(0.1, Math.min(4, Number(v.rate) || 1)),
});
const findLayer = (s, deck, id) => s.decks[deck]?.layers.find((l) => l.id === id);

// إجراءات تغيّر القيم فقط (لا تحتاج إعادة بناء الواجهة عند المرسِل)
export const VALUE_ACTIONS = new Set(['setGlobal', 'setParam', 'setLayer', 'setSegment', 'setOutput', 'setCue', 'setInput', 'setTimeline', 'setTlEvent', 'setTransition', 'setSched', 'setZone', 'setLayerMap', 'setLayerDepth', 'setCard']);

export function applyAction(s, a) {
  switch (a.type) {
    case 'replaceShow':
      return normalizeShow(a.show);
    case 'setMatrix':
      s.matrix.w = Math.max(1, Math.min(1024, a.w | 0));
      s.matrix.h = Math.max(1, Math.min(1024, a.h | 0));
      if (a.d !== undefined) s.matrix.d = Math.max(1, Math.min(64, a.d | 0));
      if (s.matrix.w * s.matrix.h * (s.matrix.d || 1) > 1024 * 1024) s.matrix.d = Math.max(1, Math.floor((1024 * 1024) / (s.matrix.w * s.matrix.h)));
      break;
    case 'setGlobal':
      if (['master', 'blackout', 'freeze', 'fps', 'crossfader'].includes(a.key)) s[a.key] = a.value;
      break;
    case 'addLayer': {
      const l = newLayer(a.effect);
      l.id = a.id || l.id;
      s.decks[a.deck].layers.push(l);
      break;
    }
    case 'setDeckLayers': { // قالب جاهز: بيستبدل كل طبقات الـ Deck
      if (!s.decks[a.deck] || !Array.isArray(a.layers)) break;
      s.decks[a.deck].layers = a.layers.filter((l) => l && EFFECTS[l.effect]).slice(0, 32).map((l) => ({ ...newLayer(l.effect), ...clone(l), params: { ...defaultParams(l.effect), ...clone(l.params || {}) } }));
      break;
    }
    case 'setStartup':
      if (a.key === 'action' && STARTUP_ACTIONS.some(([k]) => k === a.value)) s.startup.action = a.value;
      if (a.key === 'place') s.startup.place = Math.max(0, Math.min(PLACES - 1, a.value | 0));
      if (a.key === 'output') s.startup.output = !!a.value;
      if (a.key === 'rec') s.startup.rec = String(a.value || '').slice(0, 130);
      break;
    case 'addSched':
      if (s.schedule.length < 200) s.schedule.push(newSchedEvent(a.event || {}));
      break;
    case 'setSched': {
      const e = s.schedule[a.index | 0];
      if (!e) break;
      if (a.key === 'on') e.on = !!a.value;
      if (a.key === 'time' && parseTime(a.value) != null) e.time = a.value;
      if (a.key === 'action' && SCHED_ACTIONS.some(([k]) => k === a.value)) e.action = a.value;
      if (a.key === 'place') e.place = Math.max(0, Math.min(PLACES - 1, a.value | 0));
      if (a.key === 'fade') e.fade = Math.max(0, Math.min(60, Number(a.value) || 0));
      if (a.key === 'zone') e.zone = String(a.value || '');
      if (a.key === 'days' && Array.isArray(a.value)) e.days = [...new Set(a.value.map((d) => d | 0).filter((d) => d >= 0 && d < 7))].sort();
      break;
    }
    case 'removeSched':
      s.schedule.splice(a.index | 0, 1);
      break;
    case 'removeLayer':
      s.decks[a.deck].layers = s.decks[a.deck].layers.filter((l) => l.id !== a.id);
      break;
    case 'moveLayer': {
      const L = s.decks[a.deck].layers, i = L.findIndex((l) => l.id === a.id), j = i + a.dir;
      if (i >= 0 && j >= 0 && j < L.length) [L[i], L[j]] = [L[j], L[i]];
      break;
    }
    case 'setLayer': {
      const l = findLayer(s, a.deck, a.id);
      if (!l) break;
      if (a.key === 'effect' && EFFECTS[a.value]) { l.effect = a.value; l.params = defaultParams(a.value); }
      else if (['opacity', 'blend', 'on', 'beat', 'tempo'].includes(a.key)) l[a.key] = a.value;
      break;
    }
    case 'setLayerMap': { // مكان الطبقة: بيتبعت كامل
      const l = findLayer(s, a.deck, a.id);
      if (l) l.map = normMap(a.map);
      break;
    }
    case 'setCard':
      s.card = normCard(a.card);
      break;
    case 'setRemote':
      if (a.key === 'osc') s.remote.osc = !!a.value;
      if (a.key === 'oscPort') s.remote.oscPort = Math.max(1, Math.min(65535, a.value | 0)) || 8000;
      break;
    case 'setVideo':
      s.video = normVideo({ ...s.video, ...(a.video || {}) });
      break;
    case 'setLayerDepth': {
      const l = findLayer(s, a.deck, a.id);
      if (l) l.depth = normDepth(a.depth);
      break;
    }
    case 'setFilters': {
      const l = findLayer(s, a.deck, a.id);
      if (l) l.filters = normFilters(a.filters);
      break;
    }
    case 'setTransition':
      if (a.key === 'type' && TRANSITIONS.some(([k]) => k === a.value)) s.transition.type = a.value;
      if (a.key === 'soft') s.transition.soft = Math.max(0.01, Math.min(1, Number(a.value) || 0.2));
      break;
    case 'savePreset': {
      if (!EFFECTS[a.effect] || !a.params || typeof a.params !== 'object') break;
      const list = (s.presets[a.effect] ||= []);
      const name = String(a.name || `إعداد ${list.length + 1}`).slice(0, 40);
      const i = list.findIndex((x) => x.name === name);
      const entry = { name, params: clone(a.params) };
      if (i >= 0) list[i] = entry; else list.push(entry);
      break;
    }
    case 'removePreset': {
      const list = s.presets[a.effect];
      if (list) list.splice(a.index | 0, 1);
      if (list && !list.length) delete s.presets[a.effect];
      break;
    }
    case 'applyPreset': {
      const l = findLayer(s, a.deck, a.id);
      const pr = l && s.presets[l.effect] && s.presets[l.effect][a.index | 0];
      if (pr) l.params = { ...defaultParams(l.effect), ...clone(pr.params) };
      break;
    }
    case 'setParam': {
      const l = findLayer(s, a.deck, a.id);
      if (l) l.params[a.key] = a.value;
      break;
    }
    case 'copyDeck':
      // الأرقام الجديدة بتيجي مع الإجراء، علشان الواجهة والمحرّك يبقوا متفقين على نفس الطبقات
      s.decks[a.to] = clone(s.decks[a.from]);
      s.decks[a.to].layers.forEach((l, i) => (l.id = (Array.isArray(a.ids) && typeof a.ids[i] === 'string' && a.ids[i]) || `${l.id}${a.to}`));
      break;
    case 'importPlaces': { // مشاهد من ملف تاني بتتحط في الخانات الفاضية بالترتيب
      for (const sc of (Array.isArray(a.scenes) ? a.scenes : [])) {
        if (!sc || !Array.isArray(sc.layers)) continue;
        const i = s.storage.findIndex((p) => !p);
        if (i < 0) break;
        s.storage[i] = { name: String(sc.name || `مشهد ${i + 1}`).slice(0, 60), layers: clone(sc.layers.filter((l) => l && EFFECTS[l.effect])) };
      }
      break;
    }
    case 'addZone':
      if (s.zones.length < 16) s.zones.push(newZone(s, a.zone));
      break;
    case 'setZone': {
      const z = s.zones.find((x) => x.id === a.id);
      if (!z) break;
      if (['x', 'y', 'w', 'h'].includes(a.key)) z[a.key] = Math.max(a.key === 'w' || a.key === 'h' ? 1 : 0, Math.min(1024, a.value | 0));
      if (a.key === 'place') z.place = Math.max(-1, Math.min(PLACES - 1, a.value | 0));
      if (a.key === 'fade') z.fade = Math.max(0, Math.min(60, Number(a.value) || 0));
      if (a.key === 'on') z.on = !!a.value;
      if (a.key === 'name') z.name = String(a.value || '').slice(0, 40);
      break;
    }
    case 'removeZone':
      s.zones = s.zones.filter((z) => z.id !== a.id);
      break;
    case 'savePlace':
      s.storage[a.place] = { name: a.name || `مشهد ${a.place + 1}`, layers: clone(s.decks[a.deck].layers) };
      break;
    case 'loadPlace': {
      const pl = s.storage[a.place];
      if (pl) s.decks[a.deck] = { layers: clone(pl.layers) };
      break;
    }
    case 'clearPlace':
      s.storage[a.place] = null;
      break;
    case 'renamePlace':
      if (s.storage[a.place]) s.storage[a.place].name = a.name;
      break;
    case 'addSegment':
      s.patch.segments.push({ ...newSegment(), ...a.seg });
      break;
    case 'setSegment': {
      const g = s.patch.segments.find((x) => x.id === a.id);
      if (g) g[a.key] = a.value;
      break;
    }
    case 'removeSegment':
      s.patch.segments = s.patch.segments.filter((x) => x.id !== a.id);
      break;
    case 'autoPatch':
      s.patch.segments = [newSegment({
        id: a.id, w: s.matrix.w, h: s.matrix.h * (s.matrix.d || 1), protocol: a.protocol || 'artnet',
        ip: a.protocol === 'sacn' ? '' : '255.255.255.255', universe: a.protocol === 'sacn' ? 1 : 0,
      })];
      break;
    case 'setOutput':
      s.output[a.key] = a.value;
      break;
    case 'setInput':
      s.input[a.key] = a.value;
      break;
    case 'setMidi':
      s.midi = Array.isArray(a.midi) ? a.midi : [];
      break;
    case 'setCueUnit':
      s.cueUnit = a.value === 'beats' ? 'beats' : 'sec';
      break;
    case 'setTimeline':
      if (['source', 'offset', 'song'].includes(a.key)) s.timeline[a.key] = a.value;
      break;
    case 'addTlEvent':
      s.timeline.events.push({ id: a.id || uid(), t: Math.max(0, +a.t || 0), place: a.place | 0, fade: +a.fade || 0 });
      s.timeline.events.sort((x, y) => x.t - y.t);
      break;
    case 'setTlEvent': {
      const e = s.timeline.events.find((x) => x.id === a.id);
      if (e && ['t', 'place', 'fade'].includes(a.key)) e[a.key] = +a.value || 0;
      s.timeline.events.sort((x, y) => x.t - y.t);
      break;
    }
    case 'removeTlEvent':
      s.timeline.events = s.timeline.events.filter((x) => x.id !== a.id);
      break;
    case 'clearTimeline':
      s.timeline.events = [];
      break;
    case 'addCue':
      s.cues.push({ place: a.place ?? 0, fade: 2, hold: 5 });
      break;
    case 'setCue':
      if (s.cues[a.index]) s.cues[a.index][a.key] = a.value;
      break;
    case 'removeCue':
      s.cues.splice(a.index, 1);
      break;
    case 'moveCue': {
      const i = a.index, j = i + a.dir;
      if (j >= 0 && j < s.cues.length) [s.cues[i], s.cues[j]] = [s.cues[j], s.cues[i]];
      break;
    }
    default:
      return s;
  }
  return s;
}
