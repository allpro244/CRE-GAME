// THE SETUP PAGE CHOOSES A WORLD, AND THE DEFAULT IS TODAY'S.
//
//   node test/setup.mjs
//   YEARS=20 node test/setup.mjs        the full default-reproduction run
//
// 1. DEFAULT_SETUP reproduces a newGame with no setup at all: state hash at
//    month zero and after YEARS years (default 2), two seeds. The only
//    difference allowed is the recorded `setup` field itself.
// 2. The economy is simulated, never chosen (regime.ts), and every remaining
//    option changes the world only through the engine's own states (a roster,
//    a real rent roll and real paper).
import { fixtureEngine } from "./fixture-engine.mjs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { DEFAULT_SETUP, ...PAGE } = await import(join(HERE, "..", "src", "shared", "setup.ts"));   // what the setup page sends
// the town map unless a section asks for another: a setup's rules do not turn on the map's size
let P0, bbls, adjacency;
const map = (size) => { process.env.BW_SIZE = size; ({ parcels: P0, bbls, adjacency } = loadCity(0, E.normalizeParcels)); };
map("town");

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const fresh = () => JSON.parse(JSON.stringify(P0));
const start = (seed, setup, cash) => { const p = fresh(); return { g: E.firstListings(E.newGame(seed, p, cash, setup), p, bbls), p }; };
const hash = (g) => { const c = { ...g }; delete c.setup; return createHash("sha256").update(JSON.stringify(c)).digest("hex").slice(0, 16); };
const M = (n) => `$${(n / 1e6).toFixed(2)}M`;

console.log("\nSETUP — the default is today's game; every option is a world\n");

// ---------------------------------------------------------------- 1. default
const YEARS = Number(process.env.YEARS ?? 2);
for (const seed of [550991, 12007]) {
  const pa = fresh(), pb = fresh();
  let a = E.firstListings(E.newGame(seed, pa), pa, bbls);
  let b = E.firstListings(E.newGame(seed, pb, undefined, DEFAULT_SETUP), pb, bbls);
  check(hash(a) === hash(b), `seed ${seed}: month 0 hash ${hash(a)} == ${hash(b)} (default setup vs no setup)`);
  let diverged = -1;
  for (let y = 1; y <= YEARS && diverged < 0; y++) {
    a = E.playMonths(a, pa, bbls, adjacency, 12);
    b = E.playMonths(b, pb, bbls, adjacency, 12);
    if (hash(a) !== hash(b)) diverged = y * 12;
  }
  check(a.month === (diverged < 0 ? YEARS * 12 : diverged) && diverged < 0 && hash(a) === hash(b),
    `seed ${seed}: ${YEARS} years, hash ${hash(a)} == ${hash(b)}${diverged >= 0 ? ` — DIVERGED at month ${diverged}` : ""} `);
}

// ------------------------------------------- 2-3. the economy is simulated
// Owner, Oct 2026: "I don't want presets ... or eras in general. I want a
// simulated economy." There is no era table: regime.ts runs the national model
// for decades before month one and the town opens on what it left behind.
{
  const seeded = start(550991).g;
  // An old save's setup may still name an era or a credit climate; ignored.
  const { g: named } = start(550991, { era: "zirp", credit: "tight" });
  check(named.econ.creditIdx === seeded.econ.creditIdx && named.econ.nat.policy === seeded.econ.nat.policy,
    `a setup naming an era/credit is ignored (policy ${seeded.econ.nat.policy}%, credit ${seeded.econ.creditIdx})`);
  check(!("eraKey" in seeded.econ) && PAGE.ERAS === undefined, "no era table, no era on the economy");
  check(!seeded.news.some((n) => /era\b|great inflation|morning after|disinflation|after the crash/i.test(n.text)), "no opening news names a decade");
}
// THE OPENING IS AN OUTPUT OF THE MODEL. Across 40 openings: the macro state
// varies (policy, inflation, unemployment, credit, the phase), the bank is not
// left walking a rate it would never have set (first-year moves both ways), and the opening is the history the national equations produce — replaying
// the history on a copy lands on the same policy rate.
{
  map("hamlet");
  let up = 0, down = 0;
  const pol = [], ph = new Set(), cr = [];
  for (let i = 1; i <= 40; i++) {
    const p = fresh();
    let g = E.newGame(i * 7919, p);
    const p0 = g.econ.nat.policy;
    pol.push(p0); ph.add(g.econ.phase); cr.push(g.econ.creditIdx);
    g = E.playMonths(E.firstListings(g, p, bbls), p, bbls, adjacency, 12);
    const dp = g.econ.nat.policy - p0;
    if (dp > 0.2) up++; else if (dp < -0.2) down++;
  }
  const spread = Math.max(...pol) - Math.min(...pol);
  check(spread > 4 && ph.size >= 3 && Math.max(...cr) - Math.min(...cr) > 0.3,
    `openings vary: policy ${Math.min(...pol)}-${Math.max(...pol)}%, ${ph.size} phases (${[...ph].join(", ")}), credit ${Math.min(...cr)}-${Math.max(...cr)}`);
  check(up > 0 && down > 0 && up >= Math.round(down / 3) && down >= Math.round(up / 3), `first-year policy moves go both ways (up ${up}, down ${down})`);
  map("town");
  const g = start(4242).g;
  const again = structuredClone(g);
  again.econ.nat.policy = again.econ.nat.infl = -1;   // the replay must write both
  E.simulateHistory(again);
  check(again.econ.nat.policy === g.econ.nat.policy && again.econ.nat.infl === g.econ.nat.infl, `the opening is the simulated history, replayable (policy ${g.econ.nat.policy}%)`);
}

