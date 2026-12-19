// THE GAME ON RUST, FOR NODE HARNESSES (TS_DELETE_MAP.md section 3: "a Node harness over the Rust build").
//
// A harness that used `const E = await import("./.engine.mjs")` (the TypeScript engine's bundle) can use
// `const E = await rsEngine(dir)` instead and keep calling `E.newGame`, `E.advanceQuarter`, `E.buyQuote`, ... by the
// same names with the same arguments. Every call is answered by the typed Rust build (built by
// `node tools/engine-rs.mjs --typed-state <dir>`), never by TypeScript, so it keeps working once src/engine/ is gone:
//
//   the month          month_run_held on the held state (the whole month in Rust, as the desktop app plays it)
//   a new game         iface_make("newGame") then firstListings
//   actions and reads  iface_call, with each function's signature from the interface switch's wrappers
//                      (src/iface/gen: `via(name, fn, spec)`), arguments crossing as src/iface/runtime.ts sends them
//   the town           parcels_load / adjacency_load; normalizeParcels through creation_json
//
// THE STATE CROSSES ONCE, as in the switch: Rust holds one state; a call on that same object does not cross, a call
// on another holds it first, and an action's after-state is held and handed back. A harness that edits a state in
// place after Rust holds it says so with `E.touched(g)` (the next call holds it again).
//
// RS_VERIFY=1 checks that promise: when a month or an action (and one read in 200) reuses the held state, the object
// is compared with a copy taken when Rust took it, and a difference fails naming its path (an edit in place that was
// not marked). Slow; run a port with it once, over a few months.
//
// A name with no Rust answer reads as undefined, as a name the bundle did not export, and is named once on stderr
// (`rs-engine: no Rust answer for <name>`).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The typed build to run: RS_TYPED=<dir> when given, else built into engine-rs/target/typed-node (git-ignored; cargo
 * rebuilds only what changed, so a second run takes seconds; a first one needs the Rust toolchain and ~5 min).
 */
export function typedDir() {
  if (process.env.RS_TYPED) return process.env.RS_TYPED;
  const dir = join(APP, "engine-rs", "target", "typed-node");
  execFileSync(process.execPath, [join(APP, "tools", "engine-rs.mjs"), "--typed-state", dir], { cwd: APP, stdio: ["ignore", process.stderr, "inherit"] });
  process.env.RS_TYPED = dir;   // child processes (a harness's seeds) reuse it
  return dir;
}

/** Every wrapped function's signature, read off the switch's generated wrappers (src/iface/gen). */
export function wrapperSpecs() {
  const out = {};
  const dir = join(APP, "src", "iface", "gen");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts")).sort()) {
    for (const m of readFileSync(join(dir, f), "utf8").matchAll(/via\("(\w+)",[^{\n]*?(\{.*\})\);?\s*$/gm)) out[m[1]] ??= JSON.parse(m[2]);
  }
  return out;
}
/**
 * Arms Rust answers that the page does not call through the switch, so they have no generated wrapper. Each is the
 * TypeScript function's signature, in the switch's terms (the Rust arm's file in the comment).
 */
const EXTRA = {
  // actions/purchase.rs run: executePurchase(s, parcels, bbl, price, product, offMarket, lev?, opts?)
  executePurchase: { ret: "act", args: ["state", "parcels", "bbl", "json", "json", "json", "json", "json"] },
  // arms whose wrappers left src/iface/gen when the page stopped calling them (#1616, #1618: a new game is dealt
  // natively), with the signatures their wrappers had
  newGame: { ret: "state", args: ["json", "parcels", "json", "json", "json"] },
  firstListings: { ret: "state", args: ["state", "parcels", "json"] },
  assignTenantFloors: { ret: "read", args: ["rec", "json"], undef: true },
  isIronman: { ret: "read", args: ["state"] },
  recastPayment: { ret: "read", args: ["json", "json"] },
  siteGeometry: { ret: "read", args: ["json", "json", "json", "bbl"] },
  // actions/settings.rs: market.ts addStock(econ, use, sf), which edits the econ it is handed (a shock's feet)
  addStock: { ret: "inplace", args: ["econslot", "json", "json"] },
};
/** One-line helpers with no game state (TS_RETIRE_PLAN.md: they move with the types), as the engine writes them. */
const PURE = {
  // absorption.ts staleDiscount: a floor dark for years lets below last year's ask
  staleDiscount: (darkMs) => { const yrs = (darkMs ?? 0) / 12; return yrs < 1 ? 1 : 1 - 0.25 * (1 - Math.pow(0.5, (yrs - 1) / 2)); },
  // value.ts zoneUseBar: no zoning, so no programme is barred
  zoneUseBar: () => null,
};

