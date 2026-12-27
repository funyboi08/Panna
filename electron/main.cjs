// The Mac app: one window showing Panna's own files, with no access to the rest of the computer.
const { app, BrowserWindow, ipcMain, Menu, protocol, net, shell, session } = require('electron');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { fetchBook } = require('./books.cjs');
const { hand, quit, setup } = require('./hand.cjs');

const ROOT = path.join(__dirname, '..', 'dist'), HOME = 'panna://app/index.html', MAX = 600 * 2 ** 20;
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', wasm: 'application/wasm', woff2: 'font/woff2' };
protocol.registerSchemesAsPrivileged([{ scheme: 'panna', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (process.env.PANNA_DATA) app.setPath('userData', process.env.PANNA_DATA); // tests use their own empty library
if (!app.requestSingleInstanceLock()) app.quit();

let win = null, ready = false; const waiting = [];
async function serve(req) {
  const u = new URL(req.url); if (u.host !== 'app') return new Response('Not found', { status: 404 });
  if (u.pathname === '/net') return fetchBook(u.searchParams.get('u') ?? '', (l, o) => net.fetch(l, { ...o, credentials: 'omit' }));
  const f = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname))); if (!f.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
  try { return new Response(await readFile(f), { headers: { 'Content-Type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' } }); } catch { return new Response('Not found', { status: 404 }); }
}
async function send(files) {
  if (!ready) { waiting.push(...files); return; }
  const out = []; for (const f of files) { if (!/\.(pdf|epub)$/i.test(f)) continue; try { const data = await readFile(f); if (data.length <= MAX) out.push({ name: path.basename(f), data }); } catch (e) { console.error('open', e.code); } }
  if (out.length) { win.show(); win.webContents.send('books', out); }
}
function open() {
  win = new BrowserWindow({ width: 1240, height: 860, minWidth: 380, minHeight: 480, title: 'Panna', backgroundColor: '#d8d3c5', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('panna://app/')) e.preventDefault(); });
  win.webContents.on('did-finish-load', () => { ready = true; const w = waiting.splice(0); if (w.length) setTimeout(() => void send(w), 500); });
  win.webContents.on('render-process-gone', () => { ready = false; win.reload(); });
  win.on('closed', () => { win = null; ready = false; }); void win.loadURL(HOME);
}
function menu() {
  const go = what => () => win?.webContents.send('menu', what);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Panna', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'File', submenu: [{ label: 'Add Books…', accelerator: 'Cmd+O', registerAccelerator: false, click: go('add') }, { type: 'separator' }, { role: 'close' }] },
    { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ label: 'Zoom In', accelerator: 'Cmd+=', registerAccelerator: false, click: go('in') }, { label: 'Zoom Out', accelerator: 'Cmd+-', registerAccelerator: false, click: go('out') }, { label: 'Normal Size', accelerator: 'Cmd+0', registerAccelerator: false, click: go('fit') }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));
}
app.on('open-file', (e, f) => { e.preventDefault(); if (app.isReady() && !win) open(); void send([f]); });
app.on('second-instance', () => win?.show());
app.on('window-all-closed', () => app.quit()); app.on('will-quit', quit);
// Reading handwriting. Only Panna's own page may ask.
ipcMain.handle('hand', (e, what, q) => e.senderFrame?.url.startsWith('panna://app/') ? hand(what, q) : null);
void app.whenReady().then(() => { setup(app.getPath('userData'), app.getVersion()); protocol.handle('panna', serve); session.defaultSession.setPermissionRequestHandler((_w, what, ok) => ok(what === 'clipboard-sanitized-write' || what === 'persistent-storage')); menu(); open(); });
