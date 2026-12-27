import { openPdf, TextLayer, type PDFDocumentProxy, type PDFPageProxy } from '../core/pdf';
import { S } from '../core/settings';
import type { Mark, Pos, Stroke, TocItem } from '../core/types';
import type { Layer } from '../ink/surface';
import { keep, zoomAt, type View } from '../ink/touch';
import { app, make, phone } from '../ui/parts';
import { box, type Box, type BookView, type Hit, type Screen, Sheet } from './sheet';

type Crop = [number, number, number, number]; // share of the page to hide: left, top, right, bottom
interface Leaf { n: number; page: PDFPageProxy; w: number; h: number; fit: number; canvas: HTMLCanvasElement; ready: Promise<void>; words?: HTMLElement; layer?: Promise<void>; marks: string }
interface Spot { n: number; x: number; y: number; w: number; h: number; k: number; el: HTMLElement; inner: HTMLElement; hl: HTMLElement; detail: HTMLCanvasElement }
class PdfSheet extends Sheet { fix = make('fix'); spots: Spot[] = []; constructor() { super('pdf'); this.slot.append(this.fix); } }

interface Held { n: number; k: number; x: number; y: number }
export class PdfView implements BookView {
  live!: PdfSheet; now: Screen = { s: 0, p: 0 }; box: Box = box(); toc: TocItem[] = []; zoom: View = { k: 1, x: 0, y: 0 }; crop: Crop | null = null; n: number;
  private sheets: PdfSheet[] = []; private cache = new Map<number, Promise<Leaf>>(); private gone = false; private tall = 0; private shown = 0; private words = new Map<number, string>(); private sharp = 0; private task: { cancel(): void } | null = null;
  private constructor(private doc: PDFDocumentProxy, private stage: HTMLElement, private marks: () => Mark[], private ink: (s: number) => Stroke[], private changed: () => void) { this.n = doc.numPages; }
  static async open(blob: Blob, stage: HTMLElement, marks: () => Mark[], ink: (s: number) => Stroke[], changed: () => void) { return new PdfView(await openPdf(blob), stage, marks, ink, changed); }
  get step2() { return this.box.sp ? 2 : 1; }

