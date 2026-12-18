// THE PLAYER'S ACTIONS THROUGH THE NATIVE PATH (TS_RETIRE_PLAN.md step 2b; src/iface/runtime.ts nativeAnswer,
// src/state/nativeActions.ts). The desktop asks engine-rs in Godot's process by async message; here the typed
// WebAssembly build stands in for it behind the same async call, and each action's result through the path is compared
// with TypeScript's own: the state after it (as it crosses, a save's text), the refusal and the message. The lane's
// held state is followed as the page follows it: an action's result is held, so the next action on it does not cross.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/native-actions.mjs --typed <dir> [--months 2] [--seeds 550991]
import { createRequire } from "node:module";
import { buildIfaceBundle, IFACE_BUNDLE } from "./iface-bundle.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("native-actions: --typed <dir>"); process.exit(2); }
if (!process.env.RS_ACTION_E) {
  if (!buildIfaceBundle()) process.exit(1);
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, RS_ACTION_E: IFACE_BUNDLE, BW_IFACE: "ts" } });
  process.exit(r.status ?? 1);
}
const { ACTIONS, E, parcels, bbls, adjacency, appWhere, city, reseed, replacer, reviver } = await import("./rs-action/common.mjs");
// every module's actions (test/rs-action/*.mjs), as test/rs-action.mjs loads them
{ const { readdirSync } = await import("node:fs"); const { fileURLToPath } = await import("node:url");
  for (const f of readdirSync(fileURLToPath(new URL("./rs-action/", import.meta.url))).sort()) if (f.endsWith(".mjs") && f !== "common.mjs") Object.assign(ACTIONS, (await import(`./rs-action/${f}`)).default); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);

// the native engine's async call (godot/engineClient.ts nativeEngine.call), answered by the WebAssembly build
let crossings = 0;
const call = async (c, a = "", b = "", n = 0, read = false) => {
  switch (c) {
    case "state_hold": crossings++; return rs.state_hold(a);
    case "iface_call": return rs.iface_call(a, b, read);
    case "parcels_load": return rs.parcels_load(a);
    case "adjacency_load": return rs.adjacency_load(a);
    default: throw new Error(`no ${c}`);
  }
};
let townAt = null, held = null;
const lane = {
  async town(p, adj, cuts) {
    if (townAt && townAt.p === p && townAt.adj === adj && townAt.cuts === cuts) return;
    await call("parcels_load", JSON.stringify(p)); await call("adjacency_load", JSON.stringify(adj ?? null));
    townAt = { p, adj, cuts }; held = null;
  },
  held: () => held,
  setHeld: (s) => { held = s; },
};

// the store's actions on this path (state/store.ts runAction), each with its rs-action cases and preps. Its arguments
// are read off the rs-action entry's own call: (s, ...a) or (s, parcels, ...a); `--actions a,b` runs those alone.
const STORE = ["cancelRaise", "closeRaiseNow", "closeDeal", "negotiate", "acceptCounter", "walkAway", "fileTaxAppeal",
  "buyListing", "sellStake", "buyOutPartner", "sellLandLeaseBack", "buyLandBack", "recapBuyout", "buyNote", "modifyNote", "fileOnNote", "declinePrivateAsk", "acceptPrivateBorrowQuote", "declinePrivateBorrowQuote", "contestLandmark", "fileVariance", "pullGroundOffer", "callFundCapital", "hangUpOnCall", "setStance", "setFlatsPricing", "setFlatsTerms", "setOps", "setMinLeaseSf", "setMinLeaseSfAll", "setLeasingHold",
  "delist", "declineSaleOffer", "buyOffMarket", "answerAsk", "demolish", "listForSale", "bestAndFinal", "acceptBid", "buildSpecSuites", "blendExtend", "listPortfolio", "counterPortfolio", "acceptPortfolioBid", "cureWorkout", "deedInLieu", "buyOutTenants", "assembleLots", "counterBid", "counterSale", "buyRateCap", "drawLoc", "clearBuildToSuit", "delistPortfolio", "refinance", "placeMezz", "paydownLoan", "payOffLoan", "proposeBuildToSuit", "startProgram", "setOpsPolicy", "setSaleInstructions", "repricePortfolio", "serviceWorkout", "sellNote", "offerStreetBook", "offerTakePrivate", "discountedPayoff",
  // store actions M to Z, second batch (respondLoi .. repayCredit; rateCap is above)
  "fundTakesSiteShare", "distributeFund", "acceptSaleOffer", "acceptStreetBook", "buyPortfolio",
  "respondLOI", "repriceListing", "startRenovation", "openFacility", "refinanceFacility", "repayFacility", "releaseFromFacility", "raiseFund", "repayLoc",
  ...(process.env.NATIVE_MORE ?? "").split(",").filter(Boolean)];
