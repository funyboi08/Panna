import * as db from '../core/db';
import type { Book, Notebook } from '../core/types';
import { say } from './parts';
/** The lists every screen shares. The database stays the only saved copy. */
export const books: Book[] = [], notebooks: Notebook[] = [];
export async function load() { books.splice(0, books.length, ...(await db.all('books')).sort((a, b) => b.added - a.added)); notebooks.splice(0, notebooks.length, ...(await db.all('notebooks')).sort((a, b) => b.changed - a.changed)); }
let warned = 0;
/** Saving can fail when the device is full. Say so once, not on every page turn. */
export const failed = (e: unknown) => { console.error('save', e); if (Date.now() - warned > 60_000) { warned = Date.now(); say('Panna couldn’t save just now. Check that this device has free space.'); } };
export const saveBook = (b: Book) => db.put('books', b).catch(failed);
export const saveNotebook = (n: Notebook) => db.put('notebooks', n).catch(failed);
const waiting = new Map<string, () => Promise<unknown>>(); let timer = 0;
/** Groups quick changes, such as pen strokes, into one save. */
export function later(key: string, f: () => Promise<unknown>) { waiting.set(key, f); clearTimeout(timer); timer = window.setTimeout(flush, 500); }
export async function flush() { clearTimeout(timer); const w = [...waiting.values()]; waiting.clear(); await Promise.all(w.map(f => f().catch(failed))); }