  async layout(at: Pos, hold: Held | null = null) {
    this.box = box(true); app().style.setProperty('--mx', this.box.mx + 'px'); this.cache.clear(); if (!hold) this.zoom = { k: 1, x: 0, y: 0 }; await this.assign([await this.screenOf(at)]);
    const o = hold && this.live.spots.find(o => o.n == hold.n); if (!o || Math.abs(this.zoom.k - hold.k) > .001) return; // zoomed again meanwhile: leave it
    this.move({ k: hold.k, x: this.box.w / 2 - (o.x + hold.x * o.w) * hold.k, y: this.box.h / 2 - (o.y + hold.y * o.h) * hold.k });
  }
  /** What is in the middle of a zoomed screen, so that turning the tablet or resizing the window can come back to it. */
  middle(): Held | null {
    const { k, x, y } = this.zoom; if (k <= 1.01) return null; const cx = (this.box.w / 2 - x) / k, cy = (this.box.h / 2 - y) / k, far = (o: { x: number; w: number }) => Math.max(o.x - cx, cx - o.x - o.w, 0);
    const o = [...this.live.spots].sort((a, b) => far(a) - far(b))[0]; return o ? { n: o.n, k, x: (cx - o.x) / o.w, y: (cy - o.y) / o.h } : null;
  }
  private leaf(n: number): Promise<Leaf> {
    let p = this.cache.get(n); if (p) { this.cache.delete(n); this.cache.set(n, p); return p; }
    p = (async () => {
      const page = await this.doc.getPage(n + 1), v = page.getViewport({ scale: 1 }), c = this.crop ?? [0, 0, 0, 0], b = this.box, iw = v.width * (1 - c[0] - c[2]), ih = v.height * (1 - c[1] - c[3]);
      const room = (b.sp ? b.w / 2 : b.w) - (phone() ? this.crop ? 22 : 0 : this.crop ? 0 : 20), high = b.h - (this.crop ? 74 : 48), fit = phone() && b.w > b.h ? room / iw : Math.min(room / iw, high / ih);
      const canvas = document.createElement('canvas'), dpr = Math.min(2.5, devicePixelRatio || 1), k = Math.min(fit * dpr, Math.sqrt(9e6 / (v.width * v.height))), view = page.getViewport({ scale: k }); canvas.width = Math.round(view.width); canvas.height = Math.round(view.height);
      return { n, page, w: v.width, h: v.height, fit, canvas, marks: '', ready: page.render({ canvas, viewport: view }).promise.then(() => { page.cleanup(); }, e => { console.warn('page', n + 1, e); }) };
    })();
    this.cache.set(n, p); while (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value!); return p;
  }
  private async fill(x: PdfSheet, s: number) {
    x.s = s; x.p = 0; const L = await Promise.all([s, ...(this.box.sp && s + 1 < this.n ? [s + 1] : [])].map(n => this.leaf(n))); if (this.gone || x.s != s) return;
    const b = this.box, c = this.crop ?? [0, 0, 0, 0], sizes = L.map(l => [l.w * (1 - c[0] - c[2]) * l.fit, l.h * (1 - c[1] - c[3]) * l.fit] as const), gap = this.crop ? 6 : 10, all = sizes.reduce((a, z) => a + z[0], 0) + gap * (L.length - 1);
    let left = b.sp && L.length == 1 ? b.w / 2 - sizes[0]![0] - gap / 2 : (b.w - all) / 2; x.page.style.width = b.w + 'px'; x.page.classList.toggle('spread', b.sp); x.fix.style.width = b.w + 'px';
    x.spots = L.map((l, i) => {
      const [w, h] = sizes[i]!, y = this.crop ? Math.max(phone() ? 14 : 40, (b.h - 30 - h) / 2) : h > b.h - 34 ? 0 : (b.h - 30 - h) / 2, el = make('pp'), inner = make('pi'), hl = make('hls', l.marks), detail = make('detail', '', 'canvas') as HTMLCanvasElement;
      Object.assign(el.style, { left: left + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }); Object.assign(inner.style, { left: -c[0] * l.w * l.fit + 'px', top: -c[1] * l.h * l.fit + 'px', width: l.w * l.fit + 'px', height: l.h * l.fit + 'px' });
      const pic = document.createElement('canvas'); pic.width = l.canvas.width; pic.height = l.canvas.height; pic.className = 'pic'; const draw = () => pic.getContext('2d')!.drawImage(l.canvas, 0, 0); draw(); void l.ready.then(draw);
      const art = make('art'); art.append(pic, detail); inner.append(art, hl); el.append(inner); const o = { n: l.n, x: left, y, w, h, k: l.fit, el, inner, hl, detail }; left += w + gap; return o;
    });
    x.fix.style.height = Math.max(b.h, ...x.spots.map(o => o.y + o.h + 34)) + 'px'; x.fix.replaceChildren(...x.spots.map(o => o.el));
  }
  async assign(roles: Screen[]) {
    this.shown++; const free = new Set(this.sheets), out = roles.map((r, i) => { const m = i == 0 && this.live?.s == r.s ? this.live : [...free].find(x => x.s == r.s && x != this.live) ?? [...free].find(x => x.s == r.s && free.has(x)); if (m && free.delete(m)) return m; return null; }) as (PdfSheet | null)[];
    for (let i = 0; i < out.length; i++) if (!out[i]) { let x = this.sheets.length >= 6 ? [...free].find(f => f != this.live) ?? [...free][0]! : null; if (!x) { x = new PdfSheet(); this.sheets.push(x); this.stage.append(x.el); } free.delete(x); x.s = -1; out[i] = x; }
    const list = out as PdfSheet[], fresh = this.boxKey != this.key(); this.boxKey = this.key(); if (fresh) this.sheets.forEach(x => { if (!list.includes(x)) x.s = -1; });
    await Promise.all(list.map((x, i) => x.s == roles[i]!.s && !fresh ? null : this.fill(x, roles[i]!.s))); if (this.gone) return list;
    for (const x of this.sheets) { x.place(0, this.box.w, 0, x == list[0]); if (x != list[0]) x.fix.style.transform = ''; }
    this.live = list[0]!; this.now = { s: this.live.s, p: 0 }; this.tall = parseFloat(this.live.fix.style.height) || this.box.h;
    if (this.zoom.k > 1.01) this.zoom = keep({ ...this.zoom, y: 0 }, this.box.w, this.tall, this.box.w, this.box.h); else this.zoom = { k: 1, x: 0, y: 0 };
    this.move(this.zoom); void this.read(); return list;
  }
  private boxKey = ''; private key() { return [this.box.w, this.box.h, this.crop].join(); }
  prepare() { const at = this.shown; void (async () => { await this.live.spots.reduce((p, o) => p.then(() => this.leaf(o.n)).then(l => l.ready), Promise.resolve()); for (const d of [this.step2, this.step2 + 1, -1, -this.step2]) { if (this.gone || this.shown != at) return; const n = this.now.s + d; if (n >= 0 && n < this.n && (this.box.sp || Math.abs(d) == 1)) await (await this.leaf(n)).ready; } })().catch(() => {}); }
  /** Lays invisible words over the picture of the page, so they can be selected. */
  private async read() {
    const at = this.shown;
    for (const o of this.live.spots) {
      const l = await this.leaf(o.n); if (this.gone || this.shown != at) return;
      l.layer ??= (async () => { const d = make('textLayer'), text = await l.page.getTextContent(); d.style.setProperty('--total-scale-factor', String(l.fit)); d.style.setProperty('--scale-round-x', '1px'); d.style.setProperty('--scale-round-y', '1px'); const t = new TextLayer({ textContentSource: text, container: d, viewport: l.page.getViewport({ scale: l.fit }) }); l.words = d; await t.render(); })().catch(e => console.warn('words', e));
      await l.layer; if (this.gone || this.shown != at || !l.words) return; o.inner.append(l.words); this.words.set(o.n, this.nodes(o.n).map(t => t.nodeType == 3 ? (t as Text).data : '\n').join(''));
    }
    this.marked(); this.changed();
  }
  hasWords(s: number) { return (this.words.get(s) ?? '').trim().length > 0; }
  async step(dir: number) { const s = this.now.s, t = s + dir * this.step2; return t >= this.n || dir < 0 && s == 0 ? null : { s: Math.max(0, t), p: 0 }; }
  async screenOf(p: Pos) { return { s: Math.max(0, Math.min(this.n - 1, p.s)), p: 0 }; }
  span(x: Sheet = this.live): [Pos, Pos] { return [{ s: x.s, o: 0 }, { s: x.s + (x as PdfSheet).spots.length, o: 0 }]; }
  part(p: Pos) { return Math.min(1, (p.s + this.live.spots.length) / this.n); }
  places() { return this.n; } placeOf(x: Screen) { return x.s; } atPlace(n: number) { return { s: n, o: 0 }; }
  label(n: number) { return `${n + 1}${this.box.sp && n + 1 < this.n ? `–${n + 2}` : ''} / ${this.n}`; }

