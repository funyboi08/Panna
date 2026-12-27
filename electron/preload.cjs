const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pannaMac', { onBooks: f => ipcRenderer.on('books', (_e, b) => f(b)), onMenu: f => ipcRenderer.on('menu', (_e, w) => f(w)), hand: (what, q) => ipcRenderer.invoke('hand', String(what), String(q ?? '')) });
