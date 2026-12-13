// أدوات النصوص واللافتات — مشتركة بين المحرّك والواجهة
// - صور النص (bitmap) بتترسم في المتصفح (علشان تشكيل الحروف العربي)، والمحرّك بيحركها
// - الساعة: المتصفح بيرسم "قطع" (أرقام، أسماء الشهور، الصلوات) مرة واحدة،
//   والمحرّك بيركّبها كل ثانية — فتفضل الساعة شغالة حتى لو مفيش واجهة مفتوحة

// ---------- الخطوط المدمجة ----------
export const FONTS = [
  ['cairo', 'Cairo'], ['tajawal', 'Tajawal'], ['changa', 'Changa'], ['lalezar', 'Lalezar'],
  ['reemkufi', 'Reem Kufi (كوفي)'], ['amiri', 'Amiri (نسخ)'], ['system', 'خط الجهاز'],
];
const FONT_FAMILY = {
  cairo: '"AM Cairo"', tajawal: '"AM Tajawal"', changa: '"AM Changa"', lalezar: '"AM Lalezar"',
  reemkufi: '"AM Reem Kufi"', amiri: '"AM Amiri"',
};
export function fontCss(font, px) {
  const fam = FONT_FAMILY[font];
  return `bold ${px}px ${fam ? fam + ', ' : ''}"Segoe UI", Tahoma, "Noto Sans Arabic", sans-serif`;
}

export const TEXT_ANIMS = [
  ['scroll', 'شريط متحرك'], ['static', 'ثابت في النص'], ['enterstop', 'يدخل ويقف ويخرج'],
  ['typewriter', 'يظهر حرف حرف'], ['zoom', 'يكبر ويصغر'], ['wave', 'موجة'], ['blink', 'وميض'], ['up', 'يطلع لفوق'],
];
export const AREAS = [['full', 'الشاشة كلها'], ['top', 'النص اللي فوق'], ['bottom', 'النص اللي تحت']];
export const EDGES = [['none', 'بدون'], ['outline', 'إطار حوالين الحروف'], ['shadow', 'ظل']];

// الجزء من الشاشة اللي النص بيترسم فيه
export function areaRows(area, h) {
  if (area === 'top') return [0, Math.ceil(h / 2)];
  if (area === 'bottom') return [Math.ceil(h / 2), h];
  return [0, h];
}

// مفتاح صورة النص: لو اتغير يبقى لازم نرسمها تاني
export function textKey(p, h) {
  const [y0, y1] = areaRows(p.area, h);
  return JSON.stringify([p.text, p.font || 'cairo', y1 - y0, p.size ?? 0.82, p.edge || 'none']);
}

// ---------- رسم صورة النص على المصفوفة ----------
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };

// حساب الحركة: الإزاحة والتكبير وكمية الحروف الظاهرة
// tw: عرض النص على الشاشة، W/H: مساحة الرسم
export function textMotion(anim, t, speed, hold, tw, W, H, chars) {
  // السرعة السالبة (الافتراضي) = النص بيمشي لليمين، زي شريط الأخبار العربي
  const v = Math.abs(speed) || 15, right = speed <= 0;
  const center = (W - tw) / 2;
  const m = { x: center, y: 0, scale: 1, reveal: 1, wave: 0, alpha: 1 };
  switch (anim) {
    case 'static': break;
    case 'enterstop': {
      const start = right ? -tw : W, end = right ? W : -tw;
      const t1 = Math.abs(center - start) / v, t2 = Math.max(0, hold), t3 = Math.abs(end - center) / v;
      const T = t1 + t2 + t3, u = ((t % T) + T) % T;
      if (u < t1) m.x = start + (center - start) * smooth(u / t1);
      else if (u < t1 + t2) m.x = center;
      else { const k = (u - t1 - t2) / t3; m.x = center + (end - center) * k * k; }
      break;
    }
    case 'typewriter': {
      const cps = Math.max(1, v / 2), n = Math.max(1, chars);
      const T = n / cps + Math.max(0.5, hold) + 0.6, u = ((t % T) + T) % T;
      m.reveal = u > T - 0.6 ? 0 : Math.min(1, u * cps / n);
      break;
    }
    case 'zoom':
      m.scale = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * v / 12));
      break;
    case 'blink': {
      const ph = (t * v / 20) % 1;
      m.alpha = ph < 0.6 ? 1 : 0.08;
      break;
    }
    case 'up': {
      const span = H * 2, u = ((t * v) % span + span) % span;
      m.y = H - u;
      break;
    }
    case 'wave':
      m.wave = H * 0.12;
    // eslint-disable-next-line no-fallthrough
    default: { // scroll
      if (speed === 0) break;
      const span = tw + W;
      m.x = ((((-t * speed) % span) + span) % span) - tw;
    }
  }
  return m;
}

