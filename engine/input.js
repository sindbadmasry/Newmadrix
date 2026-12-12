// استقبال Art-Net من كونسول إضاءة للتحكم في البرنامج (DMX-IN)
import dgram from 'node:dgram';

export const INPUT_CHANNELS = [
  ['master', 'الماستر'],
  ['crossfader', 'الكروس فيدر'],
  ['place', 'تشغيل مشهد (1..48)'],
  ['blackout', 'إطفاء كامل (فوق 50%)'],
  ['fade', 'زمن الانتقال (0..10 ث)'],
];

export function parseArtDmx(m) {
  if (m.length < 18 || m.toString('latin1', 0, 8) !== 'Art-Net\0' || m.readUInt16LE(8) !== 0x5000) return null;
  const len = Math.min(512, m.readUInt16BE(16), m.length - 18);
  return { universe: m.readUInt16LE(14) & 0x7fff, data: m.subarray(18, 18 + len) };
}

export class ArtnetInput {
  constructor({ onDmx, isOwn, onPollReply }) {
    this.onDmx = onDmx;
    this.onPollReply = onPollReply;
    this.isOwn = isOwn;
    this.sock = null;
    this.error = null;
    this.packets = 0;
  }

  setEnabled(on) {
    if (on && !this.sock) {
      this.error = null;
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', (e) => { this.error = e.message; this.close(); });
      sock.on('message', (m, rinfo) => {
        if (this.isOwn(rinfo)) return; // تجاهل ما يرسله البرنامج نفسه
        if (m.length > 9 && m.readUInt16LE(8) === 0x2100) { this.onPollReply?.(m); return; }
        const pkt = parseArtDmx(m);
        if (!pkt) return;
        this.packets++;
        this.onDmx(pkt.universe, pkt.data);
      });
      sock.bind(6454);
      this.sock = sock;
    } else if (!on) this.close();
  }

  close() {
    if (this.sock) { try { this.sock.close(); } catch {} this.sock = null; }
  }
}
