// صفحة تحكم صغيرة للمشغّل المستقل: الحالة، التالي/السابق، إيقاف/تشغيل، السطوع
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>ArabMatrix Player</title>
<style>
:root{color-scheme:dark}body{margin:0;background:#0d0f14;color:#e6e9ef;font:16px system-ui,sans-serif}
main{max-width:560px;margin:auto;padding:16px}h1{font-size:20px;margin:0 0 4px}.muted{color:#8a93a3;font-size:14px}
.card{background:#161a22;border:1px solid #262c38;border-radius:12px;padding:14px;margin:12px 0}
.now{font-size:22px;font-weight:700}.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button{flex:1;min-width:80px;font:inherit;padding:14px 10px;border-radius:10px;border:1px solid #333b4a;background:#1f2530;color:inherit}
button.go{background:#1d6b3a;border-color:#2a8a4d}button.stop{background:#6b1d1d;border-color:#8a2a2a}
ol{padding:0 20px;margin:0}li{padding:8px 4px;border-bottom:1px solid #222834;cursor:pointer}li.on{color:#5fd38a;font-weight:700}
input[type=range]{width:100%}.err{color:#ff7a7a}
</style></head><body><main>
<h1>ArabMatrix — المشغّل المستقل</h1><div class="muted" id="card">…</div>
<div class="card"><div class="muted">دلوقتي</div><div class="now" id="now">—</div><div class="muted" id="pos" dir="ltr" style="text-align:right"></div></div>
<div class="row"><button onclick="cmd('prev')">⏮ السابق</button><button class="go" onclick="cmd('play')">▶ تشغيل</button><button class="stop" onclick="cmd('stop')">⏹ إيقاف</button><button onclick="cmd('next')">التالي ⏭</button></div>
<div class="card"><div class="row"><span>السطوع</span><b id="bv"></b></div><input id="br" type="range" min="0" max="100" onchange="cmd('brightness',this.value/100)"></div>
<div class="card"><div class="row"><b>رفع كارت (ملف zip من البرنامج)</b></div>
<div class="row" style="margin-top:8px"><input type="file" id="zip" accept=".zip,application/zip" style="flex:1"><button onclick="upload()" style="flex:0">⬆ رفع</button></div>
<progress id="up" max="1" value="0" style="width:100%;display:none"></progress><div class="muted" id="upmsg"></div>
<div class="row" id="forgetRow" style="display:none;margin-top:8px"><span class="muted" style="flex:1">الكارت ده مرفوع على الجهاز</span><button onclick="if(confirm('مسح الكارت المرفوع؟'))cmd('forget')" style="flex:0">🗑 مسح</button></div></div>
<div class="card"><ol id="list"></ol></div>
<div class="muted" id="stat"></div>
</main><script>
let pin = localStorage.getItem('am-pin') || '';
const $ = (id) => document.getElementById(id);
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
async function call(url, opt) {
  const r = await fetch(url, { ...opt, headers: { 'x-pin': pin } });
  if (r.status === 401) { pin = prompt('الرقم السري') || ''; localStorage.setItem('am-pin', pin); return null; }
  return r.json();
}
async function cmd(c, v) { await call('/cmd?c=' + c + (v !== undefined ? '&v=' + v : ''), { method: 'POST' }); refresh(); }
async function refresh() {
  const s = await call('/status'); if (!s) return;
  $('card').textContent = s.card ? s.card.name + ' · ' + s.items.length + ' عرض' + (s.card.schedule ? ' · ' + s.card.schedule + ' ميعاد' : '') : 'مفيش كارت — حط الكارت أو الفلاشة';
  const it = s.items[s.index];
  $('now').textContent = s.playing && it ? (s.index + 1) + '. ' + it.name : ({ end: 'خلص', schedule: 'موقوف بالمواعيد', stopped: 'موقوف', 'no card': 'مفيش كارت', 'card removed': 'الكارت اتشال', waiting: 'مستني' })[s.reason] || s.reason || '—';
  $('pos').textContent = s.playing && it ? fmt(s.pos) + ' / ' + fmt(it.seconds) : '';
  if (document.activeElement !== $('br')) $('br').value = Math.round(s.brightness * 100);
  $('bv').textContent = Math.round(s.brightness * 100) + '%';
  $('list').replaceChildren(...s.items.map((x, i) => { const li = document.createElement('li'); const t = document.createElement('bdi'); t.dir = 'ltr'; t.textContent = fmt(x.seconds) + (x.repeat !== 1 ? ' ×' + (x.repeat || '∞') : ''); li.append(x.name + ' — ', t); li.className = s.playing && i === s.index ? 'on' : ''; li.onclick = () => cmd('play', i); return li; }));
  $('forgetRow').style.display = s.uploaded ? '' : 'none';
  $('stat').innerHTML = s.packets + ' packets' + (s.error ? ' · <span class="err"></span>' : '');
  if (s.error) $('stat').querySelector('.err').textContent = s.error;
}
function upload() {
  const f = $('zip').files[0]; if (!f) return;
  const x = new XMLHttpRequest();
  x.open('POST', '/upload'); x.setRequestHeader('x-pin', pin);
  $('up').style.display = ''; $('upmsg').textContent = 'جاري الرفع…';
  x.upload.onprogress = (e) => { if (e.lengthComputable) { $('up').value = e.loaded / e.total; if (e.loaded === e.total) $('upmsg').textContent = 'جاري الفك والتأكد من الكارت…'; } };
  x.onload = () => { $('up').style.display = 'none'; let r = {}; try { r = JSON.parse(x.responseText); } catch {}
    if (x.status === 401) { pin = prompt('الرقم السري') || ''; localStorage.setItem('am-pin', pin); $('upmsg').textContent = ''; return; }
    $('upmsg').textContent = r.ok ? '✔ الكارت اترفع: ' + r.name : '✗ ' + (r.error || x.status); $('zip').value = ''; refresh(); };
  x.onerror = () => { $('up').style.display = 'none'; $('upmsg').textContent = '✗ الاتصال وقع'; };
  x.send(f);
}
refresh(); setInterval(refresh, 1000);
</script></body></html>`;

const MAX_UPLOAD = 8 * 1024 ** 3;

export function startWeb(player, { port = 8090, host = '0.0.0.0', getPin = () => '', log = () => {}, onUpload = null, onForget = null, extra = () => ({}), tmpDir = os.tmpdir() } = {}) {
  let uploading = false;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    const pin = getPin();
    if (pin && req.headers['x-pin'] !== pin && u.searchParams.get('pin') !== pin) { res.writeHead(401); return res.end('{}'); }
    // من صفحة لموقع تاني: ممنوع
    const site = req.headers['sec-fetch-site'];
    if (site && !['same-origin', 'none'].includes(site)) { res.writeHead(403); return res.end('{}'); }
    const origin = req.headers.origin;
    if (origin && origin !== 'null') { try { if (new URL(origin).host !== req.headers.host) { res.writeHead(403); return res.end('{}'); } } catch { res.writeHead(403); return res.end('{}'); } }
    res.setHeader('content-type', 'application/json');
    if (u.pathname === '/status') return res.end(JSON.stringify({ ...player.status(), ...extra() }));
    if (u.pathname === '/upload' && req.method === 'POST' && onUpload) {
      const fail = (code, error) => { if (!res.headersSent) { res.writeHead(code); res.end(JSON.stringify({ ok: false, error })); } };
      if (uploading) { req.resume(); return fail(409, 'upload already running'); }
      if (Number(req.headers['content-length']) > MAX_UPLOAD) { req.resume(); return fail(413, 'file too big'); }
      uploading = true;
      const tmp = path.join(tmpDir, `.upload-${process.pid}.zip`);
      const out = fs.createWriteStream(tmp);
      let n = 0, aborted = false;
      const done = () => { uploading = false; fs.rm(tmp, { force: true }, () => {}); };
      req.on('data', (c) => { n += c.length; if (n > MAX_UPLOAD && !aborted) { aborted = true; req.unpipe(out); out.destroy(); fail(413, 'file too big'); done(); req.destroy(); } });
      req.on('aborted', () => { aborted = true; out.destroy(); done(); });
      req.pipe(out);
      out.on('error', (e) => { if (!aborted) { aborted = true; fail(500, e.message); done(); } });
      out.on('finish', async () => {
        if (aborted) return;
        try { const r = await onUpload(tmp); res.end(JSON.stringify({ ok: true, name: r.name })); log(`card uploaded: ${r.name}`); }
        catch (e) { fail(400, e.message); log(`upload failed: ${e.message}`); }
        finally { done(); }
      });
      return;
    }
    if (u.pathname === '/cmd') {
      const c = u.searchParams.get('c'), v = u.searchParams.get('v');
      if (c === 'next') player.next();
      else if (c === 'prev') player.prev();
      else if (c === 'stop') player.stop('stopped');
      else if (c === 'play') player.play(v != null ? Number(v) | 0 : player.index);
      else if (c === 'brightness') player.setBrightness(v);
      else if (c === 'forget' && onForget) onForget();
      else { res.writeHead(404); return res.end('{}'); }
      return res.end(JSON.stringify({ ok: true }));
    }
    res.writeHead(404); res.end('{}');
  });
  server.on('error', (e) => log(`web: ${e.message}`));
  server.listen(port, host);
  return server;
}
