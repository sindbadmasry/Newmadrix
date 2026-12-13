// كلمة سر التحكم من الأجهزة التانية على الشبكة
// الجهاز اللي شغال عليه البرنامج مش محتاج كلمة سر أبدًا
// كلمة السر بتتخزن مشفّرة (scrypt + salt)، والأجهزة اللي دخلت بتاخد "تذكرة" تفضل شغالة لحد ما كلمة السر تتغير
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_FAILS = 5, LOCK_MS = 60_000, MAX_TOKENS = 64;

export class Auth {
  constructor(file) {
    this.file = file;
    this.data = null; // { salt, hash, tokens: [] }
    this.lock = null; // وضع العرض فقط: { salt, hash } — موجود = مقفول
    this.fails = new Map(); // ip -> { n, until }
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      const pw = d && (d.pass || (d.salt ? d : null));
      if (pw && pw.salt && pw.hash) this.data = { salt: pw.salt, hash: pw.hash, tokens: Array.isArray(pw.tokens) ? pw.tokens : [] };
      if (d && d.lock && d.lock.salt && d.lock.hash) this.lock = { salt: d.lock.salt, hash: d.lock.hash };
    } catch { /* مفيش كلمة سر */ }
  }

  get locked() { return !!this.lock; }

  // قفل التعديل برقم سري (أي جهاز داخل يقدر يقفل)
  setLock(pin) {
    pin = String(pin || '');
    if (pin.length < 4) return false;
    const salt = crypto.randomBytes(16).toString('hex');
    this.lock = { salt, hash: Auth.hash(pin, salt) };
    this.save();
    return true;
  }

  // فتح القفل: نفس حماية المحاولات الغلط بتاعة كلمة السر
  unlock(ip, pin) {
    if (!this.lock) return { ok: true };
    const r = this.check(ip, pin, this.lock);
    if (r.ok) { this.lock = null; this.save(); }
    return r;
  }

  check(ip, secret, rec) {
    const now = Date.now(), f = this.fails.get(ip);
    if (f && f.until > now) return { ok: false, wait: Math.ceil((f.until - now) / 1000) };
    if (typeof secret !== 'string' || !secret) return { ok: false, wait: 0 };
    const want = Buffer.from(rec.hash, 'hex'), got = Buffer.from(Auth.hash(secret, rec.salt), 'hex');
    if (crypto.timingSafeEqual(want, got)) { this.fails.delete(ip); return { ok: true }; }
    const n = (f && f.until <= now && f.n >= MAX_FAILS ? 0 : f?.n || 0) + 1;
    this.fails.set(ip, { n, until: n >= MAX_FAILS ? now + LOCK_MS : 0 });
    if (this.fails.size > 1000) this.fails.clear();
    return { ok: false, wait: n >= MAX_FAILS ? LOCK_MS / 1000 : 0 };
  }

  get enabled() { return !!this.data; }

  save() {
    try {
      if (!this.data && !this.lock) { fs.rmSync(this.file, { force: true }); return; }
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ pass: this.data, lock: this.lock }), { mode: 0o600 });
    } catch { /* نكمل حتى لو الحفظ فشل */ }
  }

  static hash(password, salt) {
    return crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 32).toString('hex');
  }

  // كلمة سر فاضية = إلغاء الحماية. أي تغيير بيلغي كل التذاكر القديمة
  setPassword(password) {
    password = String(password || '');
    if (!password) this.data = null; // القفل (لو موجود) بيفضل زي ما هو
    else {
      const salt = crypto.randomBytes(16).toString('hex');
      this.data = { salt, hash: Auth.hash(password, salt), tokens: [] };
    }
    this.save();
  }

  // يرجّع { ok, token } أو { ok:false, wait } لو الجهاز اتقفل مؤقتًا
  login(ip, { password, token } = {}) {
    if (!this.data) return { ok: true };
    const f = this.fails.get(ip);
    if (f && f.until > Date.now()) return { ok: false, wait: Math.ceil((f.until - Date.now()) / 1000) };
    if (typeof token === 'string' && token && this.hasToken(token)) return { ok: true, token };
    if (typeof password !== 'string' || !password) return { ok: false, wait: 0 };
    const r = this.check(ip, password, this.data);
    if (!r.ok) return r;
    const t = crypto.randomBytes(24).toString('hex');
    this.data.tokens.push(t);
    if (this.data.tokens.length > MAX_TOKENS) this.data.tokens.shift();
    this.save();
    return { ok: true, token: t };
  }

  hasToken(token) {
    if (!this.data || typeof token !== 'string' || !token) return false;
    const b = Buffer.from(token);
    return this.data.tokens.some((t) => t.length === token.length && crypto.timingSafeEqual(Buffer.from(t), b));
  }
}
