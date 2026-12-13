// جدول المواعيد الأسبوعي — مشترك بين المحرّك (اللي بينفّذ) والواجهة (اللي بتعرض الحدث الجاي)
// كل حدث: { id, on, days: [0..6] (0 = الأحد), time: 'HH:MM', action, place, fade }
// الوقت من ساعة الجهاز اللي شغال عليه البرنامج

export const SCHED_ACTIONS = [
  ['place', 'تشغيل مشهد'], ['zone', 'تغيير مشهد منطقة'], ['cues', 'تشغيل قائمة التشغيل'], ['cueStop', 'إيقاف قائمة التشغيل'],
  ['blackout', 'إطفاء كامل'], ['unblackout', 'رجوع النور'], ['outputOn', 'بدء الإرسال'], ['outputOff', 'إيقاف الإرسال'],
];
export const DAY_NAMES = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

export const STARTUP_ACTIONS = [
  ['none', 'يكمل اللي كان شغال'], ['schedule', 'اللي المفروض شغال حسب الجدول'], ['place', 'تشغيل مشهد'], ['cues', 'تشغيل قائمة التشغيل'],
  ['recording', 'تشغيل تسجيل (متكرر)'],
];

// كل نوع حدث بيأثر على حاجة واحدة؛ عند التشغيل بنطبق آخر حدث من كل مجموعة
const GROUP = { zone: 'zone', place: 'content', cues: 'content', cueStop: 'content', blackout: 'light', unblackout: 'light', outputOn: 'output', outputOff: 'output' };

export function parseTime(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
}

export function newSchedEvent(over = {}) {
  return { id: Math.random().toString(36).slice(2, 10), on: true, days: [0, 1, 2, 3, 4, 5, 6], time: '18:00', action: 'place', place: 0, fade: 2, ...over };
}

const valid = (e) => e && e.on !== false && GROUP[e.action] && parseTime(e.time) != null && Array.isArray(e.days) && e.days.length;

// الأحداث اللي ميعادها الدقيقة دي بالظبط
export function dueEvents(schedule, now) {
  const min = now.getHours() * 60 + now.getMinutes(), day = now.getDay();
  return (schedule || []).filter((e) => valid(e) && e.days.includes(day) && parseTime(e.time) === min);
}

// كل مرة الحدث حصل أو هيحصل، في نطاق ±7 أيام من دلوقتي (بالترتيب)
function occurrences(schedule, now, dir) {
  const out = [];
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let k = 0; k <= 7; k++) {
    const d = new Date(base); d.setDate(base.getDate() + dir * k);
    for (const e of schedule || []) {
      if (!valid(e) || !e.days.includes(d.getDay())) continue;
      const m = parseTime(e.time), at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60);
      if (dir < 0 ? at <= now : at > now) out.push({ at, e });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// بعد ما البرنامج يفتح (مثلاً بعد ما النور قطع): آخر حدث من كل مجموعة، بالترتيب
export function catchUpEvents(schedule, now) {
  const last = new Map();
  // كل منطقة مجموعة لوحدها
  for (const o of occurrences(schedule, now, -1)) last.set(o.e.action === 'zone' ? `zone:${o.e.zone}` : GROUP[o.e.action], o);
  return [...last.values()].sort((a, b) => a.at - b.at).map((o) => o.e);
}

export function nextEvent(schedule, now) {
  return occurrences(schedule, now, 1)[0] || null;
}