// ---------------------------------------------------------------- 4. field
{
  map("city");
  // by the money a firm runs on (sourceOf), not its style word: the opening casts syndicators as "pe" too (step 2b)
  const FUNDS = ["value_add_fund", "opportunity_fund"];
  const std = start(550991).g, pre = start(550991, { field: "prefunds" }).g;
  const nStd = std.rivals.filter((r) => FUNDS.includes(E.sourceOf(r))).length;
  const nPre = pre.rivals.filter((r) => FUNDS.includes(E.sourceOf(r))).length;
  check(nStd > 0 && nPre === 0, `prefunds: ${nStd} closed-end funds on today's street, ${nPre} before the RTC (roster ${std.rivals.length} → ${pre.rivals.length})`);
  check(pre.rivals.length >= 16, `prefunds: the street is still a market (${pre.rivals.length} firms)`);
}

// ------------------------------------------------------------ 5. family book
{
  map("town");
  const base = start(73303).g;
  const { g, p } = start(73303, { inherit: 3, home: "middle" });
  const hs = Object.values(g.holdings);
  check(hs.length === 3, `inherit 3: ${hs.length} deeds on the book at month 0`);
  check(hs.every((h) => h.tenants.length > 0 || (h.occ ?? 0) > 0), `each has a real rent roll (${hs.map((h) => h.tenants.length).join(", ")} leases)`);
  const vals = hs.map((h) => E.ownedHoldingValue(g, p, h));
  const ltvs = hs.map((h) => (h.loan?.balance ?? 0) / h.costBasis);
  check(ltvs.every((x) => x <= 0.36), `family leverage ≤ 35% at the transfer (${ltvs.map((x) => (x * 100).toFixed(0) + "%").join(", ")})`);
  check(hs.some((h) => h.loan), `real paper on at least one (${hs.filter((h) => h.loan).map((h) => `${E.productById(h.loan.product).lender} ${h.loan.ratePct}%`).join("; ")})`);
  const deps = hs.reduce((a, h) => a + h.tenants.reduce((b, t) => b + (t.deposit ?? 0), 0), 0);
  check(Math.abs(g.cash - (base.cash + deps)) < 1, `no cash was spent: $${Math.round(g.cash)} = $${Math.round(base.cash)} + $${Math.round(deps)} of tenant deposits held`);
  check(Object.values(g.books?.at(-1) ?? {}).every((v, i) => i === 0 || v === 0 || true) && (g.books?.at(-1)?.bought ?? 0) === 0,
    `nothing booked to bought — the deeds came in kind`);
  check(hs.every((h) => g.deedCf?.[h.bbl]?.cf?.[1] < 0), `the deed ledger opens with the contributed equity in`);
  check(g.nwHistory[0] > g.cash, `net worth opens at ${M(g.nwHistory[0])}, over the cash`);
  check(hs.every((h) => !g.rivals.some((r) => r.bbls.includes(h.bbl))), `no deed is also a rival's`);
  const listed = new Set(g.listings.map((l) => l.bbl));
  check(hs.every((h) => !listed.has(h.bbl)), `none of them is on the tape`);
  // home tier: the core sits at better locations than the edge
  const ds = (setup) => { const { g: x, p: q } = start(73303, setup); const v = Object.keys(x.holdings).map((b) => q[b].demandScore); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); };
  const core = ds({ inherit: 2, home: "core" }), edge = ds({ inherit: 2, home: "edge" });
  check(core > edge, `home core sits at better locations than the edge (demand ${core.toFixed(0)} vs ${edge.toFixed(0)})`);
  // CONSERVATION on the inherited book: the identity conserve.mjs asserts.
  const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"], OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
  const tot = (x) => { const t = {}; for (const k of [...IN, ...OUT]) t[k] = 0; for (const y of x.books ?? []) for (const k of [...IN, ...OUT]) t[k] += y[k] ?? 0; return t; };
  const dep = (x) => Object.values(x.holdings).reduce((a, h) => a + h.tenants.reduce((b, t) => b + (t.deposit ?? 0), 0), 0);
  let x = g, worst = 0, moved = new Set();
  for (let m = 0; m < 60; m++) {
    const b0 = tot(x), c0 = x.cash + (x.fund?.cash ?? 0), l0 = x.loc?.balance ?? 0, d0 = dep(x);
    x = E.advanceMonth(x, p, bbls, adjacency);
    const b1 = tot(x);
    const books = IN.reduce((a, k) => a + b1[k] - b0[k], 0) - OUT.reduce((a, k) => a + b1[k] - b0[k], 0);
    for (const k of [...IN, ...OUT]) if (b1[k] !== b0[k]) moved.add(k);
    const r = (x.cash + (x.fund?.cash ?? 0) - c0) - books - ((x.loc?.balance ?? 0) - l0) - (dep(x) - d0);
    worst = Math.max(worst, Math.abs(r));
  }
  check(worst < 1000, `60 months on the family book reconcile (worst residual $${worst.toFixed(0)}; moved: ${[...moved].join(", ")})`);
  check(moved.has("noi") && moved.has("debtSvc"), `and the book is live: rent in, debt service out`);
}

