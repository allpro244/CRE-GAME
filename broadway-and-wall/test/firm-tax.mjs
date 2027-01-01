// A FIRM PAYS THE TAX WHAT IT IS PAYS; A PRIVATE HOLDER PAYS AT ITS CLOSING
// (the competitor rebuild, step 5 PR11; holderfloor.rs, seller.rs gains_tax_on,
// streetloans.rs owner_closes).
//
// A firm's gains tax was a flat 25% of the price over its share of the book,
// whoever it was, and a private holder's sale paid none. Checked here, against
// the law written out by hand:
//
//   1. every kind of money maps to the entity the code taxes (a pension
//      account is exempt, a REIT pays nothing it distributes, a closed-end
//      fund is a partnership, a family's or operator's LLC passes to people,
//      a merchant builder, an owner-occupier and foreign money are
//      corporations);
//   2. on a town: a pension, a REIT and a fund pay nothing on a gain; a
//      private operator pays the depreciation it took at 25% (+3.8% from
//      2013) and the rest at the year's capital-gains rate; a corporation
//      35% before 2018 and 21% from; all on the net of selling over the
//      adjusted basis;
//   3. the settlement (gainsTax, through firmSells) charges exactly what the
//      decision reads (gainsTaxOn) and books it to x:tax;
//   4. a private holder's closing pays its tax into x:tax; an estate on its
//      stepped-up basis; a holder whose floor goes through an exchange pays
//      nothing at that closing.
//
//   pnpm engine && node test/firm-tax.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { observe } from "./journal.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const usd = (x) => `$${Math.round(x).toLocaleString("en-US")}`;
const clone = (x) => structuredClone(x);

