// كارت التشغيل المستقل (SD / فلاشة): مشترك بين البرنامج (اللي بيصدّر) والمشغّل المستقل (اللي بيشغّل)
//
// شكل الكارت:
//   ARABMATRIX/config.json        الإعدادات وقائمة التشغيل
//   ARABMATRIX/shows/*.amrec      العروض (تسجيلات DMX جاهزة)
import { parseTime } from './schedule.js';

export const CARD_DIR = 'ARABMATRIX';
export const CARD_KIND = 'arabmatrix-card';

// ---------- إعدادات التصدير (محفوظة في العرض: show.card) ----------
// item: { type: 'scene'|'cues'|'rec', place, rec, seconds, cycles, repeat, name }
export const CARD_ITEM_TYPES = [['scene', 'مشهد من البنك'], ['cues', 'قائمة التشغيل'], ['rec', 'تسجيل جاهز']];
export const CARD_MODES = [['sequence', 'بالترتيب'], ['single', 'عرض واحد متكرر']];

const num = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const str = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : '');

export function normCardItem(it) {
  it = it || {};
  const type = CARD_ITEM_TYPES.some(([k]) => k === it.type) ? it.type : 'scene';
  return {
    type, name: str(it.name),
    place: num(it.place, 0, 0, 9999) | 0, rec: str(it.rec, 200),
    seconds: num(it.seconds, 60, 1, 6 * 3600), cycles: num(it.cycles, 1, 1, 100) | 0,
    repeat: num(it.repeat, 1, 0, 1000) | 0, // 0 = بلا نهاية
  };
}

export function normCard(c) {
  c = c || {};
  return {
    name: str(c.name, 60) || 'عرض',
    items: (Array.isArray(c.items) ? c.items : []).slice(0, 200).map(normCardItem),
    mode: c.mode === 'single' ? 'single' : 'sequence',
    loop: c.loop !== false, autostart: c.autostart !== false,
    startItem: num(c.startItem, 0, 0, 199) | 0,
    brightness: num(c.brightness, 1, 0, 1),
    schedule: !!c.schedule, // ينقل جدول المواعيد للكارت
    remap: c.remap && typeof c.remap === 'object' && !Array.isArray(c.remap)
      ? Object.fromEntries(Object.entries(c.remap).filter(([k, v]) => typeof k === 'string' && typeof v === 'string').slice(0, 64).map(([k, v]) => [k.slice(0, 64), v.trim().slice(0, 64)]))
      : {},
    pin: str(c.pin, 32), webPort: num(c.webPort, 8090, 1, 65535) | 0, oscPort: num(c.oscPort, 0, 0, 65535) | 0,
  };
}

// ---------- ملف الكارت (config.json) ----------
export const CARD_ACTIONS = ['play', 'stop', 'resume'];

export function normCardConfig(c) {
  if (!c || c.kind !== CARD_KIND) throw new Error('not an ArabMatrix card (config.json)');
  if ((c.version | 0) > 1) throw new Error(`card version ${c.version} is newer than this player`);
  const items = (Array.isArray(c.items) ? c.items : []).map((it, i) => ({
    name: str(it.name) || `#${i + 1}`,
    file: str(it.file, 300).replace(/\\/g, '/'),
    seconds: num(it.seconds, 0, 0, 1e7),
    repeat: num(it.repeat, 1, 0, 1000) | 0,
  })).filter((it) => it.file && !it.file.split('/').includes('..'));
  if (!items.length) throw new Error('the card has no shows');
  return {
    kind: CARD_KIND, version: 1, name: str(c.name, 60) || 'ArabMatrix', created: str(c.created, 40),
    items, mode: c.mode === 'single' ? 'single' : 'sequence', loop: c.loop !== false, autostart: c.autostart !== false,
    startItem: Math.min(items.length - 1, num(c.startItem, 0, 0, 1e4) | 0),
    brightness: num(c.brightness, 1, 0, 1),
    schedule: (Array.isArray(c.schedule) ? c.schedule : []).filter((e) => e && CARD_ACTIONS.includes(e.action) && parseTime(e.time) != null && Array.isArray(e.days))
      .map((e) => ({ days: e.days.map((d) => d | 0).filter((d) => d >= 0 && d <= 6), time: e.time, action: e.action, item: num(e.item, 0, 0, items.length - 1) | 0 })),
    outputs: {
      remap: c.outputs && c.outputs.remap && typeof c.outputs.remap === 'object' ? c.outputs.remap : {},
      sacnPriority: num(c.outputs && c.outputs.sacnPriority, 100, 0, 200),
    },
    web: { port: num(c.web && c.web.port, 8090, 0, 65535) | 0, pin: str(c.web && c.web.pin, 32) },
    osc: { port: num(c.osc && c.osc.port, 0, 0, 65535) | 0 },
  };
}

// جدول الكارت: الأحداث اللي ميعادها الدقيقة دي
export function cardDue(schedule, d) {
  const m = d.getHours() * 60 + d.getMinutes(), day = d.getDay();
  return schedule.filter((e) => e.days.includes(day) && parseTime(e.time) === m);
}
// آخر حدث كان المفروض يحصل قبل دلوقتي (خلال أسبوع) — للتشغيل بعد انقطاع الكهربا
export function cardLastEvent(schedule, d) {
  let best = null, bestAgo = Infinity;
  const nowM = d.getDay() * 1440 + d.getHours() * 60 + d.getMinutes();
  for (const e of schedule) for (const day of e.days) {
    const ago = (nowM - (day * 1440 + parseTime(e.time)) + 7 * 1440) % (7 * 1440);
    if (ago < bestAgo) { bestAgo = ago; best = e; }
  }
  return best;
}

// يحوّل جدول مواعيد البرنامج لجدول الكارت (حسب العروض اللي اتصدّرت)
export function cardScheduleFrom(showSchedule, items) {
  const out = [];
  for (const e of showSchedule || []) {
    if (!e || e.on === false || parseTime(e.time) == null) continue;
    let ev = null;
    if (e.action === 'place') { const i = items.findIndex((it) => it.type === 'scene' && it.place === (e.place | 0)); if (i >= 0) ev = { action: 'play', item: i }; }
    else if (e.action === 'cues') { const i = items.findIndex((it) => it.type === 'cues'); if (i >= 0) ev = { action: 'play', item: i }; }
    else if (['blackout', 'outputOff', 'cueStop'].includes(e.action)) ev = { action: 'stop', item: 0 };
    else if (['unblackout', 'outputOn'].includes(e.action)) ev = { action: 'resume', item: 0 };
    if (ev) out.push({ days: e.days, time: e.time, ...ev });
  }
  return out;
}
