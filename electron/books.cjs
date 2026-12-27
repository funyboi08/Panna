// Downloads only from the free-book libraries, over https, even when a link redirects.
const HOSTS = new Set(['www.gutenberg.org', 'gutenberg.org', 'assets.openstax.org']);
const allowed = link => { try { const u = new URL(link); return u.protocol === 'https:' && HOSTS.has(u.hostname) && !u.port && !u.username; } catch { return false; } };
async function fetchBook(link, get = fetch) {
  for (let hop = 0; hop < 5; hop++) {
    if (!allowed(link)) return new Response('Not allowed', { status: 403 });
    let r; try { r = await get(link, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) PannaReader/1', 'Accept-Encoding': 'identity' }, signal: AbortSignal.timeout(600_000) }); } catch { return new Response('No connection', { status: 502 }); }
    const to = r.headers.get('location'); if (r.status >= 300 && r.status < 400 && to) { await r.body?.cancel(); link = new URL(to, link).href; continue; }
    if (r.status !== 200) return new Response('Not available', { status: r.status === 404 ? 404 : 502 });
    const h = { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, n = r.headers.get('content-length'); if (n && !r.headers.get('content-encoding')) h['Content-Length'] = n;
    return new Response(r.body, { headers: h });
  }
  return new Response('Too many redirects', { status: 502 });
}
module.exports = { fetchBook, allowed };
