import * as db from './db';
import { BookError, Epub } from './epub';
import type { Book, Format } from './types';

export const MAX_BOOK = 600 << 20;
/** Looks at the first bytes, because a file's name can lie. */
export async function kind(b: Blob): Promise<Format | null> {
  const h = new Uint8Array(await b.slice(0, 1024).arrayBuffer());
  if (h[0] == 0x50 && h[1] == 0x4b && h[2] == 3 && h[3] == 4) return 'epub';
  return String.fromCharCode(...h).includes('%PDF-') ? 'pdf' : null;
}
export const tidyName = (n: string) => n.replace(/\.(pdf|epub)$/i, '').replace(/[_]+/g, ' ').replace(/-{2,}/g, ' – ').replace(/(\w)-(?=\w)/g, '$1 ').replace(/\s+/g, ' ').trim() || 'Untitled';
export function tidyTitle(meta: string | undefined, file: string) {
  const t = (meta ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < 3 || /^(untitled|microsoft word|.*\.(docx?|indd|tex|pdf|qxd)$)/i.test(t)) return tidyName(file);
  return t == t.toLowerCase() ? t.replace(/(^|\s)(?!(?:a|an|the|of|and|in|on|for|to|with|or)\s)\p{L}/gu, c => c.toUpperCase()).replace(/^./, c => c.toUpperCase()) : t;
}
export async function shrink(src: CanvasImageSource, w: number, h: number): Promise<Blob | undefined> {
  const k = Math.min(1, 420 / w), c = document.createElement('canvas'); c.width = Math.max(1, w * k); c.height = Math.max(1, Math.min(h * k, w * k * 1.8));
  const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w * k, h * k);
  return new Promise(r => c.toBlob(b => r(b ?? undefined), 'image/jpeg', .85));
}
async function identity(b: Blob, name: string) {
  if (!crypto.subtle) return `${b.size}-${name.replace(/[^\w. -]/g, "_").slice(0, 150)}`;
  // Big files: the ends and the size are enough to recognise the same book.
  const part = b.size < 32 << 20 ? b : new Blob([b.slice(0, 8 << 20), b.slice(-(8 << 20)), String(b.size)]);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await part.arrayBuffer())).slice(0, 16), x => x.toString(16).padStart(2, '0')).join('');
}
/** Checks a file, reads its title and cover, and saves both together. */
export async function addBook(blob: Blob, name: string, from: Partial<Book> = {}): Promise<{ book: Book; isNew: boolean }> {
  if (!blob.size) throw new BookError('This file is empty.');
  if (blob.size > MAX_BOOK) throw new BookError('This file is larger than 600 MB, which Panna can’t open.');
  const format = await kind(blob);
  if (!format) throw new BookError('Panna can only open PDF and EPUB files.');
  const id = await identity(blob, name), old = await db.get('books', id);
  if (old) return { book: old, isNew: false };
  let title = '', author = '', cover: Blob | undefined, pages: number | undefined;
  if (format == 'epub') {
    const e = Epub.open(new Uint8Array(await blob.arrayBuffer()));
    title = e.title || tidyName(name); author = e.author; const c = e.cover();
    if (c) try { const i = await createImageBitmap(c); cover = await shrink(i, i.width, i.height); i.close(); } catch { /* unreadable cover: a drawn one is used */ }
  } else {
    const { openPdf } = await import('./pdf'), d = await openPdf(blob);
    try {
      pages = d.numPages; const info = (await d.getMetadata().catch(() => null))?.info as Record<string, unknown> | undefined;
      title = tidyTitle(info?.Title as string, name); author = typeof info?.Author == 'string' ? info.Author.trim() : '';
      try {
        const p = await d.getPage(1), v = p.getViewport({ scale: 420 / p.getViewport({ scale: 1 }).width }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height;
        await p.render({ canvas: c, viewport: v }).promise; cover = await shrink(c, c.width, c.height);
      } catch { /* no picture of page 1 */ }
    } finally { void d.loadingTask.destroy(); }
  }
  const book: Book = { id, title, author, format, size: blob.size, added: Date.now(), opened: 0, starred: false, progress: 0, finished: false, cover, pages, ...from };
  try { await db.write(['books', 'files'], t => { t.put('books', book); t.put('files', { id, blob: new Blob([blob], { type: format == 'pdf' ? 'application/pdf' : 'application/epub+zip' }) }); }); }
  catch (e) { throw new BookError((e as Error)?.name == 'QuotaExceededError' ? 'There isn’t enough free space on this device.' : 'The book couldn’t be saved. Try again.'); }
  return { book, isNew: true };
}
