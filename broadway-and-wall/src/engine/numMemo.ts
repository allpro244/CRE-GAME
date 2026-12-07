/**
 * SPEED (2026-12-07): A MEMO KEYED ON A ROW OF NUMBERS, without building a
 * string. Formatting half a dozen doubles into a template-string key cost
 * more than many of the lookups saved (debt.ts deskAdvance, streetQuote:
 * ~20,000 keys a month, nearly all misses). The key is the numbers
 * themselves, hashed off their bits and compared entry by entry as the
 * string would have compared them (NaN is NaN, -0 is 0), so a hit is exactly
 * the read a string key of the same numbers would have made. Strings,
 * booleans and `undefined` may sit in a key and compare by identity. Like
 * the memos it replaces it holds at most `cap` entries and starts empty
 * again past that.
 */
const F64 = new Float64Array(1);
const U32 = new Uint32Array(F64.buffer);

function hashKey(k: readonly unknown[]): number {
  let h = 0x811c9dc5 ^ k.length;
  for (let i = 0; i < k.length; i++) {
    const x = k[i];
    if (typeof x === "number") {
      F64[0] = x === 0 ? 0 : x; // -0 hashes as 0: `same` reads them as one
      h = Math.imul(h ^ U32[0], 0x9e3779b1);
      h = Math.imul(h ^ U32[1], 0x85ebca6b);
    } else {
      // strings, booleans and undefined only spread the hash a little; `same` decides
      h = Math.imul(h ^ (x === true ? 1 : x === false ? 2 : x === undefined ? 3 : typeof x === "string" ? 4 + x.length : 5), 0x9e3779b1);
    }
    h ^= h >>> 13;
  }
  return h | 0;
}

/** Same read: every entry equal, NaN equal to NaN (and -0 to 0, as a string key reads them). */
function same(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x !== y && (x === x || y === y)) return false;
  }
  return true;
}

export class NumMemo<V> {
  private map = new Map<number, { k: unknown[]; v: V }[]>();
  private n = 0;
  constructor(private cap = 20_000) {}
  get(k: readonly unknown[]): V | undefined {
    const b = this.map.get(hashKey(k));
    if (b) for (const e of b) if (same(e.k, k)) return e.v;
    return undefined;
  }
  /** Remember `v` under `k` (a copy of the key is kept; the caller may reuse its array). */
  set(k: readonly unknown[], v: V): void {
    if (this.n > this.cap) { this.map.clear(); this.n = 0; }
    const h = hashKey(k);
    const b = this.map.get(h);
    const e = { k: k.slice(), v };
    if (!b) this.map.set(h, [e]);
    else {
      for (const x of b) if (same(x.k, k)) { x.v = v; return; }
      b.push(e);
    }
    this.n++;
  }
}
