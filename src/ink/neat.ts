import { canRead, hand } from '../core/platform';
import { NEAT, S } from '../core/settings';
import type { Stroke, Word } from '../core/types';
import { choose, known, loadWords } from './spell';
import { neatFont } from './strokes';
import type { Surface } from './surface';
import { around, fitWord, isWriting, letter, pieces, sameLine, share, type Shape } from './words';

const nap = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const pts = (s: Stroke) => s.p.filter((_, i) => i % 3 < 2);
const PAUSE = 2200;
/** "slow" is a reader that is there but still has to be prepared. Words wait for it. */
export const neatReady = async () => { if (!canRead()) return false; const s = await hand('state'); if (s != 'ready' && s != 'slow') return false; await loadWords(); if (s == 'slow') void hand('get'); return true; };
/** Letters must be loaded before they can be drawn. */
export const loadNeat = (strokes: Stroke[] = []) => Promise.all([...new Set([...strokes.filter(s => s.word).map(s => s.word!.f), S.neat ? S.neatFont : ''])].filter(Boolean).map(f => document.fonts.load(neatFont(f, 20), 'a').catch(() => null)));
let ruler: CanvasRenderingContext2D | null = null;
function measure(text: string, f: string): Shape { ruler ??= document.createElement('canvas').getContext('2d')!; ruler.font = neatFont(f, 100); const m = ruler.measureText(text); return { w: Math.max(.05, m.width / 100), up: m.actualBoundingBoxAscent / 100, down: m.actualBoundingBoxDescent / 100 }; }

/** Changes handwriting to neat letters, one word at a time, when the next word is started. */
export class Neat {
  on = false; private run: Stroke[] = []; private timer = 0; private queue: Promise<unknown> = Promise.resolve(); private asked = false; private fresh = new Map<Stroke, number>(); private page = 0;
  constructor(private surf: Surface, private strokes: () => Stroke[], private rules: () => number[]) {}
  private words() { return this.strokes().filter(s => s.word); }
  private hands(w: Stroke) { return around(w.word!.was); }
  /** The height of small letters here: from the words already changed, or else from this ink. */
  private size(ink: Stroke[]) { const z = this.words().slice(-7).map(w => letter(w.word!.was)).concat(ink.length > 3 ? letter(ink) : []).sort((a, b) => a - b); return z.length > 1 ? z[z.length >> 1]! : letter(ink); }
  /** The narrowest white that can be between two words. It follows how far apart this person puts their words. */
  private least(u: number) {
    const W = this.words().slice(-14), G: number[] = []; for (const w of W) { const h = this.hands(w), l = Math.max(...W.filter(v => v != w && sameLine(w.word!.was[0]!, v.word!.was, u)).map(v => this.hands(v)[2]).filter(x => x < h[0] + u * .3)); if (l > -1e6) G.push(h[0] - l); }
    G.sort((a, b) => a - b); return Math.max(u * .42, G.length > 1 ? Math.min(u * .8, G[G.length >> 1]! * .5) : 0);
  }
  /** The changed word under this place on the page. */
  at(x: number, y: number) { return this.words().findLast(w => x > w.p[0]! - 4 && x < w.p[3]! + 4 && y > w.p[1]! && y < w.p[4]!) ?? null; }
  /** A dot or a cross that comes a moment late, on a word that has just been changed. */
  late(w: Stroke, y: number) { return Date.now() - (this.fresh.get(w) ?? 0) < 3500 && y < w.word!.y - w.word!.z * .22; }

  /** Call this for every stroke of a writing pen. */
  wrote(s: Stroke) {
    if (!this.on) return; clearTimeout(this.timer); const here = this.strokes(); this.run = this.run.filter(r => here.includes(r));
    const u = this.run.length ? Math.max(this.size(this.run), letter([s]) * .7) : this.size([s]); /* not of both together: this may be the start of the next line */ const b = around([s]), first = !this.run.length && !this.words().length && b[2] - b[0] < 110; // on an empty page a flat line may be the top of a T
    if (!isWriting(s, u) && !first) { this.wait(); return; }
    const near = this.run.length ? around(this.run) : null, mine = near && sameLine(s, this.run, u) && b[0] < near[2] + u * .35 && b[2] > near[0] - u * .6;
    if (!mine) for (const w of this.words().reverse()) {
      const h = this.hands(w); if (!sameLine(s, w.word!.was, u)) continue;
      if (b[0] > h[0] - u * .4 && b[2] < h[2] + u * .2 && b[2] - b[0] < u * 2.2) { this.again(w, s); return; } // a late dot or cross
      if (!this.run.length && b[0] - h[2] > -u * .3 && b[0] - h[2] < u * .35 && this.surf.swap([w], w.word!.was)) { this.run = [...w.word!.was, s]; this.wait(); return; } // the same word goes on
    }
    if (this.run.length && !sameLine(s, this.run, u)) this.finish();
    this.run.push(s); this.wait(); if (pieces(this.run).some(p => p.gap > u * .35)) this.look();
  }
  private wait() { clearTimeout(this.timer); if (this.run.length) this.timer = window.setTimeout(() => this.finish(), PAUSE); }
  private look() { if (this.asked) return; this.asked = true; this.then(async () => { this.asked = false; if (this.run.length) await this.change([...this.run], false); }); }
  private then(f: () => Promise<unknown>) { return this.queue = this.queue.then(f).catch(e => console.warn('handwriting', e)); }
  /** The line, or the last word, is done. */
  finish() { clearTimeout(this.timer); const ink = this.run; this.run = []; return ink.length ? this.then(() => this.change(ink, true)) : this.queue; }
  /** Leaving the page: what is written so far is changed first, but nobody waits long for it. */
  async leave() { await Promise.race([this.finish(), nap(1500)]); this.page++; this.run = []; this.fresh.clear(); }

