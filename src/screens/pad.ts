import * as db from '../core/db';
import { canRead, saveFile } from '../core/platform';
import { S } from '../core/settings';
import type { Notebook, Paper, Stroke } from '../core/types';
import { loadNeat, Neat, neatReady } from '../ink/neat';
import { drawStroke, inOrder, neatFont } from '../ink/strokes';
import { fit, pen, Surface } from '../ink/surface';
import { hands, keep, penSeen, zoomAt, type View } from '../ink/touch';
import { toolbar } from '../ink/toolbar';
import { $, $$, app, attempt, btn, closeDialog, dialog, esc, ic, make, say } from '../ui/parts';
import { flush, later, notebooks, saveNotebook } from '../ui/state';
import { neatAsk, neatPanel } from './neatpanel';

export const PAGE = 1414; // page height when the width is 1000, the shape of A4 paper
export const PAPERSTYLES: Paper[] = ['Squared', 'Lined', 'Dotted', 'Plain'];
export function ground(x: CanvasRenderingContext2D, paper: Paper, ox: number, oy: number, k: number, colour: string) {
  const g = 1000 / 24, w = 1000 * k, h = PAGE * k; x.save(); x.beginPath(); x.rect(ox, oy, w, h); x.clip(); x.strokeStyle = x.fillStyle = colour; x.globalAlpha = .24; x.lineWidth = Math.max(.7, k * 1.1); x.beginPath();
  if (paper == 'Squared') { for (let i = g; i < 1000; i += g) { x.moveTo(ox + i * k, oy); x.lineTo(ox + i * k, oy + h); } for (let i = g; i < PAGE; i += g) { x.moveTo(ox, oy + i * k); x.lineTo(ox + w, oy + i * k); } }
  if (paper == 'Lined') for (let i = g * 2.5; i < PAGE; i += g * 1.15) { x.moveTo(ox, oy + i * k); x.lineTo(ox + w, oy + i * k); } x.stroke();
  if (paper == 'Dotted') { x.globalAlpha = .5; const d = Math.max(1, k * 2.2); for (let i = g; i < 1000; i += g) for (let j = g; j < PAGE; j += g) x.fillRect(ox + i * k - d / 2, oy + j * k - d / 2, d, d); }
  x.restore();
}
/** Where the lines to write on are, down the page. */
const rules = (p: Paper) => { const g = 1000 / 24, [a, d] = p == 'Lined' ? [g * 2.5, g * 1.15] : p == 'Squared' ? [g, g] : [0, 0]; return d ? Array.from({ length: Math.floor((PAGE - a) / d) + 1 }, (_, i) => a + i * d) : []; };
const inkColour = () => getComputedStyle(app()).color;
export async function thumb(c: HTMLCanvasElement, n: Notebook) { const p = await db.get('pages', [n.id, 0]), x = c.getContext('2d')!; await loadNeat(p?.strokes); c.width = 300; c.height = 400; ground(x, n.paper, 0, 0, .3, inkColour()); for (const s of inOrder(p?.strokes ?? [])) drawStroke(x, s, .3, 0, 0, S.theme == 'night', 1.2); }

export let pad: Pad | null = null;
export async function newNotebook(onClose: () => void) { const now = Date.now(), n: Notebook = { id: db.newId(), title: 'Untitled notebook', paper: notebooks[0]?.paper ?? 'Squared', pages: 1, made: now, changed: now, last: 0 }; await db.put('notebooks', n); notebooks.unshift(n); await openPad(n, onClose); }
export async function openPad(n: Notebook, onClose: () => void) { const p = pad = new Pad(n, onClose); await p.show(Math.min(n.last, n.pages - 1)); if (pad == p) await p.wake(); }

