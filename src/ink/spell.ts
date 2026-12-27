import url from '../data/words.txt?url';

/* English words, the most common first. Used to choose between guesses, never to refuse a word it does not know. */
let words: Map<string, number> | null = null;
export async function loadWords(text?: string) { if (words) return; try { const t = text ?? await (await fetch(url)).text(), m = new Map<string, number>(); t.split('\n').forEach((l, i) => l.split(' ').forEach(w => m.set(w, i))); words = m; } catch (e) { console.warn('word list', e); } }
const bare = (t: string) => t.replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
/** 0 for the most common words, 2 for rarer ones, and -1 for a word that is not in the list. */
export const known = (t: string) => { const b = bare(t); return b && words ? words.get(b) ?? words.get(b.replace(/'s$/, '')) ?? -1 : -1; };
/** Is b the same word as a but for one letter: another one, one too many, one missing, or two that changed places? */
export function oneOff(a: string, b: string): boolean {
  const d = a.length - b.length; if (a == b || Math.abs(d) > 1) return false; let i = 0; while (i < a.length && a[i] == b[i]) i++;
  return d == 1 ? a.slice(i + 1) == b.slice(i) : d == -1 ? a.slice(i) == b.slice(i + 1) : a.slice(i + 1) == b.slice(i + 1) || a[i] == b[i + 1] && a[i + 1] == b[i] && a.slice(i + 2) == b.slice(i + 2);
}
/** A long word that is not in the list, and is one letter away from just one common word, is that word. Names, short words and words with capitals stay as they were read. */
export function nearly(t: string): string { if (!words || !/^[a-z]{7,}[.,;:!?]?$/.test(t) || known(t) >= 0) return t; const b = bare(t), near = [...words].filter(([w, k]) => k < 2 && oneOff(b, w)).map(x => x[0]); return near.length == 1 ? near[0]! + t.slice(b.length) : t; }
/** The best of the reader's guesses. told is how the word read as part of its line, and first says whether it starts a sentence. */
export function choose(got: string[], told: string, first: boolean): string {
  const list = [...new Set([...got.slice(0, 6), ...(told ? [told] : [])])], score = (t: string) => {
    const i = got.indexOf(t), k = known(t); let s = i < 0 ? .3 : 1 / (1 + i * .38); if (t == told) s += .5; if (k >= 0) s += .55 - k * .06;
    if (!first && /^\p{Lu}\p{Ll}+/u.test(t) && k == 0 && list.includes(t.toLowerCase())) s -= .3; return s; // a small word in the middle of a line is rarely a name
  };
  return nearly(list.map(t => [score(t), t] as const).sort((a, b) => b[0] - a[0])[0]?.[1] ?? '');
}
