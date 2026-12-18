// A NEW GAME IN RUST, PROVED BY REPLAY (RUST_PORT_PLAN.md group (c), creation and load).
//
// sim.ts newGame runs as a chain of named steps (newGameStepHook). With the hook on, each step that has a Rust
// port (engine-rs creation/, creation_json) is replayed: the state TypeScript handed the step, read back from its
// own JSON, is handed to Rust, and every value of the two states after it must be the same (the comparer is
// rs-step's: Object.is on numbers, object keys as sets). The pure pieces newGame calls (normalizeSetup,
// generateFirmName, shortFirmName, stockFromParcels) are compared answer for answer.
//
// The games opened: each seed on each city size, under every setup the start page can send (none, the default,
// sandbox, an inheritance, each option flipped, a firm name, the clocks), and one with no parcel table.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-newgame.mjs --typed <dir> [--seeds 550991,12007] [--sizes hamlet,city] [--setups default,sandbox,...]
//
// Every ported step must have moved a state, or the replay proves nothing about it (the run fails naming it).
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { makeCity, PROCEDURAL, REFERENCE_SEED } = await import("../src/citygen/index.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-newgame: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
const SIZES = arg("--sizes", "hamlet,town,city,metro,giant").split(",");

/** The setups the start page can send, by name (undefined: no setup asked for). */
const SETUPS = {
  none: undefined,
  default: E.DEFAULT_SETUP,
  sandbox: { sandbox: true },
  inherit2: { inherit: 2, home: "core" },
  inherit4: { inherit: 4, home: "edge", field: "prefunds" },
  prefunds: { field: "prefunds" },
  named: { firmName: "  Hollis Ward Capital Partners  " },
  clocks: { clock: "everything", brokerStops: "never" },
  offOptions: { poolEntry: false, rivalReputation: false, rivalDealTerms: false },
  rivalCapital: { rivalCapital: "vhigh", ironman: true, home: "middle" },
  odd: { field: "nope", inherit: 5, home: 3, firmName: "   ", sandbox: "yes", ironman: 1, rivalCapital: "medium", era: "1970s", credit: "tight" },
};
const SETUP_NAMES = (arg("--setups", Object.keys(SETUPS).join(","))).split(",");

const noNegZero = (_k, v) => (Object.is(v, -0) ? 0 : v);
function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
/** Every difference between two values, keys compared as sets; at most `max` listed (rs-step's comparer). */
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 120)} vs ${JSON.stringify(b)?.slice(0, 120)}`); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) {
      out.push(`${path}: length ${a.length} vs ${b.length}`);
      // a list of deeds (the tape, a book): which deeds each side has that the other does not
      const ids = (xs) => xs.map((x) => (x && typeof x === "object" ? x.bbl : x)).filter((x) => typeof x === "string");
      const ia = ids(a), ib = ids(b);
      if (ia.length || ib.length) out.push(`${path}: only in TypeScript ${ia.filter((x) => !ib.includes(x)).slice(0, 8).join(",") || "-"}; only in Rust ${ib.filter((x) => !ia.includes(x)).slice(0, 8).join(",") || "-"}`);
      return;
    }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

/**
 * Where Rust holds an object's keys sorted and TypeScript does not: a map built through serde_json's Map (which
 * sorts) instead of in the engine's order, which a later step would walk in the wrong order. (A struct's fields are
 * written in their declared order, so any other difference in order says nothing.)
 */
function order(a, b, path, out, max = 6) {
  if (out.length >= max || !a || !b || typeof a !== "object" || typeof b !== "object") return;
  if (Array.isArray(a)) { if (Array.isArray(b)) for (let i = 0; i < Math.min(a.length, b.length); i++) order(a[i], b[i], `${path}[${i}]`, out, max); return; }
  const ka = Object.keys(a).filter((k) => k in b), kb = Object.keys(b).filter((k) => k in a);
  // (a firm's mind's horizon is typed in Rust as a JSON value, which serde writes sorted; it is read by name, never walked)
  const sorted = kb.length > 1 && kb.every((k, i) => !i || kb[i - 1] < k) && !path.endsWith(".mind.horizon");
  if (sorted && ka.join() !== kb.join()) out.push(`${path}: keys in order ${ka.slice(0, 6).join(",")} (TypeScript) vs sorted ${kb.slice(0, 6).join(",")} (Rust)`);
  for (const k of ka) order(a[k], b[k], `${path}.${k}`, out, max);
}

/** Steps ported but not yet replayed, and why (none: every step newGame and firstListings name is replayed). */
const PENDING = {
};

let checked = 0, bad = 0;
const fail = (what, out) => { bad++; console.error(`FAIL  ${what}:\n        ${out.join("\n        ")}`); };
const call = (name, args, text = "null") => {
  const got = rs.creation_json(name, JSON.stringify(args), text);
  if (got.startsWith("error: ")) { console.error(`FAIL  ${name}: ${got}`); process.exit(1); }
  const [state, ret] = got.split("\u0001");
  return { state, ret: JSON.parse(ret, noNegZero) };
};
/** A pure piece's answer against TypeScript's. */
function piece(name, args, want) {
  const out = [];
  diff(JSON.parse(JSON.stringify(want ?? null)), call(name, args).ret, "return", out);
  checked++;
  if (out.length) fail(`${name}(${JSON.stringify(args).slice(0, 80)})`, out);
}

// ── the pure pieces ──
for (const p of [undefined, null, {}, ...Object.values(SETUPS)]) piece("normalizeSetup", [p ?? null], E.normalizeSetup(p ?? undefined));
for (const seed of [...SEEDS, 0, 1, 7, 123456789, 4294967295, 0.5, 2.5]) piece("generateFirmName", [seed], E.generateFirmName(seed));
for (const n of ["Hollis Ward Capital Partners", "  Corbin & Co.  ", "Trust", "Ashgrove Estates LLC", "The Estate Inc.", "A   B\tGROUP", "", "   ", "Vance and", "Ünder Realty"])
  piece("shortFirmName", [n], E.shortFirmName(n));
console.log(`ok    pieces: normalizeSetup, generateFirmName, shortFirmName`);

// ── the games ──
/** The current city's table as text (each game opens on a fresh copy of it). */
let PARCELS_TEXT = "null";
/** The steps replayed, and how often each moved the state. */
const ran = {}, moved = {};
/** What each step is handed besides the state, as newGame hands it. */
const ARGS = { openingNews: (cash0, parcels) => [cash0, !!parcels], initLenders: (_c, parcels) => [!!parcels], initRivals: (_c, parcels) => [!!parcels], publishOpeningPrices: () => [], ensureMinds: () => [], ensureHolderLives: () => [], openingCapSurvey: (_c, parcels) => [!!parcels], openingLandSurvey: (_c, parcels) => [!!parcels], reconcileDemand: (_c, parcels) => [!!parcels], settleOpeningRates: () => [], restrikeOpeningBooks: (_c, parcels) => [!!parcels],
  migrateHolderIds: () => [], syncStreetRolls: () => [], registerMix: () => [], growOpeningHouseholds: () => [], seedOpeningPipeline: () => [], openingFirmReviews: () => [], refreshListingsOpening: () => [], cityLoanScale: () => [], playerSpace: () => [], noteFirmLive0: () => [], markOpeningBooks: () => [], ensureTeams: () => [],
  inheritPortfolio: (_c, parcels, setup) => [!!(parcels && E.normalizeSetup(setup ?? {}).inherit && setup)] };
function open(seed, parcels0, setupName, where) {
  const setup = SETUPS[setupName];
  // each game on its own copy of the table, the same one handed to Rust: firstListings writes the table (a lot's
  // conversion), and the next game must not open on what this one wrote
  const parcels = parcels0 && JSON.parse(PARCELS_TEXT);
  if (parcels0) rs.parcels_load(PARCELS_TEXT);
  const cash0 = 2_500_000 + seed % 7 * 500_000;
  E.newGameStepHook.on = (name, s, run) => {
    const before = JSON.stringify(s, replacer);
    if (name === "initRivals") E.openingProbe.on = true;
    run();
    // the state as opened: Rust builds it from newGame's own arguments
    // initRivals' deal (before any firm is made: the target, the seats, each deed's party) against rivals.ts openingProbe
    if (name === "initRivals" && parcels) {
      const want = JSON.parse(JSON.stringify(E.openingProbe.last ?? null));
      E.openingProbe.on = false;
      const got = call("openingDeal", [], before).ret;
      const out = [];
      diff(want, got, "deal", out);
      checked++; ran.openingDeal = (ran.openingDeal ?? 0) + 1; moved.openingDeal = (moved.openingDeal ?? 0) + 1;
      if (out.length) fail(`seed ${seed} ${where?.citySize} setup ${setupName} openingDeal`, out);
    }
    if (name === "openGame") {
      const out0 = [];
      const got = JSON.parse(call("openGame", [seed, cash0, setup ?? null, where ?? null, !!parcels]).ret);
      // ...and in the same key order: a map's order is what a later step walks it in
      order(JSON.parse(before), got, "$", out0);
      const out = [];
      diff(JSON.parse(before), got, "$", out);
      out.push(...out0);
      checked++; ran[name] = (ran[name] ?? 0) + 1; moved[name] = (moved[name] ?? 0) + 1;
      if (out.length) fail(`seed ${seed} ${where?.citySize ?? "no parcels"} setup ${setupName} ${name}`, out);
      return;
    }
    if (!ARGS[name] && !["restampOpeningHistory"].includes(name)) return;
    if (PENDING[name]) return;
    const after = JSON.stringify(s, replacer);
    const args = ARGS[name] ? ARGS[name](setup?.sandbox ? E.SANDBOX_CASH : cash0, parcels, setup) : [];
    const got = call(name, args, before).state;
    const out = [];
    diff(JSON.parse(after), JSON.parse(got), "$", out);
    checked++; ran[name] = (ran[name] ?? 0) + 1;
    if (after !== before) moved[name] = (moved[name] ?? 0) + 1;
    if (out.length) fail(`seed ${seed} ${where?.citySize ?? "no parcels"} setup ${setupName} ${name}`, out);
  };
  // RS_STREET=1: each grown month of the opening street (streetRolls.ts openingStreetHook) replayed too
  if (process.env.RS_STREET) E.openingStreetHook.on = (name, s, run, ref, housed) => {
    const before = JSON.stringify(s, replacer);
    run();
    const got = call(name, [ref ?? null, housed], before).state;
    const out = [];
    diff(JSON.parse(JSON.stringify(s, replacer)), JSON.parse(got), "$", out);
    checked++; ran[name] = (ran[name] ?? 0) + 1; moved[name] = (moved[name] ?? 0) + 1;
    if (out.length) { fail(`seed ${seed} ${where?.citySize} setup ${setupName} ${name} month ${s.month}`, out); process.exit(1); }
  };
  // ...and its first listings (sim.ts firstListings), each of its steps replayed the same way
  let g, f;
  try { g = E.newGame(seed, parcels, cash0, setup, where); if (parcels) f = E.firstListings(g, parcels, Object.keys(parcels)); } finally { E.newGameStepHook.on = null; E.openingStreetHook.on = null; }
  // ...AND THE WHOLE GAME AS ONE CALL (creation/mod.rs new_game, first_listings: what the interface will call): the
  // state newGame returns, and the one firstListings returns on it, against TypeScript's, values and map order
  if (parcels) rs.parcels_load(PARCELS_TEXT);
  const text = call("newGame", [seed, cash0, setup ?? null, where ?? null, !!parcels]).ret;
  const whole = (name, want, got) => {
    const out = [];
    diff(JSON.parse(JSON.stringify(want, replacer)), JSON.parse(got), "$", out);
    order(JSON.parse(JSON.stringify(want, replacer)), JSON.parse(got), "$", out);
    checked++; ran[name] = (ran[name] ?? 0) + 1; moved[name] = (moved[name] ?? 0) + 1;
    if (out.length) fail(`seed ${seed} ${where?.citySize ?? "no parcels"} setup ${setupName} ${name} (whole)`, out);
  };
  whole("newGame", g, text);
  if (parcels) whole("firstListings", f, call("firstListings", [], text).state);
}
for (const size of SIZES) {
  const t0 = performance.now();
  const city = makeCity(PROCEDURAL, REFERENCE_SEED, { size, streets: "natural" });
  // the load path's normalizeParcels, on the raw table with every fifth building filed "mixed" (an old table's
  // kind: no generated town has one), compared as text (the key order is the table's). The first town only:
  // mix.ts deriveMix keeps what it derived by bbl in module memory (DERIVED), so a second town in the same process
  // reads the first town's mix for a bbl both share; Rust keeps nothing between tables.
  if (size === SIZES[0]) {
    const raw = structuredClone(city.parcels);
    Object.values(raw).forEach((r, i) => { if (i % 5 === 2 && r.class !== "land") { r.class = "mixed"; delete r.mix; } });
    const want = JSON.stringify(E.normalizeParcels(structuredClone(raw)));
    const got = call("normalizeParcels", [JSON.stringify(raw)]).ret;
    checked++; ran.normalizeParcels = (ran.normalizeParcels ?? 0) + 1; if (want !== JSON.stringify(raw)) moved.normalizeParcels = (moved.normalizeParcels ?? 0) + 1;
    if (got !== want) { const out = []; diff(JSON.parse(want), JSON.parse(got), "parcels", out); if (!out.length) out.push("same values, different text (key order)"); fail(`${size} normalizeParcels`, out); }
  }
  E.normalizeParcels(city.parcels);
  const { parcels } = city;
  PARCELS_TEXT = JSON.stringify(parcels);
  { const n = rs.parcels_load(PARCELS_TEXT); if (String(n).startsWith("error")) { console.error(`rs-newgame: parcels_load: ${n}`); process.exit(1); } }
  piece("stockFromParcels", [], E.stockFromParcels(parcels));
  // the setup screen's prices (state/platWorker.ts townPrices): the town's price level for a run seed, and the
  // opening economy initEcon makes for it on this table, each as Rust's creation piece answers them
  for (const seed of SEEDS) {
    piece("openingPriceLevel", [seed], E.openingPriceLevel(seed));
    const want = E.initEcon({ seed }, parcels);
    const out = [];
    diff(JSON.parse(JSON.stringify(want, replacer)), JSON.parse(call("openingEcon", [seed]).ret), "econ", out);
    checked++; ran.openingEcon = (ran.openingEcon ?? 0) + 1; moved.openingEcon = (moved.openingEcon ?? 0) + 1;
    if (out.length) fail(`${size} seed ${seed} openingEcon`, out);
  }
  const where = { citySize: city.size, cityLots: Object.keys(parcels).length };
  for (const seed of SEEDS) for (const name of SETUP_NAMES) open(seed, parcels, name, where);
  // the load path's restoreCuts: a game whose firms recorded two lot splits (cut in that order, a third filed and not
  // yet done), its table restored in TypeScript and in Rust, the lots added and the whole table compared
  {
    const g = E.newGame(SEEDS[0], parcels, 2_500_000, undefined, where);
    const deeds = g.rivals.flatMap((r) => r.bbls.map((b) => [r, b])).filter(([, b]) => parcels[b]?.lotArea > 4000).slice(0, 3);
    deeds.forEach(([r, b], i) => {
      const P = parcels[b], a = Math.round(P.lotArea / 2);
      const piece = (bbl, area, j) => ({ bbl, a: area, f: (P.lotFront ?? 25) / 2, d: P.lotDepth ?? 100, c: [P.centroid[0] + j * 1e-4, P.centroid[1]] });
      (g.splits ??= []).push({ id: 3 - i, parent: b, cuts: [], n: 2, pieces: [piece(b, a, 0), piece(`${b}-s${3 - i}`, P.lotArea - a, 1)], kind: "minor", filedM: 0, doneM: 2, cost: 3e4, odds: 1, by: r.id, ...(i < 2 ? { done: true } : {}) });
    });
    g.cutOrder = g.splits.filter((sp) => sp.done).map((sp) => "s:" + sp.id).reverse();
    const table = structuredClone(parcels);
    rs.parcels_load(PARCELS_TEXT);
    const want = E.restoreCuts(g, table, Object.keys(table));
    const got = call("restoreCuts", [], JSON.stringify(g)).ret;
    const out = [];
    diff(want, got, "added", out);
    diff(JSON.parse(JSON.stringify(table)), JSON.parse(call("parcelsDump", [], JSON.stringify(g)).ret), "parcels", out);
    checked++; ran.restoreCuts = (ran.restoreCuts ?? 0) + 1; if (want.length) moved.restoreCuts = (moved.restoreCuts ?? 0) + 1;
    if (out.length) fail(`${size} restoreCuts`, out);
    rs.parcels_load(PARCELS_TEXT);
  }
  console.log(`ok    ${size} (${where.cityLots} lots): ${SEEDS.length} seed(s) x ${SETUP_NAMES.length} setup(s), ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
for (const seed of SEEDS) open(seed, undefined, "none", undefined);
for (const [k, why] of Object.entries(PENDING)) console.log(`      pending ${k}: ${why}`);
for (const [k, n] of Object.entries(ran)) {
  console.log(`      ${k}: moved the state in ${moved[k] ?? 0} of ${n} replays`);
  // migrateHolderIds on a new game is its guard alone (the game opens at the current ids): nothing to move
  if (!moved[k] && k !== "migrateHolderIds") { console.error(`FAIL  ${k} never moved a state: the replay proves nothing about it`); bad++; }
}
console.log(`${bad ? "FAIL" : "ok  "}  rs-newgame: ${checked} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
