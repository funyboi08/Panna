import type { Pos } from '../core/types';
import type { Layer } from '../ink/surface';
import { EAR, H, make, phone, W } from '../ui/parts';
import { S } from '../core/settings';

/** What one screenful shows. EPUB: section and page in it (Infinity means its last). PDF: first page, and p is 0. */
export interface Screen { s: number; p: number }
export interface Box { w: number; h: number; sp: boolean; mx: number; mt: number; mb: number; vw: number; vh: number; g: number; cw: number }
/** fixed: the pages have their own shape, as in a PDF. On a phone held sideways, other books open flat as two small pages. */
export function box(fixed = false): Box {
  const w = W(), h = H(), ph = phone(), sp = w > h && (w >= 1000 || ph && !fixed && w >= 620), i = Math.round(S.margin);
  const mx = Math.round(ph && !fixed ? (sp ? w / 2 : w) * [.045, .065, .11][i]! : (ph ? [16, 24, 40] : sp ? [40, 64, 100] : [44, 76, 120])[i]! * (ph && w > h ? 2 : 1));
  const mt = ph ? (h <= 500 ? 44 : 60) : sp ? 64 : 76, mb = ph ? (h <= 500 ? 38 : 58) : 64, g = sp ? mx * 2 : mx, vw = w - 2 * mx - w % 2;
  return { w, h, sp, mx, mt, mb, vw, vh: h - mt - mb, g, cw: sp ? (vw - g) / 2 : vw };
}
/** A sheet of paper. Several are kept ready, so turning a page never has to wait for one to be made. */
export abstract class Sheet {
  el = make('face'); page = make('sheet'); slot = make('slot'); fink = document.createElement('canvas'); s = -1; p = 0;
  ear: HTMLElement; time: HTMLElement; chapter: HTMLElement; num: HTMLElement; title: HTMLElement; part: HTMLElement;
  constructor(cls: string) {
    this.page.classList.add(cls); this.fink.className = 'ink fink'; this.page.append(this.slot, make('gut'), this.fink);
    this.page.insertAdjacentHTML('beforeend', `<button class="ear" data-a="mark">${EAR}</button><div class="ft"><span></span><span class="ch"></span><span class="no"></span><span class="bt"></span><span class="pc"></span></div>`);
    this.ear = this.page.querySelector('.ear')!; [this.time, this.chapter, this.num, this.title, this.part] = [...this.page.querySelectorAll<HTMLElement>('.ft span')] as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement]; this.el.append(this.page);
  }
  /** Where this sheet sits: the whole stage, or one half of it while a page is turning. A sheet that waits lies unseen under the live
      one. It is not hidden with "visibility", because that is passed on to every word, and restyling two chapters makes a turn slow. */
  place(left: number, width: number, z: number, shown = true) {
    this.el.toggleAttribute('data-off', !shown); if (shown) this.el.removeAttribute('aria-hidden'); else this.el.setAttribute('aria-hidden', 'true');
    Object.assign(this.el.style, { left: left + 'px', width: width + 'px', zIndex: String(shown ? z : -1), transform: '', transformOrigin: '' }); this.page.style.left = -left + 'px';
  }
}
export interface Hit { s: number; o: number }
/** What the reader needs from a book, whatever its format. */
export interface BookView {
  live: Sheet; now: Screen; box: Box;
  layout(at: Pos): Promise<void>;
  /** The screen after or before this one, or null at the ends of the book. */
  step(dir: number): Promise<Screen | null>;
  /** Shows screens on as many sheets; the first becomes the live one. */
  assign(roles: Screen[]): Promise<Sheet[]>;
  prepare(): void;
  screenOf(p: Pos): Promise<Screen>;
  /** The first place on the current screen, and the first place after it. */
  span(x?: Sheet): [Pos, Pos];
  places(): number; placeOf(x: Screen): number; atPlace(n: number): Pos; label(n: number): string;
  layers(x?: Sheet): Layer[];
  /** Turns a spot in the page's own text into a place in the book. */
  place(n: Node, i: number): Hit | null;
  part(p: Pos): number;
  search(q: RegExp): AsyncGenerator<{ s: number; o: number; b: number; text: string }>;
  hit(x: number, y: number): Hit | null; range(s: number, a: number, b: number): Range | null; text(s: number): string;
  /** Redraws highlights after they change. */
  marked(): void;
  close(): void;
}
