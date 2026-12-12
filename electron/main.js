// نسخة سطح المكتب: تشغّل المحرّك داخل البرنامج وتعرض الواجهة في نافذة
import { app, BrowserWindow, Menu, session, shell, desktopCapturer, dialog } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from '../server.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ALLOWED = new Set(['media', 'midi', 'midiSysex', 'display-capture', 'fullscreen']);

let engine = null;
let win = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

function lanAddresses(port) {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${port}`);
}

function buildMenu() {
  const url = `http://localhost:${engine.port}`;
  return Menu.buildFromTemplate([
    {
      label: 'ملف',
      submenu: [
        { label: 'تصدير العرض...', click: () => win.webContents.downloadURL(`${url}/api/show`) },
        { type: 'separator' },
        { label: 'خروج', role: 'quit' },
      ],
    },
    {
      label: 'عرض',
      submenu: [
        { label: 'إعادة تحميل الواجهة', role: 'reload' },
        { label: 'ملء الشاشة', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'تكبير', role: 'zoomIn' },
        { label: 'تصغير', role: 'zoomOut' },
        { label: 'الحجم الأصلي', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'أدوات المطوّر', role: 'toggleDevTools' },
      ],
    },
    {
      label: 'مساعدة',
      submenu: [
        { label: 'فتح الواجهة في المتصفح', click: () => shell.openExternal(url) },
        {
          label: 'التحكم من الموبايل...',
          click: () => {
            const list = lanAddresses(engine.port);
            dialog.showMessageBox(win, {
              type: 'info', title: 'التحكم من جهاز آخر',
              message: 'افتح أحد هذه العناوين من موبايل أو تابلت على نفس الشبكة:',
              detail: list.length ? list.join('\n') : 'لا يوجد اتصال بشبكة.',
            });
          },
        },
        {
          label: 'عن البرنامج',
          click: () => dialog.showMessageBox(win, {
            type: 'info', title: 'PixelMapper',
            message: `PixelMapper ${app.getVersion()}`,
            detail: 'برنامج تحكم في إضاءة LED بنظام Pixel Mapping\nإرسال Art-Net و sACN',
          }),
        },
      ],
    },
  ]);
}

async function boot() {
  const showFile = path.join(app.getPath('userData'), 'show.json');
  try {
    engine = await start({ port: 8080, showFile });
  } catch {
    engine = await start({ port: 0, showFile }); // المنفذ 8080 مشغول: نختار منفذًا آخر
  }

  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(ALLOWED.has(perm)));
  ses.setPermissionCheckHandler((_wc, perm) => ALLOWED.has(perm));
  // التقاط الشاشة لطبقة الفيديو: نلتقط الشاشة الرئيسية
  ses.setDisplayMediaRequestHandler(async (_req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    cb(sources.length ? { video: sources[0] } : {});
  });

  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600,
    backgroundColor: '#0d0f14', title: 'PixelMapper', show: false,
    icon: path.join(ROOT, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  Menu.setApplicationMenu(buildMenu());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('closed', () => { win = null; });
  await win.loadURL(`http://localhost:${engine.port}`);
}

app.whenReady().then(boot).catch((e) => {
  dialog.showErrorBox('PixelMapper', `تعذّر تشغيل المحرّك:\n${e.message}`);
  app.quit();
});

let quitting = false;
app.on('window-all-closed', () => app.quit());
app.on('before-quit', (e) => {
  if (quitting || !engine) return;
  e.preventDefault();
  quitting = true;
  engine.close().finally(() => app.quit()); // يحفظ العرض قبل الخروج
});
