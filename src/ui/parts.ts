import { PAPERS, S, set, type Settings } from '../core/settings';
import type { Book } from '../core/types';
import { drawn } from './covers';

export const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s);
export const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<T>(s)];
/** Titles and names come from files other people made, so they never reach the page as code. */
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const make = (cls: string, html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
export const I = (d: string, s = 26) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ic = {
  lib: '<path d="M5 4h11l3 3v13H5zM16 4v3h3M8 9h5M8 13h8M8 16.500h8"/>', store: '<path d="M4 10v10h16V10M3 9l2-5h14l2 5c0 3-4.500 3-4.500 0 0 3-4.500 3-4.500 0 0 3-4.500 3-4.500 0C7.500 12 3 12 3 9z"/>',
  notes: '<path d="M6 4h13v16H6zM15.500 4v16M4 8h3.500M4 12h3.500M4 16h3.500"/>', disk: '<path d="M4 4h13l3 3v13H4zM8 4v5h7V4M7 20v-7h10v7"/>',
  set: '<path d="M8 3.500h8L21 12l-5 8.500H8L3 12z"/><circle cx="12" cy="12" r="3"/>', search: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>', list: '<path d="M4 6h16M4 12h16M4 18h16"/>', prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', back: '<path d="M20 12H4M10 6l-6 6 6 6"/>',
  toc: '<path d="M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h11"/>', write: '<path d="M4 20l1.200-4.800L16.500 4a2 2 0 0 1 3 3L8.500 18.500z"/><path d="M14 6.500l3.300 3.300"/>',
  pencil: '<path d="M12 3l3.500 7v11h-7V10zM8.500 10h7M10.800 5.500h2.400"/>', soft: '<path d="M10.500 3h3l3 6v12h-9V9zM7.500 9h9M7.500 13h9"/>', ball: '<path d="M12 3l1.500 3v3h2v12h-7V9h2V6zM8.500 17h7"/>', pen: '<path d="M12 3l4.500 9-2 5h-5l-2-5zM12 3v8M9.500 17v4h5v-4"/><circle cx="12" cy="12" r="1.200"/>',
  brush: '<path d="M12 3c3.500 3 4 6 2.500 9h-5C8 9 8.500 6 12 3zM9 12h6v2.500H9zM10 14.500L10.700 21h2.600l.7-6.500"/>', marker: '<path d="M10 3h4v5h-4zM8 8h8v13H8zM8 12h8"/>',
  hi: '<path d="M8 13l7-9 5 4-7 9zM8 13l-2 5 3 .500 4-1.500M4 21h16"/>', er: '<path d="M4 15l9-10 7 6-8 9H8zM9 9.500l7 6"/>', undo: '<path d="M8 5L4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H9"/>', redo: '<path d="M16 5l4 4-4 4M20 9H10a5.500 5.500 0 0 0 0 11h5"/>',
  hand: '<path d="M7 13V6.500a1.500 1.500 0 0 1 3 0V11M10 11V4.500a1.500 1.500 0 0 1 3 0V11M13 11V5.500a1.500 1.500 0 0 1 3 0V12M16 12V8.500a1.500 1.500 0 0 1 3 0V15a6.500 6.500 0 0 1-6.500 6.500c-3 0-4.500-1.300-6-3.800L3.700 13.300a1.500 1.500 0 0 1 2.500-1.600L7 13"/>', lock: '<path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>', unlock: '<path d="M6 11h12v9H6zM8.500 11V7a3.500 3.500 0 0 1 6.800-1.200"/>',
  x: '<path d="M5 5l14 14M19 5L5 19"/>', out: '<path d="M14.500 5l-7 7 7 7"/>', star: '<path d="M12 3.500l2.600 5.500 6 .800-4.400 4.200 1.100 6L12 17l-5.300 3 1.100-6L3.400 9.800l6-.800z"/>', crop: '<path d="M7 2v15h15M2 7h15v15"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
};
export const logo = (s: number) => `<svg width="${s}" height="${s}" viewBox="0 0 48 48" aria-hidden="true"><path d="M8 4h20l12 12v28H8z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M28 4v12h12z" fill="var(--gem)"/><path d="M28 4v12l5-7z" fill="#fff" opacity=".28"/><path d="M15 24h18M15 30h18M15 36h11" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
export const EAR = '<svg viewBox="0 0 46 46" aria-hidden="true"><path class="off" d="M22 0L46 24" fill="none" stroke="currentColor" stroke-width="1.500"/><g class="onn"><path d="M0 0H46V46z" fill="var(--bg)"/><path d="M0 0V40Q0 46 6 46H46z" fill="var(--gem)"/><path d="M0 0L16 31 46 46z" fill="#fff" opacity=".18"/></g></svg>';

export const app = () => $('.app')!;
export const W = () => app().clientWidth, H = () => app().clientHeight, phone = () => Math.min(W(), H()) <= 500;
export const btn = (a: string, icon: string, label: string, more = '', size = 26) => `<button class="ic" data-a="${a}" aria-label="${esc(label)}" ${more}>${I(icon, size)}</button>`;
export const size = (n: number) => n >= 1 << 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n >= 1 << 20 ? `${(n / 2 ** 20).toFixed(n < 10 << 20 ? 1 : 0)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
export function when(t: number): string {
  const d = new Date(t), now = new Date(), day = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 864e5);
  return Date.now() - t < 6e4 ? 'Just now' : day == 0 ? 'Today' : day == 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(d.getFullYear() == now.getFullYear() ? {} : { year: 'numeric' }) });
}
const urls = new WeakMap<Blob, string>();
export const urlOf = (b: Blob) => { let u = urls.get(b); if (!u) urls.set(b, u = URL.createObjectURL(b)); return u; };
export const cover = (b: Pick<Book, 'title' | 'author'> & { cover?: Blob }, tags = '') => `<span class="cv">${b.cover ? `<img src="${urlOf(b.cover)}" alt="" draggable="false">` : drawn(b.title, b.author)}${tags}</span>`;

