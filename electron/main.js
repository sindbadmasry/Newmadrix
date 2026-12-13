// نسخة سطح المكتب: تشغّل المحرّك داخل البرنامج وتعرض الواجهة في نافذة
import { app, BrowserWindow, Menu, session, shell, desktopCapturer, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import updater from 'electron-updater';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from '../server.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ALLOWED = new Set(['media', 'midi', 'midiSysex', 'display-capture', 'fullscreen']);

let engine = null;
let win = null;
let playerWin = null;

// مشغّل فيديو المحرّك: نافذة مخفية بتشغّل ملف الفيديو المحفوظ وتبعته للمحرّك،
// علشان الفيديو يفضل شغال حتى لو الواجهة اتقفلت أو البرنامج متصغّر
function startPlayer() {
  playerWin = new BrowserWindow({
    show: false, width: 320, height: 240, skipTaskbar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  playerWin.webContents.setAudioMuted(true);
  playerWin.on('closed', () => { playerWin = null; });
  // لو النافذة وقعت لأي سبب نرجّعها
  playerWin.webContents.on('render-process-gone', () => { try { playerWin.destroy(); } catch {} setTimeout(startPlayer, 2000); });
  playerWin.loadURL(`http://localhost:${engine.port}/player`).catch(() => {});
}

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

function lanAddresses(port) {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${port}/m`); // صفحة الموبايل
}

// ---------- اللغة ----------
const TEXT = {
  ar: {
    file: 'ملف', export: 'تصدير العرض...', quit: 'خروج', view: 'عرض', reload: 'إعادة تحميل الواجهة', full: 'ملء الشاشة',
    zoomIn: 'تكبير', zoomOut: 'تصغير', zoom0: 'الحجم الأصلي', dev: 'أدوات المطوّر', help: 'مساعدة',
    browser: 'فتح الواجهة في المتصفح', mobile: 'التحكم من الموبايل...', mobileTitle: 'التحكم من جهاز آخر',
    mobileMsg: 'افتح أحد هذه العناوين من موبايل أو تابلت على نفس الشبكة:', noNet: 'لا يوجد اتصال بشبكة.',
    about: 'عن البرنامج', aboutDetail: 'برنامج تحكم في إضاءة LED بنظام Pixel Mapping\nإرسال Art-Net و sACN و DDP و USB-DMX',
    check: 'البحث عن تحديثات...', upToDate: 'عندك أحدث نسخة', checking: 'جاري البحث عن تحديثات...',
    available: (v) => `فيه نسخة جديدة (${v})، وبتتنزل في الخلفية. هنبلغك لما تجهز.`,
    ready: (v) => `النسخة ${v} جاهزة`, readyDetail: 'إعادة تشغيل البرنامج دلوقتي لتثبيت التحديث؟ العرض بيتحفظ الأول.',
    restart: 'إعادة التشغيل والتحديث', later: 'بعدين', updError: 'تعذّر البحث عن تحديثات', ok: 'تمام',
    noUpdater: 'التحديث التلقائي متاح في النسخة المثبّتة بس (مش النسخة المحمولة). نزّل الجديد من صفحة الإصدارات.',
    releases: 'صفحة الإصدارات', engineFail: 'تعذّر تشغيل المحرّك:',
  },
  en: {
    file: 'File', export: 'Export show...', quit: 'Quit', view: 'View', reload: 'Reload UI', full: 'Full screen',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoom0: 'Actual size', dev: 'Developer tools', help: 'Help',
    browser: 'Open UI in browser', mobile: 'Control from a phone...', mobileTitle: 'Control from another device',
    mobileMsg: 'Open one of these addresses on a phone or tablet on the same network:', noNet: 'No network connection.',
    about: 'About', aboutDetail: 'LED pixel-mapping lighting controller\nArt-Net, sACN, DDP and USB-DMX output',
    check: 'Check for updates...', upToDate: 'You have the latest version', checking: 'Checking for updates...',
    available: (v) => `Version ${v} is available and downloading in the background. You will be told when it is ready.`,
    ready: (v) => `Version ${v} is ready`, readyDetail: 'Restart now to install the update? The show is saved first.',
    restart: 'Restart and update', later: 'Later', updError: 'Could not check for updates', ok: 'OK',
    noUpdater: 'Automatic updates work in the installed version only (not the portable one). Download new versions from the releases page.',
    releases: 'Releases page', engineFail: 'Could not start the engine:',
  },
};
const RELEASES = 'https://github.com/sindbadmasry/Newmadrix/releases';
let settingsFile = null;
let lang = 'ar';
const T = () => TEXT[lang];
// البرنامج كان اسمه PixelMapper: أول تشغيل بالاسم الجديد بينقل العرض والإعدادات والأغاني من المجلد القديم
function migrateOldData() {
  const now = app.getPath('userData');
  const old = ['pixelmapper', 'PixelMapper'].map((n) => path.join(app.getPath('appData'), n)).find((d) => fs.existsSync(d));
  if (!old || old.toLowerCase() === now.toLowerCase() || fs.existsSync(path.join(now, 'show.json'))) return;
  for (const name of ['show.json', 'settings.json', 'Local Storage', 'IndexedDB']) {
    const from = path.join(old, name);
    if (!fs.existsSync(from)) continue;
    try { fs.cpSync(from, path.join(now, name), { recursive: true, force: false, errorOnExist: false }); } catch {}
  }
}

let settings = {};
function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  try { settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {}; } catch {}
  lang = settings.lang === 'en' ? 'en' : 'ar';
}
function saveSettings(patch) {
  settings = { ...settings, ...patch };
  try { fs.writeFileSync(settingsFile, JSON.stringify(settings)); } catch {}
}
ipcMain.on('pm:lang', (_e, l) => {
  const next = l === 'en' ? 'en' : 'ar';
  if (next === lang) return;
  lang = next;
  saveSettings({ lang });
  if (engine) Menu.setApplicationMenu(buildMenu());
});

// ---------- التشغيل مع ويندوز ----------
// النسخة المحمولة بتتفك في مجلد مؤقت كل مرة، فلازم نسجّل مسار ملف الـ exe الأصلي
const loginOpts = () => {
  const o = { args: ['--autostart'] };
  if (process.env.PORTABLE_EXECUTABLE_FILE) o.path = process.env.PORTABLE_EXECUTABLE_FILE;
  return o;
};
const autostartSupported = () => app.isPackaged && (process.platform === 'win32' || process.platform === 'darwin');
const launchedAtLogin = () => process.argv.includes('--autostart') || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
ipcMain.handle('pm:startup:get', () => ({
  supported: autostartSupported(),
  autostart: autostartSupported() ? app.getLoginItemSettings(loginOpts()).openAtLogin : false,
  minimized: !!settings.minimized,
}));
// اختيار الكارت أو الفلاشة لتصدير التشغيل المستقل
ipcMain.handle('pm:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: lang === 'en' ? 'Choose the SD card or USB stick' : 'اختار الكارت أو الفلاشة', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});
ipcMain.handle('pm:startup:set', (_e, v = {}) => {
  if ('minimized' in v) saveSettings({ minimized: !!v.minimized });
  if ('autostart' in v && autostartSupported()) app.setLoginItemSettings({ ...loginOpts(), openAtLogin: !!v.autostart });
  return true;
});

// ---------- التحديث التلقائي (النسخة المثبّتة على ويندوز) ----------
const { autoUpdater } = updater;
// النسخة المحمولة (portable) ما بتقدرش تحدّث نفسها
const canUpdate = () => app.isPackaged && process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_DIR;
let manualCheck = false;
let updateReady = false;

function setupUpdater() {
  if (!canUpdate()) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (info) => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', title: 'ArabMatrix', message: T().available(info.version), buttons: [T().ok] });
    manualCheck = false;
  });
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', title: 'ArabMatrix', message: T().upToDate, detail: `ArabMatrix ${app.getVersion()}`, buttons: [T().ok] });
    manualCheck = false;
  });
  autoUpdater.on('error', (e) => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'warning', title: 'ArabMatrix', message: T().updError, detail: String(e && e.message || e), buttons: [T().ok] });
    manualCheck = false;
  });
  autoUpdater.on('update-downloaded', async (info) => {
    if (updateReady) return;
    updateReady = true;
    const r = await dialog.showMessageBox(win, {
      type: 'info', title: 'ArabMatrix', message: T().ready(info.version), detail: T().readyDetail,
      buttons: [T().restart, T().later], defaultId: 0, cancelId: 1,
    });
    if (r.response === 0) {
      await saveAndStop();
      autoUpdater.quitAndInstall(false, true);
    }
  });
  // فحص عند التشغيل، وبعدها كل 6 ساعات
  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 8000);
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 3600 * 1000);
}

function checkNow() {
  if (!canUpdate()) {
    dialog.showMessageBox(win, { type: 'info', title: 'ArabMatrix', message: T().noUpdater, buttons: [T().releases, T().ok], cancelId: 1 })
      .then((r) => { if (r.response === 0) shell.openExternal(RELEASES); });
    return;
  }
  manualCheck = true;
  autoUpdater.checkForUpdates().catch(() => {});
}

function buildMenu() {
  const url = `http://localhost:${engine.port}`;
  const t = T();
  return Menu.buildFromTemplate([
    {
      label: t.file,
      submenu: [
        { label: t.export, click: () => win.webContents.downloadURL(`${url}/api/show`) },
        { type: 'separator' },
        { label: t.quit, role: 'quit' },
      ],
    },
    {
      label: t.view,
      submenu: [
        { label: t.reload, role: 'reload' },
        { label: t.full, role: 'togglefullscreen' },
        { type: 'separator' },
        { label: t.zoomIn, role: 'zoomIn' },
        { label: t.zoomOut, role: 'zoomOut' },
        { label: t.zoom0, role: 'resetZoom' },
        { type: 'separator' },
        { label: t.dev, role: 'toggleDevTools' },
      ],
    },
    {
      label: t.help,
      submenu: [
        { label: t.browser, click: () => shell.openExternal(url) },
        {
          label: t.mobile,
          click: () => {
            const list = lanAddresses(engine.port);
            dialog.showMessageBox(win, {
              type: 'info', title: t.mobileTitle, message: t.mobileMsg,
              detail: list.length ? list.join('\n') : t.noNet,
            });
          },
        },
        { type: 'separator' },
        { label: t.check, click: checkNow },
        { label: t.releases, click: () => shell.openExternal(RELEASES) },
        { type: 'separator' },
        {
          label: t.about,
          click: () => dialog.showMessageBox(win, {
            type: 'info', title: 'ArabMatrix',
            message: `ArabMatrix ${app.getVersion()}`,
            detail: t.aboutDetail,
          }),
        },
      ],
    },
  ]);
}

async function boot() {
  migrateOldData();
  loadSettings();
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
    backgroundColor: '#0d0f14', title: 'ArabMatrix', show: false,
    icon: path.join(ROOT, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(ROOT, 'electron', 'preload.cjs') },
  });
  Menu.setApplicationMenu(buildMenu());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // لما يفتح مع ويندوز ومطلوب يفتح مصغّر: يشتغل في شريط المهام من غير ما ياخد الشاشة
  win.once('ready-to-show', () => {
    if (launchedAtLogin() && settings.minimized) { win.maximize(); win.minimize(); }
    else { win.maximize(); win.show(); }
  });
  win.on('closed', () => { win = null; app.quit(); }); // النافذة المخفية ما تمنعش الخروج
  startPlayer();
  await win.loadURL(`http://localhost:${engine.port}`);
  setupUpdater();
}

app.whenReady().then(boot).catch((e) => {
  dialog.showErrorBox('ArabMatrix', `${T().engineFail}\n${e.message}`);
  app.quit();
});

let quitting = false;
let stopped = false;
// يحفظ العرض ويقفل المحرّك (مرة واحدة)
async function saveAndStop() {
  if (stopped || !engine) return;
  stopped = true;
  try { await engine.close(); } catch {}
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', (e) => {
  if (quitting || stopped || !engine) return;
  e.preventDefault();
  quitting = true;
  saveAndStop().finally(() => app.quit());
});