  private async change(ink: Stroke[], end: boolean) {
    const page = this.page, u = this.size(ink); ink = ink.filter(s => isWriting(s, u)); this.run = this.run.filter(s => isWriting(s, u)); if (!ink.length) return;
    const all = await this.read(ink, false), said = all[0]?.split(/\s+/).filter(Boolean) ?? []; let G = share(ink, Math.max(1, said.length), u, this.least(u));
    if (!end) { // the last word is still being written, and a narrow gap only counts once there is more than a dot after it
      const l = G.at(-1)!, b = around(l), p = G.at(-2); if (!p || b[0] - around(p)[2] < u * .95 && b[2] - b[0] < u * 1.6) return; G = G.slice(0, -1);
    }
    const told = said.length == G.length + (end ? 0 : 1) ? said : [];
    for (let i = G.length - 2; i >= 0; i--) if (told[i] && [...told[i]!].length == 1 && /\p{L}/u.test(told[i]!) && around(G[i + 1]!)[0] - around(G[i]!)[2] < u * .85) { G.splice(i, 2, ink.filter(s => G[i]!.includes(s) || G[i + 1]!.includes(s))); told.splice(i, 2, told[i]! + told[i + 1]!); } // a first letter that stands a little apart
    for (const [i, g] of G.entries()) {
      this.run = this.run.filter(s => !g.includes(s)); if (page != this.page) return;
      await this.set(g, told[i] ?? '', G.length > 1 || !end, this.nextTo(g, [...ink, ...this.run], u));
    }
  }
  /** Where the next word on this line begins. */
  private nextTo(g: Stroke[], all: Stroke[], u: number) { const r = around(g)[2]; return Math.min(1000, ...all.filter(s => !g.includes(s) && sameLine(s, g, u)).map(s => around([s])[0]).filter(x => x > r)); }
  /** Changes one word. more: other words are being written beside it. */
  private async set(g: Stroke[], told: string, more: boolean, next: number, out: Stroke[] = g): Promise<void> {
    const page = this.page, u = this.size(g), mate = this.words().find(w => !out.includes(w) && sameLine(g[0]!, w.word!.was, u) && Math.abs(around(g)[0] - this.hands(w)[2]) < u * .55);
    if (mate) { // was one word cut in two? Then the reader sees no space between them.
      const both = [...mate.word!.was, ...g], t = (await this.read(both, false))[0]; if (page != this.page) return; const one = t && !/\s/.test(t) && [...t].length > [...mate.word!.text].length; if (one) return this.set(both, t, more, next, [mate, ...g]);
      const last = (await this.read(g, true, told))[0], half = mate.word!.text; if (page != this.page) return;
      // English has no one-letter words but "a" and "I", and two halves that mean nothing apart may be a word together.
      if (last && /\p{L}$/u.test(half) && (/^[b-zA-HJ-Z]$/.test(last) || /^\p{Ll}+[.,!?]?$/u.test(last) && known(half + last) >= 0 && (known(half) < 0 || known(last) < 0))) return this.put([mate, ...g], both, half + last.toLowerCase(), [], next);
    }
    const got = await this.read(g, true, told); if (page != this.page) return;
    if (!got.length || (/\s/.test(got[0]!) ? !/\s/.test(told) : [...got.slice(0, 3), told].every(t => known(t) < 0))) { // perhaps two words that stand close together
      const P = pieces(g), wide = P.slice(1).reduce((m, p) => Math.max(m, p.gap), 0); if (wide > u * .34) {
        const H = share(g, 2, u, u * .34), T = await Promise.all(H.map(h => this.read(h, true))); if (page != this.page) return;
        if (H.length > 1 && T.every(t => t[0] && !/\s/.test(t[0]) && known(t[0]) >= 0)) { for (const [i, h] of H.entries()) await this.put(i ? h : [...out.filter(s => !g.includes(s)), ...h], h, choose(T[i]!, '', !i && !this.before(h, u)), T[i]!.slice(1, 4), i < H.length - 1 ? around(H[i + 1]!)[0] : next); return; }
      }
      if (!got.length) return;
    }
    const list = [...new Set([...got, ...(told ? [told] : [])])], before = this.before(g, u), text = choose(got, told, !before || /[.!?]\s*$/.test(before)), [x0, , x1] = around(g), n = [...text].length, mates = this.words().some(w => sameLine(w, g, u) || sameLine(g[0]!, w.word!.was, u));
    if (!/[\p{L}\p{N}]/u.test(text) && !(more || mates) || n == 1 && !(more || mates) || (x1 - x0) / (u * n) > (n < 3 ? 4 : 2.6) || !(more || mates) && (x1 - x0) / (u * n) < .12) return; // a lone mark or a shape
    return this.put(out, g, text, list.filter(t => t != text).slice(0, 4), next);
  }
  private async put(out: Stroke[], g: Stroke[], text: string, alt: string[], next: number) {
    const page = this.page, w = this.make(g, text, alt, next); for (let i = 0; this.surf.rubbing && i < 100; i++) await nap(50);
    if (page == this.page && this.surf.swap(out, [w])) this.fresh.set(w, Date.now());
  }
  /** Neat letters in the place of this ink. */
  make(was: Stroke[], text: string, alt: string[], next = 1000, f: string = S.neatFont, skip?: Stroke): Stroke {
    const u = this.size(was), near = this.words().filter(w => w != skip && w.word!.f == f).map(w => ({ z: w.word!.z, y: w.word!.y, line: sameLine(was[0]!, w.word!.was, u) })), m = measure(text, f), a = fitWord(was, m, near, this.rules(), next), first = was[0]!;
    return { t: 'word', c: first.c, w: /soft|brush|marker/.test(first.t) ? 2 : first.w > 1.6 ? 1.5 : 1, p: [a.x, a.y - a.z * .78, .5, Math.round((a.x + m.w * a.z * a.k) * 10) / 10, a.y + a.z * .27, .5], word: { text, f, z: a.z, y: a.y, k: a.k, was, alt } };
  }
  private again(w: Stroke, s: Stroke) { void this.then(() => this.set([...w.word!.was, s], '', true, 1000, [w, s])); this.wait(); }
  /** The person chose the right word, or typed it. */
  fix(w: Stroke, text: string) { const o = w.word!; this.surf.swap([w], [this.make(o.was, text, [...new Set([o.text, ...o.alt])].filter(t => t != text).slice(0, 4), 1000, o.f, w)]); }
  back(w: Stroke) { this.surf.swap([w], w.word!.was); }
  /** Shows these words in other letters. */
  restyle(list: Stroke[], f: string) { return list.map(s => s.word && s.word.f != f ? ((w: Word): Stroke => { const m = measure(w.text, f), a = fitWord(w.was, m, [{ z: w.z, y: w.y, line: true }], [], 1000); return { ...s, p: [a.x, w.y - w.z * .78, .5, Math.round((a.x + m.w * w.z * a.k) * 10) / 10, w.y + w.z * .27, .5], word: { ...w, f, k: a.k } }; })(s.word) : s); }

