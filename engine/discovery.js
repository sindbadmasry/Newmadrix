// البحث عن كنترولرات Art-Net على الشبكة (ArtPoll / ArtPollReply)
import dgram from 'node:dgram';
import os from 'node:os';

export function artPollPacket() {
  const p = Buffer.alloc(14);
  p.write('Art-Net\0', 0, 'latin1');
  p.writeUInt16LE(0x2000, 8);   // OpPoll
  p.writeUInt16BE(14, 10);      // Protocol version
  p[12] = 0;                    // Flags
  p[13] = 0;                    // DiagPriority
  return p;
}

const cstr = (b) => b.toString('latin1').replace(/\0.*$/s, '').trim();

export function parsePollReply(m) {
  if (m.length < 207 || m.toString('latin1', 0, 8) !== 'Art-Net\0' || m.readUInt16LE(8) !== 0x2100) return null;
  const ip = `${m[10]}.${m[11]}.${m[12]}.${m[13]}`;
  const net = m[18] & 0x7f, sub = m[19] & 0x0f;
  const numPorts = Math.min(4, m.readUInt16BE(172));
  const outputs = [];
  for (let i = 0; i < numPorts; i++) {
    if (m[174 + i] & 0x80) outputs.push((net << 8) | (sub << 4) | (m[190 + i] & 0x0f)); // منفذ خرج DMX
  }
  const mac = [...m.subarray(201, 207)].map((b) => b.toString(16).padStart(2, '0')).join(':');
  return {
    ip,
    shortName: cstr(m.subarray(26, 44)),
    longName: cstr(m.subarray(44, 108)),
    report: cstr(m.subarray(108, 172)),
    universes: outputs,
    mac,
    bind: m.length > 212 ? m[212] : 0,
  };
}

// عناوين البث لكل كارت شبكة + البث العام
export function broadcastAddresses() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family !== 'IPv4' || i.internal || !i.netmask) continue;
      const a = i.address.split('.').map(Number), m = i.netmask.split('.').map(Number);
      out.add(a.map((v, k) => (v & m[k]) | (~m[k] & 255)).join('.'));
    }
  }
  return [...out];
}

// يرسل ArtPoll وينتظر الردود. register: لاستقبال ردود وصلت لمقبس آخر على نفس المنفذ (مقبس الاستقبال)
export function discover({ timeout = 2500, listenPort = 6454, sendPort = 6454, targets = broadcastAddresses(), register } = {}) {
  return new Promise((resolve) => {
    const nodes = new Map();
    const add = (m) => {
      const n = parsePollReply(m);
      if (n) nodes.set(`${n.ip}#${n.bind}`, n);
    };
    const unregister = register ? register(add) : () => {};
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      unregister();
      try { sock.close(); } catch {}
      // دمج منافذ نفس الجهاز (BindIndex) في صف واحد
      const byIp = new Map();
      for (const n of nodes.values()) {
        const e = byIp.get(n.ip);
        if (e) e.universes = [...new Set([...e.universes, ...n.universes])].sort((a, b) => a - b);
        else byIp.set(n.ip, { ...n });
      }
      resolve([...byIp.values()].sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true })));
    };
    sock.on('message', add);
    sock.on('error', finish);
    sock.bind(listenPort, () => {
      try { sock.setBroadcast(true); } catch {}
      const pkt = artPollPacket();
      for (const t of targets) sock.send(pkt, sendPort, t, () => {});
      setTimeout(finish, timeout);
    });
  });
}
