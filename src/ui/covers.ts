import { esc } from './parts';
/** Drawn covers, for books that have none of their own. */
const rng = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const rep = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');
const cut = (s: string, n: number) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
export function drawn(title: string, author: string): string {
  let n = 7; for (const c of title + author) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  const r = rng(n), d = (n >> 3) % 2, bg = d ? '#33322d' : '#cdc8ba', fg = d ? '#efece2' : '#22211d', c = d ? '#a8a395' : '#6d6a5f';
  const art = [
    () => rep(16, i => `<path d="M0 ${130 + i * 11}Q50 ${110 + i * 11 + r() * 24} 100 ${130 + i * 11}T200 ${130 + i * 11}" fill="none" stroke="${c}" stroke-width="${1 + r() * 4}"/>`),
    () => rep(24, i => `<rect x="${i % 4 * 46 + 12}" y="${148 + (i / 4 | 0) * 25}" width="${14 + r() * 28}" height="19" fill="${c}" opacity="${.35 + r() * .65}"/>`),
    () => rep(7, i => `<circle cx="${100 + (r() - .5) * 40}" cy="${214 + (r() - .5) * 30}" r="${76 - i * 10}" fill="${i % 2 ? c : bg}"/>`),
    () => rep(20, i => `<path d="M100 300L${i * 22 - 110} 142" stroke="${c}" stroke-width="${1 + r() * 5}"/>`),
  ][n % 4]!();
  const L = ['']; for (const w of cut(title.split(/[;:]/)[0]!, 60).split(' ')) { const t = (L.at(-1) + ' ' + w).trim(); if (t.length > 13 && L.at(-1)) L.push(w); else L[L.length - 1] = t; }
  const T = (y: number, s: number, t: string) => `<text x="16" y="${y + 13}" font-size="${s}">${esc(cut(t, s > 15 ? 17 : 26))}</text>`, rows = L.slice(0, 4);
  return `<svg viewBox="0 0 200 300" preserveAspectRatio="none" aria-hidden="true" font-family="Literata,Georgia,serif" fill="${fg}"><rect width="200" height="300" fill="${bg}"/>${art}${rows.map((x, i) => T(30 + i * 24, 21, x)).join('')}${T(30 + rows.length * 24 - 3, 13, author)}</svg>`;
}