/**
 * The engine's plain constants that live in src/shared (numbers and strings written as literals: START_YEAR,
 * STAB_LTV, ...), read off the source so a harness's `E.START_YEAR` keeps its value with no engine loaded.
 */
export function sharedConstants() {
  const out = {};
  const dir = join(APP, "src", "shared");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts")).sort()) {
    for (const m of readFileSync(join(dir, f), "utf8").matchAll(/^export const ([A-Z][A-Z0-9_]*)(?::\s*[\w ]+)?\s*=\s*(-?[\d_.]+(?:e-?\d+)?|"[^"\\]*")\s*;/gm)) {
      out[m[1]] ??= m[2].startsWith('"') ? JSON.parse(m[2]) : Number(m[2].replaceAll("_", ""));
    }
  }
  return out;
}

// typed columns cross as base64 with their kind (engine/rsDrive.ts rsReplacer), NaN and the infinities as marked
// strings (engine-rs actions/mod.rs jn; iface/runtime.ts reviver)
export const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") } : v;
const NONFINITE = { "\u0000NaN": NaN, "\u0000Infinity": Infinity, "\u0000-Infinity": -Infinity };
export const reviver = (_k, v) => {
  if (typeof v === "string") return v.charCodeAt(0) === 0 && v in NONFINITE ? NONFINITE[v] : v;
  if (!v || typeof v !== "object" || typeof v.__ta !== "string" || typeof v.b64 !== "string") return v;
  const b = Buffer.from(v.b64, "base64");
  const u8 = new Uint8Array(b.length); u8.set(b);
  return new globalThis[v.__ta](u8.buffer);
};
/**
 * A STATE BACK FROM RUST IS A SAVE READ BACK (iface/runtime.ts landed, acquire.ts migrateNegs): JSON writes Infinity
 * as null, so an approached owner's open-ended clock comes back null and is made whole; the firms' cold-holder memo
 * is not state.
 */
function landed(s) {
  for (const n of Object.values(s.negs ?? {})) if ((n.T === null || n.T === undefined) && n.clock === "owner") n.T = Infinity;
  for (const r of s.rivals ?? []) delete r.coldHolders;
  return s;
}
/** The first path where two values differ (typed columns compared element by element), or null. */
function firstDiff(a, b, path = "") {
  if (Object.is(a, b) || (typeof a === "number" && typeof b === "number" && a === b)) return null;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return path || "(root)";
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b) || a.length !== b.length) return path;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return `${path}[${i}]`;
    return null;
  }
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  if (ka.length !== kb.length) return `${path} (keys ${ka.length} against ${kb.length})`;
  for (const k of ka) { const d = firstDiff(a[k], b[k], `${path}.${k}`); if (d) return d; }
  return null;
}
const VERIFY = process.env.RS_VERIFY === "1";
const fail = (what, got) => { throw new Error(`rs-engine: ${what}: ${String(got).slice(0, 300)}`); };

/**
 * The game on Rust. `dir`: the typed build (node tools/engine-rs.mjs --typed-state <dir>; typedDir() by default). `copy`: load a private
 * copy of it (each instance has its own memory, so two engines in one process do not share a held state).
 */
