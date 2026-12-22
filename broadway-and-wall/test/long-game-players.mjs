// THREE PLAYERS FOR A LONG GAME (test/long-game.mjs). Each is a function of the state and its own small memory, with no
// dice and no clock of its own, so a run reloaded with the same memory plays the same months. None of them is meant to be
// good at the game: they walk the ledger, and a player who goes broke is a result. Money thresholds are shares of the
// opening cheque (CLAUDE.md: a bot sized in dollars once owned nothing and proved nothing).

/** Try a call; keep the new state when it was not refused. Refusals are counted by their words. */
function hand(E, P, mem) {
  const did = (mem.did ??= {}), no = (mem.no ??= {});
  return (g, name, ...a) => {
    const r = E[name](g, P, ...a);
    if (r.err) { const k = `${name}: ${String(r.err).replace(/[\d$,.]+/g, "#").slice(0, 60)}`; no[k] = (no[k] ?? 0) + 1; return null; }
    did[name] = (did[name] ?? 0) + 1;
    return r.s ?? r;
  };
}
const own = (g) => Object.values(g.holdings);
const cls = (E, P, g, b) => E.resolveRec(P, g, b)?.class;

/** Letters on the desk: signed near the ask, else passed. Auto-lease answers the rest. */
function lease(E, P, g, act) {
  for (const h of own(g)) if (!h.autoLease && cls(E, P, g, h.bbl) !== "land") g = E.setAutoLease(g, P, h.bbl, true);
  for (const l of [...g.lois]) {
    if (!g.holdings[l.bbl] || !g.lois.some((x) => x.id === l.id)) continue;
    const view = l.kind === "prelease" ? E.letterView(g, P, l) : null;
    const rec = view?.rec ?? E.resolveRec(P, g, l.bbl), h = view?.h ?? g.holdings[l.bbl];
    if (!rec) continue;
    g = act(g, "respondLOI", l.id, l.rentPsf >= E.managedRentPsfYr(rec, g.econ, h, l.use) * 0.9 ? "accept" : "pass") ?? g;
  }
  return g;
}
/** A loan inside its last year is refinanced at whichever desk will write the most of what is asked. */
function rollLoans(E, P, g, act, lev, cashOut) {
  for (const h of own(g)) {
    if (!g.holdings[h.bbl] || h.sale || (g.facility?.bbls ?? []).includes(h.bbl) || g.developments[h.bbl]) continue;
    const due = h.loan ? h.loan.maturityM - g.month : null;
    if (h.loan ? !(due <= 12 || cashOut) : !cashOut) continue;
    const desks = cls(E, P, g, h.bbl) === "land" ? ["land"] : ["harbor", "savings", "cordage", "alden"];
    for (const d of desks) { const r = act(g, "refinance", h.bbl, d, lev); if (r) { g = r; break; } }
  }
  return g;
}

