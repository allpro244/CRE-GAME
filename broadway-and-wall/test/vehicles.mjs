import { trustPartner } from "./partner.mjs";
import { checkInvariants } from "./state-checks.mjs";
// THE RIGHT PURSE — every vehicle dollar where it belongs, every month.
//   pnpm engine && node test/vehicles.mjs
//   SEEDS=9201 HZ=60 node test/vehicles.mjs
//
// `conserve` reconciles the sponsor's cash and the fund's cash TOGETHER, so a
// dollar that lands in the wrong one of the two balances perfectly there. The
// LPs' sale proceeds paid to the sponsor, the sponsor paying the LPs' leasing:
// both invisible. invariants.ts now holds two identities that see it — the
// fund's cash is the sum of its own ledger, and what was booked to a fund deed
// is what the vehicle settled (CAPITAL_RAISING_PLAN.md §0.5, step 1).
//
// This harness walks a sponsor with a live fund through the paths that move a
// vehicle's money — buying cash and levered, leasing, capex, refinancing,
// selling, distributing, the wind-down and the buy-in — and checks both every
// month. It also asserts its own COVERAGE: every kind of vehicle flow must
// have moved, or the run proved nothing (CLAUDE.md, "an identity is only worth
// the question it was asked").
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
const HERE = dirname(fileURLToPath(import.meta.url));
import { qaEngine } from "../test/qa-engine.mjs";
const E = await qaEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, bbls: B0, adjacency } = loadCity(0, E.normalizeParcels);

const SEEDS = (process.env.SEEDS ?? "9201,9202,9203").split(",").map(Number);
const HZ = Number(process.env.HZ ?? 150);
if (![HZ,...SEEDS].every(x=>Number.isSafeInteger(x)&&x>0) || new Set(SEEDS).size!==SEEDS.length) throw Error("invalid horizon or repeated seed");
const M = (n) => `$${(n / 1e6).toFixed(3)}M`;
const KINDS = ["call", "dist", "deed", "purchase", "sale", "deposit", "buyIn"];
// Seeds each kind must move on. The buy-in is the one path a single seed's
// luck can carry (a deed underwater at the wind-down goes in kind instead), so
// it must show on two seeds where two are run, not hinge on one.
const NEED = { buyIn: 2 };
const need = (k) => Math.min(NEED[k] ?? 1, SEEDS.length);

let fails = 0;
const coverage = Object.fromEntries(KINDS.map((k) => [k, 0]));
const violations = {};

// A fund as `raiseFund` would leave it, with its ledger on.
const freshFund = (m, size) => ({
  raisedM: m, size, uncalled: Math.round(size * 0.5), cash: Math.round(size * 0.5),
  called: Math.round(size * 0.5), distributed: 0, promotePaid: 0, prefAccrued: 0,
  investEndM: m + 36, lifeEndM: m + 84, pref: 0.08, promote: 0.20, gpCommit: Math.round(size * 0.03),
  flows: { call: Math.round(size * 0.5) }, deedTagged: 0, deedSettled: 0,
});

