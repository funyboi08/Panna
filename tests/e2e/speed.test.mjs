// Choosing a tool and turning a page must not restyle every word of the chapter. This counts the work, so a slow or busy computer cannot change the result.
import assert from 'node:assert/strict'; import { after, before, test } from 'node:test'; import { epub, line, open, pdf, pen, read, start } from './kit.mjs';
let k; before(async () => { k = await start(); }); after(() => k.stop());
const work = async (p, f) => {
  const all = [], on = e => all.push(...e.value); p.cdp.on('Tracing.dataCollected', on); await p.cdp.send('Tracing.start', { transferMode: 'ReportEvents', categories: 'devtools.timeline' }); await f();
  const done = new Promise(r => p.cdp.once('Tracing.tracingComplete', r)); await p.cdp.send('Tracing.end'); await done; p.cdp.off('Tracing.dataCollected', on); return all.filter(e => e.name == 'UpdateLayoutTree').reduce((a, e) => a + (e.args.elementCount ?? 0), 0);
};
/** The app first gets the next pages ready and counts the book in quiet moments. That is not what is measured here. */
const ready = async (p, n = 4) => { await p.waitForFunction(n => { const v = panna.reader.view; return v.counts.length && v.sheets.length >= n && v.sheets.every(x => x.key); }, n, { timeout: 20000 }); await p.waitForTimeout(400); };
// One at a time: the browser's recording covers every open page, so tests side by side would count each other's work.
test('speed', { concurrency: 1 }, async t => { await Promise.all([
  t.test('choosing any tool touches only the tools, not the chapter', async () => {
    const p = await open(k, 1280, 800, [epub({ chapters: 2, paras: 200 })], { tray: true }); await read(p, 'Lantern'); await ready(p);
    for (const q of ['[data-tray=pencil]', '[data-tray=hi]', '[data-tray=er]', '[data-tray=hand]', '[data-a=lock]', '.quick button']) { const n = await work(p, async () => { await p.click(q); await p.waitForTimeout(250); }); assert.ok(n < 120, `${q}: ${n} parts restyled`); } assert.deepEqual(p.errors, []); await p.context().close();
  }),
  ...['Flip', 'Slide', 'None'].map(turn => t.test(`a page turn (${turn}) does not restyle the chapter`, async () => {
    const p = await open(k, 1280, 800, [epub({ chapters: 2, paras: 200 })], { turn }); await read(p, 'Lantern'); await ready(p);
    for (let i = 0; i < 3; i++) { const n = await work(p, async () => { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(900); }); assert.ok(n < 700, `turn ${i + 1}: ${n} parts restyled`); }
    assert.deepEqual(await p.evaluate(() => { const f = [...document.querySelectorAll('.face')], on = f.filter(x => !x.hasAttribute('data-off')); return [on.length, on[0] == panna.reader.view.live.el, f.filter(x => x != on[0]).every(x => x.getAttribute('aria-hidden') == 'true' && getComputedStyle(x.querySelector('.ear')).visibility == 'hidden')]; }), [1, true, true], 'only the live page can be seen, read aloud or reached with the keyboard'); assert.deepEqual(p.errors, []); await p.context().close();
  })),
  t.test('pen marks turn with their page, and an empty page carries no drawing sheet', async () => {
    const p = await open(k, 800, 1280, [epub()], { turn: 'Flip' }); await read(p, 'Lantern'); await ready(p, 2); await pen(p, line([200, 600], [500, 620])); const mid = async key => { await p.keyboard.press(key); await p.waitForTimeout(120); const n = await p.evaluate(() => [...document.querySelectorAll('.face:not([data-off]) .fink')].map(c => getComputedStyle(c).display != 'none' && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v))); await p.waitForTimeout(900); return n.filter(Boolean).length; };
    assert.equal(await mid('ArrowRight'), 1, 'leaving the marked page'); assert.equal(await mid('ArrowRight'), 0, 'between empty pages'); await mid('ArrowLeft'); assert.equal(await mid('ArrowLeft'), 1, 'coming back'); assert.equal(await p.evaluate(() => { const c = document.querySelector('.stage > canvas.ink'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v); }), true); assert.deepEqual(p.errors, []); await p.context().close();
  }),
  ...[['a book', () => epub()], ['a PDF', () => pdf()]].map(([n, f]) => t.test(`words in ${n} are not selected while a tool is on, and can be without one`, async () => {
    const p = await open(k, 800, 1280, [f()], { tray: true }); await read(p, n == 'a book' ? 'Lantern' : 'Field'); await p.waitForTimeout(900); const sel = () => p.evaluate(() => getSelection().toString()), [x, y] = await p.evaluate(() => { const v = panna.reader.view, r = v.range(v.live.s, 2, 9).getBoundingClientRect(); return [r.left, r.top + r.height / 2]; });
    const drag = async () => { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 120, y + 2, { steps: 6 }); await p.mouse.up(); }, hold = async () => { await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 10, y }] }); await p.waitForTimeout(800); await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    for (const q of ['pencil', 'er', 'hi']) { await p.click(`[data-tray=${q}]`); await drag(); await hold(); assert.equal(await sel(), '', q); await p.evaluate(() => panna.reader.closePop()); } await p.click('[data-tray=hi]'); assert.equal(await p.evaluate(() => panna.reader.mode), 'read'); await drag(); assert.notEqual(await sel(), ''); assert.deepEqual(p.errors, []); await p.context().close();
  })),
]); });
