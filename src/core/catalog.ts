/** The free-book list ships inside the app, so searching works without internet. */
export interface Free { key: string; title: string; author: string; lang: string; cats: number[]; url: string[]; cover: string; file: string; size?: number; licence?: string }
export interface Catalogue { books: Free[]; cats: string[]; langs: string[]; find: string[]; popular: number }
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’‘']/g, '');

export function parse(text: string): Catalogue {
  const L = text.split('\n'), head = JSON.parse(L[0]!) as { popular: number; cats: string[] }, books: Free[] = [], find: string[] = [], n = new Map<string, number>();
  for (let i = 1; i < L.length; i++) {
    const [id, title, author, lang, c] = L[i]!.split('\t') as [string, string, string, string, string];
    if (!/^\d+$/.test(id) || !title) continue;
    books.push({ key: 'gutenberg:' + id, title, author, lang: lang ?? '', cats: c ? c.split(',').map(Number) : [], file: `${id}.epub`,
      url: [`https://www.gutenberg.org/ebooks/${id}.epub3.images`, `https://www.gutenberg.org/ebooks/${id}.epub.images`, `https://www.gutenberg.org/ebooks/${id}.epub.noimages`], cover: `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg` });
    find.push(fold(title + ' ' + author)); for (const l of (lang ?? '').split(',')) n.set(l, (n.get(l) ?? 0) + 1);
  }
  return { books, cats: head.cats, find, popular: head.popular, langs: [...n].filter(x => x[0]).sort((a, b) => b[1] - a[1]).map(x => x[0]) };
}
export function search(c: Catalogue, q: string, cat = -1, lang = ''): Free[] {
  const w = fold(q).split(/\s+/).filter(Boolean), out: [number, Free][] = [];
  for (let i = 0; i < c.books.length; i++) {
    const b = c.books[i]!, f = c.find[i]!;
    if (cat >= 0 && !b.cats.includes(cat) || lang && !b.lang.split(',').includes(lang) || !w.every(x => f.includes(x))) continue;
    out.push([w.length ? (f.startsWith(w.join(' ')) ? 0 : w.every(x => (' ' + f).includes(' ' + x)) ? 1 : 2) : 0, b]);
  }
  return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
let made: Promise<Catalogue> | null = null, text: Promise<Free[]> | null = null;
export const gutenberg = () => made ??= (async () => {
  const r = await fetch('gutenberg.bin'); if (!r.ok) throw new Error('The book list is missing.');
  return parse(await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).text());
})();
export const textbooks = () => text ??= (async () => ((await (await fetch('openstax.json')).json()) as { id: string; t: string; s: string[]; u: string; c: string; l: string; z: number }[])
  .map(b => ({ key: 'openstax:' + b.id, title: b.t, author: b.s.join(', '), lang: 'en', cats: [], url: [b.u], cover: b.c, file: b.id + '.pdf', size: b.z, licence: b.l })))();
