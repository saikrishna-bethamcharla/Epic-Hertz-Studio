// The only things the page can ask the desktop app to do.
const { contextBridge, ipcRenderer } = require('electron');

const allowed = process.argv.find((a) => a.startsWith('--epic-origin='))?.split('=')[1];

// Sign-in pages load in this window too, and they must not get these functions.
if (location.origin === allowed) {
  contextBridge.exposeInMainWorld('epicDesktop', {
    startProres: (spec) => ipcRenderer.invoke('prores:start', spec),
    writeProresFrame: (id, frame) => ipcRenderer.invoke('prores:frame', id, frame),
    finishProres: (id) => ipcRenderer.invoke('prores:finish', id),
    cancelProres: (id) => ipcRenderer.invoke('prores:cancel', id),
  });
}
