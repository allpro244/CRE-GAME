// ONE STATE, ONE VALUE, WHICHEVER COPY OF THE ENGINE READS IT.
//
//   pnpm engine && node test/memo-purity.mjs     (SEEDS=12007,550991 HZ=6 by default; SEED=n for one)
//
// The game runs the month in a web worker and reads values on the page's
// thread; a save is reloaded into a fresh module instance. So a deed's mark
// must be a function of the state alone. It was not (2026-11-28, seed 12007):
// the instance that had advanced the month marked 1000440004 at $6,699,948
// and a fresh instance handed the same state and parcel table marked it
// $6,717,701 — netWorth differed every month, and 17 of 56 holding-months
// differed on 8 deeds. Four pieces of module state leaked into the mark:
//   - streetRolls' `lastParcels`: the rollover reserve's renewal read
//     (leasing.ts renewalIntent → streetRolls.ts stayOdds) was handed no
//     parcel table and fell back to whichever table the module last ticked;
//     a fresh instance had none and read no street at all (p = 1);
//   - STAY_VIEW and tenantMarket's CTX, per-state views keyed on the state
//     object, which the tick mutates in place: built from the half-finished
//     month by a valuation inside the tick, they were reused by every read
//     after it in the advancing instance only;
//   - value.ts LAND_MEMO, the land price memo: keyed on the market and lot
//     fields, not on the street's quality bands (`tierCtx`, `bandStamp`),
//     which the month re-stamps after the firms have marked their books.
//     Seed 550991, month 1: 150 of 898 remembered lot prices were the
//     pre-stamp ones (1001860001: $33.70/sf remembered, $34.29 read fresh),
//     and through the property tax in a renewal read they moved a deed's
//     mark by a dollar.
// Fixed by threading the parcel table into the valuation, dropping the
// month's views as the month closes (sim.ts tickMonth), and keying the land
// memo on the bands as well.
//
// This harness plays a town, buys a book, and after every month hands a NEW
// instance of the bundle a serialized copy of the state (as an IndexedDB save
// does) and asserts that both instances read exactly (===) the same: every
// deed's ownedHoldingValue, netWorth, every built deed's value bridge, the
// first ten listings' conveyedValue, and the land price of every lot on the
// tape or in a firm's book (up to 300). At the end, both instances close one
// more month from the same state, and the two states must be byte-identical
// (a save reloaded into a fresh instance continues as the game would have).
//
// First, per seed, the opening's own memos: the instance that opened the
// town and a fresh one close month 1 to the same state (warmCold, below).
//
// MEMO_CHECK=1 runs a second check instead: the month's exact memos (below).
//
// STANDING FACT: no playtest in this repo is based on Manhattan. Every
// harness run and number here is a GENERATED city.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import v8 from "node:v8";
const HERE = dirname(fileURLToPath(import.meta.url));
const engineUrl = pathToFileURL(join(HERE, ".engine.mjs")).href;
const A = await import(engineUrl + "?advance");
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, A.normalizeParcels);

const SEEDS = (process.env.SEED ?? process.env.SEEDS ?? "12007,550991").split(",").map(Number);
const HZ = Number(process.env.HZ ?? 6), NB = 8, LOTS = 300;
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
let k = 0;

// MEMO_CHECK=1 — THE MONTH'S EXACT MEMOS, CHECKED (competitor rebuild step
// 6.01). A firm's line room is remembered for the month on every number it
// reads (rivals.ts lineRoom); a missed input would be a stale read that no
// identity test sees. In this mode every hit is worked out again, with the
// street's quote memo under it skipped (debt.ts streetQuote, keyed the same
// way, so it could hand back the same stale quote), and a difference throws,
// naming the firm and the month (types.ts memoCheck). The
// bid rounds' two short cuts are checked too: each room's count of deals in
// hand (rivals.ts inHandCounts) against the firm's own count, and every firm
// the mandate screen turns away (plans.ts boxAdmits) against its priced plans.
//
//   pnpm engine && MEMO_CHECK=1 node test/memo-purity.mjs   (SEEDS=550991,12007 MONTHS=36 by default)
//
// Each town plays MONTHS months from the opening, month by month as the game
// does (advanceMonth). It passes when no hit differed and the memo was hit at
// all (a check that never met a hit would pass on nothing).
if (process.env.MEMO_CHECK === "1") {
  const seeds = (process.env.SEED ?? process.env.SEEDS ?? "550991,12007").split(",").map(Number);
  const MONTHS = Number(process.env.MONTHS ?? 36);
  A.memoCheck.on = true;
  for (const seed of seeds) {
    const h0 = A.memoCheck.hits, m0 = A.memoCheck.misses;
    let g = A.firstListings(A.newGame(seed, parcels), parcels, bbls);
    let err = null, m = 0;
    try {
      for (; m < MONTHS; m++) {
        if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
        g = A.advanceMonth(g, parcels, bbls, adjacency);
      }
    } catch (e) { err = e; }
    const hits = A.memoCheck.hits - h0, misses = A.memoCheck.misses - m0;
    ok(!err, `seed ${seed}: ${m} months, every memo hit worked out again equal (${hits} hits, ${misses} misses)${err ? `: ${err.message}` : ""}`);
    ok(hits > 0, `seed ${seed}: the memo was hit (${hits} times)`);
  }
  console.log(fails ? `\n${fails} FAILED` : "\nall equal");
  process.exit(fails ? 1 : 0);
}

