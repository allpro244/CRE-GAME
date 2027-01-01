// THE DEED LEDGER — is every property dollar on the deed it belongs to?
//
//   pnpm deedledger                  two seeds, thirty years each
//   SEEDS=11 HZ=120 pnpm deedledger  a quick pass
//
// An exit reports a levered, pre-tax equity multiple and IRR read off that
// deed's own cash ledger (GameState.deedCf), which `logBooks` writes whenever
// a call site names the deed. The number is only as honest as the tagging:
// a leasing cheque booked to the firm but not to the building makes every
// exit look better than it was, and nothing on the page would show it.
//
// So this asks four questions of a bot that buys, leases, refinances,
// develops and sells for thirty years:
//
//   1. PURELY PROPERTY CATEGORIES ARE FULLY TAGGED. noi, leasing, capex and
//      dev have no firm-level source at all, so the dollars tagged to deeds
//      must EQUAL the books to the dollar.
//   2. EVERY UNTAGGED DOLLAR ELSEWHERE HAS A NAMED REASON. bought, sold,
//      borrowed, debtSvc, lpCalled and lpDistributed also carry
//      portfolio-level cash (the facility, notes, the revolver, earnest
//      money, the fund vehicle). Books = tagged + untagged, and every
//      action or entry of the month that books untagged must be on the list
//      below — a new property cheque that forgets its bbl shows up here by
//      the action or entry that booked it.
//   3. THE LEDGERS CONSERVE. Every tagged dollar is either still on an open
//      ledger or was folded into an exit; none was dropped by a deed leaving
//      the book with a cheque booked after its exit was closed.
//   4. THE OUTPUT IS REAL. At least one exit carries a finite multiple and
//      IRR, the multiple is above 1 exactly when equity back beats equity in,
//      and the IRR agrees in sign. The solver itself is checked on a known
//      series.
//
// The books and the ledgers are read before and after every action and every
// entry of the month (engine-rs month/runner.rs MONTH; test/qa/credit.rs
// `deedMonth`). What the books took and the deeds did not is what was booked
// with no deed named, and the action or entry is who booked it.
//
// A test that cannot fail is itself a fake: hand `log_books_deed` one `noi`
// without its deed (holdingsmonth.rs) and question 1 fails naming the entry.
import { fixtureEngine } from "./fixture-engine.mjs";
import { trustPartner } from "./partner.mjs";
import { permittedUse } from "./permitted-use.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity, appWhere } = await import(join(HERE, "city.mjs"));

process.env.BW_SIZE ??= "hamlet";   // the tags are the same on every map, and a small one plays its months fastest
const city = loadCity(0, E.normalizeParcels);
const { parcels: P0, adjacency, bbls } = city;
const SEEDS = (process.env.SEEDS ?? "550991,12007,73303").split(",").map(Number);
const HZ = Number(process.env.HZ ?? 360);
const M = (n) => `$${(n / 1e6).toFixed(3)}M`;

const PURE = ["noi", "leasing", "capex", "dev"];
const MIXED = ["bought", "sold", "borrowed", "debtSvc", "lpCalled", "lpDistributed"];
const SIGN = { noi: 1, sold: 1, borrowed: 1, lpCalled: 1, debtSvc: -1, leasing: -1, capex: -1, dev: -1, bought: -1, lpDistributed: -1 };

// WHERE UNTAGGED CASH IS ALLOWED TO COME FROM, by category and the action or
// entry of the month that books it. Each is portfolio-level by construction,
// not one building's cash. Anything not on this list fails.
const ALLOWED = {
  bought: {},
  sold: {
    tickTrustNote: "the wound-down fund's note paid to the sponsor: no deed",
    reviewTape: "a foreclosed deed's surplus from the desk's REO sale (tapetalk.rs settle_reo): the deed left the book at the foreclosure",
    executePurchase: "the same surplus, on an REO you buy back yourself (purchase.rs settle_reo_surplus)",
    tickPortfolios: "the same surplus, on an REO sold in a package",
    debtClaims: "a receiver's surplus on a crossed pool",
  },
  // Signed principal: draws +, prepayments -.
  borrowed: {
    openFacility: "the crossed facility",
    debtClaims: "the crossed facility's equity cure, sweep, matured payoff or recourse deficiency, principal repaid",
  },
  debtSvc: {
    tickLoc: "revolver interest and penalties",
    chargeFirmMonth: "interest on the firm's overdraft",
    debtClaims: "the crossed facility's monthly payment",
    openFacility: "the crossed facility's fees and the prepayment penalties of the loans it takes out",
  },
  lpCalled: {},
  lpDistributed: {},
};

