import { S } from '../core/settings';
import type { Stroke } from '../core/types';
import { box, drawStroke, erase, inOrder, isTool, straighten } from './strokes';

/** One page of ink on the screen. x, y, w, h are its place in the surface; k is pixels per thousandth of its width. */
export interface Layer { key: number; strokes: Stroke[]; x: number; y: number; w: number; h: number; k: number; at?: (s: Stroke) => [number, number] | null; settle?: (p: number[]) => { o?: number; p: number[] } }
interface Step { key: number; before: Stroke[]; after: Stroke[] }
const night = () => S.theme == 'night';
export const penOf = (t: string) => { const p = S.pens[t]; return { t, c: p?.c ?? (t == 'hi' ? S.marker : 'ink'), w: p?.w ?? 1 }; };
export const pen = () => penOf(isTool(S.tool) || S.tool == 'er' ? S.tool : 'pencil');
export function paint(x: CanvasRenderingContext2D, layers: Layer[], dpr: number) {
  for (const l of layers) {
    if (!l.strokes.length) continue;
    x.save(); x.beginPath(); x.rect(l.x * dpr, l.y * dpr, l.w * dpr, l.h * dpr); x.clip();
    for (const s of inOrder(l.strokes)) { const o = l.at ? l.at(s) : [0, 0]; if (o) drawStroke(x, s, l.k * dpr, (l.x + o[0]! * l.k) * dpr, (l.y + o[1]! * l.k) * dpr, night()); }
    x.restore();
  }
}
export function fit(c: HTMLCanvasElement, w: number, h: number) {
  const r = Math.min(3, devicePixelRatio || 1), W = Math.round(w * r), H = Math.round(h * r);
  if (c.width != W || c.height != H) { c.width = W; c.height = H; } else c.getContext('2d')!.clearRect(0, 0, W, H);
  return r;
}