const NAMES = [];
for (const name of arg("--actions")?.split(",") ?? STORE) NAMES.push(name);
const FN = {}, ARGS = {}, RET = {};
let shapeBad = 0;
for (const name of [...NAMES]) {
  const A = ACTIONS[name];
  if (!A || !E[name]) { console.error(`FAIL  ${name}: no rs-action entry or no engine export`); process.exit(1); }
  FN[name] = E[name];
  const src = A.ts.toString().replace("E[name]", `E.${name}`);
  ARGS[name] = new RegExp(`E\\.${name}\\(s, parcels, \\.\\.\\.(a|args)\\)`).test(src) ? (s, a) => [s, parcels, ...a]
    : new RegExp(`E\\.${name}\\(s, \\.\\.\\.(a|args)\\)`).test(src) ? (s, a) => [s, ...a] : null;
  // the entries whose call puts its arguments in another order
  ARGS[name] ??= {
    serviceWorkout: (s, a) => [s, a[0], a[1], parcels], repayFacility: (s, a) => [s, a[0], parcels, a[1]],
    acceptPortfolioBid: (s) => [s, parcels], raiseFund: (s) => [s], delistPortfolio: (s) => [s], assembleLots: (s, a) => [s, parcels, adjacency, ...a],
  }[name] ?? null;
  if (!ARGS[name]) { console.error(`FAIL  ${name}: its rs-action call is not (s, ...a) or (s, parcels, ...a): ${src.slice(0, 120)}`); shapeBad++; NAMES.splice(NAMES.indexOf(name), 1); continue; }
  // a setter returns the state itself (the entry wraps it as { s })
  RET[name] = /\(\{ s: E\./.test(src) ? "state" : "act";
}
function firstDiff(a, b, p) {
  if (a === b) return null;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return `${p}: ${JSON.stringify(a)?.slice(0, 60)} vs ${JSON.stringify(b)?.slice(0, 60)}`;
  const ka = Object.keys(a), kb = Object.keys(b);
  // keys compared as a set, as test/rs-action.mjs compares them: Rust writes a struct's fields in its own order (a
  // native month's state already crosses so), and the maps whose order the game reads are rs-action's `order` checks
  if (false) { const only = ka.filter((k) => !(k in b)), extra = kb.filter((k) => !(k in a)); if (only.length || extra.length) return `${p}: keys ${only} / ${extra}`; return `${p}: key order`; }
  for (const k of kb) if (!(k in a)) return `${p}.${k}: only in Rust`;
  for (const k of ka) { if (!(k in b)) return `${p}.${k}: only in TypeScript`; const d = firstDiff(a[k], b[k], `${p}.${k}`); if (d) return d; }
  return null;
}
/** A purse that buys a few let buildings on loans (test/rs-action.mjs buyWithLoans), so raises and appeals have deeds. */
function buyWithLoans(g) {
  const lots = g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
    .filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 4000 && x.l.ask > 600_000 && x.l.ask < g.cash * 0.25);
  let n = 0;
  for (const x of lots) {
    if (n >= 3) break;
    for (const prod of ["harbor", "savings", "cordage"]) {
      const r = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, prod, false, 1);
      if (!r.err && r.s.holdings[x.l.bbl]) { g = r.s; n++; break; }
    }
  }
  return g;
}
const crossed = (x) => JSON.stringify(x, replacer);
const MONTHS = Number(arg("--months", 2));
const FUZZ = Number(arg("--fuzz", 0));
// actions a short run only sees refused (a note sold to a bidder, a defaulted senior paid off below par, the facility
// repaid or a deed released from it, the line repaid): with no
// --months or --seeds given, these also run on more seeds and months, so the default run sees each done
const WIDE = { sellNote: 1, discountedPayoff: 1, repayFacility: 1, releaseFromFacility: 1, repayLoc: 1 };
const wideOn = !arg("--months") && !arg("--seeds") && NAMES.some((k) => WIDE[k]);
const WIDE_SEEDS = [550991, 12007, 22], WIDE_MONTHS = 8;
let n = 0, bad = shapeBad, chained = 0;
const done = {}, refused = {}, fell = {};
const SEEDS = arg("--seeds", "550991").split(",").map(Number);
for (const seed of wideOn ? [...new Set([...SEEDS, ...WIDE_SEEDS])] : SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= (wideOn ? Math.max(MONTHS, WIDE_MONTHS) : MONTHS); m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null };
    if (m > 0 && Object.keys(g.holdings).length < 3) g = buyWithLoans(g);
    const base = JSON.stringify(g, replacer);
    // `--fuzz N`: each action also on N more copies, each prepared afresh (an action whose preps rarely leave it
    // anything to do: a fund with cash, a loan in default, a live offer)
    for (const name of NAMES) for (let f = 0; f <= FUZZ; f++) {
      if ((!SEEDS.includes(seed) || m > MONTHS) && !(wideOn && WIDE[name])) continue;
      const A = ACTIONS[name];
      { let h = 0x811c9dc5; for (const c of f ? `${name}|${seed}|${m}|${f}` : `${name}|${seed}|${m}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; reseed(h); }
      const x = JSON.parse(base, reviver); if (A.prep) A.prep(x);
      const text = JSON.stringify(x, replacer);
      for (const a of A.cases(JSON.parse(text, reviver))) {
        // the states as a save reads them back (reviver: the households' typed arrays whole), or TypeScript reads
        // the savers' accounts as {__ta, b64} objects and finds no money in them
        const tsIn = JSON.parse(text, reviver), rsIn = JSON.parse(text, reviver);
        const wrap = (r) => RET[name] === "state" ? { s: r } : r;
        let want;
        try { want = wrap(FN[name](...ARGS[name](tsIn, a))); } catch { continue; }
        const got0 = await E.nativeAnswer(FN[name], ARGS[name](rsIn, a), parcels, adjacency ?? null, call, lane);
        const got = "v" in got0 ? { v: wrap(got0.v) } : got0;
        n++;
        // an argument JSON cannot carry (NaN, Infinity: the replay's typo cases) is answered by TypeScript on the page, as
        // runAction falls back: counted, not failed
        if (!("v" in got) && /JSON cannot carry/.test(got.why)) { fell[name] = (fell[name] ?? 0) + 1; continue; }
        if (!("v" in got)) { bad++; console.error(`FAIL  ${name}(${JSON.stringify(a)}) seed ${seed} month ${m}: not answered: ${got.why}`); continue; }
        const v = got.v;
        const out = [];
        if ((want.err ?? null) !== (v.err ?? null)) out.push(`err ${JSON.stringify(want.err)} vs ${JSON.stringify(v.err)}`);
        if ((want.msg ?? null) !== (v.msg ?? null)) out.push(`msg ${JSON.stringify(want.msg)} vs ${JSON.stringify(v.msg)}`);
        // a refusal hands back the state it was given (both), else the state after it compares as it crosses
        const same = (x, y) => !firstDiff(JSON.parse(crossed(x)), JSON.parse(crossed(y)), "$");
        if (want.err) { if (v.s !== rsIn && !same(want.s, v.s)) out.push(`a refusal changed the state at ${firstDiff(JSON.parse(crossed(want.s)), JSON.parse(crossed(v.s)), "$")}`); }
        else if (!same(want.s, v.s)) out.push(`the state after it differs at ${firstDiff(JSON.parse(crossed(want.s)), JSON.parse(crossed(v.s)), "$")}`);
        (want.err ? refused : done)[name] = ((want.err ? refused : done)[name] ?? 0) + 1;
        if (out.length) { bad++; console.error(`FAIL  ${name}(${JSON.stringify(a)}) seed ${seed} month ${m}: ${out.join("; ")}`); continue; }
        // the result is held: an action on it does not cross again
        if (!want.err && v.s !== rsIn) {
          const c0 = crossings;
          await E.nativeAnswer(E.walkAway, [v.s, parcels, "9999999999"], parcels, adjacency ?? null, call, lane);
          if (crossings !== c0) { bad++; console.error(`FAIL  ${name}: the state it made was sent in again`); } else chained++;
        }
      }
    }
  }
}
for (const k of NAMES) {
  console.log(`      ${k}: done ${done[k] ?? 0}, refused ${refused[k] ?? 0}${fell[k] ? `, ${fell[k]} on TypeScript (an argument JSON cannot carry)` : ""}`);
  if (!done[k]) { bad++; console.error(`FAIL  ${k} was never done: the run proves nothing about that side`); }
}
console.log(bad ? `native-actions: ${bad} of ${n} differ` : `native-actions: ${n} actions through the native path, each as TypeScript answers it; ${chained} results held for the next with no crossing`);
process.exit(bad ? 1 : 0);
