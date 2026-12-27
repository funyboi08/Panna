import * as db from '../core/db';
import { BookError, Epub } from '../core/epub';
import { android } from '../core/platform';
import { FONTS, S, set, type Settings } from '../core/settings';
import type { Book, Mark, Pos, Stroke, TocItem } from '../core/types';
import { colourOf, MARKERS } from '../ink/strokes';
import { fit, paint, pen, penOf, Surface } from '../ink/surface';
import { hands, penSeen } from '../ink/touch';
import { inkPanel, toolbar } from '../ink/toolbar';
import { $, $$, app, attempt, btn, dialog, esc, I, ic, make, phone, press, say, seg, settingClick, themes, W } from '../ui/parts';
import { failed, flush, later, saveBook } from '../ui/state';
import { picture } from '../ui/picture';
import { EpubView, paintFor } from './epubview';
import type { PdfView } from './pdfview';
import type { BookView, Hit, Screen, Sheet } from './sheet';
import { before, chapterAt, finder, merge, plain, snap } from './words';

type Mode = 'read' | 'hi' | 'write';
/** The three tools in the tray at the edge of the page. */
type Tool = 'pencil' | 'hi' | 'er';
export let reader: Reader | null = null;
/** Opens a book. onClose runs when the person goes back to the library. */
export async function openBook(b: Book, onClose: () => void) {
  if (reader) return; const r = reader = new Reader(b, onClose);
  try { await r.open(); } catch (e) { console.error(e); r.close(); say(e instanceof BookError ? e.message : 'This book couldn’t be opened. The file may be damaged.'); }
}
let battery = -1; void (navigator as Navigator & { getBattery?(): Promise<EventTarget & { level: number }> }).getBattery?.().then(b => { battery = b.level; b.addEventListener('levelchange', () => { battery = b.level; }); }).catch(() => {});

export class Reader {
  el = make('read'); stage = make('stage'); view!: BookView; mode: Mode = 'read'; pos: Pos; marks: Mark[] = []; surf!: Surface;
  private ink = new Map<number, Stroke[]>(); private bar: ReturnType<typeof toolbar> | null = null; private toc: TocItem[] = []; private fin: (() => Promise<void>) | null = null; private busy = false; private next = 0; private closed = false;
  private pick: { s: number; a: number; b: number; mark?: Mark } | null = null; private done: { add: Mark[]; del: Mark[] }[] = []; private trail: Pos[] = []; private stops: (() => void)[] = []; private awake = 0; private pinchF = 1; private hs: { x: number; y: number; a: Hit | null; b: Hit | null; moved: boolean; ink: boolean; range?: Range } | null = null;
  /** The hand: a pen or mouse turns pages like a finger. The lock: nothing on the page can turn it. Both last until the book is closed. */ private hand = false; private locked = false; private by = '';
  private tray = make('tray'); private tool: Tool | '' = ''; private rubbed: Mark[] = []; /** What was done, in order, so one undo button can take back ink and highlights alike. */ private log: ('ink' | 'mark' | 'both')[] = []; private depth = 0;
  constructor(public book: Book, private onClose: () => void) { this.pos = book.pos ?? { s: 0, o: 0 }; this.el.setAttribute('aria-label', book.title); this.el.append(this.stage); app().append(this.el); }
  private get pdf() { return this.book.format == 'pdf' && this.view ? this.view as PdfView : null; }
  private get epub() { return this.view instanceof EpubView ? this.view : null; }

  async open() {
    const b = this.book; this.el.insertAdjacentHTML('beforeend', '<div class="opening" role="status">Opening…</div>');
    const [f, marks, ink] = await Promise.all([db.get('files', b.id), db.marksOf(b.id), db.all('ink', db.under(b.id))]); if (!f) throw new BookError('This book’s file is missing. Remove it and add it again.'); if (this.closed) return;
    this.marks = marks; ink.forEach(i => this.ink.set(i.s, i.strokes)); const m = () => this.marks, k = (s: number) => this.ink.get(s) ?? [];
    if (b.format == 'pdf') { const { PdfView } = await import('./pdfview'), v = await PdfView.open(f.blob, this.stage, m, k, () => this.dress(v.live)); this.view = v; void v.contents().then(t => { this.toc = t; if (!this.closed && v.live) { this.dress(v.live); this.sync(); } }); }
    else { const e = Epub.open(new Uint8Array(await f.blob.arrayBuffer())); this.toc = e.toc; const v = new EpubView(e, b.id, this.stage, m, k, () => { if (this.closed) return; this.toc = v.about?.toc ?? this.toc; this.keepPlace(); this.dress(v.live); this.sync(); }); this.view = v; await Promise.all([`400 20px ${S.font}`, `600 20px ${S.font}`, `italic 400 20px ${S.font}`].map(x => document.fonts.load(x).catch(() => []))); }
    if (this.closed) { this.view.close(); return; }
    this.surf = new Surface(this.stage, () => this.view.layers(), (s, l) => { this.ink.set(s, l); later(`ink:${b.id}:${s}`, () => db.put('ink', { book: b.id, s, strokes: this.ink.get(s) ?? [] })); }, () => this.stepped());
    await this.fitPhone(); if (this.closed) return; await this.view.layout(this.pos); if (this.closed) return; $('.opening', this.el)?.remove();
    this.el.append(make('quick', `<button class="ic" data-a="hi" aria-label="Highlighter" aria-pressed="false">${I(ic.hi, 24)}</button>`)); this.makeTray(); this.arrive(this.pos); this.listen(); b.opened = Date.now(); void saveBook(b); this.wake(); android()?.setReading(true, S.volume);
    if (!localStorage.getItem('panna-seen')) { localStorage.setItem('panna-seen', '1'); this.hud(true); say('Tap the sides to turn pages, and the middle for this menu. Pinch to zoom.'); }
  }
  /** On a phone a PDF starts without its white border, so the words are as large as they can be. */
  private async fitPhone() {
    this.el.classList.toggle('ph', phone()); const v = this.pdf, b = this.book; if (!v || !phone() || v.crop || b.crop === false) return;
    if (Array.isArray(b.crop) && b.crop.length == 4 && b.crop.every(n => n >= 0 && n < .45)) v.crop = b.crop; else { b.crop = await v.borders().catch(() => null) ?? false; void saveBook(b); }
  }
  private wake() { android()?.keepAwake(true); clearTimeout(this.awake); this.awake = window.setTimeout(() => android()?.keepAwake(false), 6e5); }

