// HOW SMART ARE THE COMPETITOR FIRMS? A battery of tests, scored the way a
// firm's own investors and the profession score a real-estate manager.
// Read only: it runs towns through the real engine (test/.engine.mjs) and
// watches; it never edits the state it advances.
//
//   pnpm -s engine                                   (rebuild the bundle first)
//   node tools/firm-iq.mjs                           QUICK: town, 3 market seeds x 20 years, 3 jobs (~10 min)
//   FULL=1 node tools/firm-iq.mjs                    FULL: town 4 seeds x 30 years + city 2 seeds x 20 years (~1-2 h)
//   SIZES=town SEEDS=3 YEARS=20 JOBS=3 node tools/firm-iq.mjs      any mix
//   CITY_SEEDS=1 ...                                 a different town per seed as well as a different market
//   OUT=tools/out/firm-iq.md  JSON=tools/out/firm-iq.json          where the report and the raw rows go
//   WORKER=town:0:15 node tools/firm-iq.mjs          one run, rows as JSON on stdout (what the jobs run)
//   RAW=dir                                          keep each run's rows in dir; REUSE=1 reads them back instead
//                                                    of running (to re-score without re-running the towns)
//   NOPROBE=1 FINGER=1 WORKER=town:0:2 ...           the run without the probes, with its fingerprint:
//                                                    compare with FINGER=1 alone to see the probes move nothing
//
// WHO JUDGES (owner, 2026-12-04). There is no referee in a market, so no price
// is graded against one number. The engine's hidden mark (value.ts
// assetValue; the comp's `mv`) is a DIAGNOSTIC: the firms cannot see it and
// nothing here steers them toward it. A firm is judged
//   EX ANTE on its own underwriting: did it pay more than its own number
//     (plans.ts firmLimit, struck on the state it saw the month it bought), and
//     does its shading move with the room;
//   EX POST and IN AGGREGATE on what its buildings did: realised unlevered
//     return against its own underwritten return (the winner's curse, by
//     bidder count) and against the market index over the same months (a
//     Kaplan-Schoar public-market-equivalent, the profession's yardstick for
//     private funds [S: Kaplan & Schoar, J. Finance 2005]).
// THE HIDDEN NUMBER IS NOT THE CEILING: the valuation test is predictive. The
// "realised value" of a deed at purchase is what actually happened to it: the
// cash its own ledger received (NOI collected on its roll less the capital and
// leasing spent on it: rivalLedger.ts DeedLedger.ni / ox) and the price a third
// party paid for it, discounted at what a TRANSACTION index returned over the
// same months (repeat sales and realised cash yields: txIndex) [D: the PME
// discount; a value that, paid, would have earned exactly the index]. No
// appraisal enters it: an index marked at the appraisal, income read off the
// appraisal's own model, or an exit at a book mark would grade the appraisal
// on itself (2026-12-05). A deed still held at the run's end has no third-party
// price, so it is shown apart and never graded. Both the firm's number and the
// appraisal are forecasts of Vr; their errors are set side by side. A firm
// whose number merely tracks the mark is average.
//
// THE INDEX is NCREIF-like: every built lot in the town, value-weighted, marked
// monthly at the engine's own appraisal (assetValue at the lot's grade, as an
// appraisal-based index is) with its market NOI (value.ts noiYr) as income,
// chain-linked [S: NCREIF NPI methodology, appraisal-based, value-weighted,
// income plus appreciation]. Levered: NFI-ODCE's average leverage, 22.4% since
// 2000 [S: NCREIF ODCE release, as firmMind.ts cites], at the loan index plus a
// commercial-mortgage spread of 1.9 points [S~: ACLI / MBA commercial mortgage
// spreads over the ten-year Treasury, 150-250 bp, mid-range].
//
// THE PROBES DO NOT MOVE THE RUN. advanceMonth clones its input (sim.ts
// cloneState), so every read is taken on the month's input state after the
// month has been run from it: a probe that writes a memo or a mark writes it
// on a state nothing reads again. NOPROBE=1 FINGER=1 proves it on any seed.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = fileURLToPath(import.meta.url);

/** The market seeds the strategy tournament and the exploit bots play (econstress.mjs H28; exploit-bots.mjs). */
const MARKET_SEEDS = [550991, 12007, 73303, 11, 22, 4242, 90210, 313, 777, 2468];
/** NFI-ODCE average leverage since 2000 [S: NCREIF ODCE release 2Q2026, cited in firmMind.ts]. */
const ODCE_LTV = 0.224;
/** Commercial mortgage spread over the ten-year, points [S~: ACLI/MBA quarterly surveys, 150-250 bp; mid]. */
const MORTGAGE_SPREAD_PP = 1.9;
/**
 * THE OPENING SETTLES IN ITS FIRST MONTH: the town re-marks itself (measured, seed 550991: the index
 * moved +7.9% in month 1 against a 1.0% monthly median after). The index starts after month WARM_M and
 * deals struck before month WARM_M + 2 are not scored [K: a measurement window, not a parameter of the game].
 */
const WARM_M = 1;

