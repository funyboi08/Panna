import type { Stroke } from '../core/types';
import { box } from './strokes';

/* Finding the words in what is being written. Everything is measured in letters: u is the height of a small letter such as "a". */
export type Box4 = readonly [number, number, number, number];
export const around = (ink: Stroke[]): Box4 => box(ink.flatMap(s => s.p));
/** The height of the small letters: where most of the ink is, without the tall and the hanging parts. */
export function letter(ink: Stroke[]): number { const y = ink.flatMap(s => s.p.filter((_, i) => i % 3 == 1)).sort((a, b) => a - b), at = (q: number) => y[Math.min(y.length - 1, Math.floor(y.length * q))] ?? 0; return Math.max(7, Math.min(50, at(.85) - at(.15))); }
/** Long flat lines are for underlining or crossing out, and very large shapes are drawings. */
export function isWriting(s: Stroke, u: number): boolean { const [a, b, c, d] = around([s]), w = c - a, h = d - b; return !(h > Math.max(130, u * 7) || w > 640 || w > u * 3.4 && h < w * .12); }
/** Pieces of ink with some white between them, from left to right. gap is the white before each one. */
export function pieces(ink: Stroke[]): { ink: Stroke[]; x0: number; x1: number; gap: number }[] {
  const out: { ink: Stroke[]; x0: number; x1: number; gap: number }[] = [];
  for (const [a, c, s] of ink.map(s => { const b = around([s]); return [b[0], b[2], s] as const; }).sort((x, y) => x[0] - y[0])) { const l = out.at(-1); if (l && a <= l.x1) { l.ink.push(s); l.x1 = Math.max(l.x1, c); } else out.push({ ink: [s], x0: a, x1: c, gap: l ? a - l.x1 : 0 }); }
  return out;
}
/** Shares the ink out over n words by cutting at the widest gaps. A very wide gap always cuts, and one narrower than least never does. */
export function share(ink: Stroke[], n: number, u: number, least = u * .42): Stroke[][] {
  const P = pieces(ink), cut = new Set(P.map((p, i) => [p.gap, i] as const).slice(1).sort((a, b) => b[0] - a[0]).filter(([g], i) => g > u * 1.6 || i < n - 1 && g > least).map(g => g[1])), out: Stroke[][] = [];
  P.forEach((p, i) => { if (!i || cut.has(i)) out.push([]); out.at(-1)!.push(...p.ink); });
  return out.map(g => ink.filter(s => g.includes(s))); // in the order they were written
}
/** Is this stroke on the line where these were written? */
export function sameLine(s: Stroke, ink: Stroke[], u: number): boolean {
  const [a, b, , d] = around([s]), l = around(ink), top = Math.min(l[1], l[3] - u * 1.6) - u * .7, low = Math.max(l[3], l[1] + u * 2) + u * .7, /* a dot alone still stands for a whole line */ mid = (b + d) / 2, over = Math.min(d, low) - Math.max(b, top);
  return (over > (d - b) * .5 || mid > top && mid < low) && a > l[0] - u * 2 && a < l[2] + u * 9;
}
export interface Shape { w: number; up: number; down: number } // of the word in its letters, one unit high
/** Size, line and stretch for neat letters, so that they stand where the hand wrote. near holds words already changed, the latest last. */
export function fitWord(ink: Stroke[], m: Shape, near: { z: number; y: number; line: boolean }[], rules: number[], room: number): { x: number; z: number; y: number; k: number } {
  const [x0, y0, x1, y1] = around(ink), own = Math.max(14, Math.min(150, (y1 - y0) / Math.max(.2, m.up + m.down)));
  const like = near.filter(n => { const q = n.z / own; return n.line ? q > .42 && q < 2.4 : q > .58 && q < 1.7; }), mates = like.filter(n => n.line), all = [...(mates.length ? mates : like).slice(-7).map(n => n.z), own].sort((a, b) => a - b); let z = all.length > 1 ? (all[(all.length - 1) >> 1]! + all[all.length >> 1]!) / 2 : own;
  // Two ways to find the line it stands on: from the top of the letters, and from where most of the ink ends. The one that suits the words beside it is right.
  let y = y0 + m.up * own; const mate = near.filter(n => n.line).at(-1), sy = ink.flatMap(s => s.p.filter((_, i) => i % 3 == 1)).sort((a, b) => a - b), foot = sy[Math.floor(sy.length * .88)] ?? y;
  if (mate && Math.abs(foot - mate.y) < Math.abs(y - mate.y)) y = foot; if (mate && Math.abs(mate.y - y) < z * .42) y = mate.y; else { const r = rules.find(r => Math.abs(r - y) < z * .2); if (r) y = r; }
  const most = (n: number) => (room < 1000 ? room - n * .24 : 996) - x0, k = (n: number) => Math.min(most(n) / (m.w * n), Math.max(.86, Math.min(1.1, (x1 - x0) / (m.w * n)))); // room for a space before the next word
  if (k(z) < .8) z *= Math.max(.8, k(z) / .8); return { x: x0, z: r1(z), y: r1(y), k: Math.round(Math.max(.6, k(z)) * 1000) / 1000 };
}
const r1 = (n: number) => Math.round(n * 10) / 10;