  /* ---------- pages ---------- */
  private dress(x: Sheet) {
    const v = this.view, [a, z] = v.span(x), n = v.placeOf({ s: x.s, p: x.p }), c = this.toc[chapterAt(this.toc, z)]?.label, on = this.marks.some(m => m.kind == 'bookmark' && !before({ s: m.s, o: m.a }, a) && before({ s: m.s, o: m.a }, z));
    x.time.innerHTML = `${esc(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}${battery >= 0 ? `<i class="bat" role="img" aria-label="Battery ${Math.round(battery * 100)} percent" style="--b:${battery}"></i>` : ''}`;
    if (phone()) { // like a printed book: the chapter at the top, but not on the page where it begins, and only the page number below
      const t = this.toc[chapterAt(this.toc, z)], l = v.label(n), done = v.part(z), rest = v.places() > 1 ? 1 - n / (v.places() - 1) : 0; x.chapter.textContent = this.pdf || !t || !before({ s: t.s, o: t.o ?? 0 }, a) ? '' : t.label; x.title.textContent = this.pdf ? '' : this.book.title;
      x.num.textContent = l.includes('/') ? l.split(' / ')[0]! : ''; x.part.textContent = `${Math.min(100, Math.round(done * 100))}%`; x.page.style.setProperty('--sr', 1.5 + Math.round(rest * 3) * 2 + 'px'); x.page.style.setProperty('--sl', 1.5 + Math.round((1 - rest) * 3) * 2 + 'px');
    } else { x.chapter.textContent = c ?? this.book.title; x.num.textContent = v.label(n); x.title.textContent = x.part.textContent = ''; }
    x.page.classList.toggle('marked', on); x.ear.setAttribute('aria-pressed', String(on)); x.ear.setAttribute('aria-label', on ? 'Remove bookmark' : 'Bookmark this page');
  }
  /** The ink on a sheet that turns. A sheet without any gets no canvas, because each one is as large as the screen. */
  private inkOn(x: Sheet) { const b = this.view.box, l = this.view.layers(x), on = l.some(l => l.strokes.some(s => !l.at || l.at(s))); x.fink.hidden = !on; if (on) paint(x.fink.getContext('2d')!, l, fit(x.fink, b.w, b.h)); }
  private keepPlace() { const v = this.view, b = this.book, n = v.placeOf(v.now), last = v.span()[1], end = v.part(last) >= .9995; b.pos = this.pos; b.finished ||= end; b.progress = end ? 100 : Math.min(99, Math.round(v.part(last) * 100)); const known = v.places() != 1000 || this.pdf; b.page = known ? n + 1 : undefined; b.pages = known ? v.places() : undefined; later('book:' + b.id, () => db.put('books', b)); }
  private arrive(pos?: Pos) { this.pos = pos ?? this.view.span()[0]; this.dress(this.view.live); this.stage.classList.remove('turning'); this.surf.redraw(); this.keepPlace(); this.sync(); this.view.prepare(); this.pdf?.settle(); this.wake(); }
  /** Goes forward or back by one screen. A PDF page that is taller than the screen is read to its end first. */
  async advance(dir: number) {
    const p = this.pdf; if (!p?.long) return this.turn(dir); if (p.pan(0, -dir * (p.box.h - 70))) { this.surf.redraw(); this.wake(); return; }
    const s = p.now.s; await this.turn(dir); if (dir < 0 && !this.closed && p.now.s != s && p.long) { p.pan(0, -1e6); this.surf.redraw(); }
  }
  async turn(dir: number) {
    if (this.locked) return this.held();
    if (this.busy) { this.next = dir; return; } this.busy = true;
    try { await this.fin?.(); this.closePop(); const t = await this.view.step(dir); if (!t) { say(dir > 0 ? 'You’ve reached the last page.' : 'This is the first page.'); return; } this.pdf?.stopSharp(); await this.go(t, dir, this.pdf?.canPan ? 'None' : S.turn); }
    catch (e) { if (!this.closed) { console.error(e); say('That page couldn’t be shown.'); } } finally { this.busy = false; const n = this.next; this.next = 0; if (n && !this.closed) void this.turn(n); }
  }
  private held() { say('The page is locked. To turn pages, tap the lock in the tools at the edge.'); }
  private async go(t: Screen, dir: number, how: Settings['turn']) {
    const v = this.view, a = v.now, b = v.box; if (how == 'None') { await v.assign([t]); if (!this.closed) this.arrive(); return; }
    const flip = how == 'Flip', sp = b.sp && flip, fwd = dir > 0, sheets = await v.assign(!flip || fwd ? sp ? [t, a, a, t] : [t, a] : sp ? [a, t, t, a] : [a, t]); if (this.closed) return;
    const [live, front, hold, back] = sheets as [Sheet, Sheet, Sheet?, Sheet?], runs: Animation[] = [], half = b.w / 2; sheets.forEach(x => { this.dress(x); this.inkOn(x); }); this.stage.classList.add('turning');
    if (!flip) { const o = { duration: 260, easing: 'ease-out' }; front.place(0, b.w, 5); runs.push(front.el.animate([{ transform: 'none' }, { transform: `translateX(${-dir * 100}%)` }], o), live.el.animate([{ transform: `translateX(${dir * 100}%)` }, { transform: 'none' }], o)); }
    else {
      const o: KeyframeAnimationOptions = { duration: sp ? 560 : 460, easing: 'cubic-bezier(.4,.1,.3,1)', direction: fwd ? 'normal' : 'reverse', fill: 'both' }, spin = (e: HTMLElement, from: number, to: number, origin: string) => { e.style.transformOrigin = origin; runs.push(e.animate([{ transform: `rotateY(${from}deg)` }, { transform: `rotateY(${to}deg)` }], o)); };
      if (sp) { hold!.place(0, half, 4); front.place(half, half, 6); back!.place(0, half, 7); spin(front.el, 0, -180, '0 50%'); spin(back!.el, 180, 0, '100% 50%'); }
      else { const plain = make('face plain'); Object.assign(plain.style, { left: '0', width: b.w + 'px', zIndex: '5' }); this.stage.append(plain); front.place(0, b.w, 6); spin(front.el, 0, -122, '0 50%'); spin(plain, 0, -122, '0 50%'); }
    }
    const end = async () => { if (this.fin != end) return; this.fin = null; $$('.plain', this.stage).forEach(e => e.remove()); if (this.closed) return; if (flip && !fwd) await v.assign([t]); else for (const x of sheets) x.place(0, b.w, 0, x == live); runs.forEach(r => r.cancel()); if (!this.closed) this.arrive(); };
    this.fin = end; void runs[0]!.finished.then(end, () => {}); if (fwd || !flip) { this.pos = v.span()[0]; }
  }
  async jump(p: Pos, remember = false) { await this.fin?.(); if (remember) { this.trail.push(this.pos); if (this.trail.length > 30) this.trail.shift(); } this.pdf?.stopSharp(); await this.view.assign([await this.view.screenOf(p)]); if (this.closed) return; this.arrive(p); this.wayBack(); }
  /** Goes to a page by its number. */
  async toPlace(n: number) { const x = this.epub?.screenAt(n); if (!x) return this.jump(this.view.atPlace(n)); await this.fin?.(); await this.view.assign([x]); if (this.closed) return; this.arrive(); this.wayBack(); }
  private wayBack() { $('.go-back', this.el)?.remove(); if (this.trail.length) this.el.append(make('go-back', `<button class="btn" data-a="trail">${I(ic.back, 20)}Go back</button>`)); }
  async relayout() { if (!this.view?.live || this.closed) return; await this.fin?.(); this.closePop(); this.el.classList.toggle('ph', phone()); const h = this.pdf?.middle() ?? null, p = h && h.n != this.pos.s ? { s: h.n, o: 0 } : this.pos; await (h ? this.pdf!.layout(p, h) : this.view.layout(p)); if (this.closed) return; this.arrive(p); this.dock(); }

