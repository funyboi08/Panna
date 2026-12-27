import * as db from '../core/db';
import { BookError } from '../core/epub';
import { addBook } from '../core/importer';
import { android } from '../core/platform';
import { S, set } from '../core/settings';
import type { Book } from '../core/types';
import { hands } from '../ink/touch';
import { openBook } from '../reader/reader';
import { $, $$, btn, cover, dialog, esc, H, I, ic, make, phone, say } from '../ui/parts';
import { books, flush, saveBook } from '../ui/state';

const FILTERS = ['All books', 'Reading', 'Starred', 'Finished']; let filter = FILTERS[0]!, q: string | null = null, page = 0, pages = 1, stop: (() => void) | null = null, redraw = () => {};
export const current = () => books.filter(b => b.opened).sort((a, b) => b.opened - a.opened)[0];
export function library(main: HTMLElement) {
  redraw = () => { if ($('.grid', main)) shelf(main); };
  main.innerHTML = (q === null ? `<div class="top"><div class="tabs" role="group" aria-label="Show">${FILTERS.map(f => `<button data-f="${f}" aria-pressed="${f == filter}">${f}</button>`).join('')}</div><span class="sp"></span>${btn('find', ic.search, 'Search library')}${btn('add', ic.plus, 'Add books')}</div>`
    : `<div class="top"><div class="search">${I(ic.search)}<input id="q" type="search" placeholder="Title or author" aria-label="Search library" autocomplete="off" value="${esc(q)}"></div>${btn('unfind', ic.x, 'Close search')}</div>`)
    + `<button class="resume" hidden></button><div class="grid"></div><div class="foot"><span></span>${btn('view', S.list ? ic.grid : ic.list, S.list ? 'Show covers' : 'Show as list', '', 24)}${btn('gp-', ic.prev, 'Previous page', '', 24)}<b></b>${btn('gp+', ic.next, 'Next page', '', 24)}</div>`;
  const i = $<HTMLInputElement>('#q', main); if (i) i.oninput = () => { q = i.value; page = 0; shelf(main); };
  const g = $('.grid', main)!; stop?.(); let f = 1; stop = grip(g, d => flip(main, d), (x, end) => { f = Math.max(.6 / S.shelf, Math.min(1.8 / S.shelf, f * x)); g.style.transform = end ? '' : `scale(${f})`; if (end) { set({ shelf: S.shelf * f, list: false }); f = 1; shelf(main); } });
  shelf(main);
}
/** Swipe between pages of covers, or pinch to make the covers bigger and smaller. */
export function grip(g: HTMLElement, flip: (d: number) => void, zoom: (f: number, end: boolean) => void) {
  let x = 0, y = 0, on = false, swiped = -1e3; const c = new AbortController(), s = { signal: c.signal };
  g.addEventListener('pointerdown', e => { on = e.pointerType != 'mouse' && e.isPrimary; x = e.clientX; y = e.clientY; }, s); g.addEventListener('pointerup', e => { const dx = e.clientX - x; if (on && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - y) * 1.4) { swiped = performance.now(); flip(dx < 0 ? 1 : -1); } on = false; }, s);
  g.addEventListener('click', k => { if (performance.now() - swiped < 90) { k.stopPropagation(); k.preventDefault(); } }, { ...s, capture: true });
  const two = hands(g, { want: () => null, wheel: undefined, pinch: k => { on = false; zoom(k, false); }, pinched: () => zoom(1, true) }); const T = new Map<number, PointerEvent>(); let d = 0;
  g.addEventListener('pointerdown', e => { if (e.pointerType == 'touch') T.set(e.pointerId, e); if (T.size == 2) { const [a, b] = [...T.values()] as [PointerEvent, PointerEvent]; d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); on = false; } }, s);
  g.addEventListener('pointermove', e => { if (!T.has(e.pointerId)) return; T.set(e.pointerId, e); if (T.size == 2 && d) { const [a, b] = [...T.values()] as [PointerEvent, PointerEvent], n = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); zoom(n / d, false); d = n; } }, s);
  for (const n of ['pointerup', 'pointercancel'] as const) addEventListener(n, e => { if (T.delete(e.pointerId) && d && T.size < 2) { d = 0; zoom(1, true); } }, s);
  return () => { two(); c.abort(); };
}
const flip = (m: HTMLElement, d: number) => { if (page + d >= 0 && page + d < pages) { page += d; shelf(m); } };
function shelf(main: HTMLElement) {
  const g = $('.grid', main)!, k = q?.toLowerCase().trim() ?? ''; let L = books;
  if (q !== null) L = L.filter(b => (b.title + ' ' + b.author).toLowerCase().includes(k)); else if (filter == 'Reading') L = L.filter(b => b.opened && !b.finished); else if (filter == 'Starred') L = L.filter(b => b.starred); else if (filter == 'Finished') L = L.filter(b => b.finished);
  const r = $('.resume', main)!, c = current(); r.hidden = q !== null || filter != FILTERS[0] || !c; if (c) { r.dataset.open = c.id; r.innerHTML = `${cover(c)}<span><strong>${esc(c.title)}</strong><small>${c.pages ? `Page ${c.page} of ${c.pages}` : c.progress ? `${c.progress}% read` : 'Just started'}</small></span><span class="go">Continue</span>`; }
  g.classList.toggle('list', S.list); g.style.rowGap = ''; const st = getComputedStyle(g), gx = parseFloat(st.columnGap) || 0, gy = parseFloat(st.rowGap) || 0, w = g.clientWidth - parseFloat(st.paddingLeft) * 2, h = g.clientHeight - parseFloat(st.paddingTop), cap = phone() ? H() <= 500 ? 24 : 43 : 50; let cols = 1, rows = 1;
  if (S.list) rows = Math.max(1, Math.floor(h / 88)); else {
    const min = (phone() ? 96 : 112) * S.shelf, max = (phone() ? 150 : 200) * S.shelf; let best = -1;
    for (let n = 1; n < 16; n++) { const cw = (w - gx * (n - 1)) / n; if (cw < min || cw > max) continue; const ch = cw * 1.5 + cap, rr = Math.floor((h + gy) / (ch + gy)), fill = rr * ch * cw * n / (w * h); if (rr && fill > best) { best = fill; cols = n; rows = rr; } }
    if (best < 0) { const cw = Math.max(60, Math.min(max, (h - cap) / 1.5)); cols = Math.max(1, Math.floor((w + gx) / (cw + gx))); }
  }
  g.style.gridTemplateColumns = `repeat(${cols},minmax(0,1fr))`; if (!S.list && rows > 1) { const ch = (w - gx * (cols - 1)) / cols * 1.5 + cap; g.style.rowGap = Math.min(48, Math.max(gy, (h - ch * rows) / (rows - 1) - 4)) + 'px'; }
  const per = Math.max(1, cols * rows); pages = Math.max(1, Math.ceil(L.length / per)); page = Math.min(page, pages - 1);
  const card = (b: Book) => `<div class="bk"><button class="open" data-open="${b.id}">${cover(b, `${b == c && !b.finished ? `<span class="tag pc now">${b.progress}%</span>` : ''}<span class="tag ft"><i>${b.format.toUpperCase()}</i>${b.finished ? '<b>Read</b>' : b.progress && b != c ? `<b>${b.progress}%</b>` : ''}</span>`)}<span class="sr">${b.finished ? 'Finished' : b.progress + '% read'}</span><span><span class="cap">${esc(b.title)}</span><span class="by">${esc(b.author)}</span></span></button><button class="star" data-star="${b.id}" aria-pressed="${b.starred}" aria-label="Star ${esc(b.title)}"><i>${I(ic.star, 19).replace('fill="none"', `fill="${b.starred ? 'currentColor' : 'none'}"`)}</i></button></div>`;
  g.innerHTML = L.length ? L.slice(page * per, (page + 1) * per).map(card).join('') : books.length ? `<div class="empty">${q ? 'No title or author matches that.' : filter == 'Starred' ? 'Star a book and it will show up here.' : filter == 'Finished' ? 'Books you finish will show up here.' : 'Books you have started will show up here.'}</div>` : '<div class="empty"><strong>Your library is empty</strong><p>Get a free book from the store, or add your own PDF and EPUB files.</p><button class="btn fill" data-tab="Store">Browse free books</button><button class="btn" data-a="add">Choose files</button></div>';
  $('.foot span', main)!.textContent = `${L.length} ${L.length == 1 ? 'book' : 'books'}`; $('.foot b', main)!.textContent = `${page + 1} / ${pages}`; ($('[data-a="gp-"]', main) as HTMLButtonElement).disabled = !page; ($('[data-a="gp+"]', main) as HTMLButtonElement).disabled = page >= pages - 1;
}
export const refresh = () => redraw();
export const closeSearch = (m: HTMLElement) => { if (q === null) return false; q = null; library(m); return true; };
export const pageBy = flip;
export function libraryClick(b: HTMLElement, m: HTMLElement): boolean {
  const d = b.dataset, a = d.a;
  if (a == 'find') { q = ''; library(m); $('#q', m)!.focus(); } else if (a == 'unfind') closeSearch(m); else if (a == 'view') { set({ list: !S.list }); library(m); } else if (a == 'gp-') flip(m, -1); else if (a == 'gp+') flip(m, 1); else if (a == 'add') choose();
  else if (d.f) { filter = d.f; page = 0; library(m); } else if (d.open) { const k = books.find(x => x.id == d.open); if (k) void openBook(k, () => dispatchEvent(new CustomEvent('panna-show'))); }
  else if (d.star) { const k = books.find(x => x.id == d.star); if (k) { k.starred = !k.starred; void saveBook(k); shelf(m); $(`[data-star="${CSS.escape(k.id)}"]`, m)?.focus(); } } else return false; return true;
}
export function bookMenu(b: Book) {
  dialog(b.title, [b.author, b.format.toUpperCase()].filter(Boolean).join(', '), [{ label: b.starred ? 'Remove star' : 'Star', act: () => { b.starred = !b.starred; void saveBook(b); refresh(); } }, { label: b.finished ? 'Mark as unread' : 'Mark as finished', act: () => { b.finished = !b.finished; b.progress = b.finished ? 100 : 0; void saveBook(b); refresh(); } }, { label: 'Remove book', act: () => remove(b, refresh) }]);
}
export function remove(b: Book, then: () => void) { dialog(`Remove ${b.title}?`, 'This deletes the book, your place, its highlights and its notes from this device.', [{ label: 'Keep it' }, { label: 'Remove', fill: true, act: async () => { await flush(); await db.removeBook(b.id); books.splice(books.indexOf(b), 1); then(); } }]); }

