// SIX WAYS TO PLAY — one harness, six bots, the same scanners.
//
//   pnpm engine && STYLE=landlord SEED=7919 YRS=20 node tools/playstyles.mjs
//   STYLE = landlord | flipper | developer | leverage | passive | adversarial
//
// A REPORT, NOT A GATE (playtest 2026-12-09, PLAYTEST_FINDINGS.md). Every
// player action is wrapped in `act()`, which reconciles cash against the books
// across THAT action alone (the conserve identity, Δcash == books + Δline +
// Δdeposits), so a dollar that appears or vanishes is pinned on the action
// that moved it rather than on a month. Net worth is read either side of each
// action too: an action that raises net worth by more than its own cost is a
// candidate money pump, and is logged with the numbers for a human to judge.
// The month tick is reconciled separately. Speed is timed per game year.
import { dirname, join as pjoin } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = pjoin(dirname(fileURLToPath(import.meta.url)), "..", "test");
const E = await import(pjoin(HERE, ".engine.mjs"));
const { loadCity } = await import(pjoin(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(Number(process.env.CITY ?? 0), E.normalizeParcels);

const STYLE = process.env.STYLE ?? "passive";
const SEED = Number(process.env.SEED ?? 7919);
const YRS = Number(process.env.YRS ?? 20);
const START = Number(process.env.CASH ?? 2_500_000);
const CL = ["office", "retail", "multifamily", "industrial"];
const K = (n) => (Number.isFinite(n) ? (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(2) + "M" : (n / 1e3).toFixed(0) + "K") : String(n));
const fin = (x) => typeof x === "number" && Number.isFinite(x);

// ------------------------------------------------------------- notebook
const findings = new Map();
function note(kind, key, text, ex) {
  const k = kind + "|" + key;
  const f = findings.get(k) ?? { kind, text, n: 0, ex: [] };
  f.n++; if (ex !== undefined && f.ex.length < 4) f.ex.push(ex);
  findings.set(k, f);
}
const refusals = new Map();
function refused(a, err) {
  const k = a + " :: " + String(err).replace(/\$[\d,.]+[KMB]?/g, "$X").replace(/\d+/g, "N").slice(0, 150);
  refusals.set(k, (refusals.get(k) ?? 0) + 1);
}
const counts = {};
const bump = (k) => (counts[k] = (counts[k] ?? 0) + 1);

// ------------------------------------------------------------- money identity
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"];
const OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const books = (g) => { let t = 0; for (const y of g.books ?? []) { for (const k of IN) t += y[k] ?? 0; for (const k of OUT) t -= y[k] ?? 0; } return t; };
const deps = (g) => { let d = 0; for (const h of Object.values(g.holdings ?? {})) for (const t of h.tenants ?? []) d += t.deposit ?? 0; return d; };
const liq = (g) => g.cash + (g.fund?.cash ?? 0);
const snap = (g) => ({ c: liq(g), b: books(g), l: g.loc?.balance ?? 0, d: deps(g), nb: (g.books ?? []).length });
function resid(a, b) { return (b.c - a.c) - ((b.b - a.b) + (b.l - a.l) + (b.d - a.d)); }
let nwSafe = (g) => { try { return E.netWorth(g, parcels); } catch (x) { note("BUG", "nw-threw", "netWorth threw", String(x).slice(0, 120)); return NaN; } };

let g;
/** Run one player action through the identity and the net-worth lens. */
function act(name, fn, { cost = 0 } = {}) {
  const a = snap(g); const nw0 = nwSafe(g);
  let r;
  try { r = fn(g); } catch (x) { note("BUG", "throw:" + name, `${name} threw`, String(x?.stack ?? x).split("\n").slice(0, 3).join(" | ").slice(0, 300)); return { err: "threw" }; }
  if (!r) return { err: "null" };
  const next = r.s ?? (r.holdings ? r : undefined);
  if (r.err) { refused(name, r.err); return r; }
  if (!next) return r;
  const b = snap(next);
  if (b.nb === a.nb) {
    const res = resid(a, b);
    if (Math.abs(res) > 1000) note("BUG", "leak:" + name, `${name}: cash moved without a book entry`, { m: next.month, resid: Math.round(res), dCash: Math.round(b.c - a.c), dBooks: Math.round(b.b - a.b), dLoc: Math.round(b.l - a.l), dDep: Math.round(b.d - a.d) });
  }
  const nw1 = nwSafe(next);
  if (fin(nw0) && fin(nw1)) {
    const d = nw1 - nw0;
    (nwBy[name] ??= []).push(d);
    // an action that makes the player richer on the spot, by more than 2% of net worth and $100K
    if (d > Math.max(100_000, Math.abs(nw0) * 0.02) && !["acceptBid", "acceptSaleOffer"].includes(name))
      note("PUMP?", "nwjump:" + name, `${name} raised net worth on the spot`, { m: next.month, dNW: Math.round(d), nw0: Math.round(nw0), cost });
  }
  if (!fin(next.cash)) note("BUG", "cash-nan-after:" + name, `cash not finite after ${name}`, next.month);
  g = next; bump(name);
  return r;
}
const nwBy = {};

// ------------------------------------------------------------- shared helpers
const rec = (b) => E.resolveRec(parcels, g, b);
const built = (r, h) => r && r.class !== "land" && r.bldgArea > 0 && !h?.groundLeased;
const occOf = (b) => { const r = rec(b), h = g.holdings[b]; try { return E.physicalOcc(r, h); } catch { return NaN; } };
const valOf = (h) => { try { return E.ownedHoldingValue(g, parcels, h); } catch { return NaN; } };
const LENDERS = ["harbor", "savings", "pelican", "conduit", "cordage", "agencyFixed", "ashford", "bowline"];

function bestLender(bbl, px, mode) {
  const r = rec(bbl);
  if (mode === "cash") return null;
  const list = r?.class === "land" ? ["land", "tideLand"] : LENDERS;
  let pick = null;
  for (const p of list) {
    let qq; try { qq = E.buyQuote(g, parcels, bbl, px, p, mode === "low" ? 0.5 : 1); } catch { continue; }
    if (!(qq.principal > 0)) continue;
    const score = mode === "max" ? -qq.principal : qq.allInPct;
    if (!pick || score < pick.score) pick = { p, q: qq, score };
  }
  return pick;
}
/** Work the talks: close what is agreed, chase what is close. */
function workTalks(mode) {
  for (const t of Object.values(g.talks ?? {})) {
    if (t.agreed) {
      const px = t.agreedPrice ?? t.theirPrice;
      const pick = bestLender(t.bbl, px, mode);
      let r = pick ? act("closeDeal", (s) => E.closeDeal(s, parcels, t.bbl, pick.p, mode === "low" ? 0.5 : 1)) : { err: "no lender" };
      if (r.err) r = act("closeDeal", (s) => E.closeDeal(s, parcels, t.bbl, "cash", 1));
      if (r.err) act("walkAway", (s) => E.walkAway(s, parcels, t.bbl));
      else { buys.push({ m: g.month, bbl: t.bbl, px, cls: rec(t.bbl)?.class, lender: pick?.p ?? "cash", ltv: pick ? pick.q.principal / px : 0 }); }
    } else if (t.final) {
      if (t.theirPrice / Math.max(1, t.yourPrice) - 1 < 0.06) act("acceptCounter", (s) => E.acceptCounter(s, parcels, t.bbl));
      else act("walkAway", (s) => E.walkAway(s, parcels, t.bbl));
    } else if (t.round >= 2) act("acceptCounter", (s) => E.acceptCounter(s, parcels, t.bbl));
    else act("negotiate", (s) => E.negotiate(s, parcels, t.bbl, Math.round((t.yourPrice + t.theirPrice) / 2)));
  }
}
function answerLetters(minRel = 0.9) {
  for (const loi of [...(g.lois ?? [])]) {
    const r = rec(loi.bbl), h = g.holdings[loi.bbl];
    if (!r || !h) continue;
    let mk; try { mk = E.managedRentPsfYr(r, g.econ, h, loi.use); } catch { mk = E.marketRentPsfYr(r, g.econ, h.condition); }
    const rel = loi.rentPsf / mk;
    if (!fin(rel)) note("BUG", "loi-rel-nan", "LOI against a non-finite market rent", { m: g.month, bbl: loi.bbl, rent: loi.rentPsf, mk });
    const action = rel >= minRel || loi.countered ? "accept" : rel >= 0.7 ? "counter" : "pass";
    const counter = action === "counter" ? { rentPsf: Math.round(mk * 100) / 100, tiPsf: Math.max(0, loi.tiPsf - 5) } : undefined;
    act("respondLOI:" + action, (s) => E.respondLOI(s, parcels, loi.id, action, false, counter));
  }
  for (const a of g.asks ?? []) act("answerAsk", (s) => E.answerAsk(s, parcels, a.id, "grant"));
}
function workSales(minFrac = 0.94) {
  for (const h of Object.values(g.holdings)) {
    if (!h.sale) continue;
    const s0 = h.sale;
    if (s0.offer && !s0.offer.countered) {
      if (s0.offer.price >= s0.ask * minFrac) { const pre = { basis: h.costBasis, val: valOf(h) }; const r = act("acceptSaleOffer", (s) => E.acceptSaleOffer(s, parcels, h.bbl)); if (!r.err) sales.push({ m: g.month, bbl: h.bbl, px: s0.offer.price, ...pre, listed: s0.listedM }); }
      else act("counterSale", (s) => E.counterSale(s, parcels, h.bbl, Math.round(s0.ask * 0.98)));
    } else if (s0.bids?.length) {
      const live = s0.bids.map((b, i) => ({ b, i })).filter((x) => !x.b.dropped).sort((a, b) => b.b.price - a.b.price);
      if (live.length) {
        if (live[0].b.price >= s0.ask * minFrac || (s0.round ?? 0) >= 1) { const pre = { basis: h.costBasis, val: valOf(h) }; const r = act("acceptBid", (s) => E.acceptBid(s, parcels, h.bbl, live[0].i)); if (!r.err) sales.push({ m: g.month, bbl: h.bbl, px: live[0].b.price, ...pre, listed: s0.listedM }); }
        else act("bestAndFinal", (s) => E.bestAndFinal(s, parcels, h.bbl));
      }
    } else if (g.month - s0.listedM > 15) act("delist", (s) => ({ s: E.delist(s, h.bbl) }));
  }
}
function list(h, frac = 1.02) {
  const v = valOf(h); if (!(v > 0)) return;
  act("listForSale", (s) => E.listForSale(s, parcels, h.bbl, Math.round(v * frac), "marketed"));
}
function brokerVacant() {
  for (const h of Object.values(g.holdings)) {
    const r = rec(h.bbl);
    if (built(r, h) && occOf(h.bbl) < 0.9 && !h.broker) act("setBroker", (s) => E.setBroker(s, parcels, h.bbl, true));
  }
}
function line(reserve) {
  const lim = E.locLimit(g, parcels), bal = g.loc?.balance ?? 0;
  if (g.cash < reserve * 0.3 && lim - bal > 50_000) act("drawLoc", (s) => E.drawLoc(s, parcels, Math.min(lim - bal, reserve)));
  else if (bal > 0 && g.cash > reserve * 2) act("repayLoc", (s) => E.repayLoc(s, Math.min(bal, g.cash - reserve)));
}
function listings(filter) {
  const out = [];
  for (const l of g.listings) {
    if (g.holdings[l.bbl] || !(l.ask > 0) || g.talks?.[l.bbl]) continue;
    const r = rec(l.bbl); if (!r) continue;
    let ip = null; try { ip = r.class === "land" ? null : E.inPlace(r, g, l.bbl, l.ask); } catch {}
    const x = { l, r, noi: ip?.noi ?? 0, occ: ip?.occ ?? 0, y: ip?.noi > 0 ? ip.noi / l.ask : -1, cond: E.initialCondition(r) };
    if (filter(x)) out.push(x);
  }
  return out;
}
function bid(x, frac = 0.94) { act("negotiate", (s) => E.negotiate(s, parcels, x.l.bbl, Math.round(x.l.ask * frac))); }

// ------------------------------------------------------------- the styles
const buys = [], sales = [], devs = [], renos = [], refis = [];
const STYLES = {
  passive() { /* the world runs on its own; the player only keeps the lights on */ answerLetters(0.85); },

  landlord(m) {
    answerLetters(0.92); workTalks("low"); brokerVacant(); line(400_000);
    if (m % 3 === 0 && Object.keys(g.talks ?? {}).length === 0 && g.cash > 700_000) {
      const c = listings((x) => x.r.class !== "land" && x.occ >= 0.85 && x.y > 0.05 && x.l.ask < g.cash * 1.8 && x.cond !== "obsolete").sort((a, b) => b.y - a.y)[0];
      if (c) bid(c);
    }
  },

  flipper(m) {
    answerLetters(0.88); workTalks("low"); brokerVacant(); workSales(0.95); line(300_000);
    for (const h of Object.values(g.holdings)) {
      const r = rec(h.bbl); if (!built(r, h) || h.sale) continue;
      if ((h.condition === "worn" || h.condition === "obsolete") && h.renovatingUntilM === undefined) {
        const cost = E.renovationCost(r, g.econ), v0 = valOf(h);
        if (cost < g.cash * 0.8) { const rr = act("startRenovation", (s) => E.startRenovation(s, parcels, h.bbl)); if (!rr.err) renos.push({ m: g.month, bbl: h.bbl, cost, v0, from: h.condition }); }
      } else if (h.renovatingUntilM === undefined || g.month > h.renovatingUntilM) {
        const done = renos.find((x) => x.bbl === h.bbl && !x.v1);
        if (done && g.month > (h.renovatingUntilM ?? 0)) { done.v1 = valOf(h); done.m1 = g.month; }
        if (occOf(h.bbl) >= 0.85 && g.month - h.boughtM >= 18) list(h, 1.03);
      }
    }
    if (m % 2 === 0 && Object.keys(g.talks ?? {}).length === 0 && g.cash > 500_000) {
      const c = listings((x) => x.r.class !== "land" && (x.occ < 0.7 || x.cond === "worn" || x.cond === "obsolete") && x.l.ask < g.cash * 2.2).sort((a, b) => a.l.ask / Math.max(1, a.r.bldgArea) - b.l.ask / Math.max(1, b.r.bldgArea))[0];
      if (c) bid(c, 0.9);
    }
  },

  developer(m) {
    answerLetters(0.88); workTalks("max"); brokerVacant(); workSales(0.95); line(300_000);
    const lots = Object.values(g.holdings).filter((h) => rec(h.bbl)?.class === "land");
    if (m % 3 === 0 && lots.length < 2 && Object.keys(g.talks ?? {}).length === 0) {
      const c = listings((x) => x.r.class === "land" && x.l.ask < g.cash * 0.7).sort((a, b) => (b.r.demandScore ?? 0) - (a.r.demandScore ?? 0))[0];
      if (c) bid(c, 0.95);
    }
    for (const h of lots) {
      if (g.developments[h.bbl] || h.sale) continue;
      let best = null;
      for (const use of ["office", "multifamily", "mixed", "retail", "industrial"]) {
        let maxFl; try { maxFl = E.maxFloorsFor(rec(h.bbl), 0.6, use); } catch { continue; }
        for (const fl of [Math.max(1, Math.round(maxFl * 0.5)), maxFl]) {
          let p; try { p = E.planDevelopment(g, parcels, h.bbl, use, fl, 0.6, "gmp"); } catch (x) { note("BUG", "plan-threw", "planDevelopment threw", String(x).slice(0, 160)); continue; }
          if (p && p.hurdleRatio >= 1 && (!best || p.hurdleRatio > best.p.hurdleRatio)) best = { p, use, fl };
        }
      }
      if (best && best.p.equityAtClose + best.p.pointsCost <= E.spendable(g, parcels).total * 0.9) {
        const r = act("startDevelopment", (s) => E.startDevelopment(s, parcels, h.bbl, best.use, best.fl, 0.6, "gmp"));
        if (!r.err) devs.push({ m: g.month, bbl: h.bbl, use: best.use, fl: best.fl, sf: best.p.sf, cost: best.p.costTotal, yoc: best.p.yieldOnCost, req: best.p.requiredYield, planVal: best.p.value ?? best.p.stabilizedValue });
      } else if (m % 12 === 0 && g.month - h.boughtM > 36) list(h, 1.0);
    }
    for (const d of devs) {
      if (!d.delM && !g.developments[d.bbl]) { d.delM = g.month; const h = g.holdings[d.bbl]; d.valAtDel = h ? valOf(h) : NaN; }
      if (d.delM && !d.occ85 && g.holdings[d.bbl] && occOf(d.bbl) >= 0.85) { d.occ85 = g.month; d.valStab = valOf(g.holdings[d.bbl]); }
      const h = g.holdings[d.bbl];
      if (d.occ85 && h && !h.sale && g.month - d.occ85 >= 12 && (STYLE_SELL ? true : false)) list(h, 1.02);
    }
  },

  leverage(m) {
    answerLetters(0.85); workTalks("max"); brokerVacant(); line(150_000); workSales(0.93);
    if (m % 2 === 0 && Object.keys(g.talks ?? {}).length < 2 && g.cash > 300_000) {
      const c = listings((x) => x.r.class !== "land" && x.y > 0 && x.l.ask < g.cash * 6).sort((a, b) => b.l.ask - a.l.ask)[0];
      if (c) bid(c, 0.95);
    }
    if (m % 12 === 6) for (const h of Object.values(g.holdings)) {
      const r = rec(h.bbl); if (!built(r, h) || g.developments[h.bbl]) continue;
      let q; try { q = E.refiQuotes(g, parcels, h.bbl); } catch (x) { note("BUG", "refiq-threw", "refiQuotes threw", String(x).slice(0, 160)); continue; }
      const best = q.quotes.filter((x) => x.available && x.maxProceeds > 0).map((x) => ({ x, net: x.maxProceeds - q.payoff - Math.round(x.maxProceeds * x.points) })).sort((a, b) => b.net - a.net)[0];
      if (best && best.net > 150_000) { const rr = act("refinance", (s) => E.refinance(s, parcels, h.bbl, best.x.id, 1)); if (!rr.err) refis.push({ m: g.month, bbl: h.bbl, net: best.net, ltv: best.x.ltvAtMax, val: q.value }); }
    }
    // sell into a peak
    if (m % 12 === 3 && (g.econ.phase === "peak")) for (const h of Object.values(g.holdings)) if (!h.sale && built(rec(h.bbl), h) && g.month - h.boughtM > 36 && valOf(h) > h.costBasis * 1.2) list(h, 1.02);
  },

  adversarial(m) {
    answerLetters(0.6); workTalks("max"); line(200_000); workSales(0.5);
    // A: buy then flip at once — a round trip should cost money (fees, tax, spread)
    if (m % 6 === 0 && Object.keys(g.talks ?? {}).length === 0 && g.cash > 400_000) {
      const c = listings((x) => x.r.class !== "land" && x.l.ask < g.cash * 3).sort((a, b) => a.l.ask - b.l.ask)[0];
      if (c) bid(c, 0.85);
    }
    for (const h of Object.values(g.holdings)) {
      const r = rec(h.bbl); if (!built(r, h) || h.sale || g.developments[h.bbl]) continue;
      // B: list every building at 130% of appraisal: does anyone pay it?
      if (g.month - h.boughtM === 2) list(h, 1.3);
      // C: refinance every year to the max, regardless
      if (m % 12 === 0 && g.month - h.boughtM > 6) {
        let q; try { q = E.refiQuotes(g, parcels, h.bbl); } catch { continue; }
        const best = q.quotes.filter((x) => x.available && x.maxProceeds > q.payoff).sort((a, b) => b.maxProceeds - a.maxProceeds)[0];
        if (best) { const rr = act("refinance", (s) => E.refinance(s, parcels, h.bbl, best.id, 1)); if (!rr.err) refis.push({ m: g.month, bbl: h.bbl, net: best.maxProceeds - q.payoff, ltv: best.ltvAtMax, val: q.value }); }
      }
      // D: appeal taxes every chance
      let tq; try { tq = E.taxAppealQuote(g, parcels, h.bbl); } catch {}
      if (tq && g.cash > tq.fee * 2) act("fileTaxAppeal", (s) => E.fileTaxAppeal(s, parcels, h.bbl));
      // E: renovate whatever is allowed, whenever
      if (h.renovatingUntilM === undefined && h.condition !== "excellent") act("startRenovation", (s) => E.startRenovation(s, parcels, h.bbl));
    }
    // F: draw the whole line and sit on it — does idle cash out-earn the line?
    if (m === 24) { const lim = E.locLimit(g, parcels) - (g.loc?.balance ?? 0); if (lim > 0) { const c0 = g.cash; act("drawLoc", (s) => E.drawLoc(s, parcels, lim)); lineTest = { m: g.month, drawn: g.cash - c0 }; } }
    // G: zero and negative and absurd inputs to every desk once
    if (m === 30) {
      const l = g.listings[0]; const h = Object.values(g.holdings)[0];
      if (l) for (const px of [0, -1, NaN, 1e15, 1]) { const r = act("negotiate:absurd", (s) => E.negotiate(s, parcels, l.bbl, px)); if (!r.err && px !== 1e15) note("BUG", "absurd-accepted:negotiate:" + px, `negotiate accepted price ${px}`, g.month); }
      for (const a of [0, -5e5, NaN, 1e15]) { const r = act("drawLoc:absurd", (s) => E.drawLoc(s, parcels, a)); if (!r.err) note("BUG", "absurd-accepted:drawLoc:" + a, `drawLoc accepted ${a}`, { m: g.month, cash: g.cash, loc: g.loc?.balance }); }
      for (const a of [-5e5, NaN]) { const r = act("repayLoc:absurd", (s) => E.repayLoc(s, a)); if (!r.err) note("BUG", "absurd-accepted:repayLoc:" + a, `repayLoc accepted ${a}`, { m: g.month, cash: g.cash, loc: g.loc?.balance }); }
      if (h) for (const px of [0, -1, NaN]) { const r = act("listForSale:absurd", (s) => E.listForSale(s, parcels, h.bbl, px, "marketed")); if (!r.err) note("BUG", "absurd-accepted:list:" + px, `listForSale accepted ask ${px}`, g.month); }
    }
  },
};
let lineTest = null;
const STYLE_SELL = process.env.SELL === "1";

// ------------------------------------------------------------- run
g = E.firstListings(E.newGame(SEED, parcels, START), parcels, bbls);
const open = g.cash;
console.log(`=== ${STYLE} · seed ${SEED} · ${YRS}y · cash ${K(open)} · city parcels ${bbls.length} ===`);
const t0 = Date.now(); let tY = Date.now(); const yearMs = [];
const nwPath = [], rivalsPath = [], vacPath = [], listPath = [];
let gameOvers = 0;
for (let m = 0; m < YRS * 12; m++) {
  const prev = g; const a = snap(g);
  try { g = E.advanceMonth(g, parcels, bbls, adjacency); } catch (x) { note("BUG", "advance-threw", "advanceMonth threw", String(x?.stack ?? x).split("\n").slice(0, 4).join(" | ")); break; }
  const b = snap(g);
  if (b.nb === a.nb || (b.nb === a.nb + 1)) { const res = resid(a, b); if (Math.abs(res) > 1000) note("BUG", "leak:tick", "month tick moved cash without a book entry", { m: g.month, resid: Math.round(res), dCash: Math.round(b.c - a.c), dBooks: Math.round(b.b - a.b), dLoc: Math.round(b.l - a.l), dDep: Math.round(b.d - a.d) }); }
  else note("INFO", "books-shrank", "books array changed length by more than one in a month", { m: g.month, from: a.nb, to: b.nb });
  if (g.gameOver) { gameOvers++; note("EVENT", "gameover", "game over", { m: g.month, why: String(g.gameOver?.cause ?? g.gameOver?.reason ?? JSON.stringify(g.gameOver)).slice(0, 140), cash: Math.round(g.cash), nw: Math.round(nwSafe(g)) }); g = { ...g, gameOver: null, cash: Math.max(g.cash, 0) + open }; }

  STYLES[STYLE](m);

  // ---------- scanners
  if (m % 3 === 0) {
    let v = []; try { v = E.checkInvariants(g, parcels, prev); } catch (x) { note("BUG", "inv-threw", "checkInvariants threw", String(x).slice(0, 160)); }
    for (const x of v) {
      note("BUG", "inv:" + x.code, `invariant ${x.code}`, { m: g.month, where: x.where, d: String(x.detail).slice(0, 160) });
    }
  }
  if (!fin(g.cash)) note("BUG", "cash-nan", "cash not finite", g.month);
  const e = g.econ;
  for (const c of CL) {
    if (!(e.rentIdx?.[c] > 0)) note("BUG", "rentidx:" + c, `${c} rent index not positive`, { m: g.month, r: e.rentIdx?.[c] });
    if (!(e.capRate?.[c] > 1 && e.capRate[c] < 20)) note("REALISM", "cap:" + c, `${c} cap rate outside 1-20%`, { m: g.month, cap: e.capRate?.[c] });
    const v = e.cityVac?.[c]; if (!(v >= 0 && v <= 1)) note("BUG", "vac:" + c, `${c} vacancy outside 0-1`, { m: g.month, v });
  }
  const seen = new Set();
  for (const l of g.listings) {
    if (seen.has(l.bbl)) note("BUG", "listing-dup", "same deed listed twice", { m: g.month, bbl: l.bbl }); seen.add(l.bbl);
    if (!(l.ask > 0) || !fin(l.ask)) note("BUG", "listing-ask", "listing ask not positive/finite", { m: g.month, bbl: l.bbl, ask: l.ask });
  }
  for (const h of Object.values(g.holdings)) {
    const r = rec(h.bbl);
    if (!r) { note("BUG", "holding-norec", "holding without a record", h.bbl); continue; }
    if (h.loan) {
      if (!(h.loan.balance >= -1)) note("BUG", "loan-neg", "loan balance negative", { m: g.month, bbl: h.bbl, bal: h.loan.balance });
      if (!fin(h.loan.balance)) note("BUG", "loan-nan", "loan balance not finite", { m: g.month, bbl: h.bbl });
    }
    if (built(r, h)) {
      const o = occOf(h.bbl); if (!(o >= 0 && o <= 1.0001)) note("BUG", "occ", "occupancy outside 0..1", { m: g.month, bbl: h.bbl, o });
      const v = valOf(h); if (!(v > 0)) note("BUG", "val", "owned built building valued <= 0 or NaN", { m: g.month, bbl: h.bbl, v });
      const rsf = E.rentableSf(r), tsf = h.tenants.reduce((a, t) => a + t.sf, 0);
      if (tsf > rsf * 1.001 + 50) note("BUG", "overlet", "tenants let more than rentable", { m: g.month, bbl: h.bbl, tsf, rsf });
    }
  }
  if (m % 12 === 11) {
    const ms = Date.now() - tY; tY = Date.now(); yearMs.push(ms);
    nwPath.push(nwSafe(g)); rivalsPath.push((g.rivals ?? []).length); listPath.push(g.listings.length);
    vacPath.push(CL.map((c) => ((e.cityVac?.[c] ?? NaN) * 100).toFixed(0)).join("/"));
  }
}
const nwEnd = nwSafe(g);
const out = {
  style: STYLE, seed: SEED, yrs: YRS, secs: +((Date.now() - t0) / 1000).toFixed(1),
  msPerYear: yearMs, nwPath: nwPath.map(K), nwX: +(nwEnd / open).toFixed(2), cash: K(g.cash), loc: K(g.loc?.balance ?? 0),
  holdings: Object.keys(g.holdings).length, rivals: rivalsPath, listings: listPath, vac: vacPath, gameOvers,
  counts, lineTest, buys: buys.length, sales: sales.length,
};
console.log(JSON.stringify(out));
console.log("rentIdx end", JSON.stringify(g.econ.rentIdx), "cap", JSON.stringify(g.econ.capRate), "index", g.econ.indexRate, "cpi", g.econ.cpi);
if (buys.length) console.log("buys:", buys.slice(0, 25).map((b) => `m${b.m} ${b.cls?.slice(0, 3)} ${K(b.px)} ${b.lender} ${(b.ltv * 100).toFixed(0)}%`).join(" | "));
if (sales.length) console.log("sales:", sales.slice(0, 25).map((s) => `m${s.m} ${K(s.px)} basis ${K(s.basis)} val ${K(s.val)} (${s.m - s.listed}mo)`).join(" | "));
if (renos.length) console.log("renos:", renos.slice(0, 25).map((r) => `m${r.m} ${r.from} cost ${K(r.cost)} v ${K(r.v0)}→${K(r.v1)}`).join(" | "));
if (devs.length) console.log("devs:", devs.map((d) => `m${d.m} ${d.use} ${d.fl}fl ${K(d.sf)}sf cost ${K(d.cost)} yoc ${d.yoc?.toFixed?.(2)} req ${d.req?.toFixed?.(2)} del ${d.delM ?? "-"} v@del ${K(d.valAtDel)} occ85 ${d.occ85 ?? "-"} vStab ${K(d.valStab)}`).join(" | "));
if (refis.length) console.log("refis:", refis.slice(0, 25).map((r) => `m${r.m} net ${K(r.net)} ltv ${(r.ltv * 100).toFixed(0)}% val ${K(r.val)}`).join(" | "));
const nwStats = Object.entries(nwBy).map(([k, a]) => `${k} n${a.length} sum ${K(a.reduce((x, y) => x + y, 0))} max ${K(Math.max(...a))}`);
console.log("NW change by action:", nwStats.join(" ; "));
console.log("---- findings");
for (const kind of ["BUG", "PUMP?", "REALISM", "EVENT", "INFO"]) for (const f of [...findings.values()].filter((f) => f.kind === kind).sort((a, b) => b.n - a.n)) console.log(`${kind} [${f.n}] ${f.text} ${f.ex.map((x) => JSON.stringify(x)).join(" ; ").slice(0, 500)}`);
console.log("---- refusals");
for (const [k, n] of [...refusals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`[${n}] ${k}`);
