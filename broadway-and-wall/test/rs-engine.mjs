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
// A function with no Rust answer throws `rs-engine: no Rust answer for <name>` (never a silent TypeScript fallback).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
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
  // actions/dev.rs; the page clears the building in the same press (clearAndDemolish, clearAndConvert)
  demolish: { ret: "act", args: ["state", "parcels", "bbl"] },
  startAdaptiveReuse: { ret: "act", args: ["state", "parcels", "bbl", "json", "json"] },
  // actions/standing.rs; the year's review printed it until the year's end card (test/standing.mjs, tools/late/rich.mjs)
  positiveLeverage: { ret: "read", args: ["state", "parcels"] },
  occupancy: { ret: "read", args: ["rec", "econ"] },
  useOccupancy: { ret: "read", args: ["rec","econ","json","json"] },
  // actions/purchase.rs run: executePurchase(s, parcels, bbl, price, product, offMarket, lev?, opts?)
  executePurchase: { ret: "act", args: ["state", "parcels", "bbl", "json", "json", "json", "json", "json"] },
  // actions/debtreads.rs; the page reads only the next test month (src/shared/debt.ts; test/covenant-t12.mjs)
  covenantTestMonth: { ret: "read", args: ["json"] },
  // the asking rent's steps, which the page works out itself (src/shared/value.ts; test/ask-steps.mjs)
  stanceOf: { ret: "read", args: ["holding", "json"] },
  askPctOfStance: { ret: "read", args: ["json"] },
  askStanceOfPct: { ret: "read", args: ["json"] },
  // arms whose wrappers left src/iface/gen when the page stopped calling them (#1616, #1618: a new game is dealt
  // natively), with the signatures their wrappers had
  newGame: { ret: "state", args: ["json", "parcels", "json", "json", "json"] },
  firstListings: { ret: "state", args: ["state", "parcels", "json"] },
  assignTenantFloors: { ret: "read", args: ["rec", "json"], undef: true },
  isIronman: { ret: "read", args: ["state"] },
  competitorOpeningTable: { ret: "read", args: ["json", "json", "json"] },   // actions/opening.rs, asked by the new game page
  prepayPenalty: { ret: "read", args: ["json", "json", "part:indexRate,shortIndex"] },   // (paydownDue is what the page asks)
  termsLine: { ret: "read", args: ["json"] },   // actions/standing.rs (the page words the terms itself)
  recastPayment: { ret: "read", args: ["json", "json"] },
  siteGeometry: { ret: "read", args: ["json", "json", "json", "bbl"] },
  // actions/queries.rs, leasereads.rs, study.rs: no wrapper left since the page stopped asking
  loiSigningCost: { ret: "read", args: ["json", "json"] },
  loiSigningCash: { ret: "read", args: ["json", "json"] },   // (the page asks loiSigningBill since #2133)
  exclusiveGainM: { ret: "read", args: ["json", "json"] },
  studyMissing: { ret: "read", args: ["json", "json"] },
  // actions/debtreads.rs: the pages read a lender's rate and loan to value from sheetTerms
  advanceFactor: { ret: "read", args: ["state", "json"] },
  // actions/portfolio.rs run: listStreetPortfolio(s, parcels, bbls, askOverride?)
  listStreetPortfolio: { ret: "act", args: ["state", "parcels", "json", "json"] },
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

/** The numbers the engine keeps for itself: `const NAME: f64 = 12.0;` anywhere in engine-rs/src. Two modules that
 * give one name two values leave it unanswered (the test must say which it means, through test/qa/). */
export function rustConstants() {
  const out = {}, twice = new Set();
  const walk = (dir) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.isDirectory()) walk(join(dir, f.name));
      else if (f.name.endsWith(".rs")) for (const m of readFileSync(join(dir, f.name), "utf8").matchAll(/^\s*(?:pub(?:\([a-z]+\))? )?const ([A-Z][A-Z0-9_]*): (?:f64|usize|i64|i32|u32|u64) = (-?[\d_.]+(?:e-?\d+)?)\s*;/gm)) {
        const v = Number(m[2].replaceAll("_", ""));
        if (m[1] in out && out[m[1]] !== v) twice.add(m[1]);
        out[m[1]] = v;
      }
    }
  };
  walk(join(APP, "engine-rs", "src"));
  for (const k of twice) delete out[k];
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
/** JSON.parse with the reviver only when the text holds something to revive: a reviver visits every value, and that was most of a call's time. */
export const parsed = (text) => text.includes("\\u0000") || text.includes('"__ta"') ? JSON.parse(text, reviver) : JSON.parse(text);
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
const fail = (what, got) => { throw new Error(`rs-engine: ${what}: ${String(got).slice(0, 300)}`); };

