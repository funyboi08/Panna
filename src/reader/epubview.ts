import * as db from '../core/db';
import type { Epub } from '../core/epub';
import { FONTS, S } from '../core/settings';
import type { About, Mark, Pos, Stroke } from '../core/types';
import { box as extent, type Layer } from '../ink/surface';
import { $, app, make, phone } from '../ui/parts';
import { box, type Box, type BookView, type Hit, type Screen, Sheet } from './sheet';

const idle = (ms = 900) => new Promise<void>(r => 'requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: ms }) : setTimeout(r, 60));
type Paint = { add(r: Range): void; delete(r: Range): void };
const paints = new Map<string, Paint>();
/** Colours words without changing the page, so nothing moves when a highlight is added. */
export function paintFor(name: string): Paint | null {
  const reg = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights; if (!reg) return null;
  let h = paints.get(name); if (!h) { h = new (window as unknown as { Highlight: new () => Paint }).Highlight(); paints.set(name, h); reg.set(name, h); } return h;
}

class EpubSheet extends Sheet {
  view = make('view'); css = document.createElement('style'); flow = make('flow'); n = 1; nodes: Text[] = []; starts: number[] = []; len = 0; key = '';
  painted: [Paint, Range][] = []; want = -1; private spots = new Map<number, [number, number] | null>();
  constructor(lang: string) { super('epub'); this.flow.lang = lang; this.flow.style.transform = 'translateX(0px)'; /* the first move would otherwise lay out the whole chapter again */ this.view.append(this.css, this.flow); this.slot.append(this.view); }
  fill(s: number, root: HTMLElement, css: string) {
    this.s = s; this.key = ''; this.css.textContent = css ? `@scope{${css}}` : ''; this.flow.replaceChildren(...root.cloneNode(true).childNodes); this.openers();
    this.nodes = []; this.starts = []; this.len = 0; for (const w = document.createTreeWalker(this.flow, 4); w.nextNode();) { const t = w.currentNode as Text; this.nodes.push(t); this.starts.push(this.len); this.len += t.length; }
  }
  /** The first long paragraph after a heading gets a large first letter on the phone, as in a printed book. */
  private openers() {
    for (const h of this.flow.querySelectorAll('h1,h2,h3')) { const p = h.nextElementSibling, t = p?.firstChild; if (p?.tagName == 'P' && t?.nodeType == 3 && /^\s*\p{L}/u.test((t as Text).data) && (p.textContent ?? '').length > 220) p.classList.add('opener'); }
    const h = this.flow.querySelector('h1,h2,h3'); if (h) { const r = document.createRange(); r.setStart(this.flow, 0); r.setEndBefore(h); if (!r.toString().trim() && !r.cloneContents().querySelector('img,svg')) h.classList.add('opens'); }
  }
  fit(b: Box, key: string) {
    if (this.key == key) return; this.key = key; this.page.classList.toggle('spread', b.sp); this.page.style.width = b.w + 'px';
    Object.assign(this.view.style, { left: b.mx + 'px', top: b.mt + 'px', width: b.vw + 'px', height: b.vh + 'px' }); Object.assign(this.flow.style, { columnWidth: b.cw + 'px', columnGap: b.g + 'px', width: b.vw + 'px' });
    this.n = Math.max(1, Math.ceil((this.flow.scrollWidth + b.g - 4) / (b.vw + b.g))); this.spots.clear();
  }
  show(p: number, b: Box) { this.p = Math.max(0, Math.min(this.n - 1, p)); this.flow.style.transform = `translateX(${-this.p * (b.vw + b.g)}px)`; this.spots.clear(); }
  at(o: number): [Text, number] | null { let a = 0, b = this.nodes.length - 1; if (b < 0) return null; while (a < b) { const m = (a + b + 1) >> 1; if (this.starts[m]! <= o) a = m; else b = m - 1; } return [this.nodes[a]!, Math.max(0, Math.min(this.nodes[a]!.length, o - this.starts[a]!))]; }
  offset(n: Node, i: number): number | null { const k = this.nodes.indexOf(n as Text); return k < 0 ? null : this.starts[k]! + i; }
  range(a: number, b: number): Range | null { const x = this.at(a), y = this.at(b); if (!x || !y) return null; const r = document.createRange(); r.setStart(...x); r.setEnd(...y); return r; }
  /** Spaces at the ends of lines have no size, so this looks a little further when it finds one. */
  rect(o: number): DOMRect | null { for (let i = o, end = Math.min(this.len, o + 400); i < end; i++) { const r = this.range(i, i + 1)?.getClientRects()[0]; if (r && r.width + r.height > 0) return r; } return null; }
  pageOf(o: number, b: Box) { const r = this.rect(o); return r ? Math.max(0, Math.min(this.n - 1, Math.floor((r.left - this.flow.getBoundingClientRect().left + 3) / (b.vw + b.g)))) : o ? this.n - 1 : 0; }
  first(p: number, b: Box) { if (p <= 0) return 0; if (p >= this.n) return this.len; let x = 0, y = this.len; while (x < y) { const m = (x + y) >> 1; if (this.pageOf(m, b) >= p) y = m; else x = m + 1; } return x; }
  /** Where a place in the text is on this screen, or null when it is on another page. */
  spot(o: number, b: Box): [number, number] | null {
    if (o < 0) return -o - 1 == this.p ? [0, 0] : null;
    let v = this.spots.get(o); if (v === undefined) { const r = this.pageOf(o, b) == this.p ? this.rect(o) : null, a = this.page.getBoundingClientRect(); this.spots.set(o, v = r ? [r.left - a.left, r.top - a.top] : null); } return v;
  }
}

export class EpubView implements BookView {
  live!: EpubSheet; now: Screen = { s: 0, p: 0 }; box: Box = box(); about: About | null = null; counts: number[] = [];
  private sheets: EpubSheet[] = []; private key = ''; private gone = false; private touched = 0; private near: { o: number; t: number; b: readonly [number, number, number, number] } | null = null;
  constructor(private epub: Epub, private id: string, private stage: HTMLElement, private marks: () => Mark[], private ink: (s: number) => Stroke[], private learned: () => void) {}

  private look() {
    this.box = box(); const st = app().style; st.setProperty('--mx', this.box.mx + 'px'); st.setProperty('--rf', FONTS[S.font]); const ph = phone(), b = this.box, rs = (ph ? Math.max(15.5, Math.min(17, (b.sp ? b.w / 2 : b.w) * .0388)) : b.sp ? 19 : 21) * S.size / 100; st.setProperty('--rs', rs + 'px'); if (ph && b.cw / rs < 18.5) st.setProperty('--ra', 'start'); else st.removeProperty('--ra'); /* few words fit on a line: even edges would leave holes between them */ st.setProperty('--rl', String(S.lead)); st.setProperty('--ph', this.box.vh + 'px');
    this.key = [this.box.vw, this.box.vh, this.box.cw, S.font, S.size, S.lead, ph && 'phone2'].join('|');
  }
  async layout(at: Pos) { this.look(); this.counts = []; const x = await this.screenOf(at); await this.assign([x]); void this.count(); }
  private sheet() { const s = new EpubSheet(this.epub.lang); s.place(0, this.box.w, 0, false); this.sheets.push(s); this.stage.append(s.el); return s; }
  private async load(x: EpubSheet, s: number) { x.want = s; if (x.s != s) { this.unpaint(x); const d = await this.epub.section(s); if (this.gone || x.want != s) return; x.fill(s, d.root, d.css); this.repaint(x); } x.fit(this.box, this.key); }
  private pick(roles: Screen[]) {
    const free = new Set(this.sheets), out: (EpubSheet | undefined)[] = roles.map(() => undefined);
    roles.forEach((r, i) => { const m = i == 0 && this.live?.s == r.s ? this.live : [...free].find(x => x.s == r.s && free.has(x) && (i == 0 || x != this.live || roles[0]!.s != this.live.s)); if (m && free.delete(m)) out[i] = m; });
    return out.map(x => { if (x) return x; const spare = this.sheets.length >= 6 ? [...free].find(f => f != this.live) ?? [...free][0]! : this.sheet(); free.delete(spare); return spare; });
  }
  async assign(roles: Screen[]) {
    this.touched = performance.now(); const S = this.pick(roles);
    for (let i = 0; i < roles.length; i++) { await this.load(S[i]!, roles[i]!.s); if (this.gone) return S; S[i]!.show(roles[i]!.p, this.box); }
    for (const x of this.sheets) x.place(0, this.box.w, 0, x == S[0]); this.live = S[0]!; this.now = { s: this.live.s, p: this.live.p }; return S;
  }
  /** Gets the sheets for the likely next turn ready while the person is reading. */
  prepare() {
    const start = this.touched = performance.now();
    void (async () => {
      await new Promise(r => setTimeout(r, 160)); const { s, p } = this.now, k = this.box.sp ? 2 : 1, want: number[] = Array(this.box.sp ? 4 : 2).fill(s);
      if (p >= this.live.n - 1 && s + 1 < this.epub.spine.length) want.push(...Array(k).fill(s + 1)); else if (!p && s) want.push(...Array(k).fill(s - 1));
      want.shift(); const spare = this.sheets.filter(x => x != this.live), jobs: [EpubSheet | undefined, number][] = want.map(s => { const i = spare.findIndex(x => x.s == s); return [i < 0 ? undefined : spare.splice(i, 1)[0], s]; });
      for (let [x, s] of jobs) { await idle(); if (this.gone || this.touched != start) return; x ??= spare.shift() ?? (this.sheets.length < 6 ? this.sheet() : undefined); if (x) await this.load(x, s); }
    })();
  }
  async step(dir: number): Promise<Screen | null> { const { s, p } = this.now, q = p + dir; if (q >= 0 && q < this.live.n) return { s, p: q }; const t = s + dir; return t < 0 || t >= this.epub.spine.length ? null : { s: t, p: dir > 0 ? 0 : Infinity }; }
  async screenOf(at: Pos): Promise<Screen> { const s = Math.max(0, Math.min(this.epub.spine.length - 1, at.s)), [x] = this.pick([{ s, p: 0 }]); await this.load(x!, s); return { s, p: this.gone ? 0 : x!.pageOf(at.o, this.box) }; }
  span(x: Sheet = this.live): [Pos, Pos] { const l = x as EpubSheet; return [{ s: l.s, o: l.first(l.p, this.box) }, { s: l.s, o: l.p >= l.n - 1 ? l.len + 1 : l.first(l.p + 1, this.box) }]; }

  /** Reads the whole book quietly in the background to learn its page count and contents. */
  private async count() {
    const key = this.key, busy = async () => { do { await idle(); if (this.gone || this.key != key) return false; } while (performance.now() - this.touched < 500 && await new Promise(r => setTimeout(r, 250, true))); return true; };
    const saved = (await db.get('kv', 'pages:' + this.id))?.v as Record<string, number[]> | undefined; this.about ??= (await db.get('kv', 'about:' + this.id))?.v as About | undefined ?? null;
    if (this.gone || this.key != key) return; if (this.about) this.learned();
    if (!this.about) { const a = await this.epub.about(busy); if (!a) return; this.about = a; await db.put('kv', { k: 'about:' + this.id, v: a }).catch(() => {}); this.learned(); }
    let n = saved?.[key];
    if (n?.length != this.epub.spine.length) {
      const x = new EpubSheet(this.epub.lang); x.place(0, this.box.w, -1, false); x.el.style.visibility = 'hidden'; this.stage.append(x.el); n = [];
      try { for (let s = 0; s < this.epub.spine.length; s++) { if (!await busy()) return; const d = await this.epub.section(s); if (this.gone || this.key != key) return; x.fill(s, d.root, d.css); x.fit(this.box, key); n.push(x.n); } } finally { x.el.remove(); }
      await db.put('kv', { k: 'pages:' + this.id, v: Object.fromEntries([...Object.entries(saved ?? {}).slice(-7), [key, n]]) }).catch(() => {});
    }
    this.counts = n; this.learned();
  }
  private sum = (a: number[], n: number) => { let t = 0; for (let i = 0; i < n; i++) t += a[i] ?? 0; return t; };
  /** From 0 to 1, by the amount of text, so it does not change with the text size. */
  part(at: Pos) { const c = this.about?.chars, n = this.epub.spine.length; return c ? (this.sum(c, at.s) + Math.min(at.o, c[at.s] ?? 0)) / Math.max(1, this.sum(c, n)) : (at.s + Math.min(1, at.o / Math.max(1, this.live?.s == at.s ? this.live.len : 1))) / n; }
  places() { return this.counts.length ? this.sum(this.counts, this.counts.length) : 1000; }
  placeOf(x: Screen) { return this.counts.length ? this.sum(this.counts, x.s) + Math.min(x.p, this.counts[x.s]! - 1) : Math.round(this.part({ s: x.s, o: x.s == this.live.s ? this.live.first(x.p, this.box) : 0 }) * 999); }
  atPlace(n: number): Pos {
    if (this.counts.length) { let s = 0; while (s < this.counts.length - 1 && n >= this.counts[s]!) n -= this.counts[s++]!; const len = this.about?.chars[s] ?? 0; return { s, o: s == this.live.s ? this.live.first(n, this.box) : Math.min(len, Math.floor((n + .5) / this.counts[s]! * len)) }; }
    const c = this.about?.chars; if (!c) return { s: Math.min(this.epub.spine.length - 1, Math.floor(n / 1000 * this.epub.spine.length)), o: 0 };
    let t = n / 999 * this.sum(c, c.length), s = 0; while (s < c.length - 1 && t >= c[s]!) t -= c[s++]!; return { s, o: Math.floor(t) };
  }
  /** The exact screen for a page number, once the pages have been counted. */
  screenAt(n: number): Screen | null { if (!this.counts.length) return null; let s = 0; while (s < this.counts.length - 1 && n >= this.counts[s]!) n -= this.counts[s++]!; return { s, p: n }; }
  label(n: number) { return this.counts.length ? `${n + 1} / ${this.places()}` : this.about ? `${Math.round(n / 9.99)}%` : ''; }

  layers(x: Sheet = this.live): Layer[] {
    const l = x as EpubSheet, b = this.box, k = b.cw / 1000;
    return [{ key: l.s, strokes: this.ink(l.s), x: 0, y: 0, w: b.w, h: b.h, k, at: s => { const v = l.spot(s.o ?? 0, b); return v && [v[0] / k, v[1] / k]; }, settle: p => this.settle(p, k) }];
  }
  /** Ties ink to the nearest words, so it stays beside them when the text size changes. */
  private settle(p: number[], k: number) {
    const l = this.live, b = this.box, e = extent(p), n = this.near, close = n && performance.now() - n.t < 4000 && e[0] < n.b[2] + 130 && e[2] > n.b[0] - 130 && e[1] < n.b[3] + 90 && e[3] > n.b[1] - 90; let o = -l.p - 1;
    if (close && l.spot(n.o, b)) o = n.o; else {
      const cx = (e[0] + e[2]) / 2 * k, cy = (e[1] + e[3]) / 2 * k; let best = Infinity;
      for (let i = l.first(l.p, b), end = l.first(l.p + 1, b); i < end; i += 24) { const v = l.spot(i, b); if (!v) continue; const d = Math.abs(v[1] + 10 - cy) * 3 + Math.abs(v[0] - cx); if (d < best) { best = d; o = i; } }
    }
    this.near = { o, t: performance.now(), b: e }; const v = l.spot(o, b) ?? [0, 0];
    return { o, p: p.map((q, i) => i % 3 == 2 ? q : Math.round((q - v[i % 3]! / k) * 10) / 10) };
  }
  hit(x: number, y: number): Hit | null {
    const d = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null }, c = d.caretPositionFromPoint?.(x, y), r = c ? null : document.caretRangeFromPoint?.(x, y), n = c?.offsetNode ?? r?.startContainer;
    const o = n?.nodeType == 3 ? this.live.offset(n, c?.offset ?? r!.startOffset) : null; return o == null ? null : { s: this.live.s, o };
  }
  range(s: number, a: number, b: number) { return s == this.live.s ? this.live.range(a, b) : null; }
  place(n: Node, i: number): Hit | null { if (n.nodeType != 3) { n = (n.childNodes[i] ?? n); for (; n.firstChild;) n = n.firstChild; i = 0; } const o = this.live.offset(n, i); return o == null ? null : { s: this.live.s, o }; }
  text(s: number) { return s == this.live.s ? this.live.nodes.map(n => n.data).join('') : ''; }
  private unpaint(x: EpubSheet) { x.painted.forEach(([h, r]) => h.delete(r)); x.painted = []; }
  private repaint(x: EpubSheet) {
    this.unpaint(x); for (const m of this.marks()) { if (m.kind != 'highlight' || m.s != x.s) continue; for (const n of ['h-' + m.colour, ...(m.note ? ['h-note'] : [])]) { const h = paintFor(n), r = x.range(m.a, m.b); if (h && r) { h.add(r); x.painted.push([h, r]); } } }
  }
  marked() { this.sheets.forEach(x => this.repaint(x)); }
  /** Jumps to a link target inside the book. */
  async find(s: number, id: string): Promise<Pos> { if (!id) return { s, o: 0 }; const { root } = await this.epub.section(s); let o = 0; for (const w = document.createTreeWalker(root, 5); w.nextNode();) { const n = w.currentNode; if (n.nodeType == 3) o += (n as Text).length; else if ((n as HTMLElement).dataset.id == id) return { s, o }; } return { s, o: 0 }; }
  async *search(q: RegExp): AsyncGenerator<{ s: number; o: number; b: number; text: string }> { for (let s = 0; s < this.epub.spine.length && !this.gone; s++) { const { text } = await this.epub.section(s); for (const m of text.matchAll(q)) yield { s, o: m.index, b: m.index + m[0].length, text }; await idle(80); } }
  close() { this.gone = true; this.sheets.forEach(x => this.unpaint(x)); this.epub.close(); }
}
export const quiet = idle; export { $ };
