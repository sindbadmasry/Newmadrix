// جسر صغير بين الواجهة ونسخة سطح المكتب: الواجهة بتبلّغ بلغتها علشان القوائم تتغير معاها
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  setLang: (lang) => ipcRenderer.send('pm:lang', lang === 'en' ? 'en' : 'ar'),
});
