// WHAT A PRIVATE HOLDER SELLS FOR (holderFloor.ts; the competitor rebuild,
// step 5 PR2, design §3.1). Read only: nothing in the month calls it yet.
//
// Exact checks on the tax arithmetic: the rate tables by year; the sale's net
// inverts on every segment (no gain, the recapture slice, above it); the
// floor rises with the tax and falls with an exchange; an exempt holder's
// floor is its keep grossed up for the cost of selling; the estate table by
// year, carried into this town's money. Then a town: every holder listing
// gets a finite floor, the card says nothing private, and asking changes
// nothing in the game.
//
//   pnpm engine && node test/holder-floor.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// ------------------------------------------------------------- the tax code
{
  check(E.capGainsRate(2001) === 0.20 && E.capGainsRate(2003.2) === 0.20 && E.capGainsRate(2003.5) === 0.15 && E.capGainsRate(2012.9) === 0.15 && E.capGainsRate(2013) === 0.20,
    "capital gains: 20% to May 2003, 15% to 2012, 20% from 2013 (§1(h))");
  check(E.niitRate(2012.9) === 0 && E.niitRate(2013) === 0.038, "NIIT 3.8% from 2013 (§1411)");
  check(E.corpRate(2017.9) === 0.35 && E.corpRate(2018) === 0.21, "corporate 35% to 2017, 21% from 2018 (§11(b))");
  const ind = E.gainRates("individual", 2020), corp = E.gainRates("corporate", 2020), ex = E.gainRates("exempt", 2020);
  check(near(ind.a1, 0.288) && near(ind.a2, 0.238), "an individual in 2020: 28.8% on the recapture slice, 23.8% above it");
  check(corp.a1 === 0.21 && corp.a2 === 0.21 && ex.a1 === 0 && ex.a2 === 0, "a corporation pays its rate on all of it; an exempt holder nothing");
  check(E.taxOnGain(-5, 10, ind) === 0 && near(E.taxOnGain(4, 10, ind), 4 * 0.288) && near(E.taxOnGain(15, 10, ind), 10 * 0.288 + 5 * 0.238),
    "tax on a gain: none on a loss; the recapture slice first, then the rest");
}

// ------------------------------------------------------------- N⁻¹ round trips
{
  const c = 0.04, AB = 3_000_000, D = 2_000_000;
  let worst = 0, segs = new Set();
  for (const st of ["individual", "corporate", "exempt"]) for (const y of [2001, 2008, 2016, 2030]) {
    const r = E.gainRates(st, y);
    for (let P = 1_000_000; P <= 20_000_000; P += 250_000) {
      const N = E.netOfSale(P, c, AB, D, r);
      const back = E.priceForNet(N, c, AB, D, r);
      worst = Math.max(worst, Math.abs(back - P) / P);
      const x = P * (1 - c);
      segs.add(x <= AB ? "loss" : x <= AB + D ? "recapture" : "above");
    }
  }
  check(worst < 1e-9 && segs.size === 3, `N⁻¹(N(P)) = P on every segment (${[...segs].join(", ")}), worst ${worst.toExponential(1)}`);
  const r = E.gainRates("individual", 2020);
  let rising = true, prev = -Infinity;
  for (let P = 0; P <= 20_000_000; P += 100_000) { const N = E.netOfSale(P, c, AB, D, r); if (N < prev - 1e-6) rising = false; prev = N; }
  check(rising, "the net of a sale rises with the price (every rate is under one)");
}

// ------------------------------------------------------------- the estate law
{
  const s = { econ: { priceLevel: 1, cpi: 1 } };
  const at = (y) => E.estateTaxLaw(y, s);
  check(near(at(2000).exclusion, 675e3) && at(2000).rate === 0.55, "2000: $675K at 55% (§2010(c), §2001(c))");
  check(at(2013).rate === 0.40 && at(2010).rate === 0.35 && at(2009).rate === 0.45, "rates: 45% 2009, 35% 2010-12, 40% from 2013");
  const r2026 = at(2026).exclusion, r2040 = at(2040).exclusion;
  check(near(r2026, r2040) && near(r2026, 15e6 * E.cpiAt(2000) / E.cpiAt(2026)), "2026's $15M, indexed after: constant in real terms (START_YEAR dollars at a price level of 1)");
  const s2 = { econ: { priceLevel: 2, cpi: 1 } };
  check(near(E.estateTaxLaw(2026, s2).exclusion, 2 * r2026), "in a town whose prices doubled, the exclusion doubles");
  check(E.ESTATE_DUE_M === 9 && E.ESTATE_EXTENSION_M === 12, "due nine months after death (§6075(a)); twelve more if illiquid (§6161)");
  check(E.cpiAt(1913) === 9.9 && E.cpiAt(1800) === 9.9 && near(E.cpiAt(2000), 172.2), "CPI-U: the BLS annual averages, flat before 1913");
}