export class Pad {
  el = make('pad'); private host = make('paper'); private bg = document.createElement('canvas'); private surf: Surface; private bar: ReturnType<typeof toolbar>; private strokes: Stroke[] = []; private page = 0; private v: View = { k: 1, x: 0, y: 0 }; private stop: () => void; private frame = 0; private fresh = true; private neat: Neat; private under: Stroke | null = null;
  constructor(public book: Notebook, private onClose: () => void) {
    this.el.setAttribute('aria-label', book.title); this.host.append(this.bg);
    this.surf = new Surface(this.host, () => [{ key: this.page, strokes: this.strokes, x: this.v.x, y: this.v.y, w: 1000 * this.v.k, h: PAGE * this.v.k, k: this.v.k }], (n, s) => this.keep(n, s), () => this.bar?.undo());
    this.neat = new Neat(this.surf, () => this.strokes, () => rules(this.book.paper));
    this.bar = toolbar(this.surf, canRead() ? `<button class="ic" data-a="neat" aria-label="Neat handwriting" title="Neat handwriting" aria-pressed="false"><i class="nf">Aa</i></button>` : ''); this.el.append(make('top'), make('desk')); $('.desk', this.el)!.append(this.host, this.bar.el); app().append(this.el);
    this.el.addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('[data-a]'); if (b) void attempt(() => this.act(b.dataset.a!, b)); });
    this.stop = hands(this.host, {
      want: e => e.pointerType != 'touch' || S.finger || !penSeen ? 'draw' : 'move', draw: { start: e => { this.bar.shut(); this.under = pen().t == 'er' || e.buttons & 34 ? null : this.neat.at(...this.surf.spot(e)); return this.surf.start(e); }, move: e => this.surf.move(e), cancel: () => this.surf.cancel(),
        end: e => { const w = this.under, late = !!w && e.pointerType == 'pen' && this.neat.late(w, this.surf.spot(e)[1]); if (this.surf.end(!!w && !late)) return this.word(w!); const s = this.surf.last; if (s && s.t != 'hi') this.neat.wrote(s); } },
      pan: (dx, dy) => this.move({ k: this.v.k, x: this.v.x + dx, y: this.v.y + dy }), fling: (dx, dy, vx) => { if (this.v.k * 1000 <= this.host.clientWidth + 2 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Math.abs(vx) > .2) void this.turn(dx < 0 ? 1 : -1); },
      pinch: (f, x, y, dx, dy) => { const m = this.base(), n = zoomAt(this.v, x, y, f, m.min, m.fit * 8); this.move({ k: n.k, x: n.x + dx, y: n.y + dy }); this.bubble(); }, pinched: () => $('.bubble', this.el)?.remove(),
      wheel: e => this.move({ k: this.v.k, x: this.v.x - e.deltaX, y: this.v.y - e.deltaY }), tap: e => { this.bar.shut(); const w = this.neat.at(...this.surf.spot(e)); if (w) this.word(w); },
    });
  }
  private keep(n: number, s: Stroke[]) { if (n == this.page) this.strokes = s; this.book.changed = Date.now(); later(`page:${this.book.id}:${n}`, () => db.write(['pages', 'notebooks'], t => { t.put('pages', { nb: this.book.id, n, strokes: s }); t.put('notebooks', this.book); })); }
  /** Upright shows the whole page. Sideways starts wider, so writing is a comfortable size, and the page slides up and down. */
  private base() { const w = this.host.clientWidth, h = this.host.clientHeight, whole = Math.min(w / 1000, h / PAGE); return { min: whole * .92, fit: Math.min(w / 1000, Math.max(whole, w > h ? .94 : whole)) }; }
  private move(v: View) { this.v = keep(v, 1000, PAGE, this.host.clientWidth, this.host.clientHeight); if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }
  private bubble() { let b = $('.bubble', this.el); if (!b) { b = make('bubble'); this.el.append(b); } b.textContent = `${Math.round(this.v.k / this.base().fit * 100)}%`; }
  draw() { const w = this.host.clientWidth, h = this.host.clientHeight, r = fit(this.bg, w, h), x = this.bg.getContext('2d')!, v = this.v, c = inkColour(); if (!w) return; x.strokeStyle = c; x.globalAlpha = .45; x.lineWidth = r; x.strokeRect(v.x * r, v.y * r, 1000 * v.k * r, PAGE * v.k * r); x.globalAlpha = 1; ground(x, this.book.paper, v.x * r, v.y * r, v.k * r, c); this.surf.redraw(); }
  resize() { const d = $('.desk', this.el)!, side = d.clientWidth > d.clientHeight; this.bar.el.classList.toggle('side', side); d.classList.toggle('side', side); d.classList.toggle('left', S.hand == 'Right'); const b = this.base(); if (this.fresh) { this.fresh = false; this.move({ k: b.fit, x: 0, y: 0 }); } else this.move({ ...this.v, k: Math.max(b.min, Math.min(b.fit * 8, this.v.k)) }); this.draw(); }
  refit() { this.fresh = true; this.resize(); }
  async show(n: number) { await this.neat.leave(); await flush(); this.strokes = (await db.get('pages', [this.book.id, n]))?.strokes ?? []; await loadNeat(this.strokes); this.page = n; this.book.last = n; this.surf.forget(); this.head(); this.refit(); void saveNotebook(this.book); }
  private head() {
    const b = this.book, last = this.page >= b.pages - 1; $('.top', this.el)!.innerHTML = `${btn('closepad', ic.back, 'Back to notes')}<button class="name" data-a="rename" aria-label="Rename ${esc(b.title)}">${esc(b.title)}</button><button class="btn" data-a="bg" aria-label="Change paper, now ${b.paper}">${b.paper}</button>${btn('pg-', ic.prev, 'Previous page', this.page ? '' : 'disabled', 24)}<b class="pg">${this.page + 1} / ${b.pages}</b>${btn('pg+', last ? ic.plus : ic.next, last ? 'Add a page' : 'Next page', '', 24)}${btn('more', ic.more, 'More')}`;
  }
  /** Asks once whether to use neat letters, and gets the reader ready. */
  async wake() {
    if (!canRead()) return; if (S.neat) { await loadNeat(); this.neat.on = await neatReady(); if (!this.neat.on && S.neat) await neatAsk(() => this.neatOn(true)); } else { this.neat.on = false; if (!S.neatAsked) await neatAsk(() => this.neatOn(true)); }
    $('[data-a=neat]', this.el)?.setAttribute('aria-pressed', String(this.neat.on));
  }
  private async neatOn(on: boolean) { if (!on) await this.neat.finish(); await loadNeat(this.strokes); this.neat.on = on && await neatReady(); $('[data-a=neat]', this.el)?.setAttribute('aria-pressed', String(this.neat.on)); }
  /** New letters for every word in this notebook. */
  private async restyle() {
    const f = S.neatFont; await loadNeat(this.strokes); const old = this.strokes.filter(s => s.word && s.word.f != f); if (old.length) { const now = this.neat.restyle(this.strokes, f); this.surf.swap(this.strokes, now); }
    for (let n = 0; n < this.book.pages; n++) { if (n == this.page) continue; const p = await db.get('pages', [this.book.id, n]); if (p?.strokes.some(s => s.word && s.word.f != f)) await db.put('pages', { ...p, strokes: this.neat.restyle(p.strokes, f) }); }
  }
  /** Tapping a changed word: pick another guess, type it, or go back to the handwriting. */
  private word(s: Stroke) {
    const w = s.word!; dialog('Is this the right word?', '', [{ label: 'Keep my handwriting', act: () => this.neat.back(s) }, { label: 'Use this word', fill: true, act: t => { t = t.trim().slice(0, 100); if (t && t != w.text) this.neat.fix(s, t); } }], `<input class="field neatw" data-quiet aria-label="The word" maxlength="100" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(w.text)}" style="font:${esc(neatFont(w.f, 30).replace(/"/g, "'"))}">${w.alt.length ? `<div class="alts" role="group" aria-label="Other guesses">${w.alt.map((a, i) => `<button class="btn" data-alt="${i}" style="font:${esc(neatFont(w.f, 24).replace(/"/g, "'"))}">${esc(a)}</button>`).join('')}</div>` : ''}`);
    $$('.dlg [data-alt]').forEach(b => { b.onclick = e => { e.stopPropagation(); closeDialog(); this.neat.fix(s, w.alt[+b.dataset.alt!]!); }; });
  }
  private async turn(d: number) { const n = this.page + d; if (n < 0) return; if (n >= this.book.pages) { if (!this.strokes.length) return say('Write something on this page before adding another.'); this.book.pages = n + 1; } await this.show(n); }
  private async act(a: string, b: HTMLElement) {
    if (a == 'closepad') this.close(); else if (a == 'pg-') await this.turn(-1); else if (a == 'pg+') await this.turn(1);
    else if (a == 'bg') { this.book.paper = PAPERSTYLES[(PAPERSTYLES.indexOf(this.book.paper) + 1) % 4]!; b.textContent = this.book.paper; b.setAttribute('aria-label', 'Change paper, now ' + this.book.paper); this.draw(); await saveNotebook(this.book); }
    else if (a == 'neat') { this.bar.shut(); neatPanel(this.neat.on, on => this.neatOn(on), () => this.restyle()); }
    else if (a == 'rename') dialog('Name this notebook', '', [{ label: 'Cancel' }, { label: 'Save name', fill: true, act: t => { t = t.trim().slice(0, 120); if (t) { this.book.title = t; this.head(); void saveNotebook(this.book); } } }], `<input class="field" aria-label="Notebook name" maxlength="120" value="${esc(this.book.title)}">`);
    else if (a == 'more') dialog(this.book.title, '', [{ label: 'Clear this page', act: () => { const s = this.strokes; if (!s.length) return; this.keep(this.page, []); this.surf.forget(); this.draw(); dialog('Page cleared', 'Everything on this page was removed.', [{ label: 'Put it back', act: () => { this.keep(this.page, s); this.draw(); } }, { label: 'Done', fill: true }]); } }, { label: 'Save page as picture', act: () => this.picture() }, { label: 'Delete notebook', act: () => dialog(`Delete ${this.book.title}?`, `This deletes all ${this.book.pages} ${this.book.pages == 1 ? 'page' : 'pages'} from this device. It can’t be undone.`, [{ label: 'Keep it' }, { label: 'Delete', fill: true, act: async () => { await flush(); await db.removeNotebook(this.book.id); notebooks.splice(notebooks.indexOf(this.book), 1); this.close(); } }]) }]);
  }
  private async picture() { await this.neat.finish(); await loadNeat(this.strokes); const c = document.createElement('canvas'), k = 2; c.width = 1000 * k; c.height = PAGE * k; const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); ground(x, this.book.paper, 0, 0, k, '#23221e'); for (const s of inOrder(this.strokes)) drawStroke(x, s, k, 0, 0, false); const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png')); if (b && await saveFile(`${this.book.title.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'Notes'} ${this.page + 1}.png`, b)) say('Picture saved.'); }
  look() { this.bar.refresh(); this.draw(); }
  undo(again: boolean) { if (again) this.surf.redo(); else this.surf.undo(); }
  zoom(d: number) { const w = this.host.clientWidth / 2, h = this.host.clientHeight / 2, m = this.base(); if (!d) return this.refit(); this.move(zoomAt(this.v, w, h, d > 0 ? 1.25 : .8, m.min, m.fit * 8)); }
  back() { this.close(); return true; }
  close() { if (pad != this) return; pad = null; this.stop(); cancelAnimationFrame(this.frame); this.el.remove(); void this.neat.leave().then(flush).then(() => this.onClose()); }
}