  /* ---------- touch ---------- */
  private listen() {
    let wx = 0, quiet = 0, wt = 0; const st = this.stage, o = { signal: new AbortController() }; this.stops.push(() => o.signal.abort()); const sig = { signal: o.signal.signal };
    this.stops.push(hands(st, {
      want: e => (this.by = e.pointerType, this.hand) ? 'move' : this.mode == 'hi' || this.tool == 'er' ? 'draw' : this.mode == 'write' ? e.pointerType != 'touch' || S.finger || !penSeen ? 'draw' : 'move' : e.pointerType == 'pen' ? 'draw' : 'move',
      draw: {
        start: e => { this.closePop(); this.shutInk(); if (this.mode != 'hi') { const er = this.rubbing(e), ok = this.surf.start(e, this.tool ? er ? penOf('er') : penOf(this.tool) : undefined); if (er) this.rub(e); return ok || er; } const ink = !!this.pdf && !this.pdf.hasWords(this.pdf.now.s); this.hs = { x: e.clientX, y: e.clientY, a: ink ? null : this.view.hit(e.clientX, e.clientY), b: null, moved: false, ink }; return ink ? this.surf.start(e, { t: 'hi', c: S.marker, w: 1 }) : true; },
        move: e => { const h = this.hs; if (this.mode != 'hi' || !h) { if (this.rubbing(e)) this.rub(e); return this.surf.move(e); } if (Math.hypot(e.clientX - h.x, e.clientY - h.y) > 6) h.moved = true; if (h.ink) return this.surf.move(e); if (!h.moved) return; const c = this.view.hit(e.clientX, e.clientY); if (c) { h.a ??= c; if (c.s == h.a.s) h.b = c; } this.trace(h); },
        end: e => { const h = this.hs; this.hs = null; if (this.mode != 'hi' || !h) { const tap = this.surf.end(this.mode == 'read'); this.rubDone(); if (tap) this.tap(e); return; } if (h.ink) { if (this.surf.end(true)) this.tap(e); return; } this.trace(null, h.range); if (!h.moved) return this.tap(e); if (h.a && h.b && h.a.o != h.b.o) void this.highlight(h.a.s, h.a.o, h.b.o, S.marker); },
        cancel: () => { this.trace(null, this.hs?.range); if (!this.hs || this.hs.ink) this.surf.cancel(); this.hs = null; if (this.rubbed.length) { this.marks.push(...this.rubbed); this.rubbed = []; this.view.marked(); } },
      },
      tap: e => this.tap(e),
      pan: (dx, dy) => { if (this.pdf?.canPan && !this.selecting()) { this.pdf.pan(dx, dy); this.surf.redraw(); } },
      fling: (dx, dy, vx) => { if (this.selecting()) return; const p = this.pdf; if (p?.canPan) { p.settle(); if (Math.abs(vx) < .5 || Math.abs(dx) < Math.abs(dy) * 1.5) return; const z = p.zoom, right = z.x <= Math.min(0, p.box.w - p.box.w * z.k) + 1, left = z.x >= -1; if (dx < 0 && !right || dx > 0 && !left) return; } if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) void this.turn(dx < 0 ? 1 : -1); },
      pinch: (f, x, y, dx, dy) => { this.closePop(); if (this.pdf) { this.pdf.stopSharp(); this.pdf.pinch(f, x, y, dx, dy); this.surf.redraw(); this.bubble(`${Math.round(this.pdf.zoom.k * 100)}%`); } else { this.pinchF = Math.min(260 / S.size, Math.max(60 / S.size, this.pinchF * f)); const g = this.view.live.page; g.style.transformOrigin = `${x}px ${y}px`; g.style.transform = `scale(${this.pinchF})`; this.surf.ink.style.visibility = 'hidden'; this.bubble(`Text size ${this.stepSize()}%`); } },
      pinched: () => { this.bubble(''); if (this.pdf) { this.pdf.settle(); this.surf.redraw(); return; } const n = this.stepSize(), g = this.view.live.page; this.pinchF = 1; g.style.transform = ''; this.surf.ink.style.visibility = ''; if (n != S.size) { set({ size: n }); void attempt(() => this.relayout()); } },
      wheel: e => { const p = this.pdf; if (p?.canPan && p.pan(-e.deltaX, -e.deltaY)) { this.surf.redraw(); p.settle(); return; } const now = performance.now(); if (now - wt > 180) wx = 0; wt = now; if (now < quiet) { quiet = Math.max(quiet, now + 120); return; } wx += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (Math.abs(wx) > 50) { const d = Math.sign(wx); wx = 0; quiet = now + 420; void this.turn(d); } },
    }));
    let t = 0; document.addEventListener('selectionchange', () => { clearTimeout(t); t = window.setTimeout(() => this.selected(), 240); }, sig);
    for (const n of ['selectstart', 'contextmenu'] as const) st.addEventListener(n, e => { if (this.mode != 'read' || n == 'contextmenu' || this.hand && this.by != 'touch') e.preventDefault(); }, sig);
    this.el.addEventListener('click', e => this.click(e), sig); $$('.ear', st).length;
  }
  private stepSize() { return Math.max(60, Math.min(260, Math.round(S.size * this.pinchF / 5) * 5)); }
  bubble(t: string) { let b = $('.bubble', this.el); if (!t) { b?.remove(); return; } if (!b) { b = make('bubble'); b.setAttribute('role', 'status'); this.el.append(b); } b.textContent = t; }
  private selecting() { const s = getSelection(); return !!s && !s.isCollapsed && this.stage.contains(s.anchorNode); }
  private tap(e: PointerEvent) {
    if ($('.pop', this.el)) return this.closePop(); if (this.shutInk()) return; this.bar?.shut(); const t = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null, a = t?.closest<HTMLElement>('a'), x = (e.clientX - app().getBoundingClientRect().left) / W();
    if (a?.dataset.to) { if (this.locked) return this.held(); const [s, id] = a.dataset.to.split(/#(.*)/s) as [string, string?]; void attempt(async () => this.jump(await this.epub!.find(+s, id ?? ''), true)); return; }
    if (a?.dataset.web) { const u = a.dataset.web; dialog('Open this website?', u.slice(0, 200), [{ label: 'Stay here' }, { label: 'Open website', fill: true, act: () => window.open(u, '_blank', 'noopener') }]); return; }
    const m = this.markAt(e.clientX, e.clientY); if (m) { this.pick = { s: m.s, a: m.a, b: m.b, mark: m }; return this.pop(); }
    if ($('.hud', this.el)) return this.hud(false); if (this.mode == 'write' && e.pointerType != 'touch') return;
    if (x < .28) void this.advance(-1); else if (x > .72) void this.advance(1); else if (t instanceof HTMLImageElement && t.naturalWidth > 200) picture(t.src, t.alt); else if (this.mode == 'read') this.hud(true);
  }

  /* ---------- highlights ---------- */
  private markAt(x: number, y: number) { const h = this.view.hit(x, y); return h ? this.marks.find(m => m.kind == 'highlight' && m.s == h.s && m.a <= h.o && m.b >= h.o && [...this.view.range(m.s, m.a, m.b)?.getClientRects() ?? []].some(r => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2)) : undefined; }
  /** The eraser from the tray or the pen case, or the button on the pen. */
  private rubbing(e: PointerEvent) { return this.mode == 'write' && (e.buttons & 34 ? true : this.tool ? this.tool == 'er' : pen().t == 'er'); }
  private rub(e: PointerEvent) { const m = this.markAt(e.clientX, e.clientY); if (!m) return; this.rubbed.push(m); this.marks = this.marks.filter(x => x != m); this.view.marked(); }
  private rubDone() {
    const del = this.rubbed; if (!del.length) return; this.rubbed = []; this.done.push({ add: [], del }); if (this.log.at(-1) == 'ink' && this.inked) this.log[this.log.length - 1] = 'both'; else this.log.push('mark'); this.trayLook(); void this.swap([], del);
    if (del.some(m => m.note)) say('The highlight and its note were erased. Undo brings them back.');
  }
  private inked = false;
  /** The ink changed by one step, forward or back. */
  private stepped() { const d = this.surf ? this.surf.depth - this.depth : 0; if (this.surf) this.depth = this.surf.depth; this.inked = d > 0; if (d > 0) this.log.push('ink'); else if (d < 0) { const i = Math.max(this.log.lastIndexOf('ink'), this.log.lastIndexOf('both')); if (i >= 0) { if (this.log[i] == 'both') this.log[i] = 'mark'; else this.log.splice(i, 1); } } this.bar?.undo(); this.trayLook(); }
  private takeBack() {
    const l = this.log.at(-1); if (!l) return say('Nothing to undo.');
    if (l != 'mark') this.surf.undo(); /* this also takes the ink out of the log */ if (l != 'ink') { this.log.splice(this.log.lastIndexOf('mark'), 1); const u = this.done.pop(); if (u) void this.swap(u.del, u.add); } this.trayLook();
  }
  private trace(h: Reader['hs'], old?: Range) { const p = paintFor('h-live'); if (!p) return; if (h?.range ?? old) p.delete((h?.range ?? old)!); if (!h?.a || !h.b) return; const [a, b] = [Math.min(h.a.o, h.b.o), Math.max(h.a.o, h.b.o)], r = this.view.range(h.a.s, a, b); if (r) { p.add(r); h.range = r; } }
  private selected() {
    if (this.closed || this.mode != 'read') return; const s = getSelection(); if (!s || s.isCollapsed || !s.rangeCount || !this.stage.contains(s.anchorNode)) { if (this.pick && !this.pick.mark) this.closePop(); return; }
    const r = s.getRangeAt(0), a = this.view.place(r.startContainer, r.startOffset), b = this.view.place(r.endContainer, r.endOffset); if (!a) return; const t = this.view.text(a.s), [x, y] = snap(t, a.o, b && b.s == a.s ? b.o : t.length); if (y <= x) return; this.pick = { s: a.s, a: x, b: y }; this.pop();
  }
  private pop() {
    $('.pop', this.el)?.remove(); const q = this.pick!, r = this.view.range(q.s, q.a, q.b)?.getBoundingClientRect(); if (!r) return; const a = app().getBoundingClientRect();
    const p = make('pop', `<div class="cols5" role="group" aria-label="Highlight">${Object.entries(MARKERS).map(([k, v]) => `<button data-hl="${k}" aria-label="Highlight ${v[0]}" aria-pressed="${q.mark?.colour == k}"><i style="background:${v[1]}"></i></button>`).join('')}</div>${q.mark?.note ? `<p>${esc(q.mark.note)}</p>` : ''}<div class="acts"><button data-a="note">${q.mark?.note ? 'Edit note' : 'Note'}</button><button data-a="copy">Copy</button>${q.mark ? '<button data-a="unhl">Remove</button>' : ''}</div>`);
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Highlight'); this.el.append(p); const h = p.offsetHeight, y = r.top - a.top - h - 14, below = r.bottom - a.top + 34; p.style.top = (y > 8 ? y : Math.min(below, a.height - h - 8)) + 'px'; p.style.left = Math.max(8, Math.min(a.width - p.offsetWidth - 8, r.left + r.width / 2 - a.left - p.offsetWidth / 2)) + 'px';
  }
  closePop() { $('.pop', this.el)?.remove(); if (this.pick && !this.pick.mark) getSelection()?.removeAllRanges(); this.pick = null; }
  private async swap(add: Mark[], del: Mark[]) { const gone = new Set(del.map(d => d.id)); this.marks = [...this.marks.filter(m => !gone.has(m.id)), ...add]; this.view.marked(); await db.write(['marks'], t => { del.forEach(d => t.del('marks', d.id)); add.forEach(m => t.put('marks', m)); }).catch(failed); }
  async highlight(s: number, a: number, b: number, colour: string, note?: string) {
    const t = this.view.text(s); [a, b] = snap(t, a, b); if (b <= a) return; const m: Mark = { id: db.newId(), book: this.book.id, kind: 'highlight', s, a, b, colour, made: Date.now(), ...(note ? { note } : {}) }, x = merge(this.marks, m); x.add.text = plain(t.slice(x.add.a, x.add.b)).slice(0, 1000); this.done.push({ add: [x.add], del: x.del }); this.log.push('mark'); this.trayLook(); await this.swap([x.add], x.del);
  }
  private async edit(m: Mark, change: Partial<Mark>) { await this.swap([{ ...m, ...change }], [m]); }
  private async bookmark() {
    const [a, z] = this.view.span(), on = this.marks.filter(m => m.kind == 'bookmark' && !before({ s: m.s, o: m.a }, a) && before({ s: m.s, o: m.a }, z));
    await this.swap(on.length ? [] : [{ id: db.newId(), book: this.book.id, kind: 'bookmark', s: a.s, a: a.o, b: a.o, made: Date.now(), text: this.view.text(a.s).slice(a.o, a.o + 90).replace(/\s+/g, ' ').trim() }], on); this.dress(this.view.live);
  }

  /* ---------- pen and highlighter ---------- */
  setMode(m: Mode, tool: Tool | '' = '') {
    this.hand = false;
    this.hud(false); this.closePop(); this.shutInk(); this.bar?.close(); this.bar = null; $('.tools', this.el)?.remove(); this.mode = this.mode == m && this.tool == tool ? 'read' : m; const n = this.mode; this.tool = n == 'read' ? '' : tool; this.el.dataset.mode = n; $('.quick button', this.el)?.setAttribute('aria-pressed', String(n == 'hi'));
    this.el.classList.toggle('case', n != 'read' && !tool); this.trayLook(); if (this.tool) return;
    if (n == 'write') { this.bar = toolbar(this.surf, btn('write', ic.x, 'Finish writing')); this.el.append(this.bar.el); }
    if (n == 'hi') { const t = make('tools slim', `${Object.entries(MARKERS).map(([k, v]) => `<button class="ic" data-mk="${k}" aria-label="${v[0]}" aria-pressed="${S.marker == k}"><i class="pot" style="background:${v[1]}"></i></button>`).join('')}<span class="sep"></span>${btn('unmark', ic.undo, 'Undo highlight')}${btn('hi', ic.x, 'Finish highlighting')}`); t.setAttribute('role', 'toolbar'); t.setAttribute('aria-label', 'Highlighter'); this.el.append(t); }
    this.dock();
  }
  /* ---------- the tray ---------- */
  /** Puts down any tool, so that the pen, the mouse and a finger all turn pages. */
  private takeHand() { const on = !this.hand; if (this.mode != 'read') this.setMode(this.mode, this.tool); this.hud(false); this.closePop(); this.shutInk(); getSelection()?.removeAllRanges(); this.hand = on; this.trayLook(); }
  private makeTray() {
    const T = [['hand', 'Hand, to turn pages'], ['pencil', 'Pencil'], ['hi', 'Highlighter'], ['er', 'Eraser']] as const;
    this.tray.innerHTML = `<button class="pull" data-a="tray" aria-controls="kit"><i>${I(ic.out, 16)}<b class="lk">${I(ic.lock, 14)}</b></i></button><div class="kit" id="kit" role="toolbar" aria-label="Reading tools">${T.map(([k, n]) => `<button class="ic" data-tray="${k}" aria-label="${n}" title="${n}" aria-pressed="false">${I(ic[k])}</button>`).join('')}<button class="ic" data-a="lock" aria-label="Lock the page" title="Lock the page" aria-pressed="false"></button><span class="more"><i class="sep"></i><button class="ic" data-a="trayink" aria-label="Colour and thickness" aria-expanded="false"><i class="dot"></i></button><button class="ic" data-a="trayundo" aria-label="Undo">${I(ic.undo)}</button></span></div>`;
    this.el.append(this.tray); this.trayLook();
  }
  private trayLook() {
    const t = this.tray, on = S.tray, p = penOf(this.tool || 'pencil'); if (!t.childElementCount) return; t.classList.toggle('out', on); t.classList.toggle('left', (S.hand == 'Right') != phone()); t.classList.toggle('busy', !!this.tool); t.classList.toggle('locked', this.locked); this.el.classList.toggle('grab', this.hand);
    if (this.mode == 'hi') $('.quick', this.el)?.style.setProperty('--mk', (MARKERS[S.marker] ?? MARKERS.yellow!)[1]);
    const b = $('.pull', t)!; b.setAttribute('aria-expanded', String(on)); b.setAttribute('aria-label', `${on ? 'Hide' : 'Show'} reading tools${this.locked ? ', page locked' : ''}`); const l = $('[data-a=lock]', t)!; l.innerHTML = I(this.locked ? ic.lock : ic.unlock); l.setAttribute('aria-pressed', String(this.locked)); press('[data-tray]', x => x.dataset.tray == (this.hand ? 'hand' : this.tool), t);
    Object.assign($('.dot', t)!.style, { width: '20px', height: '20px', background: this.tool == 'er' ? 'transparent' : colourOf(p.t, this.tool == 'hi' ? S.marker : p.c, S.theme == 'night'), border: this.tool == 'er' ? '1.5px solid' : '' }); ($('[data-a=trayundo]', t) as HTMLButtonElement).disabled = !this.log.length;
  }
  /** Closes the colour panel. Returns true if it was open. */
  private shutInk() { const e = $('.inks', this.tray); e?.remove(); $('[data-a=trayink]', this.tray)?.setAttribute('aria-expanded', 'false'); return !!e; }
  private dock() { const b = this.view.box, t = $('.tools', this.el); if (t) { t.classList.toggle('side', b.w > b.h && b.h > 500); t.classList.toggle('left', S.hand == 'Right'); } }

  /* ---------- menus ---------- */
  hud(on: boolean) {
    $$('.hud,.sheetp,.scrim', this.el).forEach(e => e.remove()); this.el.classList.toggle('menu', on); if (!on) return; const v = this.view;
    const t = make('hud t', `${btn('close', ic.back, 'Back to library')}<strong>${esc(this.book.title)}</strong>${btn('toc', ic.toc, 'Contents, bookmarks and search')}${btn('hi', ic.hi, 'Highlighter', `aria-pressed="${this.mode == 'hi'}"`)}${btn('write', ic.write, 'Write on the page', `aria-pressed="${this.mode == 'write'}"`)}<button class="ic" data-a="aa" aria-label="Text and page settings" style="font:600 23px Literata,serif">Aa</button>`);
    const b = make('hud b', `<input type="range" class="place" min="0" max="${v.places() - 1}" aria-label="Go to page"><div>${btn('pc', ic.prev, 'Previous chapter', '', 24)}<span class="ch"></span>${btn('nc', ic.next, 'Next chapter', '', 24)}</div>`);
    this.el.append(t, b); const r = $<HTMLInputElement>('.place', b)!; r.oninput = () => this.sync(+r.value); r.onchange = () => void attempt(() => this.toPlace(+r.value)); this.sync();
  }
  private sync(n?: number) { const r = $<HTMLInputElement>('.place', this.el); if (!r) return; const v = this.view; r.max = String(v.places() - 1); const at = n == null ? null : v.atPlace(n), k = n ?? v.placeOf(v.now); if (n == null) r.value = String(k); const c = this.toc[chapterAt(this.toc, at ? { s: at.s, o: at.o + 1 } : v.span()[1])]?.label, l = v.label(k), p = l.includes('/') ? `page ${l.replace(' / ', ' of ')}` : l; $('.hud.b .ch', this.el)!.textContent = [c, c ? p : p.replace(/^p/, 'P')].filter(Boolean).join(', '); r.setAttribute('aria-valuetext', p); }
  private panel(cls: string, html: string) { $$('.sheetp,.scrim', this.el).forEach(e => e.remove()); const s = make('scrim'), p = make('sheetp ' + cls, html); s.onclick = () => { s.remove(); p.remove(); }; this.el.append(s, p); return p; }
  private aa() {
    const y = $('.sheetp.aa')?.scrollTop ?? 0, range = (k: string, l: string, a: number, b: number, st: number, v: number) => `<label>${l}<input type="range" data-k="${k}" min="${a}" max="${b}" step="${st}" value="${v}"></label>`;
    const p = this.panel('aa', `${themes()}${this.pdf ? `<p>PDF pages keep their own layout. Pinch to zoom in, or crop the white borders to make everything larger.</p><button class="btn ${this.pdf.crop ? 'on' : ''}" data-a="crop">${this.pdf.crop ? 'Show full page' : 'Crop borders'}</button>` : `<div class="seg" role="group" aria-label="Font">${Object.entries(FONTS).map(([f, v]) => `<button data-font="${f}" style="font-family:${v}" aria-pressed="${S.font == f}">${f}</button>`).join('')}</div>${range('size', 'Text size', 60, 260, 5, S.size)}${range('lead', 'Line spacing', 1.2, 2.1, .05, S.lead)}${range('margin', 'Margins', 0, 2, 1, S.margin)}`}<div class="lab">Page turn ${seg('turn', ['Flip', 'Slide', 'None'])}</div>`);
    p.scrollTop = y; $$<HTMLInputElement>('input', p).forEach(i => { i.oninput = () => { set({ [i.dataset.k!]: +i.value }); if (i.dataset.k == 'size') this.bubble(`Text size ${i.value}%`); }; i.onchange = () => { this.bubble(''); void attempt(() => this.relayout()); }; });
  }
  private contents(tab = 'Contents') {
    const v = this.view, here = chapterAt(this.toc, v.span()[1]), pg = (p: Pos) => this.pdf ? String(p.s + 1) : v.places() != 1000 && this.epub?.counts.length ? '' : '', row = (p: Pos, l: string, r = '', cls = '', more = '') => `<button data-go="${p.s},${p.o}" ${more}><span class="${cls}">${l}</span><span>${r}</span></button>`; let h = '';
    if (tab == 'Contents') h = this.toc.map((t, i) => row({ s: t.s, o: t.o ?? 0 }, esc(t.label), pg({ s: t.s, o: 0 }), 'l' + t.level, i == here ? 'aria-current="true"' : '')).join('') || '<p>This book has no contents list. Use the slider at the bottom of the menu to move through it.</p>';
    const sorted = [...this.marks].sort((a, b) => a.s - b.s || a.a - b.a), name = (m: Mark) => this.toc[chapterAt(this.toc, { s: m.s, o: m.a + 1 })]?.label ?? '';
    if (tab == 'Bookmarks') h = sorted.filter(m => m.kind == 'bookmark').map(m => row({ s: m.s, o: m.a }, `${esc(this.pdf ? 'Page ' + (m.s + 1) : m.text || 'Bookmark')}<small>${esc(name(m))}</small>`)).join('') || '<p>Tap the top corner of a page to fold it. Folded pages are listed here.</p>';
    if (tab == 'Highlights') h = sorted.filter(m => m.kind == 'highlight').map(m => row({ s: m.s, o: m.a }, `<i class="bit" style="background:${(MARKERS[m.colour ?? ''] ?? MARKERS.yellow!)[1]}"></i>${esc((m.text ?? '').slice(0, 260))}${m.note ? `<b>${esc(m.note)}</b>` : ''}<small>${esc(name(m))}</small>`, pg({ s: m.s, o: 0 }), 'q')).join('') || '<p>Tap the highlighter in the corner of a page, then drag across the words. Your highlights are listed here.</p>';
    if (tab == 'Search') h = '<input id="bq" type="search" placeholder="Find in this book" aria-label="Find in this book" autocomplete="off"><div class="res" aria-live="polite"></div>';
    const p = this.panel('toc', `<div class="hd"><div class="tabs">${['Contents', 'Bookmarks', 'Highlights', 'Search'].map(t => `<button data-toc="${t}" aria-pressed="${t == tab}">${t}</button>`).join('')}</div>${btn('nopanel', ic.x, 'Close')}</div><div class="sc">${h}</div>`); $('[aria-current=true]', p)?.scrollIntoView({ block: 'center' });
    const q = $<HTMLInputElement>('#bq', p); if (!q) return; q.focus(); let run = 0, wait = 0; q.oninput = () => { clearTimeout(wait); const my = ++run; wait = window.setTimeout(() => void attempt(async () => {
      const res = $('.res', p)!, f = finder(q.value); res.innerHTML = f ? '<p>Searching…</p>' : ''; if (!f) return; let n = 0, out = '';
      for await (const m of v.search(f)) { if (my != run || !p.isConnected) return; n++; const e = (a: number, b: number) => esc(m.text.slice(Math.max(0, a), b).replace(/\s+/g, ' ')); out += row({ s: m.s, o: m.o }, `…${e(m.o - 44, m.o)}<mark>${e(m.o, m.b)}</mark>${e(m.b, m.b + 80)}…<small>${esc(this.toc[chapterAt(this.toc, { s: m.s, o: m.o + 1 })]?.label ?? '')}</small>`, pg({ s: m.s, o: 0 }), 'q', `data-find="${m.b}"`); if (n == 1 || n % 20 == 0) res.innerHTML = out; if (n >= 300) break; }
      if (my == run) res.innerHTML = out ? `${out}<p>${n >= 300 ? 'Showing the first 300 matches.' : `${n} ${n == 1 ? 'match' : 'matches'}`}</p>` : '<p>No matches in this book.</p>'; }), 260); };
  }
  private async flash(s: number, a: number, b: number) { const p = paintFor('h-find'), r = this.view.range(s, a, b); if (p && r) { p.add(r); setTimeout(() => p.delete(r), 3500); } }
  private click(e: Event) {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return; const d = b.dataset, q = this.pick;
    if (settingClick(b)) { this.closePopLook(); return; } if (d.a) return void attempt(() => this.act(d.a!));
    if (d.toc) this.contents(d.toc); else if (d.go) { const [s, o] = d.go.split(',').map(Number) as [number, number]; this.hud(false); void attempt(async () => { await this.jump({ s, o }, true); if (d.find) await new Promise(r => setTimeout(r, this.pdf ? 350 : 0)), await this.flash(s, o, +d.find); }); }
    else if (d.font) { set({ font: d.font as Settings['font'] }); press('[data-font]', x => x == b, this.el); void attempt(async () => { await document.fonts.load(`400 20px ${S.font}`); await this.relayout(); }); }
    else if (d.hl && q) { set({ marker: d.hl }); const m = q.mark; this.closePop(); void (m ? this.edit(m, { colour: d.hl }) : this.highlight(q.s, q.a, q.b, d.hl)); }
    else if (d.tray == 'hand') this.takeHand(); else if (d.tray) this.setMode(d.tray == 'hi' ? 'hi' : 'write', d.tray as Tool);
    else if (d.mk) { set({ marker: d.mk }); press('[data-mk]', x => x == b, this.el); $('.quick', this.el)?.style.setProperty('--mk', MARKERS[d.mk]![1]); }
  }
  private closePopLook() { this.surf.redraw(); this.bar?.refresh(); this.trayLook(); }
  async act(a: string): Promise<unknown> {
    const q = this.pick, v = this.view;
    switch (a) {
      case 'close': return this.close(); case 'toc': return this.contents(); case 'aa': return this.aa(); case 'nopanel': return $$('.sheetp,.scrim', this.el).forEach(e => e.remove()); case 'mark': return this.bookmark();
      case 'hi': return this.setMode('hi'); case 'write': return this.setMode('write');
      case 'tray': if (S.tray && this.tool) this.setMode(this.mode, this.tool); this.shutInk(); this.hud(false); set({ tray: !S.tray }); return this.trayLook();
      case 'lock': this.shutInk(); this.locked = !this.locked; this.next = 0; this.trayLook(); return say(this.locked ? 'Page locked. It won’t turn by accident.' : 'Page unlocked.');
      case 'trayundo': this.shutInk(); return this.takeBack();
      case 'trayink': { if (this.shutInk() || !this.tool) return null; const words = this.tool == 'hi' && !(this.pdf && !this.pdf.hasWords(this.pdf.now.s)); this.tray.append(inkPanel(this.tool, () => this.trayLook(), !words).el); return $('[data-a=trayink]', this.tray)!.setAttribute('aria-expanded', 'true'); }
      case 'trail': { const p = this.trail.pop(); if (p) await this.jump(p); return this.wayBack(); }
      case 'pc': case 'nc': { const i = chapterAt(this.toc, v.span()[1]), [x] = v.span(), c = this.toc[i], back = c && before({ s: c.s, o: c.o ?? 0 }, x) ? i : i - 1, t = this.toc[a == 'nc' ? i + 1 : back]; if (t) return this.jump({ s: t.s, o: t.o ?? 0 }); const n = v.placeOf(v.now) + (a == 'nc' ? 10 : -10); return this.jump(this.toc.length ? a == 'nc' ? this.pos : { s: 0, o: 0 } : v.atPlace(Math.max(0, Math.min(v.places() - 1, n)))); }
      case 'crop': { say('Measuring the borders…'); const on = !this.pdf!.crop, ok = await this.pdf!.setCrop(on); if (phone()) { this.book.crop = this.pdf!.crop ?? false; void saveBook(this.book); } this.arrive(); if (on && !ok) say('These pages have no white border to crop.'); else $('.toast')?.remove(); return this.aa(); }
      case 'unmark': { if (this.pdf && !this.pdf.hasWords(this.pdf.now.s)) return this.surf.undo(); const u = this.done.pop(), i = this.log.lastIndexOf('mark'); if (u && i >= 0) this.log.splice(i, 1); this.trayLook(); return u ? this.swap(u.del, u.add) : say('Nothing to undo.'); }
      case 'unhl': this.closePop(); return q?.mark && this.swap([], [q.mark]);
      case 'copy': { if (!q) return; const t = plain(v.text(q.s).slice(q.a, q.b)); this.closePop(); await navigator.clipboard.writeText(t); return say('Copied.'); }
      case 'note': { if (!q) return; const m = q.mark; this.closePop(); return dialog(m?.note ? 'Edit note' : 'Add a note', '', [{ label: 'Cancel' }, { label: 'Save note', fill: true, act: n => { n = n.trim().slice(0, 5000); if (m) return this.edit(m, { note: n || undefined }); if (n) return this.highlight(q.s, q.a, q.b, S.marker, n); return null; } }], `<textarea aria-label="Note" placeholder="Your thoughts" maxlength="5000">${esc(m?.note)}</textarea>`); }
    }
    return null;
  }
  /** Zoom from the keyboard on the Mac. */
  zoom(d: number) { if (this.pdf) { const b = this.view.box; if (!d) this.pdf.move({ k: 1, x: 0, y: 0 }); else this.pdf.pinch(d > 0 ? 1.25 : .8, b.w / 2, b.h / 2, 0, 0); this.pdf.settle(); this.surf.redraw(); this.bubble(`${Math.round(this.pdf.zoom.k * 100)}%`); setTimeout(() => this.bubble(''), 900); } else { const n = d ? Math.max(60, Math.min(260, S.size + d * 10)) : 100; if (n == S.size) return; set({ size: n }); void attempt(() => this.relayout()); } }
  /** One step back. Returns false when nothing was open except the book. */
  back() { if ($('.pop', this.el)) this.closePop(); else if ($('.sheetp', this.el)) $$('.sheetp,.scrim', this.el).forEach(e => e.remove()); else if (this.shutInk()) return true; else if (this.mode != 'read') this.setMode(this.mode, this.tool); else if ($('.hud', this.el)) this.hud(false); else return false; return true; }
  undo(again: boolean) { if (this.tool && !again) this.takeBack(); else if (this.mode == 'hi') void this.act('unmark'); else if (again) this.surf.redo(); else this.surf.undo(); }
  close() { if (this.closed) return; this.closed = true; reader = null; this.fin = null; clearTimeout(this.awake); android()?.keepAwake(false); android()?.setReading(false, false); this.stops.forEach(f => f()); this.view?.close(); getSelection()?.removeAllRanges(); this.el.remove(); void flush(); this.onClose(); }
}
