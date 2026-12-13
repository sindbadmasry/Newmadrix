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
    this.fails = new Map(); // ip -> { n, until }
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (d && d.salt && d.hash) this.data = { salt: d.salt, hash: d.hash, tokens: Array.isArray(d.tokens) ? d.tokens : [] };
    } catch { /* مفيش كلمة سر */ }
  }

  get enabled() { return !!this.data; }

  save() {
    try {
      if (!this.data) { fs.rmSync(this.file, { force: true }); return; }
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data), { mode: 0o600 });
    } catch { /* نكمل حتى لو الحفظ فشل */ }
  }

  static hash(password, salt) {
    return crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 32).toString('hex');
  }

  // كلمة سر فاضية = إلغاء الحماية. أي تغيير بيلغي كل التذاكر القديمة
  setPassword(password) {
    password = String(password || '');
    if (!password) this.data = null;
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
    const now = Date.now();
    if (f && f.until > now) return { ok: false, wait: Math.ceil((f.until - now) / 1000) };
    if (typeof token === 'string' && token && this.hasToken(token)) return { ok: true, token };
    if (typeof password === 'string' && password) {
      const want = Buffer.from(this.data.hash, 'hex');
      const got = Buffer.from(Auth.hash(password, this.data.salt), 'hex');
      if (crypto.timingSafeEqual(want, got)) {
        this.fails.delete(ip);
        const t = crypto.randomBytes(24).toString('hex');
        this.data.tokens.push(t);
        if (this.data.tokens.length > MAX_TOKENS) this.data.tokens.shift();
        this.save();
        return { ok: true, token: t };
      }
      const n = (f && f.until <= now && f.n >= MAX_FAILS ? 0 : f?.n || 0) + 1;
      this.fails.set(ip, { n, until: n >= MAX_FAILS ? now + LOCK_MS : 0 });
      if (this.fails.size > 1000) this.fails.clear();
      return { ok: false, wait: n >= MAX_FAILS ? LOCK_MS / 1000 : 0 };
    }
    return { ok: false, wait: 0 };
  }

  hasToken(token) {
    if (!this.data || typeof token !== 'string' || !token) return false;
    const b = Buffer.from(token);
    return this.data.tokens.some((t) => t.length === token.length && crypto.timingSafeEqual(Buffer.from(t), b));
  }
}