let failed = false;
const fail = (msg) => { failed = true; console.log(`FAIL  ${msg}`); };

// THE PROBE: what the books took and the deeds carry, summed row by row.
//   tot       tagged dollars by category (unsigned, as the books got them)
//   untagged  "category who" -> dollars booked with no deed named
//   closed    signed ledgers folded into exits
//   dropped   signed ledgers of deeds that left the book with no exit
//   loose     what each row was let off (a dollar, and one more for each exit), added up: rounding, so it stays small
//   accrued, accruedPaid   a broker's cheque put on a deed at its exit, and the cheque that later paid it
const newProbe = (label, g) => ({ label, mark: E.deedMark(g), tot: {}, untagged: {}, closed: 0, dropped: 0, accrued: 0, accruedPaid: 0, loose: 0, exits: 0 });
/** One row: `who` moved the books and the ledgers to `now`; `closed` holds [bbl, dollars it put on a deed it closed]. */
function post(probe, who, now, closed = []) {
  const was = probe.mark;
  probe.mark = now;
  const cats = [...PURE, ...MIXED].filter((k) => now.books[k] !== was.books[k]);
  const d = Object.fromEntries(cats.map((k) => [k, now.books[k] - was.books[k]]));
  const gone = new Map(closed);
  let tagged = 0;
  for (const [b, v] of gone) { tagged += v; probe.closed += v + (was.ledgers[b] ?? 0); }
  for (const [b, v] of Object.entries(now.ledgers)) tagged += v - (gone.has(b) ? 0 : was.ledgers[b] ?? 0);
  for (const [b, v] of Object.entries(was.ledgers)) if (!(b in now.ledgers) && !gone.has(b)) probe.dropped += v;
  const owed = now.owed - was.owed;
  if (owed > 0) probe.accrued += owed; else probe.accruedPaid -= owed;
  for (const k of cats) probe.tot[k] = (probe.tot[k] ?? 0) + d[k];
  // a cost accrued at an exit is on the deed before it is in the books; the cheque that pays it is in the books alone
  probe.tot.leasing = (probe.tot.leasing ?? 0) + owed;
  let loose = cats.reduce((a, k) => a + SIGN[k] * d[k], 0) - tagged - owed;
  // an exit's totals are whole dollars, a ledger's entries cents
  if (Math.abs(loose) <= 1 + gone.size) { probe.loose += loose; probe.exits += gone.size; return; }
  const own = cats.filter((k) => ALLOWED[k]?.[who]);
  const said = `${probe.label}: ${who} booked ${M(loose)} on no deed (${cats.map((k) => `${k} ${M(d[k])}`).join(", ") || "nothing in the books"})`;
  if (!own.length) { fail(`${said}, and is not a portfolio-level source this test knows about`); return; }
  // property cash in the same row could hide behind the portfolio's
  if (cats.some((k) => PURE.includes(k))) { fail(`${said}, beside property cash it cannot be told from`); return; }
  // two portfolio-level categories in one row are told apart only when neither carries a deed's cash
  const whole = own.reduce((a, k) => a + SIGN[k] * d[k], 0);
  if (own.length > 1 && Math.abs(whole - loose) > 1) { fail(`${said}, which its own ${own.join(" and ")} do not make up`); return; }
  for (const k of own) {
    const amt = own.length > 1 ? d[k] : SIGN[k] * loose;
    if (k !== "borrowed" && (amt < -1 || amt > d[k] + 1)) fail(`${said}, more than the ${k} it booked`);
    probe.untagged[`${k} ${who}`] = (probe.untagged[`${k} ${who}`] ?? 0) + amt;
    probe.tot[k] -= amt;
  }
}
/** An action's row. A deed that exits takes its ledger with it, so the action is done again on a one-dollar ledger and
 * the exit reports what the action itself put on the deed. */