// ============================================================== the worker
if (process.env.WORKER) {
  const [size, idxS, yearsS] = process.env.WORKER.split(":");
  process.env.BW_SIZE = size;
  const { assertFreshBundle } = await import(join(ROOT, "test", "fresh.mjs"));
  assertFreshBundle();
  const E = await import(join(ROOT, "test", ".engine.mjs"));
  const { loadCity, appWhere } = await import(join(ROOT, "test", "city.mjs"));
  const idx = Number(idxS), MONTHS = 12 * Number(yearsS), seed = MARKET_SEEDS[idx % MARKET_SEEDS.length];
  const PROBE = process.env.NOPROBE !== "1";
  const c = loadCity(process.env.CITY_SEEDS === "1" ? idx : 0, E.normalizeParcels);
  const P = c.parcels;
  let g = E.firstListings(E.newGame(seed, P, undefined, undefined, appWhere(c)), P, c.bbls);
  const out = { size, seed, idx, months: MONTHS, lots: c.bbls.length, idx_: [], deals: [], comps: [], sales: [], sameMonth: [], negs: [], starts: [], fm: [], listings: [], realised: [], firms: {} };
  const kindOf = (s, r) => E.mindOf(s, r).capital;
  const isBuilt = (rec) => !!rec && rec.class !== "land" && rec.bldgArea > 0;
  const round = (x, d = 4) => Number.isFinite(x) ? +x.toFixed(d) : null;

  // ---- the index: value-weighted, every built lot, its mark and market NOI (on the month's state)
  // the same lots, valued at this month and the next: chain-linked returns need the same set; a lot
  // built or demolished between reads enters at its first mark (a new acquisition in NCREIF terms)
  const lotRead = (s, b) => {
    const rec = E.resolveRec(P, s, b);
    if (!isBuilt(rec)) return null;
    const cond = E.gradeOf(s, rec);
    const v = E.assetValue(rec, s.econ, cond);
    return v > 0 ? { v, n: E.noiYr(rec, s.econ, cond) } : null;
  };
  let lotPrev = null;
  function indexStep(s) {
    const now = new Map();
    for (const b of c.bbls) { const x = lotRead(s, b); if (x) now.set(b, x); }
    let num = 0, den = 0, V = 0, capW = 0;
    for (const [b, x] of now) {
      V += x.v;
      const rec = E.resolveRec(P, s, b);
      capW += x.v * (s.econ.capRate?.[rec.class] ?? 0);
      const p = lotPrev?.get(b);
      if (p) { num += x.v + x.n / 12; den += p.v; }
    }
    lotPrev = now;
    const h = s.econ.history?.[s.econ.history.length - 1];
    out.idx_.push({ m: s.month, rU: den > 0 ? num / den - 1 : 0, V: Math.round(V), cap: round(V > 0 ? capW / V : 0),
      caps: Object.fromEntries(Object.entries(s.econ.capRate ?? {}).map(([k, v]) => [k, round(v)])),
      vac: h?.vac ? Object.fromEntries(Object.entries(h.vac).map(([k, v]) => [k, round(v)])) : null,
      phase: s.econ.phase, cyc: round(s.econ.cycleDev), i: round(s.econ.indexRate), credit: round(s.econ.creditIdx ?? 1) });
  }

  // ---- who owns what, and what each firm deed earns, on the month's state
  const nameToRival = (s) => { const m = new Map(); for (const r of s.rivals ?? []) if (!m.has(r.name)) m.set(r.name, r); return m; };
  const open = new Map();          // bbl -> a firm deal being followed
  const buys = {};                 // firm id -> purchases so far (experience)
  function marksRead(s) {
    const mk = new Map();
    for (const r of E.livingRivals(s)) {
      const { byBbl } = E.markRival(s, P, r);
      for (const [b, x] of Object.entries(byBbl)) mk.set(b, { ...x, id: r.id });
    }
    for (const [b, d] of open) {
      const x = mk.get(b);
      if (!x) { d.exit = { m: s.month, px: d.lastV ?? 0, how: "gone" }; out.deals.push(d); open.delete(b); continue; }
      d.noi.push(Math.round(x.noi)); d.lastV = Math.round(x.v); d.lastM = s.month;
      // WHAT THE DEED ACTUALLY PAID ITS OWNER (the firm's own deed ledger, rivalLedger.ts): the NOI collected
      // less the capital and leasing spent on it, a running total read each month (DeedLedger.ni / ox). A
      // ledger stamped at a mark, pooled with partners' money or never opened by a cheque is not this deed's alone.
      const r = s.rivals.find((y) => y.id === x.id);
      const l = r?.deedCf?.[b];
      if (!l || l.stamp || l.pooled || l.from === undefined) d.ledOk = false;
      d.opc.push(l ? Math.round((l.ni ?? 0) - (l.ox ?? 0)) : (d.opc[d.opc.length - 1] ?? 0));
    }
  }

  // ---- the month's prints: firm buys underwritten on the state the firm saw, everyone's trades kept
  function tradesRead(prev, s, newComps) {
    const names = nameToRival(s);
    const player = s.firm?.short ?? "You";
    for (const cp of newComps) {
      const rec = E.resolveRec(P, s, cp.bbl);
      if (!isBuilt(rec) || !(cp.price > 0)) continue;
      const bR = names.get(cp.buyer), sR = names.get(cp.seller);
      const bk = bR ? kindOf(s, bR) : cp.buyer === player ? "player" : "other";
      const sk = sR ? kindOf(s, sR) : cp.seller === player ? "player" : cp.distress ? "distress" : "other";
      out.comps.push({ m: cp.m, bbl: cp.bbl, cls: cp.cls, sf: cp.sf ?? null, px: cp.price, mv: cp.mv ?? null, cap: cp.capRate, capAt: cp.capAt ?? null, bk, sk, b: bR?.id ?? null, s: sR?.id ?? null, dis: !!cp.distress, off: !!cp.offMarket });
      // a deed being followed that trades is closed at the price (whoever sold it)
      const was = open.get(cp.bbl);
      if (was) { was.exit = { m: cp.m, px: cp.price, how: "sale", to: bk }; out.deals.push(was); open.delete(cp.bbl); }
      // A FIRM SELLING: its own number for keeping the deed (the owner's clause, its clock on the deed)
      if (sR) {
        const rS = prev.rivals.find((x) => x.id === sR.id);
        const recS = E.resolveRec(P, prev, cp.bbl);
        let keep = null;
        if (rS && isBuilt(recS) && rS.bbls.includes(cp.bbl)) {
          try {
            const view = E.dealView(prev, recS, cp.bbl, cp.price);
            keep = view ? E.firmLimit(prev, P, rS, recS, view, { owner: true, heldM: E.deedHeldM(prev, rS, cp.bbl), endM: E.deedEndM(prev, rS, cp.bbl) })?.max ?? null : null;
          } catch { keep = null; }
        }
        const lS = prev.listings.find((l) => l.bbl === cp.bbl);
        out.sales.push({ m: cp.m, bbl: cp.bbl, firm: sR.id, kind: sk, px: cp.price, mv: cp.mv ?? null, keep: keep != null ? Math.round(keep) : null, dis: !!cp.distress, reason: lS?.reason ?? null, heldM: rS?.heldSince?.[cp.bbl] != null ? cp.m - rS.heldSince[cp.bbl] : null, stress: !!rS?.stressMs });
      }
      if (!bR) continue;
      // THE FIRM'S OWN NUMBER, on the state it saw: the month's input state (prev)
      const rP = prev.rivals.find((x) => x.id === bR.id);
      const recP = E.resolveRec(P, prev, cp.bbl);
      let lim = null, n = null, others = [], li = null, read = null;
      if (rP && recP && isBuilt(recP)) {
        li = prev.listings.find((l) => l.bbl === cp.bbl) ?? null;
        // ITS NUMBER AS ITS OWN CLOSING GATE READS IT (rivals.ts hasPlanAt): the deal view at the price,
        // with the listing's disclosed condition
        try { const view = E.dealView(prev, recP, cp.bbl, cp.price, li?.cond, li?.condIdx); lim = view ? E.firmLimit(prev, P, rP, recP, view) : null; } catch { lim = null; }
        // ITS OWN READ OF WHAT THE MARKET PAYS (plans.ts ownReadOf), where the engine has one: its forecast of
        // market value, beside its limit (what it would pay itself, at its own required return)
        if (E.ownReadOf) try { read = E.ownReadOf(prev, rP, recP, cp.bbl, cp.price, li?.cond, li?.condIdx); } catch { read = null; }
        if (li) {
          try {
            const rd = E.bidRound(prev, P, recP, { ...li, tape: true });
            n = rd.n;
            others = rd.bids.filter((x) => x.r.id !== bR.id).map((x) => Math.round(x.max)).sort((a, b) => b - a).slice(0, 3);
          } catch { n = null; }
        }
      }
      // ITS NUMBER ON THE DAY IT SIGNED: a talk it closed this month carries the W it read that month
      // (its number and cheque, firmDeals.ts firmOnListing), not the start-of-month state's
      const signedT = pruned.find((p) => p.n.state === "closed" && p.n.bbl === cp.bbl && p.n.buyer?.id === bR.id);
      const wAt = signedT?.n.priv?.W > 0 ? Math.round(signedT.n.priv.W) : null;
      const age = s.month - (bR.bornM ?? 0);
      const comps36 = (prev.comps ?? []).filter((x) => x.cls === cp.cls && x.sf > 0 && x.m >= s.month - 36).length;
      const inp = lim?.plan?.inputs;
      const d = {
        m: cp.m, bbl: cp.bbl, cls: cp.cls, firm: bR.id, kind: bk, age, prior: buys[bR.id] ?? 0, comps36,
        px: cp.price, mv: cp.mv ?? null, cap: cp.capRate, capAt: cp.capAt ?? null, sk, dis: !!cp.distress, off: !!cp.offMarket,
        max: lim ? Math.round(lim.max) : null, wAt, read: read > 0 ? Math.round(read) : null, uwR: lim ? round(lim.uw.r) : null, uwG: lim ? round(lim.uw.g) : null, uwW: lim ? round(lim.uw.w) : null,
        plan: lim?.plan?.plan ?? null, basis: inp?.basis ?? null, tgt: inp ? round(inp.target / 100) : null,
        n, others, ask: li?.ask ?? null, reserve: li?.reserve ?? null, listedM: li?.listedM ?? null,
        reason: li?.reason ?? null, receiver: !!li?.receiverFor,
        noi: [], opc: [], ledOk: true, lastV: null, lastM: cp.m,
      };
      buys[bR.id] = (buys[bR.id] ?? 0) + 1;
      if (open.has(cp.bbl)) { const w = open.get(cp.bbl); w.exit = { m: cp.m, px: cp.price, how: "sale" }; out.deals.push(w); }
      open.set(cp.bbl, d);
    }
  }

  // ---- listings: when each came, its ask against the mark (a diagnostic) and against the room's own
  // numbers (bidRound, the firms' best plans), and how long it took to go. Read on the month's input
  // state, so the room's round writes nothing the run reads; a listing posted and sold inside one month
  // is never seen at a month's end and is counted from its print (sameMonth).
  const lis = new Map(), seenBbl = new Set();
  function listingsRead(prev, newComps) {
    seenBbl.clear();
    for (const l of prev.listings ?? []) {
      if (!(l.ask > 0) || l.halfBuilt) continue;
      seenBbl.add(l.bbl);
      const key = `${l.bbl}|${l.listedM}`;
      if (lis.has(key)) continue;
      const rec = E.resolveRec(P, prev, l.bbl);
      if (!isBuilt(rec)) continue;
      const mv = E.assetValue(rec, prev.econ, E.gradeOf(prev, rec));
      let top = null, n = null;
      try { const rd = E.bidRound(prev, P, rec, { ...l, tape: true }); n = rd.n; top = rd.bids.length ? Math.round(Math.max(...rd.bids.map((x) => x.max))) : 0; } catch { top = null; }
      lis.set(key, { bbl: l.bbl, lm: l.listedM ?? prev.month, seenM: prev.month, ask: l.ask, mv: Math.round(mv), top, n, dis: !!l.distress, rcv: !!l.receiverFor, reason: l.reason ?? null, seller: l.sellerId ? "firm" : l.receiverFor ? "lender" : "holder" });
    }
    const sold = new Map(newComps.map((cp) => [cp.bbl, cp]));
    for (const [key, x] of lis) {
      const cp = sold.get(x.bbl);
      if (cp) { out.listings.push({ ...x, soldM: cp.m, px: cp.price, buyer: cp.buyer, off: !!cp.offMarket }); lis.delete(key); continue; }
      if (!(prev.listings ?? []).some((l) => l.bbl === x.bbl && (l.listedM ?? -1) === x.lm)) { out.listings.push({ ...x, soldM: null, goneM: prev.month }); lis.delete(key); }
    }
    for (const cp of newComps) {
      if (cp.offMarket || cp.sf <= 0 || seenBbl.has(cp.bbl)) continue;
      out.sameMonth.push({ m: cp.m, px: cp.price, mv: cp.mv ?? null, dis: !!cp.distress });
    }
  }

  // ---- negotiations a firm is buying in. A talk that ends is pruned in the month it ends
  // (firmDeals.ts pruneFirmNegs), so the engine's test hook (talkProbe) hands each one over as it is
  // let go, with the private reads (F, W) of the month it ended: a closed talk's are the reads it was
  // signed on, not the month before's. A walk on a listing stays in the book while the listing lives
  // (a walk for a pursuit resumes on the same line), so a walk is scored when it is let go, as what
  // it was then. A talk that vanishes unseen (none should) falls back to its last snapshot.
  const negSeen = new Map();
  const TERMINAL = new Set(["closed", "sold-elsewhere", "expired", "walked"]);
  const pruned = [];
  if (PROBE && E.talkProbe) E.talkProbe.on = (n, m) => { if (n.buyer?.k === "firm") pruned.push({ n: JSON.parse(JSON.stringify(n)), m }); };
  const privOf = (p) => p ? { F: p.F, L: p.L, G: p.G, W: p.W, Tb: p.Tb } : null;
  function negsRead(s, newComps) {
    const live = new Set();
    const sold = new Map(newComps.map((cp) => [cp.bbl, cp]));
    const names = nameToRival(s);
    const finish = (snap, state, px, why) => {
      const r = s.rivals.find((x) => x.id === snap.firm);
      out.negs.push({ ...snap, state, why: why ?? snap.why ?? null, px: px ?? null, endM: s.month, kind: r ? kindOf(s, r) : null });
    };
    const snapOf = (n, prevSnap) => {
      const priv = n.priv ?? prevSnap?.priv ?? null;
      const signed = n.state === "psa" || n.state === "closed";
      return { id: n.id, bbl: n.bbl, via: n.via, firm: n.buyer.id, seller: n.seller?.k, clock: n.clock, t0: n.t0, T: Number.isFinite(n.T) ? n.T : null, openedM: n.openedM, A0: n.A0, why: n.why ?? null,
        priv: n.priv ? privOf(n.priv) : prevSnap?.priv ?? null,
        offers: n.offers.length, psa: n.psa?.price ?? prevSnap?.psa ?? null,
        // the month of the buyer's last offer: a buyer with none in the talk's last live month had left the room
        bidM: [...n.offers].reverse().find((o) => o.by === "buyer")?.m ?? null,
        // the read the price was agreed on: the month the contract is first seen signed (privAt) and the read before (privPre)
        privAt: prevSnap?.privAt ?? (signed && priv ? privOf(priv) : null),
        privPre: prevSnap?.privPre ?? (signed ? prevSnap?.priv ?? null : null) };
    };
    // the talks let go this month, as they ended
    const gone = new Map();
    for (const { n } of pruned.splice(0)) if (isBuilt(E.resolveRec(P, s, n.bbl))) gone.set(`${n.id}|${n.openedM}`, n);
    for (const n of Object.values(s.negs ?? {})) {
      if (n.buyer?.k !== "firm") continue;
      // buildings only, as every other test here (a lot's floor and limit are another market's)
      if (!isBuilt(E.resolveRec(P, s, n.bbl))) continue;
      const key = `${n.id}|${n.openedM}`;
      const snap = snapOf(n, negSeen.get(key));
      live.add(key);
      // a walk on a live listing is kept in the book (it may resume): scored when it is let go
      if (TERMINAL.has(n.state) && n.state !== "walked") { finish(snap, n.state, n.state === "closed" ? (snap.psa ?? sold.get(n.bbl)?.price) : sold.get(n.bbl)?.price, n.why); negSeen.delete(key); live.delete(key); gone.delete(key); }
      else negSeen.set(key, snap);
    }
    for (const [key, n] of gone) {
      const snap = snapOf(n, negSeen.get(key));
      negSeen.delete(key);
      live.add(key);
      const cp = sold.get(n.bbl);
      finish(snap, n.state, n.state === "closed" ? (n.psa?.price ?? cp?.price) : cp?.price, n.why);
    }
    for (const [key, x] of negSeen) {
      if (live.has(key)) continue;
      negSeen.delete(key);
      const cp = sold.get(x.bbl);
      const r = names.get(cp?.buyer);
      if (cp && r?.id === x.firm) finish(x, "closed", cp.price);
      else if (cp) finish(x, "sold-elsewhere", cp.price);
      else finish(x, x.T != null && s.month >= x.T ? "expired" : "ended", null);
    }
  }

  // ---- the firms' months: leverage, cash, trouble; their development starts
  const jobSeen = new Set();
  function firmsRead(s) {
    const h = s.econ.history?.[s.econ.history.length - 1];
    for (const r of E.livingRivals(s)) {
      const m = E.mindOf(s, r);
      const aum = Math.max(0, r.aum ?? 0);
      out.fm.push([s.month, m.capital, round(aum > 0 ? r.debt / aum : r.debt > 0 ? 9 : 0, 3), round(m.ltvTarget, 3), round(m.ltvMax, 3), round(r.cash / Math.max(1, aum + Math.max(0, r.cash)), 3), r.stressMs ? 1 : 0, Math.round(aum), r.bbls.length]);
      out.firms[r.id] ??= { kind: m.capital, prem: m.premiumPp, basis: m.basis, hold: m.holdYears, bornM: r.bornM ?? 0, name: r.name };
    }
    for (const j of s.cityJobs ?? []) {
      if (!j.firmId || !(j.startM >= 1)) continue;   // the opening's pipeline is not a decision made in the run
      const key = `${j.bbl}|${j.startM}`;
      if (jobSeen.has(key)) continue;
      jobSeen.add(key);
      const r = s.rivals.find((x) => x.id === j.firmId);
      const use = j.use in (s.econ.capRate ?? {}) ? j.use : null;
      out.starts.push({ m: j.startM, firm: j.firmId, kind: r ? kindOf(s, r) : null, use: j.use, sf: j.sf, yoc: j.yoc ?? null, cap: use ? round(s.econ.capRate[use]) : null, vac: use && h?.vac ? round(h.vac[use]) : null, phase: s.econ.phase });
    }
  }

  // ---- the run
  const T0 = Date.now();
  if (PROBE) indexStep(g);
  let total = g.compsTotal ?? 0;
  for (let m = 0; m < MONTHS; m++) {
    const prev = g;
    g = E.advanceQuarter(prev, P, c.bbls, c.adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    if (!PROBE) continue;
    const d = (g.compsTotal ?? 0) - total;
    total = g.compsTotal ?? 0;
    const newComps = d > 0 ? g.comps.slice(-Math.min(d, g.comps.length)) : [];
    // the month's input state is the end of last month: its marks and index belong to prev.month
    if (m > 0) { marksRead(prev); indexStep(prev); }
    tradesRead(prev, g, newComps);
    listingsRead(prev, newComps);
    negsRead(g, newComps);
    firmsRead(g);
    if ((m + 1) % 24 === 0) console.error(`${size} #${idx} (seed ${seed}) month ${g.month}: ${E.livingRivals(g).length} firms, ${out.deals.length + open.size} firm buys, ${((Date.now() - T0) / 60000).toFixed(1)} min`);
  }
  if (PROBE) {
    // the last month's marks: nothing advances from g again, so reading it moves nothing
    marksRead(g); indexStep(g);
    for (const d of open.values()) { d.exit = { m: g.month, px: d.lastV ?? 0, how: "held" }; out.deals.push(d); }
    // the record each firm keeps of what it sold (levered, its own deed ledgers)
    for (const r of g.rivals ?? []) {
      const k = kindOf(g, r);
      out.firms[r.id] ??= { kind: k, prem: E.mindOf(g, r).premiumPp, basis: E.mindOf(g, r).basis, hold: E.mindOf(g, r).holdYears, bornM: r.bornM ?? 0, name: r.name };
      out.firms[r.id].end = r.endReason ?? (r.failedM !== undefined ? "failed" : null);
      out.firms[r.id].endM = r.failedM ?? r.retiredM ?? null;
      for (const x of r.realised ?? []) out.realised.push({ firm: r.id, kind: k, m: x.m, eq: Math.round(x.eq), mult: x.mult ?? null, forced: !!x.forced, irr: x.deedCf?.irr ?? null, trusted: !!x.deedCf?.trusted, inn: x.deedCf?.in ?? null, outt: x.deedCf?.out ?? null });
    }
  }
  if (process.env.FINGER === "1") {
    const cash = (g.rivals ?? []).reduce((a, r) => a + r.cash, 0);
    console.error(`FINGERPRINT month ${g.month} rng ${g.rng} comps ${g.compsTotal} firmCash ${Math.round(cash)} listings ${g.listings.length}`);
  }
  // exit only once the rows are flushed (a pipe takes them in chunks)
  process.stdout.write(JSON.stringify(out), () => process.exit(0));
  await new Promise(() => {});
}

// ============================================================== the driver
const FULL = process.env.FULL === "1";
const SIZES = (process.env.SIZES ?? (FULL ? "town,city" : "town")).split(",");
const SEEDS_BY = { town: Number(process.env.SEEDS ?? (FULL ? 4 : 3)), city: Number(process.env.SEEDS ?? 2) };
const YEARS_BY = { town: Number(process.env.YEARS ?? (FULL ? 30 : 20)), city: Number(process.env.YEARS ?? 20) };
const JOBS = Number(process.env.JOBS ?? 3);
const OUT = process.env.OUT ?? join(ROOT, "tools", "out", "firm-iq.md");
const JSON_OUT = process.env.JSON ?? join(ROOT, "tools", "out", "firm-iq.json");

const runs = [];
for (const size of SIZES) for (let i = 0; i < (SEEDS_BY[size] ?? 2); i++) runs.push(`${size}:${i}:${YEARS_BY[size] ?? 15}`);

const RAW = process.env.RAW ?? "";
function runWorker(spec) {
  const file = RAW ? join(RAW, `${spec.replace(/:/g, "-")}.json`) : "";
  if (file && process.env.REUSE === "1" && existsSync(file)) return Promise.resolve(JSON.parse(readFileSync(file, "utf8")));
  return new Promise((res, rej) => {
    const p = spawn(process.execPath, [SELF], { env: { ...process.env, WORKER: spec }, stdio: ["ignore", "pipe", "inherit"] });
    const chunks = [];
    p.stdout.on("data", (b) => chunks.push(b));
    p.on("exit", (code) => {
      if (code !== 0) return rej(new Error(`${spec} exited ${code}`));
      const txt = Buffer.concat(chunks).toString();
      if (file) { mkdirSync(RAW, { recursive: true }); writeFileSync(file, txt); }
      res(JSON.parse(txt));
    });
  });
}
const t0 = Date.now();
const results = [];
{
  const queue = [...runs];
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    while (queue.length) { const spec = queue.shift(); results.push(await runWorker(spec)); }
  }));
}
results.sort((a, b) => (a.size + a.idx).localeCompare(b.size + b.idx));