// ------------------------------------------------------------- the town
process.env.BW_SIZE = "town";
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(4242, parcels, 60_000_000), parcels, bbls);
for (let m = 0; m < 3; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
E.sync(g);
const isBuilding = (s, b) => { const rec = E.resolveRec(parcels, s, b); return !!rec && rec.class !== "land" && rec.bldgArea > 0; };

// ------------------------------------------------------------- 1. statuses
{
  const want = {
    pension_sma: "exempt",
    core_open_end: "reit", reit_listed: "reit", reit_nontraded: "reit",
    value_add_fund: "partnership", opportunity_fund: "partnership", land_fund: "partnership",
    family_office: "individual", syndicator: "individual", private_operator: "individual", developer_owner: "individual",
    merchant_builder: "corporate", owner_user: "corporate", cross_border: "corporate",
  };
  const wrong = Object.entries(want).filter(([c, st]) => !E.capitalRow(c) || E.capitalTaxStatus(c) !== st);
  check(wrong.length === 0, `each of the ${Object.keys(want).length} kinds of money maps to its tax entity${wrong.length ? ` (wrong: ${wrong.map(([c]) => c).join(", ")})` : ""}`);
  const r = { capital: "core_open_end", name: "Harbor Realty" };
  check(E.firmTaxStatus(r) === "reit" && E.firmTaxStatus({ capital: E.institutionSource("Harbor Mutual Life") }) === "exempt"
    && E.firmTaxStatus({ ...r, mind: { capital: "private_operator" } }) === "individual",
    "a firm reads its mind's kind of money, else the kind it was founded as (an insurer's name is a separate account)");
  const zero = ["exempt", "reit", "partnership"].every((st) => { const g = E.gainRates(st, 2020); return g.a1 === 0 && g.a2 === 0; });
  const est = E.gainRates("estate", 2020);
  check(zero && Math.abs(est.a1 - 0.288) < 1e-12 && Math.abs(est.a2 - 0.238) < 1e-12,
    "a pension, a REIT and a partnership owe nothing at the entity; an estate's gain is taxed at people's rates (§641, §1411(a)(2))");
}

// ------------------------------------------------------------- 2. the firm's law, by hand
const firm = (g.rivals ?? []).find((r) => r.failedM === undefined && (r.basis ?? 0) > 0 && r.bbls.some((b) => isBuilding(g, b)));
check(!!firm, `a firm with a building on its book (${firm?.name ?? "none"})`);
if (firm) {
  const bbl = firm.bbls.find((b) => isBuilding(g, b));
  const rec = E.resolveRec(parcels, g, bbl);
  // what THIS building cost (26 USC 1012; #2091), not the firm's average deed: the price kept by deed, or, for a deed from
  // before costs were kept, its part of the rest of the book by what each is worth (IRS Publication 551)
  const cost = (() => {
    const kept = firm.costOf ?? {};
    if (kept[bbl] !== undefined) return kept[bbl];
    const rest = firm.basis - Object.values(kept).reduce((a, v) => a + v, 0);
    const others = firm.bbls.filter((b) => kept[b] === undefined), worth = others.map((b) => firm.marks?.[b]?.v ?? 0);
    return worth.every((v) => v > 0) ? rest * firm.marks[bbl].v / worth.reduce((a, v) => a + v, 0) : rest / others.length;
  })();
  const P = Math.round(cost * 3);
  const mind0 = firm.mind;
  // the law written out: the net of selling over the adjusted basis; the slice up to the depreciation taken, then the rest
  const byHand = (s, a1, a2) => {
    const c = E.streetSaleCost(1_000_000, s) / 1_000_000;
    const sale = E.lastSale(s, bbl);
    const fromM = sale ? sale.m : (firm.mind?.foundedM ?? firm.bornM ?? 0);
    const years = Math.max(0, (s.month - fromM) / 12);
    const D = E.depreciableBasis(s, rec, cost, P) * Math.min(1, years / E.deprLifeYrs(rec.class));
    const G = P * (1 - c) - (cost - D);
    return { tax: Math.round(a1 * Math.min(G, D) + a2 * Math.max(0, G - D)), D, G };
  };
  const at = (month, capital) => {
    firm.mind = { ...mind0, capital };
    const s = { ...g, month };
    const t = E.gainsTaxOn(s, firm, bbl, rec, P);
    firm.mind = mind0;
    return { s, t };
  };
  // the years a deed has been held put depreciation on it; month 120 on (2010)
  const y2005 = 60, y2010 = 120, y2015 = 180, y2017 = 215, y2019 = 230;
  for (const capital of ["pension_sma", "core_open_end", "reit_listed", "value_add_fund", "opportunity_fund", "land_fund"]) {
    const { t } = at(y2015, capital);
    if (t !== 0) check(false, `${capital} owes ${usd(t)} on a gain`);
  }
  check(["pension_sma", "core_open_end", "reit_listed", "value_add_fund", "opportunity_fund", "land_fund"].every((c) => at(y2015, c).t === 0),
    `a pension, a REIT and a fund pay nothing at the entity on a sale at three times cost (${usd(P)} against ${usd(cost)})`);
  {
    const a = at(y2010, "private_operator"), b = at(y2015, "private_operator");
    const ha = byHand(a.s, 0.25, 0.15), hb = byHand(b.s, 0.25 + 0.038, 0.20 + 0.038);
    check(ha.D > 0 && ha.G > ha.D && a.t === ha.tax,
      `a private operator in 2010: ${usd(ha.D)} of depreciation at 25%, the rest of a ${usd(ha.G)} gain at 15% = ${usd(ha.tax)} (engine ${usd(a.t)})`);
    check(b.t === hb.tax && hb.tax > ha.tax,
      `in 2015: 28.8% on the depreciation, 23.8% on the rest (NIIT from 2013) = ${usd(hb.tax)} (engine ${usd(b.t)})`);
    const fam = at(y2015, "family_office").t, syn = at(y2015, "syndicator").t, dev = at(y2015, "developer_owner").t;
    check(fam === b.t && syn === b.t && dev === b.t, "a family office, a syndicator and a holding developer pass the gain to people the same way");
    const e = at(y2005, "private_operator");
    check(e.t === byHand(e.s, 0.25, 0.15).tax, `2005: 15% on the gain above the depreciation (§1(h), JGTRRA) = ${usd(e.t)}`);
  }
  {
    const a = at(y2017, "merchant_builder"), b = at(y2019, "merchant_builder");
    const ha = byHand(a.s, 0.35, 0.35), hb = byHand(b.s, 0.21, 0.21);
    check(a.t === ha.tax && a.t > 0, `a merchant builder in 2017 pays 35% of the whole gain: ${usd(ha.tax)} (engine ${usd(a.t)})`);
    check(b.t === hb.tax && b.t < a.t, `in 2019, 21% (TCJA): ${usd(hb.tax)} (engine ${usd(b.t)})`);
    check(at(y2019, "owner_user").t === b.t && at(y2019, "cross_border").t === b.t, "an owner-occupier and foreign money pay the corporate rate (§11, §897(a))");
  }
  {
    const { s } = at(y2015, "private_operator");
    firm.mind = { ...mind0, capital: "private_operator" };
    const loss = E.gainsTaxOn(s, firm, bbl, rec, Math.round(cost * 0.5));
    firm.mind = mind0;
    check(loss === 0, "a sale under the adjusted basis owes nothing");
  }

  // ----------------------------------------------------------- 3. the settlement charges what the decision reads
  {
    const s = clone(g);
    s.month = y2015;
    const r = s.rivals.find((x) => x.id === firm.id);
    r.mind = { ...r.mind, capital: "private_operator" };
    const want = E.gainsTaxOn(s, r, bbl, rec, P);
    const t0 = r.taxPaid ?? 0, basis0 = r.basis;
    const legs = observe(E, "firm", () => E.firmSells(s, r, bbl, P, "x:market")).legs.filter((l) => l.a === `rival:${r.id}` && l.cat === "tax" && l.cp === "x:tax");
    check(want > 0 && (r.taxPaid ?? 0) - t0 === want, `firmSells charges what gainsTaxOn read: ${usd((r.taxPaid ?? 0) - t0)} against ${usd(want)}`);
    check(legs.length === 1 && legs[0].d === -want, `...and books it to x:tax (${legs.map((l) => usd(-l.d)).join(", ") || "no leg"})`);
    check(r.basis === Math.max(0, Math.round(basis0 - cost)) && !r.bbls.includes(bbl), "what the building cost leaves the book with the deed");
  }
}

// ------------------------------------------------------------- 4. a private holder's closing
{
  const holderOfDeed = (s, b) => E.register(s, parcels).find((h) => h.id === s.streetDeedHolder?.[b]);
  const deeds = Object.keys(g.streetDeedHolder ?? {}).filter((b) => isBuilding(g, b) && !E.ownerOf(g, b) && !g.holdings[b]);
  const status = new Map(E.register(g).map((h) => [h.id, E.taxStatusOf(h)]));
  const pick = (st) => deeds.filter((b) => status.get(g.streetDeedHolder[b]) === st);
  const close = (s, b, P) => {
    const id = s.streetDeedHolder[b];
    const has = () => (s.holderCash?.[id] ?? 0) + (s.holderSaved?.[id]?.usd ?? 0);   // (its account and what it has put by)
    const cash0 = has();
    const loan = s.streetLoans?.[b];
    const costs = E.streetSaleCost(P, s);
    const payoff = loan ? Math.min(loan.balance, P - costs) : 0;
    const all = observe(E, "holder", () => E.ownerSells(s, parcels, b, P)).legs.filter((l) => l.a === `holder:${id}`);
    const legs = all.filter((l) => l.cat === "tax");
    // a loan paid off before its time costs its lender's penalty, booked as such; nothing else is left but tax
    const penalty = all.filter((l) => l.cat === "prepay").reduce((a, l) => a - l.d, 0);
    if (penalty && !(payoff > 0 && penalty > 0 && penalty < 0.1 * payoff)) check(false, `a prepayment penalty of ${usd(penalty)} on a ${usd(payoff)} loan`);
    return { paid: Math.round(cash0 + P - costs - payoff - penalty) - has(), legs };
  };

  // a family, taxed as people, with no exchange open (nothing on the tape)
  {
    const b = pick("individual")[0];
    const s = clone(g);
    s.listings = [];
    const rec = E.resolveRec(parcels, s, b), h = holderOfDeed(s, b);
    const value = E.conveyedValue(s, rec, b, false);
    const P = Math.round(value * 1.5);
    const t = E.holderSaleTax(s, parcels, h, rec, b, P);
    const bas = E.holderBasis(s, rec, b, h, value);
    const c = E.streetSaleCost(1_000_000, s) / 1_000_000;
    const G = P * (1 - c) - bas.AB;
    const r = E.gainRates("individual", E.yearOfMonth(s.month));
    const want = Math.round(r.a1 * Math.min(G, bas.D) + r.a2 * Math.max(0, G - bas.D));
    const { paid, legs } = close(s, b, P);
    check(t.route === "tax" && t.tax === want && want > 0,
      `${h.name} (${h.kind}) sells at ${usd(P)}: ${usd(G)} over its adjusted basis ${usd(bas.AB)}, ${usd(want)} of tax (engine ${usd(t.tax)})`);
    check(paid === want && legs.length === 1 && legs[0].d === -want && legs[0].cp === "x:tax",
      `the closing takes it out of the holder's account and books it to x:tax (${usd(paid)})`);
  }

  // an estate, on the basis stepped up at death
  {
    const b = pick("estate").find((x) => !E.lastSale(g, x) && g.holderExit?.[g.streetDeedHolder[x]] === undefined);
    check(!!b, `an estate holds a building that has not traded on the record (${b ?? "none"})`);
    if (b) {
      const s = clone(g);
      const rec = E.resolveRec(parcels, s, b), h = holderOfDeed(s, b);
      const value = E.conveyedValue(s, rec, b, false);
      const B = value / s.econ.cpi;
      const t0 = E.holderSaleTax(s, parcels, h, rec, b, Math.round(B));
      const P = Math.round(value * 1.5);
      const t = E.holderSaleTax(s, parcels, h, rec, b, P);
      const unstepped = E.holderBasis(s, rec, b, h, value);
      check(t.route === "estate" && Math.abs(t.AB + t.D - B) < 1, `${h.name}'s basis is the deed's value at the record's opening, ${usd(B)} (§1014), not what it was built for (${usd(unstepped.B)})`);
      check(t0.tax === 0, "an estate selling at its stepped-up value owes nothing");
      const r = E.gainRates("estate", E.yearOfMonth(s.month));
      const c = E.streetSaleCost(1_000_000, s) / 1_000_000;
      const G = P * (1 - c) - t.AB;
      const want = Math.round(r.a1 * Math.min(G, t.D) + r.a2 * Math.max(0, G - t.D));
      const { paid, legs } = close(s, b, P);
      check(t.tax === want && paid === want && legs.length === 1 && legs[0].d === -want,
        `at ${usd(P)} it pays people's rates on the gain over the step-up: ${usd(want)}, booked to x:tax (paid ${usd(paid)})`);
    }
  }

  // an exchange open on the tape: the gain rides into the replacement
  {
    let found = null;
    for (const b of pick("individual").concat(pick("corporate"))) {
      const s = clone(g);
      const rec = E.resolveRec(parcels, s, b), h = holderOfDeed(s, b);
      const hv = E.holderView(s, rec, b, h?.id);
      if (!hv) continue;
      s.listings = [{ bbl: deeds.find((x) => x !== b), ask: 1e12, listedM: s.month, expiresM: s.month + 6 }];
      const f = E.holderFloor(s, parcels, h, rec, b, hv.view, hv.value);
      if (f?.route !== "exchange") continue;
      const bare = { ...s, listings: [] };
      const P = Math.round(hv.value * 1.5);
      if (!(E.holderSaleTax(bare, parcels, h, rec, b, P).tax > 0)) continue;
      found = { s, b, h, P, untaxed: E.holderSaleTax(bare, parcels, h, rec, b, P).tax, t: E.holderSaleTax(s, parcels, h, rec, b, P) };
      break;
    }
    check(!!found, "a holder whose floor goes through an exchange once a replacement is on the tape");
    if (found) {
      const { paid, legs } = close(found.s, found.b, found.P);
      check(found.t.route === "exchange" && found.t.tax === 0 && paid === 0 && legs.length === 0,
        `${found.h.name} defers the gain (§1031): nothing paid at the closing, where with no replacement it would pay ${usd(found.untaxed)}`);
    }
  }

  // a pension board pays nothing
  {
    const b = pick("exempt")[0];
    if (b) {
      const s = clone(g);
      const rec = E.resolveRec(parcels, s, b), h = holderOfDeed(s, b);
      const t = E.holderSaleTax(s, parcels, h, rec, b, Math.round(E.conveyedValue(s, rec, b, false) * 3));
      const { paid, legs } = close(s, b, Math.round(E.conveyedValue(s, rec, b, false) * 3));
      check(t.tax === 0 && paid === 0 && legs.length === 0, `${h.name} (exempt) pays nothing on a sale at three times value`);
    }
  }
}

if (bad) { console.log(`\nfirm-tax: ${bad} FAILED`); process.exit(1); }
console.log("\nfirm-tax: all clear");
