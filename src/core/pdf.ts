import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
import { BookError } from './epub';
export type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
export const TextLayer = pdfjs.TextLayer;
pdfjs.GlobalWorkerOptions.workerSrc = worker;
const base = new URL('pdf/', document.baseURI).href;

/** Reads the PDF in pieces, so a 200 MB textbook does not have to fit in memory. */
class BlobRange extends pdfjs.PDFDataRangeTransport {
  constructor(private blob: Blob) { super(blob.size, null); }
  override requestDataRange(a: number, b: number) { void this.blob.slice(a, b).arrayBuffer().then(d => this.onDataRange(a, new Uint8Array(d)), () => this.onDataRange(a, null)); }
}
export async function openPdf(blob: Blob) {
  const task = pdfjs.getDocument({ range: new BlobRange(blob), rangeChunkSize: 262144, disableAutoFetch: true, disableStream: true,
    cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/', enableXfa: false, stopAtErrors: false });
  try { return await task.promise; } catch (e) {
    void task.destroy();
    throw new BookError((e as Error)?.name == 'PasswordException' ? 'This PDF needs a password, so Panna can’t open it.' : 'This PDF file is damaged and can’t be opened.');
  }
}