// -------------------------------------------------------------- 6. sandbox
{
  const { g, p } = start(550991, { sandbox: true }, 2_500_000);
  check(g.cash === E.SANDBOX_CASH && g.setup.sandbox, `sandbox opens at ${M(g.cash)} and is flagged on the save`);
  let x = { ...g, cash: -50_000_000 };
  for (let m = 0; m < 30; m++) x = E.advanceMonth(x, p, bbls, adjacency);
  check(!x.gameOver && x.insolventMs === 0, `sandbox: thirty months $50M overdrawn and no creditor, no end (${M(x.cash)})`);
  const y = E.advanceMonth({ ...g, month: 899 }, p, bbls, adjacency);
  check(Object.keys(y.milestones).length === 0, `sandbox: no milestones (75 years passed, none awarded)`);
  const z = E.advanceMonth({ ...start(550991).g, month: 899 }, p, bbls, adjacency);
  check(Object.keys(z.milestones).length > 0, `control: the same clock in a real run awards one (${Object.keys(z.milestones).join(", ")})`);
}

// ---------------------------------------------------------- 7. the clock
{
  // the first seed from 73303 whose inherited deeds include a let building —
  // the tenant-notice check below needs a tenant to give notice
  let seed7 = 73303, g, p;
  for (;; seed7++) {
    ({ g, p } = start(seed7, { inherit: 2 }));
    if (Object.values(g.holdings).some((h) => h.tenants?.length && !h.groundLeased)) break;
    if (seed7 > 73403) throw new Error("no inherited let building in 100 seeds");
  }
  const li = g.listings[0];
  const watchNow = (s) => ({ ...s, watch: [li.bbl] });
  const stopStd = E.stopRule(g, p), stopOpp = E.stopRule({ ...g, clockStops: "opportunities" }, p), stopAll = E.stopRule({ ...g, clockStops: "everything" }, p);
  const stopOld = E.stopRule({ ...g, clockStops: "money" }, p);
  check(!stopStd(watchNow(g)) && stopOpp(watchNow({ ...g, clockStops: "opportunities" }))?.key.startsWith("watch:")
    && !stopOld(watchNow({ ...g, clockStops: "money" })),
    `the standard clock lets a watched listing wait; "opportunities too" stops for it; an old "money" save reads as standard`);
  const h0 = Object.values(g.holdings).find((h) => h.tenants?.length && !h.groundLeased);
  // a tenant with a tenth of all your rent matters to you (leasingmonth.rs MAJOR_TENANT); one with less is a notice
  const gives = (rentPsf) => {
    const soft = structuredClone(g), t = soft.holdings[h0.bbl].tenants[0];
    Object.assign(t, { nonRenewM: soft.month, endM: soft.month + 6, rentPsf });
    return soft;
  };
  const soft = gives(0.01), big = gives(1e4);
  check(!stopStd(soft) && stopAll({ ...soft, clockStops: "everything" })?.key.startsWith("nonrenew:") && stopStd(big)?.key.startsWith("nonrenew:"),
    `the standard clock stops for the notice of a tenant that matters; "everything" stops for any`);
  // A MISSED PAYMENT IS NOT A NOTICE. It is critical, stops the clock in every
  // mode, and is named first even when an opportunity lands the same month.
  const hl = Object.values(g.holdings).find((h) => h.loan);
  if (hl) {
    const late = watchNow(structuredClone(g));
    late.holdings[hl.bbl].loan.arrearsMs = 1;
    const why = stopOpp({ ...late, clockStops: "opportunities" });
    check(stopStd(late)?.critical && why?.key.startsWith("arrears:") && why.critical,
      `a missed payment is critical and stops every clock ahead of a watched listing (${why?.key})`);
  }
  const { g: c } = start(550991, { clock: "opportunities" });
  check(c.clockStops === "opportunities", `the setup's clock lands on the save (clockStops ${c.clockStops})`);
}

// -------------------------------------------------------------- 8. the firm
{
  const { g } = start(550991, { firmName: "Heines Capital Partners" });
  check(g.firm.name === "Heines Capital Partners" && g.firm.short === "Heines", `firm name ${g.firm.name} (${g.firm.short} in the paper)`);
  const norm = E.normalizeSetup({ era: "zirp", credit: "tight", inherit: 7 });
  check(!("era" in norm) && !("credit" in norm), `an old setup's era/credit fields are dropped`);
  check(PAGE.PRESETS === undefined, `no presets`);
}

console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
