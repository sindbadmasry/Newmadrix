// جسر صغير بين الواجهة ونسخة سطح المكتب: الواجهة بتبلّغ بلغتها علشان القوائم تتغير معاها
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  setLang: (lang) => ipcRenderer.send('pm:lang', lang === 'en' ? 'en' : 'ar'),
  getStartup: () => ipcRenderer.invoke('pm:startup:get'),
  pickFolder: () => ipcRenderer.invoke('pm:pickFolder'),
  setStartup: (v = {}) => {
    const o = {};
    if (typeof v.autostart === 'boolean') o.autostart = v.autostart;
    if (typeof v.minimized === 'boolean') o.minimized = v.minimized;
    return ipcRenderer.invoke('pm:startup:set', o);
  },
});