// يرسم صورة (fill/edge alpha) على out في صفوف [y0,y1)
// img: { w, h, fill: Uint8Array, edge: Uint8Array|null }
// pos: نتيجة textMotion، k: كام بكسل في الصورة لكل بكسل على الشاشة
// colorAt(x) → [r,g,b] لون الحروف، ec: لون الإطار، revealCol(bx) → هل العمود ظاهر
export function blitText(out, w, y0, y1, img, k, pos, colorAt, ec, revealCol) {
  const H = y1 - y0, tw = img.w / k, th = img.h / k;
  const s = pos.scale, ks = k / s;
  const cx = pos.x + tw / 2, cy = (H - th) / 2 + pos.y + th / 2;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < w; x++) {
      const wy = pos.wave ? Math.sin(x * 0.35 + pos.x * 0.2) * pos.wave : 0;
      const bx = Math.floor((x + 0.5 - cx) * ks + img.w / 2);
      const by = Math.floor((y - y0 + 0.5 - cy - wy) * ks + img.h / 2);
      if (bx < 0 || bx >= img.w || by < 0 || by >= img.h) continue;
      if (revealCol && !revealCol(bx, by)) continue;
      const j = by * img.w + bx;
      const a = (img.fill[j] / 255) * pos.alpha;
      const e = img.edge ? (img.edge[j] / 255) * pos.alpha : 0;
      if (!a && !e) continue;
      const c = colorAt(x);
      const i = (y * w + x) * 3;
      // الحرف فوق الإطار
      out[i] = c[0] * a + ec[0] * e * (1 - a);
      out[i + 1] = c[1] * a + ec[1] * e * (1 - a);
      out[i + 2] = c[2] * a + ec[2] * e * (1 - a);
    }
  }
}

// يفك صورة النص (القديمة فيها قناة واحدة، الجديدة فيها قناتين: حروف + إطار)
export function splitPlanes(bm, bytes) {
  const n = bm.w * bm.h;
  return { w: bm.w, h: bm.h, fill: bytes.subarray(0, n), edge: bytes.length >= 2 * n ? bytes.subarray(n, 2 * n) : null };
}

// وضع "حرف حرف": دالة بتقول البكسل (bx, by) من الصورة ظاهر ولا لأ
// كل سطر في الصورة معاه cuts = عرض أول 0..n حروف، والأسطر بتظهر بالترتيب
export function revealFn(bm, reveal) {
  if (reveal >= 1) return null;
  const lines = bm.lines;
  if (!lines || !lines.length) { // صورة قديمة: نكشف بالأعمدة
    const lim = bm.w * reveal;
    return bm.rtl ? (bx) => bx >= bm.w - lim : (bx) => bx < lim;
  }
  const total = lines.reduce((s, l) => s + l.cuts.length - 1, 0);
  let left = Math.floor(total * reveal + 1e-9);
  const ranges = lines.map((l) => {
    const n = Math.min(l.cuts.length - 1, Math.max(0, left)); left -= l.cuts.length - 1;
    const wd = l.cuts[n];
    return l.rtl ? [l.x1 - wd, l.x1, l.y0, l.y1] : [l.x0, l.x0 + wd, l.y0, l.y1];
  });
  return (bx, by) => {
    for (const r of ranges) if (by >= r[2] && by < r[3]) return bx >= r[0] && bx < r[1];
    return false;
  };
}