// ------------------------------------------------------------------ helpers
const fin = (a) => a.filter(Number.isFinite);
const sorted = (a) => fin(a).sort((x, y) => x - y);
const q = (a, p) => { const b = sorted(a); return b.length ? b[Math.min(b.length - 1, Math.max(0, Math.round(p * (b.length - 1))))] : NaN; };
const med = (a) => q(a, 0.5);
const mean = (a) => { const b = fin(a); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : NaN; };
const sd = (a) => { const b = fin(a); if (b.length < 2) return NaN; const u = mean(b); return Math.sqrt(b.reduce((x, y) => x + (y - u) ** 2, 0) / (b.length - 1)); };
const rmse = (a) => { const b = fin(a); return b.length ? Math.sqrt(b.reduce((x, y) => x + y * y, 0) / b.length) : NaN; };
function corr(x, y) {
  const p = x.map((v, i) => [v, y[i]]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  if (p.length < 5) return NaN;
  const mx = mean(p.map((v) => v[0])), my = mean(p.map((v) => v[1]));
  let sxy = 0, sxx = 0, syy = 0;
  for (const [a, b] of p) { sxy += (a - mx) * (b - my); sxx += (a - mx) ** 2; syy += (b - my) ** 2; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}
function slope(x, y) {
  const p = x.map((v, i) => [v, y[i]]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  if (p.length < 5) return { b: NaN, se: NaN, n: p.length };
  const mx = mean(p.map((v) => v[0])), my = mean(p.map((v) => v[1]));
  let sxy = 0, sxx = 0;
  for (const [a, b] of p) { sxy += (a - mx) * (b - my); sxx += (a - mx) ** 2; }
  const b = sxy / sxx, a0 = my - b * mx;
  const res = p.reduce((s, [a, y1]) => s + (y1 - a0 - b * a) ** 2, 0);
  return { b, se: Math.sqrt(res / Math.max(1, p.length - 2) / sxx), n: p.length };
}
/** Monthly IRR of dated flows by bisection, annualised [M]. */
function irr(flows) {
  if (!flows.some((f) => f[1] > 0) || !flows.some((f) => f[1] < 0)) return NaN;
  const t0 = Math.min(...flows.map((f) => f[0]));
  const npv = (r) => flows.reduce((s, [m, v]) => s + v / (1 + r) ** (m - t0), 0);
  let lo = -0.2, hi = 0.2;
  if (npv(lo) * npv(hi) > 0) return NaN;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid; }
  return (1 + (lo + hi) / 2) ** 12 - 1;
}
const pc = (x, d = 0) => Number.isFinite(x) ? `${(100 * x).toFixed(d)}%` : "—";
const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
const f3 = (x) => Number.isFinite(x) ? x.toFixed(3) : "—";
const bp = (x) => Number.isFinite(x) ? `${Math.round(x * 100)} bp` : "—";
const $M = (x) => Number.isFinite(x) ? `$${(x / 1e6).toFixed(2)}M` : "—";
const groupBy = (a, f) => { const o = {}; for (const x of a) (o[f(x)] ??= []).push(x); return o; };
const KIND_ORDER = ["pension_sma", "core_open_end", "cross_border", "reit_listed", "reit_nontraded", "family_office", "private_operator", "syndicator", "value_add_fund", "opportunity_fund", "owner_user", "developer_owner", "merchant_builder", "land_fund"];
const kindSort = (a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b);

/**
 * A TRANSACTION-BASED INDEX for one run, the yardstick's discount: its capital return from the town's own
 * repeat sales (every built deed that traded twice with the same floor area and class: Bailey, Muth & Nourse,
 * JASA 1963, the method behind the RCA CPPI and the Case-Shiller indices [S]), annual periods, log-linear
 * between mid-years; its income return the cash the followed firm deeds actually paid (their ledgers) over
 * their prices marked forward on that index, value-weighted (NCREIF's income return on cash, not on a model)
 * [D]. No appraisal enters it, so it is not the hidden mark's own model grading itself.
 */
function txIndex(R, mFirst, mLast, opOf) {
  const byB = groupBy(R.comps.filter((c) => c.px > 0 && c.sf > 0), (c) => c.bbl);
  const Y = Math.floor(mLast / 12) + 1;
  const rows = [];
  for (const cs of Object.values(byB)) {
    cs.sort((a, b) => a.m - b.m);
    for (let i = 1; i < cs.length; i++) {
      const a = cs[i - 1], b = cs[i];
      if (a.sf !== b.sf || a.cls !== b.cls || b.m - a.m < 3) continue;
      const t1 = Math.floor(a.m / 12), t2 = Math.floor(b.m / 12);
      if (t1 === t2) continue;
      rows.push([t1, t2, Math.log(b.px / a.px)]);
    }
  }
  // normal equations on the year dummies (year 0 is the base), solved by elimination
  const k = Y - 1, A = Array.from({ length: k }, () => Array(k).fill(0)), bv = Array(k).fill(0);
  for (const [t1, t2, y] of rows) {
    const x = Array(k).fill(0); if (t2 > 0) x[t2 - 1] += 1; if (t1 > 0) x[t1 - 1] -= 1;
    for (let p = 0; p < k; p++) { if (!x[p]) continue; bv[p] += x[p] * y; for (let q2 = 0; q2 < k; q2++) A[p][q2] += x[p] * x[q2]; }
  }
  for (let p = 0; p < k; p++) A[p][p] += 1e-6;      // a year with no pair reads flat [M: numerical guard]
  for (let p = 0; p < k; p++) {
    let mx = p; for (let r = p + 1; r < k; r++) if (Math.abs(A[r][p]) > Math.abs(A[mx][p])) mx = r;
    [A[p], A[mx]] = [A[mx], A[p]]; [bv[p], bv[mx]] = [bv[mx], bv[p]];
    for (let r = 0; r < k; r++) if (r !== p && A[p][p]) { const f = A[r][p] / A[p][p]; for (let c = p; c < k; c++) A[r][c] -= f * A[p][c]; bv[r] -= f * bv[p]; }
  }
  const lnY = [0, ...bv.map((v, p) => A[p][p] ? v / A[p][p] : 0)];
  const lnAt = (m) => {
    const t = (m - 6) / 12;
    if (t <= 0) return lnY[0];
    if (t >= Y - 1) return lnY[Y - 1];
    const i = Math.floor(t), f = t - i;
    return lnY[i] * (1 - f) + lnY[i + 1] * f;
  };
  // income: cash paid by the followed deeds over their prices marked forward on the capital index
  const inc = {}, base = {};
  for (const d of R.deals) {
    if (!d.ledOk) continue;
    const op = opOf(d);
    op.forEach((v, i) => {
      const m = d.m + i; if (m >= d.exit.m) return;
      inc[m] = (inc[m] ?? 0) + v;
      base[m] = (base[m] ?? 0) + d.px * Math.exp(lnAt(m) - lnAt(d.m));
    });
  }
  const cum = {};
  let c = 1;
  for (let m = mFirst; m <= mLast; m++) {
    if (m > mFirst && m > WARM_M) c *= Math.exp(lnAt(m) - lnAt(m - 1)) + (base[m] > 0 ? inc[m] / base[m] : 0);
    cum[m] = c;
  }
  const yrs = Math.max(1, mLast - WARM_M) / 12;
  return { cum, ann: c ** (1 / yrs) - 1, capAnn: Math.exp((lnAt(mLast) - lnAt(WARM_M)) / yrs) - 1, pairs: rows.length };
}

// ------------------------------------------------ per run: index, deals scored
const ALL = { deals: [], comps: [], sales: [], sameMonth: [], negs: [], starts: [], fm: [], listings: [], realised: [], firms: [], runs: [] };
for (const R of results) {
  const tag = `${R.size}#${R.idx}`;
  // the index: cumulative growth by month (unlevered, levered at ODCE leverage)
  const cumU = {}, cumL = {}, info = {};
  let cu = 1, cl = 1;
  for (const x of R.idx_) {
    const rd = (x.i + MORTGAGE_SPREAD_PP) / 100 / 12;
    const rU = x.m <= WARM_M ? 0 : x.rU;
    cu *= 1 + rU;
    cl *= x.m <= WARM_M ? 1 : 1 + (rU - ODCE_LTV * rd) / (1 - ODCE_LTV);
    cumU[x.m] = cu; cumL[x.m] = cl; info[x.m] = x;
  }
  const months = R.idx_.map((x) => x.m);
  const mLast = Math.max(...months), mFirst = Math.min(...months);
  const idxAnnU = cumU[mLast] ** (12 / Math.max(1, mLast - WARM_M)) - 1;
  const idxAnnL = cumL[mLast] ** (12 / Math.max(1, mLast - WARM_M)) - 1;
  // the run's own cap cycle: each month's value-weighted cap in terciles of the run
  const caps = R.idx_.filter((x) => x.m > 0).map((x) => x.cap);
  const c1 = q(caps, 1 / 3), c2 = q(caps, 2 / 3);
  const capTer = (m) => { const x = info[m]?.cap; return !Number.isFinite(x) ? null : x <= c1 ? "rich (low cap)" : x >= c2 ? "cheap (high cap)" : "middle"; };
  const cumAt = (m) => cumU[m] ?? cumU[Math.max(mFirst, Math.min(mLast, m))];
  // THE CASH EACH DEED PAID, month by month (its own deed ledger: NOI collected less capital and leasing
  // spent); a deed with no ledger of its own keeps the modelled NOI and is left out of the valuation test
  const opOf = (d) => (d.opc ?? []).map((c, i) => c - (i ? d.opc[i - 1] : 0));
  // THE TRANSACTION INDEX the valuation test discounts at: prices, not appraisals (repeatSales below), with
  // the cash yield the followed deeds actually paid on that marked-forward basis as its income return
  const TX = txIndex(R, mFirst, mLast, opOf);
  const cumTAt = (m) => TX.cum[Math.max(mFirst, Math.min(mLast, m))];
  ALL.runs.push({ tag, seed: R.seed, months: R.months, lots: R.lots, idxAnnU, idxAnnL, txAnn: TX.ann, txCapAnn: TX.capAnn, txPairs: TX.pairs, firms: Object.keys(R.firms).length, deals: R.deals.length });
  for (const d of R.deals) {
    const T = d.exit.m, X = d.exit.px;
    const op = opOf(d), cash = d.ledOk && op.length > 0;
    // realised flows: the price out, the cash the deed paid its owner (its ledger; the modelled NOI where it
    // has none), the exit
    const flows = [[d.m, -d.px]];
    if (cash) op.forEach((v, i) => { const m = d.m + i; if (m < T) flows.push([m, v]); });
    else d.noi.forEach((n, i) => { const m = d.m + i; if (m < T) flows.push([m, n / 12]); });
    if (X > 0) flows.push([T, X]);
    const held = T - d.m;
    // realised value at purchase: the flows discounted at what the index returned (PME)
    let Vr = 0, Vx = 0;
    for (const [m, v] of flows.slice(1)) { Vr += v * cumAt(d.m) / cumAt(m); Vx += v * cumTAt(d.m) / cumTAt(m); }
    // THE YARDSTICK (section 1): cash received and a third party's price, discounted at the transaction index;
    // a deed still held at the end exits at its owner's book mark, an appraisal, and is reported apart
    const r = { ...d, run: tag, held, Vr: cash && d.exit.how === "sale" ? Vx : NaN, VrBook: cash ? Vx : NaN, VrIdx: Vr, cash, pme: Vr / d.px, irrU: held >= 12 ? irr(flows) : NaN, idxU: held >= 12 ? (cumAt(T) / cumAt(d.m)) ** (12 / held) - 1 : NaN, ter: capTer(d.m), capRun: info[d.m]?.cap ?? null, phase: info[d.m]?.phase ?? null };
    // what its own underwriting said it would earn at the price it paid (Gordon, inverted) [D]
    r.expU = d.max > 0 && Number.isFinite(d.uwR) && Number.isFinite(d.uwG) ? d.uwG + (d.uwR - d.uwG) * d.max / d.px : NaN;
    ALL.deals.push(r);
  }
  for (const x of R.comps) ALL.comps.push({ ...x, run: tag, ter: capTer(x.m), phase: info[x.m]?.phase });
  for (const x of R.sales) ALL.sales.push({ ...x, run: tag, ter: capTer(x.m) });
  for (const x of R.sameMonth) ALL.sameMonth.push({ ...x, run: tag });
  for (const x of R.negs) ALL.negs.push({ ...x, run: tag });
  for (const x of R.starts) ALL.starts.push({ ...x, run: tag, ter: capTer(x.m) });
  for (const x of R.fm) ALL.fm.push([...x, tag, info[x[0]]?.phase]);
  for (const x of R.listings) ALL.listings.push({ ...x, run: tag });
  for (const x of R.realised) ALL.realised.push({ ...x, run: tag });
  for (const [id, f] of Object.entries(R.firms)) ALL.firms.push({ ...f, id, run: tag, yrs: (Math.min(f.endM ?? R.months, R.months) - Math.max(0, f.bornM)) / 12 });
  ALL.runs[ALL.runs.length - 1].phases = Object.entries(groupBy(R.idx_, (x) => x.phase)).map(([k, v]) => `${k} ${v.length}`).join(", ");
}

// ===================================================================== tests
const SC = [];      // the scorecard
const WK = [];      // weaknesses
const L = [];       // the report
const say = (s = "") => L.push(s);
const grade = (test, metric, firms, benchmark, g) => { SC.push({ test, metric, firms, benchmark, grade: g }); say(`**Grade: ${g}** — ${metric}: firms ${firms}; benchmark ${benchmark}.`); say(); };
const reproOf = (d) => `SIZES=${d.run.split("#")[0]} SEEDS=${Number(d.run.split("#")[1]) + 1} node tools/firm-iq.mjs   (run ${d.run}, seed ${MARKET_SEEDS[Number(d.run.split("#")[1])]}, bbl ${d.bbl}, month ${d.m})`;

say(`# Firm IQ — how smart are the competitor firms`);
say();
say(`Runs: ${ALL.runs.map((r) => `${r.tag} (seed ${r.seed}, ${r.months / 12}y, ${r.lots} lots, ${r.firms} firms seen, ${r.deals} firm building buys; index ${pc(r.idxAnnU, 1)} unlevered / ${pc(r.idxAnnL, 1)} levered a year; months by phase: ${r.phases})`).join("; ")}. ${((Date.now() - t0) / 60000).toFixed(1)} min.`);
say();
const D = ALL.deals;
const scored = D.filter((d) => d.m >= WARM_M + 2 && d.held >= 24 && d.VrIdx > 0 && d.mv > 0);
// THE VALUATION TEST'S SET: sold to a third party (a real price out) on the deed's own cash ledger
const scoredX = scored.filter((d) => d.Vr > 0);
// held to the end: the exit is its owner's book mark, an appraisal, so never the yardstick; shown apart
const heldX = scored.filter((d) => d.exit.how !== "sale" && d.VrBook > 0).map((d) => ({ ...d, Vr: d.VrBook }));
{
  // TURNOVER: the share of the built stock that trades in a year, by value (prices over the stock's mark)
  const to = results.map((R) => {
    const yrs = Math.max(1, (R.months - 12) / 12);
    const vol = R.comps.filter((c) => c.px > 0 && c.sf > 0 && c.m > 12).reduce((a, c) => a + c.px, 0);
    const V = R.idx_.filter((x) => x.m > 12), Vm = V.reduce((a, x) => a + x.V, 0) / Math.max(1, V.length);
    return `${R.size}#${R.idx} ${pc(vol / yrs / Math.max(1, Vm), 1)} (${(R.comps.filter((c) => c.sf > 0 && c.m > 12).length / yrs).toFixed(0)} buildings a year)`;
  });
  say(`Turnover after the first year, built stock by value a year: ${to.join("; ")}. Benchmark [S~]: US commercial property trades roughly 3-8% of its stock value a year (MSCI Real Capital Analytics volumes of $400-800bn a year against a stock of $10-20tn, depending on how much non-institutional stock is counted).`);
  say();
}
say(`Firm building purchases followed: ${D.length} (sold ${D.filter((d) => d.exit.how === "sale").length}, held to the end ${D.filter((d) => d.exit.how === "held").length}, left without a print ${D.filter((d) => d.exit.how === "gone").length}); scored on outcomes (held 24+ months): ${scored.length}.`);
say();

// ---------------------------------------------------------------- 1. valuation
say(`## 1. Valuation skill (predictive)`);
say();
say(`Each deed's realised value at purchase (Vr) is what actually happened: the cash its own ledger received (NOI collected on its roll, less the capital and leasing spent on it) and the price a third party paid for it, discounted at a transaction index (the town's repeat sales for the capital return, the followed deeds' cash yield for the income: no appraisal in it; ${ALL.runs.map((r) => `${r.tag} ${pc(r.txAnn, 1)} a year, capital ${pc(r.txCapAnn, 1)}, ${r.txPairs} repeat pairs`).join("; ")}). Only deeds sold on to a third party are scored; a deed still held at the end exits at its owner's book mark, an appraisal, so it is shown apart and never graded. Errors are ln(forecast / Vr). The firm's forecast is its own number (firmLimit max, on the state it saw); the appraisal's is the comp's mv at the closing; the room's is the median of the other bidders' numbers.`);
say();
const err = (d, v) => v > 0 && d.Vr > 0 ? Math.log(v / d.Vr) : NaN;
const roomMed = (d) => d.others?.length ? med(d.others) : NaN;
const valRow = (rows, key = "max") => {
  const eF = rows.map((d) => err(d, d[key])), eH = rows.map((d) => err(d, d.mv)), eP = rows.map((d) => err(d, d.px));
  return { n: rows.length, biasF: mean(eF), sdF: sd(eF), rmseF: rmse(eF), biasH: mean(eH), sdH: sd(eH), rmseH: rmse(eH), sdP: sd(eP),
    // does the firm's departure from the mark predict the deed's departure from the mark?
    rho: corr(rows.map((d) => Math.log(d[key] / d.mv)), rows.map((d) => Math.log(d.Vr / d.mv))),
    beta: slope(rows.map((d) => Math.log(d[key] / d.mv)), rows.map((d) => Math.log(d.Vr / d.mv))) };
};
const vs = scoredX.filter((d) => d.max > 0);
say(`| group | n | firm bias | firm sd | firm RMSE | hidden bias | hidden sd | hidden RMSE | price sd | corr(firm−mark, outcome−mark) | slope ± se |`);
say(`|---|---|---|---|---|---|---|---|---|---|---|`);
const vrow = (label, rows) => { const v = valRow(rows); say(`| ${label} | ${v.n} | ${f3(v.biasF)} | ${f3(v.sdF)} | ${f3(v.rmseF)} | ${f3(v.biasH)} | ${f3(v.sdH)} | ${f3(v.rmseH)} | ${f3(v.sdP)} | ${f2(v.rho)} | ${f2(v.beta.b)} ± ${f2(v.beta.se)} |`); return v; };
const vAll = vrow("all firms", vs);
for (const [k, rows] of Object.entries(groupBy(vs, (d) => d.kind)).sort(([a], [b]) => kindSort(a, b))) if (rows.length >= 5) vrow(k, rows);
const expT = [q(vs.map((d) => d.prior), 1 / 3), q(vs.map((d) => d.prior), 2 / 3)];
for (const [lab, f] of [[`experience: ≤${expT[0]} prior buys`, (d) => d.prior <= expT[0]], [`experience: >${expT[1]} prior buys`, (d) => d.prior > expT[1]],
  ["comps: few (≤ median class prints, 36 mo)", (d) => d.comps36 <= med(vs.map((x) => x.comps36))], ["comps: many", (d) => d.comps36 > med(vs.map((x) => x.comps36))],
  ["held 24-59 months", (d) => d.held < 60], ["held 60+ months", (d) => d.held >= 60]]) vrow(lab, vs.filter(f));
const vHeld = heldX.filter((d) => d.max > 0);
if (vHeld.length >= 5) vrow("NOT GRADED: held to the end, exit at the book mark (an appraisal)", vHeld);
const lo = valRow(vs.filter((d) => d.prior <= expT[0])), hi = valRow(vs.filter((d) => d.prior > expT[1]));
say();
say(`Learning: the firm's error sd over the mark's, least experienced third ${f2(lo.sdF / lo.sdH)}, most experienced third ${f2(hi.sdF / hi.sdH)} (below 1 = the firm forecasts better than the mark; falling = it learns).`);
// THE FIRM'S OWN READ OF MARKET VALUE (plans.ts ownRead, where the engine has one): its forecast of what the
// building is worth to the market, as against its limit (max), which is what it would pay itself at its own
// required return. The predictive test asks the read; the limit also carries the firm's own cost of capital.
const vr = scoredX.filter((d) => d.read > 0);
let rAll = null, rLo = null, rHi = null;
if (vr.length >= 30) {
  say();
  say(`The firm's own read of market value (ownRead: its income on the disclosed roll at its own leasing pace and growth view, capitalised at its own cap read pooled with the comps it has seen), against the same outcomes:`);
  say();
  say(`| group | n | read bias | read sd | read RMSE | hidden bias | hidden sd | hidden RMSE | price sd | corr(read−mark, outcome−mark) | slope ± se |`);
  say(`|---|---|---|---|---|---|---|---|---|---|---|`);
  const rrow = (label, rows) => { const v = valRow(rows, "read"); say(`| ${label} | ${v.n} | ${f3(v.biasF)} | ${f3(v.sdF)} | ${f3(v.rmseF)} | ${f3(v.biasH)} | ${f3(v.sdH)} | ${f3(v.rmseH)} | ${f3(v.sdP)} | ${f2(v.rho)} | ${f2(v.beta.b)} ± ${f2(v.beta.se)} |`); return v; };
  rAll = rrow("all firms", vr);
  for (const [k, rows] of Object.entries(groupBy(vr, (d) => d.kind)).sort(([a], [b]) => kindSort(a, b))) if (rows.length >= 5) rrow(k, rows);
  const eT = [q(vr.map((d) => d.prior), 1 / 3), q(vr.map((d) => d.prior), 2 / 3)];
  rLo = rrow(`experience: ≤${eT[0]} prior buys`, vr.filter((d) => d.prior <= eT[0]));
  rrow(`experience: middle`, vr.filter((d) => d.prior > eT[0] && d.prior <= eT[1]));
  rHi = rrow(`experience: >${eT[1]} prior buys`, vr.filter((d) => d.prior > eT[1]));
  const rHeld = heldX.filter((d) => d.read > 0);
  if (rHeld.length >= 5) rrow("NOT GRADED: held to the end, exit at the book mark", rHeld);
  say();
  say(`Read/mark error sd ratio: all ${f2(rAll.sdF / rAll.sdH)} (RMSE ${f2(rAll.rmseF / rAll.rmseH)}); least experienced third ${f2(rLo.sdF / rLo.sdH)}, most experienced third ${f2(rHi.sdF / rHi.sdH)}.`);
}
const withRoom = vs.filter((d) => d.others?.length);
if (withRoom.length >= 5) {
  const eR = withRoom.map((d) => err(d, roomMed(d))), eW = withRoom.map((d) => err(d, d.max));
  say();
  say(`Contested deals (${withRoom.length}): the winner's number errs by ${f3(mean(eW))} on average (sd ${f3(sd(eW))}); the room's median number by ${f3(mean(eR))} (sd ${f3(sd(eR))}).`);
}
say();
say(`Plan value the mark misses, by the winning plan: mean ln(max/mv) is what the firm saw over the mark, mean ln(Vr/mv) what the deed delivered over it.`);
say();
say(`| plan | n | firm over mark | delivered over mark | corr |`);
say(`|---|---|---|---|---|`);
for (const [p, rows] of Object.entries(groupBy(vs, (d) => d.plan ?? "?"))) say(`| ${p} | ${rows.length} | ${f3(mean(rows.map((d) => Math.log(d.max / d.mv))))} | ${f3(mean(rows.map((d) => Math.log(d.Vr / d.mv))))} | ${f2(corr(rows.map((d) => Math.log(d.max / d.mv)), rows.map((d) => Math.log(d.Vr / d.mv))))} |`);
say();
{
  // graded on the error's spread, not its level: a firm with a lower cost of capital values higher, legitimately
  const informed = vAll.beta.b > 2 * vAll.beta.se;
  const better = vAll.sdF < vAll.sdH && informed && vAll.beta.b >= 0.5;
  grade("1 valuation skill", "sd of ln(value / realised value) against the hidden mark's; slope of (outcome − mark) on (firm − mark)",
    `firm sd ${f3(vAll.sdF)} (bias ${f3(vAll.biasF)}), slope ${f2(vAll.beta.b)}±${f2(vAll.beta.se)}, corr ${f2(vAll.rho)}`,
    `oracle: the hidden mark's sd ${f3(vAll.sdH)} (bias ${f3(vAll.biasH)}); a smart firm's errors are tighter and its departures from the mark carry through to outcomes (slope near 1) [D: forecast-encompassing test, Fair & Shiller 1989]`,
    better ? "pass" : informed ? "weak" : "fail");
  if (!better) {
    const worst = [...vs].sort((a, b) => Math.abs(err(b, b.max)) - Math.abs(err(a, a.max)))[0];
    WK.push({ key: "valuation-no-edge", severity: informed ? "medium" : "high",
      behaviour: `The firms' own numbers forecast what their buildings actually delivered ${vAll.sdF < vAll.sdH ? "only about as well as" : "less precisely than"} the engine's simple hidden mark (error sd ${f3(vAll.sdF)} vs ${f3(vAll.sdH)}); where a firm departs from the mark, only ${f2(vAll.beta.b)} (± ${f2(vAll.beta.se)}) of the departure shows up in the outcome, so most of it is noise, not insight. Experience does not tighten it (sd ratio ${f2(lo.sdF / lo.sdH)} least experienced, ${f2(hi.sdF / hi.sdH)} most).`,
      evidence: `${vs.length} purchases held 24+ months across ${ALL.runs.length} runs; firm bias ${f3(vAll.biasF)}, hidden bias ${f3(vAll.biasH)}. Largest miss: ${worst ? `${worst.run} bbl ${worst.bbl} month ${worst.m}, ${worst.kind}, max ${$M(worst.max)} vs realised ${$M(worst.Vr)} (mark ${$M(worst.mv)}, price ${$M(worst.px)}, plan ${worst.plan})` : "—"}.`,
      repro: worst ? reproOf(worst) : "node tools/firm-iq.mjs",
      smart_behaviour: "A top underwriter values off a forward rent and occupancy path for the submarket (supply pipeline, lease roll, re-letting cost), not today's rent capitalised: its forecast error on realised returns is smaller than an appraisal's because appraisals lag (Geltner, Commercial Real Estate Analysis & Investments, ch. 25 on appraisal smoothing; Fisher, Geltner & Webb 1994).",
      likely_code: "src/engine/propmarket.ts valueTo (Gordon on stabilised NOI with class growth beliefs), src/engine/plans.ts planValues, src/engine/beliefs.ts (the firm's rent signals)" });
  }
}

// ------------------------------------------------------------- 2. discipline
say(`## 2. Bidding discipline (ex ante, on its own number)`);
say();
const dd = D.filter((d) => d.max > 0);
// THE MONTH'S DRIFT: the number is struck on the state at the start of the month and the price is paid
// during it; values move in a month by about the index's monthly sd, so "over its own number" is counted
// beyond two of them [D: a two-sigma band on the index's own monthly moves, measured in these runs]
const mSd = sd(results.flatMap((R) => R.idx_.filter((x) => x.m > WARM_M).map((x) => x.rU)));
const TOL = 2 * mSd;
// ITS OWN NUMBER AS IT STOOD WHEN IT SIGNED: for a talk closed on the tape, the W it carried that month
// (wAt); otherwise firmLimit struck on the state at the start of the month (the drift band covers the month)
const ownOf = (d) => d.wAt > 0 ? d.wAt : d.max;
const over = dd.filter((d) => d.px > ownOf(d) * (1 + TOL));
const overAny = dd.filter((d) => d.px > ownOf(d) * 1.005);
say(`Price against the buyer's own number (for a talk it signed on the tape, the limit it carried in the talk that month — ${dd.filter((d) => d.wAt > 0).length} of ${dd.length} buys; otherwise max: firmLimit on the deal view at the price, as its own closing gate rivals.ts hasPlanAt reads it, struck on the state at the start of the month): median ${f3(med(dd.map((d) => d.px / ownOf(d))))}, p90 ${f3(q(dd.map((d) => d.px / ownOf(d)), 0.9))}; ${overAny.length} of ${dd.length} (${pc(overAny.length / dd.length)}) paid more than its number at all, ${over.length} (${pc(over.length / dd.length)}) by more than the month's drift (${pc(TOL, 1)}: two monthly sds of the index).`);
say();
say(`| bidders in the room | n | median price/own max | median price/2nd-best max | realised − underwritten unlevered return (mean, held 24+ mo) | realised / index (PME) |`);
say(`|---|---|---|---|---|---|`);
const nb = (d) => d.n == null ? "off the tape" : d.n <= 1 ? "1" : d.n <= 3 ? "2-3" : d.n <= 6 ? "4-6" : "7+";
const wcRows = [];
for (const [k, rows] of Object.entries(groupBy(dd, nb)).sort()) {
  const s24 = rows.filter((d) => d.held >= 24 && Number.isFinite(d.irrU) && Number.isFinite(d.expU));
  const gap = mean(s24.map((d) => d.irrU - d.expU));
  wcRows.push({ k, gap, n: s24.length });
  say(`| ${k} | ${rows.length} | ${f3(med(rows.map((d) => d.px / d.max)))} | ${f3(med(rows.filter((d) => d.others?.length).map((d) => d.px / d.others[0])))} | ${pc(gap, 1)} (n ${s24.length}) | ${f3(med(s24.map((d) => d.pme)))} |`);
}
say();
const wcAll = dd.filter((d) => d.held >= 24 && Number.isFinite(d.irrU) && Number.isFinite(d.expU) && d.n != null);
const wcSlope = slope(wcAll.map((d) => d.n), wcAll.map((d) => d.irrU - d.expU));
const shSlope = slope(dd.filter((d) => d.n != null).map((d) => d.n), dd.filter((d) => d.n != null).map((d) => d.px / d.max));
say(`Winner's curse: realised minus underwritten return falls by ${pc(-wcSlope.b, 2)} per extra bidder (± ${pc(wcSlope.se, 2)}, n ${wcSlope.n}). Shading: price/own max moves ${f3(shSlope.b)} per extra bidder (± ${f3(shSlope.se)}).`);
say();
// the same test on the talks the firms closed, against the limit the firm itself carried in the talk (priv.W)
{
  const W = (x) => (x.privAt ?? x.priv)?.W;
  const cl = ALL.negs.filter((x) => x.state === "closed" && x.px > 0 && W(x) > 0);
  const ovW = cl.filter((x) => x.px > W(x) * (1 + TOL));
  say(`On the talks firms closed (${cl.length}), against the limit the firm carried in the talk itself (W: its number and what it can fund, read the month the contract was signed): ${ovW.length} (${pc(ovW.length / Math.max(1, cl.length))}) closed above it by more than the month's drift; median price/W ${f3(med(cl.map((x) => x.px / W(x))))}.`);
  say();
}
// THE OLD 333/448 FLAG, RE-DERIVED. It counted buys priced over the holder's keep (the seller's floor).
const withKeep = dd.filter((d) => d.reserve > 0);
const overKeep = withKeep.filter((d) => d.px > d.reserve);
const split = { withinOwn: overKeep.filter((d) => d.px <= ownOf(d) * (1 + TOL)).length, overOwn: overKeep.filter((d) => d.px > ownOf(d) * (1 + TOL)).length,
  overNext: overKeep.filter((d) => d.others?.length && d.px > d.others[0] && d.px <= ownOf(d) * (1 + TOL)).length };
say(`**The old "overpaid" flag, re-derived.** It compared price with the holder's keep (the listing's reserve). Of ${withKeep.length} firm buys with a reserve on the listing, ${overKeep.length} (${pc(overKeep.length / Math.max(1, withKeep.length))}) closed above it. Above the seller's floor is how the surplus is split, not overpayment. Judged on the buyer's own number instead: ${split.withinOwn} of those were within the buyer's own number and the month's drift (normal), ${split.overNext} of them above the next bidder's number but within its own (a rational outbid: a different plan, cost of capital or hold), and ${split.overOwn} above its own number beyond the drift (the only ones a firm's investors would call undisciplined).`);
say();
{
  const share = over.length / Math.max(1, dd.length);
  const ovT = ALL.negs.filter((x) => x.state === "closed" && x.px > 0 && (x.privAt ?? x.priv)?.W > 0);
  const shareT = ovT.filter((x) => x.px > (x.privAt ?? x.priv).W * (1 + TOL)).length / Math.max(1, ovT.length);
  const curseBad = wcSlope.b < -2 * wcSlope.se && wcSlope.b < -0.002;
  const meanGap = mean(wcAll.map((d) => d.irrU - d.expU));
  grade("2 bidding discipline", "share of buys above the buyer's own number; slope of (realised − underwritten return) on bidder count",
    `${pc(share, 1)} of buys over own number beyond the month's drift (${pc(shareT, 1)} of closed talks over the limit carried in the talk); mean realised − underwritten ${pc(meanGap, 1)}; slope ${pc(wcSlope.b, 2)}/bidder`,
    `[S] Milgrom & Weber 1982 / Kagel & Levin 1986: a rational bidder shades so realised ≈ underwritten on average with no slope on bidder count; ≤5% of buys over their own number beyond the month's drift`,
    share <= 0.05 && !curseBad && meanGap > -0.02 ? "pass" : share <= 0.15 && meanGap > -0.04 ? "weak" : "fail");
  if (share > 0.05) {
    const w = [...over].sort((a, b) => b.px / b.max - a.px / a.max)[0];
    WK.push({ key: "pays-over-own-number", severity: share > 0.15 ? "high" : "medium",
      behaviour: `${pc(share, 1)} of firm building buys closed above the buyer's own number by more than a month's drift in values (${pc(TOL, 1)}), and ${pc(shareT, 1)} of the talks firms closed went above the limit the firm itself carried in the talk the month it signed.`,
      evidence: `${over.length}/${dd.length}; worst ${w.run} bbl ${w.bbl} month ${w.m} ${w.kind}: price ${$M(w.px)} vs own max ${$M(w.max)} (${f2(w.px / w.max)}x), plan ${w.plan}, n ${w.n}, seller ${w.sk}.`,
      repro: reproOf(w),
      smart_behaviour: "An investment committee approves a maximum price and the deal team cannot exceed it without re-approval (standard IC practice; Linneman, Real Estate Finance & Investments, ch. 'The acquisition process').",
      likely_code: "src/engine/firmDeals.ts (firm negotiation W recomputed monthly), src/engine/rivals.ts rivalBuys (prefer path closes without re-checking the price against firmLimit), src/engine/offmarket.ts" });
  }
  if (curseBad || meanGap < -0.02) {
    const worstK = [...wcRows].filter((x) => x.n >= 5).sort((a, b) => a.gap - b.gap)[0];
    WK.push({ key: "winners-curse", severity: meanGap < -0.04 ? "high" : "medium",
      behaviour: `Realised unlevered returns sit ${pc(-meanGap, 1)} a year below what the firms' own underwriting promised at the price paid${curseBad ? ", and more so as the room fills" : ""}.`,
      evidence: `${wcAll.length} buys held 24+ months; slope ${pc(wcSlope.b, 2)} per bidder ± ${pc(wcSlope.se, 2)}; worst bucket ${worstK?.k} bidders: ${pc(worstK?.gap, 1)}.`,
      repro: "node tools/firm-iq.mjs",
      smart_behaviour: "Shade bids for the number of informed rivals (the winner's-curse correction; Thaler 1988, Lambson, McQueen & Slade 2004 measured out-of-state RE buyers overpaying ~5%) and underwrite growth no higher than the submarket's long-run record.",
      likely_code: "src/engine/propmarket.ts shadedBid / valueTo (the growth term g and the stabilised-NOI assumption), src/engine/beliefs.ts" });
  }
}

// THE SELL SIDE, on the same rule: did a firm sell below its own number for keeping the deed?
{
  const SA = ALL.sales.filter((x) => x.keep > 0);
  const free = SA.filter((x) => !x.dis && !x.stress && (!x.reason || x.reason === "voluntary"));
  const below = free.filter((x) => x.px < x.keep * 0.995);
  const ms = groupBy(free, (x) => x.kind);
  say(`**The sell side.** Of ${ALL.sales.length} firm sales, ${SA.length} have the seller's own hold value (its best plan as owner, on its clock: firmLimit owner clause). Unforced ones (no distress, no stress, a voluntary listing or a quiet sale): ${free.length}; ${below.length} (${pc(below.length / Math.max(1, free.length))}) went below the seller's own hold value (median price/keep ${f3(med(free.map((x) => x.px / x.keep)))}). By kind: ${Object.entries(ms).sort(([a], [b]) => kindSort(a, b)).map(([k, v]) => `${k} ${pc(v.filter((x) => x.px < x.keep * 0.995).length / v.length)} of ${v.length}`).join(", ")}.`);
  say();
  ALL.sellBelow = { n: free.length, below: below.length, ex: [...below].sort((a, b) => a.px / a.keep - b.px / b.keep)[0] };
}

// ---------------------------------------------------------------- 3. timing
say(`## 3. Market timing`);
say();
say(`Each run's months split into terciles of its own value-weighted cap rate. A contrarian buys when caps are high and sells when they are low.`);
say();
const C = ALL.comps;
say(`| cap tercile | firm buys $ | firm sells $ | net buy share | firm buy cap − index cap (median) |`);
say(`|---|---|---|---|---|`);
const tim = {};
for (const t of ["cheap (high cap)", "middle", "rich (low cap)"]) {
  const bought = C.filter((x) => x.ter === t && x.b).reduce((a, x) => a + x.px, 0);
  const sold = C.filter((x) => x.ter === t && x.s).reduce((a, x) => a + x.px, 0);
  tim[t] = (bought - sold) / Math.max(1, bought + sold);
  say(`| ${t} | ${$M(bought)} | ${$M(sold)} | ${f2(tim[t])} | ${f2(med(C.filter((x) => x.ter === t && x.b && x.capAt > 0).map((x) => x.cap - x.capAt)))} pts |`);
}
say();
const pmeAll = scored.map((d) => d.pme);
say(`Firm buys against buy-and-hold of the index over the same months (PME, 1 = matched the index): median ${f3(med(pmeAll))}, mean ${f3(mean(pmeAll))}, n ${pmeAll.length}.`);
say();
say(`| kind | net buy share, cheap tercile | net buy share, rich tercile |`);
say(`|---|---|---|`);
for (const k of [...new Set(C.filter((x) => x.b).map((x) => x.bk))].sort(kindSort)) {
  const nbs = (t) => { const b = C.filter((x) => x.ter === t && x.bk === k).reduce((a, x) => a + x.px, 0), s = C.filter((x) => x.ter === t && x.sk === k).reduce((a, x) => a + x.px, 0); return (b - s) / Math.max(1, b + s); };
  say(`| ${k} | ${f2(nbs("cheap (high cap)"))} | ${f2(nbs("rich (low cap)"))} |`);
}
say();
{
  const contra = tim["cheap (high cap)"] - tim["rich (low cap)"];
  grade("3 market timing", "net buy share in the high-cap tercile less the low-cap tercile; PME of buys",
    `${f2(contra)} (cheap ${f2(tim["cheap (high cap)"])}, rich ${f2(tim["rich (low cap)"])}); median PME ${f3(med(pmeAll))}`,
    `> 0 and PME ≥ 1. [S~] real institutions are pro-cyclical (fund flows chase returns: Fisher & Hartzell 2016 found closed-end RE funds' timing negative); a very good firm is not`,
    contra > 0.05 && med(pmeAll) >= 1 ? "pass" : contra > -0.05 ? "weak" : "fail");
  if (!(contra > 0.05)) WK.push({ key: "no-contrarian-timing", severity: contra < -0.05 ? "high" : "medium",
    behaviour: `The street ${contra < -0.05 ? "buys more when buildings are dear (low caps) than when they are cheap" : "buys and sells about the same whatever the cap rate"}: net buy share ${f2(tim["cheap (high cap)"])} in the high-cap third of months vs ${f2(tim["rich (low cap)"])} in the low-cap third.`,
    evidence: `Firm buys/sells by the run's own cap terciles, ${ALL.runs.length} runs; median PME of buys ${f3(med(pmeAll))}.`,
    repro: "node tools/firm-iq.mjs",
    smart_behaviour: "Sam Zell's and Blackstone's playbooks: buy when cap rates and distress are high and credit is shut, sell into compressed caps; vintage-year evidence: RE funds raised at troughs (1992-93, 2009-10) earned the highest IRRs (Cambridge Associates RE benchmark by vintage).",
    likely_code: "src/engine/rivals.ts (sell decisions: mandate/hold clocks; buy pace: positionOf deployable), src/engine/beliefs.ts (no view of where caps sit in their cycle), src/engine/firmMind.ts outlook" });
}

// --------------------------------------------------------------- 4. returns
say(`## 4. Returns against the index, the oracle and real manager dispersion`);
say();
const byFirm = groupBy(scored, (d) => `${d.run}|${d.firm}`);
const firmRows = Object.entries(byFirm).map(([k, rows]) => {
  const flows = [];
  for (const d of rows) { flows.push([d.m, -d.px]); d.noi.forEach((n, i) => { if (d.m + i < d.exit.m) flows.push([d.m + i, n / 12]); }); if (d.exit.px > 0) flows.push([d.exit.m, d.exit.px]); }
  const pv = rows.reduce((a, d) => a + d.VrIdx, 0), cost = rows.reduce((a, d) => a + d.px, 0);
  return { k, kind: rows[0].kind, n: rows.length, pme: pv / cost, irr: irr(flows), idx: mean(rows.map((d) => d.idxU)) };
}).filter((x) => x.n >= 3);
say(`Per firm, pooled over its buys held 24+ months (unlevered, its own deed NOI and exits): firm KS-PME and IRR against the index.`);
say();
say(`| kind | firms | median PME | median IRR | median index IRR same months | IQR of firm IRRs |`);
say(`|---|---|---|---|---|---|`);
for (const [k, rows] of Object.entries(groupBy(firmRows, (x) => x.kind)).sort(([a], [b]) => kindSort(a, b))) say(`| ${k} | ${rows.length} | ${f3(med(rows.map((x) => x.pme)))} | ${pc(med(rows.map((x) => x.irr)), 1)} | ${pc(med(rows.map((x) => x.idx)), 1)} | ${pc(q(rows.map((x) => x.irr), 0.75) - q(rows.map((x) => x.irr), 0.25), 1)} |`);
const iqr = q(firmRows.map((x) => x.irr), 0.75) - q(firmRows.map((x) => x.irr), 0.25);
say(`| all | ${firmRows.length} | ${f3(med(firmRows.map((x) => x.pme)))} | ${pc(med(firmRows.map((x) => x.irr)), 1)} | ${pc(med(firmRows.map((x) => x.idx)), 1)} | ${pc(iqr, 1)} |`);
say();
// the oracle: perfect foresight over what the street actually bought each year (the top quarter of its deals by PME)
const byYear = groupBy(scored, (d) => `${d.run}|${Math.floor(d.m / 12)}`);
const oracle = Object.values(byYear).filter((r) => r.length >= 4).map((r) => mean(r.map((d) => d.pme).sort((a, b) => b - a).slice(0, Math.ceil(r.length / 4))));
say(`Perfect-foresight oracle (each year, the best quarter of the deals the street did buy): PME ${f3(mean(oracle))}; the street's average ${f3(mean(pmeAll))}.`);
say();
// levered, the firms' own deed ledgers on what they sold
const RL = ALL.realised.filter((x) => x.trusted && Number.isFinite(x.irr));
say(`Levered, on the firms' own trusted deed ledgers (what they sold): ${RL.length} deeds; median levered IRR ${pc(med(RL.map((x) => x.irr)), 1)} against the levered index ${pc(mean(ALL.runs.map((r) => r.idxAnnL)), 1)} (unlevered ${pc(mean(ALL.runs.map((r) => r.idxAnnU)), 1)}).`);
say();
say(`| kind | deeds | median levered IRR | share below 0 | hurdle (premium + loan index, median) |`);
say(`|---|---|---|---|---|`);
const iMean = mean(results.flatMap((R) => R.idx_.map((x) => x.i)));
for (const [k, rows] of Object.entries(groupBy(RL, (x) => x.kind)).sort(([a], [b]) => kindSort(a, b))) {
  const prem = med(ALL.firms.filter((f) => f.kind === k).map((f) => f.prem));
  say(`| ${k} | ${rows.length} | ${pc(med(rows.map((x) => x.irr)), 1)} | ${pc(rows.filter((x) => x.irr < 0).length / rows.length)} | ${pc((prem + iMean) / 100, 1)} |`);
}
say();
{
  const pmeMed = med(firmRows.map((x) => x.pme));
  // each kind's realised levered IRR against its own hurdle (its premium over the loan index)
  const hk = Object.entries(groupBy(RL, (x) => x.kind)).filter(([, v]) => v.length >= 10).map(([k, v]) => ({ k, irr: med(v.map((x) => x.irr)), hurdle: (med(ALL.firms.filter((f) => f.kind === k).map((f) => f.prem)) + iMean) / 100 }));
  const under = hk.filter((x) => x.irr < x.hurdle);
  const vaIqr = (() => { const v = firmRows.filter((x) => ["value_add_fund", "opportunity_fund", "syndicator"].includes(x.kind)); return v.length >= 4 ? q(v.map((x) => x.irr), 0.75) - q(v.map((x) => x.irr), 0.25) : NaN; })();
  grade("4 returns", "median firm KS-PME (unlevered, buys held 24+ months); kinds whose realised levered IRR clears their hurdle; IQR of value-add firm IRRs",
    `PME ${f3(pmeMed)}; ${hk.length - under.length} of ${hk.length} kinds clear their hurdle (${under.map((x) => `${x.k} ${pc(x.irr, 1)} vs ${pc(x.hurdle, 1)}`).join(", ") || "all clear"}); IQR all ${pc(iqr, 1)}, value-add/opportunistic ${pc(vaIqr, 1)}; oracle PME ${f3(mean(oracle))}`,
    `PME ≥ 1 [S: Kaplan & Schoar 2005] and realised ≥ hurdle; manager IQR ~2-4 pts for core, ~8-12 pts for value-add/opportunistic [S~: Cambridge Associates / Preqin RE fund benchmarks]`,
    pmeMed >= 1.0 && under.length <= hk.length / 4 ? "pass" : pmeMed >= 0.95 && under.length <= hk.length / 2 ? "weak" : "fail");
  if (under.length > hk.length / 4) WK.push({ key: "levered-below-hurdle", severity: under.length > hk.length / 2 ? "high" : "medium",
    behaviour: `On their own deed ledgers, ${under.length} of ${hk.length} kinds of money realise a median levered IRR below the hurdle they underwrite to, while the levered index made ${pc(mean(ALL.runs.map((r) => r.idxAnnL)), 1)} a year.`,
    evidence: under.map((x) => `${x.k} ${pc(x.irr, 1)} vs hurdle ${pc(x.hurdle, 1)}`).join("; ") + `; share of deeds below zero by kind in the section-4 table.`,
    repro: "node tools/firm-iq.mjs",
    smart_behaviour: "A manager that misses its target return across a fund's deals does not raise the next fund (Kaplan & Schoar 2005 on persistence and flows); the discipline is to underwrite exits at a cap no lower than entry and leverage only where the asset's yield beats the debt cost (positive leverage).",
    likely_code: "src/engine/plans.ts planValues (levered_irr basis: exit cap and rent growth assumptions), src/engine/rivals.ts (when value-add and syndicator money sells: holds well under plan in section 10)" });
  if (Number.isFinite(vaIqr) && vaIqr < 0.04) WK.push({ key: "too-alike", severity: "low",
    behaviour: `Value-add and opportunistic firms' realised returns are bunched: IQR ${pc(vaIqr, 1)} against real managers' ~8-12 points.`,
    evidence: `${firmRows.length} firms with 3+ scored buys.`, repro: "node tools/firm-iq.mjs",
    smart_behaviour: "Real value-add managers differ widely in sourcing, leverage and execution, so their outcomes spread (Cambridge Associates RE benchmarks).",
    likely_code: "src/engine/firmMind.ts (one premium/leverage draw per firm; edges in leasing and building cost only)" });
  if (!(pmeMed >= 1.0)) {
    const w = [...firmRows].sort((a, b) => a.pme - b.pme)[0];
    WK.push({ key: "trails-index", severity: pmeMed < 0.95 ? "high" : "medium",
      behaviour: `The median firm's buildings returned less than buying the town's index over the same months (PME ${f3(pmeMed)}).`,
      evidence: `${firmRows.length} firms with 3+ scored buys; worst ${w?.k} (${w?.kind}) PME ${f3(w?.pme)}; oracle PME ${f3(mean(oracle))}.`,
      repro: "node tools/firm-iq.mjs",
      smart_behaviour: "Top-quartile managers beat their benchmark by sourcing below-market (off-market, distressed, complex deals) and adding value through leasing and capex; the median core fund roughly matches ODCE, the median value-add fund beats it only gross of fees (NCREIF/Townsend; Pagliari 2017).",
      likely_code: "src/engine/plans.ts planValues (what each plan is assumed to add), src/engine/rivals.ts tickAssetManagement (the firm's leasing and capex), src/engine/propmarket.ts bidRound" });
  }
}

// ----------------------------------------------------------- 5. negotiation
say(`## 5. Negotiation`);
say();
const pv = (x) => x.state === "closed" ? (x.privAt ?? x.priv) : x.priv;
const NG = ALL.negs.filter((x) => pv(x)?.F > 0 && pv(x)?.W > 0);
const zone = (x) => pv(x).W >= pv(x).F;
const closed = NG.filter((x) => x.state === "closed" && x.px > 0);
const ENDED = new Set(["expired", "walked", "ended"]);
// a talk that ended with a zone: did the deed sell to anyone in the next twelve months, and at what against this buyer's W?
const compsBy = groupBy(ALL.comps, (x) => `${x.run}|${x.bbl}`);
const later = (x) => (compsBy[`${x.run}|${x.bbl}`] ?? []).find((c) => c.m >= x.endM && c.m <= x.endM + 12);
const failedZ = NG.filter((x) => ENDED.has(x.state) && zone(x));
const lostZ = failedZ.filter((x) => !later(x));
// WHO LEFT THE TABLE. A buyer with no offer in the talk's last live month (the seller's last month, or the
// month before the listing went) had left the room before the end: its team's places went to deals it ranked
// higher (the settle's drops, and the walks for a pursuit), or its cheque or covenant no longer cleared
// (propmarket.ts bidRound). That is the buyer's outside option, not a failure of the bargaining: a buyer whose
// place is worth more elsewhere has no zone with this seller once that is counted (Binmore, Rubinstein & Wolinsky
// 1986: an outside option binds when it beats the bargain). A talk lost with the buyer still at the table in its
// last month is a bargaining failure; that is the share the benchmark reads.
const lastLive = (x) => Math.min(x.T != null ? x.T : Infinity, x.endM - 1);
const leftRoom = (x) => (x.state === "walked" && x.why === "pursuit") || x.bidM == null || x.bidM < lastLive(x);
const doneNoZone = closed.filter((x) => x.px < pv(x).F * (1 - TOL) || x.px > pv(x).W * (1 + TOL));
const shareOf = (x) => (x.px - pv(x).F) / (pv(x).W - pv(x).F);
const shares = closed.filter(zone).filter((x) => pv(x).W > pv(x).F).map(shareOf);
say(`Firm-buyer talks ended: ${ALL.negs.length} (with a private read ${NG.length}): closed ${closed.length}, sold elsewhere ${NG.filter((x) => x.state === "sold-elsewhere").length}, expired ${NG.filter((x) => x.state === "expired").length}, walked ${NG.filter((x) => x.state === "walked").length}, ended unsold before the seller's deadline ${NG.filter((x) => x.state === "ended").length}. F is the seller's floor and W the buyer's limit, as the engine carried them privately (Negotiation.priv): at signing for a closed talk, at the last read for one that ended.`);
say(`Talks that ended with no deal although W ≥ F: ${failedZ.length}, by why ${JSON.stringify(Object.fromEntries(Object.entries(groupBy(failedZ, (x) => `${x.state}/${x.why ?? "-"}`)).map(([k, v]) => [k, v.length])))}. Of those, ${lostZ.length} (${pc(lostZ.length / Math.max(1, failedZ.length))}) saw the deed sell to nobody in the next twelve months (gains from trade lost to the market, not just to this buyer); the rest sold at a median ${f3(med(failedZ.filter(later).map((x) => later(x).px / pv(x).W)))} of this buyer's W.`);
say(`Of the ${lostZ.length} lost with a zone and nobody buying for a year, ${lostZ.filter(leftRoom).length} were lost after the buyer had left the room (no offer in the talk's last live month, or a walk for a pursuit: its places went to deals it ranked higher, or its cheque or covenant stopped clearing), and ${lostZ.filter((x) => !leftRoom(x)).length} with the buyer still at the table at the end (bargaining failures), by why ${JSON.stringify(Object.fromEntries(Object.entries(groupBy(lostZ.filter((x) => !leftRoom(x)), (x) => `${x.state}/${x.why ?? "-"}`)).map(([k, v]) => [k, v.length])))}.`);
say(`Closed outside [F, W] read the month the contract was signed, beyond the month's drift: ${doneNoZone.length} of ${closed.length}.`);
say(`Seller's share of the surplus (P − F)/(W − F) on closed talks: median ${f2(med(shares))}, p25 ${f2(q(shares, 0.25))}, p75 ${f2(q(shares, 0.75))} (n ${shares.length}); at exactly the buyer's limit (share ≥ 0.99): ${pc(shares.filter((x) => x >= 0.99).length / Math.max(1, shares.length))}.`);
say();
say(`| seller / its clock | n | median seller share | share ≥ 0.99 | median months open |`);
say(`|---|---|---|---|---|`);
for (const [k, rows] of Object.entries(groupBy(closed.filter(zone).filter((x) => pv(x).W > pv(x).F), (x) => `${x.seller}/${x.clock}`))) say(`| ${k} | ${rows.length} | ${f2(med(rows.map(shareOf)))} | ${pc(rows.filter((x) => shareOf(x) >= 0.99).length / rows.length)} | ${f2(med(rows.map((x) => x.endM - x.openedM)))} |`);
say();
{
  const zoneTalks = NG.filter(zone).filter((x) => x.state !== "sold-elsewhere");
  const allRate = lostZ.length / Math.max(1, zoneTalks.length);
  const failRate = lostZ.filter((x) => !leftRoom(x)).length / Math.max(1, zoneTalks.length);
  const s0 = med(shares);
  grade("5 negotiation", "seller's surplus share; talks with a zone that ended with the deed unsold for a year while the buyer was still at the table; deals signed outside the zone",
    `share ${f2(s0)} (${pc(shares.filter((x) => x >= 0.99).length / Math.max(1, shares.length))} at the buyer's limit); lost with a zone at the table ${pc(failRate)} of ${zoneTalks.length} (all lost with a zone ${pc(allRate)}, the rest after the buyer left the room for deals it ranked higher or for want of a cheque); outside [F,W] ${doneNoZone.length}`,
    `[S] Nash bargaining / Rubinstein 1982 with equal patience: ~0.5 (Binmore, Rubinstein & Wolinsky 1986); some failures with a zone are unavoidable with private values (Myerson & Satterthwaite 1983), so ≤20%; none signed outside the zone`,
    Number.isFinite(s0) && s0 > 0.3 && s0 < 0.7 && failRate <= 0.2 && doneNoZone.length <= 0.01 * closed.length ? "pass" : Number.isFinite(s0) && failRate <= 0.4 ? "weak" : "fail");
  if (failRate > 0.2) {
    const ex = [...lostZ].sort((a, b) => (pv(b).W - pv(b).F) / pv(b).F - (pv(a).W - pv(a).F) / pv(a).F)[0];
    WK.push({ key: "talks-fail-with-zone", severity: failRate > 0.4 ? "high" : "medium",
      behaviour: `${pc(failRate)} of firm-buyer talks that had a zone of agreement (W ≥ F) ended without a deal, with the buyer still at the table, and the deed then sold to nobody for a year (${pc(allRate)} counting the talks the buyer had left for deals it ranked higher).`,
      evidence: `${lostZ.length} of ${zoneTalks.length}; by why ${JSON.stringify(Object.fromEntries(Object.entries(groupBy(lostZ, (x) => `${x.state}/${x.why ?? "-"}`)).map(([k, v]) => [k, v.length])))}; widest: ${ex ? `${ex.run} bbl ${ex.bbl}, firm ${ex.firm} (${ex.kind}), via ${ex.via}, ${ex.state}/${ex.why ?? "-"} at month ${ex.endM}: F ${$M(pv(ex).F)}, W ${$M(pv(ex).W)}, opening ask ${$M(ex.A0)}, ${ex.offers} standing offers` : "—"}.`,
      repro: ex ? `SIZES=${ex.run.split("#")[0]} SEEDS=${Number(ex.run.split("#")[1]) + 1} node tools/firm-iq.mjs   (bbl ${ex.bbl}, talk ${ex.id}, opened month ${ex.openedM})` : "node tools/firm-iq.mjs",
      smart_behaviour: "A buyer who values a deed above the seller's floor gets it done: the broker surfaces the seller's number and the last offers come before the deadline (Ståhl 1972; Ma & Manove 1993, bargaining with deadlines); a pursuit is dropped only for a better one, and the drop is temporary (a firm re-engages when its pipeline frees).",
      likely_code: "src/engine/firmDeals.ts firmMove / firmBook (the firm's concession path and horizon Tb), pursuit walks (why 'pursuit'), src/engine/negotiation.ts" });
  }
  if (doneNoZone.length > 0.01 * closed.length) WK.push({ key: "deal-outside-zone", severity: "medium",
    behaviour: `${doneNoZone.length} of ${closed.length} firm-buyer talks closed at a price outside [seller floor, buyer limit] as read when the contract was signed.`,
    evidence: doneNoZone.slice(0, 3).map((x) => `${x.run} bbl ${x.bbl} m${x.endM}: P ${$M(x.px)} F ${$M(pv(x).F)} W ${$M(pv(x).W)}`).join("; "),
    repro: `SIZES=${doneNoZone[0].run.split("#")[0]} SEEDS=${Number(doneNoZone[0].run.split("#")[1]) + 1} node tools/firm-iq.mjs`,
    smart_behaviour: "Neither side signs past its own walk-away; a price that moves after signing is a re-trade with a reason (due-diligence findings).",
    likely_code: "src/engine/firmDeals.ts settle / postStanding (priv is recomputed monthly; the closing reads a later state)" });
}

// ----------------------------------------------------------- 6. development
say(`## 6. Development`);
say();
const S = ALL.starts;
const spr = S.filter((x) => x.yoc > 0 && x.cap > 0).map((x) => x.yoc - x.cap);
say(`Firm starts: ${S.length}. Yield on cost less the class's market cap at the start: median ${f2(med(spr))} pts, p10 ${f2(q(spr, 0.1))}, p90 ${f2(q(spr, 0.9))} (n ${spr.length}: the job carries its pro forma's yield on cost (cityJobs.yoc) on only these starts, so the spread test is thin).`);
say();
say(`| phase | starts | median spread (pts) | median class vacancy at start |`);
say(`|---|---|---|---|`);
for (const [k, rows] of Object.entries(groupBy(S, (x) => x.phase))) say(`| ${k} | ${rows.length} | ${f2(med(rows.filter((x) => x.yoc > 0 && x.cap > 0).map((x) => x.yoc - x.cap)))} | ${pc(med(rows.map((x) => x.vac)), 1)} |`);
say();
// starts against vacancy: by class, the month's starts against the class's vacancy relative to its run median
const vacRel = [], startsAt = [];
for (const R of results) {
  for (const cls of ["office", "retail", "multifamily", "industrial"]) {
    const vs0 = R.idx_.map((x) => x.vac?.[cls]).filter(Number.isFinite);
    const vm = med(vs0);
    for (const x of R.idx_) { if (!Number.isFinite(x.vac?.[cls])) continue; vacRel.push(x.vac[cls] - vm); startsAt.push(R.starts.filter((s0) => s0.m === x.m && s0.use === cls).length); }
  }
}
const sv = slope(vacRel, startsAt);
const peakShare = S.filter((x) => x.phase === "peak").length / Math.max(1, S.length);
say(`Starts against their class's vacancy (relative to the run's median): ${f3(sv.b)} starts a month per point of vacancy (± ${f3(sv.se)}). Share of starts made at a peak: ${pc(peakShare)}.`);
say();
{
  const m = med(spr);
  grade("6 development", "median yield-on-cost spread over market cap at start; starts' slope on vacancy",
    `${f2(m)} pts; slope ${f3(sv.b)}±${f3(sv.se)}; ${pc(peakShare)} at peaks`,
    `1.5-2.5 pts development spread [S~: PropertyMetrics / Wall Street Prep development-spread rule, as firmMind.ts cites]; starts fall as vacancy rises (DiPasquale & Wheaton 1996 ch. 10)`,
    S.length < 5 ? "weak" : m >= 1.0 && m <= 3.5 && !(sv.b > 2 * sv.se) ? "pass" : m >= 0.5 ? "weak" : "fail");
  if (S.length >= 5 && !(m >= 1.0)) WK.push({ key: "thin-dev-spread", severity: "medium",
    behaviour: `Firms break ground at a median yield on cost only ${f2(m)} points over the market cap rate.`,
    evidence: `${spr.length} starts; p10 ${f2(q(spr, 0.1))}.`, repro: "node tools/firm-iq.mjs",
    smart_behaviour: "Developers require 150-250 bp of yield-on-cost over the exit cap to pay for construction and lease-up risk (PropertyMetrics; ULI).",
    likely_code: "src/engine/dev.ts (breakCityGround, firmDevReview), src/engine/rivals.ts firmHurdle" });
  if (sv.b > 2 * sv.se) WK.push({ key: "builds-into-vacancy", severity: "medium",
    behaviour: `Firm starts rise with their class's vacancy (${f3(sv.b)} per point).`, evidence: `slope ± ${f3(sv.se)}`, repro: "node tools/firm-iq.mjs",
    smart_behaviour: "Starts follow the vacancy gap: below-natural vacancy and rising rents (DiPasquale & Wheaton 1996).",
    likely_code: "src/engine/dev.ts pro forma occupancy assumptions" });
}

// ------------------------------------------------------- 7. capital/leverage
say(`## 7. Capital and leverage`);
say();
const FM = ALL.fm;  // [m, kind, ltv, tgt, max, cashShare, stress, aum, deeds, run, phase]
say(`| kind | firm-months | median LTV | target | ceiling | months over ceiling | median LTV in recession/depression | median cash share | months in stress |`);
say(`|---|---|---|---|---|---|---|---|---|`);
for (const [k, rows] of Object.entries(groupBy(FM.filter((x) => x[7] > 0), (x) => x[1])).sort(([a], [b]) => kindSort(a, b))) {
  const down = rows.filter((x) => x[10] === "recession" || x[10] === "depression");
  say(`| ${k} | ${rows.length} | ${pc(med(rows.map((x) => x[2])))} | ${pc(med(rows.map((x) => x[3])))} | ${pc(med(rows.map((x) => x[4])))} | ${pc(rows.filter((x) => x[2] > x[4] + 0.005).length / rows.length)} | ${pc(med(down.map((x) => x[2])))} | ${pc(med(rows.map((x) => x[5])))} | ${pc(rows.filter((x) => x[6]).length / rows.length)} |`);
}
say();
const firmYears = ALL.firms.reduce((a, f) => a + Math.max(0, f.yrs), 0);
const fails = ALL.firms.filter((f) => f.end === "failed").length;
const lost = ALL.realised.filter((x) => x.mult === 0).length, forced = ALL.realised.filter((x) => x.forced).length;
// deeds lost against every deed-year the firms held (their whole books, the opening's included, as the realised rows are)
const heldDeedYears = FM.reduce((a, x) => a + (x[8] ?? 0) / 12, 0);
say(`Failures: ${fails} firms in ${firmYears.toFixed(0)} firm-years (${pc(fails / Math.max(1, firmYears), 2)} a year). Deeds lost to a lender: ${lost}; forced sales: ${forced}; against ${heldDeedYears.toFixed(0)} deed-years held (${pc(lost / Math.max(1, heldDeedYears), 2)} a deed-year lost).`);
const forcedComps = C.filter((x) => x.s && x.dis);
say(`Firm sales on distress terms by cap tercile: ${JSON.stringify(Object.fromEntries(Object.entries(groupBy(forcedComps, (x) => x.ter)).map(([k, v]) => [k, v.length])))}.`);
say();
{
  const overShare = FM.filter((x) => x[7] > 0 && x[2] > x[4] + 0.005).length / Math.max(1, FM.filter((x) => x[7] > 0).length);
  const lossRate = lost / Math.max(1, heldDeedYears);
  grade("7 capital and leverage", "firm-months over their own LTV ceiling; deeds lost to lenders a deed-year; firm failures a year",
    `${pc(overShare, 1)} over ceiling; ${pc(lossRate, 2)} lost/deed-yr; ${pc(fails / Math.max(1, firmYears), 2)} fail/firm-yr`,
    `[S] US commercial-bank CRE delinquency averaged ~2-3% since 1991 and peaked ~9% in 2010 (Federal Reserve, Charge-off and Delinquency Rates); life-company CRE loan default ~1%/yr average (ACLI, Esaki & Goldman 2005)`,
    overShare <= 0.05 && lossRate <= 0.03 ? "pass" : overShare <= 0.15 && lossRate <= 0.06 ? "weak" : "fail");
  const byK = Object.entries(groupBy(FM.filter((x) => x[7] > 0), (x) => x[1])).map(([k, v]) => ({ k, over: v.filter((x) => x[2] > x[4] + 0.005).length / v.length, stress: v.filter((x) => x[6]).length / v.length, n: v.length })).filter((x) => x.over > 0.1);
  if (byK.length) WK.push({ key: "builders-over-ceiling", severity: "medium",
    behaviour: `Some kinds of money run above their own mandate's leverage ceiling for long stretches: ${byK.map((x) => `${x.k} ${pc(x.over)} of months over, ${pc(x.stress)} in stress`).join("; ")}.`,
    evidence: `firm-months by kind (section 7 table); ceiling is mind.ltvMax (firmMind.ts CAPITAL).`, repro: "node tools/firm-iq.mjs",
    smart_behaviour: "A builder's construction lender sizes the loan to 55-70% of cost and the sponsor funds equity first; a sponsor past its covenant sells or recapitalises a job (a JV partner, preferred equity) rather than running over (Peiser & Hamilton, Professional Real Estate Development, ch. on financing).",
    likely_code: "src/engine/rivals.ts (development equity draws, cureOrStop, deleveraging rungs), src/engine/dev.ts" });
  if (overShare > 0.05) WK.push({ key: "over-ltv-ceiling", severity: overShare > 0.15 ? "high" : "medium",
    behaviour: `Firms spend ${pc(overShare, 1)} of their months above their own mandate's LTV ceiling.`,
    evidence: `${FM.length} firm-months; see the table in section 7 for the kinds.`, repro: "node tools/firm-iq.mjs",
    smart_behaviour: "A fund at its LPA leverage cap sells or pays down before the next valuation date; a REIT protects its bond covenants (60%) with equity raises or asset sales.",
    likely_code: "src/engine/rivals.ts (deleveraging rungs, ltvCeiling), src/engine/rivalDebt.ts" });
}

// ------------------------------------------------------ 8. information use
say(`## 8. Information use (motivated sellers, REO, mispriced listings)`);
say();
say(`Listings read at each month's end (a listing posted and sold inside one month is never seen there: ${ALL.sameMonth.length} such prints, ${ALL.sameMonth.filter((x) => x.mv > 0 && x.px < 0.85 * x.mv).length} of them under 0.85 of the mark). "The room covers the ask": the best firm number in the room (bidRound, every firm's best plan) is at or above the ask the month it is first seen, so by the firms' OWN lights it is a buy at the ask; the player can take any listing at its ask that month (actions.ts buyListing).`);
say();
const LI = ALL.listings;
const disc = (x) => x.mv > 0 ? x.ask / x.mv : NaN;
const row8 = (label, rows) => {
  const sold = rows.filter((x) => x.soldM != null);
  say(`| ${label} | ${rows.length} | ${pc(sold.length / Math.max(1, rows.length))} | ${f2(med(sold.map((x) => x.soldM - x.seenM)))} | ${pc(sold.filter((x) => x.soldM - x.seenM <= 1).length / Math.max(1, rows.length))} | ${f3(med(sold.map((x) => x.px / x.ask)))} | ${f3(med(sold.map((x) => x.px / x.mv)))} |`);
  return { rows, sold };
};
say(`| listings seen at a month's end | n | sold | median months from first seen | sold by the next month | median price/ask | median price/mark |`);
say(`|---|---|---|---|---|---|---|`);
const covered = row8("the room covers the ask (firms' own numbers)", LI.filter((x) => x.top > 0 && x.top >= x.ask));
row8("the room is under the ask", LI.filter((x) => x.top > 0 && x.top < x.ask));
row8("no firm number at all", LI.filter((x) => x.top === 0));
const ch = row8("ask < 0.85 × mark (diagnostic)", LI.filter((x) => disc(x) < 0.85));
row8("ask 0.95-1.10 × mark", LI.filter((x) => disc(x) >= 0.95 && disc(x) <= 1.1));
row8("distressed seller", LI.filter((x) => x.dis && !x.rcv));
row8("REO (receiver/lender)", LI.filter((x) => x.rcv));
row8("deadline sellers (fund life, estate, non-core)", LI.filter((x) => x.reason && x.reason !== "voluntary" && x.reason !== "receiver"));
say();
{
  const cv = covered.rows, fast = cv.filter((x) => x.soldM != null && x.soldM - x.seenM <= 1).length / Math.max(1, cv.length);
  const neverC = cv.filter((x) => x.soldM == null).length / Math.max(1, cv.length);
  const mm = med(covered.sold.map((x) => x.soldM - x.seenM));
  grade("8 information use", "listings whose ask the room's own best number covers: share bought by the next month; share never sold off that listing",
    `${pc(fast)} by the next month; median ${f2(mm)} months; ${pc(neverC)} never sold off the listing (n ${cv.length}); deep-discount listings (diagnostic) ${pc(ch.sold.filter((x) => x.soldM - x.seenM <= 1).length / Math.max(1, ch.rows.length))} by the next month`,
    `the player's speed: any listing taken at its ask the month it is seen; a very good acquisitions team reads every new offering in days [S~: RCA/MSCI time-on-market for well-priced institutional listings is weeks, not quarters]`,
    fast >= 0.8 ? "pass" : fast >= 0.5 ? "weak" : "fail");
  if (fast < 0.8) {
    const ex = cv.filter((x) => x.soldM == null || x.soldM - x.seenM > 2).sort((a, b) => b.top / b.ask - a.top / a.ask)[0];
    WK.push({ key: "slow-on-bargains", severity: fast < 0.5 ? "high" : "medium",
      behaviour: `Listings whose ask is at or under the best firm's own number sit on the tape: only ${pc(fast)} are bought by the next month (median ${f2(mm)} months) and ${pc(neverC)} never sell off that listing, though the player could take each at its ask the month it appears.`,
      evidence: `${cv.length} such listings; e.g. ${ex ? `${ex.run} bbl ${ex.bbl}, seen month ${ex.seenM} at ask ${$M(ex.ask)}, the room's best number ${$M(ex.top)} (${ex.n} firms in the room; mark ${$M(ex.mv)}; ${ex.seller}, ${ex.reason ?? "-"}), ${ex.soldM == null ? `came off unsold month ${ex.goneM}` : `sold month ${ex.soldM} at ${$M(ex.px)} to ${ex.buyer}`}` : "—"}.`,
      repro: ex ? `SIZES=${ex.run.split("#")[0]} SEEDS=${Number(ex.run.split("#")[1]) + 1} node tools/firm-iq.mjs   (bbl ${ex.bbl}, seen month ${ex.seenM})` : "node tools/firm-iq.mjs",
      smart_behaviour: "A buyer whose own underwriting clears the asking price signs at or near the ask before a rival does (a 'pre-emptive' bid); alternating offers that leave a covered ask open for months hand the deal to whoever moves first (Real Capital Analytics deal-timing data; standard broker practice of a call-for-offers date).",
      likely_code: "src/engine/firmDeals.ts firmBook / firmMove (the opening b0 below the ask and the concession path), src/engine/propmarket.ts tapeLook / planTapeLooks, src/engine/beliefs.ts hearsOfListing" });
  }
}

// ---------------------------------------------------------------- 9. variety
say(`## 9. Variety: do the kinds of money behave as documented?`);
say();
say(`| kind | buys | median price/mark | median buy cap − index cap | distress/REO share | median hold months (sold) | plans | median LTV |`);
say(`|---|---|---|---|---|---|---|---|`);
const kv = {};
for (const [k, rows] of Object.entries(groupBy(D, (d) => d.kind)).sort(([a], [b]) => kindSort(a, b))) {
  const ltv = med(FM.filter((x) => x[1] === k && x[7] > 0).map((x) => x[2]));
  const hold = med(rows.filter((d) => d.exit.how === "sale").map((d) => d.held));
  const plans = Object.entries(groupBy(rows, (d) => d.plan ?? "?")).map(([p, v]) => `${p} ${v.length}`).join(", ");
  kv[k] = { ltv, hold, cap: med(rows.filter((d) => d.capAt > 0).map((d) => d.cap - d.capAt)), dis: rows.filter((d) => d.dis || d.receiver).length / rows.length };
  say(`| ${k} | ${rows.length} | ${f3(med(rows.map((d) => d.px / d.mv)))} | ${f2(kv[k].cap)} | ${pc(kv[k].dis)} | ${f2(hold)} | ${plans} | ${pc(ltv)} |`);
}
say();
{
  const core = ["pension_sma", "core_open_end", "reit_nontraded", "cross_border"].map((k) => kv[k]).filter(Boolean);
  const opp = ["value_add_fund", "opportunity_fund", "syndicator"].map((k) => kv[k]).filter(Boolean);
  const checks = [];
  const avg = (a, f) => mean(a.map(f));
  if (core.length && opp.length) {
    checks.push(["core levers less than value-add/opportunistic", avg(core, (x) => x.ltv) < avg(opp, (x) => x.ltv)]);
    checks.push(["core buys at lower caps (pays for quality)", avg(core, (x) => x.cap) < avg(opp, (x) => x.cap)]);
    checks.push(["value-add/opportunistic take more distress", avg(opp, (x) => x.dis) >= avg(core, (x) => x.dis)]);
    const ch0 = avg(core, (x) => x.hold), oh = avg(opp, (x) => x.hold);
    if (Number.isFinite(ch0) && Number.isFinite(oh)) checks.push(["core holds longer", ch0 > oh]);
  }
  if (kv.merchant_builder && Number.isFinite(kv.merchant_builder.hold)) checks.push(["merchant builders sell within 3 years", kv.merchant_builder.hold <= 36]);
  for (const [t, ok] of checks) say(`- ${ok ? "holds" : "does not hold"}: ${t}`);
  say();
  const okN = checks.filter((x) => x[1]).length;
  grade("9 variety", "documented differences between kinds of money that hold",
    `${okN} of ${checks.length}`, `[S] NCREIF/INREV style definitions (core ≤30% LTV, stabilised, long hold; value-add 40-65%; opportunistic 55-80%, distress, 5-7 yr holds); merchant builders 1-3 yr (firmMind.ts CAPITAL)`,
    checks.length && okN === checks.length ? "pass" : okN >= checks.length - 1 && checks.length ? "weak" : "fail");
  for (const [t, ok] of checks) if (!ok) WK.push({ key: `variety-${t.split(" ").slice(0, 3).join("-")}`, severity: "low",
    behaviour: `Documented difference between kinds of money does not hold: ${t}.`, evidence: JSON.stringify(kv), repro: "node tools/firm-iq.mjs",
    smart_behaviour: "Style boxes are real: core funds hold stabilised assets at low leverage for decades, value-add and opportunity funds buy broken assets with leverage and sell in 3-7 years (NCREIF/Townsend style definitions; INREV).",
    likely_code: "src/engine/firmMind.ts CAPITAL rows, src/engine/plans.ts boxAdmits/planValues, src/engine/rivals.ts sell clocks" });
}

// ------------------------------------------------------------ 10. more checks
say(`## 10. What else a top professional would check`);
say();
// holds against the mandate: deals bought in time to have run their plan
const firmsK = Object.fromEntries(ALL.firms.map((f) => [`${f.run}|${f.id}`, f]));
const runLen = Object.fromEntries(ALL.runs.map((r) => [r.tag, r.months]));
const holdRows = D.filter((d) => d.exit.how === "sale");
const flips = holdRows.filter((d) => d.held < 12);
const flipGain = flips.map((d) => d.exit.px / d.px - 1);
say(`| kind | planned hold | buys with 6+ years to run | sold inside 3 years | median months held (sold) |`);
say(`|---|---|---|---|---|`);
const early = {};
for (const [k, rows] of Object.entries(groupBy(D, (d) => d.kind)).sort(([a], [b]) => kindSort(a, b))) {
  const plan = med(rows.map((d) => firmsK[`${d.run}|${d.firm}`]?.hold).filter(Number.isFinite));
  const old = rows.filter((d) => runLen[d.run] - d.m >= 72);
  const e3 = old.filter((d) => d.exit.how === "sale" && d.held < 36).length / Math.max(1, old.length);
  early[k] = { plan, e3, n: old.length };
  say(`| ${k} | ${Number.isFinite(plan) ? `${plan.toFixed(1)} y` : "indefinite"} | ${old.length} | ${pc(e3)} | ${f2(med(rows.filter((d) => d.exit.how === "sale").map((d) => d.held)))} |`);
}
say();
say(`Inside-a-year resales: ${flips.length} of ${holdRows.length} sales, median price change ${pc(med(flipGain), 1)}; round-trip costs a real firm ~3-5% [S~: brokerage 1-2% each way, transfer taxes, legal].`);
const conc = Object.values(groupBy(D, (d) => `${d.run}|${d.firm}`)).filter((r) => r.length >= 4).map((r) => { const g0 = groupBy(r, (d) => d.cls); return Object.values(g0).reduce((a, v) => a + (v.length / r.length) ** 2, 0); });
say(`Class concentration of each firm's buys (HHI, firms with 4+ buys): median ${f2(med(conc))}.`);
say();
{
  // the indefinite-hold kinds of money (core, REIT, family, operator) and their sales inside three years
  const longK = Object.entries(early).filter(([k, v]) => !Number.isFinite(v.plan) && v.n >= 10);
  const e3 = mean(longK.map(([, v]) => v.e3));
  grade("10 hold discipline", "share of buys by indefinite-hold money (core, REIT, family, operator) sold inside 3 years, among buys with 6+ years to run",
    `${pc(e3)} (${longK.map(([k, v]) => `${k} ${pc(v.e3)}`).join(", ")}); flips inside a year ${pc(flips.length / Math.max(1, holdRows.length))}`,
    `[S] direct and core investors hold a median ~12 years, funds ~6 (Ghent, J. Financial Economics 2021, on RCA data); transaction costs of 3-5% make sub-3-year sales by long-hold money rare`,
    e3 <= 0.15 ? "pass" : e3 <= 0.3 ? "weak" : "fail");
  if (e3 > 0.15) {
    const ex = D.filter((d) => !Number.isFinite(early[d.kind]?.plan) && d.exit.how === "sale" && d.held < 36 && runLen[d.run] - d.m >= 72).sort((a, b) => a.held - b.held)[0];
    const sb = ALL.sellBelow;
    WK.push({ key: "long-hold-money-churns", severity: e3 > 0.3 ? "high" : "medium",
      behaviour: `Money that means to hold for good (pension and insurance accounts, core funds, REITs, families, operators) sells ${pc(e3)} of its buys within three years. ${sb ? `Of unforced firm sales, ${pc(sb.below / Math.max(1, sb.n))} went below the seller's own hold value.` : ""}`,
      evidence: `${longK.map(([k, v]) => `${k} ${pc(v.e3)} of ${v.n}`).join(", ")}; e.g. ${ex ? `${ex.run} bbl ${ex.bbl}, ${ex.kind} bought month ${ex.m} at ${$M(ex.px)}, sold month ${ex.exit.m} at ${$M(ex.exit.px)}` : "—"}${sb?.ex ? `; furthest below its own hold value: ${sb.ex.run} bbl ${sb.ex.bbl} month ${sb.ex.m} (${sb.ex.kind}) at ${$M(sb.ex.px)} against keep ${$M(sb.ex.keep)}` : ""}.`,
      repro: ex ? reproOf(ex) : "node tools/firm-iq.mjs",
      smart_behaviour: "A core or family owner sells only when a buyer pays more than the asset is worth to it on its own plan (or to rebalance), so its holds run a decade (Ghent 2021; NCREIF: core property turnover ~5-8% of the index a year).",
      likely_code: "src/engine/rivals.ts sell triggers (mandate sales, deleveraging, sellerCanWait, rebalancing), src/engine/firmDeals.ts quiet sales, src/engine/plans.ts owner clause" });
  }
}

// ============================================================ the scorecard
say(`## Scorecard`);
say();
say(`| test | metric | firms | benchmark | grade |`);
say(`|---|---|---|---|---|`);
for (const x of SC) say(`| ${x.test} | ${x.metric} | ${x.firms} | ${x.benchmark} | ${x.grade} |`);
say();
say(`## Weaknesses`);
say();
for (const w of WK) { say(`- **${w.key}** (${w.severity}): ${w.behaviour} Evidence: ${w.evidence} Repro: \`${w.repro}\`. A very good firm: ${w.smart_behaviour} Likely code: ${w.likely_code}.`); }

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, L.join("\n") + "\n");
writeFileSync(JSON_OUT, JSON.stringify({ scorecard: SC, weaknesses: WK, runs: ALL.runs }, null, 1));
console.log(L.join("\n"));
console.error(`wrote ${OUT} and ${JSON_OUT}`);
