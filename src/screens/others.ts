import * as db from '../core/db';
import { restore, save } from '../core/backup';
import { BookError } from '../core/epub';
import { forget, problems, report } from '../core/log';
import { canRead, saveFile } from '../core/platform';
import { neatNote, neatPanel } from './neatpanel';
import { S, set } from '../core/settings';
import { $, $$, attempt, dialog, esc, I, ic, logo, make, say, seg, size, themes, when } from '../ui/parts';
import { books, flush, load, notebooks } from '../ui/state';
import { newNotebook, openPad, thumb } from './pad';
import { remove } from './library';

const again = () => dispatchEvent(new CustomEvent('panna-show'));
export function notes(main: HTMLElement) {
  main.innerHTML = `<div class="top"><h1>Notes</h1></div><div class="body"><div class="nbs"><button class="nb" data-a="newnb"><span class="new">${I(ic.plus, 34)}</span><strong>New notebook</strong></button>${notebooks.map((n, i) => `<button class="nb" data-nb="${i}"><canvas width="300" height="400"></canvas><strong>${esc(n.title)}</strong><small>${when(n.changed)}, ${n.pages} ${n.pages == 1 ? 'page' : 'pages'}</small></button>`).join('')}</div></div>`;
  $$<HTMLCanvasElement>('.nb canvas', main).forEach((c, i) => void thumb(c, notebooks[i]!).catch(console.error));
}
export function storage(main: HTMLElement) {
  const total = books.reduce((a, b) => a + b.size, 0);
  main.innerHTML = `<div class="top"><h1>Storage</h1></div><div class="body"><div class="meter" role="img" aria-label="Books use ${size(total)}"><i class="a" style="width:100%"></i><i class="b"></i></div><div class="key"><span>Books ${total ? size(total) : '0 MB'}</span><span class="nt"></span><span class="free"></span></div><p class="hint">Everything stays on this device.</p><h2>Add books</h2><div class="row stk"><div><strong>Choose files</strong><small>PDF and EPUB, one or many</small></div><button class="btn fill" data-a="add">Choose files</button></div><h2>Files</h2>${[...books].sort((a, b) => b.size - a.size).map(b => `<div class="row"><div><strong>${esc(b.title)}</strong><small>${b.format.toUpperCase()}, ${size(b.size)}</small></div><button class="btn" data-del="${b.id}" aria-label="Remove ${esc(b.title)}">Remove</button></div>`).join('') || '<p class="hint">No books yet.</p>'}</div>`;
  void (async () => { const [p, k, e] = await Promise.all([db.all('pages'), db.all('ink'), navigator.storage?.estimate?.()]), n = p.length + k.length ? JSON.stringify([p, k]).length : 0, sum = total + n || 1; if (!$('.meter', main)) return; $('.meter .a', main)!.style.width = total / sum * 100 + '%'; $('.meter', main)!.setAttribute('aria-label', `Books use ${total ? size(total) : 'nothing'} and notes use ${n ? size(n) : 'nothing'}`); $('.nt', main)!.textContent = `Notes ${n ? size(n) : '0 KB'}`; if (e?.quota) $('.free', main)!.textContent = `Room for about ${size(Math.max(0, e.quota - (e.usage ?? 0)))} more`; })().catch(console.error);
}
export function settings(main: HTMLElement) {
  const sw = (k: 'grain' | 'colours' | 'volume' | 'finger', t: string, d: string) => `<div class="row"><div><strong>${t}</strong><small>${d}</small></div><button class="sw" role="switch" data-sw="${k}" aria-checked="${S[k]}" aria-label="${t}"><i></i></button></div>`;
  main.innerHTML = `<div class="top"><h1>Settings</h1></div><div class="body"><h2>Paper</h2>${themes()}${sw('grain', 'Paper grain', 'A faint texture over every page')}${sw('colours', 'Colour pictures', 'Off: covers and pictures are grey, like e-ink')}
  <h2>Reading</h2><div class="row stk"><div><strong>Page turn</strong><small>None feels most like e-ink</small></div>${seg('turn', ['Flip', 'Slide', 'None'])}</div>${sw('volume', 'Turn pages with volume keys', 'On the tablet and phone')}
  <h2>Pen</h2>${sw('finger', 'Draw with a finger', 'Off: once you use a pen, only the pen writes and your palm is ignored')}<div class="row stk"><div><strong>Writing hand</strong><small>Keeps the pens away from your palm when the screen is sideways</small></div>${seg('hand', ['Left', 'Right'])}</div>${canRead() ? `<div class="row stk"><div><strong>Neat handwriting</strong><small>Changes each word you write in notes to a neat handwritten font. ${neatNote()}</small></div><button class="btn" data-a="neatset">Choose</button></div>` : ''}
  <h2>Backup</h2><div class="row stk"><div><strong>Save a backup</strong><small>One file with your books, notes, highlights and places</small></div><button class="btn" data-a="backup">Save backup</button></div><div class="row stk"><div><strong>Bring back a backup</strong><small>Adds what is in the file and keeps what is already here. Also moves your books between the tablet and the Mac.</small></div><button class="btn" data-a="restore">Choose backup</button></div>
  <h2>About</h2><div class="row about">${logo(52)}<div><strong class="deva">पन्ना Panna</strong><small>Version ${esc(__VERSION__)}. No account and no ads. Panna never tracks you.</small></div></div><p class="hint">Free books come from Project Gutenberg and OpenStax. Project Gutenberg’s books are out of copyright in the USA. If you live elsewhere, check the rules where you are. OpenStax textbooks are shared under Creative Commons licences.</p><div class="row stk"><div><strong>Problem report</strong><small>If something goes wrong, Panna writes it down here. It is never sent anywhere unless you copy it.</small></div><button class="btn" data-a="problems">Show report</button></div><button class="btn" data-a="licences">Licences</button></div>`;
}
export function othersClick(b: HTMLElement, main: HTMLElement): boolean {
  const d = b.dataset;
  if (d.a == 'newnb') void attempt(() => newNotebook(again)); else if (d.nb) { const n = notebooks[+d.nb]; if (n) void attempt(() => openPad(n, again)); } else if (d.del) { const k = books.find(x => x.id == d.del); if (k) remove(k, () => storage(main)); }
  else if (d.sw) { const k = d.sw as 'grain'; set({ [k]: !S[k] }); b.setAttribute('aria-checked', String(S[k])); dispatchEvent(new CustomEvent('panna-look')); }
  else if (d.a == 'neatset') neatPanel(null, () => {});
  else if (d.a == 'backup') void attempt(async () => { const t = make('toast', 'Making your backup…'); $('.app')!.append(t); try { await flush(); const f = await save(); t.remove(); if (await saveFile(`Panna backup ${new Date().toISOString().slice(0, 10)}.panna`, f)) say(`Backup saved, ${size(f.size)}.`); } finally { t.remove(); } }, 'The backup couldn’t be saved. Check that this device has free space.');
  else if (d.a == 'restore') { const i = document.createElement('input'); i.type = 'file'; i.onchange = () => { const f = i.files?.[0]; if (f) void bring(f); }; i.click(); }
  else if (d.a == 'problems') { const n = problems(); dialog(n.length ? `${n.length} ${n.length == 1 ? 'problem' : 'problems'} written down` : 'No problems written down', n.slice(-4).map(p => `${new Date(p.at).toLocaleString()}: ${p.what.slice(0, 160)}`).join('\n'), n.length ? [{ label: 'Clear', act: forget }, { label: 'Copy report', fill: true, act: async () => { await navigator.clipboard.writeText(report()); say('Copied.'); } }] : [{ label: 'Close', fill: true }]); }
  else if (d.a == 'licences') dialog('Licences', 'Panna is built with PDF.js (Apache 2.0), DOMPurify (Apache 2.0 or MPL 2.0) and fflate (MIT). The fonts are Anek, Literata, Atkinson Hyperlegible, Kalam, Patrick Hand, Caveat, Architects Daughter, Shadows Into Light and Dancing Script (SIL Open Font Licence). On Android, handwriting is read with Google ML Kit (ML Kit Terms of Service).', [{ label: 'Close', fill: true }]);
  else return false; return true;
}
export async function bring(f: Blob) { const t = make('toast', 'Reading your backup…'); $('.app')!.append(t); try { const n = await restore(f); await load(); dispatchEvent(new CustomEvent('panna-look')); again(); say(`Brought back ${n.books} ${n.books == 1 ? 'book' : 'books'} and ${n.notebooks} ${n.notebooks == 1 ? 'notebook' : 'notebooks'}.`); } catch (e) { console.error(e); dialog('That backup couldn’t be opened', e instanceof BookError ? e.message : 'This device may not have enough free space.', [{ label: 'Close', fill: true }]); } finally { t.remove(); } }
