// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { createRequire } from 'node:module'; import { describe, expect, it } from 'vitest';
import { join, safeDecl } from '../../src/core/epub'; import { tidyName, tidyTitle } from '../../src/core/importer'; import { fold, parse, search } from '../../src/core/catalog'; import { clean } from '../../src/core/settings'; import { erase, inOrder, straighten } from '../../src/ink/strokes'; import { keep, zoomAt } from '../../src/ink/touch'; import { chapterAt, finder, merge, plain, snap } from '../../src/reader/words'; import type { Mark, Stroke } from '../../src/core/types';
const { allowed, fetchBook } = createRequire(import.meta.url)('../../electron/books.cjs') as { allowed(u: string): boolean; fetchBook(u: string, get: (u: string) => Promise<Response>): Promise<Response> };
const mark = (a: number, b: number, x: Partial<Mark> = {}): Mark => ({ id: `${a}`, book: 'b', kind: 'highlight', s: 0, a, b, colour: 'yellow', made: 0, ...x }), stroke = (p: number[], t = 'pencil'): Stroke => ({ t, c: 'ink', w: 1, p }) as Stroke;

describe('links and styles inside a book', () => {
  it('stay inside the book', () => { expect(join('OPS/text/a.xhtml', '../img/b%20c.png#x')).toBe('OPS/img/b c.png'); expect(join('a/b.xhtml', '../../../../etc/passwd')).toBe('etc/passwd'); for (const u of ['https://x.y/z', '//x.y/z', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) expect(join('a/b.xhtml', u)).toBe(''); });
  it('cannot load things, cover the app or change colours', () => { for (const [n, v] of [['background', 'url(x)'], ['position', 'fixed'], ['color', 'red'], ['width', '100vw'], ['margin-left', '900px'], ['display', 'flex'], ['text-indent', 'var(--x)'], ['font-size', '90px'], ['text-align', 'left}body{x:y']]) expect(safeDecl(n!, v!), n).toBe(''); expect(safeDecl('text-align', 'center')).toBe('text-align:center;'); });
});
describe('titles', () => { it('come from the file name when the PDF has none', () => { expect(tidyTitle('', 'My_Book--Part-2.pdf')).toBe('My Book – Part 2'); expect(tidyTitle('Microsoft Word - x.doc', 'Physics.pdf')).toBe('Physics'); expect(tidyTitle('the art of war', 'x.pdf')).toBe('The Art of War'); expect(tidyName('.pdf')).toBe('Untitled'); }); });
describe('highlights', () => {
  const t = 'The quiet river, don’t stop.';
  it('cover whole words only', () => { const w = (a: number, b: number) => t.slice(...snap(t, a, b)); expect(w(6, 12)).toBe('quiet river'); expect(w(12, 6)).toBe('quiet river'); expect(w(19, 20)).toBe('don’t'); expect(w(3, 4)).toBe(''); const h = 'यह एक किताब है'; expect(h.slice(...snap(h, 7, 8))).toBe('किताब'); });
  it('join when they overlap, and keep their notes', () => { const r = merge([mark(0, 10, { note: 'one' }), mark(20, 30), mark(5, 9, { s: 1 })], mark(8, 25, { note: 'two' })); expect([r.add.a, r.add.b, r.add.note, r.del.length]).toEqual([0, 30, 'one\ntwo', 2]); });
  it('read as plain sentences', () => { expect(plain('a data-\nbase  is\nwell-known soft\u00adware')).toBe('a database is well-known software'); });
});
describe('finding', () => {
  it('ignores capitals, line breaks and quote styles, and treats symbols as plain text', () => { expect('It’s  a\nTEST'.match(finder("it's a test")!)).toHaveLength(1); expect('a+b (c)'.match(finder('a+b (c)')!)).toHaveLength(1); expect(finder('x')).toBeNull(); });
  it('knows the current chapter', () => { const c = [{ label: 'a', s: 0, o: 0, level: 0 }, { label: 'b', s: 0, o: 50, level: 0 }, { label: 'c', s: 2, level: 0 }]; expect([chapterAt(c, { s: 0, o: 50 }), chapterAt(c, { s: 0, o: 51 }), chapterAt(c, { s: 1, o: 9 }), chapterAt(c, { s: 2, o: 1 })]).toEqual([0, 1, 1, 2]); });
});
describe('ink', () => {
  it('the eraser splits a line and leaves other lines alone', () => { const a = stroke(Array.from({ length: 21 }, (_, i) => [i * 10, 0, .5]).flat()), b = stroke([0, 300, .5, 200, 300, .5]), r = erase([a, b], 100, 0, 12); expect(r).toHaveLength(3); expect(r[2]).toBe(b); expect(r[0]!.p.at(-3)).toBeLessThan(90); const same = [a, b]; expect(erase(same, 100, 150, 12)).toBe(same); });
  it('the eraser cuts long straight lines that have only two points', () => { const r = erase([stroke([0, 0, .5, 1000, 0, .5])], 500, 0, 20); expect(r).toHaveLength(2); expect(r[0]!.p[3]).toBeLessThan(485); expect(r[1]!.p[0]).toBeGreaterThan(515); });
  it('highlighter lies under writing and becomes straight', () => { expect(inOrder([stroke([0, 0, 0]), stroke([0, 0, 0], 'hi')]).map(s => s.t)).toEqual(['hi', 'pencil']); expect(straighten([0, 100, .5, 100, 106, .5, 200, 104, .5])).toEqual([0, 102, .5, 200, 102, .5]); const curve = [0, 0, .5, 100, 90, .5, 200, 0, .5]; expect(straighten(curve)).toBe(curve); });
});
describe('zoom', () => {
  it('keeps the point under the fingers still, within its limits', () => { const v = zoomAt({ k: 1, x: 10, y: 20 }, 300, 200, 2, 1, 6); expect(v).toEqual({ k: 2, x: -280, y: -160 }); expect(zoomAt(v, 0, 0, 100, 1, 6).k).toBe(6); expect(zoomAt(v, 0, 0, .01, 1, 6).k).toBe(1); });
  it('never loses the page off the screen', () => { expect(keep({ k: 1, x: 900, y: -900 }, 400, 600, 800, 600)).toEqual({ k: 1, x: 200, y: 0 }); expect(keep({ k: 2, x: 50, y: -5000 }, 800, 600, 800, 600)).toEqual({ k: 2, x: 0, y: -600 }); });
});
describe('saved settings', () => { it('ignore anything broken or unknown', () => { const d = clean(null); for (const x of [undefined, 5, 'x', [], { theme: 'evil', size: 9999, lead: '2', font: 'x', turn: 1, pens: { pencil: { c: '"><img>', w: 1 }, ball: { c: 'blue', w: 99 } }, extra: 1 }]) expect(clean(x)).toEqual(d); expect(clean({ size: 140, theme: 'night', pens: { ball: { c: 'blue', w: 2, z: 1 } } })).toMatchObject({ size: 140, theme: 'night', pens: { ball: { c: 'blue', w: 2 } } }); expect(clean({ theme: 'toString' }).theme).toBe('paper'); }); });
describe('free books', () => {
  const c = parse(gunzipSync(readFileSync('public/gutenberg.bin')).toString());
  it('the list is complete and every link is one the app may open', () => { expect(c.books.length).toBeGreaterThan(78_000); expect(c.books.every(b => b.url.every(allowed) && allowed(b.cover) && b.title.length > 0)).toBe(true); const t = JSON.parse(readFileSync('public/openstax.json', 'utf8')) as { u: string; l: string }[]; expect(t).toHaveLength(84); expect(t.every(b => allowed(b.u) && b.l)).toBe(true); });
  it('search ignores accents and puts the best match first', () => { expect(fold('Brontë’s')).toBe('brontes'); expect(search(c, 'emily bronte').some(b => /Wuthering/.test(b.title))).toBe(true); expect(search(c, 'dracula')[0]!.title).toMatch(/^Dracula/); });
});
describe('downloads', () => {
  it('only come from the two libraries', () => { for (const u of ['http://www.gutenberg.org/x', 'https://gutenberg.org.evil.com/x', 'https://user@www.gutenberg.org/x', 'https://www.gutenberg.org:8443/x', 'https://127.0.0.1/x', 'file:///etc/passwd', '', 'x']) expect(allowed(u), u).toBe(false); });
  it('a redirect cannot lead anywhere else, and loops end', async () => { const seen: string[] = [], to = (l: string) => async (u: string) => { seen.push(u); return new Response(null, { status: 302, headers: { location: l } }); }; expect((await fetchBook('https://www.gutenberg.org/a', to('https://evil.example/b'))).status).toBe(403); expect(seen).toEqual(['https://www.gutenberg.org/a']); expect((await fetchBook('https://www.gutenberg.org/a', to('/a'))).status).toBe(502); expect((await fetchBook('https://www.gutenberg.org/a', async () => { throw new Error('offline'); })).status).toBe(502); });
});
