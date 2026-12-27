/** Problems are written down on this device only. The person can read the list and copy it; nothing is ever sent. */
interface Entry { at: string; v: string; what: string }
const KEY = 'panna-problems', MAX = 60;
export const problems = (): Entry[] => { try { const l = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
/** Long numbers in file addresses and anything after "?" say nothing useful, so they are left out. */
export const tidy = (x: unknown) => (x instanceof Error ? `${x.name}: ${x.message} ${(x.stack ?? '').split('\n').slice(1, 4).map(s => s.trim()).join(' ')}` : typeof x == 'string' ? x : String((x as { message?: string })?.message ?? x)).replace(/(blob:)?https?:\/\/[^\s)]*\//g, '').replace(/\?[^\s:)]*/g, '').slice(0, 500);
export function note(...what: unknown[]) { try { localStorage.setItem(KEY, JSON.stringify([...problems(), { at: new Date().toISOString(), v: __VERSION__, what: what.map(tidy).join(' ') }].slice(-MAX))); } catch { /* storage full */ } }
export const forget = () => localStorage.removeItem(KEY);
export const report = () => [`Panna ${__VERSION__}`, navigator.userAgent, `${innerWidth} x ${innerHeight}`, ...problems().map(p => `${p.at} ${p.v} ${p.what}`)].join('\n');
export function listen() { const say = console.error.bind(console); console.error = (...a: unknown[]) => { note(...a); say(...a); }; addEventListener('error', e => note(e.error ?? e.message)); }
