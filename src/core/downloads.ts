import { BookError } from './epub';
import { addBook, MAX_BOOK } from './importer';
import type { Free } from './catalog';
import type { Book } from './types';

export interface Job { state: 'waiting' | 'getting' | 'saving' | 'failed'; got: number; size: number; why?: string; stop: AbortController }
export const jobs = new Map<string, Job>();
const heard = new Set<(key: string) => void>(), queue: Free[] = [];
let busy = 0;
export const onChange = (f: (key: string) => void) => { heard.add(f); };
const tell = (k: string) => heard.forEach(f => f(k));

/** The apps fetch /net themselves, and only from the free-book libraries. */
export async function fetchBook(urls: string[], stop: AbortSignal, step: (got: number, size: number) => void): Promise<Blob> {
  let r: Response | null = null;
  for (const u of urls) {
    try { r = await fetch('/net?u=' + encodeURIComponent(u), { signal: stop }); } catch (e) { if (stop.aborted) throw e; throw new BookError('No connection. Check your internet and try again.'); }
    if (r.ok) break;
  }
  if (!r?.ok || !r.body) throw new BookError(r?.status == 404 ? 'The library no longer has this book.' : 'The library didn’t answer. Try again in a minute.');
  const size = +(r.headers.get('content-length') ?? 0), rd = r.body.getReader(), done: Blob[] = []; let part: BlobPart[] = [], held = 0, got = 0;
  for (;;) {
    let c; try { c = await rd.read(); } catch (e) { if (stop.aborted) throw e; throw new BookError('The connection dropped. Try again.'); }
    if (c.done) break;
    part.push(c.value as BlobPart); held += c.value.length; got += c.value.length; step(got, size);
    if (got > MAX_BOOK) { void rd.cancel(); throw new BookError('This file is larger than 600 MB.'); }
    if (held > 8 << 20) { done.push(new Blob(part)); part = []; held = 0; } // hand big pieces to the system instead of holding them
  }
  if (size && got < size) throw new BookError('The connection dropped. Try again.');
  return new Blob([...done, ...part]);
}
export function get(f: Free, added: (b: Book) => void) {
  if (jobs.has(f.key) && jobs.get(f.key)!.state != 'failed') return;
  jobs.set(f.key, { state: 'waiting', got: 0, size: f.size ?? 0, stop: new AbortController() }); queue.push(f); tell(f.key); void next(added);
}
export function cancel(key: string) { jobs.get(key)?.stop.abort(); jobs.delete(key); const i = queue.findIndex(q => q.key == key); if (i >= 0) queue.splice(i, 1); tell(key); }
async function next(added: (b: Book) => void) {
  if (busy >= 2) return; const f = queue.shift(); if (!f) return;
  const j = jobs.get(f.key); if (!j) return next(added);
  busy++; j.state = 'getting'; tell(f.key);
  try {
    const b = await fetchBook(f.url, j.stop.signal, (g, s) => { j.got = g; j.size = s || j.size; tell(f.key); });
    j.state = 'saving'; tell(f.key);
    const { book } = await addBook(b, f.file, { title: f.title, author: f.key.startsWith('openstax') ? 'OpenStax' : f.author, source: f.key });
    jobs.delete(f.key); added(book);
  } catch (e) { if (!j.stop.signal.aborted) { j.state = 'failed'; j.why = e instanceof BookError ? e.message : 'Something went wrong. Try again.'; if (!(e instanceof BookError)) console.error('download', e); } }
  busy--; tell(f.key); void next(added);
}
