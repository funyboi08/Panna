import { NEAT } from '../core/settings';
import type { Stroke } from '../core/types';

/** Widths are in thousandths of the page width, so ink looks the same on the phone, the tablet and the Mac. */
interface Brush { name: string; w: number; lo: number; hi: number; grain?: number; alpha?: number }
export const BRUSHES = {
  pencil: { name: 'Pencil', w: 2.8, lo: .4, hi: 1.55, grain: .3 },
  soft: { name: 'Soft pencil', w: 8, lo: .45, hi: 1.7, grain: .58 },
  ball: { name: 'Ballpoint', w: 2.5, lo: .85, hi: 1.12 },
  pen: { name: 'Fountain pen', w: 3.4, lo: .22, hi: 1.9 },
  brush: { name: 'Brush', w: 11, lo: .06, hi: 1.9 },
  marker: { name: 'Marker', w: 10, lo: 1, hi: 1 },
  hi: { name: 'Highlighter', w: 27, lo: 1, hi: 1, alpha: .42 },
} satisfies Record<string, Brush>;
export type Tool = keyof typeof BRUSHES;
export const isTool = (t: string): t is Tool => t in BRUSHES;

/** Muted pigments, like colour e-ink. Each has a lighter partner for the night page. */
export const COLOURS: Record<string, [string, string, string]> = {
  ink: ['Ink', '#23221e', '#d6d1c3'], grey: ['Grey', '#77736a', '#8f8b81'], blue: ['Blue', '#234f86', '#7ea6d8'], red: ['Red', '#a3302a', '#e0847b'], green: ['Green', '#1c6b49', '#6cbf97'], brown: ['Brown', '#7a4a23', '#c99a6d'],
};
export const MARKERS: Record<string, [string, string, string]> = {
  yellow: ['Yellow', '#e9c22e', '#a88a1f'], green: ['Green', '#7dbb63', '#4f8a3e'], blue: ['Blue', '#6fb0d8', '#3f7ea6'], pink: ['Pink', '#e58fa5', '#a85a70'], grey: ['Grey', '#9a9483', '#6d695e'],
};
export const colourOf = (tool: string, c: string, night: boolean) => { const p = tool == 'hi' ? MARKERS : COLOURS; return (p[c] ?? Object.values(p)[0]!)[night ? 2 : 1]; };

const grains = new Map<string, HTMLCanvasElement>();
function grain(x: CanvasRenderingContext2D, colour: string, gaps: number) {
  const key = colour + gaps; let c = grains.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; g.fillStyle = colour; let s = 77;
    for (let i = 0; i < 16384; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; const r = s / 0x7fffffff; if (r > gaps) { g.globalAlpha = .4 + (r - gaps) / (1 - gaps) * .6; g.fillRect(i % 128, i >> 7, 1, 1); } }
    grains.set(key, c);
  }
  return x.createPattern(c, 'repeat')!;
}
export const neatFont = (f: string, px: number) => `${px}px "${NEAT[f as keyof typeof NEAT] ?? NEAT.kalam}"`;
function drawWord(x: CanvasRenderingContext2D, s: Stroke, k: number, ox: number, oy: number, night: boolean) {
  const w = s.word!; x.save(); x.translate(ox + s.p[0]! * k, oy + w.y * k); x.scale(w.k * k, k); x.font = neatFont(w.f, w.z); x.textBaseline = 'alphabetic'; x.fillStyle = x.strokeStyle = colourOf('', s.c, night);
  x.fillText(w.text, 0, 0); if (s.w > 1) { x.lineWidth = w.z * .022 * s.w; x.lineJoin = 'round'; x.strokeText(w.text, 0, 0); } x.restore(); // thick pens give thicker letters
}
/** Draws one stroke. k is the number of pixels per thousandth of the page. */
export function drawStroke(x: CanvasRenderingContext2D, s: Stroke, k: number, ox: number, oy: number, night: boolean, min = .6) {
  if (s.word) return drawWord(x, s, k, ox, oy, night);
  const p = s.p, b: Brush = BRUSHES[s.t as Tool] ?? BRUSHES.ball, n = p.length / 3, w = b.w * s.w * k; if (!n) return;
  const X = (i: number) => ox + p[i * 3]! * k, Y = (i: number) => oy + p[i * 3 + 1]! * k, col = colourOf(s.t, s.c, night);
  x.save(); x.lineJoin = 'round'; x.lineCap = s.t == 'hi' ? 'butt' : 'round'; x.strokeStyle = b.grain ? grain(x, col, b.grain) : col; if (b.alpha) x.globalAlpha = b.alpha;
  if (n == 1) { x.lineCap = 'round'; x.lineWidth = Math.max(min, w * (b.lo + (b.hi - b.lo) * p[2]!)); x.beginPath(); x.moveTo(X(0), Y(0)); x.lineTo(X(0) + .1, Y(0)); x.stroke(); }
  else if (b.lo == b.hi) {
    x.lineWidth = Math.max(min, w); x.beginPath(); x.moveTo(X(0), Y(0));
    for (let i = 1; i < n - 1; i++) x.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
    x.lineTo(X(n - 1), Y(n - 1)); x.stroke();
  } else for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), c = Math.min(n - 1, i + 1);
    x.lineWidth = Math.max(min, w * (b.lo + (b.hi - b.lo) * p[i * 3 + 2]!)); x.beginPath(); x.moveTo((X(a) + X(i)) / 2, (Y(a) + Y(i)) / 2); x.quadraticCurveTo(X(i), Y(i), (X(i) + X(c)) / 2, (Y(i) + Y(c)) / 2); x.stroke();
  }
  x.restore();
}
/** Highlighter goes under the writing, whatever order it was drawn in. */
export const inOrder = (s: Stroke[]) => [...s.filter(a => a.t == 'hi'), ...s.filter(a => a.t != 'hi')];

