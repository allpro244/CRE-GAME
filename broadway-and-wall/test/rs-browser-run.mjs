// THE BROWSER SHADOW REPORT's run (RUST_PORT_PLAN.md phase 5's gate): one month at a time, from the same saved
// state, played by TypeScript alone and by the month with Rust holding the state (src/engine/rsDrive.ts, as the
// page's `?engine=rs` holds it); every value that differs, with its distance in units in the last place. No Node
// imports: test/rs-browser.mjs runs this same file in Chromium and in Node.
//
// Each month starts from the month before it as Rust played it, read back from its JSON as the game loads a save
// (save.ts migrateSaveState: a talk's open deadline, Infinity, comes back from JSON's null; the parcel table rebuilt
// from the state's cuts, sim.ts restoreCuts): a difference in one month is that
// month's own and does not carry into the next, and every environment plays every month from the same state (the
// Rust month is the same WebAssembly everywhere), so each month's Rust result can be compared across them by hash.

/** Units in the last place between two doubles (0 when equal, NaN against NaN 0; Infinity across NaN or a sign of 0). */
export function ulps(a, b) {
  if (Object.is(a, b)) return 0;
  if (Number.isNaN(a) || Number.isNaN(b)) return Infinity;
  const f = new Float64Array(2), i = new BigInt64Array(f.buffer);
  f[0] = a; f[1] = b;
  // the doubles' bits on one monotone line: negatives mirrored below zero
  const ord = (x) => (x < 0n ? -(x & 0x7fffffffffffffffn) : x);
  const d = ord(i[0]) - ord(i[1]);
  return Number(d < 0n ? -d : d);
}

/** FNV-1a over a string, as hex: a month's state, to compare across environments. */
function fnv(t) { let h = 0x811c9dc5; for (let k = 0; k < t.length; k++) h = Math.imul(h ^ t.charCodeAt(k), 0x01000193) >>> 0; return h.toString(16).padStart(8, "0") + t.length.toString(16); }

/** Every difference between two JSON values: numbers with their ulps, the rest as a mismatch. */
function diffAll(a, b, path, out) {
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push({ path, ts: a, rs: b, ulps: ulps(a, b) }); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    if (a !== b) out.push({ path, ts: JSON.stringify(a)?.slice(0, 120), rs: JSON.stringify(b)?.slice(0, 120), ulps: null });
    return;
  }
  if (a.__ta && b.__ta) {
    if (a.b64 === b.b64) return;
    // a typed column (Float64Array and the like): compare its numbers
    const col = (x) => { const bin = atob(x.b64); const u8 = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k); return new globalThis[x.__ta](u8.buffer); };
    const ca = col(a), cb = col(b);
    if (ca.length !== cb.length) { out.push({ path, ts: `length ${ca.length}`, rs: `length ${cb.length}`, ulps: null }); return; }
    for (let k = 0; k < ca.length; k++) if (!Object.is(ca[k], cb[k])) out.push({ path: `${path}[${k}]`, ts: Number(ca[k]), rs: Number(cb[k]), ulps: ulps(Number(ca[k]), Number(cb[k])) });
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push({ path, ts: "array/object", rs: "array/object", ulps: null }); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push({ path, ts: `length ${a.length}`, rs: `length ${b.length}`, ulps: null }); return; }
    for (let k = 0; k < a.length; k++) diffAll(a[k], b[k], `${path}[${k}]`, out);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push({ path: `${path}.${k}`, ts: "present", rs: "absent", ulps: null }); else diffAll(a[k], b[k], `${path}.${k}`, out); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push({ path: `${path}.${k}`, ts: "absent", rs: "present", ulps: null });
}

/**
 * The run. `city`: { parcels, bbls, adjacency, where, starts? } as JSON-ready values; `starts[seed]`, the opening
 * state's JSON, so every environment opens on the same game. Answers { months: [{ seed, m, diffs }],
 * driven, ms } where `diffs` is every difference that month (all of them; the caller summarises).
 */
