// إرسال DMX عبر الشبكة: Art-Net (ArtDmx) و sACN (E1.31)
import dgram from 'node:dgram';
import crypto from 'node:crypto';
import { UsbDmxOutput } from './usbdmx.js';

const ARTNET_PORT = 6454;
const SACN_PORT = 5568;
const DDP_PORT = 4048;
export const DDP_CHUNK = 1440; // بايت لكل حزمة (480 بكسل RGB)

// DDP (Distributed Display Protocol) — مدعوم في WLED على منفذ 4048.
// الهيدر 10 بايت: flags(ver1 + push في آخر حزمة)، sequence 1-15، نوع البيانات، id، offset BE32، length BE16
export function ddpPackets(data, seq, bpp = 3) {
  const out = [];
  const type = bpp === 4 ? 0x1b : 0x0b; // RGBW أو RGB، 8 بت لكل لون
  for (let off = 0; off < data.length || off === 0; off += DDP_CHUNK) {
    const len = Math.min(DDP_CHUNK, data.length - off);
    const last = off + DDP_CHUNK >= data.length;
    const p = Buffer.alloc(10 + len);
    p[0] = 0x40 | (last ? 0x01 : 0);
    p[1] = seq & 0x0f;
    p[2] = type;
    p[3] = 1; // display id
    p.writeUInt32BE(off, 4);
    p.writeUInt16BE(len, 8);
    Buffer.from(data.buffer, data.byteOffset + off, len).copy(p, 10);
    out.push(p);
    if (len <= 0) break;
  }
  return out;
}

export function artDmxPacket(universe, seq, data) {
  const len = 512;
  const p = Buffer.alloc(18 + len);
  p.write('Art-Net\0', 0, 'latin1');
  p.writeUInt16LE(0x5000, 8);        // OpCode: OpDmx
  p.writeUInt16BE(14, 10);           // Protocol version
  p[12] = seq;                       // Sequence
  p[13] = 0;                         // Physical
  p.writeUInt16LE(universe & 0x7fff, 14); // SubUni + Net
  p.writeUInt16BE(len, 16);
  Buffer.from(data.buffer, data.byteOffset, len).copy(p, 18);
  return p;
}

export function sacnPacket(universe, seq, data, cid, name, priority = 100) {
  const slots = 512, total = 126 + slots;
  const p = Buffer.alloc(total);
  // Root layer
  p.writeUInt16BE(0x0010, 0);
  p.writeUInt16BE(0x0000, 2);
  Buffer.from([0x41, 0x53, 0x43, 0x2d, 0x45, 0x31, 0x2e, 0x31, 0x37, 0, 0, 0]).copy(p, 4);
  p.writeUInt16BE(0x7000 | (total - 16), 16);
  p.writeUInt32BE(0x00000004, 18);
  cid.copy(p, 22);
  // Framing layer
  p.writeUInt16BE(0x7000 | (total - 38), 38);
  p.writeUInt32BE(0x00000002, 40);
  Buffer.from(name, 'utf8').subarray(0, 63).copy(p, 44);
  p[108] = priority;
  p.writeUInt16BE(0, 109);           // Sync address
  p[111] = seq;
  p[112] = 0;                        // Options
  p.writeUInt16BE(universe, 113);
  // DMP layer
  p.writeUInt16BE(0x7000 | (total - 115), 115);
  p[117] = 0x02;
  p[118] = 0xa1;
  p.writeUInt16BE(0x0000, 119);
  p.writeUInt16BE(0x0001, 121);
  p.writeUInt16BE(slots + 1, 123);
  p[125] = 0;                        // Start code
  Buffer.from(data.buffer, data.byteOffset, slots).copy(p, 126);
  return p;
}

export class Output {
  constructor() {
    this.cid = crypto.randomBytes(16);
    this.seq = new Map();
    this.sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.sock.on('error', (e) => { this.lastError = e.message; });
    this.sock.bind(() => {
      try { this.sock.setBroadcast(true); this.sock.setMulticastTTL(8); } catch {}
    });
    this.packets = 0;
    this.lastError = null;
    this.usb = new UsbDmxOutput({ onError: (m) => { this.lastError = m; } });
    this.openDmx = new UsbDmxOutput({ mode: 'open', onError: (m) => { this.lastError = m; } });
  }

  close() {
    try { this.sock.close(); } catch {}
    this.usb.close();
    this.openDmx.close();
  }

  send(universes, priority) {
    if (universes !== this.lastUniverses) { // الباتش اتغير: اقفل منافذ USB اللي مبقتش مستخدمة
      this.lastUniverses = universes;
      this.usb.keep(new Set(universes.filter((u) => u.protocol === 'usbdmx').map((u) => u.ip)));
      this.openDmx.keep(new Set(universes.filter((u) => u.protocol === 'opendmx').map((u) => u.ip)));
    }
    for (const u of universes) {
      const key = `${u.protocol}|${u.ip}|${u.universe}`;
      const seq = ((this.seq.get(key) || 0) + 1) & 0xff;
      this.seq.set(key, seq);
      let pkt, host, port;
      if (u.protocol === 'usbdmx') {
        this.usb.send(u.ip, u.data);
        continue;
      }
      if (u.protocol === 'opendmx') {
        this.openDmx.send(u.ip, u.data);
        continue;
      }
      if (u.protocol === 'ddp') {
        if (!u.ip) continue; // DDP محتاج IP الكنترولر
        for (const p of ddpPackets(u.data, (seq % 15) + 1, u.bpp)) {
          this.sock.send(p, DDP_PORT, u.ip, (err) => { if (err) this.lastError = err.message; });
          this.packets++;
        }
        continue;
      }
      if (u.protocol === 'sacn') {
        const uni = Math.max(1, Math.min(63999, u.universe));
        pkt = sacnPacket(uni, seq, u.data, this.cid, 'ArabMatrix', priority);
        host = u.ip || `239.255.${uni >> 8}.${uni & 255}`;
        port = SACN_PORT;
      } else {
        pkt = artDmxPacket(u.universe, seq || 1, u.data);
        host = u.ip || '255.255.255.255';
        port = ARTNET_PORT;
      }
      this.sock.send(pkt, port, host, (err) => { if (err) this.lastError = err.message; });
      this.packets++;
    }
  }
}
