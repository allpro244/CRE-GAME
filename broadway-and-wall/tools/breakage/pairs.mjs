// Two moves on one building: put it in a state (bids out, under contract, letter waiting, in a package, in a portfolio loan, being
// built, in default), make a second move, then the follow-on. Prints what was allowed and what the money did. Test script only.
process.env.BW_SIZE ??= "hamlet"; process.env.BW_SEED ??= "20261207";
import { rsEngine } from "../../test/rs-engine.mjs"; import { loadCity, appWhere } from "../../test/city.mjs"; import { cashSide, gap, faults } from "./lib.mjs";
const E = await rsEngine(process.env.RS_TYPED), city = loadCity(0, E.normalizeParcels), { parcels: P, bbls: B, adjacency: A } = city;
const SEED = +(process.env.SEED ?? 5), $ = (x) => Math.round(x).toLocaleString("en-US");
let g0 = E.firstListings(E.newGame(SEED, P, 2e7, { inherit: 4 }, appWhere(city)), P, B); E.loadTown(P, A);
const go = (g, n = 1) => { for (let i = 0; i < n && !g.gameOver; i++) g = E.advanceMonth(g, P, B, A); return g; };
const own = Object.keys(g0.holdings), rec = (g, b) => E.resolveRec(P, g, b), V = (g, b) => E.ownedHoldingValue(g, P, g.holdings[b]);
console.log("own", own.map((b) => `${b} ${rec(g0, b).class} ${$(V(g0, b))} tenants ${g0.holdings[b].tenants.length} loan ${$(g0.holdings[b].loan?.balance ?? 0)}`).join(" | "));
const second = {
  demolish: (g, b) => E.demolish(g, P, b), leaseback: (g, b) => E.sellLandLeaseBack(g, P, b), buyOutTenants: (g, b) => E.buyOutTenants(g, P, b), offerGround: (g, b) => E.offerGroundLease(g, P, b, 75, "fixed"),
  refinance: (g, b) => { let r; for (const d of ["cordage", "harbor", "savings", "bowline"]) { r = E.refinance(g, P, b, d, 1); if (!r.err) return r; } return r; }, mezz: (g, b) => E.placeMezz(g, P, b), convert: (g, b) => E.startAdaptiveReuse(g, P, b, "multifamily", undefined),
  convertMixed: (g, b) => E.startAdaptiveReuse(g, P, b, "mixed", undefined), renovate: (g, b) => E.startRenovation(g, P, b), roof: (g, b) => E.startProgram(g, P, b, "roof", undefined), build: (g, b) => E.startDevelopment(g, P, b, "office", 1, 0.5, "gmp", undefined, undefined, undefined, 0.5),
  payoff: (g, b) => E.payOffLoan(g, P, b), listAgain: (g, b) => E.listForSale(g, P, b, V(g, b) * 1.3, "marketed"), delist: (g, b) => ({ s: E.delist(g, b) }), package: (g, b) => E.listPortfolio(g, P, own.filter((x) => g.holdings[x]).slice(0, 4), 5e6), facility: (g, b) => { let r; for (const d of ["savings", "bowline", "ashford", "cordage", "savings25", "savingsFloat"]) { r = E.openFacility(g, P, [b, ...own.filter((x) => x !== b && g.holdings[x])].slice(0, 4), d, 0.8); if (!r.err) return r; } return r; },
  bts: (g, b) => E.proposeBuildToSuit(g, P, b, "office", 2, 0.5, 15), spec: (g, b) => E.buildSpecSuites(g, P, b, rec(g, b).class, 3000), appeal: (g, b) => E.fileTaxAppeal(g, P, b), hold: (g, b) => ({ s: E.setLeasingHold(g, b, true) }),
};
const states = {};
{ // bids out on each building on its own
  let g = g0; for (const b of own) { const r = E.listForSale(g, P, b, Math.round(V(g, b)), "marketed"); if (!r.err) g = r.s; } g = go(g, 2);
  for (const b of own) if (g.holdings[b]?.sale?.bids?.length) (states.bids ??= []).push([g, b]);
  let c = g; for (const b of own) if (c.holdings[b]?.sale?.bids?.length) { const r = E.acceptBid(c, P, b, 0, c.holdings[b].sale.bids[0].name); if (!r.err) { c = r.s; (states.contract ??= []).push([c, b]); } }
}
{ let g = g0; const r = E.listPortfolio(g, P, own, Math.round(own.reduce((a, b) => a + V(g, b), 0) * 0.9)); if (!r.err) { g = r.s; for (let i = 0; i < 9 && !g.portfolioSale?.bids?.length; i++) g = go(g); if (g.portfolioSale?.bids?.length) states.package = own.map((b) => [g, b]); } else console.log("package:", r.err); }
{ let r; for (const d of ["savings", "bowline", "ashford", "cordage", "savings25", "savingsFloat"]) { r = E.openFacility(g0, P, own, d, 0.8); if (!r.err) break; } if (!r.err) states.facility = own.map((b) => [r.s, b]); else console.log("facility:", r.err); }
{ let g = g0; for (let i = 0; i < 30 && !(states.letter?.length >= 2); i++) { g = go(g); for (const l of g.lois) if (!(states.letter ?? []).some((x) => x[1] === l.bbl)) (states.letter ??= []).push([g, l.bbl]); } }
for (const w of ["convert", "convertMixed", "demolish"]) for (const b of own) { let g = g0; let r = w === "demolish" ? E.buyOutTenants(g, P, b) : { s: g }; if (r.err) r = { s: g }; r = second[w](r.s, b); if (!r.err) (states[w === "demolish" ? "cleared" : "converting"] ??= []).push([r.s, b]); }
const take = (name, g, b) => {
  if (name === "bids" || name === "contract") { const s = g.holdings[b]?.sale; if (!s) return null; if (s.bids?.length) return [`accept ${$(s.bids[0].price)}`, E.acceptBid(g, P, b, 0, s.bids[0].name)]; if (s.offer) return [`accept ${$(s.offer.price)}`, E.acceptSaleOffer(g, P, b)]; }
  if (name === "package") { const x = g.portfolioSale?.bids?.[0]; return x ? [`accept ${$(x.price)}`, E.acceptPortfolioBid(g, P, x.name)] : null; }
  if (name === "letter") { const l = g.lois.find((x) => x.bbl === b); return l ? [`sign ${l.kind} ${l.sf} sf`, E.respondLOI(g, P, l.id, "accept", false)] : null; }
  return null;
};
for (const [name, list] of Object.entries(states).filter(([k]) => !process.env.STATE || process.env.STATE.split(",").includes(k))) for (const [g, b] of list) {
  const k = rec(g, b).class, plainTake = take(name, g, b), w0 = E.netWorth(g, P);
  console.log(`\n== ${name}: ${b} ${k}, worth ${$(V(g, b))}, on its own: ${plainTake ? plainTake[0] + " -> " + (plainTake[1].err ?? "ok, worth " + $(E.netWorth(plainTake[1].s, P) - w0)) : "-"}`);
  for (const [n, f] of Object.entries(second)) {
    let r; try { r = f(g, b); } catch (e) { console.log(`  ${n}: THREW ${e.message.slice(0, 160)}`); continue; }
    if (r.err) { if (process.env.ALL) console.log(`  ${n}: refused: ${r.err.slice(0, 110)}`); continue; }
    const s = r.s, out = [`  ${n}: allowed, worth ${$(E.netWorth(s, P) - w0)}`]; const d = gap(cashSide(g), cashSide(s)); if (Math.abs(d) > 0.01) out.push(`LEDGER ${d}`);
    const t = take(name, s, b); if (t) out.push(`${t[0]} -> ${t[1].err ? "refused: " + t[1].err.slice(0, 90) : "ok, worth " + $(E.netWorth(t[1].s, P) - w0)}`);
    for (const [tag, q] of [["", s], [" (then taken)", t && !t[1].err ? t[1].s : null]]) { if (!q) continue; const was = new Set(faults(g, P).map((x) => x.code + x.where)); let h = q; try { for (let i = 0; i < 5; i++) { const p = h; h = go(h); const dd = gap(cashSide(p), cashSide(h)); if (Math.abs(dd) > 0.01) out.push(`LEDGER month ${dd.toFixed(2)}${tag}`); if (i === 0 || i === 4) for (const x of faults(h, P, p)) if (!was.has(x.code + x.where)) { was.add(x.code + x.where); out.push(`FAULT ${x.code} ${x.where}${tag}`); } } } catch (e) { out.push("THREW " + e.message.slice(0, 200)); } }
    console.log(out.join(" ; "));
  }
}