export async function shadowRun(E, rs, city, { seeds, months, held = true, log = () => {} }) {
  const rep = E.rsReplacer, rev = E.rsReviver;
  const tableText = JSON.stringify(city.parcels);
  const out = { months: [], driven: {}, ms: { ts: 0, rs: 0 } };
  for (const seed of seeds) {
    const fresh = () => ({ parcels: JSON.parse(tableText), bbls: [...city.bbls] });
    let t = fresh();
    // the opening state: handed in (the same text everywhere: a new game is TypeScript, on this JavaScript's Math), or made here
    let text = city.starts?.[seed] ?? JSON.stringify(E.firstListings(E.newGame(seed, t.parcels, 40_000_000, undefined, city.where), t.parcels, t.bbls), rep);
    for (let m = 1; m <= months; m++) {
      // the table as this state left it: the opening table and the state's own cuts
      const open = () => { const x = fresh(); const s = E.migrateSaveState(JSON.parse(text, rev)); E.restoreCuts(s, x.parcels, x.bbls); return { ...x, s }; };
      // TypeScript alone
      E.monthStepHook.on = null;
      const a = open();
      let t0 = performance.now();
      const ts = E.advanceMonth(a.s, a.parcels, a.bbls, city.adjacency);
      out.ms.ts += performance.now() - t0;
      const tsText = JSON.stringify(ts, rep);
      // the month with Rust holding the state wherever a step is ported
      const b = open();
      const drive = E.installRsDrive(rs, { parcels: () => b.parcels, bbls: () => b.bbls }, city.adjacency, { held });
      t0 = performance.now();
      let g;
      try { g = E.advanceMonth(b.s, b.parcels, b.bbls, city.adjacency); drive.release(g); }
      finally { drive.uninstall(); E.monthStepHook.on = null; }
      out.ms.rs += performance.now() - t0;
      for (const [k, n] of Object.entries(drive.driven)) out.driven[k] = (out.driven[k] ?? 0) + n;
      const diffs = [];
      diffAll(JSON.parse(tsText), JSON.parse(JSON.stringify(g, rep)), "$", diffs);
      const rsText = JSON.stringify(g, rep);
      out.months.push({ seed, m: ts.month, diffs, tsHash: fnv(tsText), rsHash: fnv(rsText) });
      log(`seed ${seed} month ${ts.month}: ${diffs.length} difference(s)`);
      text = rsText;
    }
  }
  return out;
}

/**
 * Which of V8's math functions this JavaScript computes otherwise than the engine's Rust (fmath.rs, node's V8): each
 * on `n` inputs over the ranges the engine feeds it and over every magnitude, with how many differ and by how much.
 */
export function mathProbe(rs, n = 200_000) {
  let seed = 0x9e3779b9;
  const u = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const logU = (lo, hi) => Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * u());
  const OPS = {
    exp: [(x) => Math.exp(x), () => (u() < 0.5 ? (u() - 0.5) * 40 : (u() - 0.5) * 1400)],
    log: [(x) => Math.log(x), () => (u() < 0.5 ? u() * 4 : logU(1e-300, 1e300))],
    log10: [(x) => Math.log10(x), () => logU(1e-300, 1e300)],
    log2: [(x) => Math.log2(x), () => logU(1e-300, 1e300)],
    log1p: [(x) => Math.log1p(x), () => (u() < 0.5 ? (u() - 0.5) * 1.9 : logU(1e-300, 1e300))],
    expm1: [(x) => Math.expm1(x), () => (u() - 0.5) * (u() < 0.5 ? 2 : 1400)],
    pow: [(x, y) => Math.pow(x, y), () => (u() < 0.5 ? 0.5 + u() * 2 : logU(1e-100, 1e100)), () => (u() < 0.5 ? (u() - 0.5) * 60 : (u() - 0.5) * 2)],
    sin: [(x) => Math.sin(x), () => (u() - 0.5) * (u() < 0.5 ? 20 : 1e6)],
    cos: [(x) => Math.cos(x), () => (u() - 0.5) * (u() < 0.5 ? 20 : 1e6)],
    atan: [(x) => Math.atan(x), () => (u() - 0.5) * (u() < 0.5 ? 10 : 1e8)],
    atan2: [(x, y) => Math.atan2(x, y), () => (u() - 0.5) * 100, () => (u() - 0.5) * 100],
    tanh: [(x) => Math.tanh(x), () => (u() - 0.5) * 40],
    cbrt: [(x) => Math.cbrt(x), () => (u() - 0.5) * 1e6],
    hypot: [(x, y) => Math.hypot(x, y), () => (u() - 0.5) * 1e6, () => (u() - 0.5) * 1e6],
  };
  const out = {};
  for (const [op, [f, ga, gb]] of Object.entries(OPS)) {
    const a = new Float64Array(n), b = new Float64Array(gb ? n : 0);
    for (let i = 0; i < n; i++) { a[i] = ga(); if (gb) b[i] = gb(); }
    const r = rs.math_batch(op, a, b);
    let diff = 0, maxU = 0, ex = null;
    for (let i = 0; i < n; i++) {
      const js = gb ? f(a[i], b[i]) : f(a[i]);
      const d = ulps(js, r[i]);
      if (d) { diff++; if (d > maxU) { maxU = d; ex = { a: a[i], ...(gb ? { b: b[i] } : {}), js, rs: r[i] }; } }
    }
    out[op] = { n, differ: diff, maxUlps: maxU, worst: ex };
  }
  return out;
}
