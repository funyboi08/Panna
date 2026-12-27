// Talks to the small program that reads handwriting. It runs only while it is needed, and nothing leaves the Mac.
const { spawn } = require('node:child_process'); const { existsSync, readFileSync, writeFileSync } = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { createInterface } = require('node:readline');
const FILE = path.join(process.resourcesPath ?? '', 'read-ink'); let run = null, count = 0, warm = null; const waits = new Map();
// The first time a new copy of Panna reads handwriting, macOS prepares its text reader for it. That can take half a minute,
// so it is done once, and a note is kept that says for which Panna and which macOS it was done.
let note = '', mark = ''; const setup = (folder, version) => { note = path.join(folder, 'handwriting-ready'); mark = `${version} ${os.release()} ${FILE}`; };
const prepared = () => { try { return readFileSync(note, 'utf8') === mark; } catch { return false; } };
const lines = v => Array.isArray(v) && v.length <= 2000 && v.every(p => Array.isArray(p) && p.length <= 40000 && p.every(Number.isFinite)) ? v : null;
function program() {
  if (run) return run; const c = run = spawn(FILE, [], { stdio: ['pipe', 'pipe', 'ignore'], env: {} });
  const end = () => { if (run != c) return; run = null; warm = null; for (const w of waits.values()) w(null); waits.clear(); }; c.on('exit', end); c.on('error', end); c.stdin.on('error', end);
  createInterface({ input: c.stdout }).on('line', l => { try { const r = JSON.parse(l); waits.get(r.id)?.(JSON.stringify(r.text)); } catch { /* not an answer */ } }); return c;
}
const ask = (q, limit) => new Promise(r => { const id = ++count, done = t => { if (!waits.delete(id)) return; clearTimeout(late); r(t); }, late = setTimeout(() => { done(null); run?.kill(); }, limit); waits.set(id, done); program().stdin.write(JSON.stringify({ ...q, id }) + '\n'); });
/** Reads a small stroke first, with plenty of time. Everything else waits for that. */
const ready = () => { program(); return warm ??= ask({ ink: [[0, 0, 10, 40, 20, 0, 30, 40]], line: [], one: false, told: '', skip: 0 }, 180000).then(t => { if (t === null) return false; if (!prepared()) try { writeFileSync(note, mark); } catch { /* it is only a note */ } return true; }); };
/** what: 'state' (ready, or slow when it has to be prepared first), 'get' or 'read'. Answers text, or null when it did not work. */
async function hand(what, q) {
  if (!existsSync(FILE)) return null; if (what === 'state') return prepared() ? 'ready' : 'slow'; if (what !== 'read') return await ready() ? 'ready' : null; if (typeof q !== 'string' || q.length > 4e6) return null;
  let x; try { x = JSON.parse(q); } catch { return null; } const ink = lines(x?.ink), line = lines(x?.line ?? []); if (!ink?.length || !line) return null;
  if (!await ready()) return null; return ask({ ink, line, one: x.one === true, told: typeof x.told === 'string' ? x.told.slice(0, 100) : '', skip: Number.isInteger(x.skip) ? x.skip : 0 }, 9000);
}
module.exports = { hand, setup, quit: () => run?.kill() };