// ------------------------------------------------------------- statuses and kinds of money
{
  const st = (kind, name) => E.taxStatusOf({ kind, name });
  check(st("institution", "Harbor Pension Board") === "exempt" && st("institution", "Elm Endowment") === "exempt", "a pension board and an endowment are exempt (§501(a))");
  check(st("institution", "Oak Investment Trust") === "reit" && st("institution", "North Life Assurance") === "corporate", "an investment trust is a REIT; a life office a corporation");
  check(st("local", "Smith & Sons") === "individual" && st("partnership", "X Partners") === "individual" && st("estate", "Y Estate") === "estate",
    "families and partnerships are taxed as people (§701); an estate holds on a stepped-up basis (§1014)");
  const hc = (kind, name, tier = "small") => E.holderCapital({}, { kind, name, tier });
  check(hc("local", "Smith & Sons") === "private_operator" && hc("local", "Smith & Sons", "major") === "family_office"
    && hc("local", "Ward Family Holdings") === "family_office" && hc("partnership", "X Partners") === "private_operator"
    && hc("developer", "") === "developer_owner"
    && hc("institution", "Z Mutual Trust") === "pension_sma" && hc("institution", "Elm Endowment") === "core_open_end"
    && hc("institution", "Z Investment Trust") === "reit_nontraded",
    "each holder kind is a row of CAPITAL (holderLife.ts holderCapital: a partnership of named partners is an owner-operator, an endowment core money)");
}

// ------------------------------------------------------------- a town
{
  process.env.BW_SIZE = "town";
  const c = loadCity(0, E.normalizeParcels);
  const P = c.parcels;
  let g = E.firstListings(E.newGame(7919, P), P, c.bbls);
  for (let m = 0; m < 6; m++) g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
  const before = JSON.stringify(g);
  let n = 0, finite = 0, exemptOk = true, exchOk = true, lockOk = true, cardOk = true, routes = new Set();
  let oneRow = true, estates = 0;
  const deeds = [...(g.listings ?? []).map((l) => l.bbl), ...c.bbls.filter((_, i) => i % 15 === 0)];
  for (const bbl of deeds) {
    const rec = E.resolveRec(P, g, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const h = E.holderOf(g, P, bbl);
    if (!h || h.kind === "lender") continue;
    const hv = E.holderView(g, rec, bbl, h.id);
    if (!hv) continue;
    const f = E.holderFloor(g, P, h, rec, bbl, hv.view, hv.value);
    n++;
    const cap = E.holderCapital(g, h);
    if (E.holderKeep(g, h, hv.view).capital !== cap || E.holderMind(g, h).capital !== cap) oneRow = false;
    if (h.kind === "estate") { estates++; if (cap !== (E.livesOf(g, h).form === "settled" ? "private_operator" : "family_office")) oneRow = false; }
    if ([f.F, f.K, f.Ftax, f.AB, f.D].every(Number.isFinite) && f.F >= 0 && f.AB >= 0) finite++;
    routes.add(f.route);
    // F = (K + prepay)/(1 − c): the note's prepayment penalty is a cost of selling (step 8 8.14)
    if ((f.status === "exempt" || f.status === "reit") && !near(f.F, (f.K + f.prepay) / (1 - f.c))) exemptOk = false;
    // the tax floor sits at or above the untaxed floor; an exchange can only lower it
    if (f.status === "individual" || f.status === "corporate") {
      // N(K/(1-c)) = K - T(K) <= K - Tdef and N rises, so the tax floor is never under the untaxed one
      if (f.Ftax < f.K / (1 - f.c) * (1 - 1e-9) - 1e-6) lockOk = false;
      if (f.Tdef > f.taxAtK + 1e-6 || f.Tdef < 0) lockOk = false;
      if (f.F > f.Ftax + 1e-6 || (f.exchange && f.F > f.Fexch + 1e-6)) exchOk = false;
    }
    const card = E.situationCard(g, rec, bbl, h);
    const text = JSON.stringify(card);
    for (const v of [f.F, f.K, f.Ftax, f.Tdef]) if (v > 1000 && text.includes(String(Math.round(v)))) cardOk = false;
    if ("cash" in card || "F" in card || "K" in card) cardOk = false;
  }
  check(n > 10, `a town at month ${g.month}: ${n} holder deeds read`);
  check(finite === n, `every floor is finite, non-negative, on a non-negative adjusted basis (${finite}/${n})`);
  check(exemptOk, "an exempt holder's floor is its keep, plus any prepayment penalty, grossed up for the cost of selling");
  check(lockOk, "the deferred tax lies between none and the whole tax at the keep, and the tax floor is at or over the untaxed one");
  check(exchOk, "the floor is the lower of the tax route and an open exchange, never above either");
  check(cardOk, "the seller's card carries no private number (keep, floor, cash)");
  check(oneRow, `the floor and the mind read one kind of money for every holder (estates by their form: ${estates} read)`);
  check(routes.size >= 2, `more than one route binds across the town (${[...routes].join(", ")})`);
  check(JSON.stringify(g) === before, "reading the floors writes nothing to the game");
}

if (bad) { console.log(`\nholder-floor: ${bad} FAILED`); process.exit(1); }
console.log("\nholder-floor: all clear");
