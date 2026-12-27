interface Android {
  waiting(): string; taken(): void; setReading(on: boolean, keys: boolean): void; keepAwake(on: boolean): void;
  setPaper(colour: string, dark: boolean): void; saveAs(name: string, type: string): void; savePart(b64: string): boolean; saveDone(): boolean; hand?(id: number, what: string, q: string): void;
}
interface Mac { onBooks(f: (b: { name: string; data: Uint8Array }[]) => void): void; onMenu(f: (what: string) => void): void; hand?(what: string, q: string): Promise<string | null> }
declare global { interface Window { PannaAndroid?: Android; pannaMac?: Mac; panna?: unknown } }
export const android = () => window.PannaAndroid;
export const mac = () => window.pannaMac;

/** Reading handwriting, which happens on the device: Google's reader on Android, the Mac's own reader on a Mac. */
export const canRead = () => !!(android()?.hand || mac()?.hand);
let asked = 0; const waits = new Map<number, (t: string | null) => void>();
export const handed = (id: number, t: string | null) => { waits.get(id)?.(t); waits.delete(id); };
/** 'state' answers ready or missing, 'get' downloads what is missing, 'read' answers a list of guesses. Null means it did not work. */
export function hand(what: 'state' | 'get' | 'read', q = ''): Promise<string | null> {
  const m = mac(), a = android(); if (m?.hand) return m.hand(what, q).catch(() => null); if (!a?.hand) return Promise.resolve(null);
  return new Promise(r => { const id = ++asked; waits.set(id, r); a.hand!(id, what, q); if (what != 'get') setTimeout(() => handed(id, null), 8000); });
}

let ready: ((ok: boolean) => void) | null = null;
export const saveReady = (ok: boolean) => { ready?.(ok); ready = null; };
/** Returns false when the person cancels. */
export async function saveFile(name: string, blob: Blob): Promise<boolean> {
  const a = android();
  if (!a) {
    const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = name; l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 60_000);
    return true;
  }
  const ok = await new Promise<boolean>(r => { ready = r; a.saveAs(name, blob.type || 'application/octet-stream'); });
  if (!ok) return false;
  const STEP = 768 * 1024; // divisible by 3, so the pieces join cleanly
  for (let i = 0; i < blob.size; i += STEP) {
    const b = new Uint8Array(await blob.slice(i, i + STEP).arrayBuffer());
    let s = ''; for (let j = 0; j < b.length; j += 8192) s += String.fromCharCode(...b.subarray(j, j + 8192));
    if (!a.savePart(btoa(s))) throw new Error('The device ran out of space.');
  }
  if (!a.saveDone()) throw new Error('The file could not be saved.');
  return true;
}
