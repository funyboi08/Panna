export const PAPERS = { paper: ['Paper', '#d8d3c5', '#23221e'], white: ['White', '#f6f5f1', '#23221e'], sepia: ['Sepia', '#e6d3ad', '#33281a'], night: ['Night', '#1d1d1b', '#cbc6b8'] } as const;
export const FONTS = { Literata: 'Literata, Georgia, serif', Anek: 'Anek, Arial, sans-serif', Atkinson: 'Atkinson, Verdana, sans-serif' } as const;
/** Neat letters for notes: they look hand-written, but tidy. */
export const NEAT = { kalam: 'Kalam', patrick: 'Patrick Hand', caveat: 'Caveat', architect: 'Architects Daughter', shadows: 'Shadows Into Light', dancing: 'Dancing Script' } as const;
const reduced = () => typeof matchMedia == 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const defaults = {
  theme: 'paper' as keyof typeof PAPERS, grain: true, turn: (reduced() ? 'None' : 'Flip') as 'Flip' | 'Slide' | 'None',
  font: 'Literata' as keyof typeof FONTS, size: 100, lead: 1.55, margin: 1, finger: false, volume: true, hand: 'Right' as 'Left' | 'Right',
  list: false, shelf: 1, colours: false, tool: 'pencil', marker: 'yellow', tray: false, neat: false, neatAsked: false, neatFont: 'kalam' as keyof typeof NEAT, pens: {} as Record<string, { c: string; w: number }>,
};
export type Settings = typeof defaults;
const RANGE: Partial<Record<keyof Settings, [number, number]>> = { size: [60, 260], lead: [1.2, 2.1], margin: [0, 2], shelf: [.6, 1.8] };
const pens = (v: unknown) => Object.fromEntries(Object.entries((v ?? {}) as Settings['pens']).filter(([k, p]) => /^\w{1,12}$/.test(k) && p && typeof p.c == 'string' && /^\w{1,12}$/.test(p.c) && p.w >= .4 && p.w <= 3).map(([k, p]) => [k, { c: p.c, w: p.w }]));
/** Saved settings may come from an older version or a backup, so each one is checked. */
export function clean(v: unknown): Settings {
  const o = { ...defaults, pens: {} }, x = (v && typeof v == 'object' ? v : {}) as Record<string, unknown>;
  for (const k of Object.keys(defaults) as (keyof Settings)[]) {
    const n = x[k], r = RANGE[k];
    if (typeof n != typeof defaults[k] || r && !(n as number >= r[0] && n as number <= r[1])) continue;
    if (k == 'theme' && !Object.hasOwn(PAPERS, n as string) || k == 'font' && !Object.hasOwn(FONTS, n as string) || k == 'neatFont' && !Object.hasOwn(NEAT, n as string) || k == 'turn' && !['Flip', 'Slide', 'None'].includes(n as string)) continue;
    (o as Record<string, unknown>)[k] = k == 'pens' ? pens(n) : n;
  }
  return o;
}
const load = () => { try { return JSON.parse(localStorage.getItem('panna-settings') ?? 'null'); } catch { return null; } };
export const S: Settings = clean(typeof localStorage == 'undefined' ? null : load());
export function set(change: Partial<Settings>) {
  Object.assign(S, clean({ ...S, ...change }));
  try { localStorage.setItem('panna-settings', JSON.stringify(S)); } catch { /* storage full: keep going */ }
}