export async function rsEngine(dir = typedDir(), { copy = false } = {}) {
  let at = dir;
  if (copy) { at = mkdtempSync(join(tmpdir(), "rs-engine-")); cpSync(dir, at, { recursive: true }); }
  const rs = createRequire(import.meta.url)(join(at, "engine_rs.js"));
  const specs = { ...EXTRA, ...wrapperSpecs() };
  const consts = sharedConstants();
  let town = null;        // { parcels, adjacency }
  let heldObj = null;     // the JS object whose copy Rust holds
  let lastSeen = null;    // the last state a call was handed or answered with (a call handed only a record reads it)
  const stats = { calls: 0, crossings: 0, months: 0 };

  const loadTown = (parcels, adjacency) => {
    if (town && !town.dirty && town.parcels === parcels && town.adjacency === (adjacency ?? null)) return;
    const p = rs.parcels_load(JSON.stringify(parcels));
    if (String(p).startsWith("error")) fail("parcels_load", p);
    const a = rs.adjacency_load(JSON.stringify(adjacency ?? null));
    if (String(a).startsWith("error")) fail("adjacency_load", a);
    town = { parcels, adjacency: adjacency ?? null };
    heldObj = null;
  };
  let snap = null;   // RS_VERIFY: the held state as Rust took it
  let reads = 0;
  const hold = (s, read = false) => {
    if (s === heldObj) {
      // every month and action is checked; a read one time in 200 (a check costs a walk of the whole state, and a
      // harness reading every lot every month asks thousands of reads a month)
      if (VERIFY && (!read || ++reads % 200 === 0)) { const d = firstDiff(s, snap); if (d) fail("RS_VERIFY", `the state was edited in place after Rust held it (first at ${d}): call E.touched(g) after the edit`); }
      return;
    }
    const r = rs.state_hold(JSON.stringify(s, replacer));
    if (r) fail("state_hold", r);
    heldObj = s; lastSeen = s; stats.crossings++;
    if (VERIFY) snap = structuredClone(s);
  };
  const adopt = (text) => {
    const s = landed(JSON.parse(text, reviver)); heldObj = s; lastSeen = s;
    if (VERIFY) snap = structuredClone(s);
    return s;
  };

  /** The arguments as Rust's arm takes them (iface/runtime.ts rustArgs), the state and town checked, not sent. */
  function argsFor(name, spec, a) {
    const out = [];
    let s = null, lastRef = null;
    const UNDEF = Symbol("undefined");
    for (let i = 0; i < spec.args.length; i++) {
      const v = a[i], kind = spec.args[i];
      switch (kind) {
        case "state": s = v; break;
        case "parcels":
          if (v && town?.dirty) loadTown(v, town.adjacency);   // edited in place since it was loaded (E.touched)
          if (v && town && v !== town.parcels) fail(name, "called on another town than the one loaded");
          break;
        case "adj": break;
        case "econ": break;
        case "econslot": out.push(null); lastRef = null; break;
        case "lender": out.push(v?.name ?? null); lastRef = null; break;
        case "deskpx": {
          const px = s?.econ?.deskPx ?? {};
          const k = Object.keys(px).find((x) => px[x] === v);
          if (k === undefined) fail(name, "a desk's prices not the state's");
          out.push(k); lastRef = null; break;
        }
        case "holding": case "rec": {
          if (v == null) { out.push(null); lastRef = null; break; }
          if (lastRef !== v.bbl) out.push(v.bbl);
          lastRef = v.bbl; break;
        }
        case "tenant": {
          let where = null;
          for (const [b, h] of Object.entries(s?.holdings ?? {})) { const k = h.tenants.indexOf(v); if (k >= 0) { where = [b, k]; break; } }
          if (!where) fail(name, "a tenant not the state's");
          out.push(where[0], where[1]); lastRef = null; break;
        }
        case "bbl": if (v !== lastRef) out.push(v ?? null); lastRef = typeof v === "string" ? v : null; break;
        case "unsent": if (v != null) fail(name, "an argument Rust does not take"); break;
        case "derived": case "you": break;
        case "rival": out.push(v?.id ?? null); lastRef = null; break;
        case "listing": out.push(v == null ? null : v.bbl); lastRef = null; break;
        case "flag": out.push(v != null); lastRef = null; break;
        default:
          if (kind.startsWith("part:")) {
            if (v == null) { out.push(null); lastRef = null; break; }
            const part = {};
            for (const path of kind.slice(5).split(",")) {
              const keys = path.split(".");
              let from = v, to = part;
              for (const [j, k] of keys.entries()) {
                from = from?.[k];
                if (j === keys.length - 1 || from == null) { to[k] ??= from ?? null; break; }
                to = (to[k] ??= {});
              }
            }
            out.push(part); lastRef = null; break;
          }
          if (kind.startsWith("field:")) { out.push(v == null ? null : v[kind.slice(6)] ?? null); lastRef = null; break; }
          if (kind.startsWith("index:")) {
            const k = (s?.[kind.slice(6)] ?? []).indexOf(v);
            if (k < 0) fail(name, `a row not in the state's ${kind.slice(6)}`);
            out.push(k); lastRef = null; break;
          }
          out.push(v === undefined ? UNDEF : v); lastRef = null;
      }
    }
    while (out.length && out[out.length - 1] === UNDEF) out.pop();
    return { s, args: out.map((x) => (x === UNDEF ? null : x)) };
  }

  /** One wrapped call, answered by Rust, returned as TypeScript returns it. */
  function call(name, spec, a, cur) {
    stats.calls++;
    if (!town) fail(name, "no town loaded (E.loadTown(parcels, adjacency), or E.newGame)");
    if (spec.ret === "state" && !spec.args.includes("state")) {
      const { args } = argsFor(name, spec, a);
      const got = rs.iface_make(name, JSON.stringify(args, replacer));
      if (got.startsWith("error: ")) fail(name, got);
      return adopt(got.slice(got.indexOf("\u0001") + 1));
    }
    const { s: given, args } = argsFor(name, spec, a);
    // AN EDIT IN PLACE (addStock): TypeScript changes the econ it is handed and returns nothing. Rust's arm changes the
    // held state; its econ is written back into the caller's, and the caller's state is the one held again
    if (spec.ret === "inplace") {
      // the state whose econ it is: the one named by E.use (for a state no call has seen yet, a copy), else the last one
      const s = [current, lastSeen].find((x) => x && x.econ === a[0]);
      if (!s) fail(name, "an econ of no state the engine has seen (call E.use(s) with its state first)");
      if (s === current) current = null;
      hold(s);
      const got = rs.iface_call(name, JSON.stringify(args, replacer), false);
      if (got.startsWith("error: ")) fail(name, got);
      const after = got.split("\u0001")[2];
      if (after) {
        const n = landed(JSON.parse(after, reviver));
        for (const k of Object.keys(s.econ)) if (!(k in n.econ)) delete s.econ[k];
        Object.assign(s.econ, n.econ);
        heldObj = s; lastSeen = s;
        if (VERIFY) snap = structuredClone(s);
      }
      return undefined;
    }
    const s = given ?? cur();
    if (!s) fail(name, "no state (pass one, or call E.use(g) first)");
    hold(s, spec.ret === "read");
    const got = rs.iface_call(name, JSON.stringify(args, replacer), spec.ret === "read");
    if (got.startsWith("error: ")) fail(name, got.startsWith("error: no action") ? "no Rust answer" : got);
    const [head, ret, after] = got.split("\u0001");
    const h = JSON.parse(head);
    const r = JSON.parse(ret, reviver);
    if (spec.ret === "read") {
      if (r?.state && typeof r.state === "object" && "econ" in r.state) landed(r.state);
      if (spec.inf && r && typeof r === "object") for (const k of spec.inf) if (r[k] === null) r[k] = Infinity;
      if (spec.post === "ownerIndex" && r) {
        const byId = new Map((s.rivals ?? []).map((x) => [x.id, x]));
        return { books: new Map(r.books), rivals: new Map(r.rivals.map((id) => [id, byId.get(id)])) };
      }
      if (spec.post === "portfolioQuote" && r) {
        const one = { ...spec, post: undefined, args: [...spec.args, "json"] };
        r.capAtAsk = (k) => call(name, one, [...a, k], cur).capAtAsk;
      }
      return r === null && spec.undef ? undefined : r;
    }
    const next = after ? adopt(after) : s;
    if (spec.ret === "state") return next;
    return { s: next, ...h, ...(r && typeof r === "object" ? r : {}) };
  }

  let current = null;
  const cur = () => current ?? lastSeen;
  const E = {
    /** the Rust module itself, and what crossed */
    rs, stats,
    /** the town Rust answers on (a new game loads it too) */
    loadTown,
    /** the state a call handed only a piece of it (a record, a holding) is answered on; by default the last one seen */
    use: (g) => { current = g; },
    /** a state edited in place after Rust held it: the next call holds it again; `town`: the parcel table was edited
     *  in place too, and is loaded again */
    touched: (g, { town: t = false } = {}) => { if (g === heldObj) heldObj = null; if (t && town) town.dirty = true; },
    /** mix.ts normalizeParcels: each "mixed" lot given its derived mix, in place (creation/load.rs) */
    normalizeParcels(parcels) {
      const got = rs.creation_json("normalizeParcels", JSON.stringify([JSON.stringify(parcels)]), "null");
      if (got.startsWith("error: ")) fail("normalizeParcels", got);
      const fixed = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1)));
      for (const k of Object.keys(fixed)) parcels[k] = fixed[k];
      return parcels;
    },
    /** sim.ts newGame(seed, parcels, money?, setup?, where?): the opening state, held */
    newGame(seed, parcels, money, setup, where) {
      loadTown(parcels, town?.parcels === parcels ? town.adjacency : null);
      return call("newGame", specs.newGame, [seed, parcels, money, setup, where], cur);
    },
    /**
     * sim.ts advanceMonth (advanceQuarter): the whole month in Rust on the held state, from a Month click's prologue
     * (runner.rs MONTH; nativeMonth.ts plays the desktop's month the same way). A lot split this month goes into
     * `parcels` and `bbls` as the page's table takes it (lotsplit.ts adoptCuts).
     */
    advanceMonth(g, parcels, bbls, adjacency = null) {
      if (g.gameOver) return g;
      if (parcels) loadTown(parcels, adjacency);
      const cuts = g.cutOrder?.length ?? 0;
      hold(g);
      const r = rs.month_run_held(JSON.stringify({ prologue: true }), 0);
      if (r.startsWith("error")) fail("month_run_held", r);
      if (JSON.parse(r).at !== null) fail("month", `the runner stops at entry ${JSON.parse(r).at}: a TypeScript stretch`);
      const text = rs.state_held();
      if (text.startsWith("error")) fail("state_held", text);
      stats.months++;
      const s = adopt(text);
      if ((s.cutOrder?.length ?? 0) !== cuts && parcels) adoptCuts(parcels, bbls);
      if (current === g) current = s;
      return s;
    },
    /** Round-trip the exact native payload. Parsing through JS first changes
     * decimal tokens in untyped fields and invalidates byte-level comparisons. */
    checkpoint(s) { hold(s); return rs.state_held(); },
    restoreCheckpoint(text) {
      const err = rs.state_hold(text);
      if (err) fail("restoreCheckpoint", err);
      return adopt(rs.state_held());
    },
    /** the held state's text (a save writes it) */
    heldText: () => rs.state_held(),
  };
  E.advanceQuarter = E.advanceMonth;
  /** the table Rust holds after a cut, into the harness's own (new lots added, changed records replaced) */
  function adoptCuts(parcels, bbls) {
    const got = rs.creation_json("parcelsDump", "[]", "null");
    if (got.startsWith("error: ")) fail("parcelsDump", got);
    const table = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1)));
    for (const [b, r] of Object.entries(table)) {
      if (!parcels[b]) { parcels[b] = r; bbls?.push(b); }
      else if (JSON.stringify(parcels[b]) !== JSON.stringify(r)) parcels[b] = r;
    }
  }
  const warned = new Set();
  return new Proxy(E, {
    get(t, k) {
      if (k in t || typeof k !== "string" || k === "then") return t[k];   // not a thenable: `await rsEngine()` resolves to it
      if (PURE[k]) return PURE[k];
      if (k in consts) return consts[k];
      const spec = specs[k];
      // NO ANSWER IS UNDEFINED, as a name the TypeScript bundle did not export was (a test that checks a function is
      // gone, `E.applyEra === undefined`, still can), and it is said once on stderr, so a NaN or "is not a function"
      // downstream has its cause printed beside it
      if (!spec) {
        if (!warned.has(k)) { warned.add(k); console.error(`rs-engine: no Rust answer for ${k} (no wrapper in src/iface/gen, none in rs-engine.mjs EXTRA, no constant in src/shared): undefined`); }
        return undefined;
      }
      const fn = (...a) => call(k, spec, a, cur);
      t[k] = fn;
      return fn;
    },
  });
}

/**
 * THE ENGINE A STANDING HARNESS RUNS ON: the game on Rust (the TypeScript engine is deleted, TS_RETIRE_PLAN.md step
 * 5). Kept as the one entry the harnesses import, so a harness reads `const E = await harnessEngine()`.
 */
export async function harnessEngine() {
  return rsEngine();
}
