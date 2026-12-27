import { unzipSync, type UnzipFileInfo } from 'fflate';
import DOMPurify from 'dompurify';
import type { About, TocItem } from './types';

const MAX_FILE = 80 << 20, MAX_FILES = 20_000, MAX_TOTAL = 1 << 30;
export class BookError extends Error {}
const dec = new TextDecoder();
const xml = (s: string) => new DOMParser().parseFromString(s.replace(/^\uFEFF/, ''), 'application/xml');
const tags = (d: Document | Element, n: string) => [...d.getElementsByTagNameNS('*', n)];
const unescape = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** Resolves a link inside the book. Returns '' for anything that points outside it. */
export function join(base: string, link: string): string {
  if (/^[a-z][\w+.-]*:/i.test(link) || link.startsWith('//')) return '';
  const out = link.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const p of unescape(link.split(/[#?]/)[0]!).split('/')) { if (p == '..') out.pop(); else if (p && p != '.') out.push(p); }
  return out.join('/');
}

/* Only layout that matters to reading survives from the book's own styles. Fonts and colours are the reader's choice. */
const KEEP = /^(text-align|text-indent|text-transform|text-decoration-line|font-(style|weight|size|variant.*)|letter-spacing|(margin|padding)-(top|right|bottom|left)|list-style-type|float|clear|vertical-align|white-space(-collapse)?|text-wrap-mode|display|width|border-(top|right|bottom|left)-(width|style)|border-collapse)$/;
const LEN = /^-?(\d*\.)?\d+(em|rem|%|px|pt|ex|ch)?$|^(auto|0|smaller|larger|thin|medium)$/;
export function safeDecl(name: string, value: string): string {
  if (!KEEP.test(name) || /url|expression|var\(|[{}<>;]/i.test(value)) return '';
  if (name == 'font-size' && !/^((\d*\.)?\d+(em|%)|smaller|larger)$/.test(value)) return '';
  if (name == 'width' && !/%$|em$|^auto$/.test(value)) return '';
  if (/^(margin|padding|text-indent)/.test(name)) { if (!LEN.test(value)) return ''; if (/(px|pt)$/.test(value) && Math.abs(parseFloat(value)) > 60) return ''; }
  if (name == 'display' && !/^(none|block|inline|inline-block|list-item|table.*)$/.test(value)) return '';
  if (name == 'text-align' && value == 'justify') return 'text-align:var(--ra,justify);'; // the reader decides when lines are too short for it
  return `${name}:${value};`;
}
export function safeCss(text: string): string {
  let sheet: CSSStyleSheet;
  try { sheet = new CSSStyleSheet(); sheet.replaceSync(text.replace(/@import[^;]+;/g, '')); } catch { return ''; }
  let out = '';
  for (const r of sheet.cssRules) {
    if (!(r instanceof CSSStyleRule)) continue;
    let d = ''; for (let i = 0; i < r.style.length; i++) d += safeDecl(r.style[i]!, r.style.getPropertyValue(r.style[i]!));
    const sel = r.selectorText.split(',').map(s => s.trim()).filter(s => !/^(html|body|:root|\*)$/.test(s) && !/#|::/.test(s)).map(s => s.replace(/^(html|body)\s*[> ]\s*/, '')).join(',');
    if (d && sel) out += `${sel}{${d}}`;
  }
  return out;
}

export interface Section { root: HTMLElement; text: string; css: string }
interface Item { href: string; type: string; props: string }

export class Epub {
  title = ''; author = ''; lang = 'en'; toc: TocItem[] = []; spine: string[] = [];
  private items = new Map<string, Item>(); private names = new Map<string, string>();
  private made = new Map<number, Promise<Section>>(); private urls = new Map<string, Promise<{ url: string; w: number; h: number } | null>>();
  private constructor(private data: Uint8Array) {}

  static open(data: Uint8Array): Epub {
    const b = new Epub(data);
    try { b.read(); } catch (e) { throw e instanceof BookError ? e : new BookError('This EPUB file is damaged and can’t be opened.'); }
    return b;
  }
  private files(want: (f: UnzipFileInfo) => boolean) { return unzipSync(this.data, { filter: f => want(f) }); }
  bytes(path: string): Uint8Array | null {
    const n = this.names.get(path.toLowerCase());
    return n == null ? null : this.files(f => f.name == n && f.originalSize <= MAX_FILE)[n] ?? null;
  }
  private str(path: string) { const b = this.bytes(path); return b ? dec.decode(b) : ''; }

  private read() {
    let total = 0, count = 0;
    this.files(f => { count++; total += f.originalSize; this.names.set(f.name.toLowerCase(), f.name); return false; });
    if (count > MAX_FILES || total > MAX_TOTAL) throw new BookError('This EPUB file is too large to open safely.');
    if (this.names.has('meta-inf/rights.xml') || /EncryptedKey/.test(this.str('META-INF/encryption.xml'))) throw new BookError('This book is copy-protected (DRM), so Panna can’t open it.');
    const opf = tags(xml(this.str('META-INF/container.xml')), 'rootfile')[0]?.getAttribute('full-path') ?? '';
    const d = xml(this.str(opf));
    const m = (n: string) => tags(d, n).map(e => e.textContent!.replace(/\s+/g, ' ').trim()).filter(Boolean);
    this.title = m('title')[0] ?? ''; this.lang = m('language')[0] ?? 'en';
    this.author = m('creator').map(a => { const p = a.split(', '); return p.length == 2 && !/\d/.test(p[1]!) ? `${p[1]} ${p[0]}` : a; }).join(', ');
    for (const i of tags(d, 'item')) {
      const href = join(opf, i.getAttribute('href') ?? '');
      if (href) this.items.set(i.getAttribute('id') ?? href, { href, type: i.getAttribute('media-type') ?? '', props: i.getAttribute('properties') ?? '' });
    }
    this.spine = tags(d, 'itemref').filter(r => r.getAttribute('linear') != 'no').map(r => this.items.get(r.getAttribute('idref') ?? '')?.href ?? '').filter(h => h && this.names.has(h.toLowerCase()));
    if (!this.spine.length) throw new BookError('This EPUB file has no readable pages.');
    this.coverId = tags(d, 'meta').find(e => e.getAttribute('name') == 'cover')?.getAttribute('content') ?? '';
    this.readToc(d);
  }
  private coverId = '';
  cover(): Blob | null {
    const v = [...this.items.entries()], img = (x?: Item) => x && /^image\/(jpeg|png|gif|webp)/.test(x.type) ? x : undefined;
    const c = v.map(e => e[1]).find(i => /\bcover-image\b/.test(i.props)) ?? img(this.items.get(this.coverId)) ?? v.find(([id, i]) => img(i) && /cover/i.test(id + i.href))?.[1];
    const b = c && this.bytes(c.href);
    return b ? new Blob([b as BlobPart], { type: c.type }) : null;
  }
  at(href: string) { return this.spine.indexOf(href); }
  private readToc(opf: Document) {
    const add = (label: string | null | undefined, base: string, link: string | null, level: number) => {
      const s = this.at(join(base, link ?? '')), t = (label ?? '').replace(/\s+/g, ' ').trim();
      if (s >= 0 && t) this.toc.push({ label: t, s, id: unescape((link ?? '').split('#')[1] ?? '') || undefined, level });
    };
    const nav = [...this.items.values()].find(i => /\bnav\b/.test(i.props));
    if (nav) {
      const d = xml(this.str(nav.href)), n = tags(d, 'nav').find(e => /toc/.test(e.getAttribute('epub:type') ?? e.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '')) ?? tags(d, 'nav')[0];
      if (n) for (const a of tags(n, 'a')) { let l = -1; for (let e: Element | null = a; e && e != n; e = e.parentElement) if (e.localName == 'ol') l++; add(a.textContent, nav.href, a.getAttribute('href'), Math.max(0, l)); }
    }
    if (this.toc.length) return;
    const ncx = this.items.get(tags(opf, 'spine')[0]?.getAttribute('toc') ?? '') ?? [...this.items.values()].find(i => /ncx/.test(i.type));
    if (ncx) for (const p of tags(xml(this.str(ncx.href)), 'navPoint')) {
      let l = 0; for (let e = p.parentElement; e?.localName == 'navPoint'; e = e.parentElement) l++;
      add(tags(p, 'text')[0]?.textContent, ncx.href, tags(p, 'content')[0]?.getAttribute('src') ?? null, l);
    }
  }
  private image(path: string) {
    let p = this.urls.get(path);
    if (!p) this.urls.set(path, p = (async () => {
      const b = this.bytes(path); if (!b) return null;
      const type = [...this.items.values()].find(i => i.href == path)?.type || (/\.svg$/i.test(path) ? 'image/svg+xml' : '');
      const url = URL.createObjectURL(new Blob([b as BlobPart], { type })), i = new Image(); i.src = url;
      try { await i.decode(); } catch { URL.revokeObjectURL(url); return null; }
      return { url, w: i.naturalWidth || 300, h: i.naturalHeight || 300 };
    })());
    return p;
  }
  section(n: number): Promise<Section> {
    let p = this.made.get(n);
    if (!p) { this.made.set(n, p = this.make(n)); if (this.made.size > 8) this.made.delete(this.made.keys().next().value!); }
    else { this.made.delete(n); this.made.set(n, p); }
    return p;
  }
  private async make(n: number): Promise<Section> {
    const path = this.spine[n]!, src = this.str(path);
    let d = xml(src); if (d.getElementsByTagName('parsererror').length || !tags(d, 'body').length) d = new DOMParser().parseFromString(src, 'text/html');
    let css = '';
    for (const l of [...tags(d, 'link'), ...tags(d, 'style')]) css += l.localName == 'style' ? safeCss(l.textContent ?? '') : /stylesheet/.test(l.getAttribute('rel') ?? '') ? safeCss(this.str(join(path, l.getAttribute('href') ?? ''))) : '';
    const body = tags(d, 'body')[0];
    for (const s of body ? tags(body, 'svg') : []) { // covers are often an image wrapped in a drawing
      const i = tags(s, 'image')[0]; if (!i) continue;
      const img = d.createElementNS('http://www.w3.org/1999/xhtml', 'img'); img.setAttribute('src', i.getAttribute('href') ?? i.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? ''); s.replaceWith(img);
    }
    // A picture starts loading the moment it joins the page, so its address is set aside until it is known to be inside the book.
    for (const i of body ? tags(body, 'img') : []) { i.setAttribute('data-src', i.getAttribute('src') ?? ''); i.removeAttribute('src'); }
    const root = document.createElement('div');
    root.append(DOMPurify.sanitize(body?.innerHTML ?? '', {
      RETURN_DOM_FRAGMENT: true, USE_PROFILES: { html: true, mathMl: true }, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, ADD_ATTR: ['data-src'],
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'video', 'audio', 'source', 'picture', 'dialog', 'map', 'area'], FORBID_ATTR: ['srcset', 'background', 'bgcolor', 'color', 'face', 'tabindex', 'contenteditable', 'popover'],
      // Links inside the book are plain file names; they are checked and rewritten just below.
      ALLOWED_URI_REGEXP: /^(?!\s*(?:javascript|data|vbscript|file|blob):)/i,
    })!);
    for (const e of root.querySelectorAll<HTMLElement>('[id],a[name]')) { e.dataset.id = e.id || e.getAttribute('name') || ''; e.removeAttribute('id'); e.removeAttribute('name'); }
    for (const e of root.querySelectorAll<HTMLElement>('[style]')) { let s = ''; for (let i = 0; i < e.style.length; i++) s += safeDecl(e.style[i]!, e.style.getPropertyValue(e.style[i]!)); s ? e.setAttribute('style', s) : e.removeAttribute('style'); }
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      const h = a.getAttribute('href')!; a.removeAttribute('href'); a.removeAttribute('target');
      if (/^https?:/i.test(h)) a.dataset.web = h; else { const s = h.startsWith('#') ? n : this.at(join(path, h)); if (s >= 0) a.dataset.to = `${s}#${unescape(h.split('#')[1] ?? '')}`; }
    }
    await Promise.all([...root.querySelectorAll('img')].map(async i => {
      const f = join(path, i.dataset.src ?? ''), r = f ? await this.image(f) : null;
      if (!r) { i.replaceWith(i.alt ? `[${i.alt}]` : ''); return; }
      i.src = r.url; i.removeAttribute('data-src'); i.setAttribute('width', String(i.getAttribute('width')?.match(/^\d+$/) ? i.getAttribute('width') : r.w)); i.removeAttribute('height'); i.style.aspectRatio = `${r.w}/${r.h}`; i.loading = 'eager';
    }));
    root.normalize();
    return { root, text: root.textContent ?? '', css };
  }
  /** Some books list only a few chapters, so Panna also reads the headings on the pages. */
  async about(pause: () => Promise<boolean>): Promise<About | null> {
    const chars: number[] = [], heads: TocItem[] = [], toc = this.toc.map(t => ({ ...t, o: 0 }));
    for (let s = 0; s < this.spine.length; s++) {
      if (!await pause()) return null;
      const { root, text } = await this.section(s), here = toc.filter(t => t.s == s && t.id), at = new Map<Element, number>(); let o = 0;
      for (const w = document.createTreeWalker(root, 5); w.nextNode();) { const n = w.currentNode; if (n.nodeType == 3) o += (n as Text).length; else at.set(n as Element, o); }
      for (const t of here) { const e = target(root, t.id!); if (e) t.o = at.get(e) ?? 0; }
      for (const h of root.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
        const label = h.textContent!.replace(/\s+/g, ' ').replace(/[_*]/g, '').trim();
        if (heads.length < 3000 && label.length > 1 && label.length < 140 && !/^[ivxlc\d.\s]+$/i.test(label)) heads.push({ label, s, o: at.get(h) ?? 0, level: +h.tagName[1]! });
      }
      chars.push(text.length);
    }
    const total = chars.reduce((a, b) => a + b, 0), min = Math.min(...heads.map(h => h.level)); heads.forEach(h => h.level = Math.min(3, h.level - min));
    return { chars, toc: heads.length > toc.length && toc.length < total / 120_000 ? heads : toc };
  }
  close() { for (const p of this.urls.values()) void p.then(u => u && URL.revokeObjectURL(u.url)); this.made.clear(); }
}
/** Finds the element a contents entry or link points at. */
export function target(root: ParentNode, id: string): Element | null {
  return [...root.querySelectorAll<HTMLElement>('[data-id]')].find(e => e.dataset.id == id) ?? null;
}
