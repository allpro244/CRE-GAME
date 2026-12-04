// A NUMBER FROM A NAME, WITH NO RANDOM STREAM.
//
// `hash01` turns a key such as `${seed}:${firm}:${bbl}:${month}` into a number
// in [0, 1). The same key always gives the same number, and no RNG stream is
// advanced, so code that reads it cannot re-roll anything else in the century
// (the discipline owners.ts and ledger.ts use). It is a draw all the same:
// tools/mechanism-audit.mjs and test/rng-discipline.mjs count every call.
//
// It lived in competitorTraits.ts, the old firm's trait sheet, which step 10
// of the competitor rebuild removes (step10-final.md, PR 10.02). The function
// is moved unchanged: a 32-bit FNV-1a hash [M] (Fowler, Noll & Vo; offset
// basis 2166136261, prime 16777619) followed by the 32-bit finaliser of
// MurmurHash3 [M] (Appleby; multipliers 0x85ebca6b = 2246822507 and
// 0xc2b2ae35 = 3266489909, shifts 16/13/16), which spreads every input bit
// over the output.
//
// This file imports nothing, so any module can read it at load time.

/** 0..1 from a string, no RNG stream (owners.ts uses the same discipline). */
export function hash01(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
