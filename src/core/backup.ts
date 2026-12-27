import * as db from './db';
import { BookError } from './epub';
import { clean, S, set } from './settings';
import type { Book, BookInk, Mark, Notebook, NotePage, Stroke } from './types';

interface Data { app: 'panna'; version: number; made: number; settings: unknown; books: (Omit<Book, 'cover'>)[]; marks: Mark[]; ink: BookInk[]; notebooks: Notebook[]; pages: NotePage[]; files: [string, number][] }
/* A backup is one line of 24 characters (name, version and the length of the list), then the list, then every file one after another.
   Nothing is squeezed, so a big library needs little memory and there is no size limit. */
const HEAD = 24;
export async function save(): Promise<Blob> {
  const [books, marks, ink, notebooks, pages] = await Promise.all([db.all('books'), db.all('marks'), db.all('ink'), db.all('notebooks'), db.all('pages')]), files: Data['files'] = [], parts: Blob[] = [];
  const add = (name: string, b: Blob) => { files.push([name, b.size]); parts.push(b); };
  for (const b of books) { const f = await db.get('files', b.id); if (f) add('books/' + b.id, f.blob); if (b.cover) add('covers/' + b.id, b.cover); }
  const data: Data = { app: 'panna', version: 1, made: Date.now(), settings: S, books: books.map(({ cover: _, ...b }) => b), marks, ink, notebooks, pages, files }, list = new Blob([JSON.stringify(data)]);
  return new Blob([`PANNA1\n${String(list.size).padStart(16, '0')}\n`, list, ...parts], { type: 'application/octet-stream' });
}
/** Reads the list and finds each file. Fails when any part of the backup is missing. */
async function unpack(file: Blob): Promise<{ d: Data; got: Map<string, Blob> }> {
  const bad = new BookError('This isn’t a Panna backup, or the file is damaged.'), m = /^PANNA(\d+)\n(\d{16})\n$/.exec(await file.slice(0, HEAD).text()); if (!m) throw bad;
  if (+m[1]! > 1) throw new BookError('This backup was made by a newer Panna. Update the app first.');
  let at = HEAD + +m[2]!, d: Data; const got = new Map<string, Blob>(); if (at > file.size) throw bad;
  try { d = JSON.parse(await file.slice(HEAD, at).text()); } catch { throw bad; }
  if (d?.app != 'panna' || !Array.isArray(d.files)) throw bad;
  for (const f of d.files) { const [name, size] = Array.isArray(f) ? f : []; if (typeof name != 'string' || !Number.isSafeInteger(size) || size! < 0) throw bad; got.set(name, file.slice(at, at += size!)); }
  if (at != file.size) throw bad; return { d, got };
}
const str = (x: unknown, max = 2000): x is string => typeof x == 'string' && x.length > 0 && x.length <= max;
const strokes = (x: unknown): boolean => Array.isArray(x) && x.every(s => s && str(s.t, 20) && str(s.c, 20) && Number.isFinite(s.w) && Array.isArray(s.p) && s.p.length % 3 == 0 && s.p.every(Number.isFinite) && (s.word === undefined || word(s)));
const word = (s: Stroke): boolean => { const w = s.word; return !!w && s.p.length == 6 && str(w.text, 200) && str(w.f, 20) && [w.z, w.y, w.k].every(Number.isFinite) && Array.isArray(w.alt) && w.alt.every(a => str(a, 200)) && Array.isArray(w.was) && w.was.length > 0 && w.was.every(x => !x?.word) && strokes(w.was); };
const rows = (x: unknown): Record<string, unknown>[] => Array.isArray(x) ? x.filter(r => r && typeof r == 'object') : [];
/** Adds what is in the backup and keeps what is already here. */
export async function restore(file: Blob): Promise<{ books: number; notebooks: number }> {
  const { d, got } = await unpack(file);
  const have = new Set((await db.all('books')).map(b => b.id)), notes = new Set((await db.all('notebooks')).map(n => n.id));
  const books = rows(d.books).filter(b => str(b.id, 200) && str(b.title) && (b.format == 'epub' || b.format == 'pdf') && !have.has(b.id) && got.has('books/' + b.id)) as unknown as Book[];
  const all = new Set([...have, ...books.map(b => b.id)]), nbs = rows(d.notebooks).filter(n => str(n.id, 200) && str(n.title) && !notes.has(n.id)) as unknown as Notebook[], nbIds = new Set(nbs.map(n => n.id));
  await db.write(['books', 'files', 'marks', 'ink', 'notebooks', 'pages'], t => {
    for (const b of books) { t.put('files', { id: b.id, blob: new Blob([got.get('books/' + b.id)!], { type: b.format == 'pdf' ? 'application/pdf' : 'application/epub+zip' }) }); const c = got.get('covers/' + b.id); t.put('books', { ...b, author: String(b.author ?? ''), cover: c && new Blob([c], { type: 'image/jpeg' }) }); }
    for (const m of rows(d.marks) as unknown as Mark[]) if (str(m.id, 200) && all.has(m.book) && [m.s, m.a, m.b].every(Number.isInteger)) t.put('marks', m);
    for (const i of rows(d.ink) as unknown as BookInk[]) if (books.some(b => b.id == i.book) && Number.isInteger(i.s) && strokes(i.strokes)) t.put('ink', i);
    for (const n of nbs) t.put('notebooks', n);
    for (const p of rows(d.pages) as unknown as NotePage[]) if (nbIds.has(p.nb) && Number.isInteger(p.n) && strokes(p.strokes)) t.put('pages', p);
  });
  set(clean(d.settings));
  return { books: books.length, notebooks: nbs.length };
}