export class Surface {
  ink = document.createElement('canvas'); live = document.createElement('canvas');
  private s: { l: Layer; p: number[]; t: string; c: string; w: number; sx: number; sy: number; before: Stroke[]; moved: boolean } | null = null;
  /** How many steps have been made and not undone. */ depth = 0;
  private done: Step[] = []; private undone: Step[] = []; private r = 1; private frame = 0;
  constructor(private host: HTMLElement, private layers: () => Layer[], private change: (key: number, s: Stroke[]) => void, private moved: () => void = () => {}) {
    this.ink.className = 'ink'; this.live.className = 'ink live'; host.append(this.ink, this.live);
  }
  /** The stroke that was just made. */ last: Stroke | null = null;
  get drawing() { return !!this.s; }
  get rubbing() { return this.s?.t == 'er'; }
  /** Where a touch is on the page, in thousandths of its width. */
  spot(e: PointerEvent): [number, number] { const [x, y] = this.at(e), l = this.layers()[0]!; return [(x - l.x) / l.k, (y - l.y) / l.k]; }
  /** Puts other strokes in the place of some, as one step that can be undone. It may happen while the pen is writing. */
  swap(out: Stroke[], put: Stroke[]): boolean {
    const l = this.s?.l ?? this.layers()[0], before = this.s?.before ?? l?.strokes; if (!l || !before || this.rubbing || !out.length || out.some(s => !before.includes(s))) return false;
    const i = before.indexOf(out[0]!), after = [...before.slice(0, i).filter(s => !out.includes(s)), ...put, ...before.slice(i).filter(s => !out.includes(s))];
    if (this.s) this.s.before = this.s.l.strokes = after; this.log({ key: l.key, before, after }); this.change(l.key, after); this.redrawInk(); this.moved(); return true;
  }
  private log(s: Step) { this.done.push(s); this.undone = []; this.depth++; if (this.done.length > 200) this.done.shift(); }
  redraw() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w) return;
    this.r = fit(this.ink, w, h); fit(this.live, w, h); paint(this.ink.getContext('2d')!, this.layers(), this.r);
  }
  private at(e: PointerEvent) { const b = this.host.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const; }
  private force(e: PointerEvent, last: number, step: number) {
    if (e.pointerType == 'pen' && e.pressure > 0) return Math.min(1.4, e.pressure ** .85 + (/pencil|soft/.test(this.s?.t ?? '') ? Math.max(0, Math.hypot(e.tiltX, e.tiltY) - 38) / 45 : 0));
    return last * .72 + .28 * Math.max(.16, .62 - step * .016); // no pressure from a finger or mouse: faster is thinner
  }
  /** Returns false when the touch is outside every page. */
  start(e: PointerEvent, tool = pen()): boolean {
    const [x, y] = this.at(e), l = this.layers().find(l => x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h); if (!l) return false;
    const t = e.buttons & 34 ? 'er' : tool.t; // the button on the pen, or its other end, rubs out
    this.s = { l, p: [], t, c: tool.c, w: tool.w, sx: e.clientX, sy: e.clientY, before: l.strokes, moved: false };
    this.s.p.push((x - l.x) / l.k, (y - l.y) / l.k, e.pointerType == 'pen' ? this.force(e, .4, 0) : .42);
    if (t == 'er') this.rub(e); else this.show(); return true;
  }
  move(e: PointerEvent) {
    const s = this.s; if (!s) return; if (Math.hypot(e.clientX - s.sx, e.clientY - s.sy) > 5) s.moved = true;
    const many = e.getCoalescedEvents?.() ?? [];
    for (const c of many.length ? many : [e]) {
      const [x, y] = this.at(c), px = (x - s.l.x) / s.l.k, py = (y - s.l.y) / s.l.k, n = s.p.length, d = Math.hypot(px - s.p[n - 3]!, py - s.p[n - 2]!);
      if (d < .7) continue; const t = this.force(c, s.p[n - 1]!, d);
      s.p.push(Math.round(px * 10) / 10, Math.round(py * 10) / 10, Math.round((s.p[n - 1]! * .45 + t * .55) * 100) / 100);
    }
    if (s.t == 'er') this.rub(e); else this.show();
  }
  private show() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; const x = this.live.getContext('2d')!, s = this.s; x.clearRect(0, 0, this.live.width, this.live.height); if (s && s.t != 'er') this.one(x, s.l, { t: s.t, c: s.c, w: s.w, p: s.p }); });
  }
  private one(x: CanvasRenderingContext2D, l: Layer, s: Stroke) { const r = this.r; x.save(); x.beginPath(); x.rect(l.x * r, l.y * r, l.w * r, l.h * r); x.clip(); drawStroke(x, s, l.k * r, l.x * r, l.y * r, night()); x.restore(); }
  private rub(e: PointerEvent) {
    const s = this.s!, [x, y] = this.at(e), n = erase(s.l.strokes, (x - s.l.x) / s.l.k, (y - s.l.y) / s.l.k, 13 * s.w, s.l.at);
    const c = this.live.getContext('2d')!; c.clearRect(0, 0, this.live.width, this.live.height); c.beginPath(); c.arc(x * this.r, y * this.r, 13 * s.w * s.l.k * this.r, 0, 7); c.lineWidth = this.r * 1.5; c.strokeStyle = night() ? '#cbc6b8' : '#23221e'; c.stroke();
    if (n != s.l.strokes) { s.l.strokes = n; this.change(s.l.key, n); this.redrawInk(); }
  }
  private redrawInk() { const x = this.ink.getContext('2d')!; x.clearRect(0, 0, this.ink.width, this.ink.height); paint(x, this.layers(), this.r); }
  private wipe() { cancelAnimationFrame(this.frame); this.frame = 0; this.live.getContext('2d')!.clearRect(0, 0, this.live.width, this.live.height); }
  /** Ends the stroke. Returns true if the pen only tapped and nothing was drawn. */
  end(tapIsNothing = false): boolean {
    this.last = null; const s = this.s; if (!s) return false; this.s = null; this.wipe();
    if (tapIsNothing && !s.moved && s.l.strokes == s.before) return true;
    if (s.t != 'er') {
      let p = s.t == 'hi' ? straighten(s.p) : s.p, o: number | undefined; if (s.l.settle) ({ o, p } = s.l.settle(p));
      this.last = { t: s.t, c: s.c, w: s.w, p, ...(o == null ? {} : { o }) }; this.change(s.l.key, s.l.strokes = [...s.before, this.last]); this.redrawInk();
    }
    if (s.l.strokes != s.before) { this.log({ key: s.l.key, before: s.before, after: s.l.strokes }); this.moved(); }
    return false;
  }
  /** A second finger arrived, so this was a zoom and not a line. */
  cancel() { const s = this.s; if (!s) return; this.s = null; this.wipe(); if (s.l.strokes != s.before) { this.change(s.l.key, s.before); } this.redrawInk(); }
  private step(from: Step[], to: Step[], which: 'before' | 'after') { const s = from.pop(); if (!s) return; to.push(s); this.depth += which == 'before' ? -1 : 1; this.change(s.key, s[which]); this.redrawInk(); this.moved(); }
  undo() { this.step(this.done, this.undone, 'before'); }
  redo() { this.step(this.undone, this.done, 'after'); }
  get can() { return [this.done.length > 0, this.undone.length > 0] as const; }
  forget() { this.done = []; this.undone = []; this.depth = 0; this.moved(); }
}
export { box };