export const PLAYERS = {
  /** Does nothing at all. Four inherited buildings run themselves down. */
  idle: () => (g) => g,

  /** Buys income property with a moderate loan twice a year while there is cash to spare, leases it, never sells. */
  hold: (E, mem) => (g, P, open) => {
    const act = hand(E, P, mem);
    g = lease(E, P, g, act);
    if (g.month % 6 === 0) g = rollLoans(E, P, g, act, 0.8, false);
    if (g.month % 6 === 3 && g.cash > open * 0.3) {
      let best = null;
      for (const l of g.listings) {
        const rec = E.resolveRec(P, g, l.bbl);
        if (!rec || rec.class === "land" || g.holdings[l.bbl] || l.halfBuilt || l.ask > g.cash * 2) continue;
        const v = E.assetValue(rec, g.econ, E.initialCondition(rec));
        if (l.ask <= v && (!best || v / l.ask > best.k)) best = { b: l.bbl, ask: l.ask, k: v / l.ask };
      }
      if (best) for (const [desk, lev] of [["harbor", 0.6], ["savings", 0.8], ["cash", 1]]) {
        if (E.buyQuote(g, P, best.b, best.ask, desk, lev).equity > g.cash - open * 0.15) continue;
        const r = act(g, "executePurchase", best.b, best.ask, desk, false, lev);
        if (r) { g = r; break; }
      }
    }
    return g;
  },

  /**
   * Borrows all a desk will lend and builds: land loans, construction loans, cash out on whatever is finished, a fund
   * whenever investors will back one, a portfolio loan, old buildings torn down for new ones. Sells only when broke.
   */
  build: (E, mem) => (g, P, open) => {
    const act = hand(E, P, mem);
    g = lease(E, P, g, act);
    if ((!g.fund || g.fund.settled) && E.fundRaiseQuote(g).ok) { const r = E.raiseFund(g); if (!r.err) { g = r.s; mem.funds = (mem.funds ?? 0) + 1; } }
    if (g.month % 12 === 0) g = rollLoans(E, P, g, act, 1, true);
    if (g.month % 24 === 6 && !g.facility) {
      const pool = own(g).filter((h) => !h.sale && !g.developments[h.bbl] && !h.fundOwned && cls(E, P, g, h.bbl) !== "land").map((h) => h.bbl).slice(0, 5);
      const q = pool.length >= 3 && E.facilityQuotes(g, P, pool).find((x) => x.available && x.netToYou > 0);
      if (q) g = act(g, "openFacility", pool, q.productId, 1) ?? g;
    }
    // a plan on every lot owned: the use and height that earns most on its cost among those the cash can carry
    const scheme = (b, basis) => {
      const rec = E.resolveRec(P, g, b);
      if (!rec) return null;
      let best = null;
      for (const use of ["multifamily", "office", "industrial", "retail"]) {
        const top = E.maxFloorsFor(rec, 0.6, use);
        for (const fl of new Set([top, Math.ceil(top / 2), Math.min(2, top)])) {
          if (!(fl >= 1)) continue;
          const p = E.planDevelopment(g, P, b, use, fl, 0.6, "gmp", undefined, undefined, undefined, undefined, basis);
          if (!p || !(p.stabNoi > 0) || p.equityAtClose > g.cash - (basis ?? 0) * 0.5 - open * 0.05) continue;
          if (!best || p.yieldOnCost > best.y) best = { use, fl, y: p.yieldOnCost, ok: p.hurdleRatio >= 0.7 };
        }
      }
      return best?.ok ? best : null;
    };
    if (g.month % 3 === 0) {
      for (const h of own(g)) {
        if (g.developments[h.bbl] || h.sale || Object.keys(g.developments).length >= 3) continue;
        if (cls(E, P, g, h.bbl) !== "land") {
          // every ten years the oldest unlevered building comes down
          if (g.month % 120 === 60 && !h.loan && !(g.facility?.bbls ?? []).includes(h.bbl) && !mem[`razed${g.month}`]) {
            const r = act(g, "demolish", h.bbl);
            if (r) { g = r; mem[`razed${g.month}`] = 1; }
          }
          continue;
        }
        const s = scheme(h.bbl);
        if (s) g = act(g, "startDevelopment", h.bbl, s.use, s.fl, 0.6, "gmp") ?? g;
      }
      if (g.cash > open * 0.2) {
        const lots = g.listings.filter((l) => cls(E, P, g, l.bbl) === "land" && !g.holdings[l.bbl] && !l.halfBuilt && l.ask < g.cash * 0.8).sort((a, b) => a.ask - b.ask);
        const lot = lots.slice(0, 6).find((l) => scheme(l.bbl, l.ask));
        if (lot) for (const desk of ["land", "cash"]) { const r = act(g, "executePurchase", lot.bbl, lot.ask, desk, false, 1); if (r) { g = r; break; } }
        else {
          const l = g.listings.find((x) => cls(E, P, g, x.bbl) !== "land" && !x.halfBuilt && !g.holdings[x.bbl] && E.buyQuote(g, P, x.bbl, x.ask, "savings", 1).equity < g.cash * 0.6);
          if (l) g = act(g, "executePurchase", l.bbl, l.ask, "savings", false, 1) ?? g;
        }
      }
    }
    if (g.cash < open * 0.03) {
      const h = own(g).find((x) => !x.sale && !g.developments[x.bbl] && !x.fundOwned);
      if (h) g = act(g, "listForSale", h.bbl, Math.max(1, Math.round(E.ownedHoldingValue(g, P, h) * 0.95))) ?? g;
    }
    for (const h of own(g)) if (h.sale?.offer && g.cash < open * 0.1) g = act(g, "acceptSaleOffer", h.bbl) ?? g;
    return g;
  },
};
