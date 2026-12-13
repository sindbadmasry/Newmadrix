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

// Art-Net Timecode (OpTimeCode 0x9700): بيرجع { time بالثواني, fps }
const TC_FPS = [24, 25, 29.97, 30];
export function parseArtTimecode(m) {
  if (m.length < 19 || m.toString('latin1', 0, 8) !== 'Art-Net\0' || m.readUInt16LE(8) !== 0x9700) return null;
  const frames = m[14], seconds = m[15], minutes = m[16], hours = m[17], fps = TC_FPS[m[18]] || 25;
  if (frames > 39 || seconds > 59 || minutes > 59 || hours > 23) return null;
  return { hours, minutes, seconds, frames, fps, time: hours * 3600 + minutes * 60 + seconds + frames / Math.round(fps) };
}
export function artTimecodePacket({ hours = 0, minutes = 0, seconds = 0, frames = 0, type = 1 }) {
  const b = Buffer.alloc(19);
  b.write('Art-Net\0', 0, 'latin1'); b.writeUInt16LE(0x9700, 8); b.writeUInt16BE(14, 10);
  b[14] = frames; b[15] = seconds; b[16] = minutes; b[17] = hours; b[18] = type;
  return b;
}

export class ArtnetInput {
  constructor({ onDmx, isOwn, onPollReply, onTimecode }) {
    this.onDmx = onDmx;
    this.onTimecode = onTimecode;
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
        if (m.length > 9 && m.readUInt16LE(8) === 0x9700) { const tc = parseArtTimecode(m); if (tc) this.onTimecode?.(tc); return; }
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
