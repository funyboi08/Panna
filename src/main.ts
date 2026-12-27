import './styles/app.css';
import * as db from './core/db';
import { listen } from './core/log';
import { android, handed, mac, saveReady } from './core/platform';
import { PAPERS, S } from './core/settings';
import { reader } from './reader/reader';
import { pad } from './screens/pad';
import { add, bookMenu, choose, closeSearch, incoming, library, libraryClick, pageBy, refresh } from './screens/library';
import { notes, othersClick, settings, storage } from './screens/others';
import { resizeStore, store, storeClick, turn as storeTurn } from './screens/store';
import { $, $$, closeDialog, H, I, ic, logo, say, settingClick, W } from './ui/parts';
import { closePicture } from './ui/picture';
import { books, flush, load } from './ui/state';

listen();
const app = $('.app')!, NAV = [['Library', ic.lib, library], ['Store', ic.store, store], ['Notes', ic.notes, notes], ['Storage', ic.disk, storage], ['Settings', ic.set, settings]] as const;
let tab: string = 'Library';
app.innerHTML = `<div class="shell"><nav class="rail" aria-label="Main"><span class="logo">${logo(40)}</span>${NAV.map(([n, i], k) => `<button data-tab="${n}" class="${k == 4 ? 'end' : ''}">${I(i, 28)}<span>${n}</span></button>`).join('')}</nav><main class="main"></main></div>`;
const main = $('.main')!;
function show(t = tab) { tab = t; $$('.rail button').forEach(b => b.dataset.tab == t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); NAV.find(n => n[0] == t)![2](main); }
function look() { app.dataset.theme = S.theme; app.classList.toggle('grain', S.grain); app.classList.toggle('colours', S.colours); const p = PAPERS[S.theme][1]; document.documentElement.style.background = p; $('meta[name=theme-color]')?.setAttribute('content', p); android()?.setPaper(p, S.theme == 'night'); pad?.look(); if (tab == 'Notes' && !reader && !pad && main.childElementCount) notes(main); }
addEventListener('panna-look', look); addEventListener('panna-show', () => show()); addEventListener('panna-books', () => { if (tab == 'Library') refresh(); if (tab == 'Storage') storage(main); });

app.addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('button'); if (!b || reader?.el.contains(b) || pad?.el.contains(b) || b.closest('.dlg,.zoom')) return; if (b.dataset.tab) return show(b.dataset.tab); void (settingClick(b) || libraryClick(b, main) || storeClick(b) || othersClick(b, main)); });
let hold = 0, held = false; const menu = (t: EventTarget | null) => { const b = (t as Element).closest<HTMLElement>('.bk .open'), k = b && books.find(x => x.id == b.dataset.open); if (k && !$('.dlg')) { held = true; bookMenu(k); } return !!k; };
app.addEventListener('contextmenu', e => { if (menu(e.target)) e.preventDefault(); });
app.addEventListener('pointerdown', e => { clearTimeout(hold); held = false; const t = e.target; if (e.pointerType == 'touch' && (t as Element).closest('.bk .open')) hold = window.setTimeout(() => menu(t), 520); }, true);
app.addEventListener('click', e => { if (held) { held = false; e.stopPropagation(); e.preventDefault(); } }, true); // the tap that ends a long press is not a tap
for (const n of ['pointerup', 'pointercancel', 'pointermove'] as const) app.addEventListener(n, e => { if (n != 'pointermove' || Math.hypot(e.movementX, e.movementY) > 6) clearTimeout(hold); });

/** One step back, for the Android back button and Escape. Returns false on the library's first screen. */
function back(): boolean { if (closeDialog() || closePicture()) return true; if (pad) return pad.back(); if (reader) { if (!reader.back()) reader.close(); return true; } if (closeSearch(main)) return true; if (tab != 'Library') { show('Library'); return true; } return false; }
addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as Element).tagName) && (e.target as HTMLInputElement).type != 'range', cmd = e.metaKey || e.ctrlKey, k = e.key;
  if (k == 'Escape') { if (back()) e.preventDefault(); return; } if (typing || $('.dlg')) return; const t = pad ?? reader;
  if (cmd && t && k.toLowerCase() == 'z') { e.preventDefault(); t.undo(e.shiftKey); } else if (cmd && t && (k == '=' || k == '+' || k == '-' || k == '0')) { e.preventDefault(); t.zoom(k == '0' ? 0 : k == '-' ? -1 : 1); } else if (cmd && k.toLowerCase() == 'o') { e.preventDefault(); if (!t) choose(); }
  else if (cmd && k.toLowerCase() == 'f' && reader) { e.preventDefault(); void reader.act('toc').then(() => $('[data-toc=Search]')?.click()); } else if (cmd || e.altKey) return;
  else if (reader && !$('.sheetp')) { const on = (e.target as Element).closest('button,input'); if (k == 'ArrowRight' || k == 'PageDown' || k == ' ' && !on) { if (on?.matches('input')) return; e.preventDefault(); void reader.advance(1); } else if (k == 'ArrowLeft' || k == 'PageUp') { if (on?.matches('input')) return; e.preventDefault(); void reader.advance(-1); } else if (k == 'Enter' && !on) reader.hud(!$('.hud')); }
  else if (!t && (k == 'ArrowRight' || k == 'ArrowLeft')) { const d = k == 'ArrowRight' ? 1 : -1; if (tab == 'Library') pageBy(main, d); if (tab == 'Store') storeTurn(d); }
});
for (const n of ['dragover', 'drop'] as const) addEventListener(n, e => { e.preventDefault(); if (n == 'drop' && !reader && !pad) void add([...e.dataTransfer?.files ?? []].map(f => ({ name: f.name, blob: f }))); });
let lw = W(), lh = H(), rt = 0; new ResizeObserver(() => { if (W() == lw && H() == lh || !W()) return; lw = W(); lh = H(); if (!reader && !pad) { if (tab == 'Library') refresh(); if (tab == 'Store') resizeStore(); } pad?.refit(); clearTimeout(rt); rt = window.setTimeout(() => void reader?.relayout().catch(console.error), 60); }).observe(app);
document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); }); addEventListener('pagehide', () => void flush());
for (const n of ['gesturestart', 'gesturechange']) addEventListener(n, e => e.preventDefault()); addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });

window.panna = { back, turn: (d: number) => void reader?.advance(d), flush: () => void flush(), saveReady, hand: handed, incoming: () => void incoming(), books, get reader() { return reader; }, get pad() { return pad; } };
mac()?.onBooks(b => void add(b.map(f => ({ name: f.name, blob: new Blob([f.data as BlobPart]) })))); mac()?.onMenu(w => { if (w == 'add' && !reader && !pad) choose(); if (w == 'in') (pad ?? reader)?.zoom(1); if (w == 'out') (pad ?? reader)?.zoom(-1); if (w == 'fit') (pad ?? reader)?.zoom(0); });
look();
void (async () => {
  try { await db.open(); await load(); } catch (e) { console.error(e); main.innerHTML = '<div class="empty" style="padding:40px 24px"><strong>Panna couldn’t open your library</strong><p>Your books are still on this device. Close Panna and open it again. If it keeps happening, restart the device and check that it has free space.</p></div>'; return; }
  void navigator.storage?.persist?.().catch(() => {}); show(); void document.fonts.ready.then(() => { if (tab == 'Library' && !reader) refresh(); }); await incoming();
})();
addEventListener('unhandledrejection', e => { console.error(e.reason); if ((e.reason as Error)?.name == 'QuotaExceededError') say('There isn’t enough free space on this device.'); });
