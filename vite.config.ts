import { cpSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { defineConfig, type Plugin } from 'vite';
const need = createRequire(import.meta.url), { fetchBook } = need('./electron/books.cjs') as { fetchBook(u: string): Promise<Response> }, { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
/** Only the app's own code may run. Books can never add scripts, and the page can't talk to other sites. */
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://www.gutenberg.org https://assets.openstax.org; font-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'";
type Handler = (q: { url?: string }, r: { statusCode: number; setHeader(k: string, v: string): void; end(s?: string): void }) => void;
const net: Handler = (q, r) => void (async () => { const x = await fetchBook(new URL(q.url!, 'http://x').searchParams.get('u') ?? ''); r.statusCode = x.status; x.headers.forEach((v, k) => r.setHeader(k, v)); if (x.body) Readable.fromWeb(x.body as never).pipe(r as never); else r.end(); })();
const panna: Plugin = {
  name: 'panna', configureServer: s => { s.middlewares.use('/net', net as never); }, configurePreviewServer: s => { s.middlewares.use('/net', net as never); },
  transformIndexHtml: { order: 'post', handler: (h, c) => c.server ? h : h.replace('<title>', `<meta http-equiv="Content-Security-Policy" content="${CSP}">\n<title>`) },
  closeBundle() { for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) cpSync(f, `dist/licences/${f.endsWith('.md') ? f.slice(0, -3) + '.txt' : f + '.txt'}`); // they travel with every copy of the app
    for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(`node_modules/pdfjs-dist/${d}`, `dist/pdf/${d}`, { recursive: true }); },
};
export default defineConfig({ base: './', plugins: [panna], define: { __VERSION__: JSON.stringify(version) }, build: { target: 'chrome111', chunkSizeWarningLimit: 3000, assetsInlineLimit: 0 }, server: { port: 5188, strictPort: true }, preview: { port: 5189, strictPort: true } });