  /** Pinch zoom. The picture stretches at once, then a sharp copy of the visible part is drawn over it. */
  move(v: View) { this.zoom = keep(v, this.box.w, this.tall, this.box.w, this.box.h); const z = this.zoom; this.live.fix.style.transform = z.k == 1 && !z.x && !z.y ? '' : `translate(${z.x}px,${z.y}px) scale(${z.k})`; this.live.page.classList.toggle('zoomed', z.k > 1.01); this.live.page.classList.toggle('long', this.long); }
  pinch(f: number, cx: number, cy: number, dx: number, dy: number) { const v = zoomAt(this.zoom, cx, cy, f, 1, 8); this.move({ k: v.k, x: v.x + dx, y: v.y + dy }); }
  /** Returns false when the page cannot move any further that way. */
  pan(dx: number, dy: number) { const a = this.zoom; this.move({ k: a.k, x: a.x + dx, y: a.y + dy }); return Math.abs(this.zoom.x - a.x) > .5 || Math.abs(this.zoom.y - a.y) > .5; }
  /** True when the page is taller than the screen, as on a phone held sideways. */
  get long() { return this.zoom.k <= 1.01 && this.tall > this.box.h + 1; }
  get canPan() { return this.zoom.k > 1.01 || this.tall > this.box.h + 1; }
  settle() {
    clearTimeout(this.sharp); this.sharp = window.setTimeout(async () => {
      const z = this.zoom, at = this.shown, b = this.box; for (const o of this.live.spots) {
        if (z.k <= 1.05) { o.detail.width = o.detail.height = 0; continue; }
        const l = await this.leaf(o.n), c = this.crop ?? [0, 0, 0, 0], ox = o.x - c[0] * l.w * o.k, oy = o.y - c[1] * l.h * o.k; // corner of the whole page, before zooming
        const x0 = Math.max(o.x, -z.x / z.k), y0 = Math.max(o.y, -z.y / z.k), x1 = Math.min(o.x + o.w, (b.w - z.x) / z.k), y1 = Math.min(o.y + o.h, (b.h - z.y) / z.k); if (x1 - x0 < 1 || y1 - y0 < 1) continue;
        const q = Math.min(z.k * Math.min(2.5, devicePixelRatio || 1), Math.sqrt(12e6 / ((x1 - x0) * (y1 - y0)))), t = document.createElement('canvas'); t.width = Math.ceil((x1 - x0) * q); t.height = Math.ceil((y1 - y0) * q);
        const job = l.page.render({ canvas: t, viewport: l.page.getViewport({ scale: o.k * q, offsetX: (ox - x0) * q, offsetY: (oy - y0) * q }) }); this.task = job; try { await job.promise; } catch { return; }
        if (this.gone || this.shown != at || this.zoom != z) return;
        o.detail.width = t.width; o.detail.height = t.height; Object.assign(o.detail.style, { left: x0 - ox + 'px', top: y0 - oy + 'px', width: t.width / q + 'px', height: t.height / q + 'px' }); o.detail.getContext('2d')!.drawImage(t, 0, 0);
      }
    }, 140);
  }
  stopSharp() { clearTimeout(this.sharp); this.task?.cancel(); this.task = null; }