function took(probe, who, before, after, again) {
  const gone = after.exits.slice(before.exits.length).map((e) => e.bbl);
  let closed = [];
  if (gone.length) {
    const s = structuredClone(before);
    for (const b of gone) (s.deedCf ??= {})[b] = { cf: [-1e6, -1], from: -1e6 };
    closed = again(s).exits.slice(before.exits.length).map((e) => [e.bbl, e.equityOut - e.equityIn + 1]);
  }
  post(probe, who, E.deedMark(after), closed);
}

// A BROKER STILL OWED WHEN THE BUILDING GOES (leasing.ts
// settleDeedPayablesAtExit). The bot rarely leaves a commission unpaid at an
// exit, so the case is forced: one building with $50K owed to its leasing
// broker goes to the July sale (a) with a surplus for the firm — paid at the
// closing, on the deed — and (b) with nothing for the firm and no cash or line
// — accrued onto the deed at its exit, then paid when cash arrives, settling
// the accrual. Before the fix both cheques were booked to a deed whose ledger
// had closed: $50K "tagged to deeds after they left the book" each time.
{
  const forced = (seniorFrac) => {
    const parcels = JSON.parse(JSON.stringify(P0));
    let g = E.firstListings(E.newGame(12007, parcels, 25_000_000, undefined, appWhere(city)), parcels, bbls);
    // the first listing $25M of cash can close on (the tape's first need not be one)
    let li;
    for (const l of g.listings) { const r = E.buyListing(g, parcels, l.bbl, "cash"); if (!r.err && r.s.holdings[l.bbl]) { li = l; g = r.s; break; } }
    if (!li) throw new Error("no listing $25M can buy");
    const bbl = li.bbl, h = g.holdings[bbl];
    const asIs = Math.round(E.ownedHoldingValue(g, parcels, h));
    const bal = Math.round(asIs * seniorFrac);
    h.loan = {
      product: "harbor", principal: bal, balance: bal, ratePct: 6, spread: 2, ioUntilM: g.month + 36, amortYears: 30,
      maturityM: g.month + 60, monthlyPmt: Math.round((bal * 6) / 100 / 12), minDSCR: 1.2, maxLTV: 0.8, sweep: false,
      cleanQs: 0, originM: g.month - 12, origValue: asIs, prepay: "open", prepayUntilM: g.month - 1, holidayUntilM: g.month + 99,
    };
    (g.leasingPayables ??= []).push({ bbl, amount: 50_000, m: g.month });
    E.openWorkout(g, bbl, "arrears", h.loan.monthlyPmt * 3, false);
    Object.assign(g.workouts[bbl], { stage: "foreclosure", saleM: g.month - 1, accrued: 0 });
    // no cash and the line fully drawn: nothing pulls the file out of the sale
    g.cash = 0;
    const room = E.locAvailable(g, parcels);
    g.loc = { drawnTotal: 0, interestPaid: 0, ...(g.loc ?? {}), balance: (g.loc?.balance ?? 0) + room };
    const probe = newProbe(`foreclosure at ${seniorFrac * 100}% debt`, g);
    const lease0 = g.books.at(-1).leasing;
    const before = structuredClone(g);
    E.settleForeclosures(g, parcels);
    took(probe, "settleForeclosures", before, g, (s) => { E.settleForeclosures(s, parcels); return s; });
    const exited = !g.holdings[bbl] && g.exits.at(-1)?.bbl === bbl;
    const atExit = { booked: g.books.at(-1).leasing - lease0, tagged: probe.tot.leasing ?? 0, owed: structuredClone(g.leasingPayables ?? []) };
    g.cash = 5_000_000;             // the next month the firm has money
    E.settleLeasingPayables(g, parcels);
    post(probe, "settleLeasingPayables", E.deedMark(g));
    const stray = g.deedCf?.[bbl] ? g.deedCf[bbl].cf.filter((_, i) => i % 2).reduce((a, v) => a + v, 0) : 0;
    return { exited, atExit, stray, after: g.books.at(-1).leasing - lease0, owedAfter: (g.leasingPayables ?? []).length, probe };
  };
  // (a) a building worth well over its loan: where a firm outbids the lender the surplus is paid that day and settles the
  // broker with it; on the lender's own bid it waits for the REO's sale (settle_reo_surplus), so the commission accrues as in (b)
  const a = forced(0.3);
  const okA = a.exited && a.atExit.tagged === 50_000 && (a.atExit.booked === 50_000 || a.atExit.booked === 0 && a.atExit.owed.some((p) => p.accrued)) && a.stray === 0 && a.after === 50_000;
  console.log(`${okA ? "OK  " : "FAIL"}  a foreclosure on a building worth more than its loan accrues its broker at the exit (the surplus waits for the REO sale): booked ${M(a.atExit.booked)} tagged ${M(a.atExit.tagged)} at the exit, ${a.atExit.owed.length} owed, ${M(-a.stray)} on the gone deed after`);
  if (!okA) failed = true;
  const b = forced(1.1);   // (it owes more than it is worth: at 80% a firm outbids the lender, and there is a surplus)
  const accrued = b.atExit.owed.find((p) => p.accrued);
  const okB = b.exited && b.atExit.booked === 0 && b.atExit.tagged === 50_000 && accrued?.amount === 50_000
    && b.after === 50_000 && b.owedAfter === 0 && b.stray === 0 && b.probe.accruedPaid === 50_000
    && !Object.keys(b.probe.untagged).some((k) => k.startsWith("leasing"));
  console.log(`${okB ? "OK  " : "FAIL"}  a foreclosure with nothing for the firm accrues the commission onto the deed at its exit (${M(b.atExit.tagged)}), the firm still owes it (${M(accrued?.amount ?? 0)}), and the cheque a month later settles the accrual (${M(b.probe.accruedPaid)}), ${M(-b.stray)} on the gone deed`);
  if (!okB) failed = true;
}
// The solver, on a series whose answer is known.
{
  const r = E.deedIrr([0, -100, 12, 110]);
  if (r === null || Math.abs(r - 0.10) > 1e-6) {
    console.log(`FAIL  deedIrr([-100 @ m0, +110 @ m12]) = ${r}, expected 10.0%`);
    process.exit(1);
  }
  const r2 = E.deedIrr([0, -100, 1, 5, 24, 100]);
  if (r2 === null || !(r2 > 0.02 && r2 < 0.03)) {
    console.log(`FAIL  deedIrr on a 2-year hold returned ${r2}`);
    process.exit(1);
  }
  // -100, +230, -132 has two rates (10% and 20% a month): no single answer.
  if (E.deedIrr([0, -100, 1, 230, 2, -132]) !== null) {
    console.log("FAIL  deedIrr picked one of two rates for flows with two sign changes");
    process.exit(1);
  }
  if (E.deedIrr([0, -100, 12, -5]) !== null) {
    console.log("FAIL  deedIrr returned a rate for flows that never change sign");
    process.exit(1);
  }
}