async function run(SEED) {
  let g = A.firstListings(A.newGame(SEED, parcels), parcels, bbls);
  g = A.advanceQuarter(g, parcels, bbls, adjacency);
  g = { ...g, cash: g.cash + 60e6 };

  // A book to mark: built deeds, commercial first (their leases carry the
  // rollover reserve, the read that went stale), cheapest first; and a lot.
  const listed = g.listings.map((l) => ({ l, r: A.resolveRec(parcels, g, l.bbl) })).filter((x) => x.r);
  const built = listed.filter((x) => x.r.class !== "land" && x.r.bldgArea > 0)
    .sort((a, b) => (b.r.class !== "multifamily") - (a.r.class !== "multifamily") || a.l.ask - b.l.ask);
  let nb = 0;
  for (const { l } of built) {
    if (nb >= NB) break;
    const x = A.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!x.err && !x.refused && x.s.holdings[l.bbl]) { g = x.s; nb++; }
  }
  // NOT LEFT TO THE SEED: a book with no commercial lease inside twelve months
  // never marks the rollover reserve, and which deeds the tape offers is the
  // seed's luck (seed 12007's eight bought none, before and after the firms'
  // streams were split, step 6 PR 6.03). The cheapest built listing that
  // carries one then joins the book.
  const nearRoll = (st, b) => {
    const h = st.holdings[b], rec = A.resolveRec(parcels, st, b);
    return !!h && !!rec && (h.tenants ?? []).some((t) => !t.defaulted && (t.use ?? rec.class) !== "multifamily" && t.endM > st.month && t.endM - st.month <= 12);
  };
  if (!Object.keys(g.holdings).some((b) => nearRoll(g, b))) {
    for (const { l } of built) {
      if (g.holdings[l.bbl]) continue;
      const x = A.buyListing(g, parcels, l.bbl, "cash", 1);
      if (!x.err && !x.refused && x.s.holdings[l.bbl] && nearRoll(x.s, l.bbl)) { g = x.s; nb++; break; }
    }
  }
  for (const { l } of listed.filter((x) => x.r.class === "land" || !(x.r.bldgArea > 0)).sort((a, b) => a.l.ask - b.l.ask)) {
    if (l.ask > g.cash * 0.5) break;
    const x = A.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!x.err && !x.refused && x.s.holdings[l.bbl]) { g = x.s; break; }
  }
  const owned = Object.keys(g.holdings);
  ok(nb >= 4, `seed ${SEED}: bought ${nb} built deeds and ${owned.length - nb} lot(s) to mark`);

  let checks = 0, diffs = 0, rollSeen = 0, lots = 0;
  const first = [];
  const same = (label, a, f) => {
    checks++;
    if (a === f) return;
    diffs++;
    if (first.length < 8) first.push(`m${g.month} ${label} adv ${typeof a === "number" ? a.toFixed(a < 1000 ? 4 : 0) : a} fresh ${typeof f === "number" ? f.toFixed(f < 1000 ? 4 : 0) : f}`);
  };
  const compare = async () => {
    const F = await import(engineUrl + `?fresh${k++}`);
    const gc = v8.deserialize(v8.serialize(g));
    const pc = structuredClone(parcels);
    for (const b of Object.keys(g.holdings)) {
      const h = g.holdings[b], hc = gc.holdings[b];
      same(b, A.ownedHoldingValue(g, parcels, h), F.ownedHoldingValue(gc, pc, hc));
      const rec = A.resolveRec(parcels, g, b), recc = F.resolveRec(pc, gc, b);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      const ba = A.valueBridge(g, rec, h, parcels), bf = F.valueBridge(gc, recc, hc, pc);
      if (ba || bf) same(`${b} bridge`, ba?.total, bf?.total);
      const near = h.tenants.some((t) => !t.defaulted && (t.use ?? rec.class) !== "multifamily" && t.endM > g.month && t.endM - g.month <= 12);
      if (near && A.rolloverReserve(g, rec, h, parcels) > 0) rollSeen++;
    }
    same("netWorth", A.netWorth(g, parcels), F.netWorth(gc, pc));
    for (const l of g.listings.slice(0, 10)) {
      const rec = A.resolveRec(parcels, g, l.bbl), recc = F.resolveRec(pc, gc, l.bbl);
      if (!rec) continue;
      same(`${l.bbl} conveyed`, A.conveyedValue(g, rec, l.bbl, !!l.distress), F.conveyedValue(gc, recc, l.bbl, !!l.distress));
    }
    // the land price of the lots the month itself priced: the tape's and the firms' books
    const seen = new Set([...g.listings.map((l) => l.bbl), ...(g.rivals ?? []).flatMap((r) => r.bbls ?? [])]);
    for (const b of [...seen].sort().slice(0, LOTS)) {
      const rec = A.resolveRec(parcels, g, b), recc = F.resolveRec(pc, gc, b);
      if (!rec || !(rec.lotArea > 0)) continue;
      lots++;
      same(`${b} land/sf`, A.landPsfNow(rec, g.econ), F.landPsfNow(recc, gc.econ));
    }
  };
  await compare();
  for (let m = 0; m < HZ; m++) {
    g = A.advanceQuarter(g, parcels, bbls, adjacency);
    if (g.gameOver) break;
    await compare();
  }
  for (const line of first) console.log(`      ${line}`);
  ok(diffs === 0, `seed ${SEED}: the advancing instance and a fresh one read the same value: ${checks - diffs} of ${checks} equal`);
  // A SAVE CONTINUES AS THE GAME WOULD HAVE: a fresh instance handed the state
  // (as Continue does) closes the next month to the same state, byte for byte,
  // as the instance that played the months. A module-level memo that carries
  // history into the tick (streetRolls' industry book was one) shows up here.
  if (!g.gameOver) {
    const F = await import(engineUrl + `?cont${k++}`);
    const gc = v8.deserialize(v8.serialize(g));
    const ja = JSON.stringify(A.advanceMonth(g, parcels, bbls, adjacency));
    const jf = JSON.stringify(F.advanceMonth(gc, structuredClone(parcels), bbls, adjacency));
    let at = 0;
    while (at < ja.length && ja[at] === jf[at]) at++;
    ok(ja === jf, `seed ${SEED}: a reloaded save closes month ${g.month + 1} to the same state as the instance that played it (${ja.length} bytes${ja === jf ? "" : `; first difference at byte ${at}: …${ja.slice(Math.max(0, at - 60), at + 40)}`})`);
  }
  // NOT VACUOUS: the street's renewal read ran inside the mark, there were
  // enough reads to mean something, lots were priced, and a caller that hands
  // the valuation no street is refused instead of being given the
  // street-blind number.
  ok(rollSeen > 0, `seed ${SEED}: a rollover reserve on a lease inside twelve months was marked (${rollSeen} deed-months)`);
  ok(checks >= 40 && lots >= 40, `seed ${SEED}: ${checks} comparisons, ${lots} of them lot prices (at least 40 of each)`);
  const b = owned.find((x) => { const r = A.resolveRec(parcels, g, x); return r && r.class !== "land" && r.bldgArea > 0 && g.holdings[x]; });
  let threw = false;
  try { A.ownedValueParts(g, A.resolveRec(parcels, g, b), g.holdings[b]); } catch { threw = true; }
  ok(threw, `seed ${SEED}: a valuation handed no parcel table throws rather than reading no street`);
}

