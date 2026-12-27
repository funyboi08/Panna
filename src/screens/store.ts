import { gutenberg, search, textbooks, type Catalogue, type Free } from '../core/catalog';
import { cancel, get, jobs, onChange } from '../core/downloads';
import type { Book } from '../core/types';
import { openBook } from '../reader/reader';
import { $, $$, btn, esc, I, ic, say, size } from '../ui/parts';
import { drawn } from '../ui/covers';
import { books } from '../ui/state';
import { grip } from './library';

let cat: Catalogue | null = null, text: Free[] = [], q = '', topic = 'Popular', lang = '', page = 0, pages = 1, list: Free[] = [], key = '', stop: (() => void) | null = null, host: HTMLElement | null = null;
const name = (c: string) => { try { return new Intl.DisplayNames(undefined, { type: 'language' }).of(c) ?? c; } catch { return c; } };
const owned = (f: Free) => books.find(b => b.source == f.key);
const nice = (c: string) => c.replace(/ - /, ': ').replace('Science-Fiction', 'Science fiction');
export function store(main: HTMLElement) {
  host = main; main.innerHTML = `<div class="top"><h1>Free books</h1><div class="search">${I(ic.search)}<input id="sq" type="search" placeholder="Search title or author" aria-label="Search free books" autocomplete="off" value="${esc(q)}"></div></div><div class="picks"><label class="pick"><span class="sr">Subject</span><select id="topic"></select></label><label class="pick"><span class="sr">Language</span><select id="lang"></select></label></div><div class="shop"><p class="wait">Opening the catalogue…</p></div><div class="foot"><span></span>${btn('sp-', ic.prev, 'Previous page', '', 24)}<b></b>${btn('sp+', ic.next, 'Next page', '', 24)}</div>`;
  const i = $<HTMLInputElement>('#sq', main)!; let t = 0; i.oninput = () => { clearTimeout(t); t = window.setTimeout(() => { q = i.value; page = 0; show(); }, 160); }; stop?.(); stop = grip($('.shop', main)!, turn, () => {});
  void Promise.all([gutenberg(), textbooks()]).then(([c, x]) => { cat = c; text = x; if (!$('#topic', main)) return; menus(main); show(); }, e => { console.error(e); const s = $('.shop', main); if (s) s.innerHTML = '<div class="empty">The book list couldn’t be opened. Close Panna and open it again.</div>'; });
}
function menus(main: HTMLElement) {
  const o = (v: string, l: string, on: boolean) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(l)}</option>`, T = $<HTMLSelectElement>('#topic', main)!, L = $<HTMLSelectElement>('#lang', main)!, c = cat!;
  T.innerHTML = `${o('Popular', 'Popular', topic == 'Popular')}${o('Textbooks', `Textbooks (${text.length})`, topic == 'Textbooks')}${o('All', `All ${c.books.length.toLocaleString()} books`, topic == 'All')}<optgroup label="Subjects">${c.cats.map((n, i) => [nice(n), i] as const).sort((a, b) => a[0].localeCompare(b[0])).map(([n, i]) => o(String(i), n, topic == String(i))).join('')}</optgroup>`; T.onchange = () => { topic = T.value; page = 0; show(); };
  L.innerHTML = o('', 'Every language', !lang) + c.langs.slice(0, 60).map(l => o(l, name(l), l == lang)).join(''); L.onchange = () => { lang = L.value; page = 0; if (topic == 'Popular' && lang) { topic = 'All'; T.value = 'All'; } show(); };
}
function find(): Free[] {
  const c = cat!, w = q.trim().toLowerCase(), t = text.filter(b => !w || w.split(/\s+/).every(x => (b.title + ' ' + b.author + ' openstax textbook').toLowerCase().includes(x)));
  if (topic == 'Textbooks') return t; const r = topic == 'Popular' && !w ? c.books.slice(0, c.popular).filter(b => !lang || b.lang.split(',').includes(lang)) : search(c, q, /^\d+$/.test(topic) ? +topic : -1, lang); return w && !/^\d+$/.test(topic) && (!lang || lang == 'en') ? [...t.slice(0, 12), ...r] : r;
}
function show() {
  const m = host, s = m && $('.shop', m); if (!s || !cat) return; const k = [q, topic, lang].join('|'); if (k != key || !list.length) { list = find(); key = k; }
  const cols = s.clientWidth >= 700 ? 2 : 1, rows = Math.max(1, Math.floor((s.clientHeight - 4) / 96)), per = cols * rows; pages = Math.max(1, Math.ceil(list.length / per)); page = Math.max(0, Math.min(page, pages - 1)); s.style.gridTemplateColumns = `repeat(${cols},minmax(0,1fr))`; s.style.gridTemplateRows = `repeat(${rows},96px)`;
  s.innerHTML = list.slice(page * per, (page + 1) * per).map(f => `<div class="row" data-key="${f.key}"><span class="cv">${drawn(f.title, f.author)}<img src="${esc(f.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false"></span><div><strong>${esc(f.title)}</strong><small>${esc(f.author || 'Unknown author')}${f.lang && f.lang != 'en' ? `, ${esc(name(f.lang.split(',')[0]!))}` : ''}${f.size ? `, PDF, ${size(f.size)}` : ''}</small></div><span class="do">${state(f)}</span></div>`).join('') || `<div class="empty">No free book matches that. Try fewer words, or another subject or language.</div>`;
  $$<HTMLImageElement>('.cv img', s).forEach(i => { i.onerror = () => i.remove(); i.onload = () => { i.classList.add('in'); }; });
  $('.foot span', m)!.textContent = `${list.length.toLocaleString()} ${list.length == 1 ? 'book' : 'books'}`; $('.foot b', m)!.textContent = `${(page + 1).toLocaleString()} / ${pages.toLocaleString()}`; ($('[data-a="sp-"]', m) as HTMLButtonElement).disabled = !page; ($('[data-a="sp+"]', m) as HTMLButtonElement).disabled = page >= pages - 1;
}
function state(f: Free) {
  const j = jobs.get(f.key), t = esc(f.title); if (owned(f)) return `<button class="btn fill" data-read="${f.key}" aria-label="Read ${t}">Read</button>`; if (!j) return `<button class="btn" data-get="${f.key}" aria-label="Get ${t}">Get</button>`; if (j.state == 'failed') return `<button class="btn" data-get="${f.key}" aria-label="Try getting ${t} again">Try again</button>`;
  const p = j.size ? Math.min(100, Math.round(j.got / j.size * 100)) : 0; return `<button class="btn load" data-stop="${f.key}" aria-label="Stop getting ${t}" style="--p:${p}%">${j.state == 'waiting' ? 'Waiting' : j.state == 'saving' ? 'Saving' : j.size ? p + '%' : size(j.got)}</button>`;
}
const byKey = (k: string) => list.find(f => f.key == k) ?? text.find(f => f.key == k) ?? cat?.books.find(f => f.key == k);
onChange(k => { const f = byKey(k), j = jobs.get(k); if (j?.state == 'failed') say(`${f?.title ?? 'The book'} wasn’t downloaded. ${j.why}`); const e = host && $(`[data-key="${k}"] .do`, host); if (!e || !f) return; const old = $('button', e), html = state(f); if (old?.dataset.stop && html.includes('data-stop')) { const p = j?.size ? Math.min(100, Math.round(j.got / j.size * 100)) : 0; old.style.setProperty('--p', p + '%'); old.textContent = j!.state == 'saving' ? 'Saving' : j!.state == 'waiting' ? 'Waiting' : j!.size ? p + '%' : size(j!.got); } else { const had = document.activeElement == old; e.innerHTML = html; if (had) $('button', e)?.focus(); } });
export const turn = (d: number) => { if (page + d >= 0 && page + d < pages) { page += d; show(); } };
export const resizeStore = () => show();
export const downloaded = (b: Book) => { if (!books.some(x => x.id == b.id)) books.unshift(b); else if (b.source) books.find(x => x.id == b.id)!.source ??= b.source; say(`${b.title} is in your library. You can read it offline.`); dispatchEvent(new CustomEvent('panna-books')); };
export function storeClick(b: HTMLElement): boolean {
  const d = b.dataset; if (d.a == 'sp-') turn(-1); else if (d.a == 'sp+') turn(1); else if (d.get) { const f = byKey(d.get); if (f) get(f, downloaded); } else if (d.stop) cancel(d.stop); else if (d.read) { const f = byKey(d.read), k = f && owned(f); if (k) void openBook(k, () => dispatchEvent(new CustomEvent('panna-show'))); } else return false; return true;
}