let exitsAll = 0, exitsEq = 0, exitsIrr = 0, revived = 0, mezzN = 0, facN = 0, pooledExits = 0, jvN = 0, lhN = 0, paydownN = 0;
const pledgedAt = new Map();
const coverage = {};
const samples = [];

for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels, undefined, undefined, appWhere(city)), parcels, bbls);
  const START = g.cash;
  let built = false, mezzDone = false, facDone = false, jvDone = false, lhDone = false;
  const probe = newProbe(`seed ${seed}`, g);
  /** an action on `g`, its cash posted to the probe if it goes through */
  const act = (who, run) => {
    const r = run(g);
    if (!r.err) took(probe, who, g, r.s, (s) => run(s).s);
    return r;
  };

  for (let m = 0; m < HZ; m++) {
    const turn = E.deedMonth(g, parcels, bbls, adjacency);
    if (JSON.stringify(turn.first) !== JSON.stringify(probe.mark)) fail(`seed ${seed}: the books moved outside the actions and the months this test reads, before month ${m + 1}`);
    for (const [who, mark, closed] of turn.rows) post(probe, who, mark, closed);
    g = turn.s;
    // THE CONSERVE BOT — leases at market, buys on a clock with a reserve,
    // puts one crane up, sells when short, draws principal. See conserve.mjs
    // for why every threshold is a fraction of the opening balance.
    for (const loi of [...g.lois]) {
      const rec = E.resolveRec(parcels, g, loi.bbl), h = g.holdings[loi.bbl];
      if (!rec || !h) continue;
      const ask = E.managedRentPsfYr(rec, g.econ, h, loi.use) * E.staleDiscount(h.darkMs);
      const r = act("respondLOI", (s) => E.respondLOI(s, parcels, loi.id, loi.rentPsf >= ask * 0.92 ? "accept" : "pass"));
      if (!r.err) g = r.s;
    }
    if (m % 9 === 0 && g.cash > START * 0.6) {
      for (const li of [...g.listings].slice(0, 8)) {
        const rec = E.resolveRec(parcels, g, li.bbl);
        if (!rec || g.holdings[li.bbl] || rec.class === "land") continue;
        if (li.ask > E.assetValue(rec, g.econ, E.initialCondition(rec))) continue;
        let closed = false;
        for (const lev of [0.60, 0.85]) {
          const q = E.buyQuote(g, parcels, li.bbl, li.ask, "harbor", lev);
          if (q.equity > g.cash - START * 0.25) continue;
          const r = act("executePurchase", (s) => E.executePurchase(s, parcels, li.bbl, li.ask, "harbor", false, lev));
          if (!r.err) { g = r.s; closed = true; break; }
        }
        if (closed) break;
      }
    }
    if (!Object.keys(g.developments ?? {}).length && !built && g.cash > START * 0.8) {
      const lot = [...g.listings].find((li) => {
        const rec = E.resolveRec(parcels, g, li.bbl);
        return rec && rec.class === "land" && !g.holdings[li.bbl] && li.ask < g.cash * 0.25;
      });
      if (lot) {
        const r = act("executePurchase", (s) => E.executePurchase(s, parcels, lot.bbl, lot.ask, "cash", false, 1));
        if (!r.err) g = r.s;
      }
      const dirt = Object.keys(g.holdings).find((b) => {
        const rec = E.resolveRec(parcels, g, b);
        return rec && rec.class === "land" && !g.developments[b] && !g.holdings[b].sale;
      });
      if (dirt) {
        const use = permittedUse(E, E.resolveRec(parcels, g, dirt), g.econ, ["office"]);
        const d = use ? act("startDevelopment", (s) => E.startDevelopment(s, parcels, dirt, use, 4)) : { err: "zoning" };
        if (!d.err) { g = d.s; built = true; }
      }
    }
    // SELL ON A CLOCK TOO. Conserve's bot only sells when short, which leaves
    // most runs with no exit to read a multiple off. Every four years the
    // longest-held standing building goes on the market.
    const sellClock = m > 0 && m % 48 === 0;
    if (g.cash < 1_200_000 || sellClock) {
      const own = Object.keys(g.holdings)
        .filter((b) => !g.holdings[b].sale && !g.developments[b] && !g.merged?.[b])
        .sort((a, b) => g.holdings[a].boughtM - g.holdings[b].boughtM);
      if (own.length > 1) {
        const bbl = own[0];
        const rec = E.resolveRec(parcels, g, bbl);
        if (rec) {
          const r = act("listForSale", (s) => E.listForSale(s, parcels, bbl, Math.round(E.assetValue(rec, g.econ, E.initialCondition(rec)) * 0.92)));
          if (!r.err) g = r.s;
        }
      }
    }
    for (const bbl of Object.keys(g.holdings)) {
      const off = g.holdings[bbl]?.sale?.offer;
      if (off) {
        const r = act("acceptSaleOffer", (s) => E.acceptSaleOffer(s, parcels, bbl));
        if (!r.err) g = r.s;
      }
    }
    if (m > 2 && m % 6 === 0) {
      for (const bbl of Object.keys(g.holdings)) {
        const h = g.holdings[bbl];
        const rec = E.resolveRec(parcels, g, bbl);
        if (!h || !rec || h.sale) continue;
        const desks = rec.class === "land"
          ? ["land"]
          : ((h.tenants?.length ?? 0) < 1 && rec.class !== "multifamily")
            ? []
            : ["cordage", "harbor", "savings"];
        let done = false;
        for (const desk of desks) {
          const r = act("refinance", (s) => E.refinance(s, parcels, bbl, desk, 1));
          if (!r.err) { g = r.s; done = true; break; }
        }
        if (done) break;
      }
    }
    // TWO MORE DOORS, once each: a mezzanine piece (its points, coupon and
    // balloon are deed cash) and a crossed facility (whose cash is NOT any one
    // deed's — its deeds must come out with no equity multiple at all).
    if (!mezzDone && m > 24 && m % 6 === 3) {
      for (const bbl of Object.keys(g.holdings)) {
        const mezz = (s) => E.placeMezz(s, parcels, bbl);
        let r = act("placeMezz", mezz);
        // Mezz only stacks behind a bank senior, and this bot's own refi door
        // reaches for Cordage first. Put a bank first mortgage on the deed and
        // try again; keep it only if the junior closes behind it.
        if (r.err) {
          for (const desk of ["harbor", "savings"]) {
            const first = (s) => E.refinance(s, parcels, bbl, desk, 0.6);
            const rf = first(g);
            if (rf.err) continue;
            const r2 = mezz(rf.s);
            if (r2.err) continue;
            took(probe, "refinance", g, rf.s, (s) => first(s).s);
            took(probe, "placeMezz", rf.s, r2.s, (s) => mezz(s).s);
            r = r2;
            break;
          }
        }
        if (!r.err) { g = r.s; mezzDone = true; mezzN++; break; }
      }
    }
    // (a pool takes two buildings a lender will have, and owners ask over what a building is worth to this bot (#2024), so
    // most years it holds one or none: from here it pays the ask for the cheapest it can until it has the pair)
    if (!g.facility && !facDone && m >= 150 && E.pledgeable(g, parcels).length < E.FACILITY_MIN_ASSETS) {
      const li = g.listings.filter((l) => {
        const rec = E.resolveRec(parcels, g, l.bbl);
        return rec && rec.class !== "land" && rec.bldgArea > 0 && !l.halfBuilt && !g.holdings[l.bbl] && l.ask < g.cash * 0.6;
      }).sort((a, b) => a.ask - b.ask)[0];
      if (li) {
        const r = act("executePurchase", (s) => E.executePurchase(s, parcels, li.bbl, li.ask, "cash", false, 1));
        if (!r.err) g = r.s;
      }
    }
    if (!g.facility && !facDone && m >= 150 && m % 12 === 0) {
      const pool = E.pledgeable(g, parcels).map((x) => x.bbl).filter((b) => !g.holdings[b].sale);
      if (pool.length >= E.FACILITY_MIN_ASSETS) {
        for (const q of E.facilityQuotes(g, parcels, pool)) {
          const r = act("openFacility", (s) => E.openFacility(s, parcels, pool, q.productId, 1));
          if (!r.err) {
            g = r.s; facDone = true; facN++;
            for (const b of pool) pledgedAt.set(`${seed}:${b}`, g.month);
            break;
          }
        }
      }
    }
    // AND THE ONE-DEED EQUITY DOORS: a minority partner in and back out
    // (jv.ts), the land sold and leased back and later bought back
    // (leasehold.ts), and a voluntary principal paydown.
    if (m > 30 && m % 12 === 5) {
      const own = Object.keys(g.holdings).filter((b) => !g.holdings[b].sale && !g.developments[b]);
      for (const bbl of own) {
        const h = g.holdings[bbl];
        if (!jvDone && !h.jv) {
          if (h.fundOwned || h.fundShare) continue;
          trustPartner(E, g, parcels, bbl, 0.25); jvDone = true; jvN++; break;
        } else if (h.jv && g.month - h.jv.sinceM >= 36) {
          const r = act("buyOutPartner", (s) => E.buyOutPartner(s, parcels, bbl));
          if (!r.err) { g = r.s; jvN++; break; }
        }
      }
      for (const bbl of own) {
        const h = g.holdings[bbl];
        if (!h) continue;
        if (!lhDone && !h.groundRentOut) {
          const r = act("sellLandLeaseBack", (s) => E.sellLandLeaseBack(s, parcels, bbl));
          if (!r.err) { g = r.s; lhDone = true; lhN++; break; }
        } else if (h.groundRentOut && g.month - h.groundRentOut.startM >= 48) {
          const r = act("buyLandBack", (s) => E.buyLandBack(s, parcels, bbl));
          if (!r.err) { g = r.s; lhN++; break; }
        }
      }
      // (its own buildings carry mortgages bigger than their land, and nobody buys land for more than the whole property is
      // worth or for a rent it does not earn (leasehold.rs leasehold_quote): so it buys one for cash whose land will sell)
      if (!lhDone && m >= 100) {
        const on = g.listings.filter((l) => {
          const rec = E.resolveRec(parcels, g, l.bbl);
          return rec && rec.class !== "land" && rec.bldgArea > 0 && !l.halfBuilt && !g.holdings[l.bbl] && l.ask < g.cash * 0.6;
        }).sort((a, b) => a.ask - b.ask);
        for (const li of on) {
          const tried = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
          if (tried.err || !E.leaseholdQuote(tried.s, parcels, li.bbl).ok) continue;
          const b = act("executePurchase", (s) => E.executePurchase(s, parcels, li.bbl, li.ask, "cash", false, 1));
          if (b.err) continue;
          g = b.s;
          const r = act("sellLandLeaseBack", (s) => E.sellLandLeaseBack(s, parcels, li.bbl));
          if (!r.err) { g = r.s; lhDone = true; lhN++; }
          break;
        }
      }
      for (const bbl of own) {
        const h = g.holdings[bbl];
        if (!h?.loan || h.loan.balance < 400_000 || g.cash < START * 0.5) continue;
        const r = act("paydownLoan", (s) => E.paydownLoan(s, parcels, bbl, 100_000));
        if (!r.err) { g = r.s; paydownN++; break; }
      }
    }
    // A thirty-year probe must not stop at a game over — every later month
    // would be a copy of the one it died in (CLAUDE.md, the frozen world).
    // The cash is minted, which is fine HERE and nowhere else: this file
    // checks the tagging of the books, not the cash identity (conserve does).
    if (g.gameOver) { g = { ...g, gameOver: null, cash: START, insolventMs: 0, underwaterMs: 0 }; revived++; }
  }

  // ---- 1 & 2: tagged against the books ------------------------------------
  const books = {};
  for (const y of g.books ?? []) for (const k of Object.keys(SIGN)) books[k] = (books[k] ?? 0) + (y[k] ?? 0);
  console.log(`\nseed ${seed} · month ${g.month} · ${Object.keys(g.holdings).length} held · ${g.exits.length} exits`);
  console.log(`  category        books        tagged     untagged`);
  // A COST ACCRUED ONTO A DEED AT ITS EXIT (types.ts accrueToDeed: a leasing
  // commission still owed when a foreclosure took the building) is tagged the
  // day the deed leaves and booked the day the firm pays it, through a cheque
  // that names no deed. Until it is paid, tagged runs ahead of the books by
  // exactly what is still owed on those payables — no more.
  const stillOwed = (g.leasingPayables ?? []).filter((p) => p.accrued).reduce((a, p) => a + p.amount, 0);
  // post() is the check: every row's change in the books is on a deed or on the list above. What it let off each row as
  // rounding is held to rounding over the whole run too.
  if (Math.abs(probe.loose) > 1 + probe.exits) fail(`seed ${seed}: ${probe.loose.toFixed(2)} dollars booked on no deed, a little at a time, over ${probe.exits} exits`);
  for (const k of [...PURE, ...MIXED]) {
    const b = books[k] ?? 0, t = probe.tot[k] ?? 0;
    console.log(`  ${k.padEnd(10)}${M(b).padStart(13)}${M(t).padStart(13)}${M(b - t).padStart(13)}`);
    coverage[k] = (coverage[k] ?? 0) + Math.abs(t);
  }
  if (probe.accrued) {
    console.log(`  leasing accrued at exits ${M(probe.accrued)} (commissions owed when a foreclosure took the building); settled since ${M(probe.accruedPaid)}, still owed ${M(stillOwed)}`);
  }
  const src = Object.entries(probe.untagged).filter(([kw]) => MIXED.includes(kw.split(" ")[0]));
  if (src.length) console.log(`  untagged by: ${src.map(([kw, a]) => `${kw} ${M(a)}`).join(" · ")}`);

  // ---- 3: the ledgers conserve --------------------------------------------
  let signedTagged = 0;
  for (const [k, v] of Object.entries(probe.tot)) signedTagged += (SIGN[k] ?? 0) * v;
  let open = 0, entries = 0;
  for (const l of Object.values(g.deedCf ?? {})) {
    for (let i = 1; i < l.cf.length; i += 2) open += l.cf[i];
    entries += l.cf.length / 2;
  }
  const resid = signedTagged - (probe.closed + probe.dropped + open);
  console.log(`  ledgers: tagged ${M(signedTagged)} = closed ${M(probe.closed)} + open ${M(open)} + dropped ${M(probe.dropped)}  (resid $${resid.toFixed(2)}, ${entries} open entries)`);
  // Entries are stored to the cent; the tolerance is that rounding and no more.
  if (Math.abs(resid) > 5) fail(`seed ${seed}: the deed ledgers lost $${resid.toFixed(2)} against what was tagged`);
  if (Math.abs(probe.dropped) > 1) {
    fail(`seed ${seed}: ${M(probe.dropped)} was tagged to deeds after they left the book — a cheque booked after its exit was closed`);
  }

  // ---- 4: the output is real ----------------------------------------------
  for (const e of g.exits) {
    exitsAll++;
    const pm = pledgedAt.get(`${seed}:${e.bbl}`);
    if (pm !== undefined && e.soldM >= pm && e.boughtM <= pm) {
      pooledExits++;
      if (e.equityIn !== undefined) fail(`seed ${seed}: ${e.address} was in the crossed facility and still reported an equity multiple`);
    }
    if (e.equityIn === undefined) continue;
    exitsEq++;
    const mult = e.equityOut / e.equityIn;
    if (!Number.isFinite(mult) || e.equityIn <= 0) fail(`seed ${seed}: ${e.address} multiple ${mult}`);
    if ((mult > 1) !== (e.equityOut > e.equityIn)) fail(`seed ${seed}: ${e.address} multiple ${mult} disagrees with ${e.equityOut} vs ${e.equityIn}`);
    if (e.irr !== null && e.irr !== undefined) {
      if (!Number.isFinite(e.irr)) fail(`seed ${seed}: ${e.address} IRR ${e.irr}`);
      else {
        exitsIrr++;
        // Sign agreement: a deed that returned more than it took has a
        // positive rate. Allow the knife-edge where the two are within a
        // dollar of each other.
        if (Math.abs(e.equityOut - e.equityIn) > 1 && (e.irr > 0) !== (e.equityOut > e.equityIn)) {
          fail(`seed ${seed}: ${e.address} IRR ${(e.irr * 100).toFixed(2)}% disagrees in sign with ${mult.toFixed(2)}x`);
        }
      }
    }
    if (samples.length < 8) samples.push({ seed, ...e });
  }
}