/* ---------- adding books ---------- */
export function choose() { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.pdf,.epub,application/pdf,application/epub+zip'; i.onchange = () => void add([...i.files ?? []].map(f => ({ name: f.name, blob: f }))); i.click(); }
export async function add(files: { name: string; blob: Blob }[]) {
  if (!files.length) return; const bad: string[] = []; let n = 0, same = 0, last: Book | undefined; const note = make('toast', 'Adding…'); note.setAttribute('role', 'status'); $('.app')!.append(note);
  for (const [i, f] of files.entries()) {
    note.textContent = files.length > 1 ? `Adding ${i + 1} of ${files.length}…` : `Adding ${f.name.slice(0, 60)}…`;
    try { const { book, isNew } = await addBook(f.blob, f.name); last = book; if (isNew) { books.unshift(book); n++; } else same++; } catch (e) { if (!(e instanceof BookError)) console.error('add', e); bad.push(`${f.name}: ${e instanceof BookError ? e.message : 'This file couldn’t be opened. It may be damaged.'}`); }
  }
  note.remove(); dispatchEvent(new CustomEvent('panna-show'));
  if (bad.length) dialog(bad.length == files.length ? 'Nothing was added' : `${n} added, ${bad.length} not added`, bad.slice(0, 4).join('\n') + (bad.length > 4 ? `\nand ${bad.length - 4} more.` : ''), [{ label: 'Close', fill: true }]); else say(n > 1 ? `Added ${n} books.` : n ? `Added ${last!.title}.` : same > 1 ? 'Those books are already in your library.' : `${last!.title} is already in your library.`);
}
/** Books opened with Panna from another app on Android. */
export async function incoming() { const a = android(); if (!a) return; const names = JSON.parse(a.waiting()) as string[]; if (!names.length) return; const files: { name: string; blob: Blob }[] = []; for (const [i, name] of names.entries()) { try { const r = await fetch('/incoming/' + i); if (r.ok) files.push({ name, blob: await r.blob() }); } catch (e) { console.error(e); } } a.taken(); if (files.length) await add(files); else say('That file couldn’t be read.'); }
export { $$ };
