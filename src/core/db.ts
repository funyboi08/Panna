import type { Book, BookInk, Mark, Notebook, NotePage } from './types';

/** Everything lives on this device, in the browser engine's own database. */
interface Stores {
  books: Book; files: { id: string; blob: Blob }; marks: Mark; ink: BookInk;
  notebooks: Notebook; pages: NotePage; kv: { k: string; v: unknown };
}
type Name = keyof Stores;
type Key = IDBValidKey | IDBKeyRange;
const KEYS: Record<Name, string | string[]> = { books: 'id', files: 'id', marks: 'id', ink: ['book', 's'], notebooks: 'id', pages: ['nb', 'n'], kv: 'k' };
export const VERSION = 1;
let db: IDBDatabase | null = null;

/** Each upgrade step only adds. Never edit a released step: write the next one. */
export function upgrade(d: IDBDatabase, from: number) {
  if (from < 1) {
    for (const n of Object.keys(KEYS) as Name[]) d.createObjectStore(n, { keyPath: KEYS[n] });
  }
}
export function open(name = 'panna'): Promise<void> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(name, VERSION);
    r.onupgradeneeded = e => {
      upgrade(r.result, e.oldVersion);
      if (e.oldVersion < 1) r.transaction!.objectStore('marks').createIndex('book', 'book');
    };
    r.onsuccess = () => { db = r.result; db.onversionchange = () => db?.close(); ok(); };
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('Panna is open in another window.'));
  });
}
const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export const get = <N extends Name>(n: N, k: Key): Promise<Stores[N] | undefined> => wait(db!.transaction(n).objectStore(n).get(k));
export const all = <N extends Name>(n: N, range?: IDBKeyRange): Promise<Stores[N][]> => wait(db!.transaction(n).objectStore(n).getAll(range));
export const marksOf = (book: string): Promise<Mark[]> => wait(db!.transaction('marks').objectStore('marks').index('book').getAll(book));
/** All rows whose two-part key starts with id. */
export const under = (id: string) => IDBKeyRange.bound([id], [id, []]);

export interface Tx { put<N extends Name>(n: N, v: Stores[N]): void; del(n: Name, k: Key): void; clear(n: Name): void }
/** Changes made together are saved together, or not at all. */
export function write(names: Name[], work: (t: Tx) => void): Promise<void> {
  return new Promise((ok, no) => {
    const t = db!.transaction(names, 'readwrite');
    t.oncomplete = () => ok();
    t.onabort = () => no(t.error ?? new Error('Not saved'));
    try {
      work({ put: (n, v) => { t.objectStore(n).put(v); }, del: (n, k) => { t.objectStore(n).delete(k); }, clear: n => { t.objectStore(n).clear(); } });
    } catch (e) { try { t.abort(); } catch { /* already stopped */ } no(e); }
  });
}
export const put = <N extends Name>(n: N, v: Stores[N]) => write([n], t => t.put(n, v));

export const removeBook = async (id: string) => {
  const m = await marksOf(id);
  await write(['books', 'files', 'marks', 'ink', 'kv'], t => { t.del('kv', 'about:' + id); t.del('kv', 'pages:' + id); t.del('books', id); t.del('files', id); t.del('ink', under(id)); m.forEach(x => t.del('marks', x.id)); });
};
export const removeNotebook = (id: string) => write(['notebooks', 'pages'], t => { t.del('notebooks', id); t.del('pages', under(id)); });
/** randomUUID only exists on secure pages, so there is a fallback for the Wi-Fi preview. */
export const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
