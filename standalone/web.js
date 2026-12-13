// صفحة تحكم صغيرة للمشغّل المستقل: الحالة، التالي/السابق، إيقاف/تشغيل، السطوع
import http from 'node:http';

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
<div class="card"><div class="muted">دلوقتي</div><div class="now" id="now">—</div><div class="muted" id="pos"></div></div>
<div class="row"><button onclick="cmd('prev')">⏮ السابق</button><button class="go" onclick="cmd('play')">▶ تشغيل</button><button class="stop" onclick="cmd('stop')">⏹ إيقاف</button><button onclick="cmd('next')">التالي ⏭</button></div>
<div class="card"><div class="row"><span>السطوع</span><b id="bv"></b></div><input id="br" type="range" min="0" max="100" onchange="cmd('brightness',this.value/100)"></div>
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
  $('list').replaceChildren(...s.items.map((x, i) => { const li = document.createElement('li'); li.textContent = x.name + ' — ' + fmt(x.seconds) + (x.repeat !== 1 ? ' ×' + (x.repeat || '∞') : ''); li.className = s.playing && i === s.index ? 'on' : ''; li.onclick = () => cmd('play', i); return li; }));
  $('stat').innerHTML = s.packets + ' packets' + (s.error ? ' · <span class="err"></span>' : '');
  if (s.error) $('stat').querySelector('.err').textContent = s.error;
}
refresh(); setInterval(refresh, 1000);
</script></body></html>`;

export function startWeb(player, { port = 8090, host = '0.0.0.0', getPin = () => '', log = () => {} } = {}) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    const pin = getPin();
    if (pin && req.headers['x-pin'] !== pin && u.searchParams.get('pin') !== pin) { res.writeHead(401); return res.end('{}'); }
    // من صفحة لموقع تاني: ممنوع
    const site = req.headers['sec-fetch-site'];
    if (site && !['same-origin', 'none'].includes(site)) { res.writeHead(403); return res.end('{}'); }
    res.setHeader('content-type', 'application/json');
    if (u.pathname === '/status') return res.end(JSON.stringify(player.status()));
    if (u.pathname === '/cmd') {
      const c = u.searchParams.get('c'), v = u.searchParams.get('v');
      if (c === 'next') player.next();
      else if (c === 'prev') player.prev();
      else if (c === 'stop') player.stop('stopped');
      else if (c === 'play') player.play(v != null ? Number(v) | 0 : player.index);
      else if (c === 'brightness') player.setBrightness(v);
      else { res.writeHead(404); return res.end('{}'); }
      return res.end(JSON.stringify({ ok: true }));
    }
    res.writeHead(404); res.end('{}');
  });
  server.on('error', (e) => log(`web: ${e.message}`));
  server.listen(port, host);
  return server;
}