  layers(x: Sheet = this.live): Layer[] { const z = x == this.live ? this.zoom : { k: 1, x: 0, y: 0 }, c = this.crop ?? [0, 0, 0, 0]; return (x as PdfSheet).spots.map(o => { const W = parseFloat(o.inner.style.width), H = parseFloat(o.inner.style.height), k = W * z.k / 1000, d: [number, number] = [-c[0] * W * z.k / k, -c[1] * H * z.k / k]; return { key: o.n, strokes: this.ink(o.n), x: z.x + o.x * z.k, y: z.y + o.y * z.k, w: o.w * z.k, h: o.h * z.k, k, at: () => d, settle: p => ({ p: p.map((q, i) => i % 3 == 2 ? q : Math.round((q - d[i % 3]!) * 10) / 10) }) }; }); }
  private wordsOf(s: number) { return this.live.spots.find(o => o.n == s)?.inner.querySelector<HTMLElement>('.textLayer') ?? null; }
  /** The words on a page, with each line end counted as one character, so words on two lines never run together. */
  private nodes(s: number) { const r = this.wordsOf(s), out: Node[] = []; if (r) for (const w = document.createTreeWalker(r, 5); w.nextNode();) if (w.currentNode.nodeType == 3 || w.currentNode.nodeName == 'BR') out.push(w.currentNode); return out; }
  range(s: number, a: number, b: number) {
    const r = document.createRange(); let o = 0, on = false;
    for (const n of this.nodes(s)) { const t = n.nodeType == 3 ? n as Text : null, len = t?.length ?? 1; if (!on && a < o + len) { if (t) r.setStart(t, Math.max(0, a - o)); else r.setStartBefore(n); on = true; } if (on && b <= o + len) { if (t) r.setEnd(t, b - o); else r.setEndAfter(n); return r; } o += len; }
    return null;
  }
  place(n: Node, i: number): Hit | null { if (n.nodeType != 3 && n.nodeName != 'BR') { n = n.childNodes[i] ?? n; for (; n.firstChild;) n = n.firstChild; i = 0; } for (const p of this.live.spots) { let o = 0; for (const t of this.nodes(p.n)) { if (t == n) return { s: p.n, o: o + i }; o += t.nodeType == 3 ? (t as Text).length : 1; } } return null; }
  hit(x: number, y: number) { const d = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null }, c = d.caretPositionFromPoint?.(x, y), r = c ? null : document.caretRangeFromPoint?.(x, y), n = c?.offsetNode ?? r?.startContainer; return n?.nodeType == 3 ? this.place(n, c?.offset ?? r!.startOffset) : null; }
  text(s: number) { return this.words.get(s) ?? ''; }
  marked() {
    for (const o of this.live.spots) {
      const box = o.inner.getBoundingClientRect(); if (!box.width) continue; let h = '';
      for (const m of this.marks()) { if (m.kind != 'highlight' || m.s != o.n) continue; const r = this.range(m.s, m.a, m.b); if (r) for (const q of lines([...r.getClientRects()])) h += `<i class="hl ${/^\w+$/.test(m.colour ?? '') ? m.colour : 'yellow'}${m.note ? ' n' : ''}" style="left:${(q[0] - box.left) / box.width * 100}%;top:${(q[1] - box.top) / box.height * 100}%;width:${(q[2] - q[0]) / box.width * 100}%;height:${(q[3] - q[1]) / box.height * 100}%"></i>`; }
      if (this.wordsOf(o.n)) { o.hl.innerHTML = h; void this.leaf(o.n).then(l => { l.marks = h; }); this.sheets.forEach(x => x != this.live && x.spots.forEach(p => { if (p.n == o.n) p.hl.innerHTML = h; })); }
    }
  }
  /** Finds the white border shared by a sample of pages. */
  async setCrop(on: boolean) { if (on) await this.borders(); else this.crop = null; await this.layout({ s: this.now.s, o: 0 }); return !!this.crop; }
  async borders() {
    {
      const c: Crop = [1, 1, 1, 1], pick = [...new Set(Array.from({ length: 9 }, (_, i) => Math.min(this.n - 1, Math.round((i + .5) / 9 * this.n))).concat(this.now.s))]; let seen = 0;
      for (const n of pick) { const e = await edges(await this.doc.getPage(n + 1)); if (e) { seen++; e.forEach((v, i) => { c[i] = Math.min(c[i]!, v); }); } }
      this.crop = seen ? c.map(v => Math.max(0, v - .012)) as Crop : null;
    }
    return this.crop;
  }
  async contents() {
    const out: TocItem[] = [], walk = async (L: Awaited<ReturnType<PDFDocumentProxy['getOutline']>>, level: number): Promise<void> => {
      for (const i of L ?? []) {
        if (out.length > 3000) return; let s = -1; try { const d = typeof i.dest == 'string' ? await this.doc.getDestination(i.dest) : i.dest; if (d) s = typeof d[0] == 'number' ? d[0] : await this.doc.getPageIndex(d[0]); } catch { /* broken link in the file */ }
        if (s >= 0 && s < this.n) out.push({ label: i.title.replace(/\s+/g, ' ').trim(), s, o: 0, level: Math.min(3, level) }); await walk(i.items, level + 1);
      }
    };
    try { await walk(await this.doc.getOutline(), 0); } catch (e) { console.warn('contents', e); } this.toc = out; return out;
  }
  async *search(q: RegExp): AsyncGenerator<{ s: number; o: number; b: number; text: string }> { for (let s = 0; s < this.n && !this.gone; s++) { const p = await this.doc.getPage(s + 1), t = (await p.getTextContent()).items.map(i => 'str' in i ? i.str + (i.hasEOL ? '\n' : '') : '').join(''); for (const m of t.matchAll(q)) yield { s, o: m.index, b: m.index + m[0].length, text: t }; } }
  close() { this.gone = true; this.stopSharp(); this.cache.clear(); void this.doc.loadingTask.destroy(); }
}
/** Joins the many small boxes of a line of text into one. */
export function lines(r: { left: number; top: number; right: number; bottom: number }[]): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const q of r) { if (q.right - q.left < 1) continue; const l = out.at(-1), h = q.bottom - q.top; if (l && Math.abs(l[1] - q.top) < h * .5 && q.left < l[2] + h * 1.5 && q.right > l[0] - h) { l[0] = Math.min(l[0], q.left); l[1] = Math.min(l[1], q.top); l[2] = Math.max(l[2], q.right); l[3] = Math.max(l[3], q.bottom); } else out.push([q.left, q.top, q.right, q.bottom]); }
  return out;
}
async function edges(page: PDFPageProxy): Promise<Crop | null> {
  const v = page.getViewport({ scale: 200 / page.getViewport({ scale: 1 }).width }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; await page.render({ canvas: c, viewport: v }).promise;
  const w = c.width, h = c.height, d = c.getContext('2d')!.getImageData(0, 0, w, h).data; let a = w, b = h, x = -1, y = -1;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4; if (d[k]! + d[k + 1]! + d[k + 2]! < 690) { a = Math.min(a, i); b = Math.min(b, j); x = Math.max(x, i); y = Math.max(y, j); } }
  return x < 0 || a < 2 && x > w - 3 ? null : [a / w, b / h, 1 - (x + 1) / w, 1 - (y + 1) / h]; // skips blank pages and full-page pictures
}
export { S };