export const seg = (k: keyof Settings, o: readonly string[]) => `<div class="seg" role="group">${o.map(x => `<button data-seg="${k}" data-v="${x}" aria-pressed="${S[k] == x}">${x}</button>`).join('')}</div>`;
export const themes = () => `<div class="themes" role="group" aria-label="Paper colour">${Object.entries(PAPERS).map(([k, [n, b, c]]) => `<button data-theme-to="${k}" style="background:${b};color:${c}" aria-pressed="${S.theme == k}">${n}</button>`).join('')}</div>`;
export const press = (sel: string, on: (b: HTMLElement) => boolean, r?: ParentNode) => $$(sel, r).forEach(b => b.setAttribute('aria-pressed', String(on(b))));
/** Handles the setting buttons above, wherever they are shown. */
export function settingClick(b: HTMLElement): boolean {
  const d = b.dataset;
  if (d.themeTo) { set({ theme: d.themeTo as Settings['theme'] }); press('[data-theme-to]', x => x.dataset.themeTo == d.themeTo); }
  else if (d.seg) { set({ [d.seg]: d.v } as Partial<Settings>); press(`[data-seg=${d.seg}]`, x => x.dataset.v == d.v); }
  else return false;
  dispatchEvent(new CustomEvent('panna-look')); return true;
}

let toast = 0;
export function say(t: string) { $('.toast')?.remove(); const e = make('toast', esc(t)); e.setAttribute('role', 'status'); app().append(e); clearTimeout(toast); toast = window.setTimeout(() => e.remove(), Math.max(3200, t.length * 65)); }
export interface Answer { label: string; fill?: boolean; act?: (text: string) => unknown }
let shut: (() => void) | null = null;
export const closeDialog = () => { if (!shut) return false; shut(); return true; };
export function dialog(title: string, text: string, answers: Answer[], body = '') {
  closeDialog(); const f = document.activeElement as HTMLElement | null, s = make('scrim'); s.style.zIndex = '39';
  const d = make('dlg', `<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${body}<div class="bs">${answers.map((b, i) => `<button class="btn ${b.fill ? 'fill' : ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>`);
  d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', title);
  shut = () => { s.remove(); d.remove(); shut = null; f?.isConnected && f.focus({ preventScroll: true }); }; s.onclick = shut;
  const field = $<HTMLInputElement>('textarea,input', d);
  d.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (!b) return; const v = field?.value ?? ''; shut?.(); void answers[+b.dataset.i!]!.act?.(v); };
  d.onkeydown = e => {
    if (e.key == 'Enter' && field?.tagName == 'INPUT' && e.target == field) { e.preventDefault(); $('.fill', d)?.click(); } // or else the same key also presses the button behind the box
    if (e.key == 'Tab') { const F = $$('button,input,textarea', d), i = F.indexOf(document.activeElement as HTMLElement), n = i + (e.shiftKey ? -1 : 1); if (n < 0 || n >= F.length) { e.preventDefault(); F.at(n < 0 ? -1 : 0)!.focus(); } }
  };
  app().append(s, d); const first = field?.dataset.quiet == null ? field : null; (first ?? $('.fill', d) ?? $('button', d))?.focus(); first?.select?.();
}
/** Runs something that may fail, and tells the person in plain words when it does. */
export async function attempt(f: () => unknown, sorry = 'That didn’t work. Try again.') { try { await f(); } catch (e) { console.error(e); say((e as Error)?.name == 'QuotaExceededError' ? 'There isn’t enough free space on this device.' : sorry); } }
