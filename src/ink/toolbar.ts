import { S, set } from '../core/settings';
import { $, btn, esc, I, ic, make, press } from '../ui/parts';
import { BRUSHES, COLOURS, colourOf, drawStroke, isTool, MARKERS } from './strokes';
import { pen, penOf, type Surface } from './surface';

const TOOLS = [...Object.entries(BRUSHES).map(([k, b]) => [k, b.name] as const), ['er', 'Eraser'] as const];
/** Colour and thickness of one pen, with a sample line. */
export function inkPanel(t: string, changed: () => void, thick = true) {
  const p = penOf(t), set2 = t == 'hi' ? MARKERS : COLOURS, name = t == 'er' ? 'Eraser' : isTool(t) ? BRUSHES[t].name : '', el = make('inks', `<strong>${esc(name)}</strong>${t == 'er' ? '<p>Rubs out only what you touch.</p>' : `${thick ? '<canvas aria-hidden="true"></canvas>' : ''}<div class="cols5" role="group" aria-label="Colour">${Object.entries(set2).map(([k, v]) => `<button data-c="${k}" aria-label="${v[0]}" aria-pressed="${p.c == k}"><i style="background:${v[S.theme == 'night' ? 2 : 1]}"></i></button>`).join('')}</div>`}${thick ? `<label>Thickness<input type="range" min=".4" max="3" step=".1" value="${p.w}"></label>` : ''}`);
  const sample = () => { const c = $<HTMLCanvasElement>('canvas', el), p = penOf(t); if (!c || t == 'er') return; const x = c.getContext('2d')!; c.width = 520; c.height = 130; drawStroke(x, { t, c: p.c, w: p.w, p: Array.from({ length: 41 }, (_, i) => [i * 6 + 10, 32 + Math.sin(i / 5) * 15, .15 + .75 * Math.sin(i / 40 * Math.PI)]).flat() }, 2, 0, 0, S.theme == 'night'); };
  const change = (x: Partial<{ c: string; w: number }>) => { const p = penOf(t); set({ pens: { ...S.pens, [t]: { c: x.c ?? p.c, w: x.w ?? p.w } }, ...(t == 'hi' && x.c ? { marker: x.c } : {}) }); sample(); changed(); };
  el.setAttribute('role', 'group'); el.setAttribute('aria-label', name + ' options'); const r = $('input', el); if (r) r.oninput = e => change({ w: +(e.target as HTMLInputElement).value });
  el.addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('[data-c]'); if (!b) return; e.stopPropagation(); change({ c: b.dataset.c }); press('[data-c]', x => x == b, el); }); sample(); return { el, sample };
}
/** The pen case: every pencil and marker, its colour and thickness, and undo. */
export function toolbar(surface: Surface, extra = '') {
  const el = make('tools'); el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Pens'); let open: HTMLElement | null = null, sample = () => {};
  el.innerHTML = `${TOOLS.map(([k, n]) => `<button class="ic" data-tool="${k}" aria-label="${n}" title="${n}" aria-pressed="${pen().t == k}">${I(ic[k as keyof typeof ic])}</button>`).join('')}<span class="sep"></span><button class="ic" data-a="ink" aria-label="Colour and thickness" aria-expanded="false"><i class="dot"></i></button><button class="ic" data-a="undo" aria-label="Undo">${I(ic.undo)}</button><button class="ic" data-a="redo" aria-label="Redo">${I(ic.redo)}</button>${extra}`;
  const swatch = () => { const p = pen(), d = $('.dot', el)!; Object.assign(d.style, { width: 8 + p.w * 6 + 'px', height: 8 + p.w * 6 + 'px', background: p.t == 'er' ? 'transparent' : colourOf(p.t, p.c, S.theme == 'night'), border: p.t == 'er' ? '1.5px solid' : '' }); };
  const undo = () => { const c = surface.can; ($('[data-a=undo]', el) as HTMLButtonElement).disabled = !c[0]; ($('[data-a=redo]', el) as HTMLButtonElement).disabled = !c[1]; };
  const shut = () => { open?.remove(); open = null; sample = () => {}; $('[data-a=ink]', el)?.setAttribute('aria-expanded', 'false'); };
  const options = () => {
    if (open) return shut(); const p = inkPanel(pen().t, swatch); open = p.el; sample = p.sample; el.append(open); $('[data-a=ink]', el)!.setAttribute('aria-expanded', 'true');
  };
  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return; const d = b.dataset;
    if (d.tool) { e.stopPropagation(); if (S.tool == d.tool) return options(); shut(); set({ tool: d.tool }); press('[data-tool]', x => x == b, el); swatch(); }
    else if (d.a == 'ink') { e.stopPropagation(); options(); } else if (d.a == 'undo') { e.stopPropagation(); surface.undo(); } else if (d.a == 'redo') { e.stopPropagation(); surface.redo(); }
  });
  swatch(); undo(); return { el, undo, shut, close: () => el.remove(), refresh: () => { swatch(); sample(); } };
}
export { btn };
