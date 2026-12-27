import type { Mark, Pos, TocItem } from '../core/types';
const W = /[\p{L}\p{M}\p{N}’'-]/u;
/** Grows a selection to whole words and drops the spaces around it. */
export function snap(t: string, a: number, b: number): [number, number] {
  if (a > b) [a, b] = [b, a]; a = Math.max(0, a); b = Math.min(t.length, b);
  while (a < b && /\s/.test(t[a]!)) a++; while (b > a && /\s/.test(t[b - 1]!)) b--;
  if (a < t.length && W.test(t[a]!)) while (a > 0 && W.test(t[a - 1]!)) a--; if (b > 0 && W.test(t[b - 1]!)) while (b < t.length && W.test(t[b]!)) b++; return [a, b];
}
/** A new highlight takes in the ones it overlaps, and keeps their notes. */
export function merge(all: Mark[], m: Mark): { add: Mark; del: Mark[] } {
  const del = all.filter(x => x.kind == 'highlight' && x.s == m.s && x.a < m.b && x.b > m.a); if (!del.length) return { add: m, del };
  const note = [...del.map(d => d.note), m.note].filter(Boolean).join('\n'); return { add: { ...m, a: Math.min(m.a, ...del.map(d => d.a)), b: Math.max(m.b, ...del.map(d => d.b)), ...(note ? { note } : {}) }, del };
}
export const before = (a: Pos, b: Pos) => a.s < b.s || a.s == b.s && a.o < b.o;
/** The chapter that is showing: the last one that starts before the end of the screen. */
export function chapterAt(toc: TocItem[], end: Pos) { let k = -1; for (let i = 0; i < toc.length; i++) if (before({ s: toc[i]!.s, o: toc[i]!.o ?? 0 }, end)) k = i; else if (toc[i]!.s > end.s) break; return k; }
/** Finds text whatever its capitals or line breaks, and treats what was typed as plain text. */
export function finder(q: string): RegExp | null { const w = q.trim().split(/\s+/).filter(Boolean); return w.join('').length < 2 ? null : new RegExp(w.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’‘]/g, "['’‘]").replace(/["“”]/g, '["“”]')).join('\\s*'), 'giu'); }
/** Text as a person would type it: one line, with words that were split at a line end joined again. */
export const plain = (t: string) => t.replace(/(\p{L})[-\u00ad]\n(?=\p{Ll})/gu, '$1').replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
