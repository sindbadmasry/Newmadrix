// صفحة مشغّل فيديو المحرّك (بتفتح في نافذة مخفية في نسخة سطح المكتب)
import { createEnginePlayer } from './video.js';
import { applyAction } from './shared/state.js';

let show = null, ws = null;
const token = () => { try { return localStorage.getItem('am-token') || ''; } catch { return ''; } };
const st = document.getElementById('st');
const player = createEnginePlayer({
  getShow: () => show,
  getSize: () => (show ? show.matrix : { w: 1, h: 1 }),
  sendBinary: (b) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 4e6) ws.send(b); },
  token,
});
function status() { st.textContent = show && show.video && show.video.file ? `${show.video.on ? '▶' : '⏸'} ${show.video.file}` : '—'; }

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', role: 'player' }));
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') return;
    const m = JSON.parse(ev.data);
    if (m.type === 'auth') { const t = token(); if (t) ws.send(JSON.stringify({ type: 'login', token: t })); return; }
    if (m.type === 'state') { show = m.show; player.setEnabled(true); }
    else if (m.type === 'action' && show) { show = applyAction(show, m.action); player.sync(); }
    else if (m.type === 'videoRestart') player.restart();
    else return;
    status();
  };
  ws.onclose = () => { player.setEnabled(false); setTimeout(connect, 1000); };
}
connect();
