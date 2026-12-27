import { android, hand } from '../core/platform';
import { NEAT, S, set } from '../core/settings';
import { neatFont } from '../ink/strokes';
import { $, $$, app, dialog, esc, make, say } from '../ui/parts';

/** What the person should know before this is used. */
export const neatNote = () => android() ? 'Your writing never leaves this device. Google’s reader does send Google basic usage numbers, such as the device model.' : 'Your writing never leaves this Mac.';
/** Gets the reader ready, downloading it when needed. */
async function ready(): Promise<boolean> {
  const s = await hand('state'); if (s == 'ready') return true; if (s == null) { say('This device can’t read handwriting.'); return false; }
  const t = make('toast', s == 'slow' ? 'Getting the handwriting reader ready. The first time takes about half a minute…' : 'Getting the handwriting reader, about 20 MB…'); app().append(t); const ok = await hand('get') == 'ready'; t.remove();
  if (!ok) dialog(s == 'slow' ? 'The handwriting reader didn’t start' : 'The handwriting reader couldn’t be downloaded', s == 'slow' ? 'Close Panna, open it again, then turn this on once more.' : 'Check that this device is online and has free space, then turn it on again.', [{ label: 'Close', fill: true }]); return ok;
}
async function turn(on: boolean): Promise<boolean> { if (on && !await ready()) return false; set({ neat: on, neatAsked: true }); return true; }
/** Asked once, the first time a notebook is opened. */
export async function neatAsk(then: () => unknown) {
  const s = await hand('state'); if (s == null || $('.dlg') || !$('.pad')) return;
  dialog('Change your handwriting to neat letters?', `Write as usual. When you start the next word, the one before it turns into neat handwriting.${s == 'missing' ? ' Panna downloads Google’s handwriting reader once, about 20 MB, and then it works without internet.' : s == 'slow' ? ' The first time, your Mac needs about half a minute to get ready.' : ''}\n\n${neatNote()}`, [{ label: 'Not now', act: () => set({ neatAsked: true, neat: false }) }, { label: 'Turn it on', fill: true, act: async () => { if (await turn(true)) { await then(); say('Write a word, then start the next one.'); } } }]);
}
export function neatPanel(on: boolean | null, change: (on: boolean) => unknown, style: () => unknown = () => {}) {
  const now = on ?? S.neat; dialog('Neat handwriting', '', [{ label: 'Done', fill: true }], `<div class="row"><div><strong>Change my writing to neat letters</strong><small>Each word changes when you start the next one. Tap a changed word to correct it or to get your handwriting back.</small></div><button class="sw" role="switch" aria-checked="${now}" aria-label="Change my writing to neat letters"><i></i></button></div><div class="faces" role="radiogroup" aria-label="Letters">${Object.entries(NEAT).map(([k, n]) => `<button role="radio" data-face="${k}" aria-checked="${S.neatFont == k}" aria-label="${n}"><b style="font-family:'${esc(n)}'">The quick brown fox</b></button>`).join('')}</div><p class="fine">${neatNote()}</p>`);
  const d = $('.dlg')!, w = $('.sw', d)!; let busy = false;
  w.onclick = async e => { e.stopPropagation(); if (busy) return; busy = true; const to = w.getAttribute('aria-checked') != 'true'; w.setAttribute('aria-checked', String(to)); if (await turn(to)) await change(to); else w.setAttribute('aria-checked', 'false'); busy = false; };
  $$('[data-face]', d).forEach(b => { b.onclick = async e => { e.stopPropagation(); set({ neatFont: b.dataset.face as keyof typeof NEAT }); $$('[data-face]', d).forEach(x => x.setAttribute('aria-checked', String(x == b))); await document.fonts.load(neatFont(S.neatFont, 20), 'a').catch(() => null); await style(); }; });
}
