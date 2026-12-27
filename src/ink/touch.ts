/** One place decides what every touch means: the pen writes, one finger moves, two fingers zoom. */
export interface View { k: number; x: number; y: number }
/** Zooms around a point, so what is under the fingers stays under them. */
export function zoomAt(v: View, cx: number, cy: number, f: number, min: number, max: number): View { const k = Math.min(max, Math.max(min, v.k * f)), r = k / v.k; return { k, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r }; }
/** Keeps the page on screen: centred when it is smaller than the screen, edge to edge when it is bigger. */
export function keep(v: View, w: number, h: number, W: number, H: number): View { const f = (p: number, size: number, room: number) => size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, p)); return { k: v.k, x: f(v.x, w * v.k, W), y: f(v.y, h * v.k, H) }; }

export interface Hands {
  /** 'draw' sends this pointer to draw(); 'move' tracks it as a finger; null leaves it to the browser. */
  want(e: PointerEvent): 'draw' | 'move' | null;
  draw?: { start(e: PointerEvent): boolean; move(e: PointerEvent): void; end(e: PointerEvent): void; cancel(): void };
  tap?(e: PointerEvent): void;
  pan?(dx: number, dy: number): void;
  /** The finger lifted after moving this far, at this speed (pixels per millisecond). */
  fling?(dx: number, dy: number, vx: number): void;
  pinch?(f: number, cx: number, cy: number, dx: number, dy: number): void;
  pinched?(): void;
  wheel?(e: WheelEvent): void;
}
export let penSeen = typeof localStorage != 'undefined' && localStorage.getItem('panna-pen') == '1';
export function hands(el: HTMLElement, h: Hands): () => void {
  const T = new Map<number, { x: number; y: number }>(); let draw = -1, drawType = '', penAt = 0, sx = 0, sy = 0, t0 = 0, moved = false, pinching = false, vx = 0, lt = 0, wheel = 0, sq = 0;
  const stop = new AbortController(), on = <K extends keyof HTMLElementEventMap>(n: K, f: (e: HTMLElementEventMap[K]) => void, o = {}) => el.addEventListener(n, f as EventListener, { signal: stop.signal, ...o });
  const mid = () => { const [a, b] = [...T.values()] as [{ x: number; y: number }, { x: number; y: number }], r = el.getBoundingClientRect(); return { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }; };
  const grab = (id: number) => { try { el.setPointerCapture(id); } catch { /* already lifted */ } };
  on('pointerdown', e => {
    if ((e.target as Element).closest('button,input,.tools,.pop,.go-back')) return;
    if (e.pointerType == 'pen') { penAt = e.timeStamp; if (!penSeen) { penSeen = true; try { localStorage.setItem('panna-pen', '1'); } catch { /* private mode */ } } }
    if (e.pointerType == 'touch' && (draw >= 0 && drawType == 'pen' || penAt && e.timeStamp - penAt < 450)) { e.preventDefault(); return; } // a resting palm
    if (e.pointerType == 'mouse' && e.button) return;
    if (e.pointerType == 'touch' && T.size + (drawType == 'touch' && draw >= 0 ? 1 : 0) == 1) { // second finger: zoom
      if (draw >= 0) { h.draw!.cancel(); T.set(draw, { x: sx, y: sy }); draw = -1; }
      T.set(e.pointerId, { x: e.clientX, y: e.clientY }); grab(e.pointerId); pinching = moved = true; sq = mid().d; return;
    }
    if (T.size) return;
    const w = h.want(e); if (!w) return; sx = e.clientX; sy = e.clientY; t0 = lt = e.timeStamp; moved = pinching = false; vx = 0;
    if (w == 'draw' && h.draw!.start(e)) { draw = e.pointerId; drawType = e.pointerType; e.preventDefault(); grab(e.pointerId); return; }
    T.set(e.pointerId, { x: sx, y: sy });
  });
  on('pointermove', e => {
    if (e.pointerId == draw) { if (e.pointerType == 'pen') penAt = e.timeStamp; if (e.pointerType == 'touch') { sx = e.clientX; sy = e.clientY; } h.draw!.move(e); return; }
    const p = T.get(e.pointerId); if (!p) return; if (e.pointerType == 'pen') penAt = e.timeStamp;
    if (pinching) { if (T.size < 2) return; const a = mid(); p.x = e.clientX; p.y = e.clientY; const b = mid(); sq = b.d; h.pinch?.(b.d / a.d, b.x, b.y, b.x - a.x, b.y - a.y); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 9) return;
    if (!moved) { moved = true; if (e.pointerType != 'mouse') grab(e.pointerId); }
    const dt = Math.max(1, e.timeStamp - lt); vx = vx * .6 + dx / dt * .4; lt = e.timeStamp; p.x = e.clientX; p.y = e.clientY; h.pan?.(dx, dy);
  });
  const up = (e: PointerEvent, lost: boolean) => {
    if (e.pointerId == draw) { draw = -1; if (e.pointerType == 'pen') penAt = e.timeStamp; if (lost && e.pointerType != 'pen') return h.draw!.cancel(); if (!lost) h.draw!.move(e); /* the last bit, up to where it lifted */ h.draw!.end(e); return; }
    if (!T.delete(e.pointerId)) return;
    if (pinching) { if (T.size < 2 && sq) { sq = 0; h.pinched?.(); } if (!T.size) pinching = false; return; }
    if (lost) return; if (moved) h.fling?.(e.clientX - sx, e.clientY - sy, e.timeStamp - lt > 90 ? 0 : vx); else if (e.timeStamp - t0 < 550) h.tap?.(e);
  };
  on('pointerup', e => up(e, false)); on('pointercancel', e => up(e, true));
  on('wheel', e => { // a trackpad pinch arrives as a wheel event with ctrlKey set
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = el.getBoundingClientRect(); h.pinch?.(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .011), e.clientX - r.left, e.clientY - r.top, 0, 0); clearTimeout(wheel); wheel = window.setTimeout(() => h.pinched?.(), 180); }
    else if (h.wheel) { e.preventDefault(); h.wheel(e); }
  }, { passive: false });
  return () => { clearTimeout(wheel); stop.abort(); };
}
