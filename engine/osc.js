// OSC: استقبال أوامر تحكم من TouchOSC و QLab وأي برنامج بيبعت OSC على UDP
import dgram from 'node:dgram';

const pad4 = (n) => (n + 3) & ~3;

function readStr(b, at) {
  const end = b.indexOf(0, at);
  if (end < 0) throw new Error('bad string');
  return [b.toString('utf8', at, end), pad4(end + 1)];
}

// بيرجع لستة رسايل [{ address, args }] (البندل بيتفك لرسايل). الرسايل البايظة بتتجاهل
export function parseOsc(b, out = [], depth = 0) {
  try { return parseInto(b, out, depth); } catch { return out; }
}
function parseInto(b, out, depth) {
  if (depth > 4 || b.length < 4) return out;
  if (b.toString('latin1', 0, 8) === '#bundle\0') {
    let at = 16;
    while (at + 4 <= b.length) {
      const n = b.readInt32BE(at); at += 4;
      if (n <= 0 || at + n > b.length) break;
      parseInto(b.subarray(at, at + n), out, depth + 1);
      at += n;
    }
    return out;
  }
  let [address, at] = readStr(b, 0);
  if (!address.startsWith('/')) return out;
  let tags = ',';
  if (at < b.length && b[at] === 44) [tags, at] = readStr(b, at);
  const args = [];
  for (const t of tags.slice(1)) {
    if (t === 'i') { args.push(b.readInt32BE(at)); at += 4; }
    else if (t === 'f') { args.push(b.readFloatBE(at)); at += 4; }
    else if (t === 'd') { args.push(b.readDoubleBE(at)); at += 8; }
    else if (t === 'h') { args.push(Number(b.readBigInt64BE(at))); at += 8; }
    else if (t === 's' || t === 'S') { let s; [s, at] = readStr(b, at); args.push(s); }
    else if (t === 'b') { const n = b.readInt32BE(at); at = pad4(at + 4 + n); args.push(null); }
    else if (t === 'T') args.push(1);
    else if (t === 'F' || t === 'N') args.push(0);
    else if (t === 'I') args.push(1);
    else break;
  }
  out.push({ address, args });
  return out;
}

export function oscMessage(address, ...args) {
  const str = (s) => { const raw = Buffer.from(s + '\0'); const o = Buffer.alloc(pad4(raw.length)); raw.copy(o); return o; };
  const parts = [str(address), str(',' + args.map((a) => (typeof a === 'string' ? 's' : Number.isInteger(a) ? 'i' : 'f')).join(''))];
  for (const a of args) {
    if (typeof a === 'string') parts.push(str(a));
    else { const x = Buffer.alloc(4); Number.isInteger(a) ? x.writeInt32BE(a) : x.writeFloatBE(a); parts.push(x); }
  }
  return Buffer.concat(parts);
}

export class OscServer {
  constructor(onMessage) { this.onMessage = onMessage; this.sock = null; this.port = 0; this.error = null; this.packets = 0; }
  setPort(on, port) {
    port = Math.max(1, Math.min(65535, port | 0 || 8000));
    if (!on) return this.close();
    if (this.sock && this.port === port) return;
    this.close();
    this.error = null;
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('error', (e) => { this.error = e.message; this.close(); });
    s.on('message', (m, rinfo) => {
      let list; try { list = parseOsc(m); } catch { return; }
      this.packets++;
      for (const msg of list) this.onMessage(msg, rinfo);
    });
    s.bind(port);
    this.sock = s; this.port = port;
  }
  close() { if (this.sock) { try { this.sock.close(); } catch {} this.sock = null; } }
}