for (const seed of SEEDS) {
  const parcels = structuredClone(P0), bbls = [...B0];
  let g = E.firstListings(E.newGame(seed, parcels, 60_000_000), parcels, bbls);
  g.fund = freshFund(0, 60_000_000); E.touched(g);
  const fundDeeds = [], own = [];
  let stake = null, refis = 0, sales = 0, months = 0, firstBad = null;

  for (let m = 0; m < HZ && !g.gameOver; m++) {
    const prev = g;
    // BUY: the vehicle buys while it is investing; the sponsor buys a couple of its own.
    if (g.month <= g.fund.investEndM && fundDeeds.length < 6 || own.length < 2) {
      for (const L of [...(g.listings ?? [])]) {
        const rec = E.resolveRec(parcels, g, L.bbl);
        if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || L.ask < 300_000 || L.ask > 9_000_000) continue;
        const toFund = g.month <= g.fund.investEndM && fundDeeds.length < 6;
        if (!toFund && own.length >= 2) break;
        g.fundSplit = toFund ? 1 : 0; E.touched(g);
        // Half the vehicle's deeds levered, so debt service, refis and balloons run through it.
        const lev = toFund && fundDeeds.length % 2 === 1;
        // First Harbor first, then the other senior lenders: since #1917 each tests a loan its own way, and on seed 9203 Harbor
        // refused all three levered buys, so the vehicle had no loan to refinance. Cash only when nobody lends.
        let r = E.executePurchase(g, parcels, L.bbl, L.ask, lev ? "harbor" : "cash", false, lev ? 0.6 : 1);
        if (lev) for (const x of E.PRODUCTS) { if (!r.err) break; if (!x.mezz && x.id !== "harbor") r = E.executePurchase(g, parcels, L.bbl, L.ask, x.id, false, 0.6); }
        if (r.err && lev) r = E.executePurchase(g, parcels, L.bbl, L.ask, "cash", false, 1);
        g.fundSplit = 0; E.touched(g);
        if (r.err || !r.s.holdings[L.bbl]) continue;
        g = r.s;
        (toFund ? fundDeeds : own).push(L.bbl);
        break;
      }
    }
    // A JV PARTNER on one of the sponsor's own deeds — its flows must stay out of the vehicle.
    if (!stake && own.length) {
      for (const b of own) {
        if (g.holdings[b].sale || g.holdings[b].jv) continue;
        trustPartner(E, g, parcels, b, 0.25); stake = b; break;
      }
    }
    // LEASE at market so NOI, TI, commissions and deposits all move.
    for (const loi of [...g.lois]) {
      const rec = E.resolveRec(parcels, g, loi.bbl), h = g.holdings[loi.bbl];
      if (!rec || !h) continue;
      const ask = E.managedRentPsfYr(rec, g.econ, h, loi.use);
      const r = E.respondLOI(g, parcels, loi.id, loi.rentPsf >= ask * 0.9 ? "accept" : "pass", true);
      if (!r.err) g = r.s;
    }
    // REFINANCE a levered fund deed once a year: loan proceeds belong to the vehicle.
    if (g.month % 12 === 6) {
      for (const b of fundDeeds) {
        const h = g.holdings[b];
        if (!h?.loan) continue;
        const { quotes } = E.refiQuotes(g, parcels, b);
        const qq = quotes.find((x) => x.available && x.maxProceeds > h.loan.balance * 1.05);
        if (!qq) continue;
        const r = E.refinance(g, parcels, b, qq.id, 1);
        if (!r.err) { g = r.s; refis++; break; }
      }
    }
    // SELL a fund deed after the investment period: proceeds belong to the vehicle.
    if (g.month > g.fund.investEndM && g.month % 6 === 0) {
      // ...all but one: the last is left for the wind-down to buy in at NAV.
      // Count only deeds NOT on the market: counting listed ones let two
      // listings overlap and both sell, so the "last" deed was sold too and the
      // buy-in never ran (2026-11-28: once the LPs' review, 73ac0b20, ended the
      // fixture's period at m24 rather than m36, all six deeds sold on every
      // seed and `buyIn` read 0/3). One deed is never listed. The levered
      // deeds go to market first, so the one kept is unlevered where the
      // vehicle has one: a deed underwater at the wind-down is never bought
      // in (it goes in kind), and on seed 9202 the deed left was a levered one
      // under its loan, so the buy-in never ran there.
      const left = fundDeeds.filter((x) => g.holdings[x]?.fundOwned);
      const unlisted = left.filter((x) => !g.holdings[x].sale)
        .sort((a, c) => (g.holdings[c].loan ? 1 : 0) - (g.holdings[a].loan ? 1 : 0));
      const b = unlisted.length > 1 ? unlisted[0] : null;
      if (b) {
        const v = E.ownedHoldingValue(g, parcels, g.holdings[b]);
        const r = E.listForSale(g, parcels, b, Math.round(v * 0.97), "marketed");
        if (!r.err) g = r.s;
      }
    }
    for (const b of fundDeeds) {
      const h = g.holdings[b];
      if (!h?.sale) continue;
      if (h.sale.offer && !(h.sale.offer.contract && !h.sale.offer.held)) {
        const r = E.acceptSaleOffer(g, parcels, b);
        if (!r.err) { g = r.s; sales++; }
      } else if (h.sale.bids?.length) {
        const i = h.sale.bids.findIndex((x) => !x.dropped);
        if (i >= 0) { const r = E.acceptBid(g, parcels, b, i); if (!r.err) { g = r.s; sales++; } }
      }
    }
    const gapOf = (x) => Math.round((x.fund?.deedTagged ?? 0) - (x.fund?.deedSettled ?? 0));
    const g0 = gapOf(prev), g1 = gapOf(g);
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    months++;
    // THE OWNERSHIP LAYER AGREES WITH TODAY'S HAND-WRITTEN CHECKS on every
    // deed, every month. This is the guard the call-site migration rests on
    // (CAPITAL_RAISING_PLAN.md §12.1a): when a file moves onto vehicles.ts,
    // any disagreement is a bug in the move.
    for (const h of Object.values(g.holdings)) {
      const fundLive = !!(h.fundOwned && g.fund && !g.fund.settled);
      const x = 1_000_000;
      const [kind, fundPurse, sponsor, vehicle, partner] = E.qaRead("vehicle",h.bbl,x);
      const want = fundLive ? "fund" : h.jv ? "jv" : "none";
      const got = kind;
      const disagree = [];
      if (got !== want) disagree.push(`vehicleOf ${got} vs ${want}`);
      if (fundPurse !== fundLive) disagree.push("purseOf");
      const share = Math.round(x * (h.jv?.share ?? 0));
      if (sponsor !== (fundLive ? 0 : x-share) || vehicle !== (fundLive ? x : 0) || partner !== share)
        disagree.push(`routeProceeds ${sponsor}/${vehicle}/${partner}`);
      if (h.jv && E.consentFor(g,h,"debt") !== "Your partner must agree to that, and has not. Buy them out first.") disagree.push("consentFor");
      if (disagree.length) {
        const k = "layer: " + disagree.join(", ").replace(/-?\d[\d,.]*/g, "N");
        violations[k] = (violations[k] ?? 0) + 1;
        if (!firstBad) firstBad = `seed ${seed} m${g.month} ${h.bbl}: ${disagree.join(", ")}`;
      }
    }
    if (process.env.DEBUG && gapOf(g) !== g1) {
      const fd = Object.values(g.holdings).filter((h) => h.fundOwned).map((h) => h.bbl);
      const was = Object.values(prev.holdings).filter((h) => h.fundOwned).map((h) => h.bbl);
      let tag = 0;
      for (const b of new Set([...fd, ...was])) {
        const cf = g.deedCf?.[b]?.cf ?? [];
        for (let i = 0; i < cf.length; i += 2) if (cf[i] === g.month) { tag += cf[i + 1]; console.log(`  deed ${b} ${g.holdings[b]?.fundOwned ? "fund" : "NOT fund now"} ledger ${cf[i + 1]}`); }
      }
      console.log(`  tagged Δ ${Math.round((g.fund.deedTagged ?? 0) - (prev.fund?.deedTagged ?? 0))} settled Δ ${Math.round((g.fund.deedSettled ?? 0) - (prev.fund?.deedSettled ?? 0))} ledger Σ ${Math.round(tag)} adv ${Math.round(g.fund.gpAdvance ?? 0)} cash ${Math.round(g.fund.cash)}`);
    }
    if (process.env.DEBUG && (g1 !== g0 || gapOf(g) !== g1)) {
      console.log(`DEBUG m${g.month}: gap after actions ${g1 - g0}, after the month ${gapOf(g) - g1}`);
      console.log("  books", JSON.stringify(g.booksMonthly?.at(-1)));
      for (const n of (g.news ?? []).filter((x) => x.q >= g.month - 1).slice(0, 6)) console.log("  news", n.text.slice(0, 160));
    }
    for (const v of checkInvariants(E, g, parcels, prev)) {
      if (v.code !== "vehicle") continue;
      const k = v.detail.replace(/-?\d[\d,.]*/g, "N").slice(0, 90);
      violations[k] = (violations[k] ?? 0) + 1;
      if (!firstBad) firstBad = `seed ${seed} m${g.month}: ${v.detail}`;
    }
  }
  if(months!==HZ || !stake || !sales || !refis) { console.error("incomplete vehicle exercise", {seed,months,stake,sales,refis}); fails++; }
  // HASH=1: the end state's fingerprint, for proving a refactor changed nothing.
  if (process.env.HASH) console.log(`HASH vehicles seed ${seed} ${createHash("sha256").update(JSON.stringify(g)).digest("hex").slice(0, 16)}`);
  const fl = g.fund?.flows ?? {};
  for (const k of KINDS) if (Math.abs(fl[k] ?? 0) > 0) coverage[k]++;
  console.log(`seed ${seed}: ${months} months · fund deeds ${fundDeeds.length} · own ${own.length} · JV ${stake ? "yes" : "no"} · refis ${refis} · sales ${sales}`
    + ` · fund ${g.fund?.settled ? "settled" : "live"} · flows ${Object.entries(fl).map(([k, v]) => `${k} ${M(v)}`).join(", ")}`);
  if (firstBad) console.log(`  first violation: ${firstBad}`);
}

const nViol = Object.values(violations).reduce((a, b) => a + b, 0);
console.log(`\nvehicle violations: ${nViol}`);
for (const [k, n] of Object.entries(violations).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${k}`);
if (nViol) fails++;
const dead = KINDS.filter((k) => coverage[k] === 0);
const thin = KINDS.filter((k) => coverage[k] > 0 && coverage[k] < need(k));
console.log(`coverage: ${KINDS.map((k) => `${k} ${coverage[k]}/${SEEDS.length}`).join(" · ")}`);
if (dead.length) { console.log(`DEAD flows (the run never moved them): ${dead.join(", ")}`); fails++; }
if (thin.length) { console.log(`THIN coverage (fewer seeds than required): ${thin.map((k) => `${k} ${coverage[k]} < ${need(k)}`).join(", ")}`); fails++; }
console.log(fails ? `\nFAIL` : `\nPASS — every vehicle dollar in the right purse, ${SEEDS.length} seeds`);
process.exit(fails ? 1 : 0);