// ---------- التاريخ الهجري ----------
const islamicFmt = (() => {
  for (const cal of ['islamic-umalqura', 'islamic-civil', 'islamic']) {
    try {
      const f = new Intl.DateTimeFormat(`en-u-ca-${cal}-nu-latn`, { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
      if (f.resolvedOptions().calendar.startsWith('islamic')) return f;
    } catch { /* مش مدعوم */ }
  }
  return null;
})();

// d: تاريخ محلي، adj: تعديل بالأيام (رؤية الهلال)
export function hijriDate(d, adj = 0) {
  const u = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + (adj | 0), 12);
  if (islamicFmt) {
    const parts = islamicFmt.formatToParts(new Date(u));
    const get = (t) => Number((parts.find((p) => p.type === t) || {}).value);
    const r = { day: get('day'), month: get('month'), year: get('year') || get('relatedYear') };
    if (r.day && r.month && r.year) return r;
  }
  // حساب تقريبي (التقويم الهجري الجدولي) لو المتصفح مش بيدعم التقويم الهجري
  const jd = Math.floor(u / 86400000 + 2440587.5) + 0.5;
  const l0 = Math.floor(jd) - 1948440 + 10632, n = Math.floor((l0 - 1) / 10631), l1 = l0 - 10631 * n + 354;
  const j = Math.floor((10985 - l1) / 5316) * Math.floor((50 * l1) / 17719) + Math.floor(l1 / 5670) * Math.floor((43 * l1) / 15238);
  const l2 = l1 - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
  const month = Math.floor((24 * l2) / 709), day = l2 - Math.floor((709 * month) / 24), year = 30 * n + j - 30;
  return { day, month, year };
}

// ---------- مواقيت الصلاة (حساب فلكي) ----------
export const PRAYER_METHODS = [
  ['egypt', 'الهيئة المصرية العامة للمساحة'], ['makkah', 'أم القرى (مكة)'], ['mwl', 'رابطة العالم الإسلامي'],
  ['karachi', 'جامعة العلوم الإسلامية بكراتشي'], ['isna', 'أمريكا الشمالية (ISNA)'], ['dubai', 'دبي'], ['kuwait', 'الكويت'], ['qatar', 'قطر'],
];
const METHOD = {
  egypt: { fajr: 19.5, isha: 17.5 }, makkah: { fajr: 18.5, ishaMin: 90 }, mwl: { fajr: 18, isha: 17 },
  karachi: { fajr: 18, isha: 18 }, isna: { fajr: 15, isha: 15 }, dubai: { fajr: 18.2, isha: 18.2 },
  kuwait: { fajr: 18, isha: 17.5 }, qatar: { fajr: 18, ishaMin: 90 },
};
const rad = Math.PI / 180;
const fixA = (a) => ((a % 360) + 360) % 360, fixH = (a) => ((a % 24) + 24) % 24;

function sunPos(jd) {
  const D = jd - 2451545.0;
  const g = fixA(357.529 + 0.98560028 * D), q = fixA(280.459 + 0.98564736 * D);
  const L = fixA(q + 1.915 * Math.sin(g * rad) + 0.020 * Math.sin(2 * g * rad));
  const e = 23.439 - 0.00000036 * D;
  const RA = Math.atan2(Math.cos(e * rad) * Math.sin(L * rad), Math.cos(L * rad)) / rad / 15;
  return { decl: Math.asin(Math.sin(e * rad) * Math.sin(L * rad)) / rad, eqt: q / 15 - fixH(RA) };
}

// يرجّع الأوقات بالساعات العشرية (توقيت الجهاز المحلي) لتاريخ d
export function prayerTimes(d, lat, lon, method = 'egypt', asr = 'shafi') {
  const M = METHOD[method] || METHOD.egypt;
  const y = d.getFullYear(), mo = d.getMonth() + 1, da = d.getDate();
  const Y = mo <= 2 ? y - 1 : y, Mo = mo <= 2 ? mo + 12 : mo, A = Math.floor(Y / 100);
  const jd = Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (Mo + 1)) + da + 2 - A + Math.floor(A / 4) - 1524.5 - lon / (15 * 24);
  const midDay = (t) => fixH(12 - sunPos(jd + t).eqt);
  const angleTime = (angle, t, ccw) => {
    const { decl } = sunPos(jd + t), noon = midDay(t);
    const c = (-Math.sin(angle * rad) - Math.sin(decl * rad) * Math.sin(lat * rad)) / (Math.cos(decl * rad) * Math.cos(lat * rad));
    const tt = Math.acos(Math.max(-1, Math.min(1, c))) / rad / 15;
    return noon + (ccw ? -tt : tt);
  };
  const asrT = (factor, t) => {
    const { decl } = sunPos(jd + t);
    const angle = -Math.atan(1 / (factor + Math.tan(Math.abs(lat - decl) * rad))) / rad;
    return angleTime(angle, t);
  };
  const tz = -d.getTimezoneOffset() / 60;
  const adj = (h) => h + tz - lon / 15;
  const sunset = angleTime(0.833, 18 / 24);
  const r = {
    fajr: adj(angleTime(M.fajr, 5 / 24, true)),
    sunrise: adj(angleTime(0.833, 6 / 24, true)),
    dhuhr: adj(midDay(12 / 24)) + 1 / 60, // دقيقة احتياط بعد الزوال
    asr: adj(asrT(asr === 'hanafi' ? 2 : 1, 13 / 24)),
    maghrib: adj(sunset),
    isha: adj(M.ishaMin ? sunset + M.ishaMin / 60 : angleTime(M.isha, 18 / 24)),
  };
  for (const k in r) r[k] = fixH(r[k]);
  return r;
}