/**
 * The game on Rust. `dir`: the typed build (node tools/engine-rs.mjs --typed-state <dir>; typedDir() by default). `copy`: load a private
 * copy of it (each instance has its own memory, so two engines in one process do not share a held state). `rehold`:
 * hand Rust the state again before every call, for a harness that edits its state by hand (test/fixture-engine.mjs);
 * `E.reading(g, fn)` skips that for a run of reads, and fails if the state changed under them.
 */
export async function rsEngine(dir = typedDir(), { copy = false, rehold = false } = {}) {
  let at = dir;
  if (copy) { at = mkdtempSync(join(tmpdir(), "rs-engine-")); cpSync(dir, at, { recursive: true }); }
  const rs = createRequire(import.meta.url)(join(at, "engine_rs.js"));
  if (copy) rmSync(at, { recursive: true, force: true });   // it is in memory now
  const specs = { ...EXTRA, ...wrapperSpecs() };
  const consts = { ...rustConstants(), ...sharedConstants() };
  let town = null;        // { parcels, adjacency }
  let heldObj = null;     // the JS object whose copy Rust holds
  let lastSeen = null;    // the last state a call was handed or answered with (a call handed only a record reads it)
  const stats = { calls: 0, crossings: 0, months: 0 };

  // no adjacency named: the one loaded with this table
  const loadTown = (parcels, adjacency = town?.parcels === parcels ? town.adjacency : null) => {
    if (town && town.parcels === parcels && town.adjacency === (adjacency ?? null)) return;
    const p = rs.parcels_load(JSON.stringify(parcels));
    if (String(p).startsWith("error")) fail("parcels_load", p);
    const a = rs.adjacency_load(JSON.stringify(adjacency ?? null));
    if (String(a).startsWith("error")) fail("adjacency_load", a);
    town = { parcels, adjacency: adjacency ?? null };
    sent = rehold ? new Map(Object.entries(parcels).map(([b, r]) => [b, JSON.stringify(r)])) : null;
    heldObj = null;
  };
  // a harness that edits its town by hand (parcels[bbl].bldgArea = ...): the table goes to Rust again before a call
  // that names an edited lot, and before a month
  let sent = null;
  const answered = new WeakSet();   // the records Rust handed out
  const lotMoved = (b) => { const r = town.parcels[b]; return !!r && sent.get(b) !== JSON.stringify(r); };
  const townMoved = (b) => { if (rehold && town && (b ? lotMoved(b) : Object.keys(town.parcels).some(lotMoved))) { const t = town; town = null; loadTown(t.parcels, t.adjacency); } };
  let steady = null;      // the state a run of reads has promised not to edit
  const hold = (s) => {
    if (s === heldObj && (!rehold || s === steady)) return;
    const r = rs.state_hold(JSON.stringify(s, replacer));
    if (r) fail("state_hold", r);
    heldObj = s; lastSeen = s; stats.crossings++;
  };
  const adopt = (text) => { const s = landed(parsed(text)); heldObj = s; lastSeen = s; return s; };

  // ROWS THAT CROSS BY NAME. Rust is sent a firm's id or a lot's number and reads its own copy, so a test that hands
  // over an edited copy (`{ ...firm, cash: 0 }`, another month's economy) would be answered on the unedited one in
  // silence. Such a row is put in the state for that one read; an action refuses it.
  const ROWS = {
    econ: [(s) => s.econ, (s, v) => { s.econ = v; }],
    rival: [(s, v) => (s.rivals ?? []).find((x) => x.id === v.id), (s, v, own) => { s.rivals[s.rivals.indexOf(own)] = v; }],
    lender: [(s, v) => (s.lenders ?? []).find((x) => x.name === v.name), (s, v, own) => { s.lenders[s.lenders.indexOf(own)] = v; }],
    listing: [(s, v) => (s.listings ?? []).find((x) => x.bbl === v.bbl), (s, v, own) => { s.listings[s.listings.indexOf(own)] = v; }],
    holding: [(s, v) => s.holdings?.[v.bbl]],
  };
  function editedRows(name, spec, a, s) {
    const out = [];
    for (let i = 0; i < spec.args.length; i++) {
      const kind = spec.args[i], v = a[i];
      if (rehold && (kind === "rec" || kind === "bbl") && v != null) {
        const bbl = typeof v === "string" ? v : v.bbl;
        townMoved(bbl);
        if (kind === "rec" && v !== town.parcels[bbl] && !answered.has(v) && ![town.parcels[bbl], call("resolveRec", specs.resolveRec, [town.parcels, s, bbl], cur)].some((r) => JSON.stringify(r) === JSON.stringify(v)))
          fail(name, "handed an edited copy of a lot's record; edit parcels[bbl] itself (or the holding), Rust reads its own");
      }
      if (!ROWS[kind] || v == null || typeof v !== "object") continue;
      const [find, put] = ROWS[kind], own = find(s, v);
      if (own === v || (own !== undefined && JSON.stringify(own, replacer) === JSON.stringify(v, replacer))) continue;
      if (spec.ret !== "read") fail(name, `handed an edited copy of a ${kind}; put it in the state first`);
      if (kind === "holding") out.push([() => { s.holdings[v.bbl] = v; }, () => { if (own === undefined) delete s.holdings[v.bbl]; else s.holdings[v.bbl] = own; }]);
      else if (own === undefined) fail(name, `a ${kind} the state does not hold`);
      else out.push([() => put(s, v, own), () => put(s, own, v)]);
    }
    return out;
  }

  /** The arguments as Rust's arm takes them (iface/runtime.ts rustArgs), the state and town checked, not sent. */
  function argsFor(name, spec, a) {
    const out = [];
    let s = null, lastRef = null;
    const UNDEF = Symbol("undefined");
    for (let i = 0; i < spec.args.length; i++) {
      const v = a[i], kind = spec.args[i];
      switch (kind) {
        case "state": s = v; break;
        case "parcels": if (v && town && v !== town.parcels) fail(name, "called on another town than the one loaded"); break;
        case "adj": break;
        case "econ": break;
        case "econslot": out.push(null); lastRef = null; break;
        case "lender": out.push(v?.name ?? null); lastRef = null; break;
        case "deskpx": {
          const px = (s ?? cur())?.econ?.deskPx ?? {};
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
          for (const [b, h] of Object.entries((s ?? cur())?.holdings ?? {})) { const k = h.tenants.indexOf(v); if (k >= 0) { where = [b, k]; break; } }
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
            const k = ((s ?? cur())?.[kind.slice(6)] ?? []).indexOf(v);
            if (k < 0) fail(name, `a row not in the state's ${kind.slice(6)}`);
            out.push(k); lastRef = null; break;
          }
          // JSON writes a number that is not one as null, which an action reads as left out (actions/mod.rs given): it crosses as its mark
          out.push(v === undefined ? UNDEF : typeof v === "number" && !Number.isFinite(v) ? `\u0000${v}` : v); lastRef = null;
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
    const s = given ?? cur();
    if (!s) fail(name, "no state (pass one, or call E.use(g) first)");
    const edited = editedRows(name, spec, a, s);
    for (const [put] of edited) put();
    if (edited.length) heldObj = null;
    let got;
    try { hold(s); got = rs.iface_call(name, JSON.stringify(args, replacer), spec.ret === "read"); }
    finally { if (edited.length) { for (const [, back] of edited.reverse()) back(); heldObj = null; } }
    if (got.startsWith("error: ")) fail(name, got.startsWith("error: no action") ? "no Rust answer" : got);
    const [head, ret, after] = got.split("\u0001");
    const h = JSON.parse(head);
    const r = parsed(ret);
    if (spec.ret === "read") {
      if (r?.state && typeof r.state === "object" && "econ" in r.state) landed(r.state);
      if (rehold) for (const x of Array.isArray(r) ? r : [r]) if (x && typeof x === "object" && "lotArea" in x) answered.add(x);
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
    reloadTown(parcels,adjacency){ town=null; loadTown(parcels,adjacency); },
    /** the state a call handed only a piece of it (a record, a holding) is answered on; by default the last one seen */
    use: (g) => { current = g; },
    /** a state edited in place after Rust held it: the next call holds it again */
    touched: (g) => { if (g === heldObj && g !== steady) heldObj = null; },
    /** hand Rust this state (nothing to do if it already holds it) */
    hold: (g) => { hold(g); },
    /** a run of reads on one state, held once (see `rehold`); an edit inside it is an error, not a stale answer */
    reading(g, fn) {
      if (steady) return fn();
      hold(g);
      const before = JSON.stringify(g, replacer);
      steady = g;
      try { return fn(); } finally {
        steady = null;
        if (JSON.stringify(g, replacer) !== before) throw new Error("rs-engine: the state was edited inside E.reading");
      }
    },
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
      loadTown(parcels);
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
      townMoved();
      const cuts = g.cutOrder?.length ?? 0;
      hold(g);
      const r = rs.month_run_held(JSON.stringify({ prologue: true }), 0);
      if (r.startsWith("error")) fail("month_run_held", r);
      if (JSON.parse(r).at !== null) fail("month", `the runner stops at entry ${JSON.parse(r).at}: a TypeScript stretch`);
      const text = rs.state_held();
      if (text.startsWith("error")) fail("state_held", text);
      stats.months++;
      const s = adopt(text);
      if (s.month !== g.month + 1) fail("month", `seed ${g.seed} M${g.month} -> ${s.month}`);
      if ((s.cutOrder?.length ?? 0) !== cuts && parcels) adoptCuts(parcels, bbls);
      if (current === g) current = s;
      return s;
    },
    /** `read()` on the month after `g` as it stood when the entry `until` was about to run. The next call holds its own state again. */
    midMonth(g, until, read) {
      hold(g);
      try {
        const r = rs.month_run_held(JSON.stringify({ prologue: true, until }), 0);
        if (r.startsWith("error")) fail("month_run_held", r);
        if (JSON.parse(r).at === null) fail("month", `it never came to ${until}`);
        return read();
      } finally { heldObj = null; }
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
  E.adoptCuts = adoptCuts;
  /** the table Rust holds after a cut, into the harness's own (new lots added, changed records replaced) */
  function adoptCuts(parcels, bbls) {
    const got = rs.creation_json("parcelsDump", "[]", "null");
    if (got.startsWith("error: ")) fail("parcelsDump", got);
    const table = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1)));
    for (const [b, r] of Object.entries(table)) {
      if (!parcels[b]) { parcels[b] = r; bbls?.push(b); }
      else if (JSON.stringify(parcels[b]) !== JSON.stringify(r)) parcels[b] = r;
      sent?.set(b, JSON.stringify(parcels[b]));
    }
  }
  // (an action is made the first time `out` is asked for it: E alone has none)
  const out = new Proxy(E, {
    get(t, k) {
      if (k in t || typeof k !== "string" || k === "then") return t[k];   // not a thenable: `await rsEngine()` resolves to it
      if (PURE[k]) return PURE[k];
      if (k in consts) return consts[k];
      const spec = specs[k];
      const none = "no Rust answer (no wrapper in src/iface/gen, none in rs-engine.mjs EXTRA, no constant in src/shared or engine-rs/src)";
      // a constant's name fails as it is read (a function standing in for a number would make a NaN in silence)
      if (!spec && /^[A-Z][A-Z0-9_]*$/.test(k)) fail(k, none);
      if (!spec) return () => fail(k, none);
      const fn = (...a) => call(k, spec, a, cur);
      t[k] = fn;
      return fn;
    },
  });
  return out;
}

/**
 * THE ENGINE A STANDING HARNESS RUNS ON: the game on Rust (the TypeScript engine is deleted, TS_RETIRE_PLAN.md step
 * 5). Kept as the one entry the harnesses import, so a harness reads `const E = await harnessEngine()`.
 */
export async function harnessEngine() {
  return rsEngine();
}
