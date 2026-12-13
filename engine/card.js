// الوحدة 1: تصدير كارت التشغيل المستقل (ARABMATRIX/config.json + shows/*.amrec)
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { CARD_DIR, CARD_KIND, normCard, cardScheduleFrom } from '../public/shared/card.js';
import { stepsFor, stepsSeconds } from './bake.js';
import { writeZip } from './zip.js';
import { recordingInfo } from './recorder.js';

export const safeName = (n) => String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 60) || 'show';

// بيرجع وصف العروض اللي هتتعمل، من غير ما يخبز (للتأكد والمعاينة)
export function planCard(show, cardIn, { recDir, bpm = 120 } = {}) {
  const card = normCard(cardIn);
  const errors = [], items = [];
  card.items.forEach((it, i) => {
    const n = String(i + 1).padStart(2, '0');
    if (it.type === 'rec') {
      const src = path.join(recDir || '', path.basename(it.rec || ''));
      if (!it.rec || !fs.existsSync(src)) { errors.push(`#${i + 1}: التسجيل مش موجود`); return; }
      items.push({ ...it, label: it.name || it.rec.replace(/\.amrec$/, ''), copy: src, file: `shows/${n}-${safeName(it.rec.replace(/\.amrec$/, ''))}.amrec` });
      return;
    }
    if (it.type === 'scene' && !show.storage[it.place]) { errors.push(`#${i + 1}: الخانة ${it.place + 1} فاضية في بنك المشاهد`); return; }
    const steps = stepsFor(show, it, bpm);
    if (!steps.length) { errors.push(`#${i + 1}: قائمة التشغيل فاضية`); return; }
    const label = it.name || (it.type === 'scene' ? show.storage[it.place].name : 'قائمة التشغيل');
    items.push({ ...it, label, steps, seconds: stepsSeconds(steps), file: `shows/${n}-${safeName(label)}.amrec` });
  });
  return { card, items, errors };
}

// بيعمل الكارت في outDir/<name>/ARABMATRIX وملف zip جنبه
export async function exportCard(show, cardIn, { outDir, recDir, fps = 40, bpm = 120, onProgress } = {}) {
  const { card, items, errors } = planCard(show, cardIn, { recDir, bpm });
  if (errors.length) throw new Error(errors.join('\n'));
  if (!items.length) throw new Error('أضف عرض واحد على الأقل');
  const base = path.join(outDir, safeName(card.name));
  const root = path.join(base, CARD_DIR);
  fs.rmSync(base, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, 'shows'), { recursive: true });

  // التسجيلات الجاهزة بتتنسخ، والباقي بيتخبز في Worker
  for (const it of items) if (it.copy) fs.copyFileSync(it.copy, path.join(root, it.file));
  const jobs = items.filter((it) => it.steps).map((it) => ({ steps: it.steps, seconds: it.seconds, file: path.join(root, it.file) }));
  if (jobs.length) {
    await new Promise((resolve, reject) => {
      const w = new Worker(new URL('./bake-worker.js', import.meta.url), { workerData: { show, jobs, fps, bpm } });
      w.on('message', (m) => {
        if (m.type === 'progress') onProgress?.(m.done, m.total);
        else if (m.type === 'done') resolve();
        else if (m.type === 'error') reject(new Error(m.message));
      });
      w.on('error', reject);
      // reject بعد resolve مالوش أثر: كده لو الـ Worker وقف من غير ما يقول "خلصت" بنعرف
      w.on('exit', (code) => reject(new Error(`bake worker stopped early (exit ${code})`)));
    });
  }
  for (const it of items) if (it.copy) it.seconds = (await recordingInfo(path.join(root, it.file))).seconds;

  const config = {
    kind: CARD_KIND, version: 1, name: card.name, created: new Date().toISOString(),
    items: items.map((it) => ({ name: it.label, file: it.file, seconds: Math.round(it.seconds * 100) / 100, repeat: it.repeat })),
    mode: card.mode, loop: card.loop, autostart: card.autostart,
    startItem: Math.min(items.length - 1, card.startItem),
    brightness: card.brightness,
    schedule: card.schedule ? cardScheduleFrom(show.schedule, card.items) : [],
    outputs: { remap: card.remap, sacnPriority: Number(show.output.sacnPriority) || 100 },
    web: { port: card.webPort, pin: card.pin },
    osc: { port: card.oscPort },
    matrix: show.matrix,
  };
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(config, null, 2));
  fs.writeFileSync(path.join(root, 'README.txt'), [
    'ArabMatrix standalone card',
    'Copy the ARABMATRIX folder to the root of an SD card or USB stick, and put it in the ArabMatrix player.',
    'انسخ فولدر ARABMATRIX على أول الكارت أو الفلاشة، وحطها في المشغّل المستقل.',
    '',
    ...config.items.map((it, i) => `${i + 1}. ${it.name} — ${it.seconds}s`),
  ].join('\r\n'));
  const zipFile = `${base}.zip`;
  const z = await writeZip(base, zipFile);
  const size = fs.readdirSync(path.join(root, 'shows')).reduce((a, f) => a + fs.statSync(path.join(root, 'shows', f)).size, 0);
  return { name: safeName(card.name), dir: root, zip: zipFile, zipSize: z.size, size, items: config.items };
}

// نسخ يدوي: fs.cpSync بيقع على ويندوز مع أسماء الملفات العربي
function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name), b = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(a, b); else if (e.isFile()) fs.copyFileSync(a, b);
  }
}

// بينسخ الكارت لمكان (الكارت نفسه): بيستبدل فولدر ARABMATRIX بس
export function copyCardTo(srcRoot, dest) {
  if (!dest || !fs.existsSync(dest) || !fs.statSync(dest).isDirectory()) throw new Error('المكان مش موجود');
  const target = path.join(dest, CARD_DIR);
  fs.rmSync(target, { recursive: true, force: true });
  copyTree(srcRoot, target);
  return target;
}