// THE FIRST MONTH, WARM AND COLD (2026-12-12). The page opens the town and
// the sim worker, a module instance that never ran the opening, closes its
// first month. So the instance that opened the town must close month 1 to the
// same state as a fresh instance handed the opening. It did not: the
// holders' lives memo (holderLife.ts LIVES) was keyed on ids that two tiers
// share ("m1" is a major holder and a middle one), so the opening's reads
// answered month 1's (seed 550991: 109 listings warm, 107 in the worker).
// Fixed by keying the memo on the holder (tier, kind, since), not the id alone.
async function warmCold(SEED) {
  const g0 = A.firstListings(A.newGame(SEED, parcels), parcels, bbls);
  const F = await import(engineUrl + `?cold${k++}`);
  const jf = JSON.stringify(F.advanceMonth(v8.deserialize(v8.serialize(g0)), structuredClone(parcels), bbls, adjacency));
  const ja = JSON.stringify(A.advanceMonth(g0, parcels, bbls, adjacency));
  let at = 0;
  while (at < ja.length && ja[at] === jf[at]) at++;
  ok(ja === jf, `seed ${SEED}: the instance that opened the town closes month 1 to the same state as a fresh one handed the opening (${ja.length} bytes${ja === jf ? "" : `; first difference at byte ${at}: …${ja.slice(Math.max(0, at - 60), at + 40)}`})`);
}

for (const seed of SEEDS) { await warmCold(seed); await run(seed); }
console.log(fails ? `\n${fails} FAILED` : "\nall equal");
process.exit(fails ? 1 : 0);