console.log(`\n${"=".repeat(64)}`);
for (const e of samples) {
  console.log(`  ${String(e.seed).padEnd(7)} ${e.address.slice(0, 26).padEnd(27)} held ${((e.soldM - e.boughtM) / 12).toFixed(1).padStart(4)}y  `
    + `in ${M(e.equityIn)}  back ${M(e.equityOut)}  ${(e.equityOut / e.equityIn).toFixed(2)}x  `
    + `IRR ${e.irr == null ? "—" : (e.irr * 100).toFixed(1) + "%"}${e.forced ? "  forced" : ""}`);
}
console.log(`exits ${exitsAll} · with an equity ledger ${exitsEq} · with an IRR ${exitsIrr} · out of a crossed pool ${pooledExits} · mezz ${mezzN} · facility ${facN} · JV ${jvN} · leasehold ${lhN} · paydown ${paydownN} · bot revived ${revived}x`);
console.log(`tagged: ${[...PURE, ...MIXED].map((k) => `${k} ${coverage[k] ? "yes" : "NO"}`).join("  ")}`);
// An identity nothing exercises proves nothing. Every category must have
// carried tagged dollars somewhere in the run.
for (const k of [...PURE, ...MIXED]) if (!coverage[k]) fail(`the bot never tagged ${k}, so its tagging was not tested`);
for (const [n, what] of [[mezzN, "mezzanine"], [jvN, "a JV stake"], [lhN, "a leasehold sale"], [paydownN, "a paydown"], [facN, "a loan on several buildings"], [pooledExits, "a sale out of one"]]) {
  if (!n) fail(`the bot never exercised ${what}, so those tags were not tested`);
}
if (exitsIrr === 0) fail("no exit carried a finite IRR — the ledger was never read out");
if (failed) process.exit(1);
console.log("Every property dollar is on its deed, and every deed's ledger closed into its exit.");