// ---------- الساعة: الكلمات والأرقام ----------
const WORDS = {
  ar: {
    am: 'ص', pm: 'م', ah: 'هـ', in: 'بعد',
    days: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
    months: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    hmonths: ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'],
    prayers: { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' },
  },
  en: {
    am: 'AM', pm: 'PM', ah: 'AH', in: 'in',
    days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    hmonths: ['Muharram', 'Safar', 'Rabi I', 'Rabi II', 'Jumada I', 'Jumada II', 'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhu al-Qi'dah", 'Dhu al-Hijjah'],
    prayers: { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' },
  },
};
export const PRAYER_KEYS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const FIVE = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export const CLOCK_MODES = [
  ['time', 'الساعة'], ['timesec', 'الساعة بالثواني'], ['date', 'التاريخ الميلادي'], ['hijri', 'التاريخ الهجري'],
  ['next', 'الصلاة الجاية ومعادها'], ['countdown', 'العد التنازلي للصلاة'], ['prayers', 'كل مواقيت الصلاة بالتناوب'],
];

// الكلمات اللي محتاجين نرسمها لكل وضع (الأرقام دايمًا موجودة)
export function clockWords(mode, lang) {
  const W = WORDS[lang] || WORDS.ar, out = [];
  if (mode === 'time' || mode === 'timesec' || mode === 'next' || mode === 'prayers') out.push(W.am, W.pm);
  if (mode === 'date') out.push(...W.days, ...W.months);
  if (mode === 'hijri') out.push(...W.hmonths, W.ah);
  if (mode === 'next' || mode === 'countdown' || mode === 'prayers') out.push(...Object.values(W.prayers));
  if (mode === 'countdown') out.push(W.in);
  return out;
}
export const DIGITS = { ar: '٠١٢٣٤٥٦٧٨٩', en: '0123456789' };
export const CLOCK_SYMBOLS = ':/';

export function clockKey(p, h) {
  const [y0, y1] = areaRows(p.area, h);
  return JSON.stringify([p.mode, p.lang, p.digits, p.font || 'cairo', y1 - y0, p.size ?? 0.82, p.edge || 'none']);
}

const pad2 = (n) => String(n).padStart(2, '0');
function fmtTime(hours, h12, sec, W) {
  let hh = Math.floor(hours), mm = Math.floor((hours - hh) * 60 + 1e-6);
  if (mm >= 60) { mm -= 60; hh++; }
  hh %= 24;
  let s = '';
  if (h12) { const ap = hh < 12 ? W.am : W.pm; const h = hh % 12 || 12; s = `${h}:${pad2(mm)}`; return sec != null ? [`${s}:${pad2(sec)}`, ap] : [s, ap]; }
  s = `${pad2(hh)}:${pad2(mm)}`;
  return [sec != null ? `${s}:${pad2(sec)}` : s];
}

// الكلمات/الأرقام اللي هتظهر دلوقتي — "رقم" بيترسم من الشمال لليمين حتى في العربي
// يرجّع [{ word }, { num: '12:05' }, ...] بترتيب القراءة
export function clockRuns(p, now) {
  const W = WORDS[p.lang] || WORDS.ar, h12 = p.h12 !== false;
  const num = (s) => ({ num: String(s) }), word = (s) => ({ word: s });
  const hrs = now.getHours() + now.getMinutes() / 60;
  switch (p.mode) {
    case 'timesec': return fmtTime(hrs, h12, now.getSeconds(), W).map((s, i) => (i ? word(s) : num(s)));
    case 'date':
      return [word(W.days[now.getDay()]), num(now.getDate()), word(W.months[now.getMonth()]), num(now.getFullYear())];
    case 'hijri': {
      const d = hijriDate(now, p.hadj);
      return [num(d.day), word(W.hmonths[d.month - 1] || ''), num(d.year), word(W.ah)];
    }
    case 'next': case 'countdown': case 'prayers': {
      const pt = prayerTimes(now, Number(p.lat) || 0, Number(p.lon) || 0, p.method, p.asr);
      let key;
      if (p.mode === 'prayers') key = FIVE[Math.floor(now.getTime() / 1000 / Math.max(1, Number(p.cycle) || 4)) % 5];
      else key = FIVE.find((k) => pt[k] > hrs + 1e-9) || 'fajr';
      if (p.mode === 'countdown') {
        let left = pt[key] - hrs; if (left < 0) left += 24;
        const mins = Math.ceil(left * 60 - 1e-6);
        return [word(W.prayers[key]), word(W.in), num(`${Math.floor(mins / 60)}:${pad2(mins % 60)}`)];
      }
      return [word(W.prayers[key]), ...fmtTime(pt[key], h12, null, W).map((s, i) => (i ? word(s) : num(s)))];
    }
    default: return fmtTime(hrs, h12, null, W).map((s, i) => (i ? word(s) : num(s)));
  }
}

// يحوّل الكلام لقطع موجودة في الأطلس، بالترتيب من الشمال لليمين على الشاشة
// atlas: { w, h, boxes: { token: [x, w] }, space, rtl }
export function clockGlyphs(runs, atlas, digits) {
  const D = DIGITS[digits] || DIGITS.en;
  const toks = runs.map((r) => (r.word != null ? [r.word] : [...r.num].map((c) => (c >= '0' && c <= '9' ? D[+c] : c))));
  const ordered = atlas.rtl ? toks.reverse() : toks;
  const list = [];
  ordered.forEach((g, i) => {
    if (i) list.push(null); // مسافة بين الكلمات
    for (const t of g) if (atlas.boxes[t]) list.push(atlas.boxes[t]);
  });
  return list;
}