  /** Changed words to the left on the same line. */
  private left(ink: Stroke[], u: number) { const b = around(ink); return this.words().filter(w => !ink.includes(w.word!.was[0]!) && sameLine(ink[0]!, w.word!.was, u) && this.hands(w)[2] < b[0] + u).sort((a, c) => a.p[0]! - c.p[0]!); }
  private before(ink: Stroke[], u: number) { const l = this.left(ink, u), w = l.length ? l : this.words().slice(-3).filter(w => !ink.includes(w.word!.was[0]!)); return w.slice(-4).map(w => w.word!.text + ' ').join('').slice(-20); }
  private async read(ink: Stroke[], one: boolean, told = ''): Promise<string[]> {
    const u = this.size(ink), left = this.left(ink, u).slice(-5);
    const r = await hand('read', JSON.stringify({ ink: ink.map(pts), one, told, skip: left.reduce((n, w) => n + w.word!.text.split(/\s+/).length, 0), line: left.flatMap(w => w.word!.was).map(pts), pre: this.before(ink, u), w: 1000, h: Math.max(20, Math.round(u * 2.6)) }));
    try { const t = JSON.parse(r ?? '[]') as unknown[]; return t.filter((x): x is string => typeof x == 'string' && !!x.trim() && x.length < 200).map(x => x.trim()); } catch { return []; }
  }
}
export { NEAT };