/** Rubs out only the part that was touched, and leaves the rest of the line. Returns the same array when nothing changed. */
export function erase(strokes: Stroke[], x: number, y: number, r: number, at: (s: Stroke) => [number, number] | null = () => [0, 0]): Stroke[] {
  let hit = false; const out: Stroke[] = [];
  for (const s of strokes) {
    const o = at(s); if (!o) { out.push(s); continue; }
    if (s.word) { const p = s.p, dx = Math.max(p[0]! - x, 0, x - p[3]!), dy = Math.max(p[1]! - y, 0, y - p[4]!); if (Math.hypot(dx, dy) < r * .6) hit = true; else out.push(s); continue; } // a word goes as a whole
    const ex = x - o[0], ey = y - o[1], R = r + (BRUSHES[s.t as Tool]?.w ?? 3) * s.w * .4, p = s.p, runs: number[][] = []; let run: number[] = [], cut = false;
    for (let i = 0; i < p.length; i += 3) {
      const px = p[i]!, py = p[i + 1]!;
      if (i) { // long straight lines have few points, so the gap between them is checked too
        const qx = p[i - 3]!, qy = p[i - 2]!, dx = px - qx, dy = py - qy, L = dx * dx + dy * dy;
        if (L > R * R) {
          const u = Math.max(0, Math.min(1, ((ex - qx) * dx + (ey - qy) * dy) / L)), l = Math.sqrt(L), d = Math.hypot(qx + dx * u - ex, qy + dy * u - ey);
          if (d < R && u > 0 && u < 1) { cut = true; const h = Math.sqrt(R * R - d * d) / l, t = p[i + 2]!; if (u - h > 0) run.push(qx + dx * (u - h), qy + dy * (u - h), t); runs.push(run); run = u + h < 1 ? [qx + dx * (u + h), qy + dy * (u + h), t] : []; }
        }
      }
      if (Math.hypot(px - ex, py - ey) < R) { cut = true; if (run.length) runs.push(run); run = []; } else run.push(px, py, p[i + 2]!);
    }
    if (!cut) { out.push(s); continue; }
    hit = true; if (run.length) runs.push(run); for (const q of runs) if (q.length > 3) out.push({ ...s, p: q });
  }
  return hit ? out : strokes;
}
/** A nearly straight highlighter line becomes straight, so marks look neat. */
export function straighten(p: number[]): number[] {
  const n = p.length / 3; if (n < 3) return p;
  const ax = p[0]!, ay = p[1]!, bx = p[p.length - 3]!, by = p[p.length - 2]!, l = Math.hypot(bx - ax, by - ay); if (l < 40) return p;
  for (let i = 1; i < n - 1; i++) if (Math.abs((bx - ax) * (ay - p[i * 3 + 1]!) - (ax - p[i * 3]!) * (by - ay)) / l > 14) return p;
  const flat = Math.abs(by - ay) < l * .06, m = (ay + by) / 2; return [ax, flat ? m : ay, .5, bx, flat ? m : by, .5];
}
export const box = (p: number[]) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 3) { a = Math.min(a, p[i]!); b = Math.min(b, p[i + 1]!); c = Math.max(c, p[i]!); d = Math.max(d, p[i + 1]!); } return [a, b, c, d] as const; };
