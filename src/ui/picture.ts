import { hands, keep, zoomAt, type View } from '../ink/touch';
import { $, app, btn, H, ic, make, W } from './parts';
let close: (() => void) | null = null;
export const closePicture = () => { if (!close) return false; close(); return true; };
/** Shows a picture from a book on its own, to zoom into. */
export function picture(src: string, alt: string) {
  closePicture(); const d = make('zoom', btn('x', ic.x, 'Close picture')), i = new Image(); i.src = src; i.alt = alt; i.draggable = false; d.prepend(i); d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', alt || 'Picture'); app().append(d);
  const w = W(), h = H(), f = Math.min(w / i.naturalWidth, h / i.naturalHeight), iw = i.naturalWidth * f, ih = i.naturalHeight * f; i.style.width = iw + 'px'; let v: View = { k: 1, x: 0, y: 0 };
  const put = (n: View) => { v = keep(n, iw, ih, w, h); i.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.k})`; }; put(v);
  const stop = hands(d, { want: () => 'move', pinch: (f, x, y, dx, dy) => { const n = zoomAt(v, x, y, f, 1, 8); put({ k: n.k, x: n.x + dx, y: n.y + dy }); }, pan: (dx, dy) => put({ k: v.k, x: v.x + dx, y: v.y + dy }), wheel: e => put({ k: v.k, x: v.x - e.deltaX, y: v.y - e.deltaY }), tap: () => close?.() });
  close = () => { close = null; stop(); d.remove(); }; $('button', d)!.onclick = () => close?.(); $('button', d)!.focus();
}
