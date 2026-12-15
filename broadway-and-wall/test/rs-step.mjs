// THE MONTH'S STEPS IN RUST, PROVED BY REPLAY (RUST_PORT_PLAN.md phase 3).
//
// A step of the month ported to Rust (engine-rs/src/month) runs on the typed
// state (engine-rs/src/state). For each state of a real game (a new game and
// --months months on two seeds), each ported step is run twice on the same
// input — the state read back from its own JSON, so both sides start from the
// very same numbers — once by the TypeScript function and once in Rust, and
// every value of the two states after it must be the same (Object.is on
// numbers; object keys compared as sets: a Rust struct writes its fields in
// their declared order, a JavaScript object in the order they were set).
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-step.mjs --typed <dir> [--months 12] [--seeds 550991,12007] [--steps tickOilPrice,...] [--skip ...] [--fuzz 8] [--shard i/n]
//
// --fuzz N: a real game's early months leave most branches unexercised (no
// oil shock yet, no loss year), so each state is also replayed N more times
// with its scalars jittered: every number held directly on s, s.econ,
// s.economy and the objects one level under them is scaled by a factor in
// [-1, 3) (some go negative, some cross zero), keys absent stay absent, the
// month and the seed kept. The
// inputs are off the game's path on purpose: the step must agree everywhere.
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const { permittedUse } = await import("./permitted-use.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-step: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 12));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
/** Each ported step and how TypeScript runs it on a state. */
/** debtClaims's line at the month's opening: as it stands, or a draw already made this month (the notice's two ways). */
const drawnAtOpenOf = (s) => (s.loc?.drawnTotal ?? 0) - (s.month % 2 ? 0 : 2.5e5);
const ALL = {
  tickOilPrice: (s) => E.tickOilPrice(s),
  tickOpexInputs: (s) => E.tickOpexInputs(s),
  tickApprLag: (s) => E.tickApprLag(s),
  syncFiledPlans: (s) => E.syncFiledPlans(s),
  stepCredit: (s) => E.stepCredit(s),
  tickIndustryCycle: (s) => E.tickIndustryCycle(s),
  // not a step: the cause ledger's economy entries, every one asked for (why.ts, economy.ts, households.ts)
  whyEcon: (s) => {
    for (const k of E.SECTORS) E.whyTrade(s, k);
    E.whyTown(s);
    for (let i = 0; i < E.INDUSTRY_IDS.length; i++) { E.whyIndustry(s, i); E.whyExports(s, i); }
    for (const c of Object.keys(E.SPEND_BRIDGE)) E.whyHouseholdSpend(s, c);
  },
  tickSwans: (s) => E.tickSwans(s),
  settleSupplyDeliveries: (s) => E.settleSupplyDeliveries(s),
  reconcileSupplyQueue: (s) => E.reconcileSupplyQueue(s, parcels),
  clawbackSlippedDeliveries: (s) => E.clawbackSlippedDeliveries(s),
  // the city's jobs funded (rivals.ts fundJobs), with the parcel table as sim.ts passes it
  fundJobs: (s) => E.fundJobs(s, parcels),
  // City Hall's month (citygov.ts tickCityGov)
  tickCityGov: (s) => E.tickCityGov(s),
  // the variance board and the landmarks commission (zoning.ts tickPlanning)
  tickPlanning: (s) => E.tickPlanning(s, parcels, Object.keys(parcels)),
  // a broker's off-market call (actions.ts tickBrokerCalls), over the table's lots in its order
  tickBrokerCalls: (s) => E.tickBrokerCalls(s, parcels, Object.keys(parcels)),
  // broker.ts tickEarlyLooks: private windows closing (actions.ts tickListingAbsorption's first step)
  tickEarlyLooks: (s) => E.tickEarlyLooks(s),
  // firmDeals.ts reviewTape: the month's review of the tape (tickListingAbsorption's second step)
  reviewTape: (s) => E.reviewTape(s, parcels),
  // not a step: the tape's talks' own pieces (engine-rs tapetalk.rs) on every listing — who sells it, the best firm
  // standing on it, its last month, its floor, whether it is a voluntary listing at its reserve; each firm's team's
  // talks; then, by turns, a receiver's sale settled, your contract struck at the ask, a failed round on the cap or
  // land tape, the round that closed on the last trade's print, and the street's ties and the firms' beliefs
  tapeTalkAll: (s) => {
    const out = [], live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    for (const r of s.rivals ?? []) out.push(E.talkRoom(s, r));
    for (const li of s.listings ?? []) {
      const so = E.sellerOf(s, parcels, li.bbl), top = E.standingTop(s, li.bbl);
      out.push(so.kind, so.name, top.price, top.firmId ?? null, top.n, E.lastMonthOf(s, li), E.listingReserve(li), E.voluntaryAtReserve(li));
    }
    const bidsFor = (li) => live.slice(0, 3).map((r, k) => ({ r, max: li.ask, bid: Math.round(li.ask * (0.6 + 0.1 * k)), uw: { V: 0, r: 0, re: 0, rd: 0.06 + 0.01 * k, w: 0.55 + 0.05 * k, g: 0 }, ...(k === 1 ? { kind: "build" } : {}) }));
    (s.listings ?? []).slice().forEach((li, i) => {
      const rec = E.resolveRec(parcels, s, li.bbl);
      if (!rec) return;
      const building = rec.class !== "land" && rec.bldgArea > 0;
      if (i % 5 === 0) { E.settleReoSale(s, li, li.ask * 0.8); E.settleReoSurplus(s, li, li.ask * 1.2); }
      if (i % 7 === 1) { const so = E.sellerOf(s, parcels, li.bbl); out.push(E.strikeDeal(s, parcels, li.bbl, li.ask, so, rec.address).err ? 1 : 0); }
      if (i % 3 === 2) {
        if (building) E.noteRoundFailed(s, parcels, rec, li, { bids: i % 2 ? bidsFor(li) : [], n: 3, view: E.dealView(s, rec, li.bbl, li.ask) });
        else E.noteLandRoundFailed(s, rec, li, { bids: bidsFor(li) });
      }
    });
    const p = s.capTape?.at(-1), li0 = p && (s.listings ?? []).find((l) => l.bbl === p.bbl);
    if (p && li0) E.noteRoundClosed(s, p.bbl, { bids: bidsFor(li0), n: 4 }, p.c > 6 ? 7.25 : null);
    for (const r of live.slice(0, 4)) { E.tie(s, r.id).beats++; out.push(E.whyBelief(s, r, "office")); }
    out.push(E.whyBelief(s, null, "retail"));
    return out;
  },
  // not a step: whether an off-market ask earns the call on yield (value.ts worthTheCall), on every 17th lot at
  // 0.95, 1.05 and 1.3 times its street value, against the tape as it stands
  worthCallAll: (s) => Object.keys(parcels).filter((_, i) => i % 17 === 3).flatMap((b) => {
    const rec = E.resolveRec(parcels, s, b);
    if (!rec) return [-2];
    const v = E.assetValue(rec, s.econ, E.gradeOf(s, rec));
    return [0.95, 1.05, 1.3].map((k) => E.worthTheCall(s, parcels, rec, b, v * k, v) ? 1 : 0);
  }),
  // not a step: what a sale of each of your deeds nets at three prices (actions.ts saleProceedsToSeller,
  // sellerCashAtClose, saleClosesIntoExchange, vehicles.ts exchangeMinPrice)
  saleProceedsAll: (s) => Object.values(s.holdings ?? {}).flatMap((h) => [0.3, 1, 1.6].flatMap((k) => {
    const px = Math.round(Math.max(1e5, h.costBasis) * k);
    const x = E.saleProceedsToSeller(s, parcels, h, px);
    return [x.net, x.gain, x.tax, x.kick, x.breakFee, x.release, x.loanPayoff, x.toSeller, x.partner, x.investors, x.forgiven,
      E.saleClosesIntoExchange(s, h, x.tax) ? 1 : 0, E.exchangeMinPrice(s, h, px), E.sellerCashAtClose(s, parcels, h, px)];
  })),
  // not a step: a half-built job taken over with its site (dev.ts takeoverEquityNeed, takeoverDevelopment;
  // contractors.ts takeoverPrice) on every listing that carries one, then the records a closing leaves with a
  // holder and a firm (owners.ts credit, rivals.ts tie) for the first few deeds and firms
  takeoverAll: (s) => {
    const out = [];
    for (const li of [...s.listings]) {
      const half = li.halfBuilt;
      if (!half) continue;
      const tp = E.takeoverPrice(s, li.bbl, half.sf, half.costToComplete, half.gcBid);
      out.push(E.takeoverEquityNeed(s, parcels, li.bbl, half), tp.cost, tp.bid ? tp.bid.markup : -1);
      E.takeoverDevelopment(s, parcels, li.bbl, half);
      E.takeoverDevelopment(s, parcels, li.bbl, half);   // the job is yours now: a second call leaves it be
    }
    for (const b of Object.keys(s.holdings ?? {}).slice(0, 4)) E.credit(s, `own:${b}`);
    for (const r of (s.rivals ?? []).slice(0, 4)) out.push(++E.tie(s, r.id).deals);
    return out;
  },
  // your month as a seller (actions.ts tickSales: the holdout, the unsolicited caller, a campaign's early and due
  // bids, lapses, the quiet room, the late bidder, a leased fee's caller, then the broker's standing instructions)
  tickSales: (s) => E.tickSales(s, parcels, adjacency),
  // not a step: who rings about each of your deeds, and why (actions.ts unsolicitedBidder), at a twentieth of its
  // mark and at the mark: the firm, the assembler's drawn premium, the reason
  unsolicitedAll: (s) => Object.values(s.holdings ?? {}).flatMap((h) => {
    const rec = E.resolveRec(parcels, s, h.bbl);
    if (!rec) return [-2];
    const v = E.ownedHoldingValue(s, parcels, h);
    return [0.05, 1].flatMap((k) => {
      const b = E.unsolicitedBidder(s, parcels, adjacency, rec, h, v * k);
      return b ? [s.rivals.indexOf(b.firm), b.mult ?? -1, b.why.length] : [-1, 0, 0];
    });
  }),
  // not a step: the pieces your purchase reads (actions.ts incomingDeposits, conveyedGrade; fund.ts fundSplitOf,
  // splitCheques, recordAllocation; broker.ts creditBrokerFee; firm.ts describeFirm; investors.ts heldByRaises;
  // debt.ts playerRate) on every listing, approach and 29th lot; the cheques at three sizes and three splits;
  // every desk's matched coupon on the first few deeds; a broker's fee and an allocation recorded on each listing
  buyPiecesAll: (s) => {
    const nums = [], words = [];
    const bs = [...s.listings.map((l) => l.bbl), ...Object.keys(s.approaches ?? {}), ...Object.keys(parcels).filter((_, i) => i % 29 === 5)];
    for (const b of bs) {
      nums.push(E.incomingDeposits(s, b));
      const rec = E.resolveRec(parcels, s, b);
      words.push(rec ? E.conveyedGrade(s, rec, b) : "-");
    }
    nums.push(E.fundSplitOf(s));
    for (const eq of [0, 1e6, 3e7]) for (const sp of [0, 0.4, 1]) {
      const c = E.splitCheques(s, eq, sp, 5e6);
      nums.push(c.fundPart, c.fromFundCash, c.fundCall, c.sponsorPart, c.fundShort ? 1 : 0, c.sponsorShort ? 1 : 0, c.entitled);
    }
    const rk = Object.keys(s.raises ?? {});
    nums.push(E.heldByRaises(s), E.heldByRaises(s, rk[0]));
    words.push(E.describeFirm(s), E.describeFirm(s, { withEpithet: false }));
    for (const h of Object.values(s.holdings ?? {}).slice(0, 3)) for (const p of E.PRODUCTS) {
      const r = E.playerRate(s, p, 6 + (h.costBasis % 3), h.costBasis * 0.6, h.costBasis, h.costBasis * 0.06, h.condition, "office");
      nums.push(r.ratePct, r.sheetPct, E.allInCostPct(p, r.ratePct));
    }
    for (const li of s.listings.slice(0, 6)) {
      E.creditBrokerFee(s, li.bbl);
      nums.push(E.recordAllocation(s, li.bbl, "x", 1e7, 0.3, 0.8) ? 1 : 0, E.recordAllocation(s, li.bbl, "x", 1e7, 0.9, 0.8) ? 1 : 0);
    }
    return [nums, words];
  },
  // not a step: the loan a desk writes you on a purchase (actions.ts buyQuote) for the first eight listings and three
  // of your deeds, all cash and on every desk, at full and half leverage, at the ask and a third over it
  buyQuoteAll: (s) => {
    const nums = [], words = [];
    const bs = [...s.listings.slice(0, 8).map((l) => [l.bbl, l.ask]), ...Object.values(s.holdings ?? {}).slice(0, 3).map((h) => [h.bbl, h.costBasis]), ["9999999999", 1e6]];
    for (const [b, ask] of bs) for (const id of ["cash", ...E.PRODUCTS.map((p) => p.id)]) for (const [lev, k] of [[1, 1], [0.5, 1.33], [1, 25]]) {
      const q = E.buyQuote(s, parcels, b, Math.round(ask * k), id, lev);
      nums.push(q.principal, q.ratePct, q.sheetPct ?? -1, q.equity, q.deposits, q.capPremium, q.pointsFee, q.ltvCap, q.uwDscr, q.appraised, q.uwBasis, q.overpay,
        q.allInPct, q.uwNoi, q.modelBound ? 1 : 0, q.reqDscr, q.stabValue, q.stabNoi);
      words.push(q.bind, q.sheetWhy ?? "-", q.advanceWhy ?? "-", q.guarantorWhy ?? "-");
    }
    return [nums, words];
  },
  // not a step: what a firm reads when it answers a seller (firmdeals.rs): the street's appetite (rivals.ts
  // marketAppetite), a buyer's read of a seller's concessions (acquire.ts concessionRead); for the first six
  // living firms, its chase horizon (firmDeals.ts chaseEnds) from this month and from seven months back, the
  // pursuit it let go (forgoneOf), and on every 4th listing and every 3rd of your deeds the tape's hazard for
  // the class (classHazard), its limit today (limitToday) and its walk-away at the ask (walkToday)
  firmReadsAll: (s) => {
    const nums = [E.marketAppetite(s)];
    for (const who of ["player", ...Object.keys(s.buyerRecord ?? {}).slice(0, 4)]) { const c = E.concessionRead(s, who); nums.push(c.c ?? -1, c.Z); }
    const lis = [...(s.listings ?? []).filter((_, i) => i % 4 === 1).map((l) => [l.bbl, l.ask]),
      ...Object.values(s.holdings ?? {}).filter((_, i) => i % 3 === 0).map((h) => [h.bbl, h.costBasis])];
    for (const r of (s.rivals ?? []).filter((x) => x.failedM === undefined).slice(0, 6)) {
      nums.push(E.chaseEnds(s, r, s.month), E.chaseEnds(s, r, s.month - 7), E.forgoneOf(s, r) ?? -1);
      for (const [b, ask] of lis) {
        const rec = E.resolveRec(parcels, s, b);
        if (!rec) { nums.push(-2); continue; }
        const lim = E.limitToday(s, parcels, r, rec);
        nums.push(E.classHazard(s, parcels, rec.class), lim.max, lim.keep, E.walkToday(s, parcels, r, rec, b, lim, ask));
      }
    }
    return nums;
  },
  // not a step: the holdout (sales.rs): on each of your deeds, the assembler that would ring (actions.ts
  // holdoutAssembler) and every living firm's assemblage gain where it owns a lot next door (assemblageGain)
  holdoutAll: (s) => {
    const nums = [], ix = new Map((s.rivals ?? []).map((r, i) => [r, i]));
    for (const h of Object.values(s.holdings ?? {})) {
      const rec = E.resolveRec(parcels, s, h.bbl);
      if (!rec) { nums.push(-2); continue; }
      const a = E.holdoutAssembler(s, parcels, adjacency, rec, h.bbl, (h.holdoutRung ?? []));
      nums.push(a ? ix.get(a.r) : -1, a?.n ?? 0, a?.gain ?? 0);
      const nb = new Set(adjacency?.[h.bbl] ?? []);
      for (const r of s.rivals ?? []) if (r.failedM === undefined && r.bbls.some((b) => nb.has(b))) nums.push(E.assemblageGain(s, parcels, adjacency, r, rec));
    }
    return nums;
  },
  // a firm's quiet sales (quiet.rs): every living firm's build-to-sell events on its first four deeds
  // (rivals.ts sellerEvent); one quiet try per seller among the first six, the next living firm its buyer at a
  // number around the deed's size (firmDeals.ts openQuiet; a sale is news near you, quietSoldNews); the first three
  // list their second deed (listVoluntary); returns the deeds in quiet talks after (quietTalkBbls)
  quietSalesAll: (s) => {
    const nums = [], live = (s.rivals ?? []).filter((r) => r.failedM === undefined), ix = new Map((s.rivals ?? []).map((r, i) => [r, i]));
    for (const r of live.slice(0, 6)) {
      const mind = E.mindOf(s, r);
      for (const b of r.bbls.slice(0, 4)) { const rec = E.resolveRec(parcels, s, b); if (rec) nums.push(E.sellerEvent(s, parcels, r, mind, rec, b) ? 1 : 0); }
    }
    live.slice(0, 6).forEach((seller, i) => {
      const buyer = live[(i + 1) % live.length];
      const b = seller.bbls.find((x) => { const r = parcels[x]; return r && r.class !== "land" && r.bldgArea > 0 && !s.listings.some((l) => l.bbl === x); });
      const rec = b && E.resolveRec(parcels, s, b);
      if (!rec || buyer === seller) return;
      // a number the buyer can pay or not, under the ask or over it, or under a price tick
      const v = i === 5 ? 1500 : rec.bldgArea * [150, 20, 210, 30, 270][i];
      const top = { r: buyer, max: v * (i % 3 === 1 ? 1.3 : 1.05), afford: v * (i % 2 ? 2 : 0.9) };
      const q = E.openQuiet(s, parcels, seller, rec, b, { F: v * 0.9, A0: v * 1.1, T: s.month + (i === 5 ? 9 : i % 3), top, reason: "fund-life" });
      nums.push(q.kind === "sold" ? 1 : q.kind === "open" ? 2 : 3, q.price ?? 0, q.buyer ? ix.get(q.buyer) : -1);
      if (q.kind === "sold") E.quietSoldNews(s, parcels, seller, rec, q.buyer);
    });
    live.slice(0, 3).forEach((seller, i) => {
      const b = seller.bbls[1];
      if (b && !s.listings.some((l) => l.bbl === b)) E.listVoluntary(s, seller, b, { reserve: 1e6 + i, ask: 1.2e6 + i }, i === 0 ? 7 : undefined);
    });
    return [nums, [...E.quietTalkBbls(s)]];
  },
  // not a step: a firm's move on its line (firmDeals.ts firmMove, firmBook) on a grid off each living firm's cash:
  // with and without the seller's word, a standing bid, a rival in the room, at and past the seller's deadline
  firmMoveAll: (s) => {
    const nums = [];
    for (const r of (s.rivals ?? []).filter((x) => x.failedM === undefined).slice(0, 6)) {
      const W = Math.max(1e4, Math.abs(r.cash)) % 7e6 + 1e5, t = s.month;
      for (const [t0, Tb, T] of [[t, t + 6, t + 6], [t - 3, t + 2, t + 9], [t - 1, t - 1, t]]) {
        const bk = E.firmBook({ W, rhoF: W * 0.9, b0: W * 0.7, t0, Tb, T, h: 0.05, top: W * 0.98, rivals: t0 % 2 ? 2 : 0 });
        for (const a of [null, W * 0.8, W * 1.1, W * 2])
          for (const sb of [null, W * 0.75])
            for (const rv of [undefined, { sealed: W * 0.85, W: W * 0.95 }]) {
              const mv = E.firmMove(bk, t, a, sb, T, rv);
              nums.push(mv.kind === "offer" ? mv.price : -1, mv.kind === "offer" && mv.accept ? 1 : 0);
            }
      }
    }
    return nums;
  },
  // not a step: the quiet listing's offer (actions.ts quietOffer) on each of your deeds on sale, from a room of
  // the first five living firms at walk-aways around the deed's basis (the room itself is roomForYourSale's, to come)
  quietOfferAll: (s) => {
    const nums = [], ix = new Map((s.rivals ?? []).map((r, i) => [r, i]));
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined).slice(0, 5);
    for (const h of Object.values(s.holdings ?? {})) {
      const rec = E.resolveRec(parcels, s, h.bbl);
      if (!rec || !h.sale) continue;
      const room = live.map((r, i) => { const walk = Math.round(h.costBasis * (0.7 + 0.15 * i) / 1000) * 1000; return { r, bid: walk * 0.94, walk, w: 0.5, afford: walk * 1.1 }; });
      const q = E.quietOffer(s, parcels, rec, h.sale, room, 0);
      nums.push(q ? ix.get(q.top.r) : -1, q?.price ?? 0, q?.open ?? 0, q?.t0 ?? 0, q?.rivals ?? 0, q?.cover ? ix.get(q.cover.r) : -1, q?.cover?.bid ?? 0);
    }
    return nums;
  },
  // a deed leaving the book, each of yours in turn (deedexit.rs): its brokers paid at the table or accrued
  // (leasing.ts settleDeedPayablesAtExit), its ledger closed into an exit record (types.ts closeDeedLedger), its
  // condition left on the street (value.ts leaveDeedCond); every third deed's ledger pooled first (poolDeedLedger);
  // returns each deed's deposits (depositsOn)
  deedExitAll: (s) => Object.keys(s.holdings ?? {}).map((b, i) => {
    const h = s.holdings[b];
    if (i % 3 === 2) E.poolDeedLedger(s, b);
    E.settleDeedPayablesAtExit(s, parcels, b, h);
    const ex = { bbl: b, address: "x", boughtM: h.boughtM, soldM: s.month, price: h.costBasis, basis: h.costBasis, gain: 0 };
    E.closeDeedLedger(s, ex);
    s.exits.push(ex);
    E.leaveDeedCond(s, b);
    return E.depositsOn(h);
  }),
  // lot splits filed in an older save, recorded (lotsplit.ts tickSplits). It writes the parcel table, so it runs on a
  // copy of the table and of the BBL list, and returns what it added to the list and every piece's record after it
  // (the Rust table is loaded again after each replay, below)
  tickSplits: (s) => {
    const tp = { ...parcels }, bl = [...bbls], n0 = bl.length;
    E.tickSplits(s, tp, bl);
    const pieces = (s.splits ?? []).flatMap((sp) => sp.pieces.map((p) => p.bbl));
    return [bl.slice(n0), pieces.map((b) => [b, tp[b] ?? null])];
  },
  // dev.ts tickDevelopments, deliveries included
  tickDevelopments: (s) => E.tickDevelopments(s, parcels),
  // dev.ts tickPrograms: capital programmes finishing on the player's deeds
  tickPrograms: (s) => E.tickPrograms(s, parcels),
  // contractors.ts strikeExpectedTenders: the tender each job size is expected to draw, struck as the month closes
  strikeExpectedTenders: (s) => E.strikeExpectedTenders(s),
  // acquire.ts reconcileContracts: a contract on a listing withdrawn before closing is void, the deposit back
  reconcileContracts: (s) => E.reconcileContracts(s, parcels),
  // rivals.ts orphanToTape: the receiver lists each stalled frame at the room's second-best number
  orphanToTape: (s) => E.orphanToTape(s, parcels),
  // rivals.ts breakGround: the first building firms on the first free vacant lots and one standing building, each on its plan
  breakGroundAll: (s) => {
    const free = (b) => !s.holdings[b] && !s.rivals.some((r) => r.bbls.includes(b)) && !(s.cityJobs ?? []).some((j) => j.bbl === b) && !s.developments[b];
    const sites = []; let land = 0, built = 0;
    for (const [b, r] of Object.entries(parcels)) {
      if (!(r.lotArea > 4000) || !free(b)) continue;
      if (r.class === "land") { if (land < 3) { sites.push([b, false]); land++; } } else if (built < 1) { sites.push([b, true]); built++; }
    }
    const builders = s.rivals.filter((r) => r.failedM === undefined && E.mindOf(s, r).build !== "none");
    sites.forEach(([b, redev], k) => {
      const r = builders[k];
      if (!r) return;
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) return;
      const plan = E.planDevelopment(s, parcels, b, "office", 4, 0.6, "gmp");
      if (!plan) return;
      E.breakGround(s, parcels, r, b, rec, "office", plan, redev);
    });
  },
  // dev.ts ownerRedevelopment: the first six building firms weigh every 41st standing building against its best replacement
  ownerRedevAll: (s) => {
    const U = ["office", "retail", "multifamily", "industrial"], keys = Object.keys(parcels), out = [];
    const nums = (x) => [x.sf, x.rentable, x.floors, x.coverage, x.far, x.farMax, x.hardCost, x.softCost, x.contingency, x.demo, x.leaseUp,
      x.leaseUpForgone, x.leaseUpTauM, x.marketShare, x.leaseUpCovered, x.costTotal, x.landBasis, x.landCarry, x.basisTotal,
      x.stabNoi, x.exitYield, x.taxYr1, x.marketCap, x.capToday, x.taxLoadPct, x.ltc, x.ltcMax, { cost: 0, value: 1, takeout: 2, lease: 3 }[x.ltcSizedBy?.test ?? "cost"],
      x.commitment, x.interestReserve, x.ratePct, x.points, x.pointsCost, x.equity, x.equityAtClose, x.months,
      x.yieldOnCost, x.yieldOnCostExLand, x.exitCap, x.requiredYield, x.hurdleRatio, x.spec, x.btsShare];
    const firms = s.rivals.filter((r) => r.failedM === undefined && E.mindOf(s, r).build !== "none").slice(0, 6);
    for (const r of firms) for (let i = 0; i < keys.length; i++) {
      if (i % 41 !== 7) continue;
      const rec = E.resolveRec(parcels, s, keys[i]);
      if (!rec || rec.class === "land") continue;
      const o = E.ownerRedevelopment(s, parcels, r, keys[i], rec);
      if (!o) out.push(-9); else out.push(U.indexOf(o.use), o.h, ...nums(o.plan));
    }
    return out;
  },
  // rivals.ts reviewOwnSites: every living firm's committee on its own lots and buildings, in the roster's order
  // dev.ts tickCityGrowth: the month's development and the city's growth, whole
  tickCityGrowth: (s) => E.tickCityGrowth(s, parcels, Object.keys(parcels), adjacency),
  // devTeam.ts tickDevTeams: each building firm's team, sized in January and for a firm with none
  tickDevTeams: (s) => E.tickDevTeams(s, parcels),
  // tickCityGrowth's deliveries (dev.ts tickDeliveries): every job whose month has come opens, to whoever built it
  tickDeliveries: (s) => E.tickDeliveries(s, parcels),
  // dev.ts publicOpenings then tickBuilders: the openings, a founder for each that can raise its money, the January wind-up
  tickBuildersAll: (s) => { E.publicOpenings(s, parcels); E.tickBuilders(s, parcels); },
  // dev.ts breakCommittedPlans: the plans on file whose start month has come start, close on the lot or walk
  breakCommittedPlans: (s) => E.breakCommittedPlans(s, parcels, adjacency),
  // dev.ts firmDevReviews: every living building firm with a team works its looks, prices its sites and commits
  firmDevReviews: (s) => E.firmDevReviews(s, parcels, Object.keys(parcels), adjacency),
  reviewOwnSitesAll: (s) => { for (const r of s.rivals) if (r.failedM === undefined) E.reviewOwnSites(s, parcels, r); },
  // rivals.ts rescueOrphan: a builder takes a frame stalled six months on the list, at the ask or, after a year, its best bid
  rescueOrphan: (s) => E.rescueOrphan(s, parcels),
  // dev.ts tickAutoReplace: the deeds on a standing order replace the part furthest past due
  tickAutoReplace: (s) => E.tickAutoReplace(s, parcels),
  // dev.ts finishRenovation on each deed whose gut is done, as sim.ts tickMonth's holdings loop runs it
  finishRenovations: (s) => {
    for (const h of Object.values(s.holdings)) {
      const rec = E.resolveRec(parcels, s, h.bbl);
      if (!rec) continue;
      if (h.renovatingUntilM !== undefined && s.month >= h.renovatingUntilM) E.finishRenovation(s, h, rec);
    }
  },
  // dev.ts tickConstructionLeasing: letters on the player's frames and on the firms' (answered by the firm)
  tickConstructionLeasing: (s) => E.tickConstructionLeasing(s, parcels),
  // dev.ts tickBuildToSuit: listed sites drawing tenants, prospects walking
  tickBuildToSuit: (s) => E.tickBuildToSuit(s, parcels),
  // dev.ts refreshDevelopmentFeasibility (the table's keys as the lots it samples)
  refreshDevelopmentFeasibility: (s) => E.refreshDevelopmentFeasibility(s, parcels, Object.keys(parcels)),
  // value.ts refreshLandQueue (the table's keys as the lots it samples)
  refreshLandQueue: (s) => E.refreshLandQueue(s, parcels, Object.keys(parcels)),
  // not a step: plans.ts devScheme (the lot alone) for every living firm on every 23rd lot of the table
  devSchemeAll: (s) => {
    const U = ["office", "retail", "multifamily", "industrial"];
    const PIX = ["pad", "strip", "neighborhood", "community", "power", "grocery", "flex", "shallowbay", "bulk", "manufacturing"];
    const keys = Object.keys(parcels), out = [];
    for (const r of s.rivals.filter((x) => x.failedM === undefined)) for (let i = 0; i < keys.length; i++) {
      if (i % 23 !== 5) continue;
      const rec = E.resolveRec(parcels, s, keys[i]);
      if (!rec) continue;
      const d = E.devScheme(s, r, rec);
      if (!d) { out.push(-9); continue; }
      out.push(d.site, d.start, d.margin, d.years, U.indexOf(d.use), d.gsf, d.noi, d.letM, d.nonLand, d.floors, d.product ? PIX.indexOf(d.product) : -1, d.winner ? U.indexOf(d.winner) : -1);
    }
    // ...and with the map, on every 7th vacant lot: the neighbours it would assemble (plans.ts devScheme's assembly)
    for (const r of s.rivals.filter((x) => x.failedM === undefined)) for (let i = 0; i < keys.length; i++) {
      if (i % 7 !== 2 || parcels[keys[i]].class !== "land") continue;
      const rec = E.resolveRec(parcels, s, keys[i]);
      if (!rec) continue;
      const d = E.devScheme(s, r, rec, { parcels, adjacency });
      if (!d) { out.push(-9); continue; }
      out.push(d.site, d.start, d.margin, U.indexOf(d.use), d.gsf, d.floors, d.kids.length);
      for (const k of d.kids) out.push(keys.indexOf(k.bbl), k.price, k.surplus);
    }
    return out;
  },
  // not a step's whole: dev.ts canvass for every living firm at a few door counts (each moves the firm's cursor)
  canvassAll: (s) => {
    const keys = Object.keys(parcels), out = [];
    for (const r of s.rivals) { if (r.failedM !== undefined) continue; for (const n of [3, 17, 0]) out.push(E.canvass(s, parcels, keys, r, n)); }
    return out;
  },
  // dev.ts tickCrews (the trades' workforce against the order book)
  tickCrews: (s) => E.tickCrews(s, Object.keys(parcels)),
  // dev.ts's exit valves, in tickCityGrowth's order: the sheds, every class's glut, the off-map stock
  tickCityExits: (s) => {
    const bbls = Object.keys(parcels);
    E.tickIndustrialExit(s, parcels, bbls); E.tickSurplusExit(s, parcels, bbls); E.retireOffMapSurplus(s, parcels, bbls);
  },
  // not a step: the desk's plan (dev.ts planDevelopment) and underwriting on a grid of lots (the first six vacant and four
  // built lots over 4,000 sf on the table), uses and heights, and a build-to-suit plan at two credits
  planAll: (s) => {
    const out = [];
    const SIZED = { cost: 0, value: 1, takeout: 2, lease: 3 };
    const nums = (x) => [x.sf, x.rentable, x.floors, x.coverage, x.far, x.farMax, x.hardCost, x.softCost, x.contingency, x.demo, x.leaseUp,
      x.leaseUpForgone, x.leaseUpTauM, x.marketShare, x.leaseUpCovered, x.costTotal, x.landBasis, x.landCarry, x.basisTotal,
      x.stabNoi, x.exitYield, x.taxYr1, x.marketCap, x.capToday, x.taxLoadPct, x.ltc, x.ltcMax, SIZED[x.ltcSizedBy?.test ?? "cost"],
      x.commitment, x.interestReserve, x.ratePct, x.points, x.pointsCost, x.equity, x.equityAtClose, x.months,
      x.yieldOnCost, x.yieldOnCostExLand, x.exitCap, x.requiredYield, x.hurdleRatio, x.spec, x.btsShare];
    const lots = []; let land = 0, built = 0;
    for (const [b, r] of Object.entries(parcels)) { if (!(r.lotArea > 4000)) continue; if (r.class === "land") { if (land < 6) { lots.push(b); land++; } } else if (built < 4) { lots.push(b); built++; } }
    for (const b of lots) {
      for (const u of ["office", "multifamily", "retail", "industrial"]) for (const fl of [3, 12]) {
        const x = E.planDevelopment(s, parcels, b, u, fl, 0.6, "gmp");
        if (!x) out.push(-9); else out.push(...nums(x), x.bid ? x.bid.gc : -1, x.bid ? x.bid.markup : -1);
        const w = E.underwriteDevelopment(s, parcels, b, u, fl, 0.62);
        if (!w) out.push(-9); else out.push(...nums(w.plan), w.clears ? 1 : 0, w.financeable ? 1 : 0, w.appetite);
      }
      for (const [credit, rentPsf] of [[2, 45], [1, 20]]) {
        const x = E.planDevelopment(s, parcels, b, "office", 6, 0.6, "gmp", 0.5, { bts: { name: "", sector: "tech", credit, use: "office", sf: 20000, rentPsf, termM: 240, tiPsf: 50, recovery: "base", signedM: s.month } }, undefined, 0.5, 1e6);
        if (!x) out.push(-9); else out.push(...nums(x));
      }
    }
    // the build tiers (value.ts BUILD_TIERS) at a wanted leverage, on the first three lots
    for (const b of lots.slice(0, 3)) for (const u of ["office", "multifamily", "industrial"]) for (const spec of [0.15, 0.75, 0.95]) {
      const x = E.planDevelopment(s, parcels, b, u, 6, 0.6, "gmp", 0.6, undefined, undefined, spec);
      if (!x) out.push(-9); else out.push(...nums(x));
      const w = E.underwriteDevelopment(s, parcels, b, u, 6, 0.62, undefined, spec, 0.6);
      if (!w) out.push(-9); else out.push(...nums(w.plan), w.clears ? 1 : 0, w.financeable ? 1 : 0, w.appetite);
    }
    // a mixed programme with a custom split (a leg under 3% dropped), and a conversion of each standing shell (planReuseAt)
    for (const b of lots) {
      const x = E.planDevelopment(s, parcels, b, "mixed", 6, 0.6, "gmp", undefined, { mix: { office: 0.5, multifamily: 0.48, retail: 0.02 } });
      if (!x) out.push(-9); else out.push(...nums(x));
      for (const t of ["multifamily", "mixed"]) { const y = E.planReuseAt(s, parcels, b, 1e6, t); if (!y) out.push(-9); else out.push(...nums(y)); }
    }
    // the studio's custom grades (part by part, and five equal), on the first two lots
    for (const b of lots.slice(0, 2)) for (const g of [[0.95, 0.15, 0.75, 0.5, 0.95], [0.75, 0.75, 0.75, 0.75, 0.75]]) for (const u of ["office", "multifamily"]) {
      const grades = { bones: g[0], roof: g[1], facade: g[2], mech: g[3], lobby: g[4] };
      const x = E.planDevelopment(s, parcels, b, u, 6, 0.6, "gmp", undefined, { grades });
      if (!x) out.push(-9); else out.push(...nums(x));
    }
    // a product's plan (products.ts): every key at its own use, and one at a use it is not, on the lots above and the land
    // lots over 20,000 sf (the town's biggest)
    const big = Object.entries(parcels).filter(([, r]) => r.class === "land" && r.lotArea > 20000).map(([b]) => b);
    for (const b of [...lots, ...big]) {
      const PIX = ["pad", "strip", "neighborhood", "community", "power", "grocery", "flex", "shallowbay", "bulk", "manufacturing"];
      const prod = (x) => [x.product ? PIX.indexOf(x.product.key) : -1, x.product?.draw ?? -1];
      for (const [key, u] of [["pad", "retail"], ["strip", "retail"], ["neighborhood", "retail"], ["community", "retail"], ["power", "retail"],
        ["grocery", "retail"], ["flex", "industrial"], ["shallowbay", "industrial"], ["bulk", "industrial"], ["manufacturing", "industrial"], ["bulk", "retail"]]) {
        const x = E.planDevelopment(s, parcels, b, u, 1, 0.6, "gmp", undefined, { product: key });
        if (!x) out.push(-9); else out.push(...nums(x), ...prod(x));
        const w = E.underwriteDevelopment(s, parcels, b, u, 1, 0.62, undefined, 0.5, undefined, key);
        if (!w) out.push(-9); else out.push(...nums(w.plan), ...prod(w.plan), w.clears ? 1 : 0, w.financeable ? 1 : 0, w.appetite);
      }
    }
    return out;
  },
  // not a step: every pre-lease letter on the player's desk committed to its job (leasing.ts letterView, commitPrelease)
  commitPreleaseAll: (s) => s.lois.filter((l) => l.kind === "prelease").map((l) => {
    const v = E.letterView(s, parcels, l);
    return v ? E.commitPrelease(s, l, v.rec) : "-";
  }),
  // dev.ts tickDevelopments, with every job due this month moved to the next, on both sides (the month's work alone)
  tickDevelopmentsUndelivered: (s) => {
    for (const d of Object.values(s.developments)) if (d.deliverM <= s.month) d.deliverM = s.month + 1;
    E.tickDevelopments(s, parcels);
  },
  // not a step: every desk's construction quote on a grid of jobs (dev.ts constructionQuotes), and reserveFor
  constructionQuotesAll: (s) => {
    const out = [];
    for (const mix of [{ office: 1 }, { multifamily: 1 }, { retail: 0.3, multifamily: 0.7 }, { industrial: 1 }]) for (const cost of [0, 5e6, 4e7, 3e8]) {
      for (const q of E.constructionQuotes(s, mix, cost)) out.push([q.ratePct, q.ltcMax, q.points, q.open, q.why ?? null]);
    }
    for (const [c, r, m] of [[1e7, 7.5, 18], [4e7, 9, 30]]) out.push([E.reserveFor(c, r, m), 0, 0, false, null]);
    return out;
  },
  // not a step: a month of every street tenant's books (tenantBooks.ts tickTenantFin), as the rolls keep them
  tenantBooks: (s) => { for (const r of Object.values(s.econ.streetRolls ?? {})) for (const t of r.t) E.tickTenantFin(s.econ, t, t.rentPsf * t.sf, s.econ.creditIdx ?? 1); },
  tickStreetTenants: (s) => ["office", "retail", "industrial"].map((k) => E.tickStreetTenants(s.econ, k, E.SECTOR_CLASSES[k] ?? [], s.econ.sectorShare ?? {}, s.month)),
  tickNation: (s) => E.tickNation(s),
  tickContractors: (s) => E.tickContractors(s),
  // the city's whole month (market.ts tickEcon), every step above inside it
  tickEcon: (s) => E.tickEcon(s),
  // bands.ts tickBands for each class as market.ts runs it, and (not a step) without the month: the band read off the window only
  tickBands: (s) => { for (const k of ["office", "retail", "multifamily", "industrial"]) E.tickBands(s.econ, k, s.month); },
  tickBandsNoMonth: (s) => { for (const k of ["office", "retail", "multifamily", "industrial"]) E.tickBands(s.econ, k); },
  tickLandRead: (s) => E.tickLandRead(s),
  tickCapRead: (s) => E.tickCapRead(s),
  // economy.ts tickFirms (the city's firms, not streetRolls.ts's): who closed, who opened, each industry's heads, the named links
  tickEconFirms: (s) => E.tickFirms(s),
  tickEconomy: (s) => E.tickEconomy(s),
  economyToEngine: (s) => E.economyToEngine(s),
  tickCapitulation: (s) => { for (const k of ["office", "retail", "multifamily", "industrial"]) E.tickCapitulation(s.econ, k); },
  // not steps: every lot as value.ts resolveRec / resolveRecBare reads it, in table order
  resolveRecAll: (s) => Object.keys(parcels).map((b) => E.resolveRec(parcels, s, b)),
  resolveRecBareAll: (s) => Object.keys(parcels).map((b) => E.resolveRecBare(parcels, s, b)),
  tickDemand: (s) => E.tickDemand(s, parcels),
  stampStockVintage: (s) => E.stampStockVintage(s, parcels),
  stampBands: (s) => E.stampBands(s, parcels),
  tickBeliefs: (s) => E.tickBeliefs(s, parcels),
  tickForecasts: (s) => E.tickForecasts(s, parcels),
  tickLetEdges: (s) => E.tickLetEdges(s),
  tickStreetFlats: (s) => E.tickStreetFlats(s, parcels),
  tickFund: (s) => E.tickFund(s),
  windDownFund: (s) => E.windDownFund(s, parcels),
  monthOpens: (s) => { s.month++; },
  playerSpace: (s) => { s.econ.playerNow = E.playerSpace(s, parcels); },
  distressWaveNews: (s) => E.distressWaveNews(s),
  syncStreetRolls: (s) => E.syncStreetRolls(s, parcels, Object.keys(parcels)),
  tickLenders: (s) => E.tickLenders(s),
  // streetLoans.ts readHolders, the quarterly read (the first seeds the opening book)
  readHolders: (s) => E.readHolders(s, parcels),
  // streetLoans.ts tickStreetLoans (a new game's first month seeds the opening book)
  tickStreetLoans: (s) => E.tickStreetLoans(s, parcels),
  // streetRolls.ts tickStreetRolls (the commissions each firm's month takes later are on the state: GameState.rivalOpex)
  tickStreetRolls: (s) => { E.tickStreetRolls(s, parcels); },
  // credit.ts tickLoc: the line's month (the annual review, interest, the shortfall drawn, idle cash swept, an
  // over-advance called back and, after a quarter, charged the default margin)
  tickLoc: (s) => E.tickLoc(s, parcels),
  // sim.ts holdingsMonth (the player's deeds, one month) and debtClaims (the facility, the line covering the account,
  // its notice): each with no memo of the line as it starts (ARGS), returning the memo it leaves
  holdingsMonth: (s) => { E.holdingsMonth(s, parcels); return E.locMemoOf(s); },
  debtClaims: (s) => { E.debtClaims(s, parcels, drawnAtOpenOf(s)); return E.locMemoOf(s); },
  // debt.ts tickLoan on every deed, as sim.ts calls it (the deed's cash flow is its last booked month here), and
  // what each loan took, and of it the sweep's prepayment
  tickLoanAll: (s) => {
    const out = [];
    for (const h of Object.values(s.holdings ?? {})) {
      const rec = E.resolveRec(parcels, s, h.bbl);
      if (!rec) continue;
      const swept = { principal: 0 };
      out.push(E.tickLoan(s, parcels, rec, h, h.noi12?.at(-1) ?? 0, swept), swept.principal);
    }
    return out;
  },
  // debt.ts refiQuotes on every deed of the player's: each sheet's proceeds, coupon, sheet coupon and whether it is on
  // offer; the value and the payoff
  refiQuotesAll: (s) => {
    const v = [];
    for (const b of Object.keys(s.holdings ?? {})) {
      const r = E.refiQuotes(s, parcels, b);
      { const h = s.holdings[b], rec = E.resolveRec(parcels, s, b); if (rec) { const c = E.debtCollateral(s, parcels, h, rec); v.push(c.value, c.noi, c.hair.mult, c.stab?.value ?? -1, c.costCap ?? -1, c.vacantDirt ? 1 : 0); } }
      v.push(r.value, r.payoff, r.quotes.length);
      for (const q of r.quotes) v.push(q.maxProceeds, q.ratePct, q.sheetPct, q.available ? 1 : 0);
    }
    return v;
  },
  // the pieces of an exit the month's close reads: vehicles.ts routeProceeds (a surplus and a shortfall), facility.ts
  // releaseCost, debt.ts stackPayoff, workout.ts couponFundable; then sponsor.ts markSponsor of each kind
  exitPartsAll: (s) => {
    const v = [];
    for (const b of Object.keys(s.holdings ?? {})) {
      const h = s.holdings[b];
      for (const amt of [1.25e6, -3.3e5]) { const r = E.routeProceeds(s, h, amt); v.push(r.toSponsor, r.toVehicle, r.toPartner); }
      const st = E.stackPayoff(h, s.month, s.econ);
      v.push(E.releaseCost(s, parcels, b), st.balance, st.penalty, h.loan && E.couponFundable(s, parcels, { loan: h.loan }) ? 1 : 0);
    }
    ["forced", "deficiency", "seized", "dpo"].forEach((k, i) => E.markSponsor(s, k, `${i + 1} Main St`, 1e6 * (i + 0.3)));
    return v;
  },
  // privateCredit.ts tickPrivateBorrow: the player's private quotes lapsing, and a new one on a deed no cheaper desk clears
  tickPrivateBorrow: (s) => E.tickPrivateBorrow(s, parcels),
  // notes.ts paperWorth and bestPaperBuyer: each firm's worth for each of the first loans on the street's book,
  // both kinds, then the best of them at three asks
  paperWorthAll: (s) => {
    const out = [];
    const rows = Object.values(s.cityLoans ?? {}).filter((x) => x.balance > 0).slice(0, 12);
    const firms = (s.rivals ?? []).slice(0, 10);
    for (const x of rows) {
      const rec = E.resolveRec(parcels, s, x.bbl);
      if (!rec) { out.push(-1); continue; }
      const ob = (s.rivals ?? []).find((r) => r.id === x.obligorId);
      for (const perf of ["nonperforming", "performing"]) {
        for (const r of firms) out.push(E.paperWorth(s, parcels, rec, x.bbl, r, ob, x.balance, perf, x.ratePct, x.maturityM));
        const pool = firms.filter((r) => r.id !== x.obligorId);
        for (const k of [0.1, 0.5, 0.9]) { const b = E.bestPaperBuyer(s, parcels, rec, { bbl: x.bbl, obligorId: x.obligorId, face: x.balance, perf, ratePct: x.ratePct, maturityM: x.maturityM }, x.balance * k, pool); out.push(b ? s.rivals.indexOf(b) : -1); }
      }
    }
    return out;
  },
  // notes.ts loanToOwnBids: the open defaulted offers bought by the hunter that values them most
  loanToOwnBids: (s) => E.loanToOwnBids(s, parcels),
  // notes.ts bringPaperToMarket: a receiver's or a pressed desk's loan put on the offer sheet
  bringPaperToMarket: (s) => { if (!s.noteOffers) s.noteOffers = []; if (!s.notes) s.notes = []; E.bringPaperToMarket(s, parcels); },
  // notes.ts pCure and paperBuyers (each price, each kind of loan, with and without the building), then rivals.ts
  // fundCheque on the first firms (the partners, then the line)
  paperAll: (s) => {
    const out = [];
    for (const r of s.rivals ?? []) out.push(E.pCure(s, r, 1e6), E.pCure(s, r, 3e7));
    out.push(E.pCure(s, undefined, 1e6));
    const bb = Object.keys(parcels).filter((b) => parcels[b].lotArea > 4000);
    const recs = [undefined, E.resolveRec(parcels, s, bb[0]), E.resolveRec(parcels, s, bb.find((b) => parcels[b].class === "land") ?? bb[1])];
    for (const px of [0, 5e6, 6e7]) for (const perf of ["performing", "nonperforming"]) for (const rec of recs) {
      const ids = E.paperBuyers(s, parcels, px, perf, s.rivals?.[0]?.id, rec).map((r) => s.rivals.indexOf(r));
      out.push(ids.length, ...ids);
    }
    for (const r of (s.rivals ?? []).slice(0, 8)) out.push(E.fundCheque(s, parcels, r, r.cash + 3e6), r.cash);
    return out;
  },
  // notes.ts takeRivalNotes: the loans the firms bought, foreclosed on the steps when their files come due
  takeRivalNotes: (s) => E.takeRivalNotes(s, parcels),
  // notes.ts takeDeed: a firm's deeds taken from it, by a deed in lieu and at the auction (a listing, an approach
  // and talks on them dropped, a landmark, the house's auto-lease rule)
  takeDeedAll: (s) => {
    const rv = (s.rivals ?? []).filter((r) => r.bbls?.length).slice(0, 6);
    rv.forEach((r, i) => {
      const bbl = r.bbls[0];
      const n = { id: `T${i}`, bbl, address: parcels[bbl]?.address ?? bbl, originator: "First Harbor Bank", obligorId: i === 5 ? "gone" : r.id, obligor: r.name,
        face: 4e6 + i * 1e6, ratePct: 7, maturityM: s.month + 12, perf: "nonperforming", boughtM: s.month - 6, basis: 2.5e6 + i * 4e5, collected: 0, mods: 0 };
      E.takeDeed(s, parcels, n, i % 2 ? "foreclosure" : "deed");
    });
  },
  // credit.ts coverCashShortfall: a negative balance drawn from the line, and what it drew
  coverCashShortfall: (s) => E.coverCashShortfall(s, parcels),
  // streetLoans.ts retireFoldedLoans: the private owners' notes on lots folded into a site, paid off
  retireFoldedLoans: (s) => E.retireFoldedLoans(s, parcels),
  // rivals.ts maturityWindow for every firm, with its ltvAim: the deeds each one listed ahead of a balloon
  maturityWindowAll: (s) => (s.rivals ?? []).map((r) => { const aim = E.ltvAim(s, r); const own = new Set(); E.maturityWindow(s, parcels, r, own); return [aim, [...own]]; }),
  // rivalDebt.ts financePackage (a book's debt written deed by deed): six firms each take another's first four deeds
  // on 55% debt (its sizing, rivals.ts packageFinance, is portfolio.rs's)
  packageAll: (s) => {
    const out = [];
    const rv = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    for (let k = 0; k < Math.min(6, rv.length); k++) {
      const r = rv[k], from = rv[(k + 1) % rv.length];
      const bbls = from.bbls.slice(0, 4);
      const price = 4e6 * (k + 1) * Math.max(1, bbls.length);
      const debt = price * 0.55;
      const marks = bbls.map((b, j) => { const rec = E.resolveRec(parcels, s, b); return { bbl: b, v: price * (j + 1) / 10, noi: price * 0.05 / (j + 1), klass: rec?.class, condition: j % 2 ? "fair" : undefined }; });
      E.financePackage(s, r, k === 5 ? 0 : debt, marks);
    }
    return out;
  },
  // ledger.ts tickLedger: the street's loan rows squared, the firms' debt re-summed, the desks' books by class
  tickLedger: (s) => E.tickLedger(s, parcels),
  // notes.ts serviceNotes: a month of the notes the player owns (tickNotes makes the list first)
  serviceNotes: (s) => { if (!s.notes) s.notes = []; E.serviceNotes(s, parcels); },
  // notes.ts tickNotes: the player's paper a month (service, the firms' notes, the sheet's bids, offers lapsing, new paper)
  tickNotes: (s) => E.tickNotes(s, parcels),
  // privateCredit.ts tickPrivateCredit: firms' asks for a private bridge, lapsing and new
  tickPrivateCredit: (s) => E.tickPrivateCredit(s, parcels),
  // notes.ts maybeSellYourLoan: the player's defaulted loan sold to a competitor, a performing one to a fund
  maybeSellYourLoan: (s) => E.maybeSellYourLoan(s, parcels),
  // facility.ts tickFacility: a month of the player's crossed facility, and the cash it took
  tickFacility: (s) => E.tickFacility(s, parcels),
  // the insolvency clock: the months underwater, a seizure, the receiver, game over (sim.ts insolvencyMonth)
  insolvencyMonth: (s) => E.insolvencyMonth(s, parcels),
  // workout.ts tickWorkouts: a month of every default file of the player's
  tickWorkouts: (s) => E.tickWorkouts(s, parcels),
  // workout.ts reinstateFundedForeclosures: filings the firm can cure or keep current pulled off the docket
  reinstateFundedForeclosures: (s) => E.reinstateFundedForeclosures(s, parcels),
  // households.ts tickHouseholdRegister, on a state whose register is seeded
  tickHouseholdRegister: (s) => { if (s.households) E.tickHouseholdRegister(s, parcels); },
  // leasing.ts signLoi on every live letter at the player's buildings (renewals, expansions, new leases, some
  // with nothing left to sign against), then withdrawDeadLetters; the whole state is compared
  signAll: (s) => {
    for (const l of [...(s.lois ?? [])]) {
      const rec = E.resolveRec(parcels, s, l.bbl), h = s.holdings?.[l.bbl];
      if (!rec || !h || l.kind === "prelease") continue;
      E.signLoi(s, rec, h, l, E.exclusiveFeeRate(h, l));
      delete s._signFailed;
    }
    E.withdrawDeadLetters(s, parcels, s.month);
  },
  // what the auto desk reads of every letter (the market by the block's shape, the score, the street's package, the
  // rule, the caps, the market floor) and each building's rule today
  autoReadsAll: (s) => {
    const nums = [];
    for (const l of s.lois ?? []) {
      const h = s.holdings?.[l.bbl];
      if (!h || l.kind === "prelease") continue;
      const rec = E.resolveRec(parcels, s, l.bbl);
      if (!rec) { nums.push(-1); continue; }
      const mk = E.loiMarket(s, rec, h, l);
      const a = E.autoAccept(s, rec, h, l);
      const c = E.autoCapsOf(s, h), lim = E.autoCapLimits(c, l);
      const pk = E.streetPackage(s, rec, h, l);
      const mds = E.marketDealShare(s, rec, h, l);
      nums.push(mk, E.loiMandateScore(l, mk), mds, pk.tiMid, pk.freeMid, pk.faceMid, a.askPsf, a.askNE, a.acceptNE, a.acceptPsf, a.waitM, a.ratePct, a.carryPsf,
        E.isMajorLease(rec, l) ? 1 : 0, lim.freeM, lim.tiPsf, c.mkt ? E.autoMarketFloor(rec, s, h, l) : -2);
    }
    for (const b of Object.keys(s.holdings ?? {})) {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) continue;
      const t = E.autoAcceptToday(s, rec, s.holdings[b]);
      nums.push(t ? t.acceptPsf : -3);
    }
    return nums;
  },
  // leasing.ts autoLeaseDesk: the buildings on auto-lease answer their letters (sign, counter once, pass, refer)
  // and their tenants' relief and give-back asks; the whole state is compared
  autoLeaseAll: (s) => { E.autoLeaseDesk(s, parcels); },
  stampApproaches: (s) => { E.stampApproaches(s, parcels); },
  tickLeasing: (s) => { E.tickLeasing(s, parcels); },
  settleLeasingPayables: (s) => { E.settleLeasingPayables(s, parcels); },
  tickTaxAppeals: (s) => { E.tickTaxAppeals(s, parcels); },
  tickLeaseholds: (s) => { E.tickLeaseholds(s, parcels); },
  annualAppraisals: (s) => { E.annualAppraisals(s, parcels); },
  tickLandComps: (s) => { E.tickLandComps(s, parcels); },
  tickGroundLeases: (s) => { E.tickGroundLeases(s, parcels); },
  tickBlackSwans: (s) => { E.tickBlackSwans(s, parcels, Object.keys(parcels), null); },
  tickFirm: (s) => { E.tickFirm(s, parcels); },
  forceSwanEmbargo: (s) => { E.forceBlackSwan(s, parcels, Object.keys(parcels), null, "embargo"); },
  forceSwanArrivals: (s) => { E.forceBlackSwan(s, parcels, Object.keys(parcels), null, "arrivals"); },
  forceSwanWave: (s) => { E.forceBlackSwan(s, parcels, Object.keys(parcels), null, "wave"); },
  forceSwanPanic: (s) => { E.forceBlackSwan(s, parcels, Object.keys(parcels), null, "panic"); },
  forceSwanAnchor: (s) => { E.forceBlackSwan(s, parcels, Object.keys(parcels), null, "anchor"); },
  forceSwanNation: (s) => { for (const k of ["pandemic", "war", "foreign", "techboom", "tradewar"]) E.forceBlackSwan(s, parcels, Object.keys(parcels), null, k); },
  // leasing.ts respondLOI on every live letter: accept, pass, or one of six counters (none, +3% with no free rent,
  // best and final at +10%, +15% and half the TI with the answer due, a longer term and a steeper bump, a cheaper
  // shorter lease with more free rent and the answer due); the whole state is compared
  respondAll: (s) => {
    for (const id of (s.lois ?? []).map((l) => l.id)) {
      const l = s.lois.find((o) => o.id === id);
      if (!l || l.kind === "prelease") continue;
      const k = id % 9;
      const c = k === 4 ? { rentPsf: l.rentPsf * 1.03, freeM: 0 }
        : k === 5 ? { rentPsf: l.rentPsf * 1.10, bestFinal: true }
        : k === 6 ? { rentPsf: l.rentPsf * 1.15, tiPsf: l.tiPsf * 0.5, due: true }
        : k === 7 ? { termM: l.termM + 24, bumpPct: 3.5 }
        : k === 8 ? { rentPsf: l.rentPsf * 0.98, termM: l.termM - 12, freeM: l.freeM + 2, due: true }
        : undefined;
      const r = E.respondLOI(s, parcels, id, k < 2 ? "accept" : k === 2 ? "pass" : "counter", false, c);
      if (r.s !== s) { for (const key of Object.keys(s)) if (!(key in r.s)) delete s[key]; Object.assign(s, r.s); }
    }
  },
  // the land tape (sim.ts landSales): each private owner's vacant lot at its review, listed where a builder or a land
  // fund clears its reservation; the tape it meets is the one refreshListings has built so far
  landSales: (s) => E.landSales(s, parcels, Object.keys(parcels), new Set(s.listings.map((l) => l.bbl))),
  // the tape as it stands, re-read at the top of refreshListings (sim.ts repriceTape)
  // the register's own life (sim.ts listHolderExit, the month's): deaths, divorces, retirements and estates
  // (holderEvents.ts tickHolderLives), the sums holders owe paid, and an older save's pending exits
  listHolderExit: (s) => E.listHolderExit(s, parcels),
  repriceTape: (s) => E.repriceTape(s, parcels),
  // the defaults' listings (sim.ts listDefaults): the lenders' REO and the owners in default, a known shop's first look
  listDefaults: (s) => E.listDefaults(s, parcels),
  // the owners' reviews (sim.ts listReviews, the month's): the maturity window, works delivered, the first reveal, reviews
  listReviews: (s) => E.listReviews(s, parcels, Object.keys(parcels), false),
  // the denominator effect's sales (sim.ts listRebalance)
  listRebalance: (s) => E.listRebalance(s, parcels, Object.keys(parcels)),
  // the month's refreshListings whole (sim.ts): the six steps above in its order, as the month runs it in Rust
  refreshListings: (s) => E.refreshListings(s, parcels, Object.keys(parcels)),
  // the street's new leases as evidence on their buildings' own rent, read against the market sim.ts reads (its block)
  // the brokers' cap survey, each class on its month of the quarter, and the land panel's two lots a month (propmarket.ts)
  tickBrokerSurvey: (s) => E.tickBrokerSurvey(s, parcels),
  tickLandSurvey: (s) => E.tickLandSurvey(s, parcels),
  // the player's portfolio desk (portfolio.ts tickPortfolio)
  tickPortfolio: (s) => E.tickPortfolio(s, parcels),
  // the package market (portfoliosale.ts tickPortfolios): books on the tape clear, walk, lapse or break up; a failed firm's book goes to its desk
  tickPortfolios: (s) => E.tickPortfolios(s, parcels),
  noteStreetSubjectRents: (s) => {
    const owned = new Set();
    for (const r of s.rivals ?? []) for (const b of r.bbls) owned.add(b);
    E.noteStreetSubjectRents(s, (b) => E.resolveRec(parcels, s, b), (rec, b, k) => {
      const cond = E.gradeOf(s, rec);
      const ci = owned.has(b) ? E.initialCondIdx(rec, s.month, cond) : E.condIdxForGrade({ month: s.month, deedCond: s.deedCond }, rec, cond);
      return E.useRentPsfYr(rec, s.econ, cond, k, ci);
    });
  },
  // the street's quotes on a grid of buildings (mod.rs QUOTE_VALUES / QUOTE_YIELDS), and each sheet's spread, advance,
  // coverage and least loan
  // debt.ts quote for the player on a grid of buildings at every sheet (the file, the record, standing, a desk full of
  // the player's paper or of one class, the hold size, a guarantor, an appraisal over the price), and what may be
  // written at all (productOpen, conditionOk), the hold size, the file's advance and the class test
  // value.ts portfolioMark (the player's net worth and gross assets), and under it waterfall.ts sponsorPosition on
  // every deal (in the money, under water, held or gone), vehicles.ts partnerShare, value.ts cipEquity and
  // collateralAsIs on every note's building
  netWorthAll: (s) => {
    const m = E.portfolioMark(s, parcels), v = [m.nw, m.gav, E.netWorth(s, parcels)];
    for (const d of Object.values(s.syndications ?? {})) v.push(E.sponsorPosition(d, 2e6, s.month, true), E.sponsorPosition(d, -3e5, s.month, false), E.sponsorPosition(d, 4e7, s.month, true));
    for (const h of Object.values(s.holdings ?? {})) v.push(E.partnerShare(s, h), E.cipEquity(s, h.bbl));
    for (const n of s.notes ?? []) { const rec = E.resolveRec(parcels, s, n.bbl); if (rec) v.push(E.collateralAsIs(rec, s.econ, 0.3), E.collateralAsIs(rec, s.econ, 0.95)); }
    return v;
  },
  playerQuoteAll: (s) => {
    const v = [];
    const klasses = [undefined, "office", "multifamily", "land"], conds = [undefined, "good", "standard", "worn"];
    E.PRODUCTS.forEach((p, pi) => {
      let i = pi;
      for (const value of [2.5e6, 1.2e7, 6e7]) for (const y of [0, 0.045, 0.08]) for (const k of klasses) {
        i++;
        const c = conds[i % 4], stab = i % 3 === 1 ? { value: value * 1.3 } : undefined;
        const g = i % 5 === 0 ? undefined : { nw: value * [0.2, 0.9, 3, 40][i % 4] }, appr = i % 7 < 3 ? value * (1 + (i % 7) * 0.4) : undefined;
        const stabV = stab ? { noiYr: value * y * 1.4, value: stab.value } : undefined;
        const q = E.quote(s, p, value, value * y, k, false, stabV, c, g, appr);
        // the whole Quote: flags (-1 absent), the legs (-2 not finite) and the desk's words (a hash; -1 absent)
        const b = (x) => (x === undefined ? -1 : x ? 1 : 0), n = (x) => (x === undefined ? -1 : Number.isFinite(x) ? x : -2);
        const hs = (str) => { if (str === undefined) return -1; let h = 0; for (let j = 0; j < str.length; j++) h += str.charCodeAt(j) * (j % 7 + 1); return h; };
        v.push(q.principal, q.ratePct, b(q.dscrConstrained), b(q.modelConstrained), b(q.dyConstrained), n(q.debtYield), hs(q.concWhy), b(q.holdCapped),
          b(q.stabConstrained), n(q.advanceLtvToday), hs(q.advanceWhy), n(q.statedLtv), hs(q.sheetWhy), b(q.guarantorConstrained), hs(q.guarantorWhy),
          n(q.byLtv), n(q.byDscr), n(q.byCover), n(q.uwDscr), n(q.byDebtYield));
      }
      v.push(E.holdMaxOf(s, p) ?? -1, E.relAdvance(s, p), E.productOpen(s, p) ? 1 : 0);
      for (const c of conds) for (const sp of [undefined, 0.1, 0.5, 0.9]) v.push(E.conditionOk(p, c, sp) ? 1 : 0);
      for (const k of klasses) { const r = E.concentrationRoom(s, p, k); v.push(r.mult, Number.isFinite(r.capRoom) ? r.capRoom : -1); }
    });
    return v;
  },
  quotesAll: (s) => {
    const v = [];
    const klasses = [undefined, "office", "retail", "multifamily", "industrial", "land"], conds = ["standard", "worn", undefined];
    for (const value of [2.5e6, 1.2e7, 6e7]) for (const y of [0, -0.02, 0.045, 0.08, 0.12]) klasses.forEach((k, ki) => conds.forEach((c, ci) => {
      const stab = (ki + ci) % 2 === 1 ? { value: value * 1.25 } : undefined;
      const qs = E.deskQuotes(s, value, value * y, { klass: k, stab, condition: c });
      v.push(qs.length);
      for (const q of qs) v.push(q.principal, q.ratePct, q.termM, E.PRODUCTS.findIndex((p) => p.id === q.product));
      // ...and a contest on it: some desks short of room, the cheapest wins at the runner-up's price
      if (qs.length) {
        const amount = qs[0].principal * 0.9;
        const cs = qs.map((q, i) => ({ ...q, ...(i % 3 === 1 ? { room: q.principal * 0.5 } : i % 3 === 2 ? {} : { room: q.principal * 2 }) }));
        const rate = E.matchedRate(s, cs[0], cs, amount, value, k);
        v.push(rate);
        E.noteCompetition(s, { ...cs[0], ratePct: rate }, cs, amount, value, k);
      }
    }));
    for (const p of E.PRODUCTS) {
      for (const k of klasses) {
        v.push(E.productSpread(s, p, { klass: k }), E.productSpread(s, p, { ltv: 0.6, klass: k }), E.statedLtv(s, p, k, "worn", true).ltv,
          E.quote(s, p, 1.5e7, 1.5e7 * 0.065, k, true, { value: 2e7 }, "standard").principal);
      }
      v.push(E.requiredDscr(s, p, "worn"), E.loanMin(s, p), E.windowOpen(s, p) ? 1 : 0);
    }
    return v;
  },
  tickTrustNote: (s) => E.tickTrustNote(s),
  // the 1031 clock closing (sim.ts closeExchanges)
  closeExchanges: (s) => E.closeExchanges(s),
  // the firm's own month: overhead, the mid-year notice, overdraft and deposit interest (sim.ts chargeFirmMonth)
  chargeFirmMonth: (s) => E.chargeFirmMonth(s, parcels),
  // stale off-market asks lapsing, on time and on price (sim.ts expireApproaches)
  expireApproaches: (s) => E.expireApproaches(s, parcels),
  // January: the desks' loan scale, the roll on the firm's deeds and last year's income tax (sim.ts yearEndTax)
  yearEndTax: (s) => E.yearEndTax(s, parcels),
  // the player's syndicates settled for the month (syndicate.ts settleSyndications), and their quarterly report
  settleSyndications: (s) => E.settleSyndications(s, parcels),
  reviewSyndications: (s) => E.reviewSyndications(s, parcels),
  // the quarter's read of the player's record (standing.ts recordMarks, reputation.ts updateReputation)
  updateReputation: (s) => E.updateReputation(s, E.recordMarks(s, parcels)),
  // the month's mark (sim.ts markMonth: value.ts portfolioMark), the month's accruals (books.ts stampPnlMonth), and the
  // quiet desk and the century (sim.ts quietDeskAndCentury)
  markMonth: (s) => E.markMonth(s, parcels),
  stampPnlMonth: (s) => E.stampPnlMonth(s),
  quietDeskAndCentury: (s) => E.quietDeskAndCentury(s),
  // the month's close of the deeds that left (sim.ts closeDeedsMonth)
  closeDeedsMonth: (s) => E.closeDeedsMonth(s),
  // the month's dry-powder ratio over the firms that bid (rivals.ts recordDryPowder)
  recordDryPowder: (s) => E.recordDryPowder(s, parcels),
  // the milestones passed this month (sim.ts checkMilestones), on the month's mark
  checkMilestones: (s) => E.checkMilestones(s, E.portfolioMark(s, parcels).nw),
  // the year's mark on the street (standing.ts stampYearMark), on the month's mark
  stampYearMark: (s) => E.stampYearMark(s, parcels, E.portfolioMark(s, parcels).nw),
  // December's balance sheet kept (books.ts maybeStampYearEndBalance)
  maybeStampYearEndBalance: (s) => E.maybeStampYearEndBalance(s, parcels),
  // twice a year, cash and line too thin for the empty floors (sim.ts liquidityNotice)
  liquidityNotice: (s) => E.liquidityNotice(s, parcels),
  // the insolvency clock: the months underwater, a seizure, the receiver, game over (sim.ts insolvencyMonth)
  insolvencyMonth: (s) => E.insolvencyMonth(s, parcels),
  // the player's fund raise on the road: shelved, waiting, closing (fund.ts tickFundRaise, closeFundRaise)
  tickFundRaise: (s) => E.tickFundRaise(s),
  // deal-by-deal raises circling, and failing short of half their target (raise.ts tickRaises; a close that breaks ground waits on dev.ts startDevelopment)
  tickRaises: (s) => E.tickRaises(s, parcels),
  // not a step: the street's test for a fund raise (rivals.ts firmEntryPitch) and the network's room (syndicate.ts ffAvailable)
  entryPitchAll: (s) => { const e = E.firmEntryPitch(s); return [e.leverage, e.product, e.thin, e.pitch, e.traded, e.firms, e.slots, e.distress ? 1 : 0, E.ffAvailable(s)]; },
  tickFirmHeldLoans: (s) => E.tickFirmHeldLoans(s),
  // the firms' January appraisal of their books (rivals.ts appraiseBooks), and a moved key in any month
  appraiseBooks: (s) => E.appraiseBooks(s, parcels),
  // every firm given a mind, a closed-end fund's horizon kept on its vintage (firmMind.ts ensureMinds)
  ensureMinds: (s) => E.ensureMinds(s),
  // every living firm's deal team, sized when it has none and each January (rivals.ts ensureTeams)
  ensureTeams: (s) => E.ensureTeams(s),
  // each living firm's loans amortised, paid rows struck, its debt summed (rivalDebt.ts amortizeRows)
  amortizeRows: (s) => { for (const r of s.rivals ?? []) if (r.failedM === undefined) E.amortizeRows(s, r); },
  // each living firm's extensions on deeds it no longer holds, or with no debt, dropped (rivals.ts pruneExtensions)
  pruneExtensions: (s) => { for (const r of s.rivals ?? []) if (r.failedM === undefined) E.pruneExtensions(r); },
  // each living firm's performance record closed for the month (firmRecord.ts closeRecordMonth)
  // each living firm's money block (rivals.ts tickRivals, from its mark to its rows amortised), in the loop's order
  // rivalDebt.ts on every living firm: each desk's room for it, then a loan written, one renewed, a sale's
  // relief, debt paid down, the line drawn and added to, a deed dropped (the Rust step's twin, value for value)
  loanBookOps: (s) => {
    const out = [];
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    for (const r of live) {
      for (const l of s.lenders ?? []) out.push(E.deskRoom(s, l, r.id), E.deskRoom(s, l, r.id, true));
      for (const a of [1e5, 2e6, 3e7]) out.push(E.deskWithRoom(s, r.id, a) ? 1 : 0, E.deskWithRoom(s, r.id, a, true) ? 1 : 0);
    }
    live.forEach((r, k) => {
      const n = r.bbls.length, b0 = r.bbls[0], b1 = r.bbls[n - 1];
      const v = Math.max(1, (r.aum ?? 0) / Math.max(1, n)), noi = (r.markNoi ?? 0) / Math.max(1, n);
      const klass = ["office", "retail", "multifamily", "industrial", "land"][k % 5];
      const condition = ["standard", "good", "worn"][k % 3];
      const o = { klass, condition, ...(k % 2 === 0 ? { stab: noi * 1.2 } : {}) };
      if (b0 !== undefined) {
        out.push(E.originationCost(s, r, b0, v * 0.3, v, noi, o));
        const row = E.originateRow(s, r, b0, v * 0.3, v, noi, { ...o, ...(k % 4 === 1 ? { opening: true, backdate: true } : {}) });
        out.push(row ? 1 : 0);
        if (process.env.RS_STAT && row) {
          const t = (globalThis.__lbStat ??= {}); const n = (k) => (t[k] = (t[k] ?? 0) + 1);
          n("rows"); if (row.share !== undefined) n("syndicated"); if (row.cap) n("floater"); if (row.originM < s.month) n("backdated");
          if (!(s.lenders ?? []).some((l) => l.failedM === undefined && l.capital > 0)) n("noDesk");
        }
      }
      if (b1 !== undefined) out.push(E.renewRow(s, r, b1, v, noi, { condition }));
      out.push(E.saleRelief(s, r, b0 ?? "x", v, v * 0.05));
      out.push(E.payDown(s, r, r.cash * 0.05));
      E.drawLine(s, r, 2e5);
      E.addToLine(s, r, 1e5);
      if (b1 !== undefined && k % 3 === 0) out.push(E.dropDeed(s, r, b1));
    });
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__lbStat ?? {}));
    return out;
  },
  // rivalDebt.ts markPayments and settleSale on every living firm: a month's shortfall on its rows (none,
  // and some), then its first deed sold under, over and well over its loan
  loanBookSettle: (s) => {
    const out = [];
    const b0k = { ...(s.creditBook ?? {}) }, ll0 = (s.lenders ?? []).reduce((a, l) => a + (l.lossLog?.length ?? 0), 0), w0 = s.why?.next ?? 0;
    (s.rivals ?? []).filter((r) => r.failedM === undefined).forEach((r, k) => {
      const n = r.bbls.length, per = (r.markNoi ?? 0) / Math.max(1, n);
      const svc = E.monthlyService(s, r, false);
      const shortfall = k % 3 === 0 ? 0 : Math.max(0, -r.cash) + (k % 3) * 2e5;
      E.markPayments(s, r, shortfall, svc.byRow, (b) => per * (0.4 + (b.charCodeAt(b.length - 1) % 10) / 10), (b) => r.extendedTo?.[b] !== undefined);
      const b0 = r.bbls[0];
      if (b0 !== undefined) {
        const row = s.cityLoans?.[b0], bal = row && row.obligorId === r.id ? row.balance : 0;
        out.push(E.settleSale(s, r, b0, bal * [0.6, 1.1, 0][k % 3] + (k % 3 === 2 ? 5e5 : 0), 1e4 * (k % 4)));
      }
    });
    if (process.env.RS_STAT) {
      const t = (globalThis.__lsStat ??= {}); const n = (k, c) => (t[k] = (t[k] ?? 0) + c);
      n("defaults", (s.creditBook?.defaults ?? 0) - (b0k.defaults ?? 0)); n("resolved", (s.creditBook?.resolved ?? 0) - (b0k.resolved ?? 0));
      n("chargeOffs", (s.lenders ?? []).reduce((a, l) => a + (l.lossLog?.length ?? 0), 0) - ll0); n("whyEvents", (s.why?.next ?? 0) - w0);
      console.log(JSON.stringify(t));
    }
    return out;
  },
  // the balloon workout's pieces on every living firm (rivals.ts tickMaturities): each desk's test and terms
  // for an extension, each deed's desk and the growth held on it, the line's room, the investors' well, a call
  // on it, an extension's months
  workoutParts: (s) => {
    const out = [], desks = [];
    out.push(E.extensionFeePct(s, "nobody"), E.extensionBumpPct(s, "nobody"));
    (s.rivals ?? []).filter((r) => r.failedM === undefined).forEach((r, k) => {
      const noi = r.markNoi ?? 0, aum = r.aum ?? 0;
      for (const l of s.lenders ?? []) {
        out.push(E.deskWillExtend(s, l.name, 20) ? 1 : 0, E.deskWillExtend(s, l.name, 50) ? 1 : 0,
          E.deskWillExtend(s, l.name, 50, { noi, interest: noi * [0.5, 1, 2][k % 3] }) ? 1 : 0,
          E.extensionFeePct(s, l.name), E.extensionBumpPct(s, l.name));
      }
      for (const b of r.bbls) {
        desks.push(E.deskFor(s, r, b));
        const rec = E.resolveRec(parcels, s, b);
        if (rec) out.push(E.heldGrowth(s, r, rec, [0.02, 0.06, 0, -0.01][k % 4]));
      }
      out.push(E.lineRoom(s, r, aum, noi, aum * [0, 0.2, 0.9][k % 3]));
      out.push(E.recallShare(s, r), E.recallable(s, r));
      const got = E.callCapital(s, r, [5e4, 2e5, 3e6, 1e9][k % 4]);
      out.push(got, r.cash, r.uncalled ?? -1, r.distributed ?? -1, r.distRecent ?? -1);
      if (process.env.RS_STAT) {
        const t = (globalThis.__woStat ??= {}); const n = (k) => (t[k] = (t[k] ?? 0) + 1);
        n("firms"); if (got > 0) n("called"); if (E.recallShare(s, r) === 1) n("recallAll");
        if (E.lineRoom(s, r, aum, noi, 0) > 0) n("lineRoom");
        for (const l of s.lenders ?? []) if (E.deskWillExtend(s, l.name, 50, { noi, interest: noi * 0.5 })) { n("extends"); break; }
      }
      out.push(E.extensionMonths(s));
    });
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__woStat ?? {}));
    return [out, desks];
  },
  // the firms' income plans (plans.ts planValues with `income`, as a cap survey asks it): every fifth building on
  // its deal view (the street's and an outsider's), every living firm, as a buyer, an owner part-way through its
  // hold and a seller that cannot put the sale off
  planIncome: (s) => {
    const nums = [], words = [], bbls = Object.keys(parcels);
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    let j = 0;
    for (let bi = 0; bi < bbls.length; bi += 5) {
      const b = bbls[bi], rec = E.resolveRec(parcels, s, b);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      const px = 1e6 + rec.bldgArea * 150, outside = j++ % 2 === 1;
      const v = outside ? E.asOutsider(() => E.dealView(s, rec, b, px)) : E.dealView(s, rec, b, px);
      if (!v) continue;
      live.forEach((r, i) => {
        const kind = (i + j) % 3;
        const o = kind === 0 ? { income: true } : kind === 1 ? { income: true, owner: true, heldM: 12 * (i % 5), endM: i % 2 ? s.month + 30 + 12 * (i % 4) : undefined }
          : { income: true, exitPx: v.stabPre * 11, endM: s.month + 36 };
        const pv = E.planValues(s, parcels, r, rec, v, o);
        nums.push(pv.length);
        for (const p of pv) {
          const I = p.inputs;
          words.push(p.plan, p.label, I.basis);
          nums.push(p.value, I.target, I.ltv, I.rate, I.years ?? -1, I.growth, I.letMonths, I.capex, I.noi, I.exitCap ?? -1);
          if (process.env.RS_STAT) { const t = (globalThis.__piStat ??= {}); const n = (k) => (t[k] = (t[k] ?? 0) + 1);
            n(p.plan); if (I.years !== null) n("sells"); if (I.ltv > 0) n("levered"); if (E.compsCapRead(s, r, rec.class)) n("comps");
            if (E.lookbackAdj(r, rec.class, s.month) !== 1) n("lookback"); if (E.capReversionLn(s, rec.class, 6, 5) !== 0) n("cycle"); if (v.roll?.leases?.length) n("leases"); }
        }
      });
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__piStat ?? {}));
    return [nums, words];
  },
  // the firms' plans for a building's use and a lot's (plans.ts planValues: reposition, occupy and tearing down
  // beside the income plans, converting a shell, building on a lot and banking it): every fifth lot, a building on the street's view, an outsider's and a worn one's, every living firm,
  // three askers
  planUse: (s) => {
    const nums = [], words = [], bbls = Object.keys(parcels);
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    let j = 0;
    // (and every listed building, whose listing may disclose its occupancy)
    const visit = bbls.filter((_, bi) => bi >= 2 && (bi - 2) % 5 === 0).concat((s.listings ?? []).map((l) => l.bbl));
    for (const b of visit) {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) continue;
      const isLand = rec.class === "land" || !(rec.bldgArea > 0);
      const px = 1e6 + rec.bldgArea * 150, way = j++ % 3;
      const v = isLand ? null : way === 1 ? E.asOutsider(() => E.dealView(s, rec, b, px)) : way === 2 ? E.dealView(s, rec, b, px * 0.5, "worn", 0.4) : E.dealView(s, rec, b, px);
      if (!isLand && !v) continue;
      live.forEach((r, i) => {
        const kind = (i + j) % 3;
        const o = kind === 0 ? {} : kind === 1 ? { owner: true, heldM: 12 * (i % 5), endM: i % 2 ? s.month + 30 + 12 * (i % 4) : undefined }
          : { exitPx: (v?.stabPre ?? 1e6) * 11, endM: s.month + 36 };
        const pv = E.planValues(s, parcels, r, rec, v, o);
        nums.push(pv.length);
        for (const p of pv) {
          const I = p.inputs;
          words.push(p.plan, p.label, I.basis);
          nums.push(p.value, I.target, I.ltv, I.rate, I.years ?? -1, I.growth, I.letMonths, I.capex, I.noi, I.exitCap ?? -1, I.margin ?? -1, I.build ?? -1);
          if (process.env.RS_STAT) { const t = (globalThis.__puStat ??= {}); t[p.plan] = (t[p.plan] ?? 0) + 1; if (isLand) t.lot = (t.lot ?? 0) + 1; }
        }
      });
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__puStat ?? {}));
    return [nums, words];
  },
  // not a step: each living firm's band, its share of a scheme's equity, its leverage and what it can call
  // (reputation.ts rivalBand; rivals.ts sponsorShareOf, dealLtvCap, dealCallable, callForShort; plans.ts
  // buildEquityOf), then the construction desks open today
  roomAll: (s) => {
    const nums = [], words = [];
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      words.push(E.rivalBand(s, r));
      nums.push(E.sponsorShareOf(s, r), E.buildEquityOf(s, r, 1e7), E.buildEquityOf(s, r, 0), E.dealLtvCap(s, r), E.dealCallable(s, r));
      for (const x of [0, 5e4, 3e5, 5e6]) nums.push(E.callForShort(s, r, x));
    }
    for (const d of E.openConstructionDesks(s)) { words.push(d.name); nums.push(d.cap, d.appetite); }
    if (process.env.RS_STAT) {
      const t = (globalThis.__rmStat ??= {});
      for (const r of s.rivals ?? []) {
        if (r.failedM !== undefined) continue;
        const k = `${s.reputation?.street?.[r.id] ? "ranked" : "scored"} ${E.rivalBand(s, r)}`; t[k] = (t[k] ?? 0) + 1;
        const sh = E.sponsorShareOf(s, r); const j = sh === 1 ? "own" : sh === 0.1 ? "coinvest" : "band"; t[j] = (t[j] ?? 0) + 1;
        if (E.callForShort(s, r, 5e4) > 0) t.call = (t.call ?? 0) + 1;
      }
      console.log(JSON.stringify(t));
    }
    return [nums, words];
  },
  // not a step: each living firm's room for one more closing (propmarket.ts equityRoom; rivals.ts
  // contractedEquity, reserveOf), then its number on your deeds, the listings and every 23rd lot (plans.ts
  // firmLimit: its best plan it can fund, with the loan and rates its bid carries), on the street's view and a
  // worn one's, as a buyer and as an owner
  // not a step: a bid round (propmarket.ts bidRound) on every 3rd listing and each of your deeds on offer, by
  // turns as listed, at the courthouse steps (open outcry), on an opening listing with its floor named, and as a
  // lender's sale; each round's room and view, then each bid as the round sorts them
  bidAll: (s) => {
    // RS_COVER=1: deeds of yours under offer whose appraisal is from an earlier year (a firm's cheque on one reads its live mark)
    if (process.env.RS_COVER) for (const h of Object.values(s.holdings ?? {})) if (h.sale && h.yrApprY !== undefined && h.yrApprY < Math.floor(s.month / 12)) cover["bidAll: under offer, last year's appraisal"] = (cover["bidAll: under offer, last year's appraisal"] ?? 0) + 1;
    const nums = [], words = [];
    const lis = (s.listings ?? []).filter((_, i) => i % 3 === 1).map((l) => ({ ...l }));
    for (const h of Object.values(s.holdings ?? {})) if (h.sale) lis.push({ bbl: h.bbl, ask: h.sale.ask, listedM: h.sale.listedM });
    lis.forEach((li, j) => {
      if (j % 4 === 1) li.open = true;
      else if (j % 4 === 2) { li.opening = true; li.floor = li.ask * 0.8; }
      else if (j % 4 === 3) { li.distress = true; li.reason = "receiver"; delete li.listedM; }
    });
    const ix = new Map((s.rivals ?? []).map((r, i) => [r, i]));
    for (const li of lis) {
      const rec = E.resolveRec(parcels, s, li.bbl);
      if (!rec) { nums.push(-2); continue; }
      const { bids, n, view } = E.bidRound(s, parcels, rec, li);
      nums.push(n, view ? 1 : 0, bids.length);
      for (const b of bids) {
        nums.push(ix.get(b.r), b.max, b.bid, b.afford, b.uw.V, b.uw.r, b.uw.rE, b.uw.rd, b.uw.w, b.uw.g);
        words.push(b.plan, b.kind);
      }
      if (process.env.RS_STAT) {
        const t = (globalThis.__brStat ??= {});
        t.rounds = (t.rounds ?? 0) + 1; t.bids = (t.bids ?? 0) + bids.length;
        if (!view) t.noView = (t.noView ?? 0) + 1;
        if (bids.length > 1) t.multi = (t.multi ?? 0) + 1;
        for (const b of bids) { if (b.bid < b.max) t.shaded = (t.shaded ?? 0) + 1; if (b.afford < b.max) t.purse = (t.purse ?? 0) + 1; }
      }
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__brStat));
    return [nums, words];
  },
  // not a step: the tape's rounds as the month runs them (propmarket.ts bidRound with `tape`), on every listing in
  // turn and then each of your deeds on offer, each firm's look record kept between them (planTapeLooks, tapeLook,
  // noteTapePass); each round's room, then each bid as the round sorts them
  tapeAll: (s) => {
    const nums = [], words = [];
    const lis = (s.listings ?? []).map((l) => ({ ...l, tape: true }));
    for (const h of Object.values(s.holdings ?? {})) if (h.sale) lis.push({ bbl: h.bbl, ask: h.sale.ask, listedM: h.sale.listedM, tape: true });
    const ix = new Map((s.rivals ?? []).map((r, i) => [r, i]));
    for (const li of lis) {
      const rec = E.resolveRec(parcels, s, li.bbl);
      if (!rec) { nums.push(-2); continue; }
      // firmDeals.ts: a building to the room, a lot to the land room
      const building = rec.class !== "land" && rec.bldgArea > 0;
      const { bids, n, view } = building ? E.bidRound(s, parcels, rec, li) : { ...E.landBidRound(s, parcels, rec, li), view: null };
      nums.push(n, view ? 1 : 0, bids.length);
      for (const b of bids) { nums.push(ix.get(b.r), b.max, b.bid, b.afford); words.push(b.kind ?? ""); }
    }
    if (process.env.RS_STAT) {
      const t = (globalThis.__tpStat ??= {});
      for (const r of s.rivals ?? []) {
        const k = r.looks;
        if (!k) continue;
        t.used = (t.used ?? 0) + k.used; t.planLeft = (t.planLeft ?? 0) + k.plan.length;
        t.seen = (t.seen ?? 0) + Object.keys(k.seen).length; t.pass = (t.pass ?? 0) + Object.keys(k.pass ?? {}).length;
      }
      t.bids = (t.bids ?? 0) + words.length;
      console.log(JSON.stringify(t));
    }
    return [nums, words];
  },
  // not a step: a land round (propmarket.ts landBidRound) on every lot listed, by turns as listed, with no floor and
  // as a lender's sale, and on every 13th lot in town at a price off its size; then what a forced sale would fetch
  // and ask (forcedSalePrice / forcedSaleBid, forcedSaleAsk) on every 4th listing and every 61st lot, at its ask or
  // a mark off its size
  landBidAll: (s) => {
    const nums = [];
    const ix = new Map((s.rivals ?? []).map((r, i) => [r, i]));
    let j = 0;
    const lis = [];
    for (const l of s.listings ?? []) {
      const rec = E.resolveRec(parcels, s, l.bbl);
      if (!rec || (rec.class !== "land" && rec.bldgArea > 0)) continue;
      const li = { bbl: l.bbl, ask: l.ask, distress: l.distress, reserve: l.reserve, reason: l.reason, receiverFor: l.receiverFor, loanBasis: l.loanBasis };
      if (j % 3 === 1) li.floor = 0; else if (j % 3 === 2) { li.distress = true; li.reason = "receiver"; }
      j++;
      lis.push(li);
    }
    // ...and every 13th lot in town, offered at a price off its size
    bbls.forEach((b, i) => {
      if (i % 13 !== 5) return;
      const rec = E.resolveRec(parcels, s, b);
      if (!rec || (rec.class !== "land" && rec.bldgArea > 0)) return;
      lis.push({ bbl: b, ask: 2e5 + rec.lotArea * 60, ...(i % 2 === 0 ? { floor: 0 } : {}) });
    });
    for (const li of lis) {
      const rec = E.resolveRec(parcels, s, li.bbl);
      if (!rec) continue;
      const { bids, n } = E.landBidRound(s, parcels, rec, li);
      nums.push(n, bids.length);
      for (const b of bids) nums.push(ix.get(b.r), b.max, b.bid, b.afford, b.uw.rd, b.uw.w);
      if (process.env.RS_STAT) { const t = (globalThis.__lbStat ??= {}); t.rounds = (t.rounds ?? 0) + 1; t.bids = (t.bids ?? 0) + bids.length; }
    }
    const visit = (s.listings ?? []).filter((_, i) => i % 4 === 2).map((l) => [l.bbl, l.ask]).concat(bbls.filter((_, i) => i % 61 === 11).map((b) => [b, undefined]));
    for (const [b, ask] of visit) {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) { nums.push(-2); continue; }
      const mark = ask ?? 1e6 + rec.bldgArea * 150 + rec.lotArea * 40;
      const fb = E.forcedSaleBid(s, parcels, rec, b, mark);
      nums.push(fb.px, fb.r ? ix.get(fb.r) : -1, E.forcedSaleAsk(s, parcels, rec, b, mark));
      if (process.env.RS_STAT) { const t = (globalThis.__lbStat ??= {}); const k = rec.class === "land" || !(rec.bldgArea > 0) ? "forcedLand" : "forcedBldg"; t[k] = (t[k] ?? 0) + 1; if (fb.px > 0) t[k + "Bid"] = (t[k + "Bid"] ?? 0) + 1; }
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__lbStat));
    return nums;
  },
  // not a step: the town's equity and each living firm's deal investors (investors.ts cityAttractiveness,
  // reAllocation, investorPool's caps, poolLeft, pitchAppeal; reputation.ts rivalScaleMult; rivals.ts dealPartners
  // on three cheques at a pitch off its index)
  investorsAll: (s) => {
    const nums = [], words = [];
    nums.push(E.cityAttractiveness(s.econ), E.reAllocation(s.econ));
    // the year's pool, struck on the town's savers once there is a register (households.ts investableSurplus)
    E.investorPool(s);
    for (const id of ["local", "family", "endowment", "pension"]) nums.push(E.poolLeft(s, id));
    (s.rivals ?? []).forEach((r, k) => {
      if (r.failedM !== undefined) return;
      const band = E.rivalBand(s, r);
      words.push(band);
      nums.push(E.rivalScaleMult(s, r));
      for (const pitch of [0.04, 0.08, 0.12]) nums.push(E.pitchAppeal(pitch, 0.08, band));
      for (const eq of [0, 2e6, 3e7]) {
        const d = E.dealPartners(s, r, eq, 0.05 + 0.01 * (k % 7));
        nums.push(d.g, d.g0, d.lp, d.short ? 1 : 0, d.sources.length);
        for (const x of d.sources) { words.push(x.id); nums.push(x.left); }
      }
    });
    // every 4th living firm signs a deal's investors on a deed (rivals.ts formJv: the pool drawn, local money out of
    // the savers' accounts, households.ts commitSavings), then the town commits to a fund (investors.ts commitLocal)
    (s.rivals ?? []).forEach((r, k) => {
      if (r.failedM !== undefined || k % 4 !== 1) return;
      const d = E.dealPartners(s, r, 3e7, 0.12);
      E.formJv(s, r, r.bbls[0] ?? `jv-${k}`, k % 3 === 0 ? 1e6 : 0, d);
      nums.push(d.lp);
    });
    nums.push(E.commitLocal(s, 5e6));
    return [nums, words];
  },
  // not a step: a named firm as a seller (rivals.ts gainsTaxOn, disposalNet, duressOffer, routeSaleNet,
  // duressReserve, voluntaryTerms, rivalAsk; propmarket.ts sellerTerms, redeployCost) on every 3rd deed of each living
  // firm's book, each way in turn; then every 5th listing as the first living firm would price it, with no grade
  sellerAll: (s) => {
    const nums = [], words = [];
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    let j = 0;
    const st = (globalThis.__slStat ??= {}), tally = (k) => { st[k] = (st[k] ?? 0) + 1; };
    for (const r of live) {
      r.bbls.forEach((b, k) => {
        if (k % 3 !== 1) return;
        const rec = E.resolveRec(parcels, s, b);
        if (!rec) { nums.push(-2); return; }
        j++;
        for (const px of [0, 5e5, 3e6, 4e7]) nums.push(E.gainsTaxOn(s, r, b, rec, px), E.disposalNet(s, r, b, rec, px));
        nums.push(E.redeployCost(s, r, 1e7));
        const g = E.assetGrade(r, rec);
        const v = E.conveyedValue(s, rec, b, false, g);
        const why = ["voluntary", "forced", "duress"][j % 3];
        const t = E.sellerTerms(s, parcels, r, rec, b, v, why, g);
        nums.push(v, t.reserve, t.ask, t.inUse, t.read);
        if (j % 3 === 0) { const vt = E.voluntaryTerms(s, parcels, r, rec, b, v); nums.push(vt.reserve, vt.ask); }
        // windDown's keep: the income plans alone, to the fund's hard date, at a forced sale's price where one is named
        if (j % 3 === 1) {
          const k = E.sellerTerms(s, parcels, r, rec, b, v, "voluntary", g, { income: true, endM: s.month + 6 + (j % 30), ...(j % 2 ? { exitPx: v * 0.9 } : {}) });
          nums.push(k.reserve, k.ask, k.inUse, k.read);
        }
        if (j % 4 === 1) {
          const o = E.duressOffer(s, parcels, r, b, rec, j % 8 === 1);
          nums.push(o.v, o.heard, o.desperate, o.quietAsk, o.price, E.routeSaleNet(o, s), E.duressReserve(s, r, b, o.price, rec));
          words.push(o.why ?? "", o.route, String(o.credible), String(o.rings));
          tally(`route ${o.route}`);
        }
        if (j % 5 === 2) { const a = E.rivalAsk(s, parcels, r, b); nums.push(a.ask); words.push(a.note); tally(r.stressMs > 4 ? "ask stressed" : "ask"); }
        if (process.env.RS_STAT) {
          if (t.reserve > t.ask - 1) tally("reserve at ask");
          if (E.gainsTaxOn(s, r, b, rec, 4e7) > 0) tally("taxed");
          if (r.jvs?.[b]) tally("jv");
          const row = s.cityLoans?.[b];
          if (row?.obligorId === r.id && row.balance > v * 0.97) tally("underwater");
        }
      });
    }
    const r0 = live[0];
    if (r0) (s.listings ?? []).forEach((l, i) => {
      if (i % 5 !== 2) return;
      const rec = E.resolveRec(parcels, s, l.bbl);
      if (!rec) return;
      const t = E.sellerTerms(s, parcels, r0, rec, l.bbl, l.ask, ["forced", "voluntary"][i % 2]);
      nums.push(t.reserve, t.ask, t.inUse, t.read);
    });
    if (process.env.RS_STAT) console.log(JSON.stringify(st));
    return [nums, words];
  },
  // not a step: negotiation.ts's rules on every listing, with the bids its first four living firms would put up
  // (inputs built from the listing, as below): the seller's answer now and at its deadline, an owner's answer, a
  // deadline round, the seller's line read, the buyer's line, its answer at the ask and under it, the room still
  // there, the posted opening; and the price ticks
  negotiationAll: (s) => {
    const nums = [], words = [];
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined).slice(0, 4);
    const t = s.month;
    (s.listings ?? []).forEach((l, i) => {
      const A0 = l.ask, F = l.reserve ?? l.ask * 0.8, rho = l.ask * 0.93, t0 = l.listedM, T = i % 5 === 3 ? Infinity : l.expiresM;
      const book = { A0, t0, T, F, rho };
      const bids = live.map((r, k) => {
        const price = Math.round(A0 * (0.7 + 0.08 * k + 0.01 * (i % 7)));
        return {
          id: `${l.bbl}|firm:${r.id}`, price, pFail: (k % 3) * 0.1, ...(k % 2 ? { deposit: Math.round(price * 0.05) } : {}),
          ...(k % 2 === 0 && i % 2 ? { counter: Math.round(A0 * 0.98) } : {}), ...(k % 3 === 1 ? { line: { A0: A0 * 1.05, t0: t0 - 1 } } : {}),
          ...(k === 1 ? { F: F * 1.02 } : {}), ...(k === 2 ? { ask: i % 2 ? null : A0 * 0.99 } : {}), ...(k === 3 ? { nameAt: A0 * 0.95 } : {}),
        };
      });
      for (const at of [t, Number.isFinite(T) ? T : t + 1, (Number.isFinite(T) ? T : t) + 1]) {
        const a = E.sellerAnswer(book, at, bids);
        nums.push(a.expired ? 1 : 0, a.moves.length);
        for (const m of a.moves) { nums.push(m.price, m.final ? 1 : 0); words.push(m.kind, m.id); }
      }
      for (const m of E.ownerAnswer({ F, ask: i % 2 ? null : A0, nameAt: A0 * 0.97, room: 0.1, ...(i % 3 ? {} : { cover: F * 1.1 }) }, bids)) {
        nums.push(m.price ?? -1); words.push(m.kind, m.id);
      }
      const xs = bids.map((b, k) => ({ price: b.price, walk: b.price * (0.95 + 0.1 * k), ...(k === 3 && i % 2 ? { dropped: true } : {}), ...(k === 0 ? { player: true } : {}) }));
      const ranked = E.deadlineRound(xs, 1 + (i % 3));
      for (const x of ranked) nums.push(xs.indexOf(x), x.price, x.dropped ? 1 : 0, x.finalist ? 1 : 0);
      const line = E.readLine(A0, t0, T, i % 4 === 0 ? null : A0 * 0.9, t, F);
      nums.push(line.G, E.lineAt(line, A0, t + 3), E.askAt(A0, F, t0, T, t + 1));
      bids.forEach((b, k) => {
        const W = A0 * (0.85 + 0.07 * k);
        const bk = {
          W, rhoF: A0 * 0.9, b0: A0 * 0.7, t0: t - (k % 2), Tb: k === 0 ? t : t + 2 + k, h: 0.03 * (k + 1),
          ...(k % 2 ? { top: W * 0.97 } : {}), ...(k === 2 ? { rivals: 3 } : {}), ...(k !== 1 ? { seller: { Rhat: A0, sigma: k === 3 ? 0 : 0.06 } } : {}),
          ...(i % 3 === 1 ? { alt: A0 * 0.02 } : {}), ...(i % 2 ? { final: true } : {}), ...(k === 3 && i % 2 === 0 ? { line } : {}),
        };
        nums.push(E.bidAt(bk, t + 1), E.keptFor(bk, A0));
        for (const a of [A0, A0 * 0.9, W * 1.1]) { const m = E.buyerAnswer(bk, t, a, i % 11 === 5 && k === 0); nums.push(m.price ?? -1, m.final ? 1 : 0); words.push(m.kind, m.why ?? ""); }
        if (bk.line) nums.push(E.waitOnLine(bk, t, A0));
        nums.push(E.roomStill(W, A0, k), E.postedOpening(W, A0, k === 0 ? 0 : 0.06 * k));
      });
      nums.push(E.tickUp(A0 * 1.2345), E.tickDown(A0 * 1.2345));
    });
    return [nums, words];
  },
  // not a step: every holder on the register as holderLife.ts reads it — its people (livesOf), its kind of money and
  // mind, the month its basis in two deeds was set, the lock-in on its gain, who manages its book and until when, a
  // divorce, its dated needs (alone and with two balloons) and an estate's clock; then the share of individuals'
  // buildings held by heirs (inheritedShare)
  // ownership.ts's holder books and the court's route (holderFloor.ts lenderReserve, reoReserve, defaultFloor)
  holderBooksAll: (s) => {
    const nums = [], bbls = Object.keys(parcels).filter((_, i) => i % 17 === 3);
    const desks = [...Object.keys(s.econ.deskPx ?? {}), "Nobody Savings"];
    const deeds = [];
    bbls.forEach((bbl, i) => {
      const rec = E.resolveRec(parcels, s, bbl);
      if (!rec) { nums.push(-2); return; }
      const dirt = rec.class === "land" || !(rec.bldgArea > 0);
      const v = 4e5 + (i * 7919 % 53) * 1.7e5, noi = (0.03 + (i % 9) * 0.01) * v;
      const up = E.deedUpkeep(s, rec, v, dirt, E.gradeOf(s, rec));
      nums.push(up.leasing, up.capex);
      deeds.push({ v, noi, dirt, up });
      const rate = [undefined, 6.5, 9.25][i % 3], mark = v * (0.8 + (i % 5) * 0.1);
      const noiPre = i % 4 === 0 ? undefined : noi;
      nums.push(E.courtRecovery(s, rate === undefined ? {} : { ratePct: rate }, rec, mark, noiPre));
      for (const f of [0, 0.5, 0.97, 1.3]) nums.push(E.recoveryFloor(s, { balance: f * mark, ratePct: rate }, rec, mark, noiPre) ?? -1);
      nums.push(E.defaultFloor(s, rate === undefined ? {} : { ratePct: rate }, rec, mark, noiPre));
      for (const ask of [0, 0.9 * mark, 1.2 * mark]) nums.push(E.lenderReserve(s, rec, bbl, { balance: (0.7 + (i % 4) * 0.2) * mark, ratePct: rate }, mark, ask));
      const d = desks[i % desks.length];
      nums.push(E.deskCouponPct(s, d, dirt), E.deskCouponPct(s, d, !dirt), E.reoReserve(s, rec, bbl, d, (0.6 + (i % 6) * 0.15) * mark, mark, 1.05 * mark));
    });
    for (let j = 0; j + 3 <= deeds.length; j += 3) {
      const c = E.holderCfads(s, undefined, deeds.slice(j, j + 1 + (j % 3)), (j % 5) * 1e5, (j % 7) * 3e4);
      nums.push(c.cfads, c.noi, c.cashCap);
    }
    nums.push(E.holderReserve(5e5, 4e5), E.holderReserve(3e5, 4e5, 2e4), E.holderReserve(3e5, 4e5, -1));
    return nums;
  },
  // holderFloor.ts's tax law and basis: the real price level, the gain and estate taxes, the deed's timeline and basis
  holderTaxAll: (s) => {
    const nums = [], words = [];
    for (const c of ["pension_sma", "core_open_end", "reit_listed", "reit_nontraded", "value_add_fund", "opportunity_fund", "land_fund",
      "family_office", "syndicator", "private_operator", "developer_owner", "merchant_builder", "owner_user", "cross_border"]) words.push(E.capitalTaxStatus(c));
    for (let y = 1940; y <= 2040; y += 3.7) {
      nums.push(E.realCreLevel(y), E.cpiAt(y));
      for (const st of ["individual", "estate", "corporate", "exempt"]) { const r = E.gainRates(st, y); nums.push(r.a1, r.a2); }
      const el = E.estateTaxLaw(y, s);
      nums.push(el.exclusion, el.rate);
    }
    const rs = [E.gainRates("individual", 2010), E.gainRates("corporate", 2020), E.gainRates("exempt", 2020)];
    for (const r of rs) for (const [G, D] of [[-1, 5], [3e5, 1e5], [1e5, 3e5], [2e6, 0]]) nums.push(E.taxOnGain(G, D, r));
    for (const r of rs) for (const [P, AB, D] of [[1e6, 4e5, 2e5], [1e6, 1.2e6, 0], [5e6, 1e6, 2e6]]) {
      const net = E.netOfSale(P, 0.03, AB, D, r);
      nums.push(net, E.priceForNet(net, 0.03, AB, D, r));
    }
    [0, 8e5, 3e6, 6e6, 7.3e6, 2e7, 8e7].forEach((GE, i) => {
      for (const dm of [-60, 0, 150, 280, 400]) {
        const t = E.estateTaxOn(GE, dm, s, i % 2 ? 1e6 : 0, 2e5);
        nums.push(t.ny, t.federal, t.total, t.rate, t.exclusion, E.nyEstateTax(GE, E.yearOfMonth(dm), s), E.scpaCommission(GE, dm, s));
      }
    });
    nums.push(E.underpaymentRatePct(s));
    const reg = E.register(s, parcels);
    const seen = new Set(), bbls = [];
    const add = (b) => { if (parcels[b] && !seen.has(b)) { seen.add(b); bbls.push(b); } };
    Object.keys(parcels).forEach((b, i) => { if (i % 23 === 2) add(b); });
    for (const c of s.comps ?? []) add(c.bbl);
    for (const b in s.propertyLog ?? {}) add(b);
    bbls.forEach((bbl, i) => {
      const rec = E.resolveRec(parcels, s, bbl);
      if (!rec) { nums.push(-2); return; }
      const tl = E.propertyTimeline(s, bbl);
      nums.push(tl.length);
      for (const e of tl) nums.push(e.m, e.kind === "trade" ? 1 : 0, e.amount ?? -1);
      const ls = E.lastSale(s, bbl);
      nums.push(ls ? ls.price : -1, ls ? ls.m : -1);
      const v = 3e5 + (i * 104729 % 61) * 2.3e5;
      for (const h of [reg[i % reg.length], reg[(i * 5 + 1) % reg.length], { since: 1931 }]) {
        const b = E.holderBasis(s, rec, bbl, h, v);
        nums.push(b.B, b.D, b.AB, b.boughtM ?? -1, b.inServiceY, b.yearsHeld);
      }
      nums.push(E.depreciableBasis(rec, s.econ, v * 0.7, v), E.depreciableBasis(rec, s.econ, v, 0), E.deprLifeYrs(rec.class));
    });
    return [nums, words];
  },
  // tenantMarket.ts: the landlord's book (askOf, reviewAsk, noteLetting, reservation, noteContest), a firm's worth, move and hours, the bargain, a lease's shape and the comp it leaves
  tenantMarketAll: (s) => {
    const nums = [];
    const e = s.econ, K = ["office", "retail", "industrial"];
    const books = [];
    for (const r of Object.values(e.streetRolls ?? {})) if (r.ask) books.push(r.ask);
    for (const h of Object.values(s.holdings ?? {})) if (h.ask) books.push(h.ask);
    const P = (L) => nums.push(L.a, L.c, L.t, L.m);
    let i = 0;
    for (const b of books) for (const k of K) {
      const L0 = b[k];
      if (!L0) continue;
      i++;
      if (i % 3) continue;
      const mkt = (e.rentIdx?.[k] ?? 20) * (0.7 + 0.1 * (i % 7));
      for (let v = 0; v < 6; v++) {
        const L = { ...L0 };
        E.reviewAsk(L, e, k, mkt, { m: s.month + (v % 3), monthsToLet: [2, 8, 20, 40][v % 4], darkM: v % 5 === 0 ? undefined : [0, 3, 12, 30][(v + i) % 4], stressed: v % 2 === 1, infl12: 0.01 * (v + 1), holdFace: v === 3, going: 1 + 0.05 * (i % 5) });
        P(L);
      }
      for (let v = 0; v < 4; v++) {
        const L = { ...L0 };
        E.noteLetting(L, k, [0, 2, 9, 20][v], [1, 0.5, 0, 1][(v + i) % 4], 10, v === 2);
        P(L);
        const post = E.postedEff(L0, e, k, mkt, false);
        nums.push(E.reservation(L0, k, post, [36, 84, 120, 6][v], v % 2 === 0, v === 3, [2, 12, 30, 0][(v + i) % 4], e));
        const C = { ...L0 };
        E.noteContest(C, [post * 0.9, post * 1.1, L0.a * 1.2, NaN][v], v === 1);
        P(C);
        nums.push(E.darkCostStep(k, post * (0.8 + 0.1 * v), mkt, [1, 6, 18, 40][(v + i) % 4], v % 2 ? 7 * v : undefined));
      }
    }
    // a fresh book and a broken one
    for (const k of K) {
      const book = {}; P(E.askOf(book, k, e, 31.5, 0, s.month));
      const bad = { [k]: { a: NaN, c: NaN, t: 4, m: 2 } }; P(E.askOf(bad, k, e, 12.25, 0, s.month));
      nums.push(E.compsPackage(e, k), E.compsFace(e, 25, k));
    }
    // the firms on the street
    let j = 0;
    for (const r of Object.values(e.streetRolls ?? {})) for (const t of r.t) {
      if (j++ % 5) continue;
      const k = t.use ?? "office";
      if (k === "multifamily") continue;
      const q = E.tenantQualityTerms(t.quality ?? 50, 30 + (j % 60));
      nums.push(E.tenantHeads(t), E.hourCost(t), E.moveCostPsfYr(e, k, 12 + (j % 120), j % 3 ? t : undefined), q.rent, q.term, q.ti, q.credit);
      nums.push(E.worthOf(t, k, 20 + (j % 40), 20 + (j % 70), t.sf, (j % 11) * 1e4, j % 4 ? 0.3 + (j % 9) * 0.3 : undefined, 0.8 + (j % 5) * 0.1));
    }
    // a firm's places: hours against points from the parcels
    const recs = Object.keys(parcels).filter((_, n) => n % 97 === 5).map((b) => parcels[b]);
    const pts = [];
    recs.forEach((rec, n) => { const p = E.posOf(rec); if (p) pts.push(p[0], p[1], 0.01 * (n % 9), n % 3 === 1 ? 1 : 0); });
    recs.slice(0, 20).forEach((rec, n) => { const c = E.placeCost(pts, E.posOf(rec), 10 + n); nums.push(c.cost, c.dLink, c.dWork); });
    nums.push(E.placeCost(undefined, null, 1).cost, E.placeCost(pts, [0, 0], 0).dLink);
    // the bargain, the shape, the draw
    for (let a = 0; a < 40; a++) {
      const best = { post: 20 + a, joint: (a % 7) - 3, res: 15 + a * 0.8 };
      const second = a % 3 ? { post: 18 + (a % 11), joint: (a % 5) - 2.5, res: 12 + (a % 9) } : undefined;
      nums.push(E.bargain(best, second), E.dealEff(best, second), E.firmWalkAway(best, second), E.bidCeiling(best, second, 10 + a), E.contestPrice(10 + a, 30, a % 4 ? 25 : NaN));
      const k = K[a % 3];
      const sh = E.leaseShape(30 + (a % 13), 18 + (a % 17), a % 4, [12, 36, 60, 84, 120][a % 5], a % 8 === 7 ? "multifamily" : k, [1, 0.15, 0.5][a % 3]);
      nums.push(sh.face, sh.freeM, E.freeCeilM(6 * a, k), E.gumbel(a / 39), E.askElasticity(k, 20 + a, 25), E.postMonthsToLet(k, 20 + a, 25, 9), E.bestMonthsToLet(1 + a / 7), E.footFactor(k, a % 6 ? a / 9 : undefined), E.goingRent(k, 30, 1.1));
    }
    // comps written into a copy of the town's
    const e2 = { ...e, comps: JSON.parse(JSON.stringify(e.comps ?? {})) };
    for (let a = 0; a < 30; a++) E.recordLease(e2, [...K, "multifamily"][a % 4], s.month - (a % 9), 30 + a, 25 + a * 0.5, a % 6 ? 28 : 0, 1000 + a * 333.3, a % 5, 0.9 + 0.01 * a, a % 2 === 0, a % 3 ? a / 10 : undefined);
    return [nums, e2.comps];
  },
  // tenantMarket.ts locCtx: each firm's places that matter, and what its distance costs it
  locCtxAll: (s) => {
    const c = E.locCtx(s, (b) => E.resolveRec(parcels, s, b), false);
    let np = 0;
    for (const v of c.pts.values()) np += v.length;
    const nums = [c.m, c.at.size, c.ind.size, np];
    [...c.at].forEach(([fid, q], i) => {
      if (i % 5) return;
      nums.push(fid, q[0], q[1], c.ind.get(fid) ?? -1);
      const pts = c.pts.get(fid) ?? [];
      nums.push(pts.length, ...pts.slice(0, 40));
    });
    Object.values(s.econ.streetRolls ?? {}).forEach((roll, j) => {
      if (j % 3) return;
      for (const t of roll.t) { const pc = E.placeCost(t.fid !== undefined ? c.pts.get(t.fid) : undefined, (t.fid !== undefined ? c.at.get(t.fid) : undefined) ?? null, E.hourCost(t)); nums.push(pc.cost, pc.dLink, pc.dWork); }
    });
    return nums;
  },
  // a new firm's draws on the leasing stream: the floor it wants, its trade, its name, the work it is formed for
  firmDrawsAll: (s) => {
    const K = ["office", "retail", "industrial"], n = E.INDUSTRY_IDS.length;
    const nums = [], words = [];
    K.forEach((k, j) => {
      for (const q of [5, 40, 55, 80, 100]) nums.push(E.drawTenantSf(s, k, 40_000, 120_000, E.sizeScale(q)));
      nums.push(E.drawTenantSf(s, k, 40_000, 0, 1));
      for (let a = 0; a < 3; a++) { const sec = E.pickSector(s, k); words.push(sec, E.pickName(s, sec)); }
      const f0 = E.formFor(s, k, new Float64Array(n)); words.push(f0.sector); nums.push(f0.ind ?? -1);
      const gap = Float64Array.from({ length: n }, (_, i) => ((i + j) % 5 === 0 ? (i % 7) * 10 : 0));
      for (let a = 0; a < 4; a++) { const f = E.formFor(s, k, gap); words.push(f.sector, E.pickName(s, f.sector)); nums.push(f.ind ?? -1); }
      nums.push(E.rrange(s, -6, 6, "leasing"));
    });
    for (const sec of Object.keys(E.FIRM_NAME_PARTS.patterns)) { const l = E.namesFor(sec); nums.push(l.length); words.push(l[0], l[Math.floor(l.length / 2)]); }
    return [nums, words];
  },
  // leasing.ts / absorption.ts / tenantBooks.ts: what the street's month reads of a building and a firm
  leaseReadsAll: (s) => {
    const nums = [];
    const e = s.econ, m = s.month, K = ["office", "retail", "industrial"];
    for (const h of Object.values(s.holdings ?? {})) {
      const rec = E.resolveRec(parcels, s, h.bbl);
      if (!rec) { nums.push(-1); continue; }
      nums.push(E.vacantSf(rec, h), E.commercialSf(rec), E.notReadySf(h, m));
      for (const k of K) {
        nums.push(E.expenseLoadPsf(rec, e, h.condition, k, h.assessed), E.expenseLoadPsf(rec, e, h.condition, k), E.useVacantSf(rec, h, k, m), E.useVacantSf(rec, h, k), E.notReadySf(h, m, k),
          E.marketedAgeM(h, k, m), E.currentAskPsfYr(rec, e, h, k), E.currentPackage(e, h, k), E.locBandOf(rec, k));
      }
    }
    Object.keys(e.streetRolls ?? {}).forEach((bbl, i) => {
      if (i % 7) return;
      const rec = E.resolveRec(parcels, s, bbl);
      if (!rec) { nums.push(-1); return; }
      const cond = E.gradeOf(s, rec);
      for (const k of K) nums.push(E.expenseLoadPsf(rec, e, cond, k), E.locBandOf(rec, k));
    });
    for (let a = 0; a < 30; a++) {
      const k = K[a % 3];
      nums.push(E.creditOfSize(k, 300 * Math.pow(1.4, a)), E.reachOf(a - 2, a % 7 === 0), E.renewalRefreshShare(a / 2 - 1), E.makeReadyMonths([...K, "multifamily"][a % 4]));
    }
    for (const sec of Object.keys(E.FIRM_PROFILE)) for (const c of [0, 1, 2]) nums.push(E.chosenTermM(e, c, sec));
    for (const r of Object.values(e.streetRolls ?? {})) for (const t of r.t) if (t.fin) nums.push(E.finGrade(t.fin));
    // (last: the capacity opens the anchor's entries on its first read)
    for (const sec of Object.keys(E.FIRM_PROFILE)) for (const k of K) nums.push(E.entrantMargin(e, sec, k, 0.5 + K.indexOf(k) * 0.4), E.rentCapacity(e, { sector: sec }, k));
    nums.push(E.rentCapacity(e, {}, "office"));
    return nums;
  },
  // leasing.ts the desk's readers: letters, fit-outs, plates, wear, a sitting tenant's renewal and offer, a looking firm's offer
  leaseDeskAll: (s) => {
    const nums = [], m = s.month, e = s.econ, K = ["office", "retail", "industrial"];
    const sum = (str) => { let n = 0; for (let i = 0; i < str.length; i++) n += str.charCodeAt(i) * (i % 7 + 1); return n; };
    const looking = (e.seekers ?? []).filter((_, i) => i % 5 === 2).slice(0, 6);
    for (const h of Object.values(s.holdings ?? {})) {
      const rec = E.resolveRec(parcels, s, h.bbl);
      if (!rec) { nums.push(-1); continue; }
      const wear = E.condWear(rec, m);
      nums.push(E.unlettableRemainderSf(rec, h), E.supportableOcc(e, rec), wear, E.capPlanBillMo(1e7 + h.bbl.length * 1e5, wear, 1.8));
      for (const k of K) {
        const [lo, hi] = E.tiBandPsfYr(s, rec, h, k);
        nums.push(E.unlettableRemainderSf(rec, h, k), E.shellShare(rec, h, k, m), lo, hi, E.fitOutPsf(s, rec, h, k, 60, 0.3, 1.1),
          E.fitWantSf(rec, 3000, E.useVacantSf(rec, h, k, m), k), E.supportableOcc(e, rec, k));
        const lr = E.letterPost(s, rec, h, k, "renewal"), ln = E.letterPost(s, rec, h, k, "new");
        nums.push(lr.face, lr.pkg, ln.face, ln.pkg);
        const lt = E.letterTerms(ln.face, ln.face * (1 - ln.pkg) * 0.95, 30, 84, k, 0.6);
        nums.push(lt.rentPsf, lt.tiPsf, lt.freeM);
        const mb = E.matchBlock(rec, h, k, 2500);
        nums.push(mb ? mb.sf : -1, mb ? mb.demiseSf : -1, mb ? mb.block.id : -1, E.blockIdForSf(rec, h, k, 4000) ?? -1);
        const postEff = ln.face * (1 - ln.pkg);
        if (!(E.useRentableSf(rec, k) > 0)) continue;
        const cIdx = h.condIdx ?? E.initialCondIdx(rec, m);
        const sc = E.overallScore(rec, e, k, cIdx), mkt = E.useRentPsfYr(rec, e, h.condition, k, h.condIdx);
        for (const sk of looking) {
          if (sk.use !== k) continue;
          const f = E.seekerFirm(s, sk.fid, sk.want);
          if (!f) { nums.push(-2); continue; }
          const hb = E.holdBack(s, f.firm, k, false);
          const o = E.offerForPlayer(s, parcels, f.firm, k, Math.min(f.want, 9000), rec, sc, mkt, postEff, 60);
          nums.push(o.bid, o.res ?? -1, o.patienceM ?? -1, o.alt ? sum(o.alt) : -1, hb.patience, hb.share);
          E.releaseSeeker(s, sk.fid);
        }
      }
      for (const t of h.tenants) {
        const use = t.use ?? rec.class;
        nums.push(E.suiteFit(t), E.bumpOf(t), t.floorLo ?? -1, t.floorHi ?? -1, sum(E.recoveryOf(t)));
        if (!E.isCommercial(rec) || use === "multifamily") continue;
        const ri = E.renewalIntent(s, rec, h, t, parcels);
        nums.push(ri.p, ri.why.length, sum(ri.why.join("|")));
        const rp = E.letterPost(s, rec, h, use, "renewal");
        const o = E.offerForPlayer(s, parcels, t, use, t.sf, rec, E.overallScore(rec, e, use, h.condIdx), E.useRentPsfYr(rec, e, h.condition, use, h.condIdx), rp.face * (1 - rp.pkg), 60, true);
        nums.push(o.bid, o.res ?? -1, o.patienceM ?? -1, o.alt ? sum(o.alt) : -1, t.tasteU ?? -1);
      }
    }
    nums.push(E.labourSlack(e));
    for (const sec of Object.keys(E.FIRM_PROFILE)) nums.push(E.industryStress(e, sec));
    for (let a = 0; a < 12; a++) {
      const opt = { joint: a - 4, post: 20 + a, res: 15 + a * 0.7, u: a % 3 ? 0.1 * a : undefined };
      const alt = a % 2 ? { joint: a - 6, post: 19 + a, res: 14 + a * 0.5 } : undefined;
      const t = E.tourOpen(opt, alt, a % 4 ? 20 + a : 21 + a * 1.1, a / 24);
      nums.push(t.bid, t.res, t.tasteU ?? -1, t.read.post, t.read.joint);
      const loi = { termM: 24 + a * 9, freeM: a % 5, tiPsf: a * 3, rentPsf: 20 + a, ...(a % 3 ? { openTiPsf: a * 4 } : {}), ...(a % 4 ? { bumpPct: 1 + a / 4 } : {}) };
      nums.push(E.netEffectivePsf(loi, loi.rentPsf, loi.tiPsf), E.netEffectivePsf(loi, 30, 10, 2, 3), E.avgRentWithBump(25, a / 3, 12 + a * 7));
      E.stampReservation(loi, 18 + a, a % 2 ? 22 + a : undefined, { patienceM: a * 1.6, altBbl: a % 3 ? "1000" + a : undefined });
      nums.push(loi.resNE, loi.patienceM ?? -1, loi.altBbl ? sum(loi.altBbl) : -1);
    }
    return nums;
  },
  // credit.ts the player's line (lineBase, lineSizing, locAvailable and its memo) and the cheques written on it
  // (fundAndBook, fundCashNeed, drawLineInPlace, coverCashShortfall, logBooks to a deed); value.ts the live mark
  // (ownedValueParts with leasing.ts rolloverReserve) and the deed's income
  creditAll: (s) => {
    const nums = [];
    const sum = (str) => { let n = 0; for (let i = 0; i < str.length; i++) n += str.charCodeAt(i) * (i % 7 + 1); return n; };
    const bbls = Object.keys(s.holdings ?? {});
    for (const b of bbls) {
      const h = s.holdings[b];
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) { nums.push(-1); continue; }
      nums.push(E.rolloverReserve(s, rec, h, parcels), E.liveHoldingValue(s, rec, h, parcels), E.ownedHoldingValue(s, parcels, h), E.covenantNoiYr(s, rec, h), E.ownedHoldingNoiYrFromRec(s, rec, h));
    }
    const BIND = { leverage: 1, coverage: 2, receiver: 3, equity: 4 };
    const c = E.lineCovenant(s, parcels);
    nums.push(c.gav, c.debt, c.cut, c.limit, BIND[c.binding], c.sizes ? c.sizes.room : -1, c.sizes ? c.sizes.serviceable : -1, c.sizes ? c.sizes.floor : -1, c.sizes ? c.sizes.floorShare : -1);
    const sp = E.spendable(s, parcels);
    nums.push(sp.cash, sp.line, sp.total);
    // a deed's value moves under the memo: the room stays what it was until the cash or the line moves
    const h0 = s.holdings[bbls[0]];
    if (h0) { h0.yrApprY = Math.floor(s.month / 12); h0.yrApprV = (h0.yrApprV ?? 1e6) * 3; }
    nums.push(E.locAvailable(s, parcels), E.fundableNow(s, parcels, { allowLoc: false }));
    const cats = ["leasing", "capex", "noi", "debtSvc", "dev", "taxes", "ga", "bought", "sold", "interest"];
    const amts = [5e4, 2.5e5, 1.2e6, 3e3, 7.7e5, 4e6, 1e5, 9e6, 2e4, 6e4];
    for (let i = 0; i < cats.length; i++) {
      const b = bbls.length ? bbls[(i * 3) % bbls.length] : undefined;
      const paid = E.fundAndBook(s, parcels, amts[i] * (1 + i / 7), cats[i], { allowLoc: i % 3 !== 2, bbl: i % 4 === 3 ? undefined : b });
      nums.push(paid, s.cash, s.loc.balance, s.loc.drawnTotal, s.loc.parked ?? -1);
    }
    nums.push(E.drawLineInPlace(s, parcels, 3e5), s.cash);
    s.cash = -Math.abs(s.cash) - 4e4;
    nums.push(E.coverCashShortfall(s, parcels), s.cash, s.loc.balance, s.news.length, sum(s.news[0]?.text ?? ""));
    nums.push(E.fundCashNeed(s, parcels, 5e5, { allowLoc: false }), E.fundCashNeed(s, parcels, 2e6), s.cash, s.loc.balance, s.loc.parked ?? -1);
    const by = s.books?.at(-1), bm = s.booksMonthly?.at(-1), pl = s.pnl?.at(-1);
    for (const k of [...cats, "lpCalled", "borrowed"]) nums.push(by?.[k] ?? -1, bm?.[k] ?? -1);
    for (const k of ["noi", "leasing", "capex", "ga", "intInc", "taxes", "fees"]) nums.push(pl?.[k] ?? -1);
    for (const b of bbls) { const l = s.deedCf?.[b]; nums.push(l ? l.cf.length : -1, l ? l.cf.reduce((a, v) => a + v, 0) : -1, l?.from ?? -1); }
    const f = s.fund;
    if (f) nums.push(f.cash, f.uncalled, f.called, f.deedTagged ?? -1, f.deedSettled ?? -1, f.gpAdvance ?? -1, f.deedInvested ?? -1);
    return nums;
  },
  // holderFloor.ts holderView: the deed on the roll its holder holds, at its own read (conveyedDeed, ownerDisclosure, ownRead)
  holderViewAll: (s) => {
    const nums = [];
    const reg = E.register(s, parcels);
    const seen = new Set(), bbls = [];
    const add = (b) => { if (parcels[b] && !seen.has(b)) { seen.add(b); bbls.push(b); } };
    Object.keys(parcels).forEach((b, i) => { if (i % 9 === 4) add(b); });
    for (const l of s.listings ?? []) add(l.bbl);
    for (const b in s.holdings ?? {}) add(b);
    for (const a in s.approaches ?? {}) add(a);
    bbls.forEach((bbl, i) => {
      const rec = E.resolveRec(parcels, s, bbl);
      if (!rec) { nums.push(-2); return; }
      const deed = E.conveyedDeed(s, rec, bbl, false);
      const own = E.ownerDisclosure(s, rec, bbl, undefined, undefined, deed.vessel);
      nums.push(deed.value, own ? own.roll.length : -1, own?.occ ?? -1, own?.resRentPsf ?? -1, own?.condIdx ?? -1);
      for (const id of [undefined, reg[i % reg.length].id]) {
        const hv = E.holderView(s, rec, bbl, id);
        if (!hv) { nums.push(-3); continue; }
        const v = hv.view;
        nums.push(hv.value, v.noiPre, v.stabPre, v.condIdx, v.debtA, v.debtCap, v.rd, v.occ, v.toLetY ?? -1, v.vacGap ?? -1, v.abate ?? -1, v.catchUp, v.clearing);
      }
      const v1 = E.dealView(s, rec, bbl, Math.max(1, deed.value), undefined, undefined, false, false, own, true);
      nums.push(v1 ? E.ownRead(s, E.streetReader("holder:" + reg[(i * 3) % reg.length].id), rec, v1) : -4);
    });
    return nums;
  },
  // holderFloor.ts: the holder's keep, its floor and its closing's tax (holderAccounts, tapeHazard, streetPrepayPenalty), and the premium a price reveals
  streetShopAll: (s) => {
    const nums = [], words = [];
    const reg = E.register(s, parcels);
    const L = s.streetLoans ?? {};
    const loans = Object.values(L);
    loans.forEach((x, i) => {
      const d = E.streetDebtService(s, x);
      nums.push(d.interest, d.amort);
      if (i % 4) return;
      nums.push(E.roomOf(s, x.lender, x.holderId), E.roomOf(s, x.lender, x.holderId, x.balance));
      nums.push(E.deskHasRoom(s, x.lender, x.holderId, x.balance * 0.5, new Map()) ? 1 : 0);
      nums.push(E.deskHasRoom(s, x.lender, x.holderId, x.balance * 0.5, new Map([[x.lender, 2e6]]), x.balance) ? 1 : 0);
    });
    // the shop and the notes it writes (noteCompetition records each contest)
    const extra = new Map();
    const out = (l) => { if (!l) { nums.push(-3); return; } nums.push(l.balance, l.ratePct, l.spread ?? -1, l.originM, l.maturityM, l.noiYr, l.value); words.push(l.lender, l.product, l.klass); };
    loans.filter((_, i) => i % 7 === 3).slice(0, 30).forEach((x, i) => {
      const h = reg.find((c) => c.id === x.holderId);
      if (!h) { nums.push(-1); return; }
      const rec = E.resolveRec(parcels, s, x.bbl);
      if (!rec) { nums.push(-2); return; }
      const dirt = x.klass === "land";
      const d = { bbl: x.bbl, h, v: x.value, noi: x.noiYr, dirt, klass: x.klass, condition: dirt ? undefined : E.gradeOf(s, rec) };
      out(E.writeLoan(s, d, x.value * 0.55, i % 40));
      out(E.writeLoan(s, d, x.value * 0.7, 0, (q) => q.lender !== x.lender, true));
      const l = E.buyerLoan(s, d, x.value * (0.4 + (i % 4) * 0.1), extra);
      out(l);
      if (l) extra.set(l.lender, (extra.get(l.lender) ?? 0) + l.balance);
    });
    return [nums, words];
  },
  holderFloorAll: (s) => {
    const nums = [], words = [];
    const reg = E.register(s, parcels);
    const seen = new Set(), bbls = [];
    const add = (b) => { if (parcels[b] && !seen.has(b)) { seen.add(b); bbls.push(b); } };
    Object.keys(parcels).forEach((b, i) => { if (i % 13 === 6) add(b); });
    for (const l of s.listings ?? []) add(l.bbl);
    Object.keys(s.streetLoans ?? {}).forEach((b, i) => { if (i % 5 === 0) add(b); });
    const fl = (f) => {
      if (!f) { nums.push(-5); return; }
      nums.push(f.K, f.r, f.c, f.B, f.D, f.AB, f.boughtM ?? -1, f.yearsHeld, f.prepay, f.taxAtK, f.Tdef, f.lambdaS, f.lambdaD, f.Ftax, f.Fexch ?? -1, f.exchange ? 1 : 0, f.F);
      words.push(f.status, f.capital, f.route);
      if (f.estate) { const e = f.estate; nums.push(e.exitM, e.dueM, e.extended ? 1 : 0, e.taxable, e.exclusion, e.rate, e.tax, e.cash, e.shortfall, e.ratePct, e.monthsToSell, e.carry); }
    };
    const st = (t) => { nums.push(t.tax, t.gain, t.D, t.AB); words.push(t.status, t.route); };
    const reveal = [];
    bbls.forEach((bbl, i) => {
      const rec = E.resolveRec(parcels, s, bbl);
      if (!rec) { nums.push(-2); return; }
      const h0 = E.holderOf(s, parcels, bbl) ?? reg[i % reg.length];
      for (const h of [h0, reg[(i * 7) % reg.length], reg[(i * 11 + 3) % reg.length]]) {
        const hv = E.holderView(s, rec, bbl, h.id);
        if (!hv) { nums.push(-3); st(E.holderSaleTax(s, parcels, h, rec, bbl, 1e6 + i * 1e4)); continue; }
        const k = E.holderKeep(s, h, hv.view, bbl);
        nums.push(k.K, k.r, k.premiumPp, k.revealed ? 1 : 0);
        words.push(k.capital);
        fl(E.holderFloor(s, parcels, h, rec, bbl, hv.view, hv.value));
        st(E.holderSaleTax(s, parcels, h, rec, bbl, hv.value * (0.8 + (i % 5) * 0.1)));
        if (reveal.length < 40 && i % 3 === 0) reveal.push([h, rec, bbl, hv.view, hv.value * (0.7 + (i % 7) * 0.1)]);
      }
    });
    for (const [b, x] of Object.entries(s.streetLoans ?? {})) nums.push(E.streetPrepayPenalty(x, s.month, s.econ), E.streetPrepayPenalty(x, s.month + 30, s.econ), b.length);
    const cls = (s.listings ?? []).map((l) => E.resolveRec(parcels, s, l.bbl)?.class ?? "land");
    for (const k of ["office", "retail", "industrial", "multifamily", "land"]) nums.push(E.tapeHazard(s.comps ?? [], cls, k, s.month), E.tapeHazard(s.comps ?? [], [], k, s.month));
    for (const [h, , bbl, view, px] of reveal) {
      const r = E.revealPremium(s, h, bbl, view, px);
      if (!r) { nums.push(-6); continue; }
      nums.push(r.pp, r.px, r.overpaid ? 1 : 0, r.kx ?? -1);
    }
    return [nums, words];
  },
  holderLifeAll: (s) => {
    const nums = [], words = [];
    const person = (x) => { nums.push(x.bornM, x.diedM); words.push(x.role, x.sex); };
    E.register(s, parcels).forEach((h, i) => {
      const L = E.livesOf(s, h);
      nums.push(L.gen, L.anchorM, L.principals.length, L.heirs.length, L.collateral ? 1 : 0, L.basis.m);
      words.push(L.form, L.basis.how);
      for (const x of L.principals) person(x);
      for (const x of L.heirs) person(x);
      if (L.estate) nums.push(L.estate.diedM, L.estate.lettersM, L.estate.taxDueM, L.estate.distM); else nums.push(-1);
      const hm = E.holderMind(s, h);
      words.push(hm.capital, hm.plans.join(","), hm.tax);
      nums.push(hm.premiumPp, hm.ltvTarget, hm.ltvMax);
      for (const b of [bbls[(i * 7) % bbls.length], bbls[(i * 13 + 5) % bbls.length]]) nums.push(E.holderBasisMonth(s, h, b));
      nums.push(E.lockInShare(s, h, 0.06) ?? -1, E.selfManaged(s, h) ? 1 : 0, E.managesUntilM(s, h) ?? -1, E.selfManagementPV(s, h, 1e5, 0.07), E.divorceMOf(s, h, L) ?? -1);
      const m = s.month;
      const mat = [{ balance: 1e6, value: 1.2e6, maturityM: m + 3, ...(i % 2 === 1 ? { gap: 5e4 } : {}) }, { balance: 2e6, value: 1e6, maturityM: m + 30 }];
      nums.push(E.datedNeeds(s, h, 12), E.datedNeeds(s, h, 36, mat), E.estateDeathM(s, h) ?? -1);
      if (process.env.RS_STAT) {
        const t = (globalThis.__hlStat ??= {});
        t[L.form] = (t[L.form] ?? 0) + 1;
        if (E.divorceMOf(s, h, L) !== null) t.divorce = (t.divorce ?? 0) + 1;
        if (E.managesUntilM(s, h) !== null) t.manages = (t.manages ?? 0) + 1;
        if (E.estateDeathM(s, h) !== undefined) t.estateClock = (t.estateClock ?? 0) + 1;
        if (s.holderLife?.[h.id]) t.state = (t.state ?? 0) + 1;
      }
    });
    nums.push(E.inheritedShare());
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__hlStat));
    return [nums, words];
  },
  // not a step: each living firm's ticket (rivals.ts ticketOf, minEquity, positionOf's deployable), its team's
  // room this month (dealRoom, alone and off inHandCounts) and its year (yearLeft); then on each of your deeds
  // and every 9th listing, the month it would close (closesAt) and every firm's room for it
  ticketAll: (s) => {
    const nums = [];
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    const all = E.inHandCounts(s);
    for (const r of live) {
      nums.push(E.ticketOf(s, parcels, r), E.minEquity(s, parcels, r), E.positionOf(s, parcels, r).deployable, E.dealRoom(s, r), E.dealRoom(s, r, undefined, all));
      const y = E.yearLeft(s, r);
      if (y) nums.push(y.left, y.N); else nums.push(-1);
      if (process.env.RS_STAT) {
        const t = (globalThis.__tkStat ??= {});
        const k = r.builderProf ? "builder" : r.runOffM !== undefined ? "runoff" : E.dealRoom(s, r) > 0 ? "room" : "full";
        t[k] = (t[k] ?? 0) + 1;
        if (E.minEquity(s, parcels, r) > 0) t.ticket = (t.ticket ?? 0) + 1;
        if (r.deals) t.log = (t.log ?? 0) + 1;
      }
    }
    const visit = Object.keys(s.holdings ?? {}).concat((s.listings ?? []).filter((_, i) => i % 9 === 4).map((l) => l.bbl));
    for (const b of visit) {
      nums.push(E.closesAt(s, b));
      const by = E.inHandCounts(s, b);
      for (const r of live) nums.push(E.dealRoom(s, r, b), E.dealRoom(s, r, b, by));
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__tkStat));
    return nums;
  },
  limitAll: (s) => {
    const nums = [], words = [];
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    for (const r of live) nums.push(E.equityRoom(s, parcels, r), E.contractedEquity(s, parcels, r), E.reserveOf(s, parcels, r));
    if (process.env.RS_STAT) {
      const t = (globalThis.__lmStat ??= {});
      for (const r of live) if (E.contractedEquity(s, parcels, r) > 0) t.held = (t.held ?? 0) + 1;
      for (const h of Object.values(s.holdings ?? {})) { const y = Math.floor(s.month / 12); const k = h.yrApprY === y ? "appraised" : "atCost"; t[k] = (t[k] ?? 0) + 1; }
      if (s.portfolioSale?.bids?.some((b) => s.month <= b.expiresM)) t.book = (t.book ?? 0) + 1;
    }
    const visit = Object.keys(s.holdings ?? {}).concat((s.listings ?? []).map((l) => l.bbl), bbls.filter((_, bi) => bi % 23 === 7));
    let j = 0;
    for (const b of visit) {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) continue;
      const isLand = rec.class === "land" || !(rec.bldgArea > 0);
      const px = 1e6 + rec.bldgArea * 150, way = j++ % 2;
      const v = isLand ? null : way ? E.dealView(s, rec, b, px * 0.5, "worn", 0.4) : E.dealView(s, rec, b, px);
      if (!isLand && !v) continue;
      live.forEach((r, i) => {
        const o = (i + j) % 3 === 0 ? { owner: true } : {};
        nums.push(E.equityRoom(s, parcels, r, b));
        const L = E.firmLimit(s, parcels, r, rec, v, o);
        if (!L) { nums.push(-1); return; }
        words.push(L.plan.plan);
        nums.push(L.max, L.uw.V, L.uw.r, L.uw.rE, L.uw.rd, L.uw.w, L.uw.g);
        if (process.env.RS_STAT) { const t = (globalThis.__lmStat ??= {}); t[L.plan.plan] = (t[L.plan.plan] ?? 0) + 1; if (L.plan.inputs.build > 0) t.builds = (t.builds ?? 0) + 1; }
      });
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__lmStat ?? {}));
    return [nums, words];
  },
  // each living firm's money block (rivals.ts rivalMoneyMonth: its mark to its rows amortised), in the loop's order
  rivalMoney: (s) => { for (const r of s.rivals ?? []) if (r.failedM === undefined) E.rivalMoneyMonth(s, parcels, r); },
  // ...and its office and tax (rivalOfficeMonth): the overhead, an empty office wound up, January's tax
  rivalOffice: (s) => {
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      const m = E.rivalMoneyMonth(s, parcels, r);
      const c0 = r.career?.length ?? 0, f0 = s.founderBids?.length ?? 0, t0 = r.taxPaid ?? 0;
      const live = E.rivalOfficeMonth(s, r, m.aum, m.noiYr, m.interest, m.onDeposit);
      if (process.env.RS_STAT) {
        const t = (globalThis.__ofStat ??= {}); const n = (k, c = 1) => (t[k] = (t[k] ?? 0) + c);
        if (!live) n("wound"); if ((s.founderBids?.length ?? 0) > f0) n("leavers", s.founderBids.length - f0);
        if (live && (r.career?.length ?? 0) > c0) n("high"); if ((r.taxPaid ?? 0) > t0) n("taxed");
      }
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__ofStat ?? {}));
  },
  closeRecordMonth: (s) => { for (const r of s.rivals ?? []) if (r.failedM === undefined) E.closeRecordMonth(s, r); },
  // deeds changing hands (rivals.ts transferDeed: a sale at a price, a transfer with no price, a deal at no price;
  // firmSells to an outsider; streetLoans.ts ownerSells, a register deed's closing); what each sale netted
  // rivals.ts claimJob on sites and schemes ARGS.claimJobAll picked, each job put on the city's list first (dev.ts developerLook)
  claimJobAll: (s, args) => args.map((a) => {
    (s.cityJobs ??= []).push({ bbl: a.bbl, use: a.use, sf: a.sf, floors: a.floors, startM: s.month, deliverM: a.deliverM, mix: a.plan.mix });
    const r = s.rivals.find((f) => f.id === a.firm);
    if (!r) return [null, false];
    const held = { pool: false };
    const owner = s.streetDeedHolder?.[a.bbl] !== undefined;
    const why = process.env.RS_COVER ? (E.dealRoom(s, r, a.bbl) <= 0 ? "no room" : !E.boxBuilds(s, r, a.use) ? "box" : `dep ${(E.positionOf(s, parcels, r).deployable / 1e6).toFixed(0)}M eq ${(a.plan.costTotal / 1e6).toFixed(0)}M`) : "";
    const got = E.claimJob(s, parcels, a.bbl, a.use, a.sf, a.floors, a.deliverM, a.near, a.plan, r, held, a.deposit);
    // RS_COVER=1: the branches reached (claimed or not, the pool, a site from its owner, the bank lending toward the site)
    if (process.env.RS_COVER) {
      const job = s.cityJobs.find((j) => j.bbl === a.bbl);
      const k = `claimJobAll: ${got ? "claimed" : held.pool ? "held by the pool" : `not carried ${why}`}${owner ? ", from its owner" : ", firm or tape"}${got && job?.debt > 0 ? ", bank lent toward the site" : ""}${got && job?.lender === undefined ? ", no bank" : ""}`;
      cover[k] = (cover[k] ?? 0) + 1;
    }
    return [got?.id ?? null, held.pool];
  }),
  // devTeam.ts sizeDevTeam on every living firm, with the parcel table on every other one (tickDevTeams, jobDelivered)
  // and without it otherwise (firmSells)
  sizeDevTeamAll: (s) => s.rivals.forEach((r, i) => { if (r.failedM === undefined) E.sizeDevTeam(s, i % 2 === 0 ? parcels : null, r); }),
  // rivals.ts tickRivalAssembly on the city's adjacency, as sim.ts runs it  // rivals.ts tickRivalAssembly on the city's adjacency, as sim.ts runs it
  tickRivalAssembly: (s) => E.tickRivalAssembly(s, parcels, adjacency),
  // rivals.ts windDown for each living firm whose clock runs  // rivals.ts windDown for each living firm whose clock runs (a closed-end vehicle, or one called home or selling for its
  // heirs), each first given a package on the market (empty) so the one-package route declines, as it does for a firm
  // with one up
  // rivals.ts tickRivals: the firms' month (sim.ts sets the rivals' lot adjacency first, setRivalAdjacency)
  tickRivals: (s) => {
    E.setRivalAdjacency(adjacency);
    const n0 = (s.rivals ?? []).length, li0 = new Set(s.listings.map((l) => l.bbl)), q0 = new Set(Object.keys(s.negs ?? {}));
    const live0 = (s.rivals ?? []).filter((r) => r.failedM === undefined).length, deeds0 = (s.rivals ?? []).reduce((a, r) => a + r.bbls.length, 0);
    const own0 = new Map((s.rivals ?? []).flatMap((r) => r.bbls.map((b) => [b, r.id])));
    E.tickRivals(s, parcels);
    // RS_COVER=1: firms born and failed, deeds listed (by reason), quiet talks opened, deeds that changed hands
    if (process.env.RS_COVER) {
      const add = (k, n = 1) => { if (n > 0) cover[`tickRivals: ${k}`] = (cover[`tickRivals: ${k}`] ?? 0) + n; };
      add("firm born", (s.rivals ?? []).length - n0);
      add("firm failed", live0 - (s.rivals ?? []).filter((r) => r.failedM === undefined).length);
      for (const l of s.listings) if (!li0.has(l.bbl)) add(`listed (${l.reason ?? "no reason"})`);
      for (const n of Object.values(s.negs ?? {})) if (!q0.has(n.id)) add(`talk opened (${n.via})`);
      add("deeds on firms' books, net change", Math.abs((s.rivals ?? []).reduce((a, r) => a + r.bbls.length, 0) - deeds0));
      for (const r of s.rivals ?? []) for (const b of r.bbls) { const was = own0.get(b); if (was !== undefined && was !== r.id) add("deed changed hands between firms"); }
      for (const r of s.rivals ?? []) if (r.failedM === s.month) add(`firm ended (${r.endReason ?? "?"})`);
    }
  },
  // firmDeals.ts tickOffTape: the firm deals off the tape (approaches, quiet talks, the desks' calls, the owners' answers, the closings)
  // (on the state as save.ts loads it: migrateNegs, an owner's open-ended clock is Infinity, not null)
  tickOffTape: (s) => {
    E.migrateNegs(s);
    const before = new Map(Object.values(s.negs ?? {}).map((n) => [n.id, `${n.via} ${n.state}`]));
    const listed = s.listings.length, news = s.news.length;
    E.tickOffTape(s, parcels, adjacency);
    // RS_COVER=1: the talks opened, moved and ended, by route and how; listings a quiet talk fell to; news
    if (process.env.RS_COVER) {
      const add = (k) => { cover[`tickOffTape: ${k}`] = (cover[`tickOffTape: ${k}`] ?? 0) + 1; };
      for (const n of Object.values(s.negs ?? {})) { const b = before.get(n.id); add(b ? `${b} -> ${n.via} ${n.state}` : `opened ${n.via}`); }
      for (const [id, b] of before) if (!s.negs?.[id]) add(`${b} -> let go`);
      if (s.listings.length > listed) add("listed");
      if (s.news.length > news) add("news");
    }
  },
  // offmarket.ts deskCalls (the month's calls off the tape), then actions.ts ownerAnswersCall on each, on the "calls" stream
  deskCallsAll: (s) => E.deskCalls(s, parcels, adjacency).map((c) => {
    const a = E.ownerAnswersCall(s, parcels, adjacency, c.rec, c.held, c.r, "calls");
    if (process.env.RS_COVER) { const k = `deskCallsAll: ${a.refused ? "no floor" : a.quotes ? "quotes" : "no number"}`; cover[k] = (cover[k] ?? 0) + 1; }
    return [c.r.id, c.rec.bbl, c.held.id, c.max, c.keep ?? 0, a.refused ? null : [a.reserve, a.quotes, a.ask ?? null, a.value, a.unadvised]];
  }),
  windDownAll: (s) => {
    // (four deeds due at once go as one package where the firms can fund it, portfoliosale.ts listWindDownPackage;
    // the PREP gives a firm a package already on the market, which keeps it to one at a time)
    const out = [];
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined || r.stressMs) continue;
      if (E.mindOf(s, r).horizon.kind !== "closed_end" && r.homeBy === undefined && r.sellByM === undefined) continue;
      out.push([...E.windDown(s, parcels, r)]);
    }
    return out;
  },
  // not a step: plans.ts firmLimit with no view of the deal (planValues reads it at its market appraisal) on built deeds
  // not the player's, for every third living firm
  planNoViewAll: (s) => {
    const visit = [...new Set([...s.listings.map((l) => l.bbl), ...s.rivals.flatMap((r) => r.bbls).filter((_, i) => i % 4 === 1)])].filter((b) => !s.holdings[b]);
    const out = [];
    let n = 0;
    for (const b of visit) {
      if (n >= 10) break;
      const rec = E.resolveRec(parcels, s, b);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      n++;
      s.rivals.forEach((r, k) => {
        if (r.failedM !== undefined || k % 3 !== 0) return;
        const l = E.firmLimit(s, parcels, r, rec);
        out.push(l ? [l.max, l.plan.plan] : [null, null]);
      });
    }
    return out;
  },
  // rivals.ts rivalBuys with nobody preferred, on the city's jobs (a frame's buyer, frameBid), single-use frames not the
  // player's, at three prices
  frameBuysAll: (s) => {
    const jobs = (s.cityJobs ?? []).filter((j) => j.use !== "mixed").map((j) => [j.bbl, j.spent ?? 0]).slice(0, 10);
    const out = [];
    jobs.forEach(([b, spent], k) => {
      if (s.holdings[b]) return;
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) return;
      const got = E.rivalBuys(s, parcels, rec, Math.max(1e5, spent * [0.3, 0.6, 1][k % 3]));
      out.push(got?.id ?? null);
    });
    return out;
  },
  // rivals.ts rivalBuys on a spread of deeds not the player's  // rivals.ts rivalBuys on a spread of deeds not the player's, at three prices, a living firm preferred in turn (or, on
  // a deed with no job, nobody)
  rivalBuysAll: (s) => {
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    if (!live.length) return [];
    const keys = Object.keys(parcels);
    const visit = [...new Set([...s.listings.map((l) => l.bbl), ...s.rivals.flatMap((r) => r.bbls).filter((_, i) => i % 5 === 0),
      ...Object.keys(s.streetDeedHolder ?? {}).slice(0, 6), ...keys.filter((_, i) => i % 211 === 7)])].filter((b) => !s.holdings[b]).slice(0, 14);
    return visit.map((b, j) => {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) return "-";
      const li = s.listings.find((l) => l.bbl === b);
      const price = (li ? li.ask : 1e6 + rec.bldgArea * 150 + rec.lotArea * 40) * [1, 0.7, 1.2][j % 3];
      const noPrefer = j % 7 === 3 && !(s.cityJobs ?? []).some((x) => x.bbl === b);
      const prefer = noPrefer ? undefined : live[(j * 3) % live.length];
      const got = E.rivalBuys(s, parcels, rec, price, prefer, j % 2 ? "Some Estate" : undefined, j % 4 === 1, j % 6 === 5 ? "x:receiver" : undefined, j % 5 === 4);
      // RS_COVER=1: who bought, and how
      if (process.env.RS_COVER) { const k = `rivalBuysAll: ${got ? "bought" : "no sale"}${prefer ? "" : " (nobody preferred)"}${got && s.cityLoans?.[b]?.obligorId === got.id ? ", with a loan" : ""}`; cover[k] = (cover[k] ?? 0) + 1; }
      return got?.id ?? null;
    });
  },
  // comps.ts recordComp on a spread of deeds not the player's (buildings and lots, several prices, grades, plans and
  // terms), each with acquire.ts sellerKeyOf before and noteConcession after
  recordCompAll: (s) => {
    const keys = Object.keys(parcels);
    const visit = [...new Set([...keys.filter((k) => parcels[k].class === "land").slice(0, 4), ...s.listings.map((l) => l.bbl), ...s.rivals.flatMap((r) => r.bbls).slice(0, 10), ...keys.filter((_, i) => i % 131 === 5)])]
      .filter((b) => !s.holdings[b]).slice(0, 16);
    const out = [];
    visit.forEach((b, j) => {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) return;
      const li = s.listings.find((l) => l.bbl === b);
      const base = li ? li.ask : 1e6 + rec.bldgArea * 150 + rec.lotArea * 50;
      const price = base * [1, 0.6, 1.4, 0.9][j % 4];
      out.push(E.sellerKeyOf(s, parcels, b));
      const n0 = [s.capTape?.length ?? 0, s.landTape?.length ?? 0, s.capTape?.at(-1), s.landTape?.at(-1)];
      E.recordComp(s, parcels, rec, price, `buyer${j}`, `seller${j}`, j % 3 === 1, [undefined, "worn", "good", "standard"][j % 4], j % 5 === 2,
        [undefined, "hold", "build", "lease_up_sell", "reposition"][j % 5]);
      // RS_COVER=1: the tapes the sale printed on
      if (process.env.RS_COVER) {
        const k = `recordCompAll: ${rec.class === "land" || !(rec.bldgArea > 0) ? "lot" : "building"}${s.capTape?.at(-1) !== n0[2] ? ", cap print" : ""}${s.landTape?.at(-1) !== n0[3] ? ", land print" : ""}`;
        cover[k] = (cover[k] ?? 0) + 1;
      }
      E.noteConcession(s, `firm:x${j % 3}`, base, price);
    });
    return out;
  },
  // not a step: every firm's position (rivals.ts positionOf), every third one read with no parcel table
  positionAll: (s) => s.rivals.map((r, k) => {
    const x = E.positionOf(s, k % 3 === 0 ? null : parcels, r);
    const t = x.team, st = x.staff;
    // RS_COVER=1: the deadlines the positions carried
    if (process.env.RS_COVER) for (const d of x.deadlines) { const c = `positionAll: ${d.kind}${d.gap !== undefined ? " with a gap" : ""}`; cover[c] = (cover[c] ?? 0) + 1; }
    return [x.cash, x.line, x.committed, x.uncalled, x.debt, x.maturing.n, x.maturing.balance, x.maturing.firstM ?? null,
      x.teamRoom, x.topDistrict?.key ?? null, x.topDistrict?.share ?? null, Object.entries(x.book),
      x.clock ? [x.clock.investLeftM, x.clock.lifeLeftM] : null, x.noi12, x.uses12, x.reserve, x.deployable, x.lev, x.ltvTarget, x.ltvMax,
      x.deadlines.map((d) => [d.kind, d.bbl ?? null, d.hardM, d.exec, d.slack, d.n ?? null, d.gap ?? null]),
      [t.holdY, t.equityYr, t.dealEquity, t.sellsYr, t.planned, t.acq, t.N, t.slots, t.L, t.am],
      [st.acq, st.N, st.slots, st.L]];
  }),
  // not a step: whether each living firm could close on a grid of deeds and prices (rivals.ts rivalCanClose, hasPlanAt, rivalsWhoCanClose)
  canCloseAll: (s) => {
    const out = [];
    const keys = Object.keys(parcels);
    const visit = [...new Set([...s.listings.map((l) => l.bbl), ...Object.keys(s.holdings), ...keys.filter((_, bi) => bi % 97 === 11)])];
    let j = 0;
    for (const b of visit.slice(0, 10)) {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) continue;
      const li = s.listings.find((l) => l.bbl === b);
      const price = (li ? li.ask : 1e6 + rec.bldgArea * 150) * [1, 0.5, 2][j % 3];
      s.rivals.forEach((r, i) => {
        if (r.failedM !== undefined) return;
        const can = E.rivalCanClose(s, parcels, r, rec, price, false, (i + j) % 5 === 0);
        const plan = (i + j) % 4 === 1 ? (E.hasPlanAt(s, parcels, r, rec, price) ? 1 : 0) : -1;
        out.push([can ? 1 : 0, plan]);
      });
      out.push(E.rivalsWhoCanClose(s, parcels, rec, price).map((r) => r.id));
      j++;
    }
    return out;
  },
  deedTransfers: (s) => {
    const out = [];
    const live = (s.rivals ?? []).filter((r) => r.failedM === undefined);
    live.forEach((to, k) => {
      if (k % 4 !== 1) return;
      const from = live.find((r, j) => j > k && r.bbls.length);
      if (!from) return;
      const bbl = from.bbls[k % from.bbls.length];
      const rec = E.resolveRec(parcels, s, bbl);
      const mode = (k >> 2) % 3;
      const price = mode === 0 ? Math.round((rec ? E.conveyedValue(s, rec, bbl) : 1e6) * 0.97) : 0;
      E.transferDeed(s, bbl, to, price, mode !== 1, rec);
    });
    live.forEach((r, k) => {
      if (k % 5 !== 3 || !r.bbls.length) return;
      const b = r.bbls[0];
      out.push(E.firmSells(s, r, b, 2e6 + k * 1e5, "x:market", E.resolveRec(parcels, s, b)));
    });
    Object.keys(s.streetDeedHolder ?? {}).forEach((b, i) => { if (i % 41 === 7) out.push(E.ownerSells(s, parcels, b, 1e6 + i * 1e3, "rival:x")); });
    return out;
  },
  // the street's read of a scheme (rivals.ts streetRead): the best hurdle among the firms that would and could build
  // it, and who, on 40 plans by use, financed and not, with and without the outlook, with the market's stretch read
  // here (dev.ts equityStretch, which keeps the usual construction leverage on the economy) or handed in
  streetReadAll: (s) => {
    const out = [];
    const uses = ["office", "multifamily", "retail", "industrial", "mixed"];
    for (let i = 0; i < 40; i++) {
      const plan = { yieldOnCost: 5 + (i % 7) * 0.6, exitCap: 4.5 + (i % 5) * 0.5, months: 18 + (i % 4) * 8, sf: 5e4 * (1 + (i % 3)), taxLoadPct: 1 + (i % 3) * 0.4,
        ...(i % 2 ? { upkeep: { leaseShare: 0.02 * (i % 4), load: 0.003 * (i % 3), locG: 0.004 * ((i % 5) - 2) } } : {}) };
      const r = E.streetRead(s, parcels, plan, uses[i % 5], i % 3 !== 2, i % 4 !== 3, i % 6 === 5 ? 1.3 : undefined);
      out.push(r.h, r.who);
    }
    return out;
  },
  // a living firm's asset management (rivals.ts tickAssetManagement): occupancy, reach, exclusives on space that has
  // sat, the largest tenant lost, the capital plan and the wear, finished repositionings, grades; then what it noted
  // for its money month (rivalLedger.ts takeRivalOpex)
  assetManagement: (s) => {
    const st = (globalThis.__amStat ??= {}), n = (k) => (st[k] = (st[k] ?? 0) + 1);
    const out = [];
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      E.takeRivalOpex(s, r);
      const w0 = Object.keys(r.works ?? {}).length, t0 = s.tenantMoves?.length ?? 0;
      E.tickAssetManagement(s, parcels, r);
      const o = E.takeRivalOpex(s, r);
      out.push(o);
      if (process.env.RS_STAT) { if (o.capex > 0) n("capex"); if (Object.keys(r.works ?? {}).length < w0) n("works done"); if ((s.tenantMoves?.length ?? 0) > t0) n("walk"); }
    }
    if (process.env.RS_STAT) { st.brokers = Object.values(s.econ.streetRolls ?? {}).filter((x) => x.broker).length; console.log(JSON.stringify(st)); }
    return out;
  },
  // a failed firm's month (rivals.ts deadFirmMonth): its record closed, the epilogue, the estate paid out, the
  // receiver's releases
  deadFirms: (s) => {
    const st = (globalThis.__dfStat ??= {}), n = (k) => (st[k] = (st[k] ?? 0) + 1);
    for (const r of s.rivals ?? []) {
      if (r.failedM === undefined) continue;
      const l0 = s.listings.length, c0 = r.cash;
      E.deadFirmMonth(s, parcels, r);
      if (process.env.RS_STAT) { n("dead"); if (s.listings.length > l0) n("released"); if (r.cash < c0) n("estate paid"); }
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(st));
  },
  // ...and a firm in arrears at the end of its month (rivals.ts rivalStressMonth), after its money, office, balloons and
  // payout: the line drawn, payments marked, the arrears clock, a call, a sale to raise cash or a short sale, the keys
  // handed back, the failure charged to its creditors, an empty book wound up
  rivalStress: (s) => {
    const st = (globalThis.__stStat ??= {}), n = (k) => (st[k] = (st[k] ?? 0) + 1);
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      const m = E.rivalMoneyMonth(s, parcels, r);
      if (!E.rivalOfficeMonth(s, r, m.aum, m.noiYr, m.interest, m.onDeposit)) continue;
      E.tickMaturities(s, parcels, r, m.aum, m.noiYr, m.landV);
      E.pruneExtensions(r);
      E.rivalPayoutMonth(s, parcels, r, m.aum);
      const b0 = r.bbls.length, l0 = s.listings.length, s0 = r.stressMs ?? 0;
      E.rivalStressMonth(s, parcels, r, m);
      if (process.env.RS_STAT) {
        if (r.failedM !== undefined) n(r.endReason); else if ((r.stressMs ?? 0) > s0) n("behind"); else if (s0 > 0) n("caught up");
        if (r.bbls.length < b0) n("handed back"); if (s.listings.length > l0) n("listed");
      }
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(st));
  },
  // ...and its payout after the balloons (rivals.ts rivalPayoutMonth, with pruneExtensions before it as tickRivals
  // runs them): an empty book settled, the LPs' review, the surplus paid down and distributed; each firm's leverage
  rivalPayout: (s) => {
    const out = [];
    const st = (globalThis.__poStat ??= {}), n = (k) => (st[k] = (st[k] ?? 0) + 1);
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      const m = E.rivalMoneyMonth(s, parcels, r);
      if (!E.rivalOfficeMonth(s, r, m.aum, m.noiYr, m.interest, m.onDeposit)) continue;
      E.tickMaturities(s, parcels, r, m.aum, m.noiYr, m.landV);
      E.pruneExtensions(r);
      const d0 = r.distributed ?? 0, e0 = r.fundEndM, c0 = r.cash, s0 = r.debt;
      out.push(E.rivalPayoutMonth(s, parcels, r, m.aum));
      if (process.env.RS_STAT) { if ((r.distributed ?? 0) > d0) n("paid out"); if (r.fundEndM !== e0) n("LPs ended"); if (r.debt < s0 && r.cash < c0) n("paid down"); }
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(st));
    return out;
  },
  // ...and the balloons that land (rivals.ts tickMaturities), after its money and office as tickRivals runs them:
  // renewed (and cash taken out), paid from cash or the line, extended, called from partners, sold, short-sold, handed back
  tickMaturities: (s) => {
    const st = (globalThis.__tmStat ??= {}), n = (k) => (st[k] = (st[k] ?? 0) + 1);
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      const m = E.rivalMoneyMonth(s, parcels, r);
      if (!E.rivalOfficeMonth(s, r, m.aum, m.noiYr, m.interest, m.onDeposit)) continue;
      const l0 = s.listings.length, b0 = r.bbls.length, e0 = JSON.stringify(r.extendedTo ?? {}), c0 = r.cash;
      E.tickMaturities(s, parcels, r, m.aum, m.noiYr, m.landV);
      if (process.env.RS_STAT) {
        if (r.bbls.length < b0) n("handed back"); else if (s.listings.length > l0) n(s.listings[s.listings.length - 1].reason === "deleverage" ? "short sale" : "listed");
        else if (JSON.stringify(r.extendedTo ?? {}) !== e0) n("extended or renewed"); if (r.cash > c0 + 1e5) n("cash out or call");
      }
    }
    if (process.env.RS_STAT) console.log(JSON.stringify(st));
  },
  // not a step: the desks' price law (pricing.ts, lenders.ts deskPricing / deskPxOf), the sponsor's record and the line's coupon
  pricesAll: (s) => {
    const st = E.sponsorStanding(s);
    const v = [E.shortIndexOf(s.econ), E.locRate(s), st.mark, st.spreadAdd, st.advanceCut, st.institutional ? 1 : 0];
    const row = (px) => {
      v.push(px.fund, px.dFund, px.opex);
      for (const c of ["income", "construction", "land", "junior"]) v.push(px.el[c], px.dEl[c], px.cap[c], E.liveSpread(px, c), E.costFloor(px, c), E.economicCost(px, c), E.liveSpread(px, c, 0.9));
    };
    for (const l of s.lenders ?? []) row(E.deskPricing(s, l));
    for (const n of [...E.lenderNames(), "Nobody Bank"]) row(E.deskPxOf(s, n));
    return v;
  },
  // not a step: every building's rent, occupancy and score by use (value.ts)
  rentAll: (s) => Object.keys(parcels).map((b) => E.resolveRec(parcels, s, b)).filter((r) => r).map((r) => {
    const v = [];
    for (const u of ["office", "retail", "multifamily", "industrial"]) {
      v.push(E.useOccupancy(r, s.econ, u), E.useOccupancy(r, s.econ, u, true), E.useRentPsfYr(r, s.econ, "standard", u), E.useRentPsfYr(r, s.econ, "worn", u, 0.55), E.overallScore(r, s.econ, u));
    }
    v.push(E.overallScore(r, s.econ), E.locationRentMult(r, s.econ));
    return v;
  }),
};
// every lot's best scheme and every use's, at today's rents (value.ts residualSchemeLive), less its upkeep
ALL.residualAll = (s) => {
  const nums = [], words = [];
  const work = (w) => nums.push(w.stabNoi, w.exitYieldPct, w.taxPct, w.forgone, w.carry, w.queue, w.months);
  for (const b of Object.keys(parcels)) {
    const rec = E.resolveRec(parcels, s, b);
    if (!rec) continue;
    const x = E.residualSchemeLive(rec, s.econ, 1);
    if (!x) { nums.push(-1); continue; }
    nums.push(x.psf, x.valuePsf, x.costPsf, x.usable, x.floors, x.coverage);
    work(x.work);
    const up = x.work.upkeep;
    nums.push(up.leaseShare, up.load, up.locG, up.cx);
    words.push(x.use, x.product ?? "");
    nums.push(x.all.length);
    for (const row of x.all) {
      words.push(row.use);
      nums.push(row.psf);
      if (!row.scheme) nums.push(-1);
      else { const c = row.scheme; nums.push(c.costPsf, c.usable, c.floors, c.coverage); work(c.work); words.push(c.product ?? ""); }
    }
    if (process.env.RS_STAT) { const t = (globalThis.__rsStat ??= {}); const n = (k) => (t[k] = (t[k] ?? 0) + 1);
      n("schemes"); n(x.use); if (x.product) n("product"); if (x.all.some((r) => r.scheme?.product)) n("rowProduct"); if (x.all.some((r) => !r.scheme)) n("rowNone"); }
  }
  if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__rsStat ?? {}));
  return [nums, words];
};
// who holds every deed, and the register (owners.ts holderOf, register)
ALL.holdersAll = (s) => [Object.keys(parcels).map((b) => E.holderOf(s, parcels, b)), E.register(s, parcels)];
// the buyers' underwriting of every building the street reads off the market (propmarket.ts dealView), five ways
ALL.dealViewAll = (s) => {
  const out = [], bands = E.COND_BANDS.map(([g]) => g);
  for (const b of Object.keys(parcels)) {
    const r = E.resolveRec(parcels, s, b);
    if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
    const px = 1e6 + r.bldgArea * 150;
    const vs = [[px], [px * 0.5, "worn", 0.4], [px, undefined, undefined, true], [px, undefined, undefined, false, true], [px, undefined, undefined, false, false, undefined, true],
      [px, undefined, undefined, false, false, undefined, false, true]];
    for (const [pr, c, q, st = false, sb = false, own, nl = false, outside = false] of vs) {
      const v = outside ? E.asOutsider(() => E.dealView(s, r, b, pr, c, q, st, sb, own, nl)) : E.dealView(s, r, b, pr, c, q, st, sb, own, nl);
      if (!v) { out.push(-9); continue; }
      const u = (x) => (x === undefined ? -7 : x);
      out.push(bands.indexOf(v.cond), v.condIdx, v.noiPre, v.stabPre, v.tau, v.leaseCap, v.cx, v.catchUp, v.debtA,
        Number.isFinite(v.debtCap) ? v.debtCap : 1e300, v.rd, v.prod, v.land, v.locPrem, v.locG, v.occ, v.clearing, u(v.vacGap), u(v.toLetY), u(v.abate), u(v.fill), u(v.ordRent));
      if (!v.rdCurve) out.push(-1); else { out.push(v.rdCurve.length); for (const [l, x] of v.rdCurve) out.push(l, x); }
      if (!v.roll) out.push(-1); else { out.push(v.roll.flatGap, v.roll.flatK, v.roll.leases.length); for (const l of v.roll.leases) out.push(l.w, l.yrs); }
      if (process.env.RS_STAT) { const t = (globalThis.__dvStat ??= {}); const n = (k) => (t[k] = (t[k] ?? 0) + 1);
        n("views"); if (v.debtA > 0) n("loan"); if (!Number.isFinite(v.debtCap)) n("capInf"); if (v.rdCurve?.length > 2) n("curve"); if (v.catchUp > 0) n("catchUp");
        if (v.locPrem) n("locPrem"); if (v.prod) n("prod"); if (st && v.debtA > 0) n("stepsLoan"); if (v.rd > 9) n("rd>9"); if (v.roll) n("roll"); if (v.vacGap !== undefined) n("vacGap"); if (v.abate) n("abate"); if (v.roll?.flatGap) n("flatGap"); if (s.holdings?.[b]) n("own"); }
    }
  }
  if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__dvStat));
  return out;
};
// what each of five bidders would pay for every building the street reads (propmarket.ts valueTo); a rent signal for odd bidders
ALL.valueToAll = (s) => {
  const out = [], e = s.econ;
  const bidders = [[0, 1, 0.65, 3, 0, false], [0.6, 1.3, 0.75, 2.5, 0.3, true], [-0.5, 0.8, 0.5, 4, 0.1, false], [1, 2, 1, 1, 0, true], [-1, 0.25, 0, 6, 0.5, false]]
    .map(([lean, lease, ltvCap, eqPrem, fileSpread, builds], i) => ({ id: `b${i}`, lean, lease, ltvCap, eqPrem, fileSpread, builds }));
  const sig = Object.fromEntries(E.BUILT_CLASSES.map((k, i) => [k, { g: 0.01 * (i - 1.5), dev: 0.1 * i - 0.15 }]));
  for (const b of Object.keys(parcels)) {
    const r = E.resolveRec(parcels, s, b);
    if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
    const px = 1e6 + r.bldgArea * 150;
    for (const st of [false, true]) {
      const v = E.dealView(s, r, b, px, undefined, undefined, st);
      if (!v) { out.push(-9); continue; }
      bidders.forEach((bd, j) => { const u = E.valueTo(e, v, bd, j % 2 === 1 ? sig : undefined); out.push(u.V, u.r, u.rE, u.rd, u.w, u.g); });
    }
  }
  return out;
};
// what every building's deed conveys, by grade and in distress (leasing.ts conveyedValue), and the player's deeds appraised (value.ts holdingValue)
ALL.appraiseAll = (s) => {
  const out = [];
  for (const b of Object.keys(parcels)) {
    const r = E.resolveRec(parcels, s, b);
    if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
    for (const [d, g] of [[false], [true], [false, "good"], [false, "standard"], [false, "worn"], [false, "obsolete"]]) out.push(E.conveyedValue(s, r, b, d, g));
  }
  for (const [b, h] of Object.entries(s.holdings ?? {})) {
    const r = E.resolveRec(parcels, s, b);
    if (!r) continue;
    out.push(E.holdingValue(r, s.econ, h, s.month), E.holdingValue(r, s.econ, h));
  }
  return out;
};
// every firm's book as it marks it (rivals.ts markRival), each deed's mark held and fresh (markAsset), its grade and index
ALL.markAll = (s) => {
  const out = [], u = (x) => (x === undefined ? -7 : x), grades = ["worn", "standard", "good"];
  for (const r of s.rivals ?? []) {
    const bm = E.markRival(s, parcels, r);
    out.push(bm.aum, bm.noiYr, bm.cashYr, bm.landV, bm.ltv);
    for (const b of r.bbls) {
      const rec = E.resolveRec(parcels, s, b);
      if (!rec) { out.push(-9); continue; }
      for (const fresh of [false, true]) {
        const a = E.markAsset(s, r, rec, fresh); out.push(a.v, a.noi, u(a.cash), u(a.occ));
        if (process.env.RS_STAT) { const t = (globalThis.__mkStat ??= {}); const n = (k) => (t[k] = (t[k] ?? 0) + 1);
          n(a.occ === undefined ? (E.siteAtWork(s, b) ? "site" : "dirt") : a.cash !== undefined ? "roll" : "ratio");
          if (!fresh && r.marks?.[b]?.v === a.v) n("held"); if (r.cond?.[b]) n("own"); }
      }
      out.push(grades.indexOf(E.assetGrade(r, rec)), E.deedCondIdx(s, r, rec));
    }
  }
  if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__mkStat));
  return out;
};
// every firm as a bidder (propmarket.ts bidderOf), its deploy ramp and its record's spread
ALL.bidderAll = (s) => { if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__bdStat ?? {})); return (s.rivals ?? []).flatMap((r) => {
  const b = E.bidderOf(s, r, undefined);
  if (process.env.RS_STAT) { const t = (globalThis.__bdStat ??= {}); const n = (k) => (t[k] = (t[k] ?? 0) + 1);
    n("firms"); if (E.deployRamp(s, r) > 0) n("ramp"); if (b.fileSpread) n("spread"); if (!r.mind) n("founded"); if (!b.builds) n("noBuild"); }
  return [b.lean, b.lease, b.ltvCap, b.eqPrem, b.fileSpread, b.builds ? 1 : 0, E.deployRamp(s, r)];
}); };
// every firm's bills (rivals.ts billsOf), its debt service unrepriced (monthlyService), its line's coupon, its cash's yield
ALL.billsAll = (s) => { if (process.env.RS_STAT) console.log(JSON.stringify(globalThis.__blStat ?? {})); return (s.rivals ?? []).flatMap((r) => {
  const b = E.billsOf(s, parcels, r), svc = E.monthlyService(s, r, false);
  if (process.env.RS_STAT) { const t = (globalThis.__blStat ??= {}); const n = (k, c = 1) => (t[k] = (t[k] ?? 0) + c);
    n("firms"); n("gapRows", b.gapOf.size); n("gapPos", [...b.gapOf.values()].filter((g) => g > 0).length); if ((r.lineBal ?? 0) > 0) n("line"); if (b.taxable > 0) n("taxed");
    if (svc.amort > 0) n("amort"); if (E.devTeamCostMonthly(s, r.devTeam?.P ?? 0) > 0) n("team"); if (r.cash > 1e5) n("swept"); }
  return [b.noi12, b.uses12, b.reserve, b.taxable, b.incomeMo, b.gapOf.size, ...b.gapOf.values(),
    svc.interest, svc.amort, Object.keys(svc.byRow).length, E.lineRatePct(s, r), E.cashInterestMonthly(s, r.cash), E.devTeamCostMonthly(s, r.devTeam?.P ?? 0)];
}); };
// the team every firm's plan takes (rivals.ts teamOf), and the plan's parts
ALL.teamAll = (s) => (s.rivals ?? []).flatMap((r) => { const t = E.teamOf(s, r); return [t.holdY, t.equityYr, t.dealEquity, t.sellsYr, t.planned, t.acq, t.N, t.slots, t.L, t.am]; });
// every lot's land price and value (value.ts landPsfNow, landValue)
ALL.landAll = (s) => Object.keys(parcels).map((b) => E.resolveRec(parcels, s, b)).filter((r) => r).flatMap((r) => [E.landPsfNow(r, s.econ), E.landValue(r, s.econ)]);
// every building's cap, income and value (value.ts assetValue and its parts)
ALL.valueAll = (s) => Object.keys(parcels).map((b) => E.resolveRec(parcels, s, b)).filter((r) => r).flatMap((r) => {
  const e = s.econ, built = r.class !== "land" && !!r.bldgArea;
  return [
    ...(built ? [E.capRateFor(r, e, "standard"), E.capRateFor(r, e, "worn", 0.55), E.noiYr(r, e, "standard", false), E.noiYr(r, e, "good", true, 0.8),
      E.incomeValueAsIs(r, e, "standard"), E.occupancy(r, e), E.taxBorneShare(r)] : []),
    E.assetValue(r, e, "standard"), E.assetValue(r, e, "worn", 0.55),
  ];
});
// the corporate month (appended last, so the steps before keep their shards and PREP draws)
// acquire.ts tickTalks, on the state as save.ts loads it (migrateNegs: an owner's open-ended clock is Infinity, not null)
ALL.tickTalks = (s) => { E.migrateNegs(s); E.tickTalks(s, parcels); };
// corporate.ts tickCorporate: deaths, January's retirements and successions, September's mergers and platform sales
ALL.tickCorporate = (s) => E.tickCorporate(s, parcels);
// takeprivate.ts tickTakePrivateApproach: July's banker ringing the player for a board that wants out
ALL.tickTakePrivateApproach = (s) => E.tickTakePrivateApproach(s, parcels);
// not a step: the board's quote for every firm (takeprivate.ts takePrivateQuote), the numbers the approach reads
ALL.takePrivateQuoteAll = (s) => (s.rivals ?? []).map((r) => {
  const q = E.takePrivateQuote(s, parcels, r.id);
  return q ? [q.available ? 1 : 0, q.situation, q.situationWhy, q.deeds.length, q.gross, q.debt, q.cash, q.nav, q.keep, q.ask] : null;
});
// not a step: whether the street takes a new fund this month (rivals.ts firmEntryPitch)
ALL.firmEntryPitchAll = (s) => { const p = E.firmEntryPitch(s); return [p.leverage, p.product, p.thin, p.pitch, p.traded, p.firms, p.slots, p.distress ? 1 : 0]; };
// takeprivate.ts tickRivalTakeovers: July's debt buyers, unfed by the tape for a year, buying whole companies
ALL.tickRivalTakeovers = (s) => E.tickRivalTakeovers(s, parcels);
// auction.ts tickAuction: the banks' foreclosure files on the street, a funded reinstate, then August's credit bids
ALL.tickAuction = (s) => E.tickAuction(s, parcels);
// rivals.ts tickForeignMoney: the capital wave's funds raised abroad (or called home)
ALL.tickForeignMoney = (s) => E.tickForeignMoney(s);
// rivals.ts maybeLandFund: a land fund raised on dirt listed (or held) under what a holder would pay
ALL.maybeLandFund = (s) => E.maybeLandFund(s, parcels);
// rivals.ts maybeSuccessorFunds: sponsors on the road for their next fund, funds closing, firms that are the money
ALL.maybeSuccessorFunds = (s) => E.maybeSuccessorFunds(s, parcels);
// rivals.ts maybeNewFirm: a first close accrues; a founder waiting to spin out takes the slot first
ALL.maybeNewFirm = (s) => E.maybeNewFirm(s);
/** Readers: they change nothing, and are judged on what they return (which must differ between states). */
const READERS = new Set(["buyQuoteAll", "unsolicitedAll", "paperWorthAll", "firmEntryPitchAll", "firmMoveAll", "quietOfferAll", "refiQuotesAll", "netWorthAll", "playerQuoteAll", "planNoViewAll", "positionAll", "canCloseAll", "commitPreleaseAll", "negotiationAll", "constructionQuotesAll", "sellerAll", "planIncome", "planUse", "residualAll", "roomAll", "limitAll", "ticketAll", "bidAll", "tapeAll", "landBidAll", "holderLifeAll", "holderBooksAll", "holderTaxAll", "holderViewAll", "holderFloorAll", "streetShopAll", "tenantMarketAll", "leaseReadsAll", "leaseDeskAll", "creditAll", "autoReadsAll", "locCtxAll", "teamAll", "billsAll", "bidderAll", "markAll", "appraiseAll", "valueToAll", "dealViewAll", "holdersAll", "resolveRecAll", "resolveRecBareAll", "rentAll", "pricesAll", "landAll", "valueAll", "quotesAll", "investorsAll", "planAll", "claimJobAll", "worthCallAll", "saleProceedsAll", "devSchemeAll", "canvassAll", "takePrivateQuoteAll", "firmReadsAll", "holdoutAll"]);
const retSeen = {};
/** A typed column of a JSON copy, read and written in place (PREP works on the JSON). */
function editTa(o, k, f) {
  const v = o?.[k];
  if (!v?.__ta) return;
  const a = reviver(k, v);
  f(a);
  o[k] = replacer(k, a);
}
/** What a step needs of the state to do anything: on the jittered copies it gets it (stepCredit writes only the window before there are banks). */
const moved = {}, cover = {}, threw = {}, ran = {}, spent = {};
// a reader of the month close's, added here, away from the list above, so the list merges
READERS.add("entryPitchAll");
const PREP = {
  // every door of the six steps it runs, each step's own PREP in its order
  refreshListings: (x) => { for (const k of ["listHolderExit", "repriceTape", "listDefaults", "listReviews", "listRebalance", "landSales"]) PREP[k](x); },
  // a few firms given a debt-buying mandate (none forms by itself in these years), flush or not
  paperWorthAll: (x) => {
    for (const r of (x.rivals ?? []).slice(0, 10)) if (r.mind && rand() < 0.5) { if (!r.mind.box.plans.includes("buy_debt")) r.mind.box.plans.push("buy_debt"); r.cash = rand() < 0.5 ? 5e8 : r.cash; }
  },
  // defaulted and performing offers open on the street's loans (cheap and dear), hunters with a debt mandate and
  // the money or without it, an offer on a lot gone
  loanToOwnBids: (x) => {
    PREP.paperWorthAll(x);
    for (const r of x.rivals ?? []) delete r.stressMs;
    const rows = Object.values(x.cityLoans ?? {}).filter((c) => c.balance > 0).slice(0, 6);
    x.noteOffers = rows.map((c, i) => ({ id: `NO${i}`, bbl: c.bbl, address: "1 Main St", lender: c.lender, obligorId: c.obligorId, obligor: "Obligor",
      face: c.balance, ratePct: c.ratePct, maturityM: c.maturityM, perf: rand() < 0.75 ? "nonperforming" : "performing", askPct: [0.15, 0.4, 0.8, 1.0][Math.floor(rand() * 4)],
      cure: 0.3, offeredM: x.month - 1, expiresM: x.month + 2, why: "" }));
    if (rand() < 0.2 && x.noteOffers.length) x.noteOffers.push({ ...x.noteOffers[0], id: "NOx", bbl: "9999999999" });
  },
  // desks failed or in receivership (loans not current), desks pressed by delinquency or capital, and none; offers
  // already open; firms stressed
  bringPaperToMarket: (x) => {
    for (const l of x.lenders ?? []) {
      const u = rand();
      if (u < 0.12) l.failedM = x.month - 2; else if (u < 0.22) l.receiverUntilM = x.month + 6;
      else if (u < 0.45) l.delinquent = 0.03 + rand() * 0.05; else if (u < 0.6) l.capital = l.book * 0.02;
    }
    for (const c of Object.values(x.cityLoans ?? {})) if (rand() < 0.25) c.status = rand() < 0.5 ? "workout" : "watch";
    for (const r of x.rivals ?? []) if (rand() < 0.3) r.stressMs = 3;
    if (rand() < 0.3) x.noteOffers = [];
  },
  // the player's loans near maturity, past their first year or fresh, a balloon in default, the banks shut or the
  // payoff over what they lend; quotes open and lapsing, deeds cooling, a mezz, a private holder, a bridge lately;
  // lending firms flush or not
  tickPrivateBorrow: (x) => {
    PREP.refiQuotesAll(x);
    const m = x.month;
    x.privateBorrowQuotes = [];
    for (const h of Object.values(x.holdings ?? {})) {
      if (!h.loan) continue;
      const u = rand();
      h.loan.originM = m - (rand() < 0.85 ? 13 + Math.floor(rand() * 40) : 3);
      if (u < 0.4) h.loan.maturityM = m + 1 + Math.floor(rand() * 6);
      if (rand() < 0.4) h.loan.balance = h.loan.balance * (1.2 + rand());
      if (rand() < 0.15) (x.workouts ??= {})[h.bbl] = { bbl: h.bbl, lender: "First Harbor Bank", startM: m - 2, stage: "notice", cause: "balloon", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
      if (rand() < 0.1) h.loan.product = "private";
      if (rand() < 0.08) h.lastPrivateBridgeM = m - 10;
      if (rand() < 0.1) (x.privateQuoteCool ??= {})[h.bbl] = m + 3;
      if (rand() < 0.15) x.privateBorrowQuotes.push({ id: "B9", lenderId: "x", lenderName: "Old Lender", bbl: h.bbl, address: "1 Old St", principal: 1e6, ratePct: 11, points: 0.02, termM: 12,
        ltv: 0.6, asIs: 2e6, why: "", offeredM: m - 3, expiresM: m + (rand() < 0.6 ? 0 : 1) });
    }
    if (rand() < 0.3) x.econ.creditIdx = 0.2;
    for (const r of x.rivals ?? []) {
      if (rand() < 0.3) r.cash = 5e8;
      // a mandate that lends (an opportunity fund's buy_debt), its premium in the band or over it
      if (r.mind && rand() < 0.35) { if (!r.mind.box.plans.includes("buy_debt")) r.mind.box.plans.push("buy_debt"); delete r.stressMs; r.mind.premiumPp = rand() < 0.7 ? 3 + rand() * 4 : 12; }
    }
  },
  // firms short of cash, stressed, over their ceiling or flush; uncalled capital to call (some under a partnership's
  // minimum) or none
  paperAll: (x) => {
    for (const r of x.rivals ?? []) {
      const u = rand();
      if (u < 0.2) r.cash = 1e4; else if (u < 0.35) r.stressMs = 4; else if (u < 0.45) r.debt = (r.aum ?? 1e8) * 1.5; else if (u < 0.6) r.cash = 4e8;
      if (rand() < 0.3) { delete r.aum; delete r.markNoi; }
      if (rand() < 0.4) r.uncalled = 5e4 + rand() * 4e7;
    }
  },
  // loans the firms bought on other firms' deeds, due or not, owed little (a bid on the steps takes it) or a lot
  // (the credit bid does); a buyer gone or failed, a deed you own, a firm foreclosing on itself
  takeRivalNotes: (x) => {
    const rv = (x.rivals ?? []).filter((r) => r.bbls?.length);
    x.rivalNotes = [];
    rv.slice(0, 14).forEach((from, i) => {
      const to = rv[(i + 3) % rv.length];
      const bbl = from.bbls[0];
      const u = rand();
      x.rivalNotes.push({ bbl, firmId: u < 0.08 ? "gone" : u < 0.14 ? from.id : to.id, firm: to.name, face: rand() < 0.5 ? 2e5 + rand() * 1e6 : 3e7 + rand() * 9e7,
        takeM: x.month - (rand() < 0.8 ? Math.floor(rand() * 3) : -4) });
    });
    if (rand() < 0.3 && rv[3]) rv[3].failedM = x.month - 1;
  },
  // a listing, an approach and talks on the deeds to be taken; a landmark; the auto-lease rule either way
  takeDeedAll: (x) => {
    const rv = (x.rivals ?? []).filter((r) => r.bbls?.length).slice(0, 6);
    for (const r of rv) {
      const bbl = r.bbls[0];
      if (rand() < 0.4) x.listings.push({ bbl, ask: 5e6, listedM: x.month - 1, expiresM: x.month + 5, sellerId: r.id });
      if (rand() < 0.3) (x.landmarks ??= {})[bbl] = x.month - 50;
    }
    const u = rand();
    if (u < 0.3) x.autoLeaseNew = true; else if (u < 0.6) x.autoLeaseNew = false; else delete x.autoLeaseNew;
    if (rand() < 0.5) { const r = rv[1]; if (r) (x.rivals.find((q) => q !== r && q.bbls) ?? r).bbls.push(r.bbls[0]); }
  },
  // the account overdrawn by a little (no news), by a lot, by more than the line has, or not at all; a line drawn
  // already, or never drawn
  coverCashShortfall: (x) => {
    const r = rand();
    x.cash = r < 0.2 ? 5e5 : r < 0.4 ? -8e3 : r < 0.8 ? -(2e5 + rand() * 3e6) : -5e8;
    if (rand() < 0.3) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
    else if (rand() < 0.5) x.loc.balance = (x.loc.balance ?? 0) + rand() * 4e6;
  },
  // lots folded into a site: some with a named private owner who closes on the sale (at its last mark or the
  // note's value), some the record does not name
  retireFoldedLoans: (x) => {
    const bbls = Object.keys(x.streetLoans ?? {});
    if (!bbls.length) return;
    x.merged ??= {};
    for (const b of bbls) {
      if (rand() > 0.15) continue;
      x.merged[b] = bbls[0];
      if (rand() < 0.5) { if (x.streetDeedHolder) delete x.streetDeedHolder[b]; }
      if (rand() < 0.5 && x.streetDeedValue) delete x.streetDeedValue[b];
    }
  },
  // balloons inside the window on the firms' deeds (some a sale's time ahead, some not, one too close to list), the
  // money thin, the loans heavy; a listing of the firm's own and one of another seller's, a row its holder bought,
  // a sale its ladder already ordered, a desk's extension, and a firm you know
  maturityWindowAll: (x) => {
    const rows = Object.values(x.cityLoans ?? {});
    for (const r of x.rivals ?? []) {
      const mine = rows.filter((c) => c.obligorId === r.id && c.balance > 0 && r.bbls.includes(c.bbl));
      if (!mine.length) continue;
      if (rand() < 0.7) r.cash = [0, 1e5, 2e6][Math.floor(rand() * 3)];
      mine.forEach((c, j) => {
        if (rand() < 0.25) return;
        c.maturityM = x.month + [2, 3, 5, 8, 11, 14][Math.floor(rand() * 6)];
        if (rand() < 0.6) c.balance *= 1 + rand() * 2;
        if (j === 1 && rand() < 0.4) { (r.extendedTo ??= {})[c.bbl] = x.month + 6; }
        if (j === 2 && rand() < 0.3) c.heldBy = "player";
        if (j === 3 && rand() < 0.3) (r.balloonSale ??= {})[c.bbl] = x.month + 1;
        if (j === 4 && rand() < 0.5) x.listings.push({ bbl: c.bbl, ask: 9e6, ...(rand() < 0.5 ? { reserve: 8e6 } : {}), listedM: x.month - 2, expiresM: x.month + 6, sellerId: r.id, reason: "review" });
        if (j === 5 && rand() < 0.5) x.listings.push({ bbl: c.bbl, ask: 9e6, listedM: x.month - 2, expiresM: x.month + 6, sellerId: "someone-else" });
      });
      if (rand() < 0.3) (x.street ??= {})[r.id] = { deals: 1, beats: 0, insults: 0, lastM: x.month - 3 };
    }
  },
  // a town with its record written on: buildings delivered (some anchored, on the player's deeds), sites
  // assembled, land repriced, blocks drifted, districts rezoned, variances, landmarks, specs
  resolveRecAll: (x) => prepLots(x),
  resolveRecBareAll: (x) => prepLots(x),
  // the town's public works at a year's turn or a month after it: lines rumoured, voted, digging, opening;
  // City Hall open, shut or broke; a shortage of space; a lot of the player's under a moving block
  tickDemand: (x) => {
    const keys = Object.keys(parcels), pick = () => parcels[keys[Math.floor(rand() * keys.length)]];
    x.month = 24 + 12 * Math.floor(rand() * 40) + (rand() < 0.4 ? 1 : 0);
    const m = x.month, kinds = ["station", "park", "bridge"];
    x.lines = [];
    for (let i = 0; i < 6; i++) {
      const r = pick(), k = kinds[i % 3], at = [m, m - 3, m + 5, m - 30][Math.floor(rand() * 4)];
      x.lines.push({ id: r.block, cx: rand() * 800 - 400, cy: rand() * 800 - 400, name: r.address, kind: k, sigma: 300 + rand() * 200, bbl: r.bbl,
        rumorM: at - 24, annM: at, openM: rand() < 0.3 ? m : at + 40, pts: 2 + rand() * 4 });
    }
    if (rand() < 0.5) x.lines.push({ id: pick().block, cx: 0, cy: 0, name: "Old Line", annM: m - 50, openM: m - 2, pts: 3 });
    const g = x.econ.gov;
    if (g) { const r = rand(); if (r < 0.25) g.defShare = 0.1; else if (r < 0.4) g.open = false; else if (r < 0.5) g.control = { sinceM: m, balancedYrs: 0 }; else if (r < 0.7) g.defShare = 0.02; }
    if (rand() < 0.5) x.econ.structTight = { office: rand() * 0.4, retail: rand() * 0.3, multifamily: rand() * 0.5, industrial: 0 };
    if (rand() < 0.5) x.poles = [{ cx: rand() * 400, cy: rand() * 400, r: 300, drift: 0, level: 5 * rand(), name: "Pole" }];
    for (const k of Object.keys(x.blockD ?? {})) if (rand() < 0.3) x.blockD[k] = rand() * 60 - 30;
    // the player's blocks just short of a ten-point line, up or down (the news to the player)
    for (const b of [...Object.keys(x.holdings ?? {}), ...Object.keys(x.developments ?? {})]) {
      const blk = parcels[b]?.block, sg = rand() < 0.5 ? 1 : -1;
      if (!blk) continue;
      (x.blockA ??= {})[blk] = sg * (10.5 + rand() * 3); x.blockD[blk] = sg * (6 + rand() * 3);
    }
  },
  // the town's record on it, and conditions recorded on deeds the player has sold
  stampStockVintage: (x) => prepLots(x),
  stampBands: (x) => {
    prepLots(x);
    const keys = Object.keys(parcels);
    for (let i = 0; i < 30; i++) (x.deedCond ??= {})[keys[Math.floor(rand() * keys.length)]] = { q: rand(), m: Math.max(0, x.month - Math.floor(rand() * 200)) };
    if (rand() < 0.3) delete x.stockVintage;
  },
  // beliefs off quarter or on it; some forgotten, a firm gone, a firm's lots let
  tickBeliefs: (x) => {
    prepLots(x);
    const r = rand();
    if (r < 0.3) x.month += 1 + Math.floor(rand() * 2);
    if (rand() < 0.25) delete x.beliefs;
    else if (x.beliefs) {
      const ids = Object.keys(x.beliefs);
      if (rand() < 0.5 && ids.length) delete x.beliefs[ids[Math.floor(rand() * ids.length)]];
      if (rand() < 0.3 && x.beliefs.street) x.beliefs.ghost = JSON.parse(JSON.stringify(x.beliefs.street));
      for (const b of Object.values(x.beliefs)) for (const c of Object.values(b.c ?? {})) if (rand() < 0.2) c.seen = [];
    }
    if (rand() < 0.25) delete x.credK;
    const rv = x.rivals ?? [];
    if (rv.length && rand() < 0.3) rv[Math.floor(rand() * rv.length)].failedM = x.month;
    const keys = Object.keys(parcels);
    for (const f of rv) if (rand() < 0.5) for (let i = 0; i < 6; i++) (f.bbls ??= []).push(keys[Math.floor(rand() * keys.length)]);
    for (const k of Object.keys(x.econ.comps ?? {})) for (const c of x.econ.comps[k]) if (rand() < 0.5) c.m = x.month - Math.floor(rand() * 3);
  },
  // on a quarter: firms holding lots, old forecasts to score, minds forgotten (founded again)
  tickForecasts: (x) => {
    prepMinds(x);
    const keys = Object.keys(parcels);
    for (const f of x.rivals ?? []) {
      if (rand() < 0.6) for (let i = 0; i < 4; i++) (f.bbls ??= []).push(keys[Math.floor(rand() * keys.length)]);
      if (rand() < 0.6) {
        f.fc ??= { p: [], e: {} };
        for (let i = 0; i < 6; i++) f.fc.p.push(x.month - Math.floor(rand() * 24), Math.floor(rand() * 4), rand() * 0.06 - 0.03, rand() * 0.04 - 0.02, rand() < 0.1 ? 0 : 20 + rand() * 40);
      }
    }
  },
  // on a quarter: leasing records to weigh, minds forgotten (founded again here, and stored)
  tickLetEdges: (x) => {
    prepMinds(x);
    for (const f of x.rivals ?? []) {
      if (rand() < 0.2) continue;
      const n = () => { const k = 1 + Math.floor(rand() * 12), m = 2 + rand() * 6; return [k, k * m, k * m * m * (1 + rand() * 0.5)]; };
      f.letRec = { m: x.month - 3 * Math.floor(rand() * 4), ...(rand() < 0.8 ? { ms: n() } : {}), ...(rand() < 0.8 ? { rent: n() } : {}), ...(rand() < 0.7 ? { fl: n() } : {}) };
    }
  },
  // the street's flats: let to the town (no household register) or posted to it; books
  // forgotten, dark, stabilised, a firm's; the tape thin or thick
  tickStreetFlats: (x) => {
    prepLots(x);
    const e = x.econ;
    if (rand() < 0.6 && x.households) delete x.households.locMu;
    const rolls = Object.entries(e.flatRolls ?? {});
    for (const [b, r] of rolls) {
      const u = rand();
      if (u < 0.15) delete r.l;
      else if (u < 0.3) r.vac = x.month - Math.floor(rand() * 40);
      else if (u < 0.4) r.occ *= 0.3;
      else if (u < 0.45) r.px = (rand() - 0.5) * 0.2;
      if (rand() < 0.1 && x.rivals?.length) x.rivals[Math.floor(rand() * x.rivals.length)].bbls.push(b);
      for (const l of r.l ?? []) if (rand() < 0.3) l.endM = x.month - Math.floor(rand() * 3);
    }
    if (rand() < 0.3 && e.gov?.policy) e.gov.policy.rentCap = { share: 0.5, sinceYr: 1990 };
    if (rand() < 0.3 && e.eco) e.eco.flatLeaseMove = rand() * 0.9;
    if (rand() < 0.3) delete e.playerNow;
    if (rand() < 0.3) e.occupied.multifamily = (e.occupied.multifamily ?? 0) * (0.5 + rand());
    if (rand() < 0.3) delete e.deals;
    if (rand() < 0.3) delete e.turnMeas;
  },
  // the desks' books, the sponsor's record, the line's bank, the rates
  pricesAll: (x) => {
    const e = x.econ, kinds = ["forced", "deficiency", "seized", "dpo"];
    x.sponsor ??= { events: [] };
    for (let i = 0; i < 4; i++) if (rand() < 0.5) x.sponsor.events.push({ m: x.month - Math.floor(rand() * 150) + 10, kind: kinds[i], address: "1 Main St", amount: 1e6 });
    if (rand() < 0.4) delete e.deskPx; else if (e.deskPx && rand() < 0.5) delete e.deskPx[Object.keys(e.deskPx)[0]];
    const banks = (x.lenders ?? []).filter((l) => l.kind === "bank");
    if (rand() < 0.4 && banks.length) x.loc.lender = rand() < 0.8 ? banks[Math.floor(rand() * banks.length)].name : "Gone Bank";
    if (rand() < 0.3 && banks.length) x.bankId = banks[Math.floor(rand() * banks.length)].id;
    for (const l of x.lenders ?? []) {
      if (rand() < 0.2) l.failedM = x.month - 2;
      if (rand() < 0.3) l.panicBps = rand() * 2;
      if (rand() < 0.3) l.dep = { total: 1e8, uninsuredShare: 0.3, rate: rand() * 4, ...(rand() < 0.5 ? { wholesale: rand() * 5e7 } : {}) };
      if (rand() < 0.4) { l.balEw = { income: rand() * 1e8, land: rand() * 1e6 }; l.lossEw = { income: rand() * 1e6, land: rand() * 1e5 }; }
    }
    if (rand() < 0.3) delete e.shortIndex;
    if (rand() < 0.2 && e.nat) e.nat.creditNat = rand();
    if (rand() < 0.3) e.indexRate += 1;
  },
  // the banks' month on books of every shape: desks failing (capital gone, critical for a quarter, an insurer under its
  // control level), reopening, opening their books by name, deposits not yet priced, a panic, the parents' calls, the
  // receiver's payouts, the debt markets shutting and reopening, the credit window moving, the town's loans in default
  tickLenders: (x) => { prepLenders(x); prepSubject(x); },
  // leases starting this month on every use, with and without free months, on buildings with a read already
  // (fresh, old, about an older building), some on the player's deeds, some on lots with no building
  // the desks' state as for quotesAll; listings with a grade (and some with a roll: not this port's), refused and open
  // conversations, worn deeds, buildings of every product, the location table gone, a clock off the deeds'
  dealViewAll: (x) => {
    prepLots(x);
    PREP.quotesAll(x);
    const e = x.econ, keys = Object.keys(parcels), pick = (a) => a[Math.floor(rand() * a.length)];
    const grades = ["good", "standard", "worn", "obsolete"], prods = Object.keys(E.PRODUCT_TYPES);
    for (const li of x.listings ?? []) {
      if (rand() < 0.4) li.cond = pick(grades);
      if (rand() < 0.3) li.condIdx = 0.2 + rand() * 0.7; else if (rand() < 0.3) delete li.condIdx;
      if (rand() < 0.3) { delete li.roll; delete li.occ; }
    }
    for (let i = 0; i < 60; i++) {
      const b = pick(keys), r = rand();
      if (r < 0.3) (x.approaches ??= {})[b] = { q: 0.5, ...(x.approaches?.[b] ?? {}), refused: rand() < 0.5, ...(rand() < 0.5 ? { occ: rand() } : {}) };
      else if (r < 0.7) (x.deedCond ??= {})[b] = { q: 0.2 + rand() * 0.7, m: x.month - Math.floor(rand() * 60) };
      else if (x.built?.[b] && x.built[b].class !== "land") x.built[b].product = pick(prods);
    }
    if (rand() < 0.3) delete e.locRisk;
    else if (rand() < 0.7) e.locRisk = Object.fromEntries(["office", "retail", "industrial", "multifamily"].filter(() => rand() < 0.8)
      .map((k) => [k, { prem: Array.from({ length: 10 - Math.floor(rand() * 3) }, () => rand() * 2 - 0.5), g: Array.from({ length: 10 }, () => rand() * 0.02 - 0.01) }]));
    if (rand() < 0.3) e.m = x.month + Math.floor(rand() * 40) - 20;
    if (rand() < 0.3) e.costIdx = 0.6 + rand();
    prepDeeds(x);
  },
  // the deal views' jitter, a growth record and a site hurdle by class (some missing, some under one)
  valueToAll: (x) => {
    PREP.dealViewAll(x);
    const e = x.econ;
    for (const k of ["office", "retail", "industrial", "multifamily"]) {
      if (rand() < 0.7) (e.growthExp ??= {})[k] = rand() * 0.12 - 0.06;
      if (rand() < 0.6) (e.siteHurdle ??= {})[k] = rand() < 0.2 ? 0 : 0.5 + rand();
    }
    if (rand() < 0.3 && e.nat) e.nat.inflExp = rand() * 0.07;
    if (rand() < 0.3) e.indexRate = rand() * 10;
  },
  // the underwriting's jitter (deeds of every shape: delivered lately, in a programme, a leasehold resetting), some
  // blocks' households gone from the record (the roll's own draw), the streams gone (the roll's seed on the state's)
  appraiseAll: (x) => {
    PREP.valueToAll(x);
    const e = x.econ;
    for (const b of Object.keys(e.flatRolls ?? {})) if (rand() < 0.3) delete e.flatRolls[b];
    for (const b of Object.keys(e.streetRolls ?? {})) if (rand() < 0.1) delete e.streetRolls[b];
    if (rand() < 0.2) delete x.streams;
  },
  // the appraisal's jitter, and books of every shape: marks held (on the deed's key or a stale one), buildings
  // repositioned (their own grade and index), firms that keep their stock well or badly, rolls fuller or emptier
  // than the market, dirt in the book (some under a job), jobs in the ground with money sunk
  markAll: (x) => {
    PREP.appraiseAll(x);
    const keys = Object.keys(parcels), grades = ["worn", "standard", "good"], pick = (a) => a[Math.floor(rand() * a.length)];
    const lots = keys.filter((b) => parcels[b].class === "land");
    for (const r of x.rivals ?? []) {
      if (rand() < 0.5) r.bbls.push(pick(lots));
      if (rand() < 0.3) r.bbls.push(pick(keys));
      if (rand() < 0.5) r.condIdx = 0.5 + rand() * 0.5; else if (rand() < 0.3) delete r.condIdx;
      if (rand() < 0.4) r.mktOcc = 0.3 + rand() * 0.7; else if (rand() < 0.3) delete r.mktOcc;
      if (rand() < 0.4) r.occ = rand(); else if (rand() < 0.3) delete r.occ;
      if (rand() < 0.2) r.debt = 0;
      for (const b of r.bbls) {
        const rec = E.resolveRec(parcels, x, b);
        if (!rec) continue;
        const q = rand();
        if (q < 0.25) (r.cond ??= {})[b] = { grade: pick(grades), m: x.month - 3, q: 0.2 + rand() * 0.75, c0: 0.5 + rand() * 0.4 };
        const g = r.cond?.[b]?.grade ?? E.assetGrade(r, rec);
        if (q > 0.5) (r.marks ??= {})[b] = { v: 1e6 + rand() * 5e7, m: x.month - 2, k: rand() < 0.7 ? `${rec.class}|${rec.bldgArea}|${g}` : "office|1|good" };
      }
    }
    for (const j of x.cityJobs ?? []) {
      if (rand() < 0.5 && x.rivals?.length) j.firmId = pick(x.rivals).id;
      if (rand() < 0.5) j.spent = rand() * 3e7;
      if (rand() < 0.5) j.site = rand() * 1e7;
      if (rand() < 0.3) { const r = x.rivals?.find((f) => f.id === j.firmId); if (r && !r.bbls.includes(j.bbl)) r.bbls.push(j.bbl); }
      if (rand() < 0.2) j.startM = x.month + 2;
    }
  },
  // firms of every money: minds kept and minds to be founded, leasing edges, a target over the cap, closed-end funds
  // behind and ahead of pace (some at the end of their period, some voted off, some unmeasured), records of loans and
  // defaults against a book that has and has not resolved one
  bidderAll: (x) => {
    for (const r of x.rivals ?? []) {
      if (rand() < 0.2) delete r.mind;
      else if (r.mind) {
        if (rand() < 0.3) r.mind.edge.leaseMonths = rand() * 2;
        if (rand() < 0.2) r.mind.ltvTarget = r.mind.ltvMax + 0.1;
        if (rand() < 0.2) r.mind.build = "none";
        if (rand() < 0.3) r.mind.outlook.extrapolation = rand() * 2 - 1;
      }
      if (rand() < 0.5) {
        if (rand() < 0.5) { if (r.mind) r.mind.capital = rand() < 0.5 ? "value_add_fund" : "opportunity_fund"; else r.capital = "value_add_fund"; }
        r.uncalled = rand() * 1e8; r.fundSize = rand() < 0.1 ? 0 : 5e7 + rand() * 5e8; r.fundM = x.month - Math.floor(rand() * 40);
        if (rand() < 0.85) r.fundDeployed = rand() * rand() * r.fundSize; else delete r.fundDeployed;
        if (rand() < 0.1) r.fundEndM = x.month - 1; else delete r.fundEndM;
      }
      if (rand() < 0.5) r.creditRec = { loans: Math.floor(rand() * 8), defaults: Math.floor(rand() * 3) }; else delete r.creditRec;
    }
    if (rand() < 0.8) x.creditBook = { loans: 1 + Math.floor(rand() * 200), termM: rand() * 2e4, defaults: Math.floor(rand() * 20), resolved: rand() < 0.3 ? 0 : Math.floor(rand() * 15), ead: rand() * 1e8, loss: rand() * 3e7 };
    else delete x.creditBook;
  },
  // the books' jitter (marks held on the deed's key and stale ones, repositioned buildings, lots, jobs), some firms
  // holding marks on deeds they have sold, and the month moved to January and off it
  appraiseBooks: (x) => {
    PREP.markAll(x);
    const keys = Object.keys(parcels);
    for (const r of x.rivals ?? []) if (rand() < 0.3) (r.marks ??= {})[keys[Math.floor(rand() * keys.length)]] = { v: 1e6, m: x.month - 5, k: "office|1|good" };
    if (rand() < 0.4) x.month = 12 * Math.floor(x.month / 12 + 1);
  },
  // the books' jitter, and bills of every shape: loans coming due (some extended), lines drawn at a pinned bank (some
  // failed), planning teams, a basis and a mark, money promised to jobs (some orphaned), cash in and out of the
  // insured limit, desks posting their own deposit rate or none, the policy rate unknown, the price level moved
  billsAll: (x) => {
    PREP.markAll(x);
    const rs = x.rivals ?? [], banks = (x.lenders ?? []).filter((l) => l.kind === "bank"), pick = (a) => a[Math.floor(rand() * a.length)];
    for (const row of Object.values(x.cityLoans ?? {})) {
      if (rand() < 0.4) row.maturityM = x.month + Math.floor(rand() * 30) - 3;
      if (rand() < 0.2) { const r = rs.find((f) => f.id === row.obligorId); if (r) (r.extendedTo ??= {})[row.bbl] = x.month + Math.floor(rand() * 40); }
      if (rand() < 0.1) row.balance = 0;
    }
    for (const r of rs) {
      if (rand() < 0.4) { r.lineBal = rand() * 2e7; if (rand() < 0.6 && banks.length) r.lineBank = pick(banks).name; }
      if (rand() < 0.3) r.devTeam = { ...(r.devTeam ?? { slots: 1, L: 0, D: 0, E: 0, sizedM: x.month }), P: Math.floor(rand() * 5) };
      if (rand() < 0.5) r.basis = rand() * 2e8; else if (rand() < 0.3) delete r.basis;
      if (rand() < 0.5) r.aum = rand() * 3e8;
      if (rand() < 0.5) r.markNoi = rand() * 2e7 - 2e6;
      r.cash = rand() < 0.2 ? -rand() * 1e6 : rand() * (rand() < 0.5 ? 2e5 : 5e7);
    }
    for (const j of x.cityJobs ?? []) { if (rand() < 0.6) j.equityLeft = rand() * 1e7 - 1e6; if (rand() < 0.2) j.orphaned = true; }
    for (const l of x.lenders ?? []) { if (rand() < 0.3 && l.dep) delete l.dep.rate; if (rand() < 0.15) l.failedM = x.month - 1; }
    if (rand() < 0.3 && banks.length) x.bankId = pick(banks).id;
    if (rand() < 0.3) x.depositCover = rand() * 3;
    if (rand() < 0.15 && x.econ.nat) x.econ.nat.policy = NaN;
    if (rand() < 0.3) x.econ.priceLevel = 0.8 + rand() * 0.6;
  },
  // minds lost (founded again), closed-end funds whose vintage or term moved (their horizon stale), money whose kind
  // changed; the bidders' jitter of funds and records
  ensureMinds: (x) => {
    PREP.bidderAll(x);
    for (const r of x.rivals ?? []) {
      if (!r.mind) continue;
      const q = rand();
      if (q < 0.2) r.fundM = (r.fundM ?? x.month) - 1 - Math.floor(rand() * 20);
      else if (q < 0.3) r.mind.horizon = { kind: "indefinite" };
      else if (q < 0.4) r.mind.horizon = { kind: "closed_end", vintageM: x.month - 3, investEndM: x.month + 30, endM: x.month + 90 };
    }
  },
  // teams missing, sized last year and this month, firms that build for others (no team), firms failed; deeds bought
  // with money of their own vintage; the tape's recent trades by the firms (some in the box, some not)
  ensureTeams: (x) => {
    PREP.ensureMinds(x);
    const pick = (a) => a[Math.floor(rand() * a.length)];
    for (const r of x.rivals ?? []) {
      const q = rand();
      if (q < 0.3) delete r.team;
      else if (q < 0.5 && r.team) r.team.sizedM = x.month - 12;
      if (rand() < 0.1) r.failedM = x.month - 1;
      if (rand() < 0.3 && r.bbls.length) (r.deedFundM ??= {})[pick(r.bbls)] = x.month - Math.floor(rand() * 60);
    }
    const names = (x.rivals ?? []).map((r) => r.name), cls = ["office", "retail", "industrial", "multifamily", "land"];
    for (const c of (x.comps ?? []).slice(0, 60)) { if (rand() < 0.5 && names.length) c.buyer = pick(names); if (rand() < 0.3) c.cls = pick(cls); if (rand() < 0.2) c.m = x.month - Math.floor(rand() * 40); }
    if (rand() < 0.4) x.month = 12 * Math.floor(x.month / 12 + 1);
  },
  teamAll: (x) => PREP.ensureTeams(x),
  // the bills' jitter (loans of every shape, lines, jobs with loans), rows at their last payment, firms failed
  amortizeRows: (x) => {
    PREP.billsAll(x);
    for (const row of Object.values(x.cityLoans ?? {})) if (rand() < 0.1) row.balance = rand() * 500;
    for (const j of x.cityJobs ?? []) if (rand() < 0.5) j.debt = rand() * 2e7;
    for (const r of x.rivals ?? []) if (rand() < 0.1) r.failedM = x.month - 1;
  },
  // extensions on deeds held, sold and never held; debt paid off
  pruneExtensions: (x) => {
    const keys = Object.keys(parcels);
    for (const r of x.rivals ?? []) {
      if (rand() < 0.5) { r.extendedTo ??= {}; for (let i = 0; i < 3; i++) r.extendedTo[rand() < 0.5 && r.bbls.length ? r.bbls[Math.floor(rand() * r.bbls.length)] : keys[Math.floor(rand() * keys.length)]] = x.month + 6; }
      if (rand() < 0.2) r.debt = 0;
      if (rand() < 0.1) r.failedM = x.month - 1;
    }
  },
  // the loans of every shape (the bills' jitter), desks failed, thin and flush, lines at failed banks and none,
  // jobs on desk paper, firms with and without a credit record, rows sold on, the opening month
  loanBookOps: (x) => {
    PREP.billsAll(x);
    const q = rand();   // every desk shut, every desk without room, or each its own
    for (const l of x.lenders ?? []) {
      if (q < 0.06 || rand() < 0.1) l.failedM = x.month - 1;
      else if (q < 0.15) { l.capital = 0; }
      else if (rand() < 0.3) { l.capital *= 0.2 + rand() * 2; l.book *= 0.5 + rand(); }
    }
    const names = (x.lenders ?? []).map((l) => l.name);
    for (const r of x.rivals ?? []) {
      if (rand() < 0.3) delete r.creditRec;
      else if (rand() < 0.3) r.creditRec = { loans: Math.floor(rand() * 12), defaults: Math.floor(rand() * 3) };
      if (rand() < 0.3) { r.lineBank = names[Math.floor(rand() * names.length)]; r.lineBal = rand() * 3e6; }
      if (rand() < 0.2) delete r.lineBank;
      if (rand() < 0.2) delete r.lenderRel;
    }
    for (const row of Object.values(x.cityLoans ?? {})) {
      if (rand() < 0.05) row.heldBy = "player";
      if (rand() < 0.1) row.share = 0.3 + rand() * 0.7;
    }
    for (const j of x.cityJobs ?? []) if (rand() < 0.5) { j.lender = names[Math.floor(rand() * names.length)]; j.debt = rand() * 2e7; }
    if (rand() < 0.15) x.month = 0;
  },
  // the loan book's jitter; uncalled commitments, distributions recent and old, funds voted off, beliefs read
  // with and without a forecast record, site hurdles, outlooks of every kind
  workoutParts: (x) => {
    PREP.loanBookOps(x);
    for (const l of x.lenders ?? []) if (rand() < 0.3) l.delinquent = rand() * 0.1;
    for (const r of x.rivals ?? []) {
      if (rand() < 0.4) r.uncalled = Math.floor(rand() * 5e6); else if (rand() < 0.3) delete r.uncalled;
      if (rand() < 0.5) { r.distributed = rand() * 2e7; r.distRecent = rand() * 1e7; }
      if (rand() < 0.2) r.fundEndM = x.month - Math.floor(rand() * 200);
      if (r.mind && rand() < 0.4) r.mind.outlook = { optimism: rand() * 2 - 1, extrapolation: [0, 0.5, -0.5][Math.floor(rand() * 3)] };
      if (rand() < 0.3) r.fc = { p: [], e: { office: [rand() * 0.01, rand() * 0.02, Math.floor(rand() * 4)], retail: [0.001, 0.002, 2] } };
      if (rand() < 0.2) r.record = undefined;
    }
    if (x.econ && rand() < 0.5) x.econ.siteHurdle = { office: 0.5 + rand(), retail: 0.8 + rand() * 0.4, multifamily: 1.1 };
  },
  // the underwriters' jitter (rates, growth, hurdles), and firms of every kind: minds of every capital, basis,
  // hold and horizon, plans with and without the lease-ups, outlooks, look-backs and files; cap prints its shop
  // brokered and trades it was party to; cap reads of its own
  planIncome: (x) => {
    PREP.valueToAll(x);
    const caps = ["pension_sma", "core_open_end", "reit_listed", "value_add_fund", "opportunity_fund", "syndicator", "owner_user", "merchant_builder"];
    const ks = ["office", "retail", "industrial", "multifamily"], bbls = Object.keys(parcels);
    for (const r of x.rivals ?? []) {
      const m = r.mind;
      if (m && rand() < 0.5) {
        m.capital = caps[Math.floor(rand() * caps.length)];
        m.basis = ["unlevered", "levered_irr", "cost_of_space"][Math.floor(rand() * 3)];
        m.premiumPp = rand() * 8; m.ltvTarget = rand() * 0.8;
        m.holdYears = rand() < 0.4 ? null : 1 + Math.floor(rand() * 10);
        m.horizon = rand() < 0.5 ? { kind: "evergreen" } : { kind: "closed_end", investEndM: x.month + 12, endM: x.month + Math.floor(rand() * 120) };
        m.box.plans = ["hold", "lease_up_hold", "lease_up_sell"].filter(() => rand() < 0.6);
        m.box.classes = rand() < 0.3 ? null : ks.filter(() => rand() < 0.6);
        m.box.worn = rand() < 0.5;
        m.edge = { buildCost: 1, leaseMonths: 0.5 + rand(), leaseRent: 0.8 + rand() * 0.4 };
        m.outlook = { optimism: rand() * 4 - 2, extrapolation: [0, 0.5, -0.5][Math.floor(rand() * 3)] };
      }
      if (rand() < 0.4) r.lb = { e: Object.fromEntries(ks.filter(() => rand() < 0.7).map((k) => { const n = 1 + rand() * 9, mu = rand() * 0.4 - 0.2; return [k, [n * mu, n * mu * mu + n * rand() * 0.002, n, x.month - Math.floor(rand() * 24)]]; })) };
      if (rand() < 0.3) r.creditRec = { loans: Math.floor(rand() * 12), defaults: Math.floor(rand() * 3) };
      if (rand() < 0.3 && x.beliefs?.[r.id]?.c) for (const c of Object.values(x.beliefs[r.id].c)) if (c && rand() < 0.5) c.cap = rand() < 0.1 ? 0 : 4 + rand() * 5;
    }
    const live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    x.capTape ??= [];
    for (let i = 0; i < 40; i++) {
      const bbl = bbls[Math.floor(rand() * bbls.length)], m = x.month - Math.floor(rand() * 14);
      x.capTape.push({ m, k: ks[Math.floor(rand() * 4)], bbl, kind: rand() < 0.8 ? "t" : "b", c: rand() < 0.05 ? 0 : 4 + rand() * 5, x: [rand(), rand(), rand()], w: rand() < 0.3 ? 0.5 : 1, ...(rand() < 0.5 ? { lp: rand() * 0.5 } : {}) });
      if (live.length && x.comps?.length && rand() < 0.4) x.comps.push({ ...x.comps[0], m, bbl, buyer: live[Math.floor(rand() * live.length)].name, seller: "Someone" });
    }
    x.capTape.sort((a, b) => a.m - b.m);
    // a survey record long enough to read the cap's cycle on (twelve quarters past the lag)
    const h = x.econ.history ?? [];
    if (h.length && rand() < 0.6) {
      const pad = [];
      for (let i = 0; i < 60; i++) pad.push({ ...h[0], cap: Object.fromEntries(ks.map((k) => [k, 5 + 2 * Math.sin(i / 7 + ks.indexOf(k)) + rand() * 0.3])) });
      x.econ.history = [...pad, ...h];
    }
    if (rand() < 0.5) for (const k of ks) (x.econ.capFit ??= {})[k] = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
  },
  // the income plans' jitter, with repositioning and occupying in some minds
  planUse: (x) => {
    PREP.planIncome(x);
    for (const r of x.rivals ?? []) {
      const m = r.mind;
      if (!m) continue;
      if (rand() < 0.4) m.box.plans.push("reposition");
      if (rand() < 0.3) m.box.plans.push("occupy");
      if (rand() < 0.4) m.box.plans.push("redevelop");
      if (rand() < 0.3) m.box.plans.push("land_bank");
      if (rand() < 0.5) { m.box.plans.push("convert"); if (m.box.classes && rand() < 0.6 && !m.box.classes.includes("multifamily")) m.box.classes = [...m.box.classes, "multifamily"]; }
      if (rand() < 0.4) m.box.land = ["never", "to_build", "to_bank"][Math.floor(rand() * 3)];
      if (rand() < 0.4) m.build = ["none", "to_sell", "to_hold", "own_use"][Math.floor(rand() * 4)];
      if (rand() < 0.3) m.edge.buildCost = 0.85 + rand() * 0.2;
    }
    // listed shells near empty (a listing discloses its occupancy), which a converter may take
    for (const l of x.listings ?? []) if (rand() < 0.4) { l.occ = rand() * 0.3; if (rand() < 0.5) delete l.roll; }
    // landmarks and ground leases, which no one may clear
    const bbls = Object.keys(parcels);
    for (let i = 0; i < 30; i++) { const b = bbls[Math.floor(rand() * bbls.length)]; if (rand() < 0.5) (x.landmarks ??= {})[b] = x.month; }
  },
  // records to score a band on: the ranking's cache taken off some firms, realised rows of every kind (own money
  // on a trusted ledger, with investors, lost, sold in trouble), a team's heritage, firms in stress, opening
  // firms; deal terms on and off; desks shut; funds in and out of their investment period
  roomAll: (x) => {
    if (rand() < 0.5) x.rivalDealTerms = true; else delete x.rivalDealTerms;
    // (a ranking, where the month has none yet: some firms cached at a band, the rest scored)
    const st = ((x.reputation ??= { band: "Unknown", score: 0, rank: 1, of: 1, m: x.month }).street ??= {});
    const BANDS = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
    for (const r of x.rivals ?? []) {
      if (rand() < 0.6) delete st[r.id]; else st[r.id] = BANDS[Math.floor(rand() * BANDS.length)];
      if (rand() < 0.5) {
        r.realised = Array.from({ length: Math.floor(rand() * 6) }, () => {
          const d = { m: x.month - Math.floor(rand() * 400), eq: 1e5 + rand() * 3e7 };
          const k = rand();
          if (k < 0.3) { d.lp = true; d.mult = rand() * 2.5; if (rand() < 0.7) { d.irr = rand() * 0.3 - 0.05; d.pitch = 0.08 + rand() * 0.1; } }
          else if (k < 0.55) d.deedCf = { in: d.eq, out: d.eq * rand() * 3, irr: null, ...(rand() < 0.7 ? { trusted: 1 } : {}) };
          else if (k < 0.7) d.mult = 0;
          if (rand() < 0.25) d.forced = true;
          return d;
        });
      }
      if (rand() < 0.2) r.heritage = [{ m: x.month - 50, ev: 4 + rand() * 4, size: rand() * 3 }];
      if (rand() < 0.2) r.stressMs = Math.floor(rand() * 10);
      if (rand() < 0.2) r.bornM = 0;
      if (rand() < 0.3) r.eqHist = [[0, rand() * 2e8]];
      if (rand() < 0.4) r.uncalled = rand() < 0.3 ? 0 : rand() * 2e7;
      if (rand() < 0.15) r.fundEndM = x.month;
    }
    for (const l of x.lenders ?? []) if (rand() < 0.3) l.appetite = rand() * 0.3;
  },
  // the use plans' jitter and the room's; three of the listed buildings bought by you (appraised this year, or at
  // cost), each with firms' offers and bids on it, and your book offered whole with a firm's indication on it
  limitAll: (x) => {
    PREP.planUse(x);
    PREP.roomAll(x);
    const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    const firm = () => firms[Math.floor(rand() * firms.length)];
    const mine = [];
    for (const l of (x.listings ?? []).slice()) {
      if (mine.length >= 3 || !firms.length) break;
      const rec = E.resolveRec(parcels, x, l.bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || l.ask > x.cash * 0.3) continue;
      const pr = E.executePurchase(x, parcels, l.bbl, l.ask, "cash", false, 1);
      if (pr.err || !pr.s.holdings[l.bbl]) continue;
      // a jittered town can price the print's own mark at NaN, which JSON writes as null and the typed state
      // reads as absent: not a purchase the replay can carry
      const print = pr.s.comps?.[pr.s.comps.length - 1];
      if (print?.bbl === l.bbl && print.mv !== undefined && !Number.isFinite(print.mv)) continue;
      for (const k of Object.keys(x)) delete x[k];
      Object.assign(x, pr.s);
      const h = x.holdings[l.bbl];
      // this year's appraisal, last year's (a live mark: value.ts liveHoldingValue), or none (what it cost)
      const u = rand();
      if (u < 0.75) { h.yrApprY = Math.floor(x.month / 12) - (u < 0.5 ? 0 : 1); h.yrApprV = h.costBasis * (0.7 + rand() * 0.6); }
      const a = firm(), b = firm();
      h.sale = { ask: h.costBasis * 1.1, listedM: x.month, bids: [
        { name: a.name, firmId: a.id, price: h.costBasis * (0.8 + rand() * 0.4), credibility: 1, note: "" },
        { name: b.name, firmId: b.id, price: h.costBasis * (0.8 + rand() * 0.4), credibility: 1, note: "", ...(rand() < 0.3 ? { dropped: true } : {}) },
      ] };
      if (rand() < 0.6) { const c = firm(); h.sale.offer = { firmId: c.id, price: h.costBasis * (0.9 + rand() * 0.3), expiresM: x.month + 2 }; }
      mine.push(l.bbl);
    }
    if (mine.length && rand() < 0.7) {
      const c = firm();
      x.portfolioSale = { bbls: [...mine, "nobody"], ask: 5e7, listedM: x.month, sumOfParts: 5e7, bids: [{ name: c.name, firmId: c.id, price: 3e7 * (0.5 + rand()), expiresM: x.month + (rand() < 0.8 ? 2 : -1) }] };
    }
  },
  // the room's deeds and desks (limitAll's), with some offers signed into contracts and some campaigns a call
  // for offers; firms running off, firms with no deal log (their deeds held stand for it) and firms not yet staffed
  ticketAll: (x) => {
    PREP.limitAll(x);
    for (const h of Object.values(x.holdings ?? {})) {
      if (!h.sale) continue;
      if (h.sale.offer && rand() < 0.5) { h.sale.offer.contract = true; h.sale.offer.expiresM = x.month + 1 + Math.floor(rand() * 3); }
      else if (rand() < 0.3) { delete h.sale.bids; h.sale.callM = x.month; }
    }
    for (const r of x.rivals ?? []) {
      if (rand() < 0.08) r.runOffM = x.month;
      if (rand() < 0.2) delete r.deals;
      if (rand() < 0.2) delete r.team;
    }
  },
  // the ticket's jitter (your deeds on offer with firms' numbers on them, contracts, calls for offers, firms
  // running off); some firms under stress or selling up, and some listings still with their broker's clients
  bidAll: (x) => {
    PREP.ticketAll(x);
    for (const r of x.rivals ?? []) {
      if (rand() < 0.08) r.stressMs = 1 + Math.floor(rand() * 3);
      else if (rand() < 0.05) r.homeBy = x.month + 12;
    }
    for (const l of x.listings ?? []) if (rand() < 0.3) l.listedM = x.month;
  },
  // the round's jitter; and the firms' look records as a month leaves them: some planned this month already, part
  // spent, with listings read and passed on at asks above and below today's, some from an earlier month, some none
  tapeAll: (x) => {
    PREP.bidAll(x);
    const bbls = (x.listings ?? []).map((l) => [l.bbl, l.ask]);
    for (const r of x.rivals ?? []) {
      const q = rand();
      if (q < 0.15) { delete r.looks; continue; }
      const seen = {}, pass = {};
      for (const [b, ask] of bbls) {
        if (rand() < 0.03) seen[b] = ask * (0.9 + rand() * 0.2);
        else if (rand() < 0.03) pass[b] = ask * (0.9 + rand() * 0.2);
      }
      seen.gone = 1e6;
      r.looks = { m: q < 0.5 ? x.month : x.month - 1, used: Math.floor(rand() * 3), plan: bbls.filter(() => rand() < 0.02).map(([b]) => b), seen, ...(rand() < 0.7 ? { pass } : {}), ...(rand() < 0.5 ? { L: 1 + Math.floor(rand() * 6) } : {}) };
    }
  },
  landBidAll: (x) => PREP.bidAll(x),
  // the round's jitter (firms under stress, selling up); and the seller's own situation: loans over and under what
  // the deed is worth, at coupons above its income, maturing soon or late; deal investors on deeds; REITs inside
  // their safe harbour; a basis; a deed's last trade; the street's failed contracts and your record; your book
  // empty or not; brokers off; ties with you
  sellerAll: (x) => {
    PREP.bidAll(x);
    const loans = (x.cityLoans ??= {});
    for (const r of x.rivals ?? []) {
      if (rand() < 0.3) r.basis = Math.round((r.aum ?? 1e7) * (0.2 + rand() * 0.8));
      if (rand() < 0.15 && r.mind) { r.mind.capital = rand() < 0.5 ? "reit_listed" : "reit_nontraded"; r.mind.foundedM = x.month - Math.floor(rand() * 40); }
      if (rand() < 0.1) r.stressMs = 5 + Math.floor(rand() * 4);
      if (rand() < 0.3) (x.street ??= {})[r.id] = { deals: Math.floor(rand() * 4), beats: 0, insults: 0, lastM: x.month };
      for (const b of r.bbls) {
        if (rand() < 0.2) (r.heldSince ??= {})[b] = x.month - Math.floor(rand() * 60);
        if (rand() < 0.15) (r.jvs ??= {})[b] = { lp: 1e6 + rand() * 9e6, gp: 1e5 + rand() * 1e6, m: x.month - Math.floor(rand() * 80) };
        const row = loans[b];
        if (row && row.obligorId === r.id && rand() < 0.4) {
          row.balance = Math.round(row.balance * (0.5 + rand() * 2.5));
          row.ratePct = 2 + rand() * 10;
          row.maturityM = x.month + Math.floor(rand() * 120) - 12;
        }
      }
    }
    if (rand() < 0.5) x.psaTape = Array.from({ length: 12 }, (_, i) => ({ m: x.month - i * 7, by: "firm", failed: rand() < 0.3 }));
    if (rand() < 0.5) (x.buyerRecord ??= {}).player = { signed: Math.floor(rand() * 6), failed: Math.floor(rand() * 3) };
    if (rand() < 0.2) x.brokersOff = true;
  },
  // the holders' own records as events leave them: later generations with their people and heirs, needs owed on
  // dates (buyouts, an estate's tax and commission), an estate opened at a death or done, members gone, a manager
  // retired, a divorce, a partnership dissolved; a later anchor; the deeds' last trades
  // the town's index, cost and transfer tax, the desks' funding and losses
  holderBooksAll: (x) => {
    x.econ.indexRate = Math.max(0.25, x.econ.indexRate + rand() * 3 - 1.5);
    x.econ.costIdx *= 0.85 + rand() * 0.3;
    if (x.econ.gov?.policy) x.econ.gov.policy.transferRate = 0.01 + rand() * 0.02;
    for (const px of Object.values(x.econ.deskPx ?? {})) { px.fund += rand() - 0.5; for (const k in px.el) px.el[k] *= 0.5 + rand(); }
  },
  // the town's inflation and units, trades written on the deeds' logs, bases stepped up at deaths
  holderTaxAll: (x) => {
    x.econ.cpi = (x.econ.cpi ?? 1) * (0.8 + rand() * 0.6);
    x.econ.priceLevel = (x.econ.priceLevel ?? 1) * (0.7 + rand() * 0.6);
    const keys = Object.keys(parcels), m = x.month;
    x.propertyLog ??= {};
    for (let i = 0; i < 40; i++) {
      const b = keys[Math.floor(rand() * keys.length)];
      const log = (x.propertyLog[b] ??= []);
      log.push({ m: m - Math.floor(rand() * 90), kind: rand() < 0.7 ? "trade" : "delivered", amount: rand() < 0.85 ? Math.round(rand() * 3e7) : 0 });
    }
    const reg = E.register(x, parcels);
    x.holderLife ??= {};
    for (let i = 0; i < 25; i++) {
      const h = reg[Math.floor(rand() * reg.length)];
      const st = (x.holderLife[h.id] ??= { gen: 0 });
      const b = keys[Math.floor(rand() * keys.length)];
      (st.stepped ??= {})[b] = { m: m - Math.floor(rand() * 200), B: Math.round(rand() * 2e7), Dc: Math.round(rand() * 1e6) };
      if (rand() < 0.5) { const c = (x.comps ?? [])[Math.floor(rand() * (x.comps?.length ?? 0))]; if (c) (st.stepped ??= {})[c.bbl] = { m: c.m + (rand() < 0.5 ? 3 : -3), B: 1e6, Dc: 0 }; }
    }
  },
  // the town's index, cost and transfer tax, and the desks (holderBooksAll's)
  holderViewAll: (x) => PREP.holderBooksAll(x),
  // suites in make-ready (some untagged), space marketed for a while, holdings with no assessment, a trade growing or shrinking, anchors not yet opened
  // the player's deeds let (prepDeeds), tenants grown or shrunk, some on floors already, some with a taste kept; shell feet; firms looking
  leaseDeskAll: (x) => {
    prepDeeds(x);
    const K = ["office", "retail", "industrial"];
    for (const h of Object.values(x.holdings ?? {})) {
      for (const t of h.tenants) {
        if (rand() < 0.6) { t.staffSign = 10 + Math.floor(rand() * 90); t.staff = Math.round(t.staffSign * (0.4 + rand() * 1.4)); }
        if (rand() < 0.2) { t.floorLo = 1 + Math.floor(rand() * 3); t.floorHi = t.floorLo + Math.floor(rand() * 2); }
        if (rand() < 0.3) t.tasteU = rand() * 3 - 1;
        if (rand() < 0.3) t.bumpPct = rand() * 4;
        if (rand() < 0.4 && x.econ.seekers?.length) t.fid = x.econ.seekers[Math.floor(rand() * x.econ.seekers.length)].fid;
      }
      if (rand() < 0.3) h.shellSf = { [K[Math.floor(rand() * 3)]]: rand() * 20000 };
      if (rand() < 0.4) h.svcIdx = rand();
    }
    for (const k of x.econ.seekers ?? []) if (rand() < 0.3) k.since = x.month - Math.floor(rand() * 20);
  },
  // the desk's states (leaseDeskAll's), and the book a line is sized on: deeds appraised in an old January (the live
  // mark), this January, or at cost; mortgages and mezz; booked months; leases rolling inside the year, some on
  // notice; deposits; ground leases fixed, CPI and FMV; a fund and its deeds, owned and co-owned; a line drawn, at review
  creditAll: (x) => {
    PREP.leaseDeskAll(x);
    const m = x.month, y = Math.floor(m / 12);
    const loan = (bal) => ({ product: "harbor", principal: bal * 1.1, balance: bal, ratePct: 6, spread: 2, ioUntilM: m, amortYears: 30, maturityM: m + 60, monthlyPmt: bal * 0.0065, minDSCR: 1.25, maxLTV: 0.75, sweep: false, cleanQs: 0, originM: m - 20 });
    const live = rand() < 0.6;
    if (live) x.fund = { raisedM: m - 20, size: 5e7, uncalled: 3e7 * rand(), cash: 2e6 * rand(), called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0, investEndM: m + 30, lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 0.02, ...(rand() < 0.5 ? { gpAdvance: 3e5 * rand() } : {}) };
    const vals = {};
    for (const h of Object.values(x.holdings ?? {})) {
      const r = rand();
      if (r < 0.5) h.yrApprY = y - 1 - Math.floor(rand() * 3);
      else if (r < 0.7) { h.yrApprY = y; h.yrApprV = 1e6 + rand() * 3e7; }
      if (rand() < 0.5) h.loan = loan(h.costBasis * (0.2 + rand() * 0.5));
      if (rand() < 0.15) h.mezz = loan(h.costBasis * 0.1);
      if (rand() < 0.5) h.noi12 = Array.from({ length: 1 + Math.floor(rand() * 16) }, () => (rand() - 0.2) * 2e5);
      if (live && rand() < 0.2) h.fundOwned = true; else if (live && rand() < 0.15) h.fundShare = 0.2 + rand() * 0.6;
      if (rand() < 0.4) vals[h.bbl] = Math.round(h.costBasis * (0.6 + rand()));
      if (rand() < 0.3) h.boughtM = m - Math.floor(rand() * 30);
      for (const t of h.tenants) {
        if (rand() < 0.45) t.endM = m + 1 + Math.floor(rand() * 12);
        if (rand() < 0.1) t.nonRenewM = m - 2; else if (rand() < 0.08) t.leavingFor = "Elsewhere LLC";
        if (rand() < 0.05) t.defaulted = true;
        if (rand() < 0.4) t.deposit = Math.round(t.sf * t.rentPsf / 6);
      }
    }
    for (const g of Object.values(x.groundLeases ?? {})) {
      const r = rand();
      if (r < 0.35) { g.review = "fmv"; g.openRentYr = g.rentYr * 0.8; if (rand() < 0.5) g.fmvCapPct = 2 + rand() * 3; g.stepEveryM = 120 + Math.floor(rand() * 120); g.lastStepM = m - Math.floor(rand() * 100); g.endM = m + 50 + Math.floor(rand() * 900); }
      else if (r < 0.6) g.review = "cpi";
      if (rand() < 0.4) g.sf = 5e4 * rand();
    }
    if (rand() < 0.7) {
      const bal = 2e6 * rand();
      x.loc = { ...(x.loc ?? {}), balance: bal, drawnTotal: bal * 1.5, interestPaid: 1e4, ...(rand() < 0.5 ? { parked: bal * rand() } : {}), reviewM: m - Math.floor(rand() * 14), reviewVals: vals };
    }
    if (rand() < 0.3) x.cash = 2e5 * rand();
    if (rand() < 0.3) (x.sponsor ??= { events: [] }).events.push({ m: m - 5, kind: "seized", address: "x", amount: 1e6 });
  },
  // the line's books (creditAll's), then a line at review or not, migrated from a net-worth review, pinned to a
  // bank or not, drawn far over its limit or under it, months over already, cash short, idle or held back
  tickLoc: (x) => {
    PREP.creditAll(x);
    const m = x.month, u = rand();
    if (u < 0.25) { delete x.loc.reviewVals; if (rand() < 0.6) x.loc.reviewNw = 1e7; }
    else if (u < 0.45) x.loc.reviewM = m - 12 - Math.floor(rand() * 3);
    else if (u < 0.55) delete x.loc.reviewM;
    const banks = (x.lenders ?? []).filter((l) => l.kind === "bank");
    const v = rand();
    if (v < 0.3) delete x.loc.lender; else if (v < 0.5 && banks.length) x.loc.lender = banks[Math.floor(rand() * banks.length)].name;
    const w = rand();
    if (w < 0.3) { x.loc.balance = 2e7 + 3e8 * rand(); x.loc.drawnTotal = x.loc.balance; }
    else if (w < 0.4) { x.loc.balance = 0; if (rand() < 0.5) x.loc.lender = banks[0]?.name ?? "Gone Bank"; }
    if (rand() < 0.4) x.locOverMs = Math.floor(rand() * 4);
    const c = rand();
    if (c < 0.25) x.cash = -2e6 * rand(); else if (c < 0.5) x.cash = 5e7 * rand(); else if (c < 0.6) x.cash = 1e4;
    if (rand() < 0.3) x.loc.parked = x.loc.balance * rand();
    // just over the limit: by a crumb (the call clears), or with cash above next month's debt service to pay it back
    // (never a NaN: the JSON copy would carry it as null)
    const z = rand(), fin = (v, d) => (Number.isFinite(v) ? v : d);
    if (z < 0.2) { x.cash = 1e4; x.loc.balance = fin(E.locLimit(x, parcels), 0) + (rand() < 0.5 ? 500 : 3e5); }
    else if (z < 0.4) { x.cash = 1e4; x.loc.balance = fin(E.locLimit(x, parcels), 0) + 1e6; x.cash = fin(E.monthlyDebtService(x), 0) + 2e5 * rand(); }
    const d0 = Object.values(x.developments ?? {})[0];
    if (d0 && rand() < 0.4) for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.3) x.developments[h.bbl] = { ...JSON.parse(JSON.stringify(d0)), bbl: h.bbl };
  },
  // tickLoanAll's notes (every product, mezz, defaults, the record and standing), a facility on some deeds, and notes
  // just written on the sheet that would quote them again (the same loan: nothing to refinance)
  refiQuotesAll: (x) => {
    PREP.tickLoanAll(x);
    const m = x.month, hs = Object.values(x.holdings ?? {}).filter((h) => !h.fundOwned);
    for (const h of hs) {
      if (h.loan && rand() < 0.3) { h.loan.product = ["harbor", "savings", "pelican", "conduit", "harborFloat"][Math.floor(rand() * 5)]; h.loan.originM = m - Math.floor(rand() * 3); h.loan.maturityM = m + 30 + Math.floor(rand() * 60); delete h.loan.holder; if (rand() < 0.5) { h.loan.prepay = "stepdown"; h.loan.prepayUntilM = m + 30; } }
      if (rand() < 0.15) h.boughtM = m - 2;
    }
    if (hs.length >= 2 && rand() < 0.6) {
      const pool = hs.slice(0, 2 + Math.floor(rand() * 3)).map((h) => h.bbl);
      x.facility = { bbls: pool, balance: 5e6 + rand() * 3e7, drawn: 1e7, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: m - 10, maturityM: m + 40, ioUntilM: m, amortYears: 30, monthlyPmt: 6e4, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
    }
  },
  // the facility's states (its pool, some deeds gone), deeds with JV partners, syndicates, a fund owning and co-owning,
  // loans with every prepayment clause, and a record close to losing institutional standing
  exitPartsAll: (x) => {
    PREP.tickFacility(x);
    const m = x.month;
    for (const h of Object.values(x.holdings ?? {})) {
      const u = rand();
      if (!h.fundOwned && !h.fundShare && u < 0.2) h.jv = { partner: "Partner LP", share: 0.2 + rand() * 0.5, sinceM: m - 12, price: 1e6 };
      if (h.loan && rand() < 0.5) { h.loan.prepay = ["open", "stepdown", "yieldmaint"][Math.floor(rand() * 3)]; h.loan.prepayUntilM = m + Math.floor(rand() * 60) - 10; }
    }
    const hs = Object.values(x.holdings ?? {}).filter((h) => !h.fundOwned && !h.fundShare && !h.jv);
    if (hs.length && rand() < 0.5) { const b = hs[0].bbl; (x.syndications ??= {})[b] = { bbl: b, investor: "LP", formedM: m - 5, lpShare: 0.8, lpCommit: 1e6, lpCalled: 5e5, lpDist: 0, gpIn: 1e5, gpDist: 0, hurdles: [0.08], promotes: [0.2], lpBal: [5e5], gpBal: 1e5, lpCap: 5e5, gpCap: 1e5, pending: 0, tagged: 0, settled: 0, lpFlows: [] }; }
    x.sponsor ??= { events: [] };
    if (rand() < 0.5) x.sponsor.events.push({ m: m - 2, kind: "forced", address: "x", amount: 1e6 });
  },
  // the player's loans (tickLoanAll's), a facility, the line drawn; then the street's rows: some on deeds their firm
  // no longer owns, owned by another firm, or of a firm that failed; paper bought by the player or a firm; firms'
  // debt drifted up or down from their rows, line and jobs; the desks' class books stale or missing
  tickLedger: (x) => {
    PREP.refiQuotesAll(x);
    const m = x.month, rv = x.rivals ?? [], rows = Object.values(x.cityLoans ?? {});
    for (const row of rows) {
      const u = rand();
      if (u < 0.05) { const r = rv.find((q) => q.id === row.obligorId); if (r) r.bbls = r.bbls.filter((b) => b !== row.bbl); }
      else if (u < 0.08 && rv.length > 1) row.obligorId = rv[Math.floor(rand() * rv.length)].id;
      else if (u < 0.12) { (x.notes ??= []).push({ id: "nl" + row.bbl, bbl: row.bbl, address: "x", originator: row.lender, obligorId: row.obligorId, obligor: "x", face: row.balance, ratePct: 6, maturityM: m + 20, perf: "performing", boughtM: m - 1, basis: row.balance, collected: 0, mods: 0 }); }
      else if (u < 0.16 && rv.length) (x.rivalNotes ??= []).push({ bbl: row.bbl, firmId: rv[0].id, firm: rv[0].name, takeM: m - 1, face: row.balance });
      else if (u < 0.2) row.heldBy = "stale";
    }
    if (rand() < 0.3 && rv.length) rv[Math.floor(rand() * rv.length)].failedM = m - 1;
    for (const r of rv) { const u = rand(); if (u < 0.2) r.debt += 1e5 + rand() * 1e6; else if (u < 0.35) r.debt -= rand() * 5e5; else if (u < 0.4) r.debt += 0.5; }
    for (const l of x.lenders ?? []) { const u = rand(); if (u < 0.3) delete l.classBook; else if (u < 0.6) l.classBook = { office: 1, ghost: 5 }; }
    if (rand() < 0.3) delete x.cityLoans;
  },
  // notes the player owns on firms' buildings: performing (paying, maturing now, the building short of its coupon,
  // the firm rich or dry), not paying (filed or not, arrears, a firm able to reinstate or pay off), private paper
  // with its street row, a deed the firm has sold, a firm that failed, a building gone; never so far under water that
  // the firm hands over the keys (takeDeed is not ported)
  // serviceNotes' and takeRivalNotes' books, and offers on the sheet: lapsing this month or not, performing or in
  // default, on deeds of firms and of nobody, at asks a buyer meets or none does; firms that buy debt with money or not
  tickNotes: (x) => {
    PREP.serviceNotes(x);
    if (PREP.takeRivalNotes) PREP.takeRivalNotes(x);
    const m = x.month, rv = (x.rivals ?? []).filter((r) => r.bbls?.length);
    x.noteOffers = rv.slice(0, 8).map((r, i) => ({ id: `O${i}`, bbl: r.bbls[0], address: `${i} Main St`, lender: "First Harbor Bank", obligorId: rand() < 0.1 ? "gone" : r.id, obligor: r.name,
      face: 2e6 + rand() * 8e6, ratePct: 5 + rand() * 3, maturityM: m + 12 + Math.floor(rand() * 60), perf: i % 2 ? "performing" : "nonperforming",
      askPct: i % 2 ? 0.5 + rand() * 0.5 : 0.05 + rand() * 0.4, cure: rand() * 0.6, why: "x", offeredM: m - 2, expiresM: m + (rand() < 0.7 ? 0 : 2) }));
    for (const r of x.rivals ?? []) {
      if (r.mind && rand() < 0.5 && !r.mind.box.plans.includes("buy_debt")) r.mind.box.plans.push("buy_debt");
      if (rand() < 0.5) r.cash = 3e7 + rand() * 2e8;
    }
  },
  serviceNotes: (x) => {
    PREP.creditAll(x);
    const m = x.month, rv = (x.rivals ?? []).filter((r) => r.bbls?.length), me = x.firm?.short ?? "You";
    x.notes = [];
    let k = 0;
    for (const r of rv.slice(0, 12)) {
      for (const bbl of r.bbls.slice(0, 2)) {
        const rec = parcels[bbl];
        if (!rec || rec.class === "land" || !rec.bldgArea) continue;
        const v = E.markAsset(x, r, E.resolveRec(parcels, x, bbl) ?? rec).v;
        if (!(v > 0)) continue;
        const perf = rand() < 0.5 ? "performing" : "nonperforming";
        const face = Math.round(v * (perf === "performing" ? 0.2 + rand() * 1.1 : 0.05 + rand() * 0.25));
        const n = { id: `N${k++}`, bbl, address: rec.address, originator: "First Harbor Bank", obligorId: r.id, obligor: r.name, face, ratePct: 4 + rand() * 8,
          maturityM: m + (rand() < 0.3 ? 0 : 1 + Math.floor(rand() * 40)), perf, boughtM: m - 6, basis: Math.round(face * (0.5 + rand() * 0.6)), collected: 0, mods: 0 };
        if (perf === "nonperforming" && rand() < 0.4) { n.ratePct = 0.3 + rand(); n.face = Math.round(v * 0.03); n.basis = n.face; }
        // under water and not carrying its coupon: the keys (takeDeed)
        if (perf === "nonperforming" && rand() < 0.35) { n.face = Math.round(v * (1.2 + rand())); n.ratePct = 9 + rand() * 5; n.basis = Math.round(n.face * 0.6); }
        if (perf === "nonperforming") { if (rand() < 0.5) n.arrears = face * 0.02 * rand(); if (rand() < 0.4) { n.filedM = m - 2; n.saleM = m + 5; } if (rand() < 0.5) n.toldM = m - 3; }
        if (rand() < 0.25) { n.privateOriginated = true; (x.cityLoans ??= {})[bbl] = { bbl, lender: me, obligorId: r.id, balance: face, ratePct: n.ratePct, originM: m - 6, maturityM: n.maturityM, origValue: v, klass: rec.class, status: "current", heldBy: "player" }; }
        x.notes.push(n);
      }
      const u = rand();
      if (u < 0.25) r.cash = 1e3; else if (u < 0.5) r.cash = 5e8;
    }
    // (a building whose as-is value is NaN on a jittered market is not given a defaulted note: see RUST_PORT_PLAN's
    // TRAP on fund.rs log_books, which reads an in-month NaN as JSON's null)
    for (const n of x.notes) { const r = rv.find((q) => q.id === n.obligorId), rec = E.resolveRec(parcels, x, n.bbl); if (rec && !Number.isFinite(E.collateralAsIs(rec, x.econ, Math.max(0.15, Math.min(0.95, r?.occ ?? 0.6))))) { n.perf = "performing"; delete n.arrears; delete n.filedM; delete n.saleM; delete n.toldM; } }
    for (const n of x.notes) { const u = rand(); if (u < 0.08) { const r = rv.find((q) => q.id === n.obligorId); r.bbls = r.bbls.filter((b) => b !== n.bbl); } else if (u < 0.12) n.obligorId = "gone"; }
    if (rand() < 0.3 && rv.length) rv[0].failedM = m - 1;
    if (rand() < 0.2 && x.notes.length) x.notes[0].bbl = "9999999999";
  },
  // the line's book (creditAll's: the player's net worth), then firms stressed, dry or with a balloon inside six
  // months; liens already on their deeds (notes, the street's loans); asks open and lapsing (the borrower failed,
  // the deed sold, a lien since, none), sponsors cooling down; the volume bank shut or the window tight; the
  // player's cash and book from none to ample
  tickPrivateCredit: (x) => {
    PREP.creditAll(x);
    const m = x.month, rv = (x.rivals ?? []).filter((r) => r.bbls?.length);
    for (const r of rv) {
      const u = rand();
      if (u < 0.3) r.stressMs = 3 + Math.floor(rand() * 10); else if (u < 0.5) r.cash = 1e4; else if (u < 0.65) r.extendedTo = { [r.bbls[0]]: m + Math.floor(rand() * 9) - 1 };
      if (rand() < 0.2) r.aum = 1e9;
      if (rand() < 0.15) (x.privateQuoteCool ??= {})["ask:" + r.id] = m + 3;
      if (rand() < 0.2 && x.cityLoans && r.bbls[1]) delete x.cityLoans[r.bbls[1]];
    }
    x.privateAsks = rv.filter(() => rand() < 0.15).slice(0, 3).map((r, i) => ({ id: "P" + (i + 2), rivalId: rand() < 0.2 ? "gone" : r.id, rivalName: r.name, bbl: rand() < 0.3 ? "9999999999" : r.bbls[0],
      address: "1 Main St", face: 1e6, ratePct: 11, points: 0.02, termM: 12, ltv: 0.6, asIs: 2e6, why: "x", offeredM: m - 2, expiresM: m + (rand() < 0.7 ? 0 : 1) }));
    if (rand() < 0.3) for (const r of rv.slice(0, 2)) r.failedM = m - 1;
    if (rand() < 0.4) x.notes = rv.slice(0, 2).map((r, i) => ({ id: `n${i}`, bbl: r.bbls[0], address: "1 Main St", originator: "First Harbor Bank", obligorId: r.id, obligor: r.name,
      face: 5e6, ratePct: 6, maturityM: m + 30, perf: "performing", boughtM: m - 3, basis: 4e6, collected: 0, mods: 0, ...(i ? { privateOriginated: true } : {}) }));
    const al = (x.lenders ?? []).find((l) => l.name === "Alden Savings & Trust");
    if (al && rand() < 0.3) { if (rand() < 0.5) al.appetite = 0.1; else al.failedM = m - 1; }
    if (rand() < 0.3) x.econ.creditIdx = 0.6 + rand() * 0.2;
    const c = rand();
    x.cash = c < 0.2 ? 1e5 : c < 0.35 ? 8e5 + rand() * 2e5 : c < 0.7 ? 2e7 + rand() * 2e8 : x.cash;
    // an ask whose deed is still the firm's and still free of liens: nobody wrote it
    for (const a of x.privateAsks) if (rand() < 0.5 && a.rivalId !== "gone") { delete x.cityLoans?.[a.bbl]; x.notes = (x.notes ?? []).filter((n) => n.bbl !== a.bbl); if (x.holdings?.[a.bbl]) x.holdings[a.bbl].loan = null; }
    if (rand() < 0.3) x.nextPrivateAskId = 40;
  },
  // tickLoanAll's notes, default files on many (senior or junior, in forbearance or not, opened lately or long ago),
  // some already held by a firm; desks under pressure or not (capital cut), a debt fund with room or none; firms that
  // buy debt with money (or not, stressed, failed), the player's own name among them
  maybeSellYourLoan: (x) => {
    PREP.tickLoanAll(x);
    const m = x.month;
    x.workouts = {};
    for (const h of Object.values(x.holdings ?? {})) {
      if (!h.loan) continue;
      if (rand() < 0.15) { h.loan.holder = rand() < 0.5 ? "Gotham Note Partners" : ""; }
      if (rand() < 0.6) x.workouts[h.bbl] = { bbl: h.bbl, lender: "First Harbor Bank", startM: m - Math.floor(rand() * 8), stage: ["notice", "foreclosure", "forbearance"][Math.floor(rand() * 3)], cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 0, ...(rand() < 0.15 ? { junior: true } : {}) };
    }
    for (const l of x.lenders ?? []) { const u = rand(); if (u < 0.35) l.capital = l.capital * (0.1 + rand() * 0.4); else if (u < 0.4) l.failedM = m - 1; }
    for (const r of x.rivals ?? []) {
      if (r.mind && rand() < 0.5 && !r.mind.box.plans.includes("buy_debt")) r.mind.box.plans.push("buy_debt");
      const u = rand();
      if (u < 0.5) r.cash = 5e7 + rand() * 3e8; else if (u < 0.6) r.stressMs = 2; else if (u < 0.65) r.failedM = m - 1;
    }
  },
  // the tape's listings in private windows: a firm's quiet call closing or not, a broker's early look closing, still
  // open or never set, on a deed in talks or owned or neither, from a broker with a relationship on file or none
  // tapeTalkAll: the last print a trade on a listing of this month (its round closes on it), a receiver's listing
  // with its book and surplus, a firm's voluntary listing at its reserve, and the firms' talks of reviewTape's PREP
  tapeTalkAll: (x) => {
    PREP.reviewTape(x);
    const lis = x.listings ?? [], m = x.month;
    if (!lis.length) return;
    const ev = x.why?.ev?.at(-1), pr = (x.capTape ?? []).at(-1);
    const bld = lis.find((l) => parcels[l.bbl]?.class !== "land" && parcels[l.bbl]?.bldgArea > 0);
    if (ev && pr && bld) x.capTape.push({ ...pr, m, bbl: bld.bbl, kind: "t", why: ev.id });
    const lenders = (x.lenders ?? []).map((l) => l.name);
    lis.forEach((li, i) => {
      if (i % 5 === 0 && lenders.length) {
        li.receiverFor = lenders[i % lenders.length]; li.reoBook = li.ask * (0.5 + rand()); li.reoLoss = li.ask * rand() * 0.3; if (rand() < 0.5) li.reoShare = 0.5 + rand() * 0.5;
        li.reoSurplus = { claim: li.ask * (0.5 + rand() * 0.5), juniors: [{ to: "player", amt: li.ask * 0.1 }, { to: `firm:${x.rivals[0].id}`, amt: li.ask * 0.1 }], owner: rand() < 0.5 ? `bank:${lenders[0]}` : "firm:gone" };
      }
      if (rand() < 0.2) li.distress = true;
    });
    // offers standing this month: the best firm on each deed
    for (const n of Object.values(x.negs ?? {})) if (n.buyer.k === "firm" && n.state === "open" && rand() < 0.6) n.offers.push({ m, by: "buyer", price: Math.round(1e6 + rand() * 9e6) });
  },
  // the tape's talks: firms in talks on listings (open with the seller's word standing, final, over the ask; walked
  // past their limit or for a pursuit; on an earlier listing of the deed; closed), firms over their team's talks
  // (approaches held, idle talks), your own talk open with or without the cash for its deposit, numbers signed under
  // the old best and final, a firm's deed listed short of its loan, half-built lots, voluntary listings at their
  // reserve past premarketing, first looks, a deed under contract to you, talks on a listing gone. While the settle
  // is the firms session's (tapetalk.rs `settle`), every ask and read is lifted out of the firms' reach in the
  // states this PREP makes, so no firm's accept reaches it.
  reviewTape: (x) => {
    const m = x.month, lis = x.listings ?? [], negs = (x.negs ??= {}), talks = (x.talks ??= {});
    const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    if (!firms.length || !lis.length) return;
    // the talks the game had on the listings stood at their old asks: gone with them
    for (const [id, n] of Object.entries(negs)) if (n.via === "listing") delete negs[id];
    const fid = (i) => firms[i % firms.length].id;
    const fneg = (bbl, id, A0, o) => ({ id: `${bbl}|firm:${id}`, bbl, via: "listing", buyer: { k: "firm", id }, seller: { k: "holder", id: "owner" }, openedM: m - 2, t0: m - 2, T: m + 4, clock: "listing", A0, offers: [], state: "open", priv: { F: 0, L: 0, G: 0, W: A0 * (0.5 + rand() * 0.6), b0: A0 * 0.6 }, ...o });
    const loans = (x.cityLoans ??= {});
    lis.forEach((li, i) => {
      li.ask = Math.round((2e9 + rand() * 3e9) / 1000) * 1000;
      li.read = Math.round(li.ask * (1.5 + rand()));
      li.listedM = Math.min(li.listedM, m - 1 - Math.floor(rand() * 4));
      li.expiresM = m + 3 + Math.floor(rand() * 6);
      delete li.final; delete li.earlyUntilM; delete li.halfBuilt;
      const b = li.bbl, k = i % 11, A0 = li.ask;
      const said = (p, o) => ({ m: m - 1, by: "seller", price: Math.round(p), ...o });
      const bid = (p, mm = m - 1) => ({ m: mm, by: "buyer", price: Math.round(p) });
      if (k === 0) {
        negs[`${b}|firm:${fid(i)}`] = fneg(b, fid(i), A0, { offers: [bid(A0 * 0.5), said(A0 * 0.95)] });
        // a firm at its horizon with no offer this month: it walks at its limit today
        negs[`${b}|firm:${fid(i + 5)}`] = fneg(b, fid(i + 5), A0, { T: m, offers: [bid(A0 * 0.4)] });
      }
      else if (k === 1) { negs[`${b}|firm:${fid(i)}`] = fneg(b, fid(i), A0, { offers: [bid(A0 * 0.6), said(A0 * 0.9, { final: true })] }); if (rand() < 0.5) li.expiresM = m + 2; }
      else if (k === 2) negs[`${b}|firm:${fid(i)}`] = fneg(b, fid(i), A0, { offers: [bid(A0 * 0.7), said(A0 * 1.1)] });
      else if (k === 3) negs[`${b}|firm:${fid(i)}`] = fneg(b, fid(i), A0, { state: "walked", why: rand() < 0.5 ? "past-limit" : "pursuit", offers: [bid(A0 * 0.5)] });
      else if (k === 4) { negs[`${b}|firm:${fid(i)}`] = fneg(b, fid(i), A0, { t0: li.listedM - 5, openedM: li.listedM - 5, offers: [bid(A0 * 0.5)] }); negs[`${b}|firm:${fid(i + 1)}`] = fneg(b, fid(i + 1), A0, { state: "closed" }); }
      else if (k === 5) {
        // your talk: an offer this month, the cash for its deposit or not
        talks[b] = { bbl: b, sellerKind: "local", sellerName: "the owner", yourPrice: A0 * 0.8, theirPrice: A0, round: 1, maxRounds: 3, openedM: m - 2, note: "" };
        negs[`${b}|player`] = { id: `${b}|player`, bbl: b, via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "h1" }, openedM: m - 2, t0: m - 2, T: m + 4, clock: "listing", A0, offers: [said(A0, { m: m - 2 }), bid(rand() < 0.5 ? A0 * 1.01 : A0 * 0.8, m)], state: "open", priv: { F: 0, L: 0, G: 0, rho: A0 } };
      }
      else if (k === 6) li.final = { m: m - (rand() < 0.8 ? 1 : 3), first: A0, ...(rand() < 0.9 ? { lost: A0 * 0.9 } : {}), firmId: rand() < 0.9 ? fid(i) : "gone", px: Math.round(A0 * (0.05 + rand() * 0.2)) };
      else if (k === 7) {
        // a firm's deed listed short of its loan: the lender's floor
        const owner = firms.find((r) => r.bbls.includes(b)) ?? firms[i % firms.length];
        if (!owner.bbls.includes(b)) owner.bbls.push(b);
        li.reserve = Math.round(li.ask * 0.8);
        loans[b] = { bbl: b, lender: "Alden Savings & Trust", obligorId: owner.id, balance: li.ask * (1 + rand() * 4), ratePct: 4 + rand() * 6, originM: m - 40, maturityM: m + 40, origValue: li.ask, klass: "income", status: "current", ...(loans[b] ?? {}), obligorId: owner.id, balance: li.ask * (1 + rand() * 4) };
      }
      else if (k === 8) { li.halfBuilt = { use: "office", sf: 5e4, floors: 5, progress: 0.4, costToComplete: 8e6 }; const pr = parcels[b]; if (pr && (pr.class === "land" || !(pr.bldgArea > 0))) li.ask = Math.round(li.ask / (100 + rand() * 900)); }
      else if (k === 9) { li.sellerId = fid(i); li.reason = "voluntary"; li.reserve = li.ask - Math.floor(rand() * 2) * 400; delete li.receiverFor; if (rand() < 0.3) li.listedM = m; }
      else if (rand() < 0.5) li.earlyUntilM = m + 1; else talks[b] = { bbl: b, sellerKind: "local", sellerName: "the owner", yourPrice: A0, theirPrice: A0, round: 1, maxRounds: 1, openedM: m - 1, note: "", agreed: true, agreedPrice: A0, closeByM: m + 2, deposit: 1e5 };
      // a second firm in the room with a standing offer
      if (rand() < 0.4) negs[`${b}|firm:${fid(i + 3)}`] = fneg(b, fid(i + 3), A0, { offers: [bid(A0 * 0.6), said(A0 * (0.8 + rand() * 0.4))] });
    });
    // a firm over its team's talks: a small team, approaches held, idle talks on listings it is not in this month
    const f0 = firms[0];
    f0.team = { acq: 1, N: 1, slots: 1, L: 1, sizedM: m };
    for (let j = 0; j < 4; j++) { const b = `${lis[j % lis.length].bbl}`; negs[`${b}9|firm:${f0.id}`] = fneg(`${b}9`, f0.id, 1e6, { via: "approach", clock: "owner", T: m + 6 }); }
    lis.forEach((li, i) => { if (i % 3 === 0 && !negs[`${li.bbl}|firm:${f0.id}`]) negs[`${li.bbl}|firm:${f0.id}`] = fneg(li.bbl, f0.id, li.ask, { offers: [bid0(li.ask, m)], priv: { F: 0, L: 0, G: 0, W: li.ask * rand(), b0: 1 } }); });
    function bid0(a, mm) { return { m: mm - 1, by: "buyer", price: Math.round(a * 0.3) }; }
    // talks on a listing gone
    negs[`9999999999|firm:${fid(1)}`] = fneg("9999999999", fid(1), 1e6, {});
    // a place on a team worth something elsewhere last month
    for (const r of firms) if (rand() < 0.3) r.forgone = { m: m - 1, v: 1e6 };
    // your deposits: cash for them, or none and the line drawn
    if (rand() < 0.3) { x.cash = 0; if (x.loc) x.loc.balance = 5e9; } else x.cash = Math.max(x.cash, 3e8);
  },
  tickEarlyLooks: (x) => {
    const m = x.month;
    const vias = ["Hollis & Crane", "Marlowe Realty", "Gone Brokers"];
    x.brokerRel = { "Hollis & Crane": { name: "Hollis & Crane", fees: 1e5, lastFeeM: m - 5, ignores: 1 }, "Marlowe Realty": { name: "Marlowe Realty", fees: 0, lastFeeM: m - 20, ignores: 0 } };
    const owned = Object.keys(x.holdings ?? {});
    for (const li of x.listings ?? []) {
      const u = rand();
      if (u < 0.25) { li.quietFrom = "firm-x"; li.earlyUntilM = m - 1 + Math.floor(rand() * 3); }
      else if (u < 0.75) { li.via = vias[Math.floor(rand() * 3)]; li.earlyUntilM = m - 1 + Math.floor(rand() * 3); }
      else if (u < 0.85) li.via = vias[0];
      if (rand() < 0.15) (x.talks ??= {})[li.bbl] = { bbl: li.bbl, sellerKind: "local", sellerName: "an owner", yourPrice: 1e6, theirPrice: 1.2e6, round: 1, maxRounds: 4, openedM: m - 1, note: "" };
    }
    if (owned.length && x.listings?.length) { x.listings[0].bbl = owned[0]; x.listings[0].via = vias[0]; x.listings[0].earlyUntilM = m; }
  },
  // the line's book (creditAll's) and a facility on two or more of the deeds (one gone): floating or fixed, inside
  // its first year or not, interest-only or amortising, sized under or over the pool, current or months in arrears,
  // breached, swept, at or past maturity (called a year ago or not), accelerated in the last months (by the old
  // covenant clock or for arrears); cash and the line short or ample
  tickFacility: (x) => {
    PREP.creditAll(x);
    const m = x.month, hs = Object.values(x.holdings ?? {}).filter((h) => !h.fundOwned);
    if (hs.length < 2) return;
    const pool = hs.filter(() => rand() < 0.7).map((h) => h.bbl);
    if (pool.length < 2) pool.push(hs[0].bbl, hs[1].bbl);
    if (rand() < 0.3) pool.push("9999999999");
    const worth = pool.reduce((a, b) => a + (x.holdings[b]?.costBasis ?? 0), 0);
    const ids = ["harbor", "savings", "pelican", "conduit", "harborFloat", "agencyArm"], id = ids[Math.floor(rand() * ids.length)];
    const P = E.PRODUCTS.find((p) => p.id === id), bal = Math.round(worth * (0.2 + rand() * 0.7)), rate = 4 + rand() * 4;
    x.facility = { bbls: [...new Set(pool)], balance: bal, drawn: bal, ratePct: rate, lender: P.lender, productId: id, originM: m - Math.floor(rand() * 30),
      maturityM: m + (rand() < 0.45 ? -Math.floor(rand() * 14) : 1 + Math.floor(rand() * 40)), ioUntilM: m + (rand() < 0.5 ? 6 : -6), amortYears: 30,
      monthlyPmt: Math.round(bal * rate / 1200), minDSCR: 1 + rand() * 0.5, maxLTV: 0.4 + rand() * 0.4, recourse: rand() < 0.6 };
    const f = x.facility;
    if (P.floating || rand() < 0.2) { f.floating = true; f.spread = 1 + rand() * 3; f.bench = rand() < 0.7 ? "short" : "long"; }
    if (rand() < 0.3) f.arrearsMs = Math.floor(rand() * 13);
    if (rand() < 0.3) { f.breachedSince = m - (rand() < 0.3 ? 12 : Math.floor(rand() * 20)); f.sweep = true; }
    if (rand() < 0.3) { f.noticedM = m - Math.floor(rand() * 14); f.sweep = true; }
    if (rand() < 0.2) { f.accelM = m - Math.floor(rand() * 3); if (rand() < 0.5) f.accelWhy = rand() < 0.5 ? "arrears" : "maturity"; }
    const c = rand();
    if (c < 0.25) { x.cash = -1e6 * rand(); x.loc.balance = 5e8; x.loc.drawnTotal = 5e8; } else if (c < 0.5) x.cash = 5e7 + 1e8 * rand();
    // one story per state: a small pool balance at maturity (renewed; its fees financed or wired, or short), the
    // eleventh month unpaid, a breach with the cash to cure it (all of it when the pool earns nothing), a year in
    // breach with no cash, a swept pool earning more than its payment
    const story = Math.floor(rand() * 7);
    if (story < 5) { delete f.accelM; delete f.accelWhy; }
    if (story === 0 || story === 4) {
      // a pool of the deeds that earn (value.ts ownedHoldingNoiYr on the copy), so the desks size it
      const earning = hs.map((h) => [h.bbl, E.ownedHoldingNoiYr(x, parcels, h)]).filter(([, n]) => Number.isFinite(n) && n > 0).sort((p, q) => q[1] - p[1]).slice(0, 2 + Math.floor(rand() * 4));
      if (earning.length >= 2) { f.bbls = earning.map(([b]) => b); f.balance = f.drawn = Math.round(earning.reduce((a, [, n]) => a + n, 0) * (2 + rand() * 6)); f.monthlyPmt = Math.round(f.balance * rate / 1200); }
    }
    if (story === 0) {
      f.maturityM = m; delete f.noticedM;
      if (rand() < 0.5) {
        x.cash = 0; x.loc.balance = 5e8; x.loc.drawnTotal = 5e8;
        // the balance at the best desk's own base: it writes the balance and no more, so its fees must be wired
        const qs = E.facilityQuotes(x, parcels, f.bbls.filter((b) => x.holdings[b])).filter((q) => q.available && q.base > 0);
        if (qs.length && rand() < 0.7) { f.balance = f.drawn = Math.max(...qs.map((q) => q.base)); f.monthlyPmt = Math.round(f.balance * rate / 1200); }
      }
    }
    else if (story === 1) { f.arrearsMs = 11; x.cash = -1e6; x.loc.balance = 5e8; x.loc.drawnTotal = 5e8; }
    else if (story === 2) { f.originM = m - 20; f.maxLTV = 0.05; f.maturityM = m + 30; delete f.arrearsMs; x.cash = 1e9; if (rand() < 0.5) for (const b of f.bbls) if (x.holdings[b]) x.holdings[b].noi12 = [-5e4]; }
    else if (story === 3) { f.originM = m - 30; f.maxLTV = 0.05; f.minDSCR = 9; f.breachedSince = m - 12; f.sweep = true; f.maturityM = m + 30; delete f.arrearsMs; x.cash = 0; x.loc.balance = 5e8; x.loc.drawnTotal = 5e8; }
    else if (story === 4) { f.sweep = true; f.maturityM = m + 30; f.balance = f.drawn = Math.round(f.balance * 0.3); f.monthlyPmt = Math.round(f.balance * rate / 1200); x.cash = 2e7; delete f.arrearsMs; }
    // the receiver's sale (facility.ts accelerate past its grace): accelerated three months back or more; a pool
    // worth far more than the balance (the lien satisfied, deeds released, a surplus) or far less (a shortfall,
    // recourse or the lender's loss); a street rich enough to outbid the credit bid, or not
    if (story >= 5) {
      // (a quarter still in the grace months, at the default rate)
      f.accelM = m - (rand() < 0.25 ? Math.floor(rand() * 3) : 3 + Math.floor(rand() * 4));
      const v = rand();
      if (v < 0.35) { f.balance = f.drawn = Math.round(worth * 0.02) + 1e5; } else if (v < 0.7) { f.balance = f.drawn = Math.round(worth * 3 + 5e7); }
      if (rand() < 0.5) for (const r of x.rivals ?? []) r.cash = Math.abs(r.cash) * 10 + 5e7;
      if (rand() < 0.3) for (const b of f.bbls) if (x.holdings[b]) (x.groundLeases ??= {})[b] = { bbl: b, startM: m - 20, endM: m + 900, rentYr: 2e5, stepPct: 0.1, stepEveryM: 60, lastStepM: m - 20, tenant: "a church" };
      if (rand() < 0.3) for (const b of f.bbls) if (x.holdings[b]) (x.workouts ??= {})[b] = { bbl: b, lender: f.lender, startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
    }
  },
  // a firm underwater: the clock's months (3, 6 and more, two years), a sandbox, cash short with the line's room and
  // without, deeds to seize (on file and not, a loan the firm can pay, syndicated, a JV's, the fund's and co-owned;
  // senior and mezz, recourse and not; pledged to the facility; a leased fee; deposits), only jobs in the ground, nothing
  insolvencyMonth: (x) => {
    const m = x.month;
    prepMark(x);
    const u = rand();
    x.cash = u < 0.15 ? 1e5 : -(10 ** (4 + rand() * 4));
    x.insolventMs = [0, 2, 5, 6, 9][Math.floor(rand() * 5)];
    x.underwaterMs = rand() < 0.15 ? 23 : x.insolventMs;
    if (rand() < 0.1) x.setup = { v: 1, field: "standard", inherit: 0, home: "any", ...(x.setup ?? {}), sandbox: true };
    if (rand() < 0.5) x.loc.balance = 5e8;
    const loan = (bal) => ({ product: ["savings", "harbor", "cordage"][Math.floor(rand() * 3)], principal: bal, balance: bal, ratePct: 6, spread: 2, ioUntilM: 0, amortYears: 30,
      maturityM: m + 60, monthlyPmt: [1e3, 5e4, 5e7][Math.floor(rand() * 3)], minDSCR: 1.25, maxLTV: 0.75, sweep: false, cleanQs: 0, originM: m - 30, ...(rand() < 0.4 ? { recourse: true } : {}) });
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.6) h.loan = loan(h.costBasis * [0.3, 0.9, 1.6][Math.floor(rand() * 3)]); else if (rand() < 0.5) h.loan = null;
      if (rand() < 0.3) h.mezz = { ...loan(2e6), product: "mezz", ratePct: 11 };
      if (rand() < 0.2) (x.workouts ??= {})[h.bbl] = { bbl: h.bbl, lender: "First Harbor Bank", startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
      if (rand() < 0.15) (x.groundLeases ??= {})[h.bbl] = { bbl: h.bbl, startM: m - 20, endM: m + 900, rentYr: 2e5, stepPct: 0.1, stepEveryM: 60, lastStepM: m - 20, tenant: "a church" };
    }
    // a deed bought cheap (a gain to tax), a facility over every deed, a rich street that bids, a job that owes more than it is worth
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.3) h.costBasis = 1e5;
    if (rand() < 0.4) x.facility = { bbls: Object.keys(x.holdings ?? {}), balance: 4e7, drawn: 4e7, ratePct: 6.5, lender: "First Harbor Bank", productId: "x", originM: 0, maturityM: m + 60,
      ioUntilM: 0, amortYears: 30, monthlyPmt: 2e5, minDSCR: 1.25, maxLTV: 0.65, recourse: false };
    if (rand() < 0.4) { for (const r of x.rivals ?? []) r.cash = Math.abs(r.cash) * 10 + 5e7; x.cash = -1e4; for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.7) h.loan = null; }
    for (const d of Object.values(x.developments ?? {})) if (rand() < 0.4) d.loanBalance = 1e9;
    // a large building of the firm's own, unencumbered or lightly: the auction has bidders, some deeds sold at a gain
    const h0 = Object.values(x.holdings ?? {})[0], keys = Object.keys(parcels);
    if (h0 && rand() < 0.5) {
      const big = [...keys].filter((b) => parcels[b].class !== "land" && !x.holdings[b]).sort((a, c) => (parcels[c].bldgArea ?? 0) - (parcels[a].bldgArea ?? 0))[Math.floor(rand() * 40)];
      x.holdings[big] = { ...structuredClone(h0), bbl: big, tenants: [], loan: rand() < 0.5 ? null : loan(2e6), costBasis: rand() < 0.5 ? 1e5 : 5e8, boughtM: m - 40, yrApprY: Math.floor(m / 12), yrApprV: 3e7 + rand() * 3e7 };
      delete x.holdings[big].mezz; delete x.syndications?.[big]; delete x.holdings[big].jv; delete x.holdings[big].fundOwned; delete x.holdings[big].fundShare;
      if (rand() < 0.3) (x.workouts ??= {})[big] = { bbl: big, lender: "First Harbor Bank", startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
      if (rand() < 0.6) (x.groundLeases ??= {})[big] = { bbl: big, startM: m - 20, endM: m + 900, rentYr: 2e5, stepPct: 0.1, stepEveryM: 60, lastStepM: m - 20, tenant: "a church" };
      if (rand() < 0.4) { x.loc.balance = 5e8; delete x.fund; }
      if (rand() < 0.4) for (const [b, h] of Object.entries(x.holdings)) (x.workouts ??= {})[b] = { bbl: b, lender: "First Harbor Bank", startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
    }
    const r = rand();
    if (r < 0.15) { for (const b of Object.keys(x.holdings ?? {})) if (!x.developments?.[b]) delete x.holdings[b]; }
    else if (r < 0.25) { x.holdings = {}; x.developments = {}; }
    if (rand() < 0.1) x.gameOver = null;
  },
  // tickLoanAll's notes, and a default file on many of them: every cause and stage, senior or junior, matured or
  // not (an extension spent or not), serviced for months, due now or later, in its sixth month, a fund or a firm
  // that bought the paper, desks healthy, stretched or failed, the building's last year covering its coupon or not;
  // a file on a deed no longer held
  tickWorkouts: (x) => {
    PREP.tickLoanAll(x);
    const m = x.month, causes = ["arrears", "balloon", "covenant"], stages = ["notice", "forbearance", "foreclosure"];
    const names = (x.lenders ?? []).map((l) => l.name).concat(["Gotham Note Partners", x.rivals?.[0]?.name ?? "A Firm"]);
    for (const h of Object.values(x.holdings ?? {})) {
      if (!h.loan && !h.mezz) continue;
      if (rand() < 0.6) {
        const junior = !!h.mezz && h.mezz.balance > 0 && rand() < 0.4;
        (x.workouts ??= {})[h.bbl] = { bbl: h.bbl, lender: names[Math.floor(rand() * names.length)], startM: m - Math.floor(rand() * 13), stage: stages[Math.floor(rand() * 3)],
          cause: causes[Math.floor(rand() * 3)], cure: 1e5 * rand(), decideM: m + Math.floor(rand() * 5) - 2, asks: Math.floor(rand() * 2), missedMs: 0,
          ...(junior ? { junior: true } : {}), ...(rand() < 0.4 ? { servicing: true, servicedMs: Math.floor(rand() * 14) } : {}), ...(rand() < 0.5 ? { accrued: 5e4 * rand() } : {}),
          ...(rand() < 0.3 ? { saleM: m + 3 } : {}) };
      }
      const L = h.loan;
      if (L) {
        if (rand() < 0.4) L.maturityM = m - Math.floor(rand() * 20);
        if (rand() < 0.3) L.extensions = 1;
        if (rand() < 0.3) L.sweep = false;
        if (rand() < 0.3 && names.length) L.holder = names[Math.floor(rand() * names.length)];
      }
      if (rand() < 0.6) h.hist = [[m - 1, 0, 0, (rand() - 0.2) * 1e6]];
    }
    // files that run their course: a year serviced on a covenant or arrears file, a balloon a year past maturity
    // with its coupon covered and nobody servicing it, a notice window due with the cure out of reach but the
    // coupon not, a fund holding the paper it bought (loan-to-own)
    const funds = (x.lenders ?? []).filter((l) => l.kind === "fund").map((l) => l.name);
    for (const w of Object.values(x.workouts ?? {})) {
      const h = x.holdings[w.bbl], L = w.junior ? h?.mezz : h?.loan;
      if (!L) continue;
      const u = rand();
      if (u < 0.15) { w.cause = rand() < 0.5 ? "covenant" : "arrears"; w.stage = "notice"; w.servicing = true; w.servicedMs = 11; L.maturityM = m + 24; L.sweep = true; }
      else if (u < 0.3) { w.cause = "balloon"; w.stage = rand() < 0.5 ? "notice" : "forbearance"; delete w.servicing; L.maturityM = m - 12 - Math.floor(rand() * 6); L.extensions = rand() < 0.5 ? 1 : 0; }
      else if (u < 0.45) { w.cause = rand() < 0.5 ? "covenant" : "balloon"; w.stage = "notice"; w.decideM = m; delete w.servicing; L.balance = 5e9; L.monthlyPmt = 1e3; L.maturityM = m + 24; L.sweep = true; w.startM = m - 6 * Math.floor(rand() * 3); }
      else if (u < 0.55) { w.cause = "balloon"; w.stage = "foreclosure"; L.maturityM = m - 13; L.monthlyPmt = 1e3; L.balance = 5e9; L.extensions = rand() < 0.5 ? 1 : 0; }
      if (rand() < 0.15 && funds.length) { w.lender = funds[Math.floor(rand() * funds.length)]; L.holder = w.lender; }
    }
    if (rand() < 0.4) x.cash = 2e7 + 3e7 * rand();
    if (rand() < 0.3) (x.workouts ??= {})["9999999999"] = { bbl: "9999999999", lender: "First Harbor Bank", startM: m, stage: "notice", cause: "arrears", cure: 1, decideM: m, asks: 0, missedMs: 0 };
    for (const l of x.lenders ?? []) { const u = rand(); if (u < 0.2) l.capital = l.book * 0.02; else if (u < 0.35) l.delinquent = 0.1; }
    for (const k of Object.keys(x.lenderRel ?? {})) if (rand() < 0.5) x.lenderRel[k] = Math.floor(rand() * 100);
  },
  reinstateFundedForeclosures: (x) => {
    PREP.tickWorkouts(x);
    for (const w of Object.values(x.workouts ?? {})) if (rand() < 0.7) w.stage = "foreclosure";
  },
  // the line's books (creditAll's), then every kind of note: floating (its cap expiring, off the short index), fixed,
  // interest-only or amortising, on its holiday or not, a desk that tests LTV or not, held by a firm; appraised long
  // ago or never; swept, a clean quarter in, a breach of 23 months, arrears of two, a crumb left; a coverage or an LTV
  // breach, curable or not, cash to cure it or none, cures switched off; filed and in foreclosure (senior or junior);
  // mezz floating, maturing, behind, retired; on a quarter's test month or a year's turn
  // tickLoanAll's notes, and the deeds' month around them: a renovation due, a leased fee, a JV partner (a month
  // in surplus or short), a lease-up reserve to draw or to close (shell floors left or not), the trailing books full
  // (noi12, cfHistory, a century of quarters), a quarter's month or not; the line drawn or not
  holdingsMonth: (x) => {
    PREP.tickLoanAll(x);
    const m = x.month;
    if (rand() < 0.5) x.month = m - (m % 3);
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.15) h.renovatingUntilM = x.month - Math.floor(rand() * 2);
      if (rand() < 0.2 && !h.fundOwned && !h.fundShare) h.jv = { partner: "Partner LP", share: 0.2 + rand() * 0.3, sinceM: m - 12, price: 1e6 };
      if (h.loan && rand() < 0.4) h.loan.leaseUpRoom = rand() < 0.1 ? 0.4 : 1e4 + rand() * 1e6;
      if (rand() < 0.3) h.shellSf = { office: 1000 + rand() * 5000 }; else if (rand() < 0.5) delete h.shellSf;
      if (rand() < 0.3) h.noi12 = Array.from({ length: 12 }, () => (rand() - 0.2) * 2e5);
      if (rand() < 0.3) h.cfHistory = Array.from({ length: 40 }, () => Math.round((rand() - 0.3) * 1e5));
      if (rand() < 0.2) h.hist = Array.from({ length: 400 }, (_, i) => [m - 1200 + 3 * i, 900, 3000, 1e6]);
      if (rand() < 0.2) for (const t of h.tenants) if (rand() < 0.5) t.freeUntilM = x.month + 1 + Math.floor(rand() * 6);
    }
    for (const g of Object.values(x.groundLeases ?? {})) if (x.holdings?.[g.bbl] && rand() < 0.5) x.holdings[g.bbl].groundLeased = true;
  },
  // creditAll's book with the facility on some deeds (tickFacility's PREP where it has one), the account overdrawn or
  // not, the line paying the notes already or not
  debtClaims: (x) => {
    (PREP.tickFacility ?? PREP.creditAll)(x);
    const c = rand();
    if (c < 0.4) x.cash = -2e6 * rand(); else if (c < 0.6) x.cash = 1e5 * rand();
    if (x.loc && rand() < 0.5) x.loc.payingNotes = true;
  },
  tickLoanAll: (x) => {
    PREP.creditAll(x);
    x.month += Math.floor(rand() * 13);
    const m = x.month;
    const ids = ["harbor", "savings", "pelican", "conduit", "harborFloat", "agencyArm", "cordage", "land", "miniperm", "private", "nosuch", "float"];
    const loan = (bal) => {
      const id = ids[Math.floor(rand() * ids.length)];
      const L = { product: id, principal: bal * 1.1, balance: bal, ratePct: 4 + rand() * 4, spread: 1 + rand() * 3, ioUntilM: m + (rand() < 0.5 ? 6 : -6), amortYears: 30,
        maturityM: m + 1 + Math.floor(rand() * 60), monthlyPmt: bal * 0.006, minDSCR: rand() < 0.15 ? 0 : 1 + rand() * 0.4, maxLTV: 0.3 + rand() * 0.6,
        sweep: rand() < 0.3, cleanQs: Math.floor(rand() * 2), originM: m - Math.floor(rand() * 30) };
      if (rand() < 0.3) L.floating = rand() < 0.8;
      if (rand() < 0.3) L.bench = rand() < 0.5 ? "short" : "long";
      if (rand() < 0.3) L.cap = { strike: 2 + rand() * 4, expiresM: m - 1 + Math.floor(rand() * 3) };
      if (rand() < 0.3) L.holidayUntilM = m + Math.floor(rand() * 6) - 3;
      if (rand() < 0.2) L.breachMs = 20 + Math.floor(rand() * 5);
      if (rand() < 0.2) L.arrearsMs = 1 + Math.floor(rand() * 3);
      if (rand() < 0.2) L.dscrFail = rand() < 0.7;
      if (rand() < 0.2) L.holder = "Gotham Note Partners";
      if (rand() < 0.2) L.origValue = bal * (1 + rand());
      if (rand() < 0.1) L.dflt = true;
      if (rand() < 0.1) L.leaseUpRoom = rand() * 5e5;
      if (rand() < 0.05) L.balance = 0.5; else if (rand() < 0.06) L.balance = 6e4 + rand() * 3e4;
      // at or past its balloon: renewed, retired, a smaller loan and the gap, or a workout
      if (rand() < 0.35) L.maturityM = m - Math.floor(rand() * 3);
      return L;
    };
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.8) h.loan = loan(h.costBasis * (rand() < 0.3 ? 0.05 + rand() * 0.15 : 0.2 + rand() * 0.7)); else h.loan = null;
      if (rand() < 0.2) h.deliveredM = m - Math.floor(rand() * 80);
      if (rand() < 0.2) h.boughtM = m - Math.floor(rand() * 5);
      if (rand() < 0.25) { h.mezz = loan(h.costBasis * 0.1); h.mezz.product = "mezz"; if (rand() < 0.4) h.mezz.maturityM = m - Math.floor(rand() * 2); if (rand() < 0.2) h.mezz.balance = 0; }
      const r = rand();
      if (r < 0.3) { delete h.apprM; delete h.apprV; } else if (r < 0.6) { h.apprM = m - 12 - Math.floor(rand() * 10); h.apprV = h.costBasis * (0.5 + rand()); }
      else if (r < 0.8 && h.loan) { h.apprM = h.loan.originM + 1; h.apprV = h.costBasis * (0.3 + rand()); }
      if (rand() < 0.6) h.noi12 = Array.from({ length: 1 + Math.floor(rand() * 14) }, () => (rand() - 0.15) * 2e5 * (rand() < 0.2 ? 0 : 1));
      if (rand() < 0.15) { (x.workouts ??= {})[h.bbl] = { bbl: h.bbl, lender: "First Harbor Bank", startM: m - 8, stage: rand() < 0.7 ? "foreclosure" : "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 0, ...(rand() < 0.4 ? { junior: true } : {}), ...(rand() < 0.5 ? { accrued: 1e4 } : {}) }; }
    }
    if (rand() < 0.3) x.noAutoCure = true;
    const c = rand();
    if (c < 0.25) x.cash = -5e5 * rand(); else if (c < 0.4) x.cash = 2e3; else if (c < 0.7) x.cash = 3e7 * rand();
    if (rand() < 0.3) { x.loc.balance = 5e8; x.loc.drawnTotal = 5e8; }
    if (rand() < 0.2) x.creditRec = { loans: 3, defaults: 1 };
    if (rand() < 0.15) (x.sponsor ??= { events: [] }).events.push({ m: m - 2, kind: "deficiency", address: "x", amount: 1e6 }, { m: m - 3, kind: "seized", address: "y", amount: 1e6 });
    if (rand() < 0.2 && x.econ.nat) x.econ.nat.creditNat = rand();
    for (const l of x.lenders ?? []) if (rand() < 0.1) l.failedM = m - 1;
  },
  // the credit line's books (creditAll's), and letters on the desk: new leases sized at, under and over the
  // vacancy (some from the town's looking firms, some demised, some on an exclusive), renewals for less, the same
  // or more, expansions; a lease-up reserve, a JV partner, spec suites, shell, and the book's asks
  signAll: (x) => {
    PREP.creditAll(x);
    const m = x.month, K = ["office", "retail", "industrial"];
    const sectors = Object.keys(E.FIRM_PROFILE);
    x.lois = [];
    let id = 1;
    for (const h of Object.values(x.holdings ?? {})) {
      const r = parcels[h.bbl];
      if (!r || h.groundLeased) continue;
      if (rand() < 0.4) h.broker = true;
      if (h.loan && rand() < 0.4) h.loan.leaseUpRoom = 1e5 + rand() * 2e6;
      if (!h.fundOwned && !h.fundShare && rand() < 0.15) h.jv = { partner: "Partner LP", share: 0.2 + rand() * 0.5, sinceM: m - 12, price: 1e6 };
      const k = K[Math.floor(rand() * 3)];
      if (rand() < 0.3) h.specSuites = { sf: 500 + rand() * 6000, readyM: m - 1, use: k };
      if (rand() < 0.5) (h.ask ??= {})[k] = { a: 0.8 + rand() * 0.4, c: 0.1, t: m - 3, m: m - 3 };
      if (rand() < 0.5) (h.askVac ??= {})[k] = m - Math.floor(rand() * 20);
      const base = () => ({ id: id++, bbl: h.bbl, name: `Firm ${id}`, sector: sectors[Math.floor(rand() * sectors.length)], credit: Math.floor(rand() * 3),
        rentPsf: 20 + rand() * 40, termM: 24 + Math.floor(rand() * 96), tiPsf: rand() * 60, freeM: Math.floor(rand() * 8), net: rand() < 0.5, expiresM: m + 3, arrivedM: m,
        ...(rand() < 0.5 ? { bumpPct: rand() * 4 } : {}), ...(rand() < 0.3 ? { recovery: ["nnn", "base", "gross"][Math.floor(rand() * 3)] } : {}) });
      const n = Math.floor(rand() * 4);
      for (let i = 0; i < n; i++) {
        const z = rand();
        if (z < 0.45) {
          const use = rand() < 0.8 ? k : undefined;
          const vac = E.useVacantSf(r, h, use ?? (E.leasableUses(r)[0] ?? "office"), m);
          const l = { ...base(), kind: "new", sf: Math.max(300, Math.round(vac * [0.3, 0.9, 1.0, 1.4][Math.floor(rand() * 4)])), ...(use ? { use } : {}) };
          if (rand() < 0.3) l.demiseCost = rand() * 4e4;
          if (rand() < 0.3) l.quality = rand();
          if (rand() < 0.3) l.tasteU = rand() - 0.5;
          if (rand() < 0.4 && x.econ.seekers?.length) l.fid = x.econ.seekers[Math.floor(rand() * x.econ.seekers.length)].fid;
          x.lois.push(l);
        } else if (h.tenants.length) {
          const ti = Math.floor(rand() * h.tenants.length), t = h.tenants[ti];
          const kind = z < 0.75 ? "renewal" : "expansion";
          const sf = kind === "renewal" ? Math.round(t.sf * [0.6, 1, 1.3][Math.floor(rand() * 3)]) : Math.round(1000 + rand() * 8000);
          x.lois.push({ ...base(), kind, tenantIdx: ti, sf, name: t.name, ...(t.use ? { use: t.use } : {}) });
        }
      }
    }
  },
  // signAll's letters, some already countered (touring, final, or due with the terms held), with a reservation
  // over or under the terms, a runner-up with or without the space, tours of two or three, short cash, a building
  // ground-leased out
  respondAll: (x) => {
    PREP.signAll(x);
    const m = x.month;
    const vacRolls = Object.entries(x.econ.streetRolls ?? {}).filter(([b, r]) => r.vac && !x.holdings?.[b]).map(([b]) => b);
    const anyRolls = Object.keys(x.econ.streetRolls ?? {});
    for (const l of x.lois ?? []) {
      if (rand() < 0.7) l.resNE = +(l.rentPsf * (0.6 + rand() * 0.8)).toFixed(4);
      if (rand() < 0.5) {
        const pool = rand() < 0.7 ? vacRolls : anyRolls;
        if (pool.length) l.altBbl = pool[Math.floor(rand() * pool.length)];
        l.patienceM = Math.floor(rand() * 14);
      }
      // a tour is one building's (leasing.ts: the tour is written at one holding)
      if (rand() < 0.4) l.tourId = 10 * (1 + Object.keys(x.holdings).indexOf(l.bbl)) + Math.floor(rand() * 3);
      const u = rand();
      if (u < 0.08) { l.countered = true; l.awaitM = m + 1; }
      else if (u < 0.16) l.countered = true;
      else if (u < 0.22) l.stage = "countered";
      if (rand() < 0.2) { l.openRentPsf = l.rentPsf * 0.95; l.openTiPsf = l.tiPsf + 5; l.openFreeM = l.freeM; l.openBumpPct = 2.5; l.openTermM = l.termM - 12; }
    }
    const u = rand();
    if (u < 0.3) x.cash = 5e4 * rand();
    else if (u < 0.5) { x.cash = 1e3; x.loc.balance += 2e8 * rand(); }
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.04) h.groundLeased = true;
  },
  // open off-market conversations on every kind of deed (land, flats, mixed, refused, some already papered),
  // some deeds worn, some street rolls and flat rolls gone, and a state with no streams
  stampApproaches: (x) => {
    const keys = Object.keys(parcels), pick = () => keys[Math.floor(rand() * keys.length)];
    x.approaches = {};
    for (let i = 0; i < 120; i++) {
      const b = pick();
      x.approaches[b] = { q: x.month - Math.floor(rand() * 6), refused: rand() < 0.15, ...(rand() < 0.6 ? { ask: Math.round(rand() * 5e7) } : {}),
        ...(rand() < 0.1 ? { occ: rand() } : {}), ...(rand() < 0.05 ? { roll: [] } : {}) };
      if (rand() < 0.2) (x.deedCond ??= {})[b] = { q: 0.2 + rand() * 0.7, m: x.month - Math.floor(rand() * 60) };
      if (rand() < 0.1 && x.econ.streetRolls) delete x.econ.streetRolls[b];
      if (rand() < 0.2 && x.econ.flatRolls) delete x.econ.flatRolls[b];
    }
    if (rand() < 0.15) delete x.streams;
  },
  // autoLeaseAll's desk, and the month around it: approaches to stamp, letters due an answer, asks lapsing,
  // leases ending now and in six months, tenants in trouble, grown and shrunk, flats on the books, worn deeds,
  // capital plans and service levels, cash too low for the plan, tours booked on the player's space
  tickLeasing: (x) => {
    PREP.autoLeaseAll(x);
    PREP.stampApproaches(x);
    const m = x.month;
    for (const l of x.lois ?? []) {
      if (l.kind === "prelease") continue;
      if (!l.pending && rand() < 0.4) l.pending = { rentPsf: +(l.rentPsf * (0.9 + rand() * 0.2)).toFixed(2), tiPsf: l.tiPsf, freeM: l.freeM, bumpPct: l.bumpPct ?? 3, termM: l.termM };
      if (l.pending && rand() < 0.6) l.awaitM = m - Math.floor(rand() * 2);
    }
    for (const a of x.asks ?? []) if (rand() < 0.3) a.expiresM = m;
    const tours = [];
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.3) h.service = [-1, 0, 1][Math.floor(rand() * 3)];
      if (rand() < 0.3) h.plan = [0, 1, 2][Math.floor(rand() * 3)];
      if (rand() < 0.2) delete h.condIdx;
      if (rand() < 0.2) h.condIdx = 0.3 + rand() * 0.5;
      if (rand() < 0.1) h.renovatingUntilM = m + 3;
      if (rand() < 0.1) h.leasingHold = true;
      if (rand() < 0.2) h.broker = true;
      if (rand() < 0.15) h.minLeaseSf = Math.round(1000 + rand() * 10000);
      if (rand() < 0.2) h.occ = rand();
      if (rand() < 0.2) h.flats = { occ: 0.9, m: rand() < 0.5 ? m : m - 1, at: 0, in: 0, out: 0, yes: 0 };
      if (rand() < 0.15) h.planCutM = m - 1;
      for (const t of h.tenants ?? []) {
        const r = rand();
        if (r < 0.08) t.endM = m;
        else if (r < 0.16) t.endM = m + 6;
        else if (r < 0.2) { t.endM = m + 6; t.leavingFor = "a bigger floor elsewhere"; }
        else if (r < 0.3) t.endM = m + 12 + Math.floor(rand() * 48);
        if (rand() < 0.15) t.startM = m - 12 * (1 + Math.floor(rand() * 10));
        if (rand() < 0.4) t.staff = (t.staffSign ?? 1) * (rand() < 0.6 ? 0.2 + rand() * 0.35 : 1.3 + rand());
        if (rand() < 0.1) delete t.reliefAskedM;
        if (rand() < 0.1) delete t.askedM;
        if (rand() < 0.1 && t.fin) { t.fin.cash = -1; }
      }
      const seekers = x.econ.seekers ?? [];
      for (let i = 0; i < 3 && seekers.length; i++) if (rand() < 0.4) {
        const k = seekers[Math.floor(rand() * seekers.length)];
        if (k.use === "multifamily") continue;
        tours.push({ fid: k.fid, bbl: h.bbl, use: k.use, want: k.want, m,
          ...(rand() < 0.5 ? { opt: { joint: 5 + rand() * 20, post: 20 + rand() * 40, res: 15 + rand() * 30, ...(rand() < 0.5 ? { u: rand() } : {}) } } : {}),
          ...(rand() < 0.3 ? { alt: { joint: 5 + rand() * 20, post: 20 + rand() * 40, res: 15 + rand() * 30, ...(rand() < 0.5 ? { bbl: h.bbl } : {}) } } : {}) });
      }
    }
    x.econ.playerTours = tours;
    if (rand() < 0.2) x.cash = 1000;
    // a letter's id is unique in a real state (nextLoiId only climbs): the desks find letters by id
    x.nextLoiId = Math.max(x.nextLoiId ?? 1, ...(x.lois ?? []).map((l) => l.id + 1));
  },
  // cheques waiting for money: on held deeds (some with a JV partner) and gone ones, some accrued to a
  // closed deed, sized from a few dollars to more than the player and the line can find, cash low or not
  settleLeasingPayables: (x) => {
    PREP.creditAll(x);
    const bbls = Object.keys(x.holdings ?? {}), keys = Object.keys(parcels);
    x.leasingPayables = [];
    for (let i = 0, n = 1 + Math.floor(rand() * 6); i < n; i++) {
      const bbl = rand() < 0.75 && bbls.length ? bbls[Math.floor(rand() * bbls.length)] : keys[Math.floor(rand() * keys.length)];
      const amount = Math.round(rand() < 0.2 ? 1e8 * rand() : 2e6 * rand());
      x.leasingPayables.push({ bbl, amount, m: x.month - Math.floor(rand() * 6), ...(rand() < 0.2 ? { accrued: true } : {}) });
    }
    for (const b of bbls) if (rand() < 0.2) x.holdings[b].jv = { share: 0.1 + rand() * 0.5, partner: "Partner", sinceM: x.month - 12, price: 1e6 };
    if (rand() < 0.3) x.cash = Math.round(rand() * 2e6);
  },
  // appeals decided this month and not yet, on deeds assessed over and under their value (some with no
  // assessment of their own), some ground-leased
  tickTaxAppeals: (x) => {
    PREP.creditAll(x);
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.2) continue;
      const at = 1e6 + rand() * 4e7;
      h.taxAppeal = { filedM: x.month - 9, decideM: x.month - (rand() < 0.75 ? Math.floor(rand() * 2) : -3), assessedAtFile: at, target: at * (0.5 + rand() * 0.5), fee: 25000, odds: rand() };
      if (rand() < 0.3) delete h.assessed; else if (rand() < 0.6) h.assessed = at * (0.3 + rand() * 3);
      if (rand() < 0.1) h.groundLeased = true;
    }
  },
  // leaseholds whose ground rent steps this month or not, reviews due, past and not yet, the lease run out,
  // a review on a lot off the table, rents set far over and under the market
  // deeds never appraised and bought this year or before, appraised last year, bought for nothing
  // the firm's epithets: a district held four deep and more, a builder, a book never sold, sold long ago, traded fast,
  // one tenant industry, one class, levered and free and clear, deeds handed back; old claims keep their month
  tickFirm: (x) => {
    if (rand() < 0.1) { delete x.firm; return; }
    x.firm ??= { name: "Test Partners", short: "Test", foundedM: 0, epithets: [] };
    const keys = Object.keys(parcels);
    const hs0 = Object.values(x.holdings ?? {});
    const tpl = hs0.find((h) => h.loan && h.tenants?.length) ?? hs0[0];
    if (tpl && rand() < 0.7) {
      // a cluster of deeds in one district, some on blocks a rival also holds, most of one class
      const d = parcels[keys[Math.floor(rand() * keys.length)]].district;
      const inD = keys.filter((k) => parcels[k].district === d && !x.holdings[k]).slice(0, 3 + Math.floor(rand() * 6));
      const cls = ["office", "retail", "multifamily", "land"][Math.floor(rand() * 4)];
      x.built ??= {};
      for (const b of inD) {
        x.holdings[b] = { ...structuredClone(tpl), bbl: b };
        if (rand() < 0.8) x.built[b] = { class: cls, bldgArea: Math.round(parcels[b].lotArea * (4 + rand() * 30)), floors: 6 + Math.floor(rand() * 30), yearBuilt: 1990 };
      }
      if (rand() < 0.4 && x.rivals?.length) x.rivals[0].bbls.push(...keys.filter((k) => parcels[k].district === d).slice(0, Math.floor(rand() * 10)));
    }
    const hs = Object.values(x.holdings ?? {});
    const r = rand();
    const loan = (bal) => ({ product: "bank", principal: bal, balance: bal, ratePct: 6, spread: 2, ioUntilM: 0, amortYears: 30,
      maturityM: x.month + 60, originM: x.month, monthlyPmt: bal * 0.006, minDSCR: 1.25, maxLTV: 0.7, sweep: false, cleanQs: 0 });
    const tenant = (sector) => ({ name: "Test Tenant", sector, credit: 0.7, sf: 5000 + Math.floor(rand() * 20000), rentPsf: 30 + rand() * 40,
      net: false, startM: 0, endM: x.month + 36 });
    for (const h of hs) {
      if (!h.loan && rand() < 0.6) h.loan = loan(5e6 + rand() * 4e7);
      if (!h.tenants?.length && rand() < 0.6) h.tenants = [tenant(r < 0.5 ? "law" : "tech"), tenant("finance")];
      if (h.loan) h.loan.balance = r < 0.3 ? h.loan.balance * 4 : r < 0.6 ? h.loan.balance * 0.01 : h.loan.balance;
      if (rand() < 0.5) for (const t of h.tenants ?? []) t.sector = r < 0.5 ? "law" : t.sector;
      if (rand() < 0.2) h.tenants = [];
    }
    x.delivered = [undefined, 0, 3, 5, 12][Math.floor(rand() * 5)];
    const e0 = { bbl: keys[0], address: "1 Test St", boughtM: 0, soldM: 0, price: 1e6, basis: 1e6, gain: 0 };
    const k = Math.floor(rand() * 4);
    x.exits = k === 0 ? [] : k === 1 ? [{ ...e0, boughtM: -300, soldM: x.month - 90 - Math.floor(rand() * 40) }]
      : Array.from({ length: 12 + Math.floor(rand() * 5) }, (_, i) => ({ ...e0, boughtM: i * 2, soldM: i * 2 + Math.floor(rand() * 80), forced: rand() < 0.2 }));
    if (rand() < 0.5) x.firm.epithets = [{ id: "never-sold", text: "x", weight: 0.85, sinceM: 3 }, { id: "levered", text: "y", weight: 0.8, sinceM: 7 }, { id: "levered", text: "z", weight: 0.8, sinceM: 9 }];
  },
  annualAppraisals: (x) => {
    prepLots(x);
    const y = Math.floor(x.month / 12);
    for (const h of Object.values(x.holdings ?? {})) {
      const r = rand();
      if (r < 0.3) { delete h.yrApprY; h.boughtM = y * 12 + Math.floor(rand() * 3) - 1; }
      else if (r < 0.45) { delete h.yrApprY; h.costBasis = 0; }
      else if (r < 0.7) { h.yrApprY = y - 1; h.yrApprV = 1e6; }
    }
  },
  // land prints free, forced, off market above and below the mark, distressed, old, future, without the income approach;
  // the quarter's month and the others; the seed month set and not
  tickLandComps: (x) => {
    prepLots(x);
    if (rand() < 0.7) x.month = x.month - (x.month % 3);
    if (rand() < 0.5) delete x.econ.landSeedM; else x.econ.landSeedM = x.month - Math.floor(rand() * 90);
    const keys = Object.keys(parcels);
    for (const c of x.comps ?? []) {
      if (rand() < 0.5) continue;
      c.sf = 0;
      if (rand() < 0.2) c.bbl = keys[Math.floor(rand() * keys.length)];
      c.m = x.month - Math.floor(rand() * 70) + (rand() < 0.05 ? 5 : 0);
      c.mark = rand() < 0.15 ? undefined : c.psf * (0.6 + rand() * 0.8);
      if (c.mark === undefined) delete c.mark;
      const k = rand();
      if (k < 0.3) c.forced = true; else delete c.forced;
      if (k > 0.85) c.offMarket = true; else delete c.offMarket;
      if (rand() < 0.1) c.distress = true; else delete c.distress;
      if (rand() < 0.15) delete c.inc; else c.inc = 0.5 + rand();
    }
  },
  // ground lots on offer (every review, short and tower terms, about to be taken, blocked), leases running out with a
  // building that reverts, is bought out with cash and without, or was never built; leases on lots sold off; the city's
  // leases (on a deed again, running out, reviews due); a cheap line and a dear one; reviews of every kind due and not
  tickGroundLeases: (x) => {
    prepLots(x);
    const m = x.month, any = Object.values(x.holdings ?? {})[0];
    if (!any) return;
    const pick = (a) => a[Math.floor(rand() * a.length)];
    const reviews = ["fixed", "cpi", "fmv"];
    const lots = Object.keys(parcels).filter((b) => parcels[b].class === "land" && !(parcels[b].bldgArea > 0) && !x.holdings[b]);
    const lease = (b, built) => {
      const years = pick([49, 60, 75, 99]), start = m - Math.floor(rand() * years * 12);
      return { bbl: b, startM: start, endM: rand() < 0.3 ? m - Math.floor(rand() * 2) : start + years * 12, rentYr: Math.round(1e5 + rand() * 2e6),
        ...(rand() < 0.7 ? { openRentYr: Math.round(1e5 + rand() * 1e6) } : {}), stepPct: pick([12, 14, 16]), stepEveryM: pick([12, 120, 240]),
        lastStepM: m - Math.floor(rand() * 250), tenant: "a grocery chain", review: pick(reviews), fmvCapPct: 3.5, use: "retail", sf: 2e4, floors: 2,
        ...(built ? { builtM: m - Math.floor(rand() * 30) } : {}) };
    };
    for (let i = 0; i < 40 && lots.length; i++) {
      const b = lots.splice(Math.floor(rand() * lots.length), 1)[0];
      const h = { ...structuredClone(any), bbl: b, loan: null, tenants: [], costBasis: 1e6 };
      delete h.sale; delete h.groundLeased; delete h.groundOffer; delete h.groundRentOut;
      x.holdings[b] = h;
      const r = rand();
      if (r < 0.45) {
        h.groundOffer = { years: pick([30, 49, 55, 60, 75, 99]), sinceM: m - Math.floor(rand() * 40), ...(rand() < 0.8 ? { review: pick(reviews) } : {}),
          ...(rand() < 0.8 ? { takeAcc: 0.9 + rand() * 0.2 } : {}) };
        if (rand() < 0.1) h.loan = structuredClone(Object.values(x.holdings).find((o) => o.loan)?.loan ?? null);
        if (rand() < 0.1) x.built[b] = { class: "retail", bldgArea: 5e4, floors: 2, yearBuilt: 2000 };
        if (rand() < 0.15 && x.lois?.length) x.lois.push({ ...structuredClone(x.lois[0]), bbl: b, id: Math.max(...x.lois.map((l) => l.id)) + 1 });
      } else {
        const built = rand() < 0.6;
        (x.groundLeases ??= {})[b] = lease(b, built);
        h.groundLeased = true;
        if (built || rand() < 0.3) x.built[b] = { class: pick(["retail", "office", "industrial"]), bldgArea: Math.round(2e4 + rand() * 2e5), floors: 1 + Math.floor(rand() * 20),
          yearBuilt: 1990 + Math.floor(rand() * 40), ...(rand() < 0.3 ? { mix: { retail: 0.5, office: 0.5 } } : {}) };
        if (rand() < 0.3) (x.cityJobs ??= []).push({ bbl: b, use: "retail", sf: 2e4, floors: 2, startM: m - 3, deliverM: m + 9, groundLease: true });
      }
    }
    for (let i = 0; i < 25 && lots.length; i++) {
      const b = lots.splice(Math.floor(rand() * lots.length), 1)[0];
      const built = rand() < 0.5;
      if (rand() < 0.3) (x.groundLeases ??= {})[b] = lease(b, built);   // sold off: goes to the city's book
      else (x.cityGroundLeases ??= {})[b] = lease(b, built);
      if (built && rand() < 0.7) x.built[b] = { class: "retail", bldgArea: 3e4, floors: 2, yearBuilt: 2010 };
    }
    const own = Object.keys(x.holdings).filter((b) => !x.groundLeases?.[b]);
    if (own.length && rand() < 0.5) { const b = pick(own); (x.cityGroundLeases ??= {})[b] = lease(b, true); }
    const r = rand();
    if (r < 0.3) x.cash = 1e3; else if (r < 0.5) x.cash = 1e9;
    if (rand() < 0.5) x.econ.creditIdx = 0.4;
  },
  // every swan on the board at every age: the national five (a boom at the month it breaks or holds, ones running out),
  // the capital wave in each phase at its turn, a panic easing and ending, the old campus, arrivals ending, anchors
  // coming (walking or breaking ground), here (reviewed, staying or leaving) and leaving (pulling or gone); a city
  // under a control board and a populist mayor; the opening year
  tickBlackSwans: (x) => {
    const keys = Object.keys(parcels), m = x.month;
    prepPoles(x);
    for (const k of ["pandemic", "war", "foreign", "techboom", "tradewar"]) {
      if (rand() < 0.5) continue;
      E.forceBlackSwan(x, parcels, keys, null, k);
      const sw = x.econ.natSwans.at(-1);
      sw.m0 = k === "techboom" && rand() < 0.4 ? m - sw.len : m - Math.floor(rand() * 200);
    }
    const r = rand();
    if (r < 0.6) x.econ.capWave = { phase: ["in", "hold", "out", "fade"][Math.floor(rand() * 4)], leftM: rand() < 0.6 ? 1 : 5, len: 36, from: 0, to: -1.1, share: 0.05 };
    if (rand() < 0.5) x.econ.panic = { leftM: rand() < 0.5 ? 0 : 3, force: rand() < 0.5 ? 0.045 : 0.6 };
    if (rand() < 0.4) x.econ.campus = { pole: 0, leftM: rand() < 0.3 ? 0 : 6, pullM: 0.001, jump: 5, name: "Old Campus", ...(rand() < 0.2 ? { walkM: m - 1 } : {}) };
    if (rand() < 0.5) x.econ.arrivals = { leftM: rand() < 0.4 ? 0 : 4, monthly: 0.002 };
    if (rand() < 0.7) {
      for (let i = 0; i < 3; i++) {
        delete x.econ.anchors;
        E.forceBlackSwan(x, parcels, keys, null, "anchor");
        const got = (x.econ.anchors ?? []).at(-1);
        if (!got) break;
        const kept = [...(x.prepAnchors ?? []), got];
        x.prepAnchors = kept;
      }
      const list = x.prepAnchors ?? [];
      delete x.prepAnchors;
      list.forEach((a, i) => {
        a.id = i + 1;
        a.state = ["coming", "here", "leaving"][i % 3];
        if (rand() < 0.5) a.costAt -= 0.4; else a.costAt += 0.4;
        a.breakM = m - (rand() < 0.8 ? 1 : -3);
        if (a.state !== "coming") { a.reviewM = m - (rand() < 0.7 ? 1 : -5); a.leftM = rand() < 0.5 ? 0 : 3; }
      });
      if (list.length) x.econ.anchors = list;
    }
    if (x.econ.gov) {
      const g = rand();
      if (g < 0.2) x.econ.gov.control = { sinceM: m - 1, balancedYrs: 0 };
      else if (g < 0.5) { x.econ.gov.mayor.platform = "populist"; for (const a of x.econ.anchors ?? []) a.platformAt = "growth"; }
    }
    if (rand() < 0.15) x.month = 6;
  },
  // a town with growth poles on real blocks, for an anchor to pick one
  forceSwanAnchor: (x) => { prepPoles(x); },
  tickLeaseholds: (x) => {
    prepLots(x);
    const keys = Object.keys(parcels), m = x.month;
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.3) continue;
      const every = rand() < 0.5 ? undefined : 60 + Math.floor(rand() * 200);
      h.groundRentOut = { holder: "The Estate", rentYr: Math.round(1e4 + rand() * 3e6), stepPct: rand() * 0.04, startM: m - Math.floor(rand() * 600),
        endM: m + (rand() < 0.1 ? -1 : Math.floor(rand() * 900)), lastStepM: m - Math.floor(rand() * 14), price: 1e6,
        ...(every !== undefined ? { resetEveryM: every } : {}), ...(rand() < 0.6 ? { lastResetM: m - Math.floor(rand() * 300) } : {}) };
    }
    const any = Object.values(x.holdings ?? {})[0];
    if (any && rand() < 0.5) x.holdings["9999999999"] = { ...structuredClone(any), bbl: "9999999999",
      groundRentOut: { holder: "The Estate", rentYr: 5e5, stepPct: 0.02, startM: m - 400, endM: m + 400, lastStepM: m - 12, price: 1e6, lastResetM: m - 300 } };
  },
  autoReadsAll: (x) => PREP.autoLeaseAll(x),
  // respondAll's letters on buildings set to auto-lease (some not), with the firm's and the buildings' caps
  // (free rent, fit-out, the market floor, a size limit), months dark and the desk's log, letters on blocks, and
  // the tenants' relief and give-back asks (some from tenants gone)
  autoLeaseAll: (x) => {
    PREP.respondAll(x);
    const m = x.month;
    const cap = () => ({ ...(rand() < 0.5 ? { free: rand() * 2 } : {}), ...(rand() < 0.5 ? { ti: rand() * 2 } : {}), ...(rand() < 0.3 ? { mkt: rand() < 0.8 } : {}), ...(rand() < 0.3 ? { maxSf: Math.round(2000 + rand() * 20000) } : {}) });
    if (rand() < 0.6) x.autoCaps = cap();
    // pre-lease letters on the player's frames (leasing.ts letterView: priced as the building it will be): the month's own
    // letters, and some at a rent that passes, some too big to take, some a major lease
    if (rand() < 0.7) {
      // the letters PREP.respondAll numbered itself: the counter moves past them, as in a game (ids are unique)
      x.nextLoiId = Math.max(x.nextLoiId ?? 1, ...x.lois.map((l) => l.id + 1));
      PREP.tickConstructionLeasing(x);
      E.tickConstructionLeasing(x, parcels);
      x.lois = x.lois.filter((l) => Object.values(l).every((v) => typeof v !== "number" || Number.isFinite(v)));
      for (const d of Object.values(x.developments ?? {})) if (d.signed) d.signed = d.signed.filter((g) => !g.loi || Object.values(g.loi).every((v) => typeof v !== "number" || Number.isFinite(v)));
      let pid = 95000;
      for (const d of Object.values(x.developments ?? {})) for (const [sf, rentPsf] of [[3000, 60], [4000, 4], [3e6, 40], [40000, 45]]) {
        if (rand() < 0.6) x.lois.push({ id: pid++, bbl: d.bbl, kind: "prelease", use: "office", name: `Pre ${pid}`, sector: "finance", credit: 1, sf, rentPsf, termM: 60, tiPsf: 10, freeM: 2, net: false, expiresM: x.month + 2, ...(rand() < 0.7 ? { deliverM: d.deliverM } : {}) });
      }
    }
    let id = 1;
    x.asks = [];
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.75) h.autoLease = true;
      if (rand() < 0.3) h.autoCaps = cap();
      if (rand() < 0.4) h.darkMs = Math.floor(rand() * 30);
      if (rand() < 0.3) { x.autoLeaseLog ??= []; for (let i = 0; i < 3; i++) x.autoLeaseLog.push({ m: m - Math.floor(rand() * 14), bbl: h.bbl, v: "passed", sf: Math.round(rand() * 8000) }); }
      for (const t of h.tenants) {
        const u = rand();
        if (u < 0.1) x.asks.push({ id: id++, bbl: h.bbl, name: t.name, tenantStartM: t.startM, sf: t.sf, currentPsf: t.rentPsf, askPsf: +(t.rentPsf * (0.6 + rand() * 0.4)).toFixed(2), addM: 12 + Math.floor(rand() * 36), arrivedM: m, expiresM: m + 2 });
        else if (u < 0.16) x.asks.push({ id: id++, bbl: h.bbl, name: t.name, tenantStartM: t.startM, sf: t.sf, currentPsf: t.rentPsf, askPsf: t.rentPsf, addM: 0, arrivedM: m, expiresM: m + 2, kind: "giveback", giveSf: Math.round(t.sf * rand() * 0.6) });
        else if (u < 0.18) x.asks.push({ id: id++, bbl: h.bbl, name: "Gone Co", tenantStartM: t.startM, sf: t.sf, currentPsf: t.rentPsf, askPsf: t.rentPsf * 0.8, addM: 12, arrivedM: m, expiresM: m + 2 });
      }
      for (const b of (h.blocks ?? []).slice(0, 2)) { const l = (x.lois ?? []).find((o) => o.bbl === h.bbl && o.blockId === undefined); if (l && rand() < 0.6) l.blockId = b.id; }
    }
    if (!x.asks.length) delete x.asks;
    for (const l of x.lois ?? []) if (rand() < 0.15) delete l.stage;
  },
  leaseReadsAll: (x) => {
    PREP.tenantMarketAll(x);
    const K = ["office", "retail", "industrial"], m = x.month;
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.5) h.makeReady = [{ sf: 500 + Math.round(rand() * 5000), readyM: m + 2, use: K[Math.floor(rand() * 3)] }, { sf: 800, readyM: m - 1, use: "office" }, ...(rand() < 0.3 ? [{ sf: 700, readyM: m + 1 }] : [])];
      if (rand() < 0.5) h.mktSince = { [K[Math.floor(rand() * 3)]]: { m: m - rand() * 30, sf: 2000 } };
      if (rand() < 0.3) delete h.assessed;
      if (rand() < 0.3) h.darkMs = Math.floor(rand() * 60);
    }
    const e = x.econ;
    if (rand() < 0.5 && e.firmBooks) { e.tradeEmpPrev ??= {}; for (const [sec, b] of Object.entries(e.firmBooks)) if (rand() < 0.6) e.tradeEmpPrev[sec] = b.emp * (0.9 + rand() * 0.2); }
    if (e.revAnchor && rand() < 0.5) { delete e.revAnchor.eff; delete e.revAnchor.prod; }
    for (const r of Object.values(e.streetRolls ?? {})) for (const t of r.t) if (t.fin && rand() < 0.2) { t.fin.cover = rand() * 8; t.fin.liqM = rand() * 3; }
  },
  // firms that move buildings, lose their ids, share an id with a firm elsewhere, or turn to flats
  locCtxAll: (x) => {
    const rolls = Object.values(x.econ.streetRolls ?? {});
    const all = rolls.flatMap((r) => r.t);
    for (const r of rolls) for (const t of r.t) {
      const u = rand();
      if (u < 0.05) delete t.fid;
      else if (u < 0.1 && all.length) t.fid = all[Math.floor(rand() * all.length)].fid;
      else if (u < 0.13) t.use = "multifamily";
      if (rand() < 0.1) t.staff = rand() * 4;
    }
    for (let i = 0; i < 30 && rolls.length > 1; i++) {
      const a = rolls[Math.floor(rand() * rolls.length)], b = rolls[Math.floor(rand() * rolls.length)];
      if (a.t.length) b.t.push(a.t.splice(Math.floor(rand() * a.t.length), 1)[0]);
    }
  },
  // the households' month: leases ending today, households behind on the rent or the mortgage, children of an age to
  // leave home, the old; the jobs market's first placing (no firms' heads remembered), the region's homes unread
  tickHouseholdRegister: (x) => {
    const r = x.households;
    if (!r?.a) return;
    const a = r.a, m = x.month;
    for (let i = 0; i < r.n; i++) {
      const u = rand();
      if (u < 0.06) a.leaseEnd[i] = m;
      else if (u < 0.08) { a.owed[i] = 3 * a.rent[i] + 100; a.arrears[i] = 3; }
      else if (u < 0.09) { a.owed[i] = 1e6; a.arrears[i] = 9; }
      else if (u < 0.11) { a.oAge[i] = 18 + Math.floor(rand() * 20); if (a.adults[i] < 2) a.adults[i] = 2; }
      else if (u < 0.12) { a.kids[i] = 2; a.kOld[i] = 18; a.kYoung[i] = 14; }
      else if (u < 0.13) a.age[i] = 70 + Math.floor(rand() * 40);
      else if (u < 0.14) { a.sav[i] = -a.sav[i]; a.debt[i] = 5e4; }
    }
    if (rand() < 0.15) delete r.firmHc;
    if (rand() < 0.2) delete r.mk;
    if (rand() < 0.2) delete r.ownMu;
    if (rand() < 0.3) r.resale = 50 + rand() * 500;
  },
  // the street's month: leases ending today, firms out of cash, outgrown, on their anniversary, holding over to today,
  // in talks at the player's, tired of looking or come from the player's buildings; owners under water; exclusives
  tickStreetRolls: (x) => {
    prepDeeds(x);
    PREP.tenantMarketAll(x);
    const e = x.econ, m = x.month, R = e.streetRolls ?? {};
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.3) h.broker = true;
      if (rand() < 0.4) h.mktSince = Object.fromEntries(["office", "retail", "industrial"].map((k) => [k, { m: m - Math.floor(rand() * 30), sf: 1000 }]));
      if (rand() < 0.1) h.leasingHold = true;
    }
    for (const r of Object.values(R)) {
      if (rand() < 0.1) r.broker = true;
      for (const t of r.t) {
        const u = rand();
        if (u < 0.08) t.endM = m;
        else if (u < 0.1) { if (t.fin) t.fin.cash = -1; }
        else if (u < 0.13) t.staff = (t.staff ?? 1) * (1.6 + rand() * 2);
        else if (u < 0.15) t.startM = m - 12 * (1 + Math.floor(rand() * 5));
        else if (u < 0.16) t.freeUntilM = m + 3;
        if (rand() < 0.05) delete t.tasteU;
        if (rand() < 0.03) delete t.hdNote;
        if (rand() < 0.03) t.credit = Math.floor(rand() * 3);
      }
    }
    const holds = Object.keys(x.holdings ?? {});
    for (const sk of e.seekers ?? []) {
      const u = rand();
      if (u < 0.15) sk.since = m - 20;
      else if (u < 0.25) sk.tourM = m - Math.floor(rand() * 5);
      else if (u < 0.35 && sk.t && holds.length) { sk.fromPlayer = holds[Math.floor(rand() * holds.length)]; sk.was = { rent: 20 + rand() * 30 }; }
      else if (u < 0.5 && sk.from) { const t = R[sk.from]?.t.find((t) => t.fid === sk.fid); if (t) t.endM = m; }
      if (rand() < 0.1) sk.since = m - 3;
    }
    for (const r of x.rivals ?? []) { if (rand() < 0.2) r.stressMs = 1 + Math.floor(rand() * 6); if (rand() < 0.2) r.leaseW = 0.5 + rand(); }
    if (rand() < 0.3) delete e.dzBar;
    if (rand() < 0.2) delete e.islandHeld0;
    if (rand() < 0.2) delete e.demandNote;
    if (rand() < 0.3) e.shedOffAcc = rand() * 1.5;
    if (rand() < 0.2) delete e.exitAvg;
  },
  // the landlords' books at their edges: no book, a broken one, deep and negative packages, a stale review, a long patience; firms with and without books
  tenantMarketAll: (x) => {
    const K = ["office", "retail", "industrial"];
    const jig = (book) => {
      for (const k of K) {
        const r = rand();
        if (r < 0.1) { delete book[k]; continue; }
        const L = (book[k] ??= { a: 20 + rand() * 40, c: 0.1, t: 6, m: x.month - 3 });
        if (r < 0.2) L.a = -1;
        else if (r < 0.3) L.a = 0;
        else L.a = +(L.a * (0.5 + rand())).toFixed(2);
        if (rand() < 0.2) L.c = [0, 0.35, 0.4, -0.02][Math.floor(rand() * 4)];
        if (rand() < 0.3) L.t = [0, 0.5, 3, 30][Math.floor(rand() * 4)];
        if (rand() < 0.3) L.m = x.month - Math.floor(rand() * 20);
      }
    };
    for (const r of Object.values(x.econ.streetRolls ?? {})) {
      if (rand() < 0.5) jig(r.ask ??= {});
      for (const t of r.t) {
        if (rand() < 0.1) t.quality = Math.round(rand() * 100);
        if (rand() < 0.1) delete t.fin;
        if (rand() < 0.1) t.staff = rand() * 3;
        if (rand() < 0.05) t.ind = Math.floor(rand() * 60) - 5;
      }
    }
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.7) jig(h.ask ??= {});
    if (rand() < 0.3) for (const k of K) if (x.econ.effRentIdx) x.econ.effRentIdx[k] *= 0.6 + rand() * 0.6;
  },
  // the holder-books jitter, holders' lives and estates (holderLifeAll's), estates on the clock, cash and levies, revealed premiums
  holderFloorAll: (x) => {
    PREP.holderBooksAll(x);
    PREP.holderLifeAll(x);
    const reg = E.register(x, parcels), keys = Object.keys(parcels), m = x.month;
    x.holderExit ??= {}; x.holderCash ??= {}; x.holderPrem ??= {};
    for (const h of reg) {
      if (h.kind === "estate" && rand() < 0.5) x.holderExit[h.id] = m - Math.floor(rand() * 20);
      if (rand() < 0.2) x.holderCash[h.id] = Math.round(rand() * 5e6);
      if (h.kind === "estate" && rand() < 0.3) { const st = (x.holderLife ??= {})[h.id] ??= { gen: 0 }; st.levy = { m: m - 2, taxUsd: Math.round(rand() * 8e6), nyUsd: 0, commissionUsd: 0, borrowed: 0, sold: 0 }; }
      if (rand() < 0.15) { const b = keys[Math.floor(rand() * keys.length)]; x.holderPrem[b] = { holderId: h.id, pp: 2 + rand() * 4, m: m - 3, px: 1e6, ...(rand() < 0.4 ? { kx: 1 + rand() * 0.3 } : {}) }; }
    }
  },
  holderLifeAll: (x) => {
    const hs = E.register(x, parcels);
    x.holderLife ??= {};
    const m = x.month;
    const who = (role, sex) => ({ role, sex, bornM: m - 12 * (20 + Math.floor(rand() * 60)), diedM: m + Math.floor(rand() * 400) - 40 });
    for (const h of hs) {
      if (rand() > 0.25) continue;
      const st = { gen: Math.floor(rand() * 3) };
      const k = rand();
      if (k < 0.25) { st.people = [who("head", rand() < 0.5 ? "m" : "f"), ...(rand() < 0.5 ? [who("spouse", "f")] : [])]; st.heirs = rand() < 0.7 ? [who("child", "m"), who("child", "f")] : []; st.anchorM = m - Math.floor(rand() * 30); if (rand() < 0.6) st.form = ["family", "trust", "settled", "llc"][Math.floor(rand() * 4)]; }
      if (rand() < 0.4) st.needs = [{ dueM: m + Math.floor(rand() * 30) - 5, usd: rand() * 2e6, ratePct: rand() < 0.5 ? 9 : 0, sinceM: m - Math.floor(rand() * 12), what: ["buyout", "estateTax", "commission"][Math.floor(rand() * 3)], to: "heirs" }];
      if (rand() < 0.2) st.estate = { diedM: m - 4, lettersM: m - 1, taxDueM: m + 5, distM: m + 6, reason: "estate", ...(rand() < 0.4 ? { doneM: m - 1 } : {}) };
      if (rand() < 0.2) st.left = [0];
      if (rand() < 0.15) st.retiredM = m - 2;
      if (rand() < 0.1) st.divorce = { m: m - 3, how: "buyout" };
      if (rand() < 0.1) st.dissolvedM = m - 1;
      x.holderLife[h.id] = st;
    }
    if (rand() < 0.3) x.lifeAnchorM = Math.floor(rand() * 6);
    x.lastTradeM ??= {};
    for (const b of bbls) if (rand() < 0.02) x.lastTradeM[b] = Math.floor(rand() * m + 1);
  },
  // the loan book's jitter; rows in arrears, defaulted and flagged, covenants tripped and clean, land paper,
  // extensions on deeds, quarter ends and Januaries
  loanBookSettle: (x) => {
    PREP.loanBookOps(x);
    for (const row of Object.values(x.cityLoans ?? {})) {
      if (rand() < 0.3) row.arrearsMs = Math.floor(rand() * 5);
      if (rand() < 0.2) row.dflt = true;
      if (rand() < 0.2) { row.covTrip = true; if (rand() < 0.5) row.cleanQs = 1; }
      if (rand() < 0.1) row.klass = "land";
    }
    for (const r of x.rivals ?? []) if (rand() < 0.3 && r.bbls.length) (r.extendedTo ??= {})[r.bbls[Math.floor(rand() * r.bbls.length)]] = x.month + 3;
    const q = rand();
    if (q < 0.3) x.month = 12 * Math.max(1, Math.floor(x.month / 12));
    else if (q < 0.6) x.month = x.month - (x.month % 3) + 2;
  },
  // the office's jitter; balloons due this month and past, on paper extended (some past their window) and held on
  // the tape for a sale; loans over and under what the desks will write, at coupons above the income; accounts
  // flush and dry, partners' money uncalled, mandates that lever up; some deeds already listed
  tickMaturities: (x) => {
    PREP.rivalOffice(x);
    PREP.sellerAll(x);
    const m = x.month;
    for (const r of x.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      if (rand() < 0.3) r.cash = rand() < 0.5 ? rand() * 2e5 : 1e6 + rand() * 3e7;
      if (rand() < 0.3) r.uncalled = rand() * 2e7;
      if (r.mind && rand() < 0.3) r.mind.ltvTarget = 0.4 + rand() * 0.3;
      for (const b of r.bbls) {
        const row = x.cityLoans?.[b];
        if (!row || row.obligorId !== r.id || rand() > 0.35) continue;
        row.maturityM = m - Math.floor(rand() * 3);
        const k = rand();
        if (k < 0.2) (r.extendedTo ??= {})[b] = m - Math.floor(rand() * 10);
        else if (k < 0.3) { (r.extendedTo ??= {})[b] = m + 3; }
        if (rand() < 0.15) { (r.balloonSale ??= {})[b] = m - Math.floor(rand() * 12); }
        if (rand() < 0.15) x.listings.push({ bbl: b, ask: 1e6 + rand() * 2e7, listedM: m - 2, expiresM: m + 4, sellerId: r.id, distress: true });
        if (rand() < 0.4) row.balance = Math.round(row.balance * (1.2 + rand() * 2));
      }
    }
  },
  // the balloons' jitter; funds at their LPs' review (a year's multiple from their vintage) ahead of and behind
  // pace, REITs, open-end and pension money and syndicators at a quarter's end, surpluses over the leverage target,
  // empty books still owing, recent distributions decaying, jobs in the ground, deeds on extended paper
  rivalPayout: (x) => {
    PREP.tickMaturities(x);
    if (rand() < 0.6) x.month = x.month - (x.month % 3) + 2;
    const caps = ["reit_listed", "reit_nontraded", "core_open_end", "pension_sma", "syndicator", "value_add_fund", "opportunity_fund", "family_office"];
    for (const r of x.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      if (r.mind && rand() < 0.4) r.mind.capital = caps[Math.floor(rand() * caps.length)];
      // the month sizes every building firm's team before the firms trade (devTeam.ts devTeamOf is not ported)
      if (r.mind && r.mind.build !== "none" && !r.devTeam) r.devTeam = { P: 1 + Math.floor(rand() * 4), slots: 1, L: 1, D: 1, E: 1, sizedM: x.month };
      if (rand() < 0.3) { r.fundM = x.month - 12 * (1 + Math.floor(rand() * 4)); r.uncalled = rand() * 5e7; r.fundSize = 5e7 + rand() * 2e8; r.fundDeployed = rand() * r.fundSize; delete r.fundEndM; }
      if (rand() < 0.3) r.distRecent = rand() * 5e6;
      if (rand() < 0.3) r.cash = 1e7 + rand() * 1e8;
      if (rand() < 0.08) { r.bbls = []; r.debt = 1e5 + rand() * 3e6; r.cash = rand() < 0.5 ? -rand() * 1e6 : rand() * 4e6; r.lineBal = r.debt; }
    }
  },
  // the payout's jitter; firms behind (some at the months the clock lists, hands back or fails), overdrawn by a little
  // and by a lot, with and without callable money; lines drawn at a bank; jobs with debt at their desk; empty books on
  // a vehicle at its end, idle evergreen books a year empty, builders
  rivalStress: (x) => {
    PREP.rivalPayout(x);
    for (const r of x.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      const k = rand();
      if (k < 0.35) { r.stressMs = [1, 3, 5, 6, 9, 12, 20, 21][Math.floor(rand() * 8)]; r.cash = -rand() * (rand() < 0.5 ? 2e5 : 3e7); }
      else if (k < 0.45) r.cash = -rand() * 1e6;
      if (rand() < 0.3) r.uncalled = rand() < 0.5 ? 0 : rand() * 4e7;
      if (rand() < 0.2) { r.lineBal = 1e6 + rand() * 2e7; r.lineBank = "First Harbor Bank"; }
      if (rand() < 0.1) r.dumped = 1 + Math.floor(rand() * 3);
      if (!r.bbls.length && rand() < 0.5) { r.debt = 0; r.cash = rand() * 1e6; r.emptyMs = 11 + Math.floor(rand() * 3); delete r.stressMs; if (rand() < 0.5) r.runOffM = x.month - 1; }
      if (rand() < 0.05 && !r.bbls.length) { const b = (x.rivals ?? []).find((f) => f.builderProf); if (b) r.builderProf = structuredClone(b.builderProf); }
    }
    for (const j of x.cityJobs ?? []) if (j.firmId && rand() < 0.4) { j.debt = 1e6 + rand() * 2e7; if (rand() < 0.5) j.lender = "Alden Savings & Trust"; }
  },
  // failed firms: some with books for the receiver (loans on them, deeds listed and not), estates owed to the desks
  // (and to participants out of town), cash to pay them, lines still drawn, records open and closed long ago, an
  // epilogue due this month; and the firms that failed before the state
  deadFirms: (x) => {
    const lenders = (x.lenders ?? []).map((l) => l.name);
    for (const r of x.rivals ?? []) {
      if (r.failedM === undefined && rand() > 0.15) continue;
      if (r.failedM === undefined) { r.failedM = x.month - Math.floor(rand() * 90); r.endReason = "failed"; }
      if (rand() < 0.5) r.estate = Object.fromEntries([...lenders.filter(() => rand() < 0.4), "(participants out of town)"].map((k) => [k, rand() < 0.2 ? 0 : 1e5 + rand() * 5e6]));
      r.cash = rand() < 0.3 ? 0 : rand() * 8e6;
      if (rand() < 0.3) { r.lineBal = rand() * 3e6; r.lineBank = lenders[0]; }
      if (rand() < 0.3) r.bbls = [];
      if (rand() < 0.2) delete r.epilogueM;
      if (r.record && rand() < 0.4) delete r.record.end;
      if (r.record?.end && rand() < 0.4) r.record.end.m = x.month - 70;
    }
  },
  // books with works finishing (and some due later or on deeds sold), repositioned deeds well and badly kept, the
  // plant's care read off and absent, accounts too dry for the capital plan with and without line room, teams with
  // and without asset managers, space vacant for a while, and this month's lost tenants on the firms' deeds
  assetManagement: (x) => {
    const m = x.month;
    for (const r of x.rivals ?? []) {
      if (r.failedM !== undefined || !r.bbls.length) continue;
      if (rand() < 0.3) r.cash = rand() * 2e5;
      if (rand() < 0.15) delete r.condIdx; else if (rand() < 0.3) r.condIdx = 0.3 + rand() * 0.6;
      if (rand() < 0.2) delete r.markLand;
      if (rand() < 0.3 && r.team) { if (rand() < 0.5) delete r.team.am; else r.team.am = Math.floor(rand() * 3); }
      if (rand() < 0.15) delete r.team;
      for (const b of r.bbls) {
        if (rand() < 0.15) (r.works ??= {})[b] = { q: 0.5 + rand() * 0.5, doneM: m - Math.floor(rand() * 3) + (rand() < 0.3 ? 4 : 0), cost: 1e6 * rand() };
        if (rand() < 0.1) (r.cond ??= {})[b] = { grade: "good", m: m - 30, q: 0.4 + rand() * 0.5, c0: 0.5 + rand() * 0.3 };
        const roll = x.econ.streetRolls?.[b];
        if (roll && rand() < 0.3) { roll.vac = { ...(roll.vac ?? {}), office: m - Math.floor(rand() * 40) }; if (rand() < 0.3) delete roll.broker; }
        if (roll && rand() < 0.05) { delete roll.vac; roll.broker = true; }
        if (rand() < 0.05) (x.econ.streetFailed ??= []).push({ m, bbl: b, name: "Calloway Freight", sf: 5000 + rand() * 60000, use: "office", ...(rand() < 0.5 ? { why: "left" } : {}), ...(rand() < 0.5 ? { whyId: 7 } : {}) });
      }
      if (rand() < 0.1) (r.works ??= {}).nobody = { q: 0.7, doneM: m - 1, cost: 1e5 };
    }
  },
  // builders of every kind (on the bank and on their own money, boxes open and closed to a class, owner-users), some
  // stressed or dry or with no free place on their team, outlooks leaning both ways; the usual construction leverage
  // read this month already, never, or long ago
  streetReadAll: (x) => {
    const caps = ["merchant_builder", "developer_owner", "family_office", "owner_user", "value_add_fund", "pension_sma"];
    const builds = ["to_sell", "to_hold", "none"];
    for (const r of x.rivals ?? []) {
      if (r.failedM !== undefined || !r.mind) continue;
      if (rand() < 0.4) r.mind.capital = caps[Math.floor(rand() * caps.length)];
      if (rand() < 0.4) r.mind.build = builds[Math.floor(rand() * builds.length)];
      if (rand() < 0.3) r.mind.box = { ...r.mind.box, classes: rand() < 0.5 ? null : ["office", "retail"], land: rand() < 0.5 ? "never" : "to_build" };
      if (rand() < 0.4) r.mind.outlook = { ...r.mind.outlook, extrapolation: rand() * 2 - 1 };
      if (rand() < 0.1) r.stressMs = 2; else if (rand() < 0.1) r.cash = -1e5;
      if (r.mind.build !== "none") r.devTeam = { P: 1, slots: Math.floor(rand() * 3), L: 1, D: 30, E: 1e7, sizedM: x.month };
      // ...or a builder with no team on file (devTeam.ts devTeamOf sizes it), pencilling sites so its money binds
      if (r.mind.build !== "none" && rand() < 0.35) {
        delete r.devTeam;
        r.pencils = Array.from({ length: 2 + Math.floor(rand() * 8) }, (_, k) => ({ m: x.month - k, bbl: `p${k}` }));
        if (rand() < 0.5) r.cash = rand() * 4e7;
      }
    }
    const q = rand();
    if (q < 0.3) delete x.econ.ltcUsualM; else if (q < 0.6) { x.econ.ltcUsual = 0.5 + rand() * 0.3; x.econ.ltcNow = 0.4 + rand() * 0.4; x.econ.ltcUsualM = x.month - 3; }
    else if (q < 0.7) x.econ.ltcUsualM = x.month;
  },
  // the seller's situation (sellerAll's), firms that built the deed they sell (its team re-sized), failed sellers
  // with estates to pay, deal investors and ledgers on the deeds, deal logs absent, and register buys pending
  // frameBuysAll: firms with the money to finish a frame
  frameBuysAll: (x) => {
    for (const r of x.rivals ?? []) if (rand() < 0.6) r.cash = Math.max(r.cash, 0) * 3 + 3e7;
  },
  // tickRivalAssembly: a quarter's first month;  // tickRivalAssembly: a quarter's first month; builders handed the free lots touching a lot of theirs, and the cash
  // tickRivals: the branches a calm month misses. Some firms at the end of their arrears calendar (the desks take
  // the relationship: failure) or at a notice quarter (a deed in lieu); an empty firm with no money for its office
  // (wound up); the entry test's raise all but closed (a firm is born where the street is open)
  tickRivals: (x) => {
    const live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    for (const r of live) {
      const u = rand();
      if (u < 0.08) { r.stressMs = E.NOTICE_M + E.FORECLOSE_M; r.cash = Math.min(r.cash, -1e6); }
      else if (u < 0.16 && r.bbls.length) { r.stressMs = E.NOTICE_M + 2; r.cash = Math.min(r.cash, -1e6); }
      else if (u < 0.24 && !r.builderProf) {
        for (const [b, l] of Object.entries(x.cityLoans ?? {})) if (l.obligorId === r.id) delete x.cityLoans[b];
        if (x.cityJobs) x.cityJobs = x.cityJobs.filter((j) => j.firmId !== r.id);
        r.bbls = []; r.debt = 0; r.uncalled = 0; r.cash = 0; delete r.stressMs;
      }
    }
    if (rand() < 0.6) x.entryProgress = 0.999;
  },
  // tickOffTape: some quiet talks at or past the seller's deadline (it takes the bid, or the deed falls to the
  // tape), and some deeds in an approach listed (the talk goes onto the tape)
  tickOffTape: (x) => {
    for (const n of Object.values(x.negs ?? {})) {
      if (n.state !== "open") continue;
      if (n.via === "quiet") { const u = rand(); if (u < 0.4) n.T = x.month; else if (u < 0.6) n.T = x.month - 1; }
      else if (n.via === "approach" && n.buyer.k === "firm" && n.openedM < x.month && rand() < 0.15 && !x.listings.some((l) => l.bbl === n.bbl)) {
        x.listings.push({ bbl: n.bbl, ask: Math.round((n.priv?.F ?? 1e6) * 1.1), reserve: n.priv?.F ?? 1e6, listedM: x.month, expiresM: x.month + 6 });
      }
    }
  },
  tickRivalAssembly: (x) => {
    x.month = x.month - (x.month % 3) + 1;
    const owned = new Set([...(x.rivals ?? []).flatMap((r) => r.bbls), ...Object.keys(x.holdings ?? {})]);
    const keys = Object.keys(parcels);
    let at = Math.floor(rand() * keys.length);
    for (const r of x.rivals ?? []) {
      if (r.failedM !== undefined || E.mindOf(x, r).build === "none" || rand() > 0.6) continue;
      r.cash = Math.max(r.cash, 0) + 2e6;
      // two (or three) free lots of dirt that touch
      for (let k = 0; k < keys.length; k++) {
        const b = keys[(at + k) % keys.length];
        if (owned.has(b) || x.merged?.[b] || parcels[b].class !== "land" || x.cityLoans?.[b]) continue;
        const ns = (adjacency?.[b] ?? []).filter((n) => !owned.has(n) && !x.merged?.[n] && parcels[n]?.class === "land" && !x.cityLoans?.[n]);
        if (!ns.length) continue;
        for (const n of [b, ...ns.slice(0, rand() < 0.5 ? 1 : 2)]) { r.bbls.push(n); owned.add(n); }
        at = (at + k + 1) % keys.length;
        break;
      }
    }
  },
  // windDownAll: investors calling their money home  // windDownAll: investors calling their money home and heirs selling, on some firms, from a few months back
  windDownAll: (x) => {
    for (const r of x.rivals ?? []) {
      const u = rand();
      if (u < 0.25) r.homeBy = x.month - Math.floor(rand() * 30);
      else if (u < 0.45) r.sellByM = x.month + Math.floor(rand() * 18) - 4;
    }
    // a firm with four deeds or more due inside the time to sell them one by one (they go as one package where the
    // firms can fund it: portfoliosale.ts listWindDownPackage), and firms flush enough to close a book
    const big = (x.rivals ?? []).filter((r) => r.failedM === undefined && r.bbls.length >= 4);
    if (big.length && rand() < 0.7) {
      const r = big[Math.floor(rand() * big.length)];
      delete r.homeBy; r.sellByM = x.month + 1 + Math.floor(rand() * 3); delete r.stressMs;
      if (rand() < 0.3) (x.portfolios ??= []).push({ id: "pf-old", bbls: r.bbls.slice(0, 2), ask: 1e7, gross: 1e7, listedM: x.month - 1, expiresM: x.month + 6, cuts: 0, sellerId: r.id, reason: "x" });
      for (const f of x.rivals) if (f !== r && rand() < 0.7) { f.cash = Math.max(f.cash, 0) + 4e8; delete f.stressMs; }
      if (rand() < 0.3) x.cash = 5e8;
    }
  },
  // rivalBuysAll: firms with the money to close
  rivalBuysAll: (x) => {
    for (const r of x.rivals ?? []) if (rand() < 0.6) r.cash = Math.max(r.cash, 0) * 3 + 3e7;
  },
  // recordCompAll: the appraisers' open year dated back a year, so the next print closes it (propmarket.ts closeYear)
  recordCompAll: (x) => {
    for (const ix of [...Object.values(x.econ.capIdx ?? {}), x.econ.landIx]) if (ix?.cur && rand() < 0.6) ix.cur.yr -= 1;
    // the tape's measured discount on a sale against a deadline (comps.ts landForcedRead)
    if (rand() < 0.5) x.econ.landForced = { adj: 0.8 + rand() * 0.3, w: rand(), nF: 3, nM: 5 };
  },
  // positionAll: the heirs' and the called-home clocks, and leverage over the mandate's ceiling
  positionAll: (x) => {
    for (const r of x.rivals ?? []) {
      const u = rand();
      if (u < 0.2) r.homeBy = x.month + Math.floor(rand() * 30);
      else if (u < 0.4) r.sellByM = x.month + Math.floor(rand() * 40);
      else if (u < 0.55) r.debt = (r.aum ?? 0) * (0.5 + rand());
    }
  },
  // claimJobAll: firms with the money to carry a job (so a lot another firm holds is bought, firmSells), and a
  // town whose deal investors are all spoken for (so a start is held by the pool)
  claimJobAll: (x) => {
    for (const r of x.rivals ?? []) if (rand() < 0.5) r.cash = Math.max(r.cash, 0) * 5 + 2e7;
    if (x.investorPool && rand() < 0.5) {
      for (const k of Object.keys(x.investorPool.cap)) x.investorPool.used[k] = x.investorPool.cap[k];
      for (const r of x.rivals ?? []) r.ffNet = { cap: 0 };
    }
  },
  deedTransfers: (x) => {
    PREP.sellerAll(x);
    for (const r of x.rivals ?? []) {
      for (const b of r.bbls) {
        if (rand() < 0.2) (r.deliveredM ??= {})[b] = x.month - Math.floor(rand() * 30);
        if (rand() < 0.3) (r.deedCf ??= {})[b] = { cf: [x.month - 20, -1e6, x.month - 8, 8e4], from: x.month - 20 };
      }
      if (rand() < 0.2) delete r.deals;
      if (rand() < 0.05 && r.failedM === undefined) { r.failedM = x.month - 2; r.endReason = "failed"; r.estate = { "First Harbor Bank": 5e5 }; }
    }
    for (const b of Object.keys(x.streetDeedHolder ?? {})) if (rand() < 0.1) (x.registerBuys ??= {})[b] = { px: 1e6, from: "x:market" };
  },
  // the room's jitter (bands, records, deal terms); the year's pool drawn down by kind, firms' own networks and the
  // partners already signed on their deeds; the town's labour market and caps against the nation's
  investorsAll: (x) => {
    PREP.roomAll(x);
    const p = x.investorPool;
    if (p) for (const id of ["local", "family", "endowment", "pension"]) if (rand() < 0.5) p.used[id] = (p.cap[id] ?? 0) * rand() * 1.2;
    for (const r of x.rivals ?? []) {
      if (rand() < 0.3) r.ffNet = { cap: rand() * 2e7 };
      for (const b of r.bbls) if (rand() < 0.1) (r.jvs ??= {})[b] = { lp: 1e6, gp: 1e5, m: x.month - 5, src: { ff: rand() * 5e6, local: 1e6 }, committed: 2e6 };
    }
    if (rand() < 0.5) x.econ.unemployment = 0.03 + rand() * 0.08;
    // a year's pool struck afresh, on the town's savers (households.ts investableSurplus)
    if (rand() < 0.4) delete x.investorPool;
  },
  // the money's jitter; empty offices short of their rent (no deeds, rows, line or jobs), with principals of
  // every age and tenure, records long enough to read a return on; high-water marks unset, low and high
  rivalOffice: (x) => {
    PREP.rivalMoney(x);
    for (const r of x.rivals ?? []) {
      if (rand() < 0.4) r.peakEq = rand() < 0.3 ? 0 : rand() * 3e8;
      if (rand() < 0.3) r.devTeam = { P: Math.floor(rand() * 6), slots: 1, L: 1, D: 1, E: 1, sizedM: x.month };
      if (r.failedM !== undefined || rand() > 0.2) continue;
      r.bbls = []; r.lineBal = 0; delete r.stressMs; if (rand() < 0.8) r.uncalled = 0;
      r.cash = rand() * 3e4;
      for (const [k, row] of Object.entries(x.cityLoans ?? {})) if (row.obligorId === r.id) delete x.cityLoans[k];
      x.cityJobs = (x.cityJobs ?? []).filter((j) => j.firmId !== r.id || rand() < 0.2);
      if (r.mind && rand() < 0.8) {
        const y = 2000 + Math.floor(x.month / 12);
        r.mind.people = r.mind.people.map((p, i) => ({ ...p, born: y - 30 - Math.floor(rand() * 45), joinedM: rand() < 0.5 ? x.month - Math.floor(rand() * 60) : p.joinedM }));
        if (rand() < 0.3) delete r.endSpunM;
      }
      if (rand() < 0.6) {
        const nav = 1e7 + rand() * 5e7;
        r.record = { openM: x.month - 60, nav, fIn: 0, fOut: 0, idx: 1 + rand(), cf: [], yr: [], cm: x.month - 1 };
        for (let m = x.month - 60 - (x.month % 12); m < x.month; m += 12) r.record.yr.push(m, nav * (0.5 + rand()), 0.8 + rand() * 0.6);
        if (rand() < 0.5) { r.record.cf = [x.month - 40, -2e6, x.month - 20, 3e6]; r.record.np = 2; r.record.cn = 2; r.record.yn = r.record.yr.filter((_, i) => i % 3 === 0).map(() => 0); }
        // a book distributed before it closed: small January NAVs, the money paid out to its partners
        else if (rand() < 0.6) { for (let i = 1; i < r.record.yr.length; i += 3) r.record.yr[i] = 1e3 + rand() * 1e4; r.record.cf = [x.month - 30, 4e7 * rand(), x.month - 6, 2e7 * rand()]; }
      }
      if (rand() < 0.3) r.lenderRel = { "First Harbor Bank": 20 + rand() * 60, "Alden Savings & Trust": rand() * 40 };
      if (rand() < 0.3) r.creditRec = { loans: Math.floor(rand() * 9), defaults: Math.floor(rand() * 2) };
    }
  },
  // the bills' and the record's jitter; floating rows with caps live and lapsed; ledgers missing, stale,
  // mid-quarter, with a look-back due (twelve months collected) in every class and with bad ones
  rivalMoney: (x) => {
    PREP.amortizeRows(x);
    PREP.closeRecordMonth(x);
    for (const row of Object.values(x.cityLoans ?? {})) {
      if (rand() < 0.3) { row.product = rand() < 0.5 ? "harbor" : ["harborFloat", "savingsFloat", "agencyArm", "cordage"][Math.floor(rand() * 4)]; }
      if (rand() < 0.2) delete row.spread;
      if (rand() < 0.2) row.cap = { strike: 1 + rand() * 4, expiresM: x.month + Math.floor(rand() * 24) - 12 };
    }
    for (const r of x.rivals ?? []) {
      if (rand() < 0.3) { delete r.deedCf; continue; }
      r.deedCf ??= {};
      if (rand() < 0.3) r.deedCf["9999999999"] = { cf: [x.month - 5, -1e6] };
      for (const b of r.bbls) {
        const q = rand();
        if (q < 0.3) delete r.deedCf[b];
        else {
          const l = (r.deedCf[b] ??= { cf: [] });
          if (rand() < 0.4) l.cf = [x.month - 30, -2e6, x.month - (x.month % 3) + 2, rand() * 1e4];
          if (rand() < 0.4) { l.nn = 11 + Math.floor(rand() * 3); l.ni = rand() < 0.1 ? -5 : rand() * 3e6; l.uw = [x.month - 12, rand() < 0.1 ? 0 : rand() * 3e6, Math.floor(rand() * 5)]; }
        }
      }
      if (rand() < 0.3) r.lb = { e: { office: [0.1, 0.02, 2, x.month - 9] } };
    }
  },
  // records missing (opened, backfilled from the equity history), ended, with flows in and out, long cash-flow
  // windows to trim, in January and not
  closeRecordMonth: (x) => {
    for (const r of x.rivals ?? []) {
      const q = rand();
      if (q < 0.25) { delete r.record; if (rand() < 0.7) r.eqHist = Array.from({ length: Math.floor(rand() * 15) }, (_, i) => [i + 1, rand() * 1e8 - 1e7]); }
      else if (r.record) {
        if (q < 0.35) r.record.end = { m: x.month - 1, v: rand() * 1e8, why: "woundUp" };
        r.record.fIn = rand() * 1e7; r.record.fOut = rand() * 5e6;
        if (rand() < 0.4) { r.record.cf = []; for (let m = x.month - 90; m < x.month; m += 3) r.record.cf.push(m, rand() * 1e6); }
        if (rand() < 0.3) r.record.ik = r.record.cf.slice();
        if (rand() < 0.3) r.record.np = Math.floor(rand() * 9);
        if (rand() < 0.3) { r.record.yr = []; for (let i = 0; i < Math.floor(rand() * 14); i++) r.record.yr.push(12 * i, rand() * 1e8, rand() * 2); delete r.record.yn; }
      }
      r.aum = rand() * 3e8; r.cash = rand() * 3e7 - 5e6;
    }
    if (rand() < 0.4) x.month = 12 * Math.floor(x.month / 12 + 1);
  },
  // deeds that traded (a new holder's salt), pinned to families that used to be firms (some traded since), the
  // city's land, firms' and the player's deeds
  holdersAll: (x) => {
    const keys = Object.keys(parcels), pick = () => keys[Math.floor(rand() * keys.length)];
    const kinds = ["local", "estate", "institution", "partnership", "developer"], tiers = ["major", "middle", "small"];
    x.retiredHolders = Array.from({ length: 3 }, (_, i) => ({ id: `x${i}`, name: `Former Firm ${i}`, kind: kinds[i % 5], tier: tiers[i % 3], since: 1990 + i, note: "was a firm" }));
    for (let i = 0; i < 300; i++) {
      const b = pick(), r = rand();
      if (r < 0.3) (x.deedSalt ??= {})[b] = Math.floor(rand() * (x.month + 1));
      else if (r < 0.5) { (x.deedHolder ??= {})[b] = { id: `x${i % 4}`, m: x.month - 5 }; if (rand() < 0.4) (x.lastTradeM ??= {})[b] = x.month - Math.floor(rand() * 10); }
      else if (r < 0.55) (x.civicLand ??= {})[b] = { kind: "park", fromM: x.month };
      else if (r < 0.6 && x.rivals?.length) x.rivals[Math.floor(rand() * x.rivals.length)].bbls.push(b);
    }
  },
  // every month of the quarter; firms stressed, failed, flush and short; a street with no land fund
  tickBrokerSurvey: (x) => {
    x.month += Math.floor(rand() * 3);
    for (const r of x.rivals ?? []) {
      if (rand() < 0.15) r.stressMs = 2;
      if (rand() < 0.3) r.cash = rand() < 0.5 ? 1e5 : 4e8;
    }
  },
  // every month of the year; a last year's tally that passes the censoring rule and one that does not; a street with
  // its land funds (pure bankers), without them (the entrant's view), and builders stressed
  tickLandSurvey: (x) => {
    x.month += Math.floor(rand() * 12);
    if (rand() < 0.5) x.econ.landSurveyTally = Array.from({ length: 11 }, (_, i) => [x.month - 11 + i, 2, rand() < 0.5 ? 0 : 2]);
    for (const r of x.rivals ?? []) {
      if (r.mind && rand() < 0.3) { r.mind.box.land = "to_bank"; r.mind.build = rand() < 0.5 ? "none" : "to_sell"; }
      if (rand() < 0.15) r.stressMs = 2;
    }
  },
  // your deeds, and on them a book on the market (young and stale, bids live and lapsed, an ask in and out of reach),
  // an approach with and without its bid, or none (funds behind their pace ring, once; calls switched off)
  // books on the tape: yours (some deeds gone), a firm's (some sold off it), an anonymous seller's and a desk's REO
  // (fresh, cut four and nine times, with its books and talks); asks under the bids and over them, on a quarter's
  // turn and off it, lapsed and live; firms flush and short; a firm failing this month with its whole book
  tickPortfolios: (x) => {
    prepDeeds(x);
    const own = Object.keys(x.holdings ?? {});
    const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    for (const r of firms) if (rand() < 0.3) r.cash = rand() < 0.5 ? 2e5 : 8e8;
    const lenders = (x.lenders ?? []).map((l) => l.name);
    const owned = new Set([...own, ...firms.flatMap((r) => r.bbls)]);
    const free = Object.keys(parcels).filter((b) => !owned.has(b) && parcels[b]?.class !== "land").slice(0, 400);
    const pick = (arr, n) => { const out = []; for (let i = 0; i < n && arr.length; i++) out.push(arr[Math.floor(rand() * arr.length)]); return [...new Set(out)]; };
    const book = (bbls, extra) => {
      const gross = bbls.length * 6e6;
      const listedM = x.month - Math.floor(rand() * 13);
      return { id: `pf${Math.floor(rand() * 1e9)}`, bbls, ask: Math.round(gross * (0.4 + rand() * 1.2)), gross, listedM,
        expiresM: rand() < 0.3 ? x.month : x.month + 6, cuts: Math.floor(rand() * 3), reason: "test", ...extra };
    };
    x.portfolios = [];
    if (own.length >= 2 && rand() < 0.6) {
      const bbls = own.slice(0, 2 + Math.floor(rand() * 4));
      x.portfolios.push(book(bbls, { player: true, ...(rand() < 0.6 ? { ask: 1e5 * bbls.length, reserve: 1e5 } : {}) }));
      for (const b of bbls) if (x.holdings[b]) x.holdings[b].inPackage = true;
      if (rand() < 0.2) delete x.holdings[bbls[bbls.length - 1]];
    }
    const seller = firms.find((r) => r.bbls.length >= 3);
    if (seller && rand() < 0.7) {
      const p = book(seller.bbls.slice(0, 3 + Math.floor(rand() * 3)), { sellerId: seller.id, ...(rand() < 0.5 ? { reserve: Math.round(1e7 * rand()) } : {}) });
      x.portfolios.push(p);
      if (rand() < 0.2) seller.bbls = seller.bbls.filter((b) => b !== p.bbls[0]);
    }
    if (free.length && rand() < 0.5) x.portfolios.push(book(pick(free, 4), {}));
    if (free.length && lenders.length) {
      for (const cuts of [0, 3, 7, 9]) {
        if (rand() < 0.4) continue;
        const bbls = pick(free, 4 + Math.floor(rand() * 3));
        const books = {};
        for (const b of bbls) if (rand() < 0.6) books[b] = { reoBook: 4e6, reoLoss: Math.round(1e6 * rand()), ...(rand() < 0.3 ? { reoShare: 0.5 } : {}) };
        const p = book(bbls, { reo: true, sellerLender: lenders[Math.floor(rand() * lenders.length)], reoBorrower: `Borrower ${cuts}`, cuts, reoBooks: books });
        if (rand() < 0.5) p.listedM = x.month - 3 * (1 + Math.floor(rand() * 4));
        if (rand() < 0.4) p.talks = { yourPrice: Math.round(p.ask * 0.8), theirPrice: Math.round(p.ask * 1.1), openedM: x.month - 1 };
        x.portfolios.push(p);
      }
    }
    const big = firms.filter((r) => r.bbls.length >= 4);
    if (big.length && rand() < 0.5) { const r = big[Math.floor(rand() * big.length)]; r.failedM = x.month; }
  },
  tickPortfolio: (x) => {
    prepDeeds(x);
    const own = Object.keys(x.holdings ?? {});
    const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    for (const r of firms) {
      // a closed-end fund raised a year or two ago and behind its pace (rivals.ts deployRamp)
      if (["value_add_fund", "opportunity_fund", "land_fund"].includes(r.mind?.capital) && rand() < 0.8) { r.fundSize = 3e8; r.uncalled = 2e8; delete r.fundEndM; r.fundM = x.month - 16 - Math.floor(rand() * 16); r.fundDeployed = Math.round(r.fundSize * rand() * 0.06); }
      if (rand() < 0.2) r.rangPlayerM = x.month - 3;
      if (rand() < 0.3) r.cash = rand() < 0.5 ? 2e5 : 6e8;
    }
    const k = rand();
    if (k < 0.55 && own.length >= 2) {
      const bbls = own.slice(0, 2 + Math.floor(rand() * 6));
      const ask = Math.round(bbls.length * 5e6 * (0.3 + rand() * 1.5));
      const f = firms[Math.floor(rand() * firms.length)];
      const bids = rand() < 0.5 && f ? [{ name: f.name, firmId: f.id, price: Math.round(ask * 0.9), expiresM: x.month + (rand() < 0.5 ? 1 : -1), limit: 1.08 }] : [];
      x.portfolioSale = { bbls, ask, listedM: x.month - Math.floor(rand() * 12), sumOfParts: ask, bids, ...(rand() < 0.3 ? { unsolicited: true } : {}) };
      if (rand() < 0.2) for (const b of bbls.slice(1)) delete x.holdings[b];
    } else delete x.portfolioSale;
    if (rand() < 0.15) x.noUnsolicited = true;
  },
  // lots on their review month (traded two to five years ago), traded a year ago, the city's, firms'; a belief over
  // the market; land funds that bank and do not build, stressed, short of cash and flush
  // every listing's door: a live job on its lot (some half-built), rolls with leases run out, unstamped (a firm's
  // and an anonymous seller's), struck this month on a factor, months old, asks under the withdraw line and the floor,
  // in distress, in talks, a holder re-reading its floor (its own and another's), a reserve over the ask, a desk's REO
  // run out, lapsed, held by you, the city's
  // firms' loans in workout past the cure period (some held by a note buyer, some short of it), owners' notes in
  // default (some on a firm's deed or already listed), shops that know you (and the calls switched off)
  // notes a year or less from their balloon (some already read this term, some in default or on a deed you hold),
  // holders with cash, a year's CFADS and nothing; works done and not; the reveal not yet run; holders with an
  // event this month (a death's review, a retirement's, a divorce's); deeds on their basis month's anniversary
  listReviews: (x) => {
    for (const sl of Object.values(x.streetLoans ?? {})) {
      const r = rand();
      if (r < 0.3) { sl.maturityM = x.month + 1 + Math.floor(rand() * 12); if (rand() < 0.8) delete sl.leadM; else sl.leadM = sl.originM; if (rand() < 0.3) sl.balance = Math.round(sl.balance * (1.2 + rand())); }
      if (rand() < 0.05) sl.status = "default";
      if (rand() < 0.2) (x.holderCash ??= {})[sl.holderId] = rand() < 0.5 ? 0 : Math.round(sl.balance * rand());
    }
    const keys = Object.keys(parcels), h0 = Object.values(x.holdings ?? {})[0];
    for (let i = 0; i < 6; i++) {
      const b = keys[Math.floor(rand() * keys.length)];
      (x.deedWorks ??= {})[b] = { q: 0.5 + rand() * 0.4, doneM: x.month - (rand() < 0.6 ? 0 : -3), cost: 1e5, holderId: "s0" };
    }
    if (rand() < 0.3) { delete x.holdRevealM; if (rand() < 0.6) delete x.holderPrem; }
    const reasons = ["retire", "divorce", undefined];
    for (const [id, l] of Object.entries(x.holderLife ?? {})) if (rand() < 0.2) { l.reviewM = x.month; const w = reasons[Math.floor(rand() * 3)]; if (w) l.reviewWhy = w; else delete l.reviewWhy; }
    for (const b of keys) {
      const rec = parcels[b];
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      const r = rand();
      if (r < 0.3) (x.lastTradeM ??= {})[b] = x.month - 12 * (1 + Math.floor(rand() * 5));
      else if (r < 0.35 && h0) x.holdings[b] ??= JSON.parse(JSON.stringify(h0));
    }
  },
  // the fiscal year's close (and not), institutions' books read before (a market that fell, one that rose) and not,
  // the register's appraisals on some deeds
  listRebalance: (x) => {
    if (rand() < 0.7) x.month = 12 * Math.floor(x.month / 12) + 6;
    const keys = Object.keys(parcels);
    for (let i = 0; i < 200; i++) { const b = keys[Math.floor(rand() * keys.length)]; if (rand() < 0.5) (x.streetDeedValue ??= {})[b] = Math.round(1e6 + rand() * 3e7); }
    if (x.holderAlloc && rand() < 0.5) for (const a of Object.values(x.holderAlloc)) { a.eq *= 0.5 + rand(); a.other = Math.round(a.other * (0.2 + rand())); }
    else if (rand() < 0.5) delete x.holderAlloc;
  },
  listDefaults: (x) => {
    for (const cl of Object.values(x.cityLoans ?? {})) {
      const r = rand();
      if (r < 0.35) { cl.status = "workout"; cl.arrearsMs = 6 + Math.floor(rand() * 4); if (rand() < 0.15) cl.heldBy = "r0"; }
      else if (r < 0.45) { cl.status = "workout"; cl.arrearsMs = Math.floor(rand() * 6); }
    }
    for (const sl of Object.values(x.streetLoans ?? {})) if (rand() < 0.08) sl.status = "default";
    x.brokerRel = {};
    for (const id of ["b0", "b1", "b2"]) if (rand() < 0.7) x.brokerRel[id] = { name: `Shop ${id}`, fees: Math.floor(rand() * 6), lastFeeM: x.month - Math.floor(rand() * 100), ignores: Math.floor(rand() * 2) };
    if (rand() < 0.15) x.brokersOff = true;
  },
  // the month moved across two years of the register's founded lives; estates at their distribution (and their
  // trusts'), bills and buyouts falling due with cash and without; an older save's pending exits; the record of who
  // holds what read or not
  listHolderExit: (x) => {
    x.month += Math.floor(rand() * 24);
    const held = Object.entries(x.streetDeedHolder ?? {});
    const ids = [...new Set(held.map(([, id]) => id))];
    for (const id of ids) {
      const r = rand();
      const st = ((x.holderLife ??= {})[id] ??= { gen: 0 });
      if (r < 0.08) st.estate = { diedM: x.month - 12, lettersM: x.month - 9, taxDueM: x.month - 3, distM: x.month - Math.floor(rand() * 2), reason: rand() < 0.3 ? "trust" : "estate" };
      else if (r < 0.2) { st.needs = [{ dueM: x.month - Math.floor(rand() * 3), usd: Math.round(1e5 + rand() * 5e6), ratePct: rand() < 0.5 ? 0 : 9, sinceM: x.month - 6, what: ["buyout", "estateTax", "commission"][Math.floor(rand() * 3)], to: "someone" }]; if (rand() < 0.6) (x.holderCash ??= {})[id] = Math.round(rand() * 4e6); }
    }
    // a later generation's people on the record (holderLife.ts livesOf reads them every time), one dying this month,
    // in every legal form; the generation drawn wide so the register's index of deaths is new to it
    const forms = ["family", "developer", "llc", "trust", "general_partnership", "settled"];
    for (const id of ids) {
      if (rand() >= 0.12) continue;
      const st = ((x.holderLife ??= {})[id] ??= { gen: 0 });
      const form = forms[Math.floor(rand() * forms.length)];
      const role = (k) => form === "general_partnership" || form === "llc" ? "partner" : k === 0 ? "head" : "spouse";
      const n = 1 + Math.floor(rand() * 3);
      st.gen = 1000 + Math.floor(rand() * 1e6);
      st.form = form; st.anchorM = x.month - 24;
      st.people = Array.from({ length: n }, (_, k) => ({ role: role(k), sex: rand() < 0.5 ? "m" : "f", bornM: x.month - 700 - k * 30, diedM: k === 0 || rand() < 0.3 ? x.month : x.month + 120 }));
      st.heirs = Array.from({ length: Math.floor(rand() * 3) }, (_, k) => ({ role: "child", sex: rand() < 0.5 ? "m" : "f", bornM: x.month - 400 - k * 20, diedM: x.month + 400 }));
      delete st.applied; delete st.left; delete st.estate;
    }
    if (rand() < 0.4 && held.length) x.holderPend = [{ id: "s1", m: x.month - 1, bbls: held.slice(0, 3).map(([b]) => b), distress: rand() < 0.5, kind: rand() < 0.5 ? "estate" : "partnership" }];
    if (rand() < 0.2) delete x.streetDeedHolder;
  },
  repriceTape: (x) => {
    const L = x.listings ?? [], jobs = x.cityJobs ?? [], talk = Object.values(x.talks ?? {})[0], h0 = Object.values(x.holdings ?? {})[0];
    L.forEach((l, i) => {
      const r = rand();
      if (r < 0.04 && jobs.length) { const j = JSON.parse(JSON.stringify(jobs[i % jobs.length])); j.bbl = l.bbl; if (rand() < 0.3) j.orphaned = true; jobs.push(j); if (rand() < 0.3 && L.find((m) => m.halfBuilt)) l.halfBuilt = JSON.parse(JSON.stringify(L.find((m) => m.halfBuilt).halfBuilt)); }
      if (l.roll && rand() < 0.3) for (const t of l.roll) if (rand() < 0.4) t.endM = x.month - 1 - Math.floor(rand() * 3);
      if (rand() < 0.25) { delete l.roll; delete l.occ; if (rand() < 0.4 && x.rivals?.length) l.sellerId = x.rivals[i % x.rivals.length].id; }
      if (rand() < 0.15) { l.askFactor = 0.6 + rand() * 0.6; l.listedM = x.month; }
      else if (rand() < 0.4) l.listedM = x.month - Math.floor(rand() * 10);
      if (rand() < 0.3) l.ask = Math.round(l.ask * (0.3 + rand() * 0.8));
      if (rand() < 0.15) l.distress = !l.distress;
      if (rand() < 0.1 && talk) (x.talks ??= {})[l.bbl] = JSON.parse(JSON.stringify(talk));
      if (rand() < 0.4) { const h = E.holderOf(x, parcels, l.bbl); if (h) l.holder = rand() < 0.8 ? h.id : "s0"; }
      if (rand() < 0.2) l.reserve = Math.round(l.ask * (0.5 + rand()));
      if (rand() < 0.1 && x.lenders?.length) { l.receiverFor = x.lenders[i % x.lenders.length].name; l.expiresM = x.month - Math.floor(rand() * 2); }
      else if (rand() < 0.15) l.expiresM = x.month - Math.floor(rand() * 2);
      if (rand() < 0.03 && h0) x.holdings[l.bbl] ??= JSON.parse(JSON.stringify(h0));
      if (rand() < 0.03) (x.civicLand ??= {})[l.bbl] = { kind: "park", fromM: x.month };
    });
    if (x.cityJobs) x.cityJobs = jobs;
  },
  landSales: (x) => {
    const lots = Object.keys(parcels).filter((b) => parcels[b]?.class === "land" && parcels[b].lotArea > 0);
    for (const b of lots) {
      const r = rand();
      if (r < 0.5) (x.lastTradeM ??= {})[b] = x.month - 12 * (2 + Math.floor(rand() * 4));
      else if (r < 0.6) (x.lastTradeM ??= {})[b] = x.month - 12;
      else if (r < 0.63) (x.civicLand ??= {})[b] = { kind: "park", fromM: x.month };
      else if (r < 0.66 && x.rivals?.length) x.rivals[Math.floor(rand() * x.rivals.length)].bbls.push(b);
    }
    if (rand() < 0.5) { x.econ.landMkt = 1 + rand(); x.econ.landBelief = 0.5 + rand(); }
    for (const r of x.rivals ?? []) {
      if (r.mind && rand() < 0.4) { r.mind.box.land = "to_bank"; r.mind.build = "none"; }
      if (rand() < 0.2) r.stressMs = rand() < 0.5 ? 0 : 3;
      if (rand() < 0.3) r.cash = rand() < 0.5 ? -1e6 : 5e8;
    }
  },
  noteStreetSubjectRents: (x) => {
    prepSubject(x);
    const rolls = x.econ.streetRolls ?? {}, uses = [undefined, "office", "retail", "industrial", "multifamily"];
    for (const [b, roll] of Object.entries(rolls)) {
      for (const t of roll.t ?? []) {
        if (rand() < 0.25) {
          t.startM = x.month;
          if (rand() < 0.3) { const u = uses[Math.floor(rand() * uses.length)]; if (u) t.use = u; else delete t.use; }
          if (rand() < 0.4) t.freeUntilM = x.month + Math.floor(rand() * 12); else if (rand() < 0.3) delete t.freeUntilM;
          if (rand() < 0.1) t.endM = x.month + Math.floor(rand() * 3);
          if (rand() < 0.05) t.rentPsf = 0;
        }
      }
      const h0 = Object.values(x.holdings ?? {})[0];
      if (rand() < 0.03 && h0) x.holdings[b] ??= JSON.parse(JSON.stringify(h0));
    }
  },
  // the quotes on desks of every appetite and record, a town with a tape of its own (local vol and drift, a land
  // index), an outlook and a window that move the standards, a scale for the least loan
  // the register's changes of hands since the last read: a new holder (with and without a sale to the
  // market), a deed with no holder on record, deeds that left (merged, a stray record), a desk's receiver
  // listing, notes in default and shared, values to re-read, accounts to open and to close
  readHolders: (x) => {
    PREP.streetShopAll(x);
    const reg = E.register(x, parcels), keys = Object.keys(parcels);
    const seen = (x.streetDeedHolder ??= {}), vals = (x.streetDeedValue ??= {}), buys = (x.registerBuys ??= {});
    for (const b of Object.keys(seen)) {
      const r = rand();
      if (r < 0.04) seen[b] = reg[Math.floor(rand() * reg.length)].id;
      else if (r < 0.07) delete seen[b];
      if (rand() < 0.05) buys[b] = { px: Math.round(rand() * 6e6), from: "x:market" };
      if (rand() < 0.1) delete vals[b]; else if (rand() < 0.05 && vals[b] !== undefined) vals[b] = Math.round(vals[b] * (0.5 + rand()));
    }
    for (let i = 0; i < 4; i++) { const b = keys[Math.floor(rand() * keys.length)]; seen[b] ??= reg[Math.floor(rand() * reg.length)].id; buys[b] ??= { px: 1e6, from: "x:market" }; }
    seen["9999999999"] = reg[0].id; vals["9999999999"] = 5e5;
    if (rand() < 0.5) { x.merged ??= {}; for (const b of Object.keys(x.streetLoans ?? {}).slice(3, 5)) x.merged[b] = keys[0]; }
    const lb = Object.keys(x.streetLoans ?? {});
    if (lb.length && x.listings.length && rand() < 0.6) { const b = lb[Math.floor(rand() * lb.length)]; x.listings.push({ ...x.listings[0], bbl: b, receiverFor: x.streetLoans[b].lender }); }
    for (const sl of Object.values(x.streetLoans ?? {})) {
      if (rand() < 0.08) { sl.dflt = true; sl.status = "default"; sl.arrearsMs = 1 + Math.floor(rand() * 5); }
      if (rand() < 0.05) sl.balance = Math.round(sl.value * (0.9 + rand()));
    }
    x.holderCash ??= {};
    for (const h of reg) if (rand() < 0.1) delete x.holderCash[h.id];
    x.holderCash.gone = 12345;
    x.holderPrem ??= {}; x.holderPrem["9999999998"] = { holderId: reg[0].id, pp: 3, m: x.month - 1, px: 1e6 };
  },
  // the month's calendar: balloons due (renewed, paid down, extended, syndicated, unpaid and listed), coupons
  // missed by holders out of cash, notes ripe for the court, floaters, defaults curing, lots folded into sites
  tickStreetLoans: (x) => {
    PREP.readHolders(x);
    const m = x.month;
    for (const sl of Object.values(x.streetLoans ?? {})) {
      const r = rand();
      if (r < 0.12) sl.maturityM = m - Math.floor(rand() * 3);
      else if (r < 0.16) { sl.maturityM = m; sl.balloonM = m - Math.floor(rand() * 8); sl.arrearsMs = 1 + Math.floor(rand() * 6); }
      else if (r < 0.19) sl.arrearsMs = 19 + Math.floor(rand() * 3);
      else if (r < 0.23) { sl.arrearsMs = 1 + Math.floor(rand() * 4); sl.dflt = rand() < 0.5 ? true : undefined; }
      if (rand() < 0.08) sl.extensions = Math.floor(rand() * 3);
      if (rand() < 0.08) sl.spread = 1 + rand() * 3;
      if (rand() < 0.05) sl.noiYr = 0;
      if (rand() < 0.05) sl.balance = 0;
    }
    const cf = (x.holderCfads ??= {});
    for (const id of Object.keys(cf)) if (rand() < 0.15) cf[id] = { cfads: -Math.round(rand() * 2e6), cap: Math.round(rand() * 1e6) };
    for (const id of Object.keys(x.holderCash ?? {})) if (rand() < 0.15) x.holderCash[id] = 0;
  },
  // the street's notes and the desks' books: shares, interest-only months, floaters, books near their limits
  streetShopAll: (x) => {
    PREP.quotesAll(x);
    const prods = ["harbor", "savings", "cordage", "conduit", "land", "tideLand", "pelican"];
    for (const l of x.lenders ?? []) {
      if (rand() < 0.3) l.book = l.book * (0.2 + rand() * 2);
      if (rand() < 0.2) l.capital = l.capital * (0.1 + rand());
    }
    for (const sl of Object.values(x.streetLoans ?? {})) {
      if (rand() < 0.15) sl.share = 0.2 + rand() * 0.8;
      if (rand() < 0.2) sl.originM = x.month - Math.floor(rand() * 40);
      if (rand() < 0.1) sl.product = prods[Math.floor(rand() * prods.length)];
      if (rand() < 0.05) sl.ratePct = 0;
      if (rand() < 0.1) sl.balance = Math.round(sl.balance * (0.5 + rand()));
    }
  },
  quotesAll: (x) => {
    prepSubject(x);
    const e = x.econ, pick = (a) => a[Math.floor(rand() * a.length)];
    for (const l of x.lenders ?? []) {
      if (rand() < 0.15) l.failedM = x.month - 1;
      if (rand() < 0.4) l.appetite = rand() * 1.15;
      if (rand() < 0.3) { l.balEw = { income: rand() * 1e8, construction: rand() * 1e7, land: rand() * 1e6 }; l.lossEw = { income: rand() * 2e6, construction: rand() * 1e6, land: rand() * 1e5 }; }
    }
    if (rand() < 0.5) delete e.deskPx;
    if (rand() < 0.5) { e.landSigma = {}; e.landDrift = {}; for (const k of ["office", "retail", "multifamily", "industrial"]) { if (rand() < 0.8) e.landSigma[k] = rand() * 0.2; if (rand() < 0.8) e.landDrift[k] = rand() * 0.1 - 0.04; } }
    if (rand() < 0.5 && e.history?.length) { const n = 40 + Math.floor(rand() * 100); const h0 = e.history[0]; e.history = Array.from({ length: n }, (_, i) => ({ ...h0, landIdx: Math.exp(0.002 * i + 0.05 * Math.sin(i / 5)) * (rand() < 0.03 ? 0 : 1) })); }
    if (rand() < 0.3 && e.nat) e.nat.inflExp = rand() * 0.06;
    if (rand() < 0.3) e.creditIdxMean = 0.7 + rand() * 0.5;
    if (rand() < 0.3) x.bankApp = rand() * 1.15;
    if (rand() < 0.3) x.loanScale = 0.3 + rand() * 3;
    if (rand() < 0.3) for (const k of Object.keys(e.capRate)) e.capRate[k] *= 0.6 + rand() * 0.8;
    if (rand() < 0.2) e.capRate[pick(Object.keys(e.capRate))] = 0;
    if (rand() < 0.3 && e.nat) e.nat.creditNat = rand();
  },
  // the desks' books (quotesAll's), and the player's name at each: files from cold to old friends, a record, marks on
  // the standing, desks holding much of the player's paper or leaning into a class, the town's size and prices
  // the line's book (creditAll's: a fund, co-owned deeds, deposits, loans and mezz), and every claim on net worth:
  // syndicated deeds (a deal's balances, a period open in surplus or shortfall, a deal whose deed is gone), JV
  // partners, jobs in the ground (the fund's, co-owned, syndicated), notes performing and not, a trust note, a
  // receiver's claim, brokers owed, a facility
  netWorthAll: (x) => {
    PREP.creditAll(x);
    const m = x.month, hs = Object.values(x.holdings ?? {}), keys = Object.keys(parcels);
    const deal = (bbl) => {
      const lpCap = 1e6 + rand() * 5e6, gpCap = lpCap * (0.05 + rand() * 0.2);
      return { bbl, investor: "Investor LP", formedM: m - 20, lpShare: 0.7 + rand() * 0.25, lpCommit: lpCap * 1.2, lpCalled: lpCap * rand(), lpDist: 0, gpIn: gpCap, gpDist: 0,
        hurdles: [0.08, 0.12, 0.15].slice(0, 1 + Math.floor(rand() * 3)), promotes: [0.2, 0.3, 0.4], lpBal: [0, 0, 0].map(() => lpCap * (0.5 + rand())), gpBal: gpCap * rand(),
        lpCap, gpCap, pending: (rand() - 0.5) * 6e5 * (rand() < 0.3 ? 0 : 1), tagged: 0, settled: 0, lpFlows: [] };
    };
    for (const h of hs) {
      if (h.fundOwned || h.fundShare) continue;
      const r = rand();
      if (r < 0.25) (x.syndications ??= {})[h.bbl] = deal(h.bbl);
      else if (r < 0.4) h.jv = { partner: "Partner LP", share: 0.2 + rand() * 0.5, sinceM: m - 12, price: 1e6 };
    }
    for (const d of Object.values(x.syndications ?? {})) d.promotes = d.promotes.slice(0, d.hurdles.length);
    if (rand() < 0.5) (x.syndications ??= {})["9999999999"] = deal("9999999999");
    const d0 = Object.values(x.developments ?? {})[0];
    if (d0) for (const h of hs) if (rand() < 0.3) x.developments[h.bbl] = { ...JSON.parse(JSON.stringify(d0)), bbl: h.bbl, equitySpent: rand() * 4e6, drawn: rand() * 6e6, reserveUsed: rand() * 1e5, loanBalance: rand() * 8e6, costTotal: 2e7 };
    const ob = x.rivals ?? [], perfs = ["performing", "nonperforming"];
    x.notes = Array.from({ length: Math.floor(rand() * 5) }, (_, i) => ({ id: `n${i}`, bbl: keys[Math.floor(rand() * keys.length)], address: "1 Main St", originator: "First Harbor Bank",
      obligorId: ob.length && rand() < 0.8 ? ob[Math.floor(rand() * ob.length)].id : "gone", obligor: "A Firm", face: 5e6, ratePct: 6, maturityM: m + 30,
      perf: perfs[Math.floor(rand() * 2)], boughtM: m - 3, basis: 1e6 + rand() * 6e6, collected: 0, mods: 0 }));
    if (rand() < 0.3) x.trustNote = { balance: rand() * 2e6, monthly: 1e4, fromM: m - 2 };
    if (rand() < 0.3) x.receivership = [{ from: "First Harbor Bank", amount: 4e5, payM: m + 6, ...(rand() < 0.6 ? { seizedM: m - 1 } : {}) }];
    if (rand() < 0.3) rand();   // the auction deposit this drew for is gone (the auction was removed); the draw is kept
    if (rand() < 0.3) x.leasingPayables = [{ bbl: keys[0], amount: rand() * 2e5, m }];
    if (rand() < 0.3 && x.facility) x.facility.balance *= rand() * 2;
  },
  playerQuoteAll: (x) => {
    PREP.quotesAll(x);
    const e = x.econ, kinds = ["forced", "deficiency", "seized", "dpo"];
    for (const l of x.lenders ?? []) {
      if (rand() < 0.6) x.lenderRel[l.name] = Math.floor(rand() * 101);
      if (rand() < 0.4) l.yours = l.book * rand() * 0.2;
      if (rand() < 0.5) l.classBook = { office: rand() * 3e8, retail: rand() * 1e8, multifamily: rand() * 4e8, industrial: rand() * 5e7 };
      if (rand() < 0.1) l.book = 0;
    }
    if (rand() < 0.5) x.creditRec = { loans: Math.floor(rand() * 20), defaults: Math.floor(rand() * 3) };
    x.sponsor ??= { events: [] };
    for (let i = 0; i < 3; i++) if (rand() < 0.3) x.sponsor.events.push({ m: x.month - Math.floor(rand() * 60), kind: kinds[Math.floor(rand() * 4)], address: "1 Main St", amount: 1e6 });
    const z = rand();
    if (z < 0.4) x.citySize = ["hamlet", "town", "city", "metro", "giant"][Math.floor(rand() * 5)];
    else if (z < 0.7) { x.citySize = "traced"; x.cityLots = rand() < 0.2 ? 0 : 200 + rand() * 20000; }
    if (rand() < 0.5) e.cpi = 0.5 + rand() * 4;
    if (rand() < 0.5 && e.stock) for (const k of Object.keys(e.stock)) e.stock[k] *= rand() * 2;
  },
  // a fund at every stage of its life (the pace review, its last two years, extension, default)
  tickFund: (x) => prepFund(x),
  // the player's deeds (prepDeeds': let, half let, in a gut, ground leased, flats), flats' occupancy in and out of
  // [0, 1], tenants on another use or a use the city does not count, a deed with a job still in the ground
  playerSpace: (x) => {
    prepDeeds(x);
    const uses = ["office", "retail", "multifamily", "industrial", undefined];
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.4) h.occ = rand() < 0.2 ? 1.3 : rand() < 0.2 ? -0.1 : rand(); else delete h.occ;
      for (const t of h.tenants ?? []) { const u = uses[Math.floor(rand() * uses.length)]; if (u) t.use = u; else delete t.use; if (rand() < 0.05) t.sf = -100; }
      if (rand() < 0.3) delete h.condIdx;
    }
  },
  // a quarter's handbacks (in and out of the window), failed and absorbed firms, closed banks, a wave said lately or long ago
  distressWaveNews: (x) => {
    const m = x.month;
    if (rand() < 0.95) x.month = m - (m % 3);
    const mm = x.month;
    x.propertyLog ??= {};
    // enough defaults inside the quarter, often enough, that the wave is said on the CI shard's few replays too
    const n = 5 + Math.floor(rand() * 8);
    for (let i = 0; i < n; i++) (x.propertyLog[`b${i % 4}`] ??= []).push({ m: mm - Math.floor(rand() * 4), kind: rand() < 0.85 ? "default" : "trade" });
    for (const r of (x.rivals ?? []).slice(0, 3)) if (rand() < 0.4) { r.failedM = mm - Math.floor(rand() * 5); r.endReason = rand() < 0.7 ? "failed" : "absorbed"; }
    x.bankFails = rand() < 0.5 ? [] : [{ lender: "Harbor", kind: "bank", m: mm - 1, book: 1e8, delinq: 0.1, yours: 0 }, ...(rand() < 0.5 ? [{ lender: "Ashford", kind: "bank", m: mm - 4, book: 2e8, delinq: 0.2, yours: 1e6 }] : [])];
    if (rand() < 0.3) x.distressWaveM = mm - (rand() < 0.5 ? 6 : 13); else delete x.distressWaveM;
  },
  // A FUND AT ITS END: ground leases, loans, mezz, workouts, JV and syndicate deeds, ledgers and cheques at the table
  // (tickGroundLeases', saleProceedsAll', deedExitAll'), then the fund (prepFund) with its extension run out, some
  // deeds owned and some co-owned, now and then a job in the ground on one, a GP advance, a removed GP, lois on the deeds
  windDownFund: (x) => {
    PREP.tickGroundLeases(x);
    PREP.saleProceedsAll(x);
    PREP.deedExitAll(x);
    prepFund(x);
    const m = x.month, f = x.fund;
    if (rand() < 0.9) { f.extendedTo = m - Math.floor(rand() * 3); delete f.settled; }
    if (rand() < 0.3) f.defaultM = m - 4;
    if (rand() < 0.3) { f.gpAdvance = rand() < 0.5 ? 2e6 : 4e7; f.advInterest = 1e5; }
    if (rand() < 0.2) f.cash = 0;
    for (const d of Object.values(x.developments ?? {})) {
      const h = x.holdings[d.bbl];
      if (!h) continue;
      const u = rand();
      if (u < 0.5) { h.fundOwned = true; delete h.fundShare; } else if (u < 0.65) { delete h.fundOwned; h.fundShare = 0.4; } else { delete h.fundOwned; delete h.fundShare; }
      if (rand() < 0.3) d.lender = undefined;
      if (rand() < 0.4) d.loanBalance = (d.costTotal ?? 1e7) * (0.2 + rand());
    }
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.15 && h.loan) h.loan.balance = h.costBasis * 3;   // underwater: in kind
      if (h.fundOwned && rand() < 0.3) for (const t of h.tenants ?? []) t.deposit = 1e4 + rand() * 5e4;
      if (rand() < 0.2 && x.lois?.length) x.lois.push({ ...structuredClone(x.lois[0]), bbl: h.bbl, id: Math.max(...x.lois.map((l) => l.id)) + 1 });
    }
    if (rand() < 0.3) x.cash = rand() < 0.5 ? 0 : 1e9;   // can pay for nothing, or for everything
  },
  tickTrustNote: (x) => prepFund(x),
  // 1031 windows: closing this month and later, nothing bought, part and all replaced, gains of none and some, a
  // nameless sale and a named one
  // the firm's month off its path: a spectator, no GAV stamped (the book marked afresh), jobs in the ground, July with
  // plans cut (this year's and older), cash overdrawn (a sandbox, no short index) and flush
  chargeFirmMonth: (x) => {
    if (rand() < 0.15) x.spectator = true;
    if (rand() < 0.4) delete x.prevGav;
    if (rand() < 0.5) x.month += (18 - (x.month % 12)) % 12;
    const h0 = Object.values(x.holdings ?? {})[0], keys = Object.keys(parcels);
    if (h0 && rand() < 0.4) for (let i = 1; i < 4; i++) { const b = keys[i * 97]; x.holdings[b] = { ...structuredClone(h0), bbl: b }; }
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.7) h.planCutM = x.month - Math.floor(rand() * 20);
    const d0 = Object.values(x.developments ?? {})[0];
    if (d0) for (let i = Math.floor(rand() * 5); i > 0; i--) x.developments[`dev${i}`] = { ...d0, bbl: keys[i], costTotal: 1e7 * rand() };
    const u = rand();
    if (u < 0.4) x.cash = -3e7 * rand(); else if (u < 0.6) x.cash = 2e9 * rand(); else if (u < 0.7) x.cash = 0;
    if (rand() < 0.2) x.setup = { v: 1, field: "standard", inherit: 0, home: "any", ...(x.setup ?? {}), sandbox: true };
    if (rand() < 0.3) delete x.econ.shortIndex;
  },
  // January off its path: a revaluation year and not, deeds in every vehicle (the fund's, co-owned, syndicated, a JV, a
  // leased fee, the firm's own) with loans, mezz and depreciation nearly used up, a facility, a drawn line, last year's
  // overhead, promote, fees and interest, a carried loss of every size, and incomes that pay tax and that bank a loss
  yearEndTax: (x) => {
    x.month += (12 - (x.month % 12)) % 12 || 12;
    if (rand() < 0.4) x.month += 12 * ((5 - ((x.month / 12) % 5)) % 5);
    if (rand() < 0.5) prepFund(x);
    const h0 = Object.values(x.holdings ?? {})[0], keys = Object.keys(parcels);
    if (h0) for (let i = 1; i < 7; i++) { const b = keys[i * 131]; x.holdings[b] = { ...structuredClone(h0), bbl: b }; }
    for (const h of Object.values(x.holdings ?? {})) {
      const u = rand();
      if (u < 0.15) h.fundOwned = true;
      else if (u < 0.3) h.fundShare = 0.35;
      else if (u < 0.45) (x.syndications ??= {})[h.bbl] = { bbl: h.bbl, investor: "x", formedM: x.month - 3, lpShare: 0.8, lpCommit: 3e6, lpCalled: 1e6, lpDist: 0, gpIn: 2e5, gpDist: 0,
        hurdles: [0.08], promotes: [0.2], lpBal: [1e6], gpBal: 2e5, lpCap: rand() < 0.2 ? 0 : 3e6, gpCap: rand() < 0.2 ? 0 : 1e6, pending: 0, tagged: 0, settled: 0, lpFlows: [], devFee: 0.04 };
      else if (u < 0.6) h.jv = { partner: "P", share: 0.3, sinceM: x.month - 20, price: 1e6 };
      else if (u < 0.7) h.groundLeased = true;
      if (rand() < 0.3) delete h.assessed;
      if (rand() < 0.3) h.deprTaken = h.costBasis * (0.5 + rand() * 0.5);
      if (rand() < 0.3) h.mezz = { ...(h.loan ?? {}), product: "mezz", principal: 2e6, balance: rand() < 0.2 ? 0 : 2e6, ratePct: 11, spread: 6, ioUntilM: 0, amortYears: 0, maturityM: x.month + 24, monthlyPmt: 0, minDSCR: 1, maxLTV: 0.9, sweep: false, cleanQs: 0, originM: 0 };
      if (rand() < 0.3) h.costBasis = rand() * 1e8;
    }
    if (rand() < 0.3) x.facility = { bbls: [], balance: rand() < 0.2 ? 0 : 3e7, drawn: 3e7, ratePct: 6.5, lender: "x", productId: "x", originM: 0, maturityM: x.month + 60,
      ioUntilM: 0, amortYears: 30, monthlyPmt: 2e5, minDSCR: 1.25, maxLTV: 0.65, recourse: false };
    if (rand() < 0.4) x.loc.balance = rand() * 2e7;
    const yr = x.month / 12 - 1;
    if (rand() < 0.5 && x.books.length) x.books[x.books.length - 1].yr = yr;
    const big = rand() < 0.35;
    for (const b of x.books) b.ga = rand() * (big ? 6e7 : 3e6);
    if (rand() < 0.4) x.promoteIncomeYr = rand() * 5e6;
    if (rand() < 0.4) x.feeIncomeYr = rand() * 1e6;
    if (rand() < 0.5) x.depositInterestYr = rand() * 1e6;
    const c = rand();
    if (c < 0.3) delete x.taxLossCarry; else if (c < 0.5) x.taxLossCarry = -1e5; else if (c < 0.8) x.taxLossCarry = 10 ** (3 + rand() * 5); else x.taxLossCarry = 900;
    if (rand() < 0.3 && x.pnl) x.pnl = x.pnl.filter((e) => e.yr !== yr);
  },
  // syndicates on the player's deeds and on deeds gone: cash to pay out and calls to fund (room in the commitment
  // and none), the hurdles owed and paid, an asset-management fee, a job in the ground, money flows that make an
  // IRR and that do not, a network from friends and family or other sources, a network not yet opened
  settleSyndications: (x) => prepSyndicates(x),
  // the quarterly report: late against the pitch (building and delivered), over budget, short of the pitched NOI,
  // nothing paid for a year, flags already raised
  reviewSyndications: (x) => prepSyndicates(x),
  // a record of every kind: own-money exits (at a gain, a loss, forced), syndicated ones (an IRR beaten and missed,
  // misconduct, a deal with no money in), recaps (one sold over its appraisal), wound-up funds, an allocation
  // conflict, credit events (inside an exit and not), flags on live deals, deeds held with their own ledger (pooled,
  // recourse, a JV, a fund deed) and without, a firm that grew, and a band held, pending, rising and falling
  updateReputation: (x) => prepReputation(x),
  // the book in every shape: a live fund (deposits on its deeds, jobs it builds), co-owned, syndicated and JV deeds,
  // deals whose deed is gone, jobs in the ground, notes performing and not (an obligor gone), a receiver's claim, a
  // signed contract's deposit, a trust note, brokers owed, a facility and a drawn line
  markMonth: (x) => prepMark(x),
  // deeds gone and held: leased fees on both (the city's ground leases opened and not), assembled sites (the parent held,
  // the lot left behind with its deposits, some in the fund), workout files with a loan, a mezz and nothing, ledgers, and
  // a month's news past the cap
  closeDeedsMonth: (x) => {
    const m = x.month, keys = Object.keys(parcels), held = Object.keys(x.holdings ?? {});
    if (rand() < 0.5) prepFund(x);
    const h0 = x.holdings[held[0]];
    if (h0) for (let i = 1; i < 5; i++) {
      const b = keys[i * 173];
      x.holdings[b] = { ...structuredClone(h0), bbl: b };
      if (rand() < 0.6) x.holdings[b].tenants.push({ name: "T", sector: "finance", credit: 1, sf: 2000, rentPsf: 30, net: false, startM: m - 5, endM: m + 50, deposit: 3e4 });
      if (rand() < 0.5) x.holdings[b].loan = { product: "x", principal: 3e6, balance: 2e6, ratePct: 6, spread: 2, ioUntilM: 0, amortYears: 30, maturityM: m + 60, monthlyPmt: 2e4, minDSCR: 1.25, maxLTV: 0.75, sweep: false, cleanQs: 0, originM: m - 20 };
    }
    const all = Object.keys(x.holdings), gone = [keys[13], keys[17], keys[19]];
    const gl = (b) => ({ bbl: b, startM: m - 20, endM: m + 900, rentYr: 2e5, stepPct: 0.1, stepEveryM: 60, lastStepM: m - 20, tenant: "a church" });
    if (rand() < 0.7) { x.groundLeases = {}; for (const b of [all[0], ...gone.slice(0, 2)]) if (b) x.groundLeases[b] = gl(b); }
    if (rand() < 0.4) x.cityGroundLeases = { [keys[23]]: gl(keys[23]) };
    x.merged = {};
    if (all.length > 2) { x.merged[all[1]] = gone[0]; x.merged[all[2]] = all[0]; x.merged[gone[1]] = gone[2]; }
    x.workouts = {};
    for (const b of [...all, gone[0]]) {
      if (rand() < 0.4) continue;
      const h = x.holdings[b];
      if (h && rand() < 0.4) h.loan = null;
      if (h && rand() < 0.4) h.mezz = { product: "mezz", principal: 2e6, balance: rand() < 0.5 ? 0 : 2e6, ratePct: 11, spread: 6, ioUntilM: 0, amortYears: 0, maturityM: m + 24, monthlyPmt: 0, minDSCR: 1, maxLTV: 0.9, sweep: false, cleanQs: 0, originM: 0 };
      x.workouts[b] = { bbl: b, lender: "First Harbor Bank", startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
    }
    x.deedCf = {};
    for (const b of [...all, ...gone]) if (rand() < 0.7) x.deedCf[b] = { cf: [m - 10, -1e6] };
    if (rand() < 0.3) delete x.deedCf;
    if (rand() < 0.5) while (x.news.length < 130) x.news.push({ q: m, kind: "info", text: "x" });
  },

  stampPnlMonth: (x) => prepMark(x),
  // somebody at the door (a fresh letter, an offer, a bid list, an inbound ask, a negotiation) or nobody, and the
  // century passed and not
  quietDeskAndCentury: (x) => {
    const m = x.month;
    if (rand() < 0.5) for (const l of x.lois) l.arrivedM = m - Math.floor(rand() * 4);
    if (rand() < 0.5) x.lois = [];
    if (rand() < 0.4) for (let i = 0; i < 3; i++) x.lois.push({ id: 99990 + i, bbl: Object.keys(parcels)[i], kind: "prelease", name: "P", sector: "finance", credit: 1, sf: 3000, rentPsf: 40, termM: 60,
      tiPsf: 10, freeM: 2, net: false, expiresM: m + 2, ...(rand() < 0.7 ? { arrivedM: m - Math.floor(rand() * 4) } : {}) });
    for (const h of Object.values(x.holdings ?? {})) { delete h.sale; }
    if (rand() < 0.3) x.approaches = {};
    else for (const a of Object.values(x.approaches)) { a.inbound = rand() < 0.3; if (rand() < 0.3) delete a.ask; }
    if (rand() < 0.5) delete x.talks;
    const keys = Object.keys(parcels);
    if (rand() < 0.3) x.approaches[keys[5]] = { q: m, refused: rand() < 0.2, inbound: true, ...(rand() < 0.8 ? { ask: 1e6 } : {}) };
    if (rand() < 0.2) x.talks = { [keys[9]]: { bbl: keys[9], sellerKind: "estate", sellerName: "x", yourPrice: 1e6, theirPrice: 1.2e6, round: 1, maxRounds: 3, openedM: m - 1, note: "x" } };
    if (rand() < 0.5) x.quietMs = Math.floor(rand() * 40); else delete x.quietMs;
    if (rand() < 0.4) { x.month = 1200 + Math.floor(rand() * 30); if (rand() < 0.5) x.milestones.century = 1201; else delete x.milestones.century; }
  },
  // off-market asks of every age (past the record's life, past the number's window, a refusal), asks of every size
  // (none, nothing, far under the deed and over it) on deeds and lots, and one on a lot that is gone
  expireApproaches: (x) => {
    const keys = Object.keys(parcels), pick = () => keys[Math.floor(rand() * keys.length)];
    x.approaches = {};
    for (let i = 0; i < 80; i++) {
      const b = i === 0 ? "gone" : pick();
      const a = { q: x.month - Math.floor(rand() * 16), refused: rand() < 0.2 };
      if (rand() < 0.4) a.askM = a.q + Math.floor(rand() * 4);
      const u = rand();
      if (u < 0.7) a.ask = Math.round(10 ** (5 + rand() * 4)); else if (u < 0.8) a.ask = 0;
      x.approaches[b] = a;
    }
    for (const h of Object.values(x.holdings ?? {})) x.approaches[h.bbl] = { q: x.month, refused: false, ask: Math.round(10 ** (5 + rand() * 4)) };
  },
  closeExchanges: (x) => {
    x.exchanges = [];
    for (let i = 0; i < 6; i++) {
      const G = [0, 4e5, 3.3e6][Math.floor(rand() * 3)];
      const ex = { deferredTax: G * 0.29 * (0.5 + rand()), rolledGain: G, minPrice: 1e6 + rand() * 2e7, deadlineM: x.month - 3 + Math.floor(rand() * 6) };
      if (rand() < 0.5) ex.replaced = ex.minPrice * [0.2, 1, 1.4][Math.floor(rand() * 3)];
      if (rand() < 0.5) ex.rolled = G * [0, 0.37, 1, 1.2][Math.floor(rand() * 4)];
      if (rand() < 0.6) ex.what = rand() < 0.2 ? "" : "12 Wall St";
      x.exchanges.push(ex);
    }
  },
  tickFirmHeldLoans: (x) => prepFund(x),
  // ...and its market read three ways: no bands or tier context, bands jittered, the street's rolls gone
  rentAll: (x) => {
    prepLots(x);
    const e = x.econ, r = rand();
    if (r < 0.3) { delete e.bands; delete e.tierCtx; delete e.locBands; }
    else if (r < 0.6) for (const b of Object.values(e.bands ?? {})) for (const k of ["stock", "occ", "rent"]) b[k] = b[k].map((v) => v * (0.5 + rand()));
    else { delete e.streetRolls; delete e.flatRolls; if (rand() < 0.5) delete e.streetVac; }
    if (rand() < 0.3) e.m = x.month - 12;
  },
  // land: a town rebuilt and rezoned, the market's land reads moved or missing (comps, queues, the desk, an abatement)
  landAll: (x) => { prepLots(x); prepMarket(x); prepSubject(x); },
  // the land price's jitter: lots, the market, the subject
  residualAll: (x) => { prepLots(x); prepMarket(x); prepSubject(x); },
  // value: the same, and the income approach's branches: no street rolls (the in-place index), no grid, no risk table,
  // no input indices, a levy, a clock months off the deeds' (new buildings in lease-up)
  valueAll: (x) => {
    prepLots(x); prepMarket(x); prepSubject(x);
    const e = x.econ;
    if (rand() < 0.4) { delete e.streetRolls; if (rand() < 0.5) delete e.flatRolls; }
    if (rand() < 0.5 && e.rentIdx) e.inPlaceReal = Object.fromEntries(Object.entries(e.rentIdx).map(([k, v]) => [k, v * (0.6 + 0.8 * rand())]));
    if (rand() < 0.3) delete e.capFit;
    if (rand() < 0.3) delete e.locRisk;
    if (rand() < 0.2) delete e.opexIdx;
    if (rand() < 0.4) e.taxMult = 0.7 + rand() * 0.8;
    if (rand() < 0.3) e.m = x.month + Math.floor(rand() * 60) - 30;
  },
  // the street's sync: deliveries (some pre-let, on letters of every shape), buildings knocked down or bought by the
  // player (their firms go looking; a seeker held over there goes too), buildings the player sold (their tenants, book
  // and suites in make-ready come back), the player's own book carried forward
  syncStreetRolls: (x) => {
    prepLots(x); prepSubject(x);
    const e = x.econ, rolls = e.streetRolls ?? {}, keys = Object.keys(rolls);
    const pickRoll = () => keys[Math.floor(rand() * keys.length)];
    const sectors = ["finance", "law", "tech", "food", "logistics"], uses = ["office", "retail", "industrial", "multifamily"];
    for (const [b, d] of Object.entries(x.built ?? {})) {
      if (rolls[b] || rand() < 0.3 || d.class === "land") continue;
      delete rolls[b];
      const n = 1 + Math.floor(rand() * 3);
      (e.preleased ??= {})[b] = Array.from({ length: n }, (_, i) => {
        const use = rand() < 0.3 ? uses[Math.floor(rand() * 4)] : (d.mix ? "office" : d.class);
        const loi = { id: i + 1, bbl: b, kind: "prelease", name: `Pre ${b} ${i}`, sector: sectors[i % 5], credit: i % 3,
          sf: Math.round(500 + rand() * 40000), rentPsf: 10 + rand() * 60, termM: 36 + Math.floor(rand() * 120), tiPsf: 0,
          freeM: rand() < 0.4 ? 0 : Math.floor(rand() * 10), net: false, expiresM: x.month + 6,
          ...(rand() < 0.3 ? { use } : {}), ...(rand() < 0.4 ? { bumpPct: rand() * 4 } : {}) };
        return { sf: loi.sf, use, discount: 0, name: loi.name, ...(rand() < 0.85 ? { loi } : {}) };
      });
    }
    // a building the player bought (it leaves the street) and one it sold (it comes back with its tenants and book)
    for (let i = 0; i < 4 && keys.length; i++) {
      const b = pickRoll();
      if (!rolls[b]) continue;
      if (i % 2 === 0) {
        (x.holdings ??= {})[b] = { ...structuredClone(Object.values(x.holdings ?? {})[0] ?? {}), tenants: rolls[b].t.slice(0, 1) };
        if (!Object.keys(x.holdings[b]).includes("condition")) delete x.holdings[b];
      } else {
        (e.heldTenants ??= {})[b] = structuredClone(rolls[b].t);
        if (rand() < 0.7) (e.heldBooks ??= {})[b] = { ...(rolls[b].ask ? { ask: rolls[b].ask } : {}), vac: { office: x.month - 5 }, vsf: { office: 1200 },
          ...(rand() < 0.6 ? { ready: [{ use: "office", sf: 900, readyM: x.month + 2 }, { sf: 400, readyM: x.month - 1 }, { sf: 300, readyM: x.month + 4 }] } : {}) };
        delete rolls[b];
      }
    }
    // seekers held over in buildings that may leave the street
    for (const k of (e.seekers ?? []).slice(0, 12)) if (rand() < 0.5) k.from = Object.keys(x.built ?? {})[0] ?? pickRoll();
    // a flats block the player sold
    for (const b of Object.keys(e.flatRolls ?? {}).slice(0, 3)) if (rand() < 0.5) { delete e.flatRolls[b]; (e.heldFlats ??= {})[b] = rand(); }
    if (rand() < 0.3) { e.spaceLvl = { office: 0.8 + rand() * 0.4 }; if (rand() < 0.5) delete e.spaceLvl0; }
    if (rand() < 0.3) delete e.spwRent0;
  },
  stepCredit: (x) => { delete x.lenders; },
  // any phase of the cycle, with or without a rumour heard (derivePhase)
  tickIndustryCycle: (x) => {
    x.econ.phase = ["expansion", "peak", "recession", "recovery", "depression"][Math.floor(rand() * 5)];
    if (rand() < 0.5) x.econ.rumoredPhase = null;
    if (rand() < 0.3) { delete x.econ.cycLow; delete x.econ.cycLowM; }
  },
  // the nation's branches a few months of play never reach: a new nation, an old save's missing fields, a chair's term
  // up, a bank under pressure or held from outside, a recession under way, rates near zero, a supply shock drawn
  tickNation: (x) => {
    if (rand() < 0.08) { delete x.econ.nat; return; }
    const n = x.econ.nat;
    if (!n) return;
    if (rand() < 0.15) delete x.streams;
    for (const k of ["neutralAnchor", "shockClusterM", "rHist", "corpFixed", "gap", "dem", "credGap", "mortCoupon", "mortRef", "hpi", "hpiPay0",
      "hpiUc0", "hpiPrev", "hpiTrend", "curveSm", "lnY", "recM", "expM", "yPeak", "yTrough", "deep", "uHist", "easeEma", "inflSm", "shockSm",
      "uStarBelief", "chair", "inflTarget", "pressureM", "lastStep", "creditNat", "termPrem", "endShift", "ruleRate", "uStar"]) if (rand() < 0.06) delete n[k];
    if (n.chair && rand() < 0.3) n.chair.untilM = x.month;
    if (rand() < 0.25) n.pressureM = 1 + Math.floor(rand() * 30);
    if (rand() < 0.2) { n.policyHold = rand() < 0.5 ? { lo: 0, hi: 0.25 } : { lo: 3 }; if (rand() < 0.5) n.ruleShadow = n.policy + rand() * 2 - 1; }
    else if (rand() < 0.2) n.ruleShadow = n.policy + 1;
    if (rand() < 0.3) { n.recM = 1 + Math.floor(rand() * 12); n.uStart = n.unemp - rand() * 0.08; }
    if (rand() < 0.25) { n.policy = rand() * 0.6 - 0.1; n.unemp = 0.07 + rand() * 0.05; }
    if (rand() < 0.2) n.lastStep = [0, 0.25, -0.5][Math.floor(rand() * 3)];
    if (rand() < 0.3) {
      // the nation's third draw this month is under the shock hazard
      n.shockM = 0;
      x.streams ??= {};
      for (let a = 1 + Math.floor(rand() * 1e6); ; a++) {
        let st = a, v = 0;
        for (let i = 0; i < 3; i++) { const r = E.mulberry32Step(st); st = r.state; v = r.value; }
        if (v < 0.004) { x.streams.nation = a; break; }
      }
    }
  },
  // a year of marked sales, so the median (salesEvidence) is read, not the thin-evidence 1
  // a queue with deliveries due, some held by a slipped job (settleSupplyDeliveries)
  settleSupplyDeliveries: (x) => {
    for (const p of x.econ.deliveryQueue ?? []) if (rand() < 0.5) p.deliverM = x.month - Math.floor(rand() * 3);
    if (rand() < 0.3) { x.econ.cohorts = x.econ.cohorts ?? {}; delete x.econ.deliveryQueue; }
  },
  // the queue against the physical jobs: rows with no job, a site sold or standing, a frame orphaned, a legacy row, a job carried
  reconcileSupplyQueue: (x) => prepQueue(x),
  // jobs settled this month and slipped after (some reuse, some still due), the 12 months' completions kept or not
  clawbackSlippedDeliveries: (x) => {
    const devs = Object.entries(x.developments ?? {});
    x.econ.settledBbls = [];
    for (const [b, d] of devs) { if (rand() < 0.7) { x.econ.settledBbls.push(b); if (rand() < 0.6) d.deliverM = x.month + 1 + Math.floor(rand() * 6); if (rand() < 0.3) d.mode = "reuse"; } }
    for (const j of (x.cityJobs ?? []).slice(0, 3)) x.econ.settledBbls.push(j.bbl);
    if (rand() < 0.3) delete x.econ.completions12;
    if (rand() < 0.3) x.econ.brokeMonth = { office: 0, retail: 0 };
    if (rand() < 0.2) delete x.econ.deliveryQueue;
  },
  // the city's jobs off their usual path: firms' jobs with a seized lender (some due a new desk), partners on the
  // job, sponsors short of the call or the coupon (some curing), a failed or missing firm, a line to draw, marks
  // unstruck, anonymous jobs past their commitment in frightened credit
  fundJobs: (x) => prepJobs(x),
  // the player's talks of every kind: contracts falling due unfunded (deposits to a firm, a holder, an off-market
  // holder, nobody; the listing relisted or still live), contracts not yet due; talks on a listing live, ending
  // or extended; talks whose listing is gone (with and without a negotiation); talks from an old save with no
  // negotiation (the seller's read stamped or not); an approach on an owner's open clock; finished negotiations
  // let go or kept (walked while the listing lives), a firm's kept
  tickTalks: (x) => {
    const m = x.month, lis = x.listings ?? [], talks = (x.talks ??= {}), negs = (x.negs ??= {});
    const neg = (bbl, o) => ({ id: `${bbl}|player`, bbl, via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "h1" }, openedM: m - 3, t0: m - 3, T: m + 2, clock: "listing", A0: 2e6, offers: [], state: "open", priv: { F: 0, L: 0, G: 0, rho: 1.5e6 }, ...o });
    const talk = (bbl, o) => ({ bbl, sellerKind: "local", sellerName: "the owner", yourPrice: 0, theirPrice: 2e6, round: 1, maxRounds: 3, openedM: m - 2, note: "", ...o });
    lis.forEach((li, i) => {
      if (i > 24 || rand() < 0.3) return;
      const b = li.bbl, k = i % 8, offers = [{ m: m - 2, by: "seller", price: 2.2e6 }, ...(rand() < 0.6 ? [{ m: m - 1, by: "buyer", price: 1.7e6 }] : []), ...(rand() < 0.5 ? [{ m: m - 1, by: "seller", price: 2e6, ...(rand() < 0.5 ? { final: true } : {}) }] : [])];
      if (k <= 2) {
        talks[b] = talk(b, { agreed: true, agreedPrice: 1.9e6, deposit: k === 2 ? 0 : Math.round(rand() * 3e6), ...(k === 1 ? { closeByM: m + 2 } : rand() < 0.5 ? { closeByM: m - Math.floor(rand() * 3) } : { openedM: m - 3 - Math.floor(rand() * 3) }), ...(rand() < 0.3 ? { offMarket: true } : {}) });
        if (rand() < 0.5) li.expiresM = m - Math.floor(rand() * 2);
        if (rand() < 0.5) (x.streetDeedHolder ??= {})[b] = `h${i}`; else if (rand() < 0.5 && x.streetDeedHolder) delete x.streetDeedHolder[b];
        if (rand() < 0.3) (x.holderCash ??= {})[`h${i}`] = 1e5;
      } else if (k === 3) { talks[b] = talk(b); negs[`${b}|player`] = neg(b, { T: m - 2, offers }); li.expiresM = m - Math.floor(rand() * 2); }
      else if (k === 4) { talks[b] = talk(b, { note: rand() < 0.5 ? "kept" : "" }); negs[`${b}|player`] = neg(b, { offers: rand() < 0.2 ? [] : offers, T: m + Math.floor(rand() * 4) }); if (rand() < 0.4) li.expiresM = m + 8; }
      else if (k === 5) { talks[b] = talk(b, { yourPrice: rand() < 0.5 ? 1.6e6 : 0, openedM: m + (rand() < 0.3 ? 2 : -4), ...(rand() < 0.5 ? { final: true } : {}) }); const rd = rand() < 0.4 ? undefined : 1.8e6; if (rd === undefined) {
          if (rand() < 0.5) li.ask = 0;
          if (rand() < 0.4) { delete li.roll; delete li.occ; }
          if (rand() < 0.6) { delete li.cond; delete li.condIdx; }
          const w = rand();
          if (w < 0.3) { delete li.sellerId; delete li.receiverFor; delete li.holder; } else if (w < 0.45) { delete li.sellerId; li.receiverFor = "Alden Savings & Trust"; }
        } for (const l of lis) if (l.bbl === b) { if (rd === undefined) delete l.read; else l.read = rd; } if (rand() < 0.3) li.clock = "estate"; }
      else if (k === 6) { const g = `${b.slice(0, -1)}9`; if (lis.some((l) => l.bbl === g)) return; talks[g] = talk(g); if (rand() < 0.5) negs[`${g}|player`] = neg(g); }
      else { talks[b] = talk(b, { offMarket: true }); if (rand() < 0.7) negs[`${b}|player`] = neg(b, { via: "approach", clock: "owner", T: null, offers }); }
      if (rand() < 0.3) negs[`${b}|firm:f1`] = neg(b, { id: `${b}|firm:f1`, buyer: { k: "firm", id: "f1" }, state: "closed" });
      if (rand() < 0.3 && !talks[b]) negs[`${b}|player`] = neg(b, { state: rand() < 0.6 ? "walked" : "closed", openedM: m - (rand() < 0.5 ? 1 : 40) });
    });
    // an old talk on a listed lot (the seller reads the dirt)
    const lot = lis.find((l) => parcels[l.bbl] && (parcels[l.bbl].class === "land" || !(parcels[l.bbl].bldgArea > 0)) && !talks[l.bbl]);
    if (lot) { for (const l of lis) if (l.bbl === lot.bbl) delete l.read; talks[lot.bbl] = talk(lot.bbl); delete negs[`${lot.bbl}|player`]; }
    // an agreed contract on a firm's deed
    const r = (x.rivals ?? []).find((f) => f.failedM === undefined && f.bbls.length);
    if (r) talks[r.bbls[0]] = talk(r.bbls[0], { agreed: true, deposit: 5e5, closeByM: m });
    // one talk left, and nothing else negotiating (the talks and the negotiations empty out)
    if (rand() < 0.2) {
      const ks = Object.keys(talks), keep = ks[Math.floor(rand() * ks.length)];
      for (const k of ks) if (k !== keep) delete talks[k];
      for (const id of Object.keys(negs)) if (!id.startsWith(`${keep}|`) || rand() < 0.3) delete negs[id];
    }
  },
  // the street's spread above and below the coupon, a year of trades and jobs or none, money chasing deals or not
  firmEntryPitchAll: (x) => {
    const e = x.econ, m = x.month;
    for (const k of ["office", "retail", "multifamily", "industrial"]) if (rand() < 0.5) e.capRate[k] = 3 + rand() * 7;
    if (rand() < 0.4) e.indexRate = rand() * 12;
    if (rand() < 0.5) { x.lastTradeM ??= {}; for (const b of Object.keys(parcels).slice(0, 40)) if (rand() < 0.5) x.lastTradeM[b] = m - Math.floor(rand() * 24); }
    if (rand() < 0.2) delete x.lastTradeM;
    if (rand() < 0.5) x.dryHist = Array.from({ length: 1 + Math.floor(rand() * 30) }, () => rand() * 0.6);
    const bp = (x.rivals ?? []).find((r) => r.builderProf)?.builderProf;
    for (const r of x.rivals ?? []) { if (bp && rand() < 0.1) r.builderProf = structuredClone(bp); else if (r.builderProf && rand() < 0.2) delete r.builderProf; }
  },
  // the firms as companies: a September or a January some years on (or the month as it is); principals dying this
  // month (the lead, the second, both) and principals past retiring age; every kind of money (heirs, sponsors,
  // institutions); records over ten years (the record's index, the race chart, a firm that failed), doubled or not;
  // funds closed on the pools; closed-end horizons; books that could be kept in kind (no debt over cash, nothing
  // listed) or not; a mid-market of one kind of money to merge; credit open or shut; firms already running off
  tickCorporate: (x) => {
    const k = rand();
    if (k < 0.4) x.month = 12 * (2 + Math.floor(rand() * 20)) + 8; else if (k < 0.8) x.month = 12 * (2 + Math.floor(rand() * 20));
    const m = x.month, yr = 2000 + Math.floor(m / 12);
    const caps = ["value_add_fund", "opportunity_fund", "syndicator", "family_office", "private_operator", "developer_owner", "core_open_end", "reit_listed", "pension_sma", "owner_user", "merchant_builder", "land_fund"];
    const one = rand() < 0.5 ? caps[Math.floor(rand() * 3)] : null;
    x.econ.creditIdx = rand() < 0.8 ? 1 + rand() * 0.3 : 0.7;
    if (rand() < 0.03) { x.rivals = []; return; }
    if (rand() < 0.1) delete x.households;
    const few = rand() < 0.1;
    const owned = new Set((x.rivals ?? []).flatMap((r) => r.bbls));
    const lots = Object.keys(parcels).filter((b) => parcels[b].class === "land" && !owned.has(b) && !x.holdings?.[b]);
    for (const r of x.rivals ?? []) {
      if (r.failedM !== undefined) continue;
      if (rand() < 0.15) r.bornM = m - 200 - Math.floor(rand() * 100);
      if (r.mind) {
        const c = one && rand() < 0.7 ? one : caps[Math.floor(rand() * caps.length)];
        r.mind.capital = c; r.capital = c;
        if (rand() < 0.4) r.mind.holdYears = null; else if (rand() < 0.5) r.mind.holdYears = 5 + Math.floor(rand() * 8);
        if (rand() < 0.3) r.mind.horizon = { kind: "closed_end", vintageM: m - 60, investEndM: m - 24, endM: m + Math.floor(rand() * 60) - 10 };
        const ps = r.mind.people ?? [];
        const w = rand();
        for (const [i, p] of ps.entries()) {
          if (w < 0.25 && (i === 0 || rand() < 0.5)) p.diesM = m - Math.floor(rand() * 2);
          else if (w < 0.35) p.diesM = m + 100;
          if (w >= 0.25 && w < 0.6 && rand() < 0.8) p.born = yr - 68 - Math.floor(rand() * 10);
          else if (w < 0.25 && rand() < 0.6) p.born = yr - 69;
        }
        if (rand() < 0.2) r.genM = m - 12;
      }
      if (rand() < 0.6) {
        const n = rand() < 0.1 ? 1 + Math.floor(rand() * 2) : 3 + Math.floor(rand() * 12), g = rand() < 0.4 ? 1.08 + rand() * 0.1 : 0.9 + rand() * 0.4;
        r.eqHist = Array.from({ length: n }, (_, i) => [Math.floor(m / 12) - n + 1 + i, 1e6 * Math.pow(g, i) * (rand() < 0.05 ? -1 : 1)]);
        if (rand() < 0.05) r.eqHist = r.eqHist.map(([y]) => [y, 0]);
      }
      if (few && rand() < 0.8) r.stressMs = 3;
      if (lots.length && rand() < 0.2) r.bbls.push(lots.splice(Math.floor(rand() * lots.length), 1)[0]);
      if (rand() < 0.05) r.debt = (r.aum ?? 1e7) * 1.5;
      // a family that could keep its book in kind: holds for good, owes nothing it cannot clear, nothing listed
      if (r.mind && ["family_office", "private_operator", "developer_owner"].includes(r.mind.capital) && rand() < 0.6) {
        r.mind.holdYears = null; r.cash = r.debt + 1e6; delete r.stressMs;
        for (const l of x.listings ?? []) if (l.sellerId === r.id) delete l.sellerId;
        if (rand() < 0.3) (x.cityJobs ??= []).push({ ...(x.cityJobs?.[0] ?? { bbl: r.bbls[0] ?? "0", startM: m, deliverM: m + 20 }), firmId: r.id, orphaned: false });
      }
      // a platform an institution might buy: fifteen years old, doubled over ten, losing the leasing war or near its ceiling
      if (rand() < 0.25) {
        r.bornM = m - 200; delete r.stressMs; delete r.runOffM; delete r.soldToM;
        const n = 11 + Math.floor(rand() * 3);
        r.eqHist = Array.from({ length: n }, (_, i) => [Math.floor(m / 12) - n + 1 + i, 1e6 * Math.pow(1.1, i)]);
        if (rand() < 0.5) { r.occ = 0.6; r.mktOcc = 0.8; }
      }
      if (rand() < 0.05) (x.cityJobs ??= []).push({ ...(x.cityJobs?.[0] ?? { bbl: r.bbls[0] ?? "0", startM: m, deliverM: m + 20 }), firmId: r.id, orphaned: false });
      if (rand() < 0.4) delete r.record;
      else if (r.record && rand() < 0.5) {
        r.record.yr = []; for (let y = 11; y >= 1; y--) r.record.yr.push(m - 12 * y, 1e6, 0.5 + rand());
        r.record.idx = rand() < 0.1 ? 0 : 0.5 + 2 * rand();
        if (rand() < 0.5) r.record.fund = { m: m - 30, idx: 1, poolCap: 1e7 + rand() * 5e7, ids: ["endowment", "pension"], n: 1 };
      }
      if (rand() < 0.3) { r.cash = r.debt + 1e6; }
      if (rand() < 0.2) r.stressMs = 2;
      if (rand() < 0.1) r.runOffM = m - 3;
      if (rand() < 0.3) r.uncalled = rand() < 0.5 ? 0 : 1e6;
    }
    if (rand() < 0.3) x.platformSales = Math.floor(rand() * 7);
    // too few sound firms for a merger; or a street that builds, so a merger can carry a vacant lot
    const live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    if (few) for (const r of live.slice(3)) r.stressMs = 3;
    else if (rand() < 0.4) for (const r of live) if (r.mind) { r.mind.box.land = "to_build"; r.mind.build = "to_sell"; }
  },
  // a July some years on (the banker calls once a year), the player with deeds and a purse or without, an offer
  // live or lapsing, a call in the last three years, a game over; firms in arrears, near their ceiling, losing
  // the leasing war or healthy; firms cooling off, building, with a deed the player owns, notes or talks on, or
  // civic; marks under their debt, and the street's mark scaled so the cheap screen passes and fails
  tickTakePrivateApproach: (x) => {
    if (rand() < 0.85) x.month = 6 + 12 * Math.floor(rand() * 30);
    if (rand() < 0.8) prepDeeds(x);
    if (rand() < 0.8) x.cash = 1e6 * Math.exp(rand() * 7);
    const m = x.month, tp = rand();
    if (tp < 0.15) x.takePrivate = { offer: { firmId: "x", name: "X", m: m - 5, expiresM: m - 1 + Math.floor(rand() * 3), ask: 1e6, why: "" } };
    else if (tp < 0.25) x.takePrivate = { lastApproachM: m - 12 - Math.floor(rand() * 40) };
    else if (tp < 0.3) x.gameOver = { cause: "bankrupt" };
    if (rand() < 0.15) { x.cash = 0; if (x.loc) x.loc.balance = 1e12; }
    if (rand() < 0.1) for (const b of Object.keys(x.holdings ?? {}).slice(1)) delete x.holdings[b];
    PREP.takePrivateQuoteAll(x);
  },
  // July or not; the boards' quotes as takePrivateQuoteAll varies them; debt buyers (some unfed a year, some
  // builders, some stressed), deep pockets or none, leverage room or none, wide teams; targets cheap on their marks
  tickRivalTakeovers: (x) => {
    if (rand() < 0.85) x.month = 6 + 12 * Math.floor(rand() * 30);
    PREP.takePrivateQuoteAll(x);
    const m = x.month;
    for (const r of (x.rivals ?? []).filter((q) => q.failedM === undefined)) {
      if (r.mind && rand() < 0.6) r.mind.box.plans = [...new Set([...r.mind.box.plans, "buy_debt"])];
      if (rand() < 0.75) r.heldSince = Object.fromEntries(r.bbls.map((b) => [b, m - (rand() < 0.1 ? Math.floor(rand() * 12) : 12 + Math.floor(rand() * 80))]));
      if (rand() < 0.1) r.builderProf = r.builderProf ?? { bar: 0.1, minDemand: 40, spec: 0.5, maxFloors: 10, ltc: 0.6, uses: ["office"], outlook: 0, momentum: 0, maxShare: 0.3 };
      if (rand() < 0.5) r.cash = (r.aum ?? 1e7) * rand() * 3;
      if (rand() < 0.3 && r.mind) r.mind.ltvMax = 0.6 + rand() * 0.4;
      if (rand() < 0.2) r.team = { acq: 1 + Math.floor(rand() * 4), N: 3, slots: 2, L: 1 + Math.floor(rand() * 6), am: 1, sizedM: m };
      if (rand() < 0.3) r.debt = r.debt * rand() * 0.5;
    }
  },
  // an August after the third July, or another month; your notes on firms' deeds filed and past their July (some
  // worth more than you are owed); your buildings under a workout in foreclosure (senior or junior files, mezz behind,
  // recourse or not, accrued interest, a firm holding your paper); the banks' files on the street (past their July
  // or not, the firm able to cure or not, stressed or not, its row in arrears, a listing in the way, a dead firm),
  // rows three months unpaid for a desk to notice, modify or carry (a thin desk), and two of a desk's files on one firm
  tickAuction: (x) => {
    if (rand() < 0.75) x.month = 12 * (3 + Math.floor(rand() * 15)) + 7; else if (rand() < 0.5) x.month = 12 * (3 + Math.floor(rand() * 15)) + 3;
    const m = x.month;
    PREP.serviceNotes(x);
    for (const n of x.notes ?? []) if (n.perf === "nonperforming" && rand() < 0.6) { n.filedM = m - 13; n.saleM = rand() < 0.85 ? m - 1 : m + 11; if (rand() < 0.3) n.face = Math.round(n.face * 0.3); }
    if (rand() < 0.7) prepDeeds(x);
    const ls = (x.lenders ?? []).filter((l) => l.failedM === undefined);
    for (const [bbl, h] of Object.entries(x.holdings ?? {})) {
      if (!ls.length || rand() < 0.4) continue;
      const lender = ls[Math.floor(rand() * ls.length)].name, k = rand();
      if (!h.loan) { const bal = 1e6 + rand() * 2e7; h.loan = { product: "x", principal: bal, balance: bal, ratePct: 7, spread: 2, ioUntilM: 0, amortYears: 30, maturityM: m + 12, monthlyPmt: bal * 0.007, minDSCR: 1.25, maxLTV: 0.75, sweep: false, cleanQs: 0, originM: m - 30, holder: lender }; }
      if (rand() < 0.4) h.loan.recourse = true;
      if (k < 0.35) h.mezz = { ...structuredClone(h.loan), balance: h.loan.balance * 0.2, holder: rand() < 0.5 ? undefined : "Cordage Debt Partners", recourse: rand() < 0.3 };
      if (k > 0.9) h.loan.balance = 1e3;
      if (rand() < 0.2 && (x.rivals ?? []).length) h.loan.holderFirmId = x.rivals[Math.floor(rand() * x.rivals.length)].id;
      (x.workouts ??= {})[bbl] = { bbl, lender, startM: m - 20, stage: rand() < 0.85 ? "foreclosure" : "notice", cause: "arrears", cure: 1e5, decideM: m - 6, asks: 0, missedMs: 6,
        saleM: rand() < 0.85 ? m - 1 : m + 11, ...(rand() < 0.5 ? { accrued: 1e5 + rand() * 1e6 } : {}), ...(k < 0.35 && rand() < 0.5 ? { junior: true } : {}) };
      if (rand() < 0.08) { h.loan = null; delete h.mezz; }
    }
    const rv = (x.rivals ?? []).filter((r) => r.bbls?.length);
    x.bankFcls = [];
    for (const r of rv.slice(0, 10)) {
      if (!ls.length || rand() < 0.3) continue;
      const lender = ls[Math.floor(rand() * ls.length)].name;
      for (const bbl of r.bbls.slice(0, rand() < 0.3 ? 2 : 1)) {
        const rec = parcels[bbl];
        if (!rec || rec.class === "land") continue;
        const debt = 1e6 + rand() * 3e7, k = rand();
        x.bankFcls.push({ bbl, lender, firmId: k < 0.05 ? "gone" : r.id, firm: r.name, debt, noticedM: m - 6, saleM: rand() < 0.8 ? m - 1 : m + 11 });
        (x.cityLoans ??= {})[bbl] = { bbl, lender: rand() < 0.85 ? lender : "Another Desk", obligorId: r.id, balance: debt, ratePct: 7, originM: m - 60, maturityM: m + 12, origValue: debt * 1.4, klass: rec.class, status: "current", arrearsMs: 3 + Math.floor(rand() * 4), ...(rand() < 0.3 ? { share: 0.5 } : {}) };
        if (rand() < 0.1) x.listings.push({ bbl, ask: debt, listedM: m - 1, expiresM: m + 6, sellerId: r.id });
      }
      const u = rand();
      if (u < 0.3) r.cash = 1e3; else if (u < 0.6) r.cash = 5e8;
      if (rand() < 0.3) r.stressMs = 2 + Math.floor(rand() * 4); else if (rand() < 0.3) r.stressMs = 0;
      if (rand() < 0.08) r.failedM = m - 1;
    }
    // rows a desk could notice now: three months unpaid on a living firm's deed (a lot, now and then), some modified
    // lately, some big enough; a desk wound up
    if (rand() < 0.35 && x.lenders?.length) x.lenders[0].failedM = m - 1;
    for (const r of rv.slice(10, 20)) {
      if (!ls.length || rand() < 0.4) continue;
      let bbl = r.bbls[0];
      if (rand() < 0.2) { const lot = r.bbls.find((b) => parcels[b]?.class === "land") ?? Object.keys(parcels).find((b) => parcels[b].class === "land" && !x.holdings?.[b] && !(x.rivals ?? []).some((q) => q.bbls.includes(b))); if (lot) { if (!r.bbls.includes(lot)) r.bbls.push(lot); bbl = lot; } }
      const rec = parcels[bbl];
      if (!rec) continue;
      const l = ls[Math.floor(rand() * ls.length)];
      const bal = rand() < 0.15 ? 3e5 : 1e6 + rand() * 4e7;
      (x.cityLoans ??= {})[bbl] = { bbl, lender: l.name, obligorId: r.id, balance: bal, ratePct: 4 + rand() * 6, originM: m - 60, maturityM: m + 12, origValue: 2e7, klass: rec.class, status: "current", arrearsMs: rec.class === "land" ? 12 : bal < 6e5 ? 11 : 3 + Math.floor(rand() * 3),
        ...(rand() < 0.3 ? { modM: m - Math.floor(rand() * 40) } : {}) };
      if (rand() < 0.2) l.capital = l.book * 0.05;
    }
    if (rand() < 0.1) x.bankFcls = x.bankFcls.concat(x.bankFcls.slice(0, 4).map((f) => ({ ...f, saleM: m + 11 })));
    if (rand() < 0.1) delete x.bankFcls;
    else if (rand() < 0.3) x.bankFcls = x.bankFcls.slice(0, 2);
  },
  // the wave coming in, holding, turning (called home, or already), with no share; its money struck or not, mostly
  // raised or not; the street's ceiling full or not; the wave's names taken, some or all; a price level
  tickForeignMoney: (x) => {
    const ph = ["in", "hold", "out", "fade"][Math.floor(rand() * 4)];
    x.econ.capWave = { phase: ph, leftM: 12, len: 24, from: x.month - 6, to: x.month + 18 };
    const w = x.econ.capWave;
    if (rand() < 0.9) w.share = 0.02 + rand() * 0.2;
    if (rand() < 0.5) { w.money = rand() < 0.2 ? 1e6 : 2e7 + rand() * 2e8; w.raised = rand() < 0.5 ? undefined : w.money * rand(); if (w.raised === undefined) delete w.raised; }
    if (rand() < 0.3) w.home = true;
    if (rand() < 0.4) for (const r of x.rivals ?? []) if (rand() < 0.3) r.wave = true;
    if (rand() < 0.25) x.firmLive0 = (x.rivals ?? []).length - 5 - Math.floor(rand() * 20);
    if (rand() < 0.3) { const names = E.FOREIGN_FUNDS; const k = rand() < 0.3 ? names.length : Math.floor(rand() * names.length); (x.rivals ?? []).slice(0, k).forEach((r, i) => { if (i < k) r.name = names[i]; }); }
    if (rand() < 0.3) x.econ.cpi = 0.5 + rand() * 2;
    if (rand() < 0.2) x.firmStock0 = 0;
    if (rand() < 0.12 && x.rivals?.length) { const r0 = x.rivals[0]; for (let i = x.rivals.length; i < 160; i++) x.rivals.push({ ...structuredClone(r0), id: `r${i}`, name: `Crowd ${i}`, bbls: [] }); }
  },
  // a raise month or not; land listed (some cheap to a holder, some distressed, half built, forced or yours), dirt
  // its owners hold; land banks with money dry or not; the pool on or off; the street full; land funds' names taken
  maybeLandFund: (x) => {
    if (rand() < 0.85) x.month = E.RAISE_M * (2 + Math.floor(rand() * 20)) - 1;
    const m = x.month, owned = new Set((x.rivals ?? []).flatMap((r) => r.bbls));
    const lots = Object.keys(parcels).filter((b) => parcels[b].class === "land" && !owned.has(b));
    const n = rand() < 0.15 ? 1 : 2 + Math.floor(rand() * 8);
    for (let i = 0; i < n && lots.length; i++) {
      const b = lots[Math.floor(rand() * lots.length)], k = rand();
      const li = { bbl: b, ask: 2e5 + rand() * 3e6, listedM: m - 2, expiresM: m + 4 };
      if (rand() < 0.85) li.reserve = rand() < 0.1 ? 0 : (rand() < 0.6 ? 1e4 + rand() * 2e5 : 5e6 + rand() * 5e7);
      if (k < 0.08) li.distress = true; else if (k < 0.14) li.halfBuilt = { use: "office", sf: 1e4, floors: 3, progress: 0.4, costToComplete: 1e6 }; else if (k < 0.2) li.reason = "receiver"; else if (k < 0.3) li.reason = "voluntary";
      x.listings.push(li);
      if (k > 0.95 && x.holdings) { const h0 = Object.values(x.holdings)[0]; if (h0) x.holdings[b] = { ...structuredClone(h0), bbl: b }; }
    }
    if (rand() < 0.3) for (const b of lots.slice(0, 30)) if (rand() < 0.3) (x.civicLand ??= {})[b] = { kind: "park", fromM: m };
    if (rand() < 0.2) x.econ.landBelief = (x.econ.landMkt ?? 1) * (0.5 + rand());
    for (const r of x.rivals ?? []) {
      if (r.mind && rand() < 0.25) { r.mind.box.land = "to_bank"; if (rand() < 0.7) r.mind.build = "none"; }
      if (rand() < 0.3) r.cash = rand() < 0.5 ? 0 : 1e6 + rand() * 1e8;
    }
    x.poolEntry = rand() < 0.6;
    if (rand() < 0.15) x.firmLive0 = (x.rivals ?? []).length - 5 - Math.floor(rand() * 20);
    if (rand() < 0.15) (x.rivals ?? []).slice(0, E.LAND_FUNDS.length).forEach((r, i) => { r.name = E.LAND_FUNDS[i]; });
    if (rand() < 0.12) for (const r of x.rivals ?? []) { r.aum = 1e4; r.debt = 0; r.cash = 1e3; }
    if (rand() < 0.15) x.investorPool = undefined;
    if (rand() < 0.2 && x.investorPool) for (const k of Object.keys(x.investorPool.used ?? {})) x.investorPool.used[k] = x.investorPool.cap[k] ?? 0;
    if (rand() < 0.12 && x.rivals?.length) { const r0 = x.rivals[0]; for (let i = x.rivals.length; i < 160; i++) x.rivals.push({ ...structuredClone(r0), id: `r${i}`, name: `Crowd ${i}`, bbls: [] }); }
  },
  // the street open to funds or shut (firmEntryPitchAll's spread); sponsors dry or flush, late in their period or
  // not, on the road a while or just out, in trouble, builders, the wave's, running off; firms that are the money
  // (open-end, REIT, pension, family) taken their share this year or not, with trailing records; pools drawn down
  maybeSuccessorFunds: (x) => {
    if (rand() < 0.5) PREP.firmEntryPitchAll(x);
    if (rand() < 0.15) { x.lastTradeM = {}; x.cityJobs = []; x.econ.indexRate = 25; }
    if (rand() < 0.7) x.month = 36 + Math.floor(rand() * 200);
    const m = x.month;
    const caps = ["value_add_fund", "opportunity_fund", "syndicator", "core_open_end", "reit_listed", "reit_nontraded", "pension_sma", "family_office"];
    for (const r of (x.rivals ?? []).filter((q) => q.failedM === undefined)) {
      const k = rand();
      if (r.mind && rand() < 0.4) r.mind.capital = rand() < 0.4 ? "core_open_end" : caps[Math.floor(rand() * caps.length)];
      if (rand() < 0.05) r.debt = (r.aum ?? 0) + r.cash + 1e7;
      if (rand() < 0.08) (x.founderBids ??= []).push({ fromFirmId: r.id, fromFirmName: r.name, readyM: m, name: "A Partner", stem: "A Partner", role: "leasing", share: 0.5 });
      if (k < 0.35) r.fundRaise = { m: m - Math.floor(rand() * 20), target: 1e6 + rand() * 1e8 };
      if (rand() < 0.5) { r.cash = rand() * 1e6; r.uncalled = rand() < 0.5 ? 0 : rand() * 1e6; }
      if (rand() < 0.3) { r.fundSize = 1e6 + rand() * 1e8; r.fundDeployed = r.fundSize * rand(); }
      if (rand() < 0.1) r.stressMs = 2; else if (rand() < 0.05) r.wave = true; else if (rand() < 0.05) r.runOffM = m - 3;
      if (rand() < 0.2 && x.investorPool) r.ownYr = x.investorPool.yr;
      if (rand() < 0.3) r.markLand = (r.aum ?? 0) * rand() * 0.5;
      if (!r.record && rand() < 0.5) r.record = { openM: m - 100, nav: 1e7, fIn: 0, fOut: 0, idx: 1, cf: [], yr: [] };
      if (r.record && rand() < 0.6) {
        const rec = r.record; rec.cm = m - Math.floor(rand() * 3); rec.idx = 0.5 + rand() * 2;
        rec.yr = []; for (let y = Math.max(0, m - 60 - (m % 12)); y <= m; y += 12) rec.yr.push(y, 1e7, 0.5 + rand() * 1.5);
        if (rand() < 0.5) rec.fund = { m: m - 24 - Math.floor(rand() * 40), idx: 1, poolCap: rand() < 0.2 ? 1e14 : 1e8 * rand(), ids: ["local", "family"], n: 1 + Math.floor(rand() * 4) };
      }
      if (r.mind && r.mind.people?.length >= 2) {
        const y = 2000 + Math.floor(m / 12), j = rand();
        if (j < 0.12) r.mind.people[0].born = y - 66;
        else if (j < 0.45) { r.mind.people[0].born = y - 40; r.mind.people[1].joinedM = m - 30; r.mind.people[1].born = j < 0.25 ? y - 70 : y - 45; }
      }
      if (r.fundRaise && rand() < 0.08) delete r.mind;
    }
    if (rand() < 0.2 && x.investorPool) for (const k of Object.keys(x.investorPool.used ?? {})) x.investorPool.used[k] = (x.investorPool.cap[k] ?? 0) * (0.5 + rand() * 0.5);
    if (rand() < 0.15) x.investorPool = undefined;
    // a set piece: two open-end core funds with a year's record each (their rank tilts their flows), and a
    // closed-end sponsor whose fund closes this month with a junior the seat will not reach (or too old to go)
    if (rand() < 0.6) {
      const ok = (x.rivals ?? []).filter((r) => r.failedM === undefined && r.mind && r.mind.people?.length >= 2).slice(0, 3);
      ok.forEach((r, i) => {
        delete r.builderProf; delete r.wave; delete r.runOffM; r.stressMs = 0; delete r.fundRaise; r.debt = 0; r.aum = 5e7 + rand() * 5e7; r.cash = 1e5; r.uncalled = 0; delete r.ownYr;
        r.record = { openM: m - 100, nav: 1e7, fIn: 0, fOut: 0, idx: 0.8 + rand(), cm: m - 1, cf: [], yr: [m - 37, 1e7, 1, m - 25, 1e7, 0.5 + rand(), m - 13, 1e7, 0.5 + rand()] };
        if (i < 2) { r.mind.capital = "core_open_end"; r.capital = "core_open_end"; }
        else {
          r.mind.capital = "value_add_fund"; r.capital = "value_add_fund"; r.fundRaise = { m: m - 15, target: 2e7 }; r.fundSize = 1e5;
          r.mind.horizon = { kind: "closed_end", vintageM: m - 30, investEndM: m + 30, endM: m + 90 };
          const y = 2000 + Math.floor(m / 12), c = rand(); r.mind.people[0].born = c < 0.3 ? y - 66 : y - 40; r.mind.people[1].joinedM = m - 30; r.mind.people[1].born = c < 0.65 ? y - 70 : y - 45;
          if (rand() < 0.25) (x.founderBids ??= []).push({ fromFirmId: r.id, fromFirmName: r.name, readyM: m, role: "leasing" });
          if (rand() < 0.15) delete r.mind.horizon, r.mind = undefined;
        }
      });
    }
  },
  // the street open to funds, open only to distress money, or shut; a raise near its close or not; founders waiting
  // to spin out (ready or not, near the end of their window, with a record, a person, an outlook, a lender file), the
  // street's records read or not; the pool on and drawn down or off; the roster's names taken; a crowded street
  maybeNewFirm: (x) => {
    if (rand() < 0.6) PREP.firmEntryPitchAll(x);
    const k = rand();
    if (k < 0.12) { x.lastTradeM = {}; x.cityJobs = []; } else if (k < 0.25) x.econ.indexRate = 25;
    const m = x.month, live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    x.entryProgress = rand() < 0.6 ? 0.8 + rand() * 0.6 : rand();
    // a town big enough for more investor firms (composition.ts cbpFirms reads the population), or as it is
    if (rand() < 0.75) x.econ.population = (x.econ.population ?? 1e5) * (3 + rand() * 5);
    if (rand() < 0.4) for (const r of live) if (!r.builderProf && rand() < 0.7) r.failedM = m - 1;
    if (rand() < 0.6 && live.length) {
      x.founderBids = [];
      for (let i = 0; i < 1 + Math.floor(rand() * 3); i++) {
        const r = live[Math.floor(rand() * live.length)], nm = rand() < 0.2 ? "" : ["Dana Hollis", "Ari Okafor", "Lee", `Jo ${E.namePool()[0]}`][Math.floor(rand() * 4)];
        const b = { fromFirmId: rand() < 0.1 ? "gone" : r.id, fromFirmName: r.name, readyM: m - Math.floor(rand() * 4) + (rand() < 0.2 ? 6 : 0), role: "leasing" };
        if (rand() < 0.7) b.stem = nm; else if (rand() < 0.5) b.name = nm;
        if (rand() < 0.5) b.openMs = rand() < 0.7 ? 17 : Math.floor(rand() * 10);
        if (rand() < 0.5) b.share = 0.2 + rand() * 0.5;
        if (rand() < 0.5) b.person = { name: nm || "Sam Reyes", born: 2000 + Math.floor(m / 12) - 45 };
        if (rand() < 0.5) { b.carry = {}; if (r.mind?.outlook && rand() < 0.7) b.carry.outlook = structuredClone(r.mind.outlook); if (r.fc && rand() < 0.5) b.carry.fc = structuredClone(r.fc); if (rand() < 0.5) b.carry.lenderRel = { b0: 30 }; if (rand() < 0.5) b.carry.creditRec = { loans: 3, defaults: 0 }; }
        x.founderBids.push(b);
      }
    }
    if (rand() < 0.5) x.rivalReputation = x.rivalReputation ?? {};
    x.poolEntry = rand() < 0.6;
    if (rand() < 0.2 && x.investorPool) for (const id of Object.keys(x.investorPool.used ?? {})) x.investorPool.used[id] = (x.investorPool.cap[id] ?? 0) * (0.7 + rand() * 0.3);
    if (rand() < 0.1) x.investorPool = undefined;
    if (rand() < 0.15) { const names = [...E.FIRMS, ...E.NEW_FIRMS].map((f) => f.name); live.forEach((r, i) => { if (i < names.length && rand() < 0.8) r.name = names[i]; }); }
    if (rand() < 0.1) for (const r of x.rivals ?? []) { r.aum = 1e4; r.debt = 0; r.cash = 1e3; }
    if (rand() < 0.1 && x.rivals?.length) { const r0 = x.rivals[0]; for (let i = x.rivals.length; i < 160; i++) x.rivals.push({ ...structuredClone(r0), id: `r${i}`, name: `Crowd ${i}`, bbls: [] }); }
    // every house the roster names, and a founder's surname with every form, taken by firms long gone
    if (rand() < 0.25 && x.rivals?.length) {
      x.entryProgress = 1.5; if (rand() < 0.6) delete x.founderBids;
      const r0 = x.rivals[0], gone = (nm) => x.rivals.push({ ...structuredClone(r0), id: `r${x.rivals.length}`, name: nm, bbls: [], failedM: 0 });
      for (const f of [...E.FIRMS, ...E.NEW_FIRMS]) gone(f.name);
      if (rand() < 0.5) for (const h of E.HOUSES) for (const ln of ["Hollis", "Okafor", "Lee", "Spinout", "Reyes", E.namePool()[0]]) gone(`${ln} ${h}`);
      if (rand() < 0.5) { const p = E.namePool(); gone(`${p[0]} & ${p[1]}`); }
    }
  },
  takePrivateQuoteAll: (x) => {
    const m = x.month, live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    for (const r of live) {
      const k = rand();
      if (k < 0.04) r.failedM = m - 1;
      else if (k < 0.15) r.stressMs = 1 + Math.floor(rand() * 4);
      else if (k < 0.3 && r.mind) r.mind.ltvMax = rand() * 0.5;
      else if (k < 0.45) { r.occ = 0.5 + rand() * 0.3; r.mktOcc = r.occ + rand() * 0.2; }
      if (rand() < 0.5) r.aum = (r.aum ?? 1e7) * Math.exp(rand() * 4 - 2);
      if (rand() < 0.2) r.debt = (r.aum ?? 1e7) * (0.5 + rand());
      if (rand() < 0.1) ((x.takePrivate ??= {}).cool ??= {})[r.id] = m + Math.floor(rand() * 6) - 3;
      if (rand() < 0.08 && r.mind) r.mind.capital = "owner_user";
      if (rand() < 0.03) r.bbls.push("1999990001");
      if (rand() < 0.08) (x.cityJobs ??= []).push({ ...(x.cityJobs?.[0] ?? { bbl: r.bbls[0] ?? "0", startM: m, deliverM: m + 20 }), firmId: r.id, orphaned: rand() < 0.3 });
      const b = r.bbls[Math.floor(rand() * r.bbls.length)];
      if (b && rand() < 0.15) {
        const w = rand();
        if (w < 0.25 && x.holdings) { const h0 = Object.values(x.holdings)[0]; if (h0) x.holdings[b] = { ...structuredClone(h0), bbl: b }; }
        else if (w < 0.5) (x.civicLand ??= {})[b] = { kind: "park", fromM: m };
        else if (w < 0.75) (x.talks ??= {})[b] = { bbl: b, sellerKind: "developer", sellerName: r.name, yourPrice: 0, theirPrice: 1e6, round: 0, maxRounds: 3, openedM: m, note: "" };
        else (x.notes ??= []).push({ id: `n${b}`, bbl: b, address: b, originator: "Bank", obligorId: r.id, obligor: r.name, face: 1e6, ratePct: 6, maturityM: m + 30, perf: "performing", boughtM: m - 3, basis: 9e5, collected: 0, mods: 0 });
      }
    }
  },
  // City Hall off its usual path: opened afresh, a July budget under each platform or a board, a November
  // election, paper due with the market shut (a crisis), a board handing back, a revaluation, abatements and
  // rent stabilisation in force, works on the books, last month's deeds
  tickCityGov: (x) => prepCityGov(x),
  // the commission's votes due (designations, hardship applications, contests by the player and by firms, firms
  // that can and cannot pay counsel) and a month on its calendaring schedule
  tickPlanning: (x) => prepPlanning(x),
  tickSplits: (x) => prepSplits(x),
  tickBrokerCalls: (x) => prepBrokerCalls(x),
  // the desks and the sponsor's record as the player's quote reads them (playerQuoteAll) on half the states, then
  // buyPiecesAll's listings, deeds and fund
  buyQuoteAll: (x) => {
    if (rand() < 0.5) PREP.playerQuoteAll(x);
    PREP.buyPiecesAll(x);
    // a sponsor worth a little (a recourse desk signs no more than you are worth) or under water
    const u = rand();
    if (u < 0.3) x.cash -= E.netWorth(x, parcels) - (2e5 + rand() * 3e6); else if (u < 0.4) x.cash = -5e7 * rand();
  },
  // half-built jobs on listed lots (each use, some barely started, some nearly done, a bid on record or not, big
  // enough for the out-of-town builder or not), some on a deed you hold or with your job already on it; the
  // contractors' book present or not, the abatement on or off; holders and firms you have closed with before
  takeoverAll: (x) => {
    const m = x.month, uses = ["office", "multifamily", "retail", "industrial"];
    const lots = Object.keys(parcels).filter((b) => parcels[b].lotArea > 0);
    x.listings ??= [];
    for (let i = 0; i < 8; i++) {
      const b = lots[Math.floor(rand() * lots.length)];
      let li = x.listings.find((l) => l.bbl === b);
      if (!li) { li = { bbl: b, ask: 1e6, listedM: m, expiresM: m + 12 }; x.listings.push(li); }
      const sf = rand() < 0.2 ? 2e6 : 2e4 + rand() * 3e5;
      li.halfBuilt = { use: uses[Math.floor(rand() * 4)], sf, floors: 1 + rand() * 30, progress: rand() < 0.2 ? 1.2 : rand(), costToComplete: sf * (50 + rand() * 300),
        ...(rand() < 0.5 ? { gcBid: 0.05 + rand() * 0.2 } : {}) };
      if (rand() < 0.15) x.holdings[b] = { bbl: b, boughtM: m - 5, costBasis: 3e6, loan: null, condition: "standard", tenants: [], cfHistory: [] };
      if (rand() < 0.2) (x.cityJobs ??= []).push({ ...(x.cityJobs?.[0] ?? {}), bbl: b });
    }
    if (rand() < 0.2) delete x.cityJobs;
    if (rand() < 0.2) delete x.econ.gcs;
    if (x.econ.gov && rand() < 0.5) x.econ.gov.policy.abate = rand() < 0.5 ? null : { pct: 0.5, years: 10 };
    if (rand() < 0.5) { x.holderRel ??= {}; for (const b of Object.keys(x.holdings ?? {}).slice(0, 2)) x.holderRel[`own:${b}`] = { deals: 2, coldUntilM: m + 3 }; }
    if (rand() < 0.5) delete x.street;
    else for (const r of (x.rivals ?? []).slice(0, 4)) if (rand() < 0.5) (x.street ??= {})[r.id] = { deals: 1, beats: 0, insults: 0, lastM: m - 7 };
  },
  // listings and approaches with paper (prepDeeds), distressed and not, refused approaches; a fund investing, past its
  // period, settled, or none, with a split set or the old flag; raises with reserves; a firm with epithets old and new
  buyPiecesAll: (x) => {
    prepDeeds(x);
    const m = x.month, grades = ["good", "standard", "worn", "obsolete"];
    for (const li of x.listings ?? []) {
      if (rand() < 0.3) li.distress = true;
      if (rand() < 0.3) li.cond = grades[Math.floor(rand() * 4)];
      // a listing with no paper (the deed conveys at the street's grade, a step down when distressed)
      if (rand() < 0.3) { delete li.roll; delete li.occ; delete li.cond; delete x.approaches?.[li.bbl]; }
    }
    for (const a of Object.values(x.approaches ?? {})) if (rand() < 0.2) { delete a.roll; delete a.occ; }
    const u = rand();
    if (u < 0.75) x.fund = { raisedM: m - 20, size: 5e7, uncalled: 3e7 * rand(), cash: 2e6 * (rand() - 0.2), called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0,
      investEndM: m + (rand() < 0.8 ? 30 : -2), lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 0.02, ...(rand() < 0.15 ? { settled: true } : {}) };
    else delete x.fund;
    const v = rand();
    if (v < 0.4) x.fundSplit = rand() < 0.4 ? 1.7 : rand(); else if (v < 0.6) x.fundPay = true;
    if (rand() < 0.6) { x.raises = {}; for (const b of Object.keys(x.holdings ?? {}).slice(0, 3)) x.raises[b] = { bbl: b, target: 1e7, openedM: m - 2, deadlineM: m + 4, committed: {}, legal: 5e4, job: { use: "office", floors: 10, coverage: 0.6, contract: "gmp", spec: 0.5 }, ...(rand() < 0.8 ? { reserve: 1e6 * rand() } : {}) }; }
    if (rand() < 0.8) x.firm = { name: "Corbin & Co.", short: "Corbin", foundedM: 0, epithets: rand() < 0.2 ? [] : [
      { id: "a", text: "levered to the eyeballs", sinceM: m - Math.floor(rand() * 200), weight: 0.8 },
      { id: "b", text: "who owns almost everything free and clear", sinceM: m - 3, weight: rand() < 0.5 ? 0.8 : 0.9 }] };
    if (rand() < 0.5) delete x.brokerRel;
  },
  // firms with planned holds up or not, deliveries let or not, reviews before and after, closed-end funds, your
  // deeds near theirs (a quiet sale is news), firms you know, sellers' concessions on record, open quiet talks
  quietSalesAll: (x) => {
    const m = x.month;
    if (rand() < 0.5) prepDeeds(x);
    for (const r of x.rivals ?? []) {
      if (r.mind && rand() < 0.4) r.mind.holdYears = rand() < 0.5 ? 1 : 5;
      for (const b of r.bbls.slice(0, 4)) {
        if (rand() < 0.4) (r.deliveredM ??= {})[b] = m - Math.floor(rand() * 20);
        if (rand() < 0.4) (r.lastReviewM ??= {})[b] = m - Math.floor(rand() * 30);
        if (rand() < 0.4) (r.heldSince ??= {})[b] = m - Math.floor(rand() * 80);
      }
      if (r.mind && rand() < 0.3) r.mind.horizon = { kind: "closed_end", vintageM: m - 30, investEndM: m + Math.floor(rand() * 6) - 2, endM: m + Math.floor(rand() * 4) };
      if (rand() < 0.3) (x.street ??= {})[r.id] = { deals: 1, beats: 0, insults: 0, lastM: m };
      if (rand() < 0.5) r.cash = 5e8;
      // a delivered building of its own standing empty (a letting gap)
      const b0 = r.bbls[0];
      if (b0 && x.econ.streetRolls?.[b0] && rand() < 0.4) x.econ.streetRolls[b0].t = [];
    }
    if (rand() < 0.4) x.buyerRecord = { [`firm:${x.rivals?.[0]?.id}`]: { signed: 2, failed: 0, cN: 3, cSum: 0.12, cSq: 0.01 }, [`firm:${x.rivals?.[2]?.id}`]: { signed: 2, failed: 1, cN: 1, cSum: 0.02, cSq: 0.001 } };
  },
  // your deeds on sale (prepDeeds), asked under, at and over what the room would pay, with firms' first months
  // on the listing, numbers you let go, concessions on your record, closed-end funds near the end of investing
  quietOfferAll: (x) => {
    prepDeeds(x);
    const m = x.month, live = (x.rivals ?? []).filter((r) => r.failedM === undefined).slice(0, 5);
    for (const h of Object.values(x.holdings)) {
      if (rand() < 0.3) continue;
      h.sale = { ask: Math.round(h.costBasis * (0.5 + rand() * 1.2)), listedM: m - Math.floor(rand() * 8) };
      for (const r of live) {
        if (rand() < 0.5) (h.sale.firmT0 ??= {})[r.id] = m - Math.floor(rand() * 14);
        if (rand() < 0.2) (h.sale.passed ??= {})[r.id] = h.costBasis * rand();
      }
    }
    if (rand() < 0.5) x.buyerRecord = { player: { signed: 3, failed: 0, cN: 1 + Math.floor(rand() * 5), cSum: rand() * 0.3, cSq: rand() * 0.05 }, "firm:r1": { signed: 2, failed: 0, cN: 2, cSum: 0.1, cSq: 0.01 } };
    for (const r of live) if (r.mind && rand() < 0.3) r.mind.horizon = { kind: "closed_end", vintageM: m - 30, investEndM: m + Math.floor(rand() * 6) - 2, endM: m + 60 };
  },
  // the closing's books (saleProceedsAll: loans, partners, the facility, workouts), the holdout's street
  // (holdoutAll), then each deed in one of the seller's states: off the market with the phone about to ring (or
  // the switchboard off, or a call live elsewhere, or a portfolio sale), a campaign before, on and after its
  // date (bids early, none, stale), offers lapsing, signed contracts closing, standing instructions either side
  tickSales: (x) => {
    PREP.saleProceedsAll(x);
    PREP.holdoutAll(x);
    const m = x.month, live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    const pickR = () => live[Math.floor(rand() * live.length)];
    if (rand() < 0.5) x.lastUnsolicitedM = m - Math.floor(rand() * 60);
    if (rand() < 0.1) x.noUnsolicited = true;
    for (const h of Object.values(x.holdings ?? {})) {
      const u = rand();
      if (rand() < 0.5) h.boughtM = m - Math.floor(rand() * 40);
      if (u < 0.3) { delete h.sale; if (rand() < 0.7) h.unsolAcc = 0.9 + rand() * 0.2; continue; }
      const v = Math.max(1e5, h.costBasis);
      const sale = { ask: Math.round(v * (0.4 + rand() * 1.4)), listedM: m - Math.floor(rand() * 20) };
      h.sale = sale;
      const r = pickR();
      if (rand() < 0.3) sale.mode = rand() < 0.6 ? "marketed" : "quiet";
      if (rand() < 0.25) sale.callM = m + Math.floor(rand() * 4) - 1;
      if (rand() < 0.15) sale.bids = rand() < 0.4 ? [] : [{ name: r?.name ?? "Somebody", firmId: r?.id, price: v * 0.8, credibility: 0.7, note: "x" }];
      if (rand() < 0.15) sale.unsolicited = true;
      if (rand() < 0.3) sale.arriveAcc = 0.6 + rand() * 0.5;
      if (rand() < 0.3) sale.instructions = { ...(rand() < 0.6 ? { acceptAtOrAbove: Math.round(v * (0.3 + rand())) } : {}), ...(rand() < 0.5 ? { declineBelow: Math.round(v * (0.5 + rand())) } : {}) };
      if (rand() < 0.5 && r) {
        const o = { price: Math.round(v * (0.15 + rand() * 1.6)), expiresM: m + Math.floor(rand() * 4) - 1, from: r.name, firmId: r.id };
        if (rand() < 0.1) delete o.firmId;
        if (rand() < 0.05) { o.firmId = "gone"; }
        const k = rand();
        if (k < 0.2) { o.contract = true; o.expiresM = m; } else if (k < 0.25) o.retrade = "price"; else if (k < 0.3) o.countered = true; else if (k < 0.33) o.pkg = true;
        if (rand() < 0.15) o.held = true;
        sale.offer = o;
      }
    }
    const hs = Object.keys(x.holdings ?? {});
    // a quiet phone (no call live anywhere, none for years), firms flush enough to close, a listing at no price,
    // a deed with merged lots under it, one on a ground lease, a full exit record, a facility a release pays off
    if (rand() < 0.6) { for (const h of Object.values(x.holdings ?? {})) if (h.sale?.unsolicited) delete h.sale.unsolicited; if (rand() < 0.7) delete x.lastUnsolicitedM; }
    if (rand() < 0.6) for (const r of x.rivals ?? []) { r.cash *= 30; delete r.stressMs; }
    for (const b of hs) if (x.holdings[b].sale && rand() < 0.03) x.holdings[b].sale.ask = 0;
    if (hs.length > 3 && rand() < 0.5) { x.merged ??= {}; x.merged[hs[1]] = hs[0]; x.merged[hs[3]] = hs[2]; }
    for (const b of hs) if (rand() < 0.08) (x.groundLeases ??= {})[b] = { bbl: b, startM: 0, endM: 999, rentYr: 2e5, stepPct: 2, stepEveryM: 60, lastStepM: 0, tenant: "Lessee" };
    if (rand() < 0.3) x.exits = Array.from({ length: 200 }, (_, i) => ({ bbl: `x${i}`, address: "Gone", boughtM: 0, soldM: 1, price: 1e6, basis: 1e6, gain: 0 }));
    if (x.facility && rand() < 0.5) x.facility.balance = 1e4;
    if (hs.length && rand() < 0.2) x.portfolioSale = { bbls: hs.filter(() => rand() < 0.3), ask: 1e7, listedM: m - 2, sumOfParts: 1e7, bids: [] };
    if (rand() < 0.3) x.cash = (rand() - 0.7) * 2e7;
    // a firm's loan on your deed reads the year's appraisal or the cost (room.rs: the live mark is not ported there)
    const y = Math.floor(m / 12);
    for (const h of Object.values(x.holdings ?? {})) {
      if (h.yrApprY === y && h.yrApprV !== undefined) continue;
      if (rand() < 0.5) { h.yrApprY = y; h.yrApprV = Math.max(1e5, h.costBasis) * (0.7 + rand() * 0.6); } else { delete h.yrApprY; if (!(h.costBasis > 0)) h.costBasis = 1e6; }
    }
    // deeds off the market marked low enough that a firm could pay (the phone's callers); offers far under the room
    // (a better one tops them); a campaign at no price (bids at nothing)
    for (const h of Object.values(x.holdings ?? {})) {
      if (!h.sale && rand() < 0.6) {
        h.yrApprY = y; h.yrApprV = Math.max(1e5, h.costBasis) * (0.05 + rand() * 0.4); h.boughtM = m - 20 - Math.floor(rand() * 20); h.unsolAcc = 0.995;
        if (rand() < 0.4) { h.tenants = []; h.occ = 0; }
        // a firm that owns the lots around it (an assembler's call)
        const r = live[Math.floor(rand() * live.length)];
        if (r && rand() < 0.4) { const own = new Set((x.rivals ?? []).flatMap((q) => q.bbls)); for (const n of adjacency?.[h.bbl] ?? []) if (!own.has(n) && !x.holdings[n]) r.bbls.push(n); r.cash = Math.max(r.cash, 5e8); delete r.stressMs; }
        // a builder with no development team is held to no deal count (rivals.ts builderRoom): room to take the call
        if (r && rand() < 0.5) { r.builderProf ??= { bar: 0.1, minDemand: 40, spec: 0.5, maxFloors: 10, ltc: 0.6, uses: ["office"], outlook: 0, momentum: 0, maxShare: 0.3 }; delete r.devTeam; }
      }
      if (h.sale?.offer && !h.sale.offer.contract && rand() < 0.3) h.sale.offer.price = Math.round(Math.max(1e5, h.costBasis) * 0.05);
      if (h.sale?.callM !== undefined && rand() < 0.2) h.sale.ask = 0;
      // a land campaign due this month at no price (the land round still bids; a building's has no view at 0)
      if (h.sale && parcels[h.bbl]?.class === "land" && rand() < 0.4) { h.sale.callM = m + (rand() < 0.5 ? 1 : 0); h.sale.ask = 0; delete h.sale.bids; delete h.sale.offer; }
    }
    // signed contracts closing this month on deeds with loans, under the loan (a short sale on paper in workout, or
    // the seller covering the gap from thin cash), one on a fund deed, one with merged lots under it, with a flush buyer
    const rich = live.slice().sort((a, b) => b.cash - a.cash)[0];
    if (rich && rand() < 0.7) {
      rich.cash = Math.max(rich.cash, 1e9); delete rich.stressMs;
      const loaned = Object.keys(x.holdings ?? {}).filter((b) => x.holdings[b].loan && !rich.bbls.includes(b));
      for (const b of loaned.slice(0, 4)) {
        const h = x.holdings[b], bal = h.loan.balance;
        const price = Math.round(bal * (0.4 + rand() * 0.5));
        h.sale = { ask: bal, listedM: m - 2, offer: { price, expiresM: m, from: rich.name, firmId: rich.id, contract: true } };
        if (rand() < 0.6) { delete h.loan.recourse; delete h.mezz; (x.workouts ??= {})[b] = { bbl: b, lender: "Harbor", startM: m - 3, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 3, asks: 0, missedMs: 2 }; h.yrApprY = y; h.yrApprV = price * (0.5 + rand() * 0.5); }
      }
      // a fund deed closing short, and an instruction (not a contract) that closes into a shortfall
      if (loaned[1] && x.fund && rand() < 0.6) { const h = x.holdings[loaned[1]]; h.fundOwned = true; delete h.fundShare; delete h.jv; x.fund.cash = Math.round(rand() * 1e5); }
      if (loaned[2] && rand() < 0.6) { const o = x.holdings[loaned[2]].sale.offer; delete o.contract; o.expiresM = m + 1; x.holdings[loaned[2]].sale.instructions = { acceptAtOrAbove: o.price }; }
      if (x.facility && rand() < 0.6) { x.facility.balance = 1e4; x.facility.bbls = rand() < 0.5 ? [loaned[0]] : [...new Set([...x.facility.bbls, ...loaned.slice(0, 4)])]; }
      // standing offers from the flush firm (it may top its own number)
      for (const h of Object.values(x.holdings ?? {})) if (h.sale?.offer && !h.sale.offer.contract && rand() < 0.5) { h.sale.offer.from = rich.name; h.sale.offer.firmId = rich.id; }
      if (loaned.length > 1 && rand() < 0.5) { x.merged ??= {}; const kid = Object.keys(x.holdings).find((b) => b !== loaned[0] && !x.holdings[b].sale); if (kid) x.merged[kid] = loaned[0]; }
      if (rand() < 0.5) x.cash = Math.round(rand() * 2e5);
    }
    // a lone land campaign at no price, due next month, the firms' teams free (early bids, all at nothing)
    const lb = Object.keys(x.holdings ?? {}).find((b) => parcels[b]?.class === "land");
    const lone = !!lb && rand() < 0.25;
    if (lone) {
      for (const h of Object.values(x.holdings)) delete h.sale;
      delete x.portfolioSale;
      x.holdings[lb].sale = { ask: 0, listedM: m - 1, callM: m + 1 };
      for (const r of live) { r.deals = []; r.cash = Math.max(r.cash, 1e8); delete r.stressMs; if (r.team && rand() < 0.6) { r.team.N = Math.max(r.team.N, 24); r.team.slots = Math.max(r.team.slots, 6); } }
    }
    // a quiet phone: nothing of yours on the market (a standing offer is a deal in the firm's hands, rivals.ts
    // teamLoad, so a book of offers fills every team), the deeds marked low, a caller owed on each
    if (!lone && rand() < 0.4) {
      delete x.portfolioSale; delete x.lastUnsolicitedM; delete x.noUnsolicited;
      // firms that bought nothing in the year (a new game's firms took every deed this year: rivals.ts dealLog)
      for (const r of live) if (rand() < 0.7) r.deals = [];
      // one deed rings: an assembler owns the lots around it (not one it has rung about), or it is marked at nothing
      const hb = Object.keys(x.holdings ?? {}), d = hb.find((b) => (adjacency?.[b] ?? []).length >= 2), q = live[Math.floor(rand() * live.length)];
      if (d && q && rand() < 0.7) {
        for (const b of hb) x.holdings[b].unsolAcc = 0;
        const h = x.holdings[d], own = new Set((x.rivals ?? []).flatMap((z) => z.bbls));
        h.unsolAcc = 0.995; h.holdoutRung = [q.id];
        for (const n of adjacency[d]) if (!own.has(n) && !x.holdings[n]) q.bbls.push(n);
        q.cash = Math.max(q.cash, 1e9); q.deals = []; delete q.stressMs;
        h.yrApprY = y; h.yrApprV = rand() < 0.3 ? 0 : Math.round(Math.max(1e5, h.costBasis) * 0.02);
      }
      for (const h of Object.values(x.holdings ?? {})) { delete h.sale; h.unsolAcc = 0.995; h.boughtM = Math.min(h.boughtM, m - 20); if (rand() < 0.7) { h.yrApprY = y; h.yrApprV = Math.max(1e5, h.costBasis) * (0.05 + rand() * 0.6); } }
    }
  },
  // tickSales' seller states, its quiet phone in most of them
  unsolicitedAll: (x) => PREP.tickSales(x),
  // your deeds (prepDeeds, and some vacant lots), the lots around them in firms' books, those firms set to
  // assemble or redevelop (some under stress, some failed, some already turned down), dirt priced up or down
  holdoutAll: (x) => {
    prepDeeds(x);
    const keys = Object.keys(parcels);
    for (let i = 0; i < 6; i++) { const b = keys[Math.floor(rand() * keys.length)]; if (!x.holdings[b] && parcels[b].class === "land") x.holdings[b] = { bbl: b, boughtM: x.month - 20, costBasis: 1e6, loan: null, condition: "standard", tenants: [], cfHistory: [] }; }
    const live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
    const taken = new Set((x.rivals ?? []).flatMap((r) => r.bbls));
    for (const b of Object.keys(x.holdings)) {
      if (!live.length || rand() < 0.3) continue;
      const r = live[Math.floor(rand() * live.length)];
      for (const n of adjacency?.[b] ?? []) if (!taken.has(n) && !x.holdings[n] && rand() < 0.6) { r.bbls.push(n); taken.add(n); }
      if (r.mind && rand() < 0.7) r.mind.box.plans = [...new Set([...r.mind.box.plans, rand() < 0.5 ? "assemble" : "redevelop"])];
      if (rand() < 0.15) r.stressMs = 2;
      if (rand() < 0.15) x.holdings[b].holdoutRung = [r.id];
    }
    if (rand() < 0.4) x.econ.landIdx = (x.econ.landIdx ?? 1) * (rand() < 0.5 ? 3 : 0.4);
  },
  // a street with a dry-powder record (rising, falling, empty), sellers with concessions on record and without,
  // firms that let a pursuit go this month, last month or long ago, closed-end funds near the end of investing,
  // your deeds on the table (prepDeeds), a tape of sales by class
  firmReadsAll: (x) => {
    if (rand() < 0.6) prepDeeds(x);
    const m = x.month;
    if (rand() < 0.8) x.dryHist = Array.from({ length: 1 + Math.floor(rand() * 30) }, () => rand() < 0.2 ? 0 : rand() * 0.6); else delete x.dryHist;
    if (rand() < 0.15) x.dryHist = [0, 0, 0];
    // a deed at no price (the cheque has nothing to read), and a builder firm, held to no deal count
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.15) h.costBasis = 0;
    if (rand() < 0.5 && x.rivals?.[1]) x.rivals[1].builderProf = { bar: 0.1, minDemand: 40, spec: 0.5, maxFloors: 10, ltc: 0.6, uses: ["office"], outlook: 0, momentum: 0, maxShare: 0.3 };
    x.buyerRecord = {};
    for (const k of ["player", "firm:r1", "holder:h3", "street", "firm:r4"]) if (rand() < 0.7) x.buyerRecord[k] = { signed: 3, failed: 0, ...(rand() < 0.8 ? { cN: 1 + Math.floor(rand() * 6), cSum: rand() * 0.4, cSq: rand() * 0.1 } : {}) };
    for (const r of x.rivals ?? []) {
      if (rand() < 0.4) r.forgone = { m: m - Math.floor(rand() * 4), v: rand() < 0.8 ? rand() * 2e6 : 0 };
      if (r.mind && rand() < 0.3) r.mind.horizon = { kind: "closed_end", vintageM: m - 30, investEndM: m + Math.floor(rand() * 10) - 3, endM: m + 60 };
    }
    const cls = ["office", "retail", "industrial", "multifamily", "land"];
    if (rand() < 0.7) x.comps = Array.from({ length: Math.floor(rand() * 40) }, (_, i) => ({ ...(x.comps?.[i % Math.max(1, x.comps?.length ?? 1)] ?? {}), m: m - Math.floor(rand() * 15), cls: cls[Math.floor(rand() * 5)] })).filter((c) => c.bbl);
  },
  // cheques waiting at the table (settleLeasingPayables'), and each deed's ledger: from before or after it was
  // bought, pooled, stamped, with a plan's IRR finite or not, money in or none
  deedExitAll: (x) => {
    PREP.settleLeasingPayables(x);
    x.deedCf ??= {};
    for (const [b, h] of Object.entries(x.holdings ?? {})) {
      if (rand() < 0.15) { delete x.deedCf[b]; continue; }
      const from = h.boughtM + (rand() < 0.7 ? 0 : rand() < 0.5 ? -3 : 4);
      const cf = [from, -(1e6 + rand() * 5e6)];
      for (let m = from + 1; m < x.month && cf.length < 40; m += 1 + Math.floor(rand() * 4)) cf.push(m, (rand() - 0.3) * 2e5);
      if (rand() < 0.1) cf[1] = 5e5;
      x.deedCf[b] = { cf, from, ...(rand() < 0.15 ? { pooled: 1 } : {}), ...(rand() < 0.1 ? { stamp: 1 } : {}),
        ...(rand() < 0.4 ? { plan: { irr: rand() < 0.8 ? 0.05 + rand() * 0.1 : Infinity } } : {}) };
      if (rand() < 0.6) h.condIdx = rand(); else delete h.condIdx;
    }
  },
  // the credit line's books (creditAll's: loans, mezz, fund and co-owned deeds), then JV partners, syndicates (pending
  // flows either way, several hurdles), kickers, prepayment, workouts (a short sale the lender takes or refuses),
  // recourse paper, the facility, marketed and quiet sales, depreciation taken, firms you have closed with
  saleProceedsAll: (x) => {
    PREP.creditAll(x);
    const m = x.month;
    const bbls = Object.keys(x.holdings ?? {});
    for (const b of bbls) {
      const h = x.holdings[b];
      if (h.loan && rand() < 0.3) h.loan.kicker = 0.1 + rand() * 0.3;
      if (h.loan && rand() < 0.5) { h.loan.prepay = ["open", "stepdown", "yieldmaint"][Math.floor(rand() * 3)]; h.loan.prepayUntilM = m + Math.floor(rand() * 60) - 10; }
      if (h.loan && rand() < 0.3) h.loan.balance = h.costBasis * (1 + rand());
      if (h.loan && rand() < 0.3) (x.workouts ??= {})[b] = { bbl: b, lender: "Harbor", startM: m - 3, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 3, asks: 0, missedMs: 2 };
      if (h.loan && rand() < 0.2) h.loan.recourse = true;
      if (rand() < 0.5) h.deprTaken = h.costBasis * rand() * 0.3;
      if (rand() < 0.3) h.sale = { ask: h.costBasis, listedM: m - 1, ...(rand() < 0.5 ? { mode: "marketed" } : {}) };
      if (!h.fundOwned && h.fundShare === undefined) {
        const r = rand();
        if (r < 0.2) h.jv = { partner: "Partner LP", share: 0.2 + rand() * 0.5, sinceM: m - 10, price: 1e6 };
        else if (r < 0.4) (x.syndications ??= {})[b] = { bbl: b, investor: "x", formedM: m - 13, lpShare: 0.8, lpCommit: 3e6, lpCalled: 2e6, lpDist: 0, gpIn: 2e5, gpDist: 0,
          hurdles: rand() < 0.5 ? [0.08] : [0.08, 0.12, 0.18], promotes: rand() < 0.5 ? [0.2] : [0.1, 0.2, 0.3], lpBal: [], gpBal: 3e5 * rand(), lpCap: 2e6, gpCap: 2e5,
          pending: (rand() - 0.4) * 2e6, tagged: 0, settled: 0, lpFlows: [] };
      }
      const d = x.syndications?.[b];
      if (d) { d.lpBal = d.hurdles.map((_, k) => 2e6 * (1 + 0.3 * k) * rand()); d.promotes = d.hurdles.map((_, k) => d.promotes[k] ?? 0.2); }
    }
    if (bbls.length && rand() < 0.6) {
      const fb = bbls.filter(() => rand() < 0.5);
      if (fb.length) x.facility = { bbls: fb, balance: 4e6 * rand(), drawn: 4e6, ratePct: 6, lender: "Harbor", productId: "facility", originM: m - 10, maturityM: m + 50, ioUntilM: m, amortYears: 25, monthlyPmt: 6e3, minDSCR: 1.25, maxLTV: 0.65, recourse: false };
    }
    x.street ??= {};
    for (const r of x.rivals ?? []) { if (rand() < 0.5) x.street[r.id] = { deals: Math.floor(rand() * 3), beats: 0, insults: 0, lastM: m }; }
    if (rand() < 0.3) for (const r of x.rivals ?? []) if (rand() < 0.5) r.builderProf = { bar: 0.1, minDemand: 40, spec: 0.5, maxFloors: 10, ltc: 0.6, uses: ["office"], outlook: 0, momentum: 0, maxShare: 0.3 };
    if (rand() < 0.3) x.buyerRecord = { player: { signed: 4, failed: rand() < 0.5 ? 2 : 0 } };
    // a town with no living firm to sell to (the quiet fee is the full brokerage)
    if (rand() < 0.1) for (const r of x.rivals ?? []) r.failedM ??= m - 1;
  },
  // a thin tape (under six yields), and listings asking little or much
  worthCallAll: (x) => { if (rand() < 0.3) x.listings = (x.listings ?? []).slice(0, 4); else for (const l of x.listings ?? []) l.ask *= 0.4 + rand() * 1.5; },
  // the construction desks off their path: a bank failed or out of capital, a small book (the hold limit binds), credit
  // frightened, the desks' published prices gone, a borrower's record
  constructionQuotesAll: (x) => {
    for (const l of x.lenders ?? []) { const r = rand(); if (r < 0.15) l.failedM = x.month - 2; else if (r < 0.35) l.book = 2e7; }
    if (rand() < 0.3) x.econ.creditIdx = 0.3 + rand() * 0.5;
    if (rand() < 0.2) delete x.econ.deskPx;
    if (rand() < 0.4) { x.creditRec = { loans: 4, defaults: 1 }; x.creditBook ??= { loans: 40, defaults: 2, termM: 2400, resolved: 1, ead: 1e6, loss: 3e5 }; }
  },
  // capital programmes on the player's deeds: due and not, each kind and one the table has not got, an index unset or high
  tickPrograms: (x) => {
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.3) continue;
      h.program = { id: ["lobby", "systems", "facade", "roof", "atrium"][Math.floor(rand() * 5)], untilM: x.month - (rand() < 0.8 ? 0 : -2) };
      // a part replaced at another grade (dev.ts PR 14): the grade becomes the building's
      if (rand() < 0.3) h.program.grade = [0.15, 0.5, 0.75, 0.95][Math.floor(rand() * 4)];
      if (rand() < 0.3) delete h.condIdx; else if (rand() < 0.3) h.condIdx = 0.95;
      if (rand() < 0.3) h.programsDone = { lobby: x.month - 200 };
      // the four parts, uneven (value.ts BuildingParts), or none (an old save)
      if (rand() < 0.4) h.parts = { roof: 0.3 + 0.6 * rand(), facade: 0.3 + 0.6 * rand(), mech: 0.3 + 0.6 * rand(), lobby: 0.3 + 0.6 * rand() };
      else if (rand() < 0.3) delete h.parts;
    }
  },
  // frames a third built or more with interest built up (some a firm's worth, some not yet), on the player's deeds (auto-lease
  // on and off, letters already pending, a build-to-suit, a ground lease) and the firms' (cash or none, a missing firm,
  // flats alone, a mixed stack, sheds)
  tickConstructionLeasing: (x) => {
    const up = (j) => { j.startM = x.month - 10; j.deliverM = x.month + 2 + Math.floor(rand() * 8); j.preletAcc = [0, 3e3, 4e4, 3e5][Math.floor(rand() * 4)]; };
    for (const d of Object.values(x.developments ?? {})) {
      up(d);
      if (rand() < 0.1) d.bts = { name: "X", sector: "finance", credit: 2, use: "office", sf: 5000, rentPsf: 40, termM: 120, tiPsf: 20, recovery: "base", signedM: 0 };
      const h = x.holdings[d.bbl];
      if (h && rand() < 0.4) h.autoLease = rand() < 0.5;
      if (h && rand() < 0.1) h.groundLeased = true;
      if (rand() < 0.3) x.lois.push({ id: 99999, bbl: d.bbl, kind: "prelease", name: "P", sector: "finance", credit: 1, sf: 3000, rentPsf: 40, termM: 60, tiPsf: 10, freeM: 2, net: false, expiresM: x.month + 2 });
      if (rand() < 0.2) d.mix = { retail: 0.6, office: 0.4 };
    }
    for (const j of x.cityJobs ?? []) {
      if (rand() < 0.3) continue;
      up(j);
      const firms = (x.rivals ?? []);
      if (firms.length && rand() < 0.8) j.firmId = firms[Math.floor(rand() * firms.length)].id;
      if (rand() < 0.2) { j.use = ["multifamily", "mixed", "industrial", "retail"][Math.floor(rand() * 4)]; delete j.mix; }
    }
    for (const r of x.rivals ?? []) if (rand() < 0.3) r.cash = -1e6;
    if (rand() < 0.2) x.autoLeaseNew = true;
  },
  // the plans off their path: rents high enough to clear the hurdle, credit shut (no desk funds it), the
  // contractors' book gone (no tender), an abatement in force
  planAll: (x) => {
    const r = rand();
    if (r < 0.4) { for (const k in x.econ.rentIdx) x.econ.rentIdx[k] *= 3; if (x.econ.effRentIdx) for (const k in x.econ.effRentIdx) x.econ.effRentIdx[k] *= 3; }
    else if (r < 0.6) { x.econ.creditIdx = 0.1; for (const l of x.lenders ?? []) l.failedM = x.month - 1; }
    if (rand() < 0.3) delete x.econ.gcs;
    // a policy written as citygov.ts writes one: the stamp the land memo keys on moves with it
    if (rand() < 0.3 && x.econ.gov) { x.econ.gov.policy.abate = { pct: 0.7, years: 15 }; x.econ.govStamp = (x.econ.govStamp ?? 0) + 1; }
  },
  // build-to-suit listings on vacant lots of the player's (each use, some tenants due this month, one long listed), and
  // prospects signed (some past their start-by date, one on a deed gone)
  tickBuildToSuit: (x) => {
    const h0 = Object.values(x.holdings ?? {})[0];
    if (!h0) return;
    const vac = Object.keys(parcels).filter((b) => parcels[b].class === "land" && !(parcels[b].bldgArea > 0) && parcels[b].lotArea > 6000 && !x.holdings[b] && !x.developments[b] && !(x.built?.[b]?.bldgArea > 0)).slice(0, 6);
    vac.forEach((b, i) => {
      const { btsOffer: _o, sale: _s, groundOffer: _g, ...base } = h0;
      x.holdings[b] = { ...base, bbl: b };
      if (i < 4) x.holdings[b].btsOffer = { use: ["office", "retail", "industrial", "office"][i], floors: [6, 1, 1, 3][i], coverage: [0.6, 0.35, 0.5, 0.6][i], sinceM: x.month - (i === 3 ? 30 : 3), ...(rand() < 0.5 ? { termY: [15, 25, 60][Math.floor(rand() * 3)] } : {}), lookAcc: rand() < 0.7 ? 0.995 : 0.2 };
      else (x.btsProspects ??= {})[b] = { name: "Prospect Co", sector: "finance", credit: 2, use: "office", sf: 20000, rentPsf: 45, termM: 240, tiPsf: 35, recovery: "base", signedM: x.month - 14, bumpPct: 2, floors: 6, coverage: 0.6, startByM: x.month - (i === 4 ? 1 : -2) };
    });
    if (rand() < 0.3) (x.btsProspects ??= {})["gone-lot"] = { name: "Gone", sector: "finance", credit: 1, use: "retail", sf: 5000, rentPsf: 30, termM: 180, tiPsf: 24, recovery: "nnn", signedM: 0 };
    if (rand() < 0.5) { const f = rand() < 0.5 ? 2 : 6; for (const k in x.econ.rentIdx) x.econ.rentIdx[k] *= f; if (x.econ.effRentIdx) for (const k in x.econ.effRentIdx) x.econ.effRentIdx[k] *= f; if (rand() < 0.5) for (const k in x.econ.capRate) x.econ.capRate[k] = 3.5; }
  },
  // the feasibility read due (its January, or never run), on markets that pencil or not, with credit shut on some
  refreshDevelopmentFeasibility: (x) => {
    delete x.econ.sitePencil;
    if (rand() < 0.3) delete x.econ.siteHurdle;
    if (rand() < 0.3) { for (const k in x.econ.rentIdx) x.econ.rentIdx[k] *= 2.5; if (x.econ.effRentIdx) for (const k in x.econ.effRentIdx) x.econ.effRentIdx[k] *= 2.5; }
    else if (rand() < 0.2) x.econ.creditIdx = 0.1;
  },
  // firms with deeds in districts, cursors part-way round, a firm with none
  canvassAll: (x) => {
    const keys = Object.keys(parcels);
    for (const r of x.rivals) {
      if (rand() < 0.5) r.bbls = [...r.bbls, ...keys.filter(() => rand() < 0.01)];
      if (rand() < 0.4) { r.canvass = {}; for (const b of keys.slice(0, 40)) r.canvass[parcels[b].district ?? ""] = Math.floor(rand() * 30); }
    }
  },
  // rents three times today's on most copies: dirt dear enough that a scheme assembles its vacant neighbours (plottage)
  devSchemeAll: (x) => {
    if (rand() < 0.7) { const e = x.econ; for (const k in e.rentIdx) e.rentIdx[k] *= 3; if (e.effRentIdx) for (const k in e.effRentIdx) e.effRentIdx[k] *= 3; }
  },
  // the contractors' books: bonding on or off, firms rich and broke, a workforce large and small, no book at all
  strikeExpectedTenders: (x) => {
    const B = x.econ.gcs;
    if (!B || rand() < 0.1) { delete x.econ.gcs; return; }
    if (rand() < 0.5) B.funded = true;
    for (const f of B.firms) { if (rand() < 0.4) f.cash = rand() < 0.5 ? 1e5 * rand() : 5e7 * rand(); if (rand() < 0.1) f.failedM = x.month - 1; }
    if (rand() < 0.5) x.econ.crewWorkforce = 2 + 60 * rand();
  },
  // talks and contracts on lots listed and withdrawn, agreed with a deposit or not, off the market
  reconcileContracts: (x) => {
    const listed = x.listings.map((l) => l.bbl), keys = Object.keys(parcels);
    x.talks = {};
    for (let i = 0; i < 8; i++) {
      const bbl = i < 3 && listed[i] ? listed[i] : keys[Math.floor(rand() * keys.length)];
      x.talks[bbl] = { bbl, sellerKind: "local", sellerName: "the owner", yourPrice: 1e6, theirPrice: 1.2e6, round: 1, maxRounds: 4, openedM: x.month - 2, note: "",
        ...(rand() < 0.5 ? { agreed: true, deposit: Math.round(5e4 * rand()) } : {}), ...(rand() < 0.2 ? { offMarket: true } : {}) };
    }
    if (rand() < 0.15) delete x.talks;
  },
  // stalled frames: some never listed, some listed two years ago and more (relisted), some listed this year (left);
  // some already on the tape or the player's; sponsors alive or not, stressed or not
  orphanToTape: (x) => {
    const m = x.month;
    for (const j of x.cityJobs ?? []) {
      if (rand() < 0.6) j.orphaned = true;
      const u = rand();
      if (u < 0.4) delete j.listedM; else if (u < 0.8) j.listedM = m - 24 - Math.floor(rand() * 30); else j.listedM = m - 3;
      j.cost = (j.cost ?? 5e6) * (0.5 + rand());
      j.spent = (j.cost ?? 0) * rand();
      if (rand() < 0.3) j.gcBid = 0.07;
      if (rand() < 0.15) x.listings.push({ bbl: j.bbl, ask: 1e6, listedM: m, expiresM: m + 6 });
    }
    for (const r of x.rivals ?? []) if (rand() < 0.2) r.stressMs = 3;
  },
  // reviews due (never reviewed, a year ago, the land market's scheme changed), deeds just bought, rents up on most
  // copies (schemes that pay), firms rich and broke, some under stress, some deeds old one-floor buildings
  // teams on file or not (some firms never sized), a January or not, firms rich and broke, some retired
  tickDevTeams: (x) => {
    if (rand() < 0.4) x.month = x.month - (x.month % 12) + 12;
    for (const r of x.rivals ?? []) {
      if (rand() < 0.4) delete r.devTeam;
      const c = rand(); if (c < 0.3) r.cash = 2e8 * rand(); else if (c < 0.45) r.cash = 1e4;
      if (rand() < 0.05) r.retiredM = x.month - 1;
    }
  },
  // jobs falling due (the firms', with construction debt to roll or none, with prelets, with no programme on file),
  // orphaned frames, and an old register's merchant builder whose scheme opens above or under its loan
  tickDeliveries: (x) => {
    const jobs = x.cityJobs ?? [];
    for (const j of jobs) {
      if (rand() < 0.6) j.deliverM = x.month - (rand() < 0.8 ? 0 : 1);
      if (rand() < 0.5) j.debt = Math.round((j.cost ?? 5e6) * 0.5 * rand());
      if (rand() < 0.2) delete j.mix;
      if (rand() < 0.1) j.orphaned = true;
    }
    if (jobs.length && rand() < 0.5) {
      const prof = { bar: 1, minDemand: 0, spec: 0.5, maxFloors: 200, ltc: 0.65, uses: ["office", "retail", "multifamily", "industrial"], outlook: 1, momentum: 0, maxShare: 1 };
      x.builders = [{ id: "b0", name: "Register Builders", founder: "Ana Register", bornM: 0, prof, capital: rand() < 0.3 ? 2e5 : 4e6, committed: 0, starts: 1, delivered: 0, sfDelivered: 0, underwater: 0, handedBack: rand() < 0.3 ? 1 : 0, profit: 0 }];
      const j = jobs[Math.floor(rand() * jobs.length)];
      delete j.firmId; delete j.orphaned; j.builderId = "b0"; j.coInvest = 1e6; j.deliverM = x.month;
      const basis = 8e6 * (0.5 + rand()), loan = basis * 0.65 * (0.5 + rand());
      j.merchant = { basis, loan, ...(rand() < 0.8 ? { lender: (x.lenders ?? [])[0]?.name ?? "First Commercial" } : {}), noi: basis * 0.07 * (0.6 + 0.8 * rand()), yld: 6, leaseUp: basis * 0.05, rent0: 30, cap0: 6, mix: j.mix ?? { [j.use === "mixed" ? "office" : j.use]: 1 } };
    }
  },
  // listings withdrawn last month at asks low and high (land and standing), openings on file, a January or not, seats
  // on the street or none, first-time money plentiful or spent; builder firms with a year of looks and nothing on
  // their books; an old save's register on some copies
  tickBuildersAll: (x) => {
    const keys = Object.keys(parcels).filter((b) => !x.holdings[b] && !(x.cityJobs ?? []).some((j) => j.bbl === b) && !x.rivals.some((r) => r.bbls.includes(b)));
    x.withdrawn ??= {};
    for (let i = 0; i < 12; i++) { const b = keys[Math.floor(rand() * keys.length)]; x.withdrawn[b] = { m: x.month - (rand() < 0.8 ? 1 : 3), ask: Math.round((parcels[b].lotArea || 5000) * (5 + 120 * rand())) }; }
    x.builderOpenings ??= [];
    for (let i = 0; i < 5; i++) { const b = keys[Math.floor(rand() * keys.length)]; const basis = 2e6 + 3e7 * rand(); x.builderOpenings.push({ bbl: b, basis: Math.round(basis), ltc: 0.6, m: x.month - 1, ...(rand() < 0.5 ? { land: Math.round(basis * 0.15 * rand()) } : {}) }); }
    if (rand() < 0.5) x.month = x.month - (x.month % 12) + 12;
    if (rand() < 0.5) x.firmLive0 = 40;
    const P = x.investorPool;
    if (P && rand() < 0.5) for (const k in P.cap) P.cap[k] *= 20;
    if (rand() < 0.2) x.firstCloseYr = { y: Math.floor(x.month / 12), amt: 1e12 };
    for (const r of x.rivals ?? []) {
      if (!r.builderProf || rand() < 0.4) continue;
      r.devLooks = 12 * (r.devTeam?.L ?? 3) + (rand() < 0.2 ? -1 : 5);
      if (rand() < 0.7) { delete r.lastPencilM; r.pencils = []; }
      if (rand() < 0.6 && !(x.cityJobs ?? []).some((j) => j.firmId === r.id) && !(x.cityPlans ?? []).some((p) => p.firmId === r.id)) { r.bbls = []; r.debt = 0; delete r.lineBal; }
    }
    // an old save's register: two builders (one on its own money), a job of one's in flight, a plan of each on file
    if (rand() < 0.2) {
      x.builderFirms = false;
      const prof = (ltc) => ({ bar: 1, minDemand: 0, spec: 0.5, maxFloors: 200, ltc, uses: ["office", "retail", "multifamily", "industrial"], outlook: 1, momentum: 0, maxShare: 1 });
      x.builders = [0, 1].map((i) => ({ id: `b${i}`, name: `Register ${i} Builders`, founder: `Ana Register${i}`, bornM: 0, prof: prof(i ? 0.3 : 0.65), capital: 4e6 * (1 + i), committed: 0,
        starts: 1, delivered: 0, sfDelivered: 0, underwater: 0, handedBack: 0, profit: 0 }));
      const j = (x.cityJobs ?? [])[0];
      if (j && rand() < 0.7) { j.builderId = "b0"; delete j.firmId; j.coInvest = 1.5e6; }
      x.cityPlans ??= [];
      for (const i of [0, 1, 2]) { const b = keys[Math.floor(rand() * keys.length)]; x.cityPlans.push({ bbl: b, use: "office", floors: 4, plate: 0.6, spec: 0.5, ltc: 0.6, decidedM: x.month - 3, breakM: x.month + 10, ...(i < 2 ? { builderId: `b${i}` } : {}), lead: "office", sf: 20000 }); }
    }
  },
  // plans due on vacant lots and standing buildings (some assembled, some under a land contract with a deposit,
  // a few not yet due), firms rich and broke, some folded; rents up on most copies (schemes that start)
  breakCommittedPlans: (x) => {
    if (rand() < 0.75) { const e = x.econ; const f = 1.5 + 1.5 * rand(); for (const k in e.rentIdx) e.rentIdx[k] *= f; if (e.effRentIdx) for (const k in e.effRentIdx) e.effRentIdx[k] *= f; }
    const keys = Object.keys(parcels).filter((b) => !x.holdings[b] && !(x.cityJobs ?? []).some((j) => j.bbl === b) && !x.rivals.some((r) => r.bbls.includes(b)) && !x.developments[b]);
    const land = keys.filter((b) => parcels[b].class === "land" && parcels[b].lotArea > 2000), built = keys.filter((b) => parcels[b].class !== "land" && parcels[b].bldgArea > 0 && parcels[b].lotArea > 3000);
    const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined && r.retiredM === undefined);
    for (const r of firms) { const c = rand(); if (c < 0.5) r.cash = 3e8 * rand(); else if (c < 0.6) r.cash = 1e4; }
    if (!firms.length) return;
    x.cityPlans ??= [];
    // an assembled scheme (the firm's own devScheme's kids), on some copies
    if (rand() < 0.6) {
      const f = firms[Math.floor(rand() * firms.length)], at = Math.floor(rand() * land.length);
      for (let i = 0; i < Math.min(land.length, 200); i++) {
        const bbl = land[(at + i) % land.length];
        const ds = E.devScheme(x, f, E.resolveRec(parcels, x, bbl), { parcels, adjacency });
        if (!ds?.kids?.length) continue;
        x.cityPlans.push({ bbl, use: ds.use, floors: ds.floors, plate: E.cityCoverage(ds.use), spec: 0.5, ltc: 0.55, decidedM: x.month - 19, breakM: x.month, firmId: f.id,
          assemble: ds.kids.map((k) => k.bbl), lead: ds.use === "mixed" ? "office" : ds.use, sf: 30000 });
        f.cash = Math.max(f.cash, 5e7);
        break;
      }
    }
    for (let i = 0; i < 8; i++) {
      const redev = rand() < 0.35, pool = redev ? built : land;
      if (!pool.length) continue;
      const bbl = pool[Math.floor(rand() * pool.length)], f = firms[Math.floor(rand() * firms.length)];
      if (x.cityPlans.some((p) => p.bbl === bbl || p.assemble?.includes(bbl))) continue;
      // an old one-storey building, worth more cleared (on most redevelopment copies)
      if (redev && rand() < 0.8) x.built[bbl] = { class: parcels[bbl].class, bldgArea: 1500, floors: 1, yearBuilt: 1950 };
      // the firm's own scheme on the cleared lot, as it would have decided it
      const ds = E.devScheme(x, f, { ...E.resolveRec(parcels, x, bbl), class: "land", bldgArea: 0 }, redev ? undefined : { parcels, adjacency });
      const use = ds?.use ?? "multifamily", floors = ds?.floors ?? 4;
      const plan = { bbl, use, floors, plate: E.cityCoverage(use), spec: [0.5, 0.5, 0.75, 0.15][Math.floor(rand() * 4)], ltc: 0.55, decidedM: x.month - 19,
        breakM: rand() < 0.85 ? x.month - Math.floor(2 * rand()) : x.month + 3, firmId: f.id, lead: use === "mixed" ? "office" : use, sf: 30000 };
      if (redev) plan.redev = true;
      if (ds?.kids?.length && rand() < 0.8) plan.assemble = ds.kids.map((k) => k.bbl);
      else if (rand() < 0.7) { (x.streetDeedHolder ??= {})[bbl] ??= `h${i}`; const px = Math.max(1e5, (ds?.start ?? 1e6) * (0.2 + 0.7 * rand())); plan.contract = { price: Math.round(px), deposit: rand() < 0.8 ? Math.round(px * 0.015) : 0, holder: x.streetDeedHolder[bbl], limit: Math.round(px * (1 + rand())) }; }
      x.cityPlans.push(plan);
    }
    if (rand() < 0.1) firms[0].failedM = x.month - 1;
  },
  // rents up on most copies (schemes that pay), firms rich and broke, teams on file or not, some stressed, a
  // founder's site; a rival's proposal this month under contract on a lot (a contest), and holders on record
  firmDevReviews: (x) => {
    if (rand() < 0.5) { const e = x.econ; const f = 1.2 + rand(); for (const k in e.rentIdx) e.rentIdx[k] *= f; if (e.effRentIdx) for (const k in e.effRentIdx) e.effRentIdx[k] *= f; }
    // old one-storey buildings, worth more cleared, on some copies
    if (rand() < 0.4) for (const [b, r] of Object.entries(parcels)) if (r.class !== "land" && r.bldgArea > 0 && r.lotArea > 3000 && !x.holdings[b]) x.built[b] = { class: r.class, bldgArea: 1500, floors: 1, yearBuilt: 1950 };
    const keys = Object.keys(parcels);
    for (const r of x.rivals ?? []) {
      const c = rand(); if (c < 0.4) r.cash = 3e8 * rand(); else if (c < 0.5) r.cash = 2e4;
      if (rand() < 0.3) delete r.devTeam;
      if (rand() < 0.1) r.stressMs = 2;
    }
    // a founder's site that assembles its vacant neighbours (devScheme's kids), on some copies
    const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined && r.retiredM === undefined && !r.stressMs);
    if (firms.length && rand() < 0.6) {
      const f = firms[Math.floor(rand() * firms.length)], land = keys.filter((b) => parcels[b].class === "land" && !x.holdings[b]), at = Math.floor(rand() * land.length);
      for (let i = 0; i < Math.min(land.length, 200); i++) {
        const b = land[(at + i) % land.length];
        const ds = E.devScheme(x, f, E.resolveRec(parcels, x, b), { parcels, adjacency });
        if (ds?.kids?.length) { f.foundingSite = b; f.bornM = x.month - 2; f.cash = Math.max(f.cash, 5e7); break; }
      }
    }
    if (firms.length && rand() < 0.6) {
      x.cityPlans ??= [];
      for (let i = 0; i < 4; i++) {
        const bbl = keys[Math.floor(rand() * keys.length)], f = firms[Math.floor(rand() * firms.length)];
        if (x.cityPlans.some((p) => p.bbl === bbl)) continue;
        (x.streetDeedHolder ??= {})[bbl] ??= `h${i}`;
        x.cityPlans.push({ bbl, use: "multifamily", floors: 5, plate: 0.7, spec: 0.5, ltc: 0.6, decidedM: x.month, breakM: x.month + 19, firmId: f.id,
          contract: { price: 4e5, deposit: rand() < 0.7 ? 6000 : 0, holder: x.streetDeedHolder[bbl], limit: rand() < 0.5 ? 5e5 : 5e7 }, lead: "multifamily", sf: 20000 });
      }
    }
  },
  reviewOwnSitesAll: (x) => {
    const m = x.month;
    for (const r of x.rivals ?? []) {
      for (const b of r.bbls) {
        const u = rand();
        if (u < 0.3) { if (r.lastReviewM) delete r.lastReviewM[b]; } else if (u < 0.7) (r.lastReviewM ??= {})[b] = m - 12 - Math.floor(rand() * 12);
        if (rand() < 0.3) (r.siteScheme ??= {})[b] = "office|3|";
        if (rand() < 0.2) (r.heldSince ??= {})[b] = m - 2;
        if (rand() < 0.2 && parcels[b]?.class !== "land" && !x.holdings[b]) x.built[b] = { class: parcels[b]?.class ?? "office", bldgArea: 1500, floors: 1, yearBuilt: 1950 };
      }
      const c = rand(); if (c < 0.4) r.cash = 2e8 * (0.5 + rand()); else if (c < 0.55) r.cash = 1e5;
      if (rand() < 0.1) r.stressMs = 3;
    }
    if (rand() < 0.6) { const e = x.econ; for (const k in e.rentIdx) e.rentIdx[k] *= 2.5; if (e.effRentIdx) for (const k in e.effRentIdx) e.effRentIdx[k] *= 2.5; }
  },
  // standing buildings worth replacing: old one-floor buildings on their lots, on most copies at three times the rent
  ownerRedevAll: (x) => {
    if (rand() < 0.7) for (const [b, r] of Object.entries(parcels)) if (r.class !== "land" && r.bldgArea > 0 && r.lotArea > 3000 && !x.holdings[b]) x.built[b] = { class: r.class, bldgArea: 1500, floors: 1, yearBuilt: 1950 };
    if (rand() < 0.6) { const e = x.econ; for (const k in e.rentIdx) e.rentIdx[k] *= 3; if (e.effRentIdx) for (const k in e.effRentIdx) e.effRentIdx[k] *= 3; }
  },
  // stalled frames on the receiver's list six months and more (some a year): asks low and high, some lapsed;
  // builders with deep pockets or none; a frame on a deed somebody holds
  rescueOrphan: (x) => {
    const m = x.month;
    for (const j of x.cityJobs ?? []) {
      if (rand() < 0.7) j.orphaned = true;
      j.listedM = m - (rand() < 0.5 ? 6 + Math.floor(rand() * 5) : 12 + Math.floor(rand() * 20));
      j.cost = (j.cost ?? 5e6) * (0.5 + rand());
      j.spent = (j.cost ?? 0) * rand() * 0.8;
      if (rand() < 0.6) x.listings.push({ bbl: j.bbl, ask: Math.round([2e5, 2e6, 2e7][Math.floor(rand() * 3)] * (0.5 + rand())), listedM: j.listedM, expiresM: m + 6, distress: true,
        ...(rand() < 0.2 ? { receiverFor: "Harbor Trust" } : {}) });
    }
    for (const r of x.rivals ?? []) { const u = rand(); if (u < 0.4) r.cash = 1e8 * (0.5 + rand()); else if (u < 0.6) r.cash = 1e5; }
  },
  // standing orders on most deeds, parts worn past due (some just new), the purse short or long, a partner's or the
  // fund's deed, a job already running
  tickAutoReplace: (x) => {
    prepDeeds(x);
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.8) h.autoReplace = true;
      if (rand() < 0.7) h.parts = { roof: 0.2 + rand() * 0.8, facade: 0.2 + rand() * 0.8, mech: 0.2 + rand() * 0.8, lobby: rand() < 0.3 ? 0.99 : 0.2 + rand() * 0.8 };
      else if (rand() < 0.5) delete h.parts;
      if (rand() < 0.1) h.program = { id: "roof", untilM: x.month + 2 };
      if (rand() < 0.1) h.fundShare = 0.4;
      if (rand() < 0.1) h.jv = { partner: "Ardent Capital", share: 0.5, sinceM: x.month - 12, price: 1e6 };
    }
    const u = rand();
    if (u < 0.3) x.cash = 2e4; else if (u < 0.6) x.cash = 5e7;
  },
  // guts finishing on the player's deeds (some next month), built part by part or to one spec, some already top spec
  finishRenovations: (x) => {
    prepDeeds(x);
    const G = [0.15, 0.5, 0.75, 0.95];
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.7) h.renovatingUntilM = x.month - (rand() < 0.8 ? 0 : -1);
      const u = rand();
      if (u < 0.4) (x.gradesOf ??= {})[h.bbl] = { bones: G[Math.floor(rand() * 4)], roof: G[Math.floor(rand() * 4)], facade: 0.5, mech: G[Math.floor(rand() * 4)], lobby: 0.95 };
      else if (u < 0.6) (x.specOf ??= {})[h.bbl] = G[Math.floor(rand() * 4)];
    }
  },
  // the trades: an order book owed, crews lost, a first month with no memory
  tickCrews: (x) => {
    const e = x.econ;
    if (rand() < 0.6) e.startOwed = { office: 4e5 * rand(), retail: 1e5 * rand(), multifamily: 6e5 * rand() - 1e5, industrial: 0 };
    if (rand() < 0.3) { delete e.crewUtil; delete e.buildDemand; delete e.buildNorm; }
    if (rand() < 0.2) delete e.crewIdx;
    if (e.gcs && rand() < 0.5) e.gcs.crewLoss = rand() < 0.2 ? 1.2 : 0.2 * rand();
  },
  // the valves open: landlords capitulated for years, sheds' trades gone, a glut past the churn, some saves with no off-map count
  tickCityExits: (x) => {
    const e = x.econ;
    e.pkgDeepM = {};
    for (const k of ["office", "retail", "multifamily", "industrial"]) {
      if (rand() < 0.7) e.pkgDeepM[k] = 20 + 20 * rand();
      if (rand() < 0.6) e.occupied[k] = (e.stock[k] ?? 0) * (0.3 + 0.5 * rand());
    }
    if (rand() < 0.6) e.industComp = 0.6 + 0.4 * rand();
    if (rand() < 0.3) { e.structTight = { ...(e.structTight ?? {}), office: 0.2 }; e.cityVac.office = 0.01; }
    if (rand() < 0.5) delete e.offMapSf;
    // ...and on half, buildings worth more cleared: old one-floor stores on their lots, at three times the rent
    if (rand() < 0.5) {
      for (const [b, r] of Object.entries(parcels)) if (r.class !== "land" && r.bldgArea > 0 && r.lotArea > 3000 && !x.holdings[b]) x.built[b] = { class: r.class, bldgArea: 1500, floors: 1, yearBuilt: 1950 };
      for (const k in e.rentIdx) e.rentIdx[k] *= 3;
      if (e.effRentIdx) for (const k in e.effRentIdx) e.effRentIdx[k] *= 3;
    }
  },
  // the land queue with a year of history and more (some with no belief yet, no market level, a short record)
  refreshLandQueue: (x) => {
    const h = x.econ.history ?? [];
    while (h.length && h.length < 14) h.push({ ...h[h.length - 1], q: (h[h.length - 1].q ?? 0) + 1 });
    for (const p of h) if (rand() < 0.5) { p.abs = { office: 2e4 * rand(), retail: 5e3 * rand(), multifamily: 1e4, industrial: -3e3 }; p.comp = { office: 1e4, multifamily: 2e4 * rand() }; }
    if (rand() < 0.3) delete x.econ.landBelief;
    if (rand() < 0.2) delete x.econ.landMkt;
    if (rand() < 0.2) x.econ.history = h.slice(0, 5);
  },
  // pre-lease letters on the player's frames: some the frame can take, some too big, one on a job that is gone
  commitPreleaseAll: (x) => {
    PREP.tickConstructionLeasing(x);
    E.tickConstructionLeasing(x, parcels);
    // a letter priced on a jittered market can carry a NaN, which JSON writes as null (a PREP never writes null)
    x.lois = x.lois.filter((l) => Object.values(l).every((v) => typeof v !== "number" || Number.isFinite(v)));
    for (const d of Object.values(x.developments ?? {})) if (d.signed) d.signed = d.signed.filter((g) => !g.loi || Object.values(g.loi).every((v) => typeof v !== "number" || Number.isFinite(v)));
    const devs = Object.values(x.developments ?? {});
    for (const d of devs) for (const sf of [5000, 3e6]) x.lois.push({ id: 90000 + sf, bbl: d.bbl, kind: "prelease", use: "office", name: "Q", sector: "finance", credit: 1, sf, rentPsf: 40, termM: 60, tiPsf: 10, freeM: 2, net: false, expiresM: x.month + 2 });
    x.lois.push({ id: 91, bbl: "gone", kind: "prelease", name: "G", sector: "finance", credit: 1, sf: 100, rentPsf: 40, termM: 60, tiPsf: 10, freeM: 2, net: false, expiresM: x.month + 2 });
  },
  // the player's jobs delivering: due this month, with a build-to-suit or anchors, as a product, pre-lets on letters
  // (signed, and some the building cannot take), a takeout fixed or capped, mezz carried, a lease-up reserve (some in a
  // fund), contingency left, a conversion, an abatement, the firm's ops policy and auto-lease defaults, a record kept
  tickDevelopments: (x) => {
    PREP.tickDevelopmentsUndelivered(x);
    for (const d of Object.values(x.developments ?? {})) {
      if (!x.holdings[d.bbl] || rand() < 0.2) continue;
      d.deliverM = x.month;
      const h = x.holdings[d.bbl];
      const anchor = (name, use, sf) => ({ name, sector: "finance", credit: 2, use, sf, rentPsf: 41.5, termM: 180, tiPsf: 30, recovery: "nnn", signedM: x.month - 9, ...(rand() < 0.5 ? { bumpPct: 2 } : {}) });
      if (rand() < 0.2) d.bts = anchor("Acme Corp", "office", 20000);
      if (rand() < 0.2) d.anchors = [anchor("Big Grocer", "retail", 30000), anchor("Pharmacy", "retail", 9000)];
      if (rand() < 0.2) { d.product = ["strip", "neighborhood", "flex", "bulk"][Math.floor(rand() * 4)]; if (rand() < 0.5) d.draw = 1.234567; }
      if (rand() < 0.3) d.takeout = rand() < 0.5 ? { kind: "fixed", ratePct: 6.25 } : { kind: "cap", strike: 3.5, expiresM: x.month + (rand() < 0.7 ? 12 : -1) };
      if (rand() < 0.2) h.mezz = { ...(h.loan ?? {}), product: "mezz", principal: 2e6, balance: 2e6, ratePct: 11, spread: 6, ioUntilM: 0, amortYears: 0, maturityM: x.month + 24, monthlyPmt: 0, minDSCR: 1, maxLTV: 0.9, sweep: false, cleanQs: 0, originM: 0 };
      if (rand() < 0.4) d.leaseUpReserve = 1.5e6 * (rand() < 0.5 ? 1 : 30);
      if (rand() < 0.2) h.fundOwned = true;
      if (rand() < 0.4) d.contingencyUsed = 0;
      if (rand() < 0.2) d.taxAbate = { pct: 0.7, years: 15 };
      if (rand() < 0.2) { d.mode = "reuse"; }
      if (rand() < 0.3) x.opsPolicy = { service: 1, plan: 2, ...(rand() < 0.5 ? { stance: -1 } : {}) };
      if (rand() < 0.3) x.minLeaseDefault = 2500;
      if (rand() < 0.3) x.autoLeaseNew = rand() < 0.5;
      if (rand() < 0.3) d.said = { startM: d.startM, cost: d.costTotal, months: d.deliverM - d.startM };
      if (rand() < 0.2) h.broker = true;
      if (rand() < 0.5) {
        const base = E.resolveRec(parcels, x, d.bbl);
        if (base) {
          // priced on the building as it will stand (leasing.ts asBuiltView), in the uses the job has, as the game
          // writes a pre-lease letter (preleaseLetter). This runs on the jittered economy, before REAL puts its inputs
          // back: a rent index jittered below zero prices a letter at NaN, which no engine writes, so it is not kept
          const { rec, h: hb } = E.asBuiltView(base, d, h);
          const has = d.mix ?? { [d.use]: 1 };
          d.signed = [];
          for (const [use, sf] of [["office", 8000], ["retail", 4000], ["office", 9e6]]) {
            if (!((has[use] ?? 0) > 0)) continue;
            const loi = E.writePreleaseLetter(x, rec, hb, d.bbl, use, sf, x.month, 24);
            if (Number.isFinite(loi.rentPsf) && Number.isFinite(loi.resNE)) d.signed.push({ sf, use, discount: 1, name: loi.name, loi });
          }
        }
      } else {
        // an older save's pre-lets: a size and a discount, no letter (leasing.ts genAnchorTenant), some too big, some too small, some of a use not there
        d.signed = [["office", 8000, 0.95], ["retail", 3000, 1], ["industrial", 12000, 0.9], ["office", 9e6, 1], ["retail", 200, 1]]
          .filter(() => rand() < 0.6).map(([use, sf, discount]) => ({ sf, use, discount, name: "Old Save Tenant" }));
      }
    }
  },
  // the player's jobs off their path: a seized lender (some refinanced, some short), equity spent and the loan drawn (a
  // capital call), the reserve run dry, cost-plus with the cost index moving, a deal's development fee, a site sold or gone
  // (a conversion's old space back), a job not yet queued, the site's risk through a rigged stream
  tickDevelopmentsUndelivered: (x) => {
    const devs = Object.values(x.developments ?? {});
    for (const d of devs) {
      if (rand() < 0.3) { d.repudiatedM = x.month - 6 * Math.floor(rand() * 2); d.replaceM = x.month - (rand() < 0.7 ? 1 : -2); if (rand() < 0.3) x.cash = -1e7; }
      if (rand() < 0.35) { d.equitySpent = d.equityBudget; d.drawn = d.commitment; d.equityPrefunded = 0; delete d.buildSpent; }
      if (rand() < 0.3) { d.reserveUsed = d.interestReserve; d.loanBalance = Math.max(d.loanBalance, 1e6); }
      if (rand() < 0.3) { d.contract = "costplus"; x.econ.costIdx *= 1.01; }
      if (rand() < 0.1 && !(d.equityPrefunded === 0)) d.equityPrefunded = 5e5;
      if (rand() < 0.3) delete d.piped;
      if (rand() < 0.7) delete d.buildSpent;
      if (rand() < 0.3) d.setbackLog = [];
      if (rand() < 0.3) (x.syndications ??= {})[d.bbl] = { bbl: d.bbl, investor: "x", formedM: x.month - 3, lpShare: 0.8, lpCommit: 3e6, lpCalled: 1e6, lpDist: 0, gpIn: 2e5, gpDist: 0,
        hurdles: [0.08], promotes: [0.2], lpBal: [1e6], gpBal: 2e5, lpCap: 3e6, gpCap: 1e6, pending: 0, tagged: 0, settled: 0, lpFlows: [], devFee: 0.04 };
      if (rand() < 0.15) { delete x.holdings[d.bbl]; if (rand() < 0.5) { d.mode = "reuse"; d.reuseFrom = { office: 0.6, retail: 0.4 }; d.reuseOldSf = 40000; } }
    }
    if (rand() < 0.6) {
      // a change order even under a GMP, a delay, a failed sub
      const [lo, hi] = [[0, 0.009], [0, 0.009], [0.028, 0.055], [0.055, 0.062]][Math.floor(rand() * 4)];
      x.streams ??= {};
      for (let a = 1 + Math.floor(rand() * 1e6); ; a++) { const v = E.mulberry32Step(a).value; if (v >= lo && v < hi) { x.streams.dev = a; break; } }
    }
  },
  // books opened afresh (tenantFin) for some tenants, and a street with no rolls of its own for the cohorts
  tenantBooks: (x) => { let i = 0; for (const r of Object.values(x.econ.streetRolls ?? {})) for (const t of r.t) if (i++ % 5 === 0) { delete t.fin; if (rand() < 0.5) t.use = "industrial"; } },
  tickStreetTenants: (x) => { if (rand() < 0.5) delete x.econ.streetCohorts; },
  // the contractors' month: jobs out to tender, a contractor out of capital, a booked-up town short a builder, a new book
  tickContractors: (x) => {
    const B = x.econ.gcs;
    if (rand() < 0.15) { delete x.econ.gcs; return; }
    for (const d of Object.values(x.developments ?? {})) if (rand() < 0.5) { delete d.gc; delete d.gcBid; if (rand() < 0.5) d.gc = 1 + Math.floor(rand() * 6); }
    for (const j of x.cityJobs ?? []) if (rand() < 0.3) { delete j.gc; if (rand() < 0.3) j.gc = 1 + Math.floor(rand() * 6); }
    if (!B) return;
    if (rand() < 0.2) delete B.funded;
    if (rand() < 0.3) for (const f of B.firms) if (rand() < 0.3) f.cash = -Math.abs(f.cash) - 1;
    if (rand() < 0.3) { x.econ.crewWorkforce = 0.5; B.lastEntryM = x.month - 12; }
    if (rand() < 0.3) B.signed = [{ who: "firm", gc: B.firms[0]?.name ?? "x", markup: 0.1, sf: 30000, w: 1.2 }];
  },
  // the street's money off its path: firms broke and flush, builders (left out), a firm failed, an empty street
  // every rung reachable: deeds and exits (forced, at a gain, at a 20% IRR), leases signed since purchase, jobs
  // delivered, a fund returned (failed, in kind), funds raised, a year at the top, the book's size, years in town,
  // rungs already passed, a sandbox
  // the opening mark and December's: no marks yet, a year already marked, a long record, the firm's standing with
  // its lenders, its exits and its fund in each state, rivals gone, a named firm
  // the book in every shape (prepMark), in a December and not, a ground lease, buildings and lots, this year's sheet
  // already kept, a long history
  // empty floors against thin money: a month that tells and one that does not, cash overdrawn and flush, the line drawn,
  // tenants gone from some deeds, a job in the ground on one, the game over
  // the street off its path: rates over and under the buildings' return, trades this year and older, the city's jobs,
  // a record of dry powder (none, thin, flush), builders among the firms; the network with live deals and a fund
  entryPitchAll: (x) => {
    const e = x.econ, m = x.month;
    if (rand() < 0.4) e.indexRate = [1, 4, 9, 14][Math.floor(rand() * 4)];
    if (rand() < 0.2) for (const k of ["office", "retail", "multifamily", "industrial"]) e.capRate[k] = 3 + rand() * 6;
    const keys = Object.keys(parcels);
    x.lastTradeM = {};
    for (let i = 0; i < Math.floor(rand() * 40); i++) x.lastTradeM[keys[i * 13]] = m - Math.floor(rand() * 20);
    for (const j of x.cityJobs ?? []) if (rand() < 0.5) j.startM = m - Math.floor(rand() * 20);
    const u = rand();
    if (u < 0.3) delete x.dryHist; else if (u < 0.6) x.dryHist = [0.3, 0.2, 0.05]; else x.dryHist = [0.1, 0.2, 0.6];
    for (const r of x.rivals ?? []) if (rand() < 0.2) r.builderProf ??= { bar: 0.1, minDemand: 40, spec: 0.5, maxFloors: 10, ltc: 0.6, uses: ["office"], outlook: 0, momentum: 0, maxShare: 0.3 };
    if (rand() < 0.5) prepSyndicates(x);
    if (rand() < 0.4) { prepFund(x); if (rand() < 0.5) x.fund.ffCommit = 2e6; }
  },
  // a raise on the road: young and due, the street open and shut, a live fund in the way or settled, a record of
  // funds (a big last one), cash for the co-invest and not, every band (and its reach on the street), the network
  // with room and none, the year's pool struck and not
  // raises open on the firm's lots: on a job already in the ground and a lot sold (dropped), filed and not, mixed and
  // single-use, every band and its reach, the network and the pools, sources that lost money with the sponsor and made it,
  // an appeal, commitments already in; deadlines still open and passed (each short of half its target)
  tickRaises: (x) => {
    const m = x.month, keys = Object.keys(parcels);
    PREP.tickFundRaise(x);
    delete x.fundRaise;
    x.raises = {};
    const held = Object.keys(x.holdings ?? {});
    for (const b of [...held, keys[3]]) {
      const r = { bbl: b, target: [2e6, 2e7, 1e12][Math.floor(rand() * 3)], openedM: m - 5, deadlineM: m + (rand() < 0.5 ? 3 : -1), committed: {}, legal: 5e4,
        job: { use: ["office", "retail", "multifamily", "mixed"][Math.floor(rand() * 4)], floors: 6, coverage: 0.6, contract: "gmp", spec: 0.5 } };
      r.target = 1e12;   // (until startDevelopment is ported: no raise reaches half its target)
      if (rand() < 0.3) r.committed = { ff: 1e5, local: 2e5 };
      if (rand() < 0.3) r.appeal = rand() * 1.25;
      if (rand() < 0.3) r.filed = { office: 1e4 };
      x.raises[b] = r;
    }
    if (rand() < 0.6) x.synClosed = [0, 1, 2].map((i) => ({ bbl: keys[50 + i], address: "x", investor: "x", formedM: m - 60, closedM: m - [10, 50, 200][i], lpIn: 1e6,
      lpOut: 1e6 * [1.3, rand() < 0.5 ? 0.8 : 1.8, 2][i], lpIrr: 0.1, gpIn: 1e5, gpOut: 1e5, sources: { local: 1e5, family: 1e5 }, ...(rand() < 0.2 ? { misconduct: true } : {}) }));
    if (rand() < 0.15) delete x.raises;
  },
  tickFundRaise: (x) => {
    const m = x.month;
    PREP.entryPitchAll(x);
    if (rand() < 0.15) { delete x.fundRaise; return; }
    x.fundRaise = { m: m - [3, 14, 20][Math.floor(rand() * 3)], target: [2e7, 6e7, 3e8][Math.floor(rand() * 3)] };
    if (x.fund && rand() < 0.6) x.fund.settled = true;
    if (rand() < 0.4) x.fundHistory = [{ raisedM: m - 150, closedM: m - 20, size: [5e6, 5e7, 2e9][Math.floor(rand() * 3)], called: 4e7, distributed: 5e7, gpCommit: 1e6 }];
    if (rand() < 0.3) x.fundsRaised = 1 + Math.floor(rand() * 3);
    const c = rand();
    if (c < 0.2) x.cash = 1e5; else if (c < 0.7) x.cash = 5e6 + rand() * 5e7;
    const bands = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
    if (rand() < 0.8) x.reputation = { band: bands[Math.floor(rand() * 7)], score: 0, rank: 1, of: 20, m: m - 3, ...(rand() < 0.5 ? { sizeRank: 1 + Math.floor(rand() * 20) } : {}) };
    if (rand() < 0.3) x.ffNetwork = { cap: rand() < 0.3 ? 0 : 2e7 };
    if (rand() < 0.3) delete x.investorPool;
    // a large raise on a fresh year's pool from the top of the street: the network, then each type in turn
    if (rand() < 0.25) { x.reputation = { band: "Blue-chip", score: 80, rank: 1, of: 20, m: m - 3, sizeRank: 1 }; delete x.investorPool; x.fundRaise.target = 3e9; x.cash = 5e8; x.ffNetwork = { cap: 1e6 }; }
    // nothing traded in a year: the street shuts the raise
    if (rand() < 0.2) { x.lastTradeM = {}; for (const j of x.cityJobs ?? []) j.startM = m - 30; }
  },
  // a firm underwater: the clock's months (3, 6 and more, two years), a sandbox, cash short with the line's room and
  // without, deeds to seize (on file and not, a loan the firm can pay, syndicated, a JV's, the fund's and co-owned;
  // senior and mezz, recourse and not; pledged to the facility; a leased fee; deposits), only jobs in the ground, nothing
  insolvencyMonth: (x) => {
    const m = x.month;
    prepMark(x);
    const u = rand();
    x.cash = u < 0.15 ? 1e5 : -(10 ** (4 + rand() * 4));
    x.insolventMs = [0, 2, 5, 6, 9][Math.floor(rand() * 5)];
    x.underwaterMs = rand() < 0.15 ? 23 : x.insolventMs;
    if (rand() < 0.1) x.setup = { v: 1, field: "standard", inherit: 0, home: "any", ...(x.setup ?? {}), sandbox: true };
    if (rand() < 0.5) x.loc.balance = 5e8;
    const loan = (bal) => ({ product: ["savings", "harbor", "cordage"][Math.floor(rand() * 3)], principal: bal, balance: bal, ratePct: 6, spread: 2, ioUntilM: 0, amortYears: 30,
      maturityM: m + 60, monthlyPmt: [1e3, 5e4, 5e7][Math.floor(rand() * 3)], minDSCR: 1.25, maxLTV: 0.75, sweep: false, cleanQs: 0, originM: m - 30, ...(rand() < 0.4 ? { recourse: true } : {}) });
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.6) h.loan = loan(h.costBasis * [0.3, 0.9, 1.6][Math.floor(rand() * 3)]); else if (rand() < 0.5) h.loan = null;
      if (rand() < 0.3) h.mezz = { ...loan(2e6), product: "mezz", ratePct: 11 };
      if (rand() < 0.2) (x.workouts ??= {})[h.bbl] = { bbl: h.bbl, lender: "First Harbor Bank", startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
      if (rand() < 0.15) (x.groundLeases ??= {})[h.bbl] = { bbl: h.bbl, startM: m - 20, endM: m + 900, rentYr: 2e5, stepPct: 0.1, stepEveryM: 60, lastStepM: m - 20, tenant: "a church" };
    }
    // a deed bought cheap (a gain to tax), a facility over every deed, a rich street that bids, a job that owes more than it is worth
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.3) h.costBasis = 1e5;
    if (rand() < 0.4) x.facility = { bbls: Object.keys(x.holdings ?? {}), balance: 4e7, drawn: 4e7, ratePct: 6.5, lender: "First Harbor Bank", productId: "x", originM: 0, maturityM: m + 60,
      ioUntilM: 0, amortYears: 30, monthlyPmt: 2e5, minDSCR: 1.25, maxLTV: 0.65, recourse: false };
    if (rand() < 0.4) { for (const r of x.rivals ?? []) r.cash = Math.abs(r.cash) * 10 + 5e7; x.cash = -1e4; for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.7) h.loan = null; }
    for (const d of Object.values(x.developments ?? {})) if (rand() < 0.4) d.loanBalance = 1e9;
    // a large building of the firm's own, unencumbered or lightly: the auction has bidders, some deeds sold at a gain
    const h0 = Object.values(x.holdings ?? {})[0], keys = Object.keys(parcels);
    if (h0 && rand() < 0.5) {
      const big = [...keys].filter((b) => parcels[b].class !== "land" && !x.holdings[b]).sort((a, c) => (parcels[c].bldgArea ?? 0) - (parcels[a].bldgArea ?? 0))[Math.floor(rand() * 40)];
      x.holdings[big] = { ...structuredClone(h0), bbl: big, tenants: [], loan: rand() < 0.5 ? null : loan(2e6), costBasis: rand() < 0.5 ? 1e5 : 5e8, boughtM: m - 40, yrApprY: Math.floor(m / 12), yrApprV: 3e7 + rand() * 3e7 };
      delete x.holdings[big].mezz; delete x.syndications?.[big]; delete x.holdings[big].jv; delete x.holdings[big].fundOwned; delete x.holdings[big].fundShare;
      if (rand() < 0.3) (x.workouts ??= {})[big] = { bbl: big, lender: "First Harbor Bank", startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
      if (rand() < 0.6) (x.groundLeases ??= {})[big] = { bbl: big, startM: m - 20, endM: m + 900, rentYr: 2e5, stepPct: 0.1, stepEveryM: 60, lastStepM: m - 20, tenant: "a church" };
      if (rand() < 0.4) { x.loc.balance = 5e8; delete x.fund; }
      if (rand() < 0.4) for (const [b, h] of Object.entries(x.holdings)) (x.workouts ??= {})[b] = { bbl: b, lender: "First Harbor Bank", startM: m - 1, stage: "notice", cause: "arrears", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
    }
    const r = rand();
    if (r < 0.15) { for (const b of Object.keys(x.holdings ?? {})) if (!x.developments?.[b]) delete x.holdings[b]; }
    else if (r < 0.25) { x.holdings = {}; x.developments = {}; }
    if (rand() < 0.1) x.gameOver = null;
  },
  liquidityNotice: (x) => {
    if (rand() < 0.6) x.month -= x.month % 6;
    const u = rand();
    if (u < 0.2) x.cash = -1e5; else if (u < 0.6) x.cash = rand() * 3e5; else if (u < 0.8) x.cash = 2e6 * rand();
    if (rand() < 0.3) x.loc.balance = x.loc.limit ?? 5e6;
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.6) h.tenants = h.tenants.slice(0, Math.floor(rand() * h.tenants.length));
    const h0 = Object.values(x.holdings ?? {})[0], keys = Object.keys(parcels);
    if (h0) for (let i = 1; i < 4; i++) { const b = keys[i * 211]; x.holdings[b] = { ...structuredClone(h0), bbl: b, tenants: [] }; }
    // a book of the town's largest buildings, all empty, against a few million: the notice in millions
    if (h0 && rand() < 0.25) {
      for (const b of [...keys].sort((a, c) => (parcels[c].bldgArea ?? 0) - (parcels[a].bldgArea ?? 0)).slice(0, 150)) x.holdings[b] = { ...structuredClone(h0), bbl: b, tenants: [] };
      x.cash = 1.5e6;
    }
    if (rand() < 0.1) x.gameOver = { cause: "x" };
  },
  maybeStampYearEndBalance: (x) => {
    prepMark(x);
    if (rand() < 0.7) x.month = x.month - (x.month % 12) + 11;
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.15) h.groundLeased = true;
    const one = { m: 0, cash: 1, deposits: 0, propGross: 0, mortgages: 0, landOnly: 0, bldgCount: 0, landCount: 0, byClass: {}, cip: 0, cipDebt: 0, cipN: 0, notesVal: 0, noteCount: 0,
      locBal: 0, locLim: 0, facility: 0, totalAssets: 1, totalLiab: 0, equity: 1, nwEngine: 1, rate: 7 };
    const u = rand();
    if (u < 0.3) delete x.balanceHistory;
    else if (u < 0.6) x.balanceHistory = [{ ...one, m: x.month - 12 }, { ...one, m: x.month - 3 }];
    else if (u < 0.8) x.balanceHistory = Array.from({ length: 125 }, (_, i) => ({ ...one, m: 11 + 12 * (i - 200) }));
  },
  stampYearMark: (x) => {
    const m = x.month;
    if (rand() < 0.6) x.month = m - (m % 12) + 11;
    const u = rand();
    if (u < 0.3) delete x.yearMarks;
    else if (u < 0.5) x.yearMarks = [{ y: -1, m: 0, nw: 1, rank: 1, of: 5, medianRival: 1, holdings: 0 }, { y: Math.floor(x.month / 12), m: x.month, nw: 1, rank: 2, of: 5, medianRival: 1, holdings: 0 }];
    else if (u < 0.6) x.yearMarks = Array.from({ length: 240 }, (_, i) => ({ y: i - 300, m: 0, nw: 1, rank: 2, of: 5, medianRival: 1, holdings: 0 }));
    if (rand() < 0.4) x.lenderRel = {}; else for (const k of Object.keys(x.lenderRel)) x.lenderRel[k] = rand() * 100;
    if (rand() < 0.4) x.exits = [{ bbl: "x", address: "x", boughtM: 0, soldM: m, price: 2e6, basis: 1e6, gain: 1e6 }, { bbl: "y", address: "y", boughtM: 0, soldM: m, price: 2e6, basis: 1e6, gain: 1e6, forced: true }];
    if (rand() < 0.4) { prepFund(x); if (rand() < 0.5) x.fund.settled = true; if (rand() < 0.3) x.fund.failed = true; }
    if (rand() < 0.2) x.fundFailedM = m - 30;
    if (rand() < 0.3) x.nwHistory = rand() < 0.2 ? [] : [2.5e6, 10 ** (6 + rand() * 4)];
    for (const r of x.rivals ?? []) if (rand() < 0.1) r.failedM = m - 1;
    if (rand() < 0.3) x.cash = 10 ** (6 + rand() * 3);
  },
  checkMilestones: (x) => {
    const m = x.month;
    if (rand() < 0.5) x.milestones = {}; else for (const k of Object.keys(x.milestones)) if (rand() < 0.5) delete x.milestones[k];
    if (rand() < 0.4) x.exits = [{ bbl: "x", address: "x", boughtM: 0, soldM: m, price: 2e6, basis: 1e6, gain: rand() < 0.5 ? 1e6 : -1e5, ...(rand() < 0.5 ? { irr: rand() < 0.3 ? null : 0.1 + rand() * 0.2 } : {}), ...(rand() < 0.3 ? { forced: true } : {}) }];
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.4) h.tenants.push({ name: "T", sector: "finance", credit: 1, sf: 2000, rentPsf: 30, net: false, startM: h.boughtM + (rand() < 0.5 ? 1 : 0), endM: m + 50 });
    if (rand() < 0.4) x.delivered = [0, 1, 30][Math.floor(rand() * 3)];
    if (rand() < 0.3) { prepFund(x); if (rand() < 0.5) x.fund.settled = true; if (rand() < 0.3) x.fund.failed = true; if (rand() < 0.3) x.fund.inKind = 1; }
    if (rand() < 0.2) x.fundsRaised = 2;
    if (rand() < 0.3) x.yearMarks = [{ y: -1, m: 0, nw: 1, rank: 1, of: 5, medianRival: 1, holdings: 0 }, { y: 0, m: 11, nw: 1, rank: rand() < 0.5 ? 1 : 3, of: 5, medianRival: 1, holdings: 0 }];
    if (rand() < 0.4) x.cash = 10 ** (6 + rand() * 4);
    const h0 = Object.values(x.holdings ?? {})[0], keys = Object.keys(parcels);
    const nClone = rand() < 0.5 ? 60 : 110;
    if (h0 && rand() < 0.3) for (let i = 1; i < nClone; i++) x.holdings[keys[i * 7]] = { ...structuredClone(h0), bbl: keys[i * 7] };
    if (rand() < 0.3) x.month = [599, 600, 900, 1800, 2400][Math.floor(rand() * 5)];
    if (rand() < 0.15) x.setup = { v: 1, field: "standard", inherit: 0, home: "any", ...(x.setup ?? {}), sandbox: true };
  },
  recordDryPowder: (x) => {
    const rv = x.rivals ?? [];
    for (const r of rv) { const u = rand(); if (u < 0.2) r.cash = -1e6; else if (u < 0.4) r.cash *= 5; else if (u < 0.5) r.failedM = x.month - 1; }
    if (rand() < 0.15) for (const r of rv) r.failedM = x.month - 1;
    if (rand() < 0.3) delete x.dryHist;
  },
  tickBands: (x) => prepBands(x),
  tickBandsNoMonth: (x) => prepBands(x),
  // the city's month off its usual path: a class counted off the map afresh or re-anchored, the street without its
  // rolls or its firms (the cohorts' and the pool's paths), firms looking for a first shed, eras ending, the
  // contractors' opening, the player's floors first seen, an office glut the news tells of
  tickEcon: (x) => {
    const e = x.econ;
    for (const k of ["office", "retail", "multifamily", "industrial"]) {
      if (rand() < 0.2) delete e.offMap?.[k];
      if (rand() < 0.2) delete e.offRef?.[k];
      if (rand() < 0.15) { if (k === "multifamily") delete e.flatSpace; else delete e.streetSpace?.[k]; }
      if (rand() < 0.3 && e.secular?.[k]) e.secular[k].leftM = 0;
      if (rand() < 0.2) delete e.playerOcc?.[k];
      if (rand() < 0.2) delete e.classDrvTrend?.[k];
      if (rand() < 0.2 && e.sectorMom) e.sectorMom[k] = (rand() - 0.5) * 0.04;
    }
    if (rand() < 0.2) delete e.streetRolls;
    if (rand() < 0.1) { delete e.offMap; delete e.offRef; delete e.pool; delete e.sublet; delete e.streetVac; delete e.structTight; }
    if (rand() < 0.3 && e.seekers?.length) {
      const om = e.offMap?.industrial;
      for (const sk of e.seekers.slice(0, 4)) { sk.use = "industrial"; sk.why = "new"; delete sk.from; if (rand() < 0.5) sk.since = x.month; else if (om) (om.pend ??= {})[sk.fid] = sk.want; }
      if (om) for (let i = 0; i < 3; i++) (om.pend ??= {})[900000 + i] = 1000 * (i + 1);
    }
    if (rand() < 0.15) { delete e.gcs; if (rand() < 0.5) delete e.costInputIdx; else e.bidPremium = 0.12; }
    if (rand() < 0.2) delete e.costInputsPrev;
    if (rand() < 0.2) { delete e.vacTellM; const h = e.history; if (h.length > 13 && h[h.length - 13].vac) h[h.length - 13].vac.office = (e.cityVac?.office ?? 0.1) - 0.03; }
    if (rand() < 0.1) delete e.inflExp;
    if (rand() < 0.1 && e.nat) { delete e.nat.tfpG; delete e.nat.kSeen; }
    if (rand() < 0.1) delete e.shelter12;
    if (rand() < 0.1) delete e.onlineCat;
    if (rand() < 0.1) delete e.jobsFilled0;
    if (rand() < 0.1) delete e.rentExp;
    if (rand() < 0.1) delete e.inPlaceReal;
    if (rand() < 0.2 && x.why) x.why.key = {};
  },
  // the land read (propmarket.ts tickLandRead): a fresh index, a tape thin enough to widen the window or to read
  // nothing, a window of sales, a singular grid, a level that overflows,
  // a tape with no scatter (landS2 falls back to the grid's), a window with no finite median
  tickLandRead: (x) => {
    const t = x.landTape ?? [];
    const r = rand();
    if (r < 0.12) delete x.econ.landIx;
    else if (r < 0.2) { if (x.econ.landIx) delete x.econ.landIx.ref; }
    else if (r < 0.3) x.landTape = [];
    else if (r < 0.4) x.landTape = t.filter((p) => p.m <= x.month - 12 - Math.floor(rand() * 12));
    else if (r < 0.5) for (const p of t) { if (rand() < 0.4) { p.kind = "t"; p.w = 1; } if (rand() < 0.3) delete p.x; }
    else if (r < 0.58) { const ix = x.econ.landIx; if (ix) { ix.x = rand() < 0.5 ? 800 : -800; } }
    else if (r < 0.66) { const ix = x.econ.landIx; if (ix) { delete ix.cur; ix.Szz = ix.Szz.map((v, i) => (i % 5 === 0 ? -0.4 : 0)); } }
    else if (r < 0.7) for (const p of t) { p.L = 1; p.kind = "s"; delete p.x; }
    else if (r < 0.74) { const sg = rand() < 0.5 ? 1e6 : -1e6; for (const p of t) p.x = [0.5, sg]; }
    else if (r < 0.82) { const ix = x.econ.landIx; if (ix) ix.yrs = Array.from({ length: 6 }, (_, i) => ({ yr: 2020 + i - (i === 3 ? 1 : 0), W: 3 + rand() * 20, sz: [rand() - 0.5, rand(), rand() * 5, rand() * 3], sy: rand() * 10 - 5 })); }
    if (rand() < 0.3) delete x.econ.landReadOut;
    if (rand() < 0.2) x.landTape = t.filter((p) => p.m <= x.month - 30);
  },
  // the cap read (propmarket.ts tickCapRead): thin and old tapes (windows of 24 and 36 months, none at all),
  // prints of every kind with debt, asks, location premia and forced sellers; indexes started afresh, a
  // singular grid, a year record the volatility reads, a read that cannot be taken; and the submarket
  // records (tickLocBeliefs, locRiskTable) started afresh, kept the old way, with thin, empty and lone bands
  tickCapRead: (x) => {
    const K = ["office", "retail", "multifamily", "industrial"];
    const e = x.econ;
    if (rand() < 0.1) { delete x.capTape; }
    const tape = x.capTape ?? [];
    const shift = rand() < 0.3 ? 12 + Math.floor(rand() * 30) : 0;
    const drop = rand() < 0.4 ? K[Math.floor(rand() * 4)] : null;
    // a class whose prints are all under the floor net of their premium (no raw read), one with no buyers' debt on record
    const under = rand() < 0.2 ? K[Math.floor(rand() * 4)] : null, noDebt = rand() < 0.3 ? K[Math.floor(rand() * 4)] : null;
    x.capTape = tape.filter((p) => p.k !== drop && rand() < 0.7).map((p) => {
      if (p.k === under) p.lp = p.c;
      if (p.k === noDebt) { delete p.rd; return p; }
      p.m -= shift;
      const u = rand();
      if (u < 0.15) p.kind = "t", p.w = rand() < 0.5 ? 1 : 0.5;
      else if (u < 0.3) p.kind = "b", p.ca = +(p.c + rand()).toFixed(3);
      if (rand() < 0.3) p.rd = +(4 + rand() * 4).toFixed(2);
      if (rand() < 0.2) p.lp = +(rand() - 0.5).toFixed(3);
      if (rand() < 0.1) p.f = 1;
      if (rand() < 0.3) p.why = 1 + Math.floor(rand() * 50);
      return p;
    });
    for (const k of K) {
      const ix = e.capIdx?.[k];
      if (ix && rand() < 0.25) delete e.capIdx[k];
      else if (ix && rand() < 0.1) { ix.Szz = ix.Szz.map((_, i) => i % 8 === 0 ? -0.4 : 0); ix.Szy = ix.Szy.map(() => 0); delete ix.cur; }
      else if (ix && rand() < 0.1) ix.x = 800;
      else if (ix && rand() < 0.2) {
        const y0 = Math.floor(x.month / 12) - 4;
        ix.yrs = Array.from({ length: 4 }, (_, i) => ({ yr: y0 + i + (rand() < 0.15 ? 1 : 0), W: 4 + rand() * 6, sz: Array.from({ length: 7 }, () => rand() - 0.5), sy: (4 + rand() * 6) * Math.log(5 + rand() * 4) }));
        if (rand() < 0.3) { ix.s0 = 0; ix.n0 = 0; ix.W = 0; ix.nYr = 0; delete ix.cur; }
      }
      const rd = e.capRead?.[k];
      if (rd && rand() < 0.2) delete e.capRead[k];
      else if (rd && rand() < 0.3) delete rd.why;
    }
    if (rand() < 0.1) delete e.bands;
    for (const k of K) {
      const sn = e.locSeen?.[k], bk = e.bands?.[k];
      const u0 = rand();
      if (sn && u0 < 0.12) delete e.locSeen[k];
      else if (sn && u0 < 0.24) delete sn.nb;
      else if (sn && u0 < 0.36) sn.r = sn.r.slice(-Math.floor(rand() * 12));
      // no band with a record yet (nothing believed)
      else if (sn && u0 < 0.46) { sn.nb = sn.v.map(() => 0); sn.r = sn.r.slice(-3); }
      // long records that differ (credibility believes them)
      else if (sn && u0 < 0.6) { sn.na = 200; sn.nb = sn.v.map(() => 150 + Math.floor(rand() * 50)); sn.v = sn.v.map(() => rand() * 0.1); sn.g = sn.g.map(() => rand() * 0.2 - 0.1); }
      if (bk && rand() < 0.4) {
        const u = rand();
        if (u < 0.3) {
          // one band holds the class: its year's change is nothing, against no scale (or none at all)
          bk.stock = bk.stock.map((v, b) => b === 3 ? v : 0);
          if (sn && sn.r.length && rand() < 0.7) { sn.v = sn.v.map(() => 0); sn.g = sn.g.map(() => 0); sn.r[0][3] = rand() < 0.5 ? 1 : null; }
        } else if (u < 0.6) bk.stock = bk.stock.map((v, b) => b % 3 === 0 ? v * 1e-4 : v);
        else {
          bk.occ = bk.occ.map((v, b) => b % 2 ? 0 : v * (0.5 + rand()));
          if (sn && sn.r.length) sn.r[0] = sn.r[0].map((v, b) => b % 2 ? 0 : v);
        }
      }
    }
  },
  // the month the books run (the jitter moves `cur.m` off it); some months the opening (no books yet), a
  // ledger short of cash, the past year and the posted pay not yet kept, holes in the served shares,
  // the lenders' other readings of the short rate, no register of jobs left open
  tickEconFirms: (x) => {
    // the opening (no books yet), or books from a month the street has since changed
    if (rand() < 0.15) { delete x.economy; return; }
    const E = x.economy;
    if (!E) return;
    if (rand() < 0.15) E.last = null;
    if (rand() < 0.1) delete E.emp;
    if (rand() < 0.2) { delete E.XJ0; delete E.sigma; delete E.x0; delete E.emp0; }
    if (rand() < 0.2) delete E.tech0;
    // firms gone from the street (their books close), firms new to it (with and without an industry named)
    const rolls = Object.values(x.econ.streetRolls ?? {});
    for (const roll of rolls) {
      if (rand() < 0.3) roll.t = roll.t.filter(() => rand() > 0.2);
      if (rand() < 0.3) for (const t of roll.t.slice(0, 3)) {
        const c = { ...t, fid: 900000 + Math.floor(rand() * 90000) };
        if (rand() < 0.5) delete c.ind;
        roll.t.push(c);
      }
    }
    // links due to renew now, suppliers gone
    if (E.lk) {
      editTa(E.lk, "ren", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.2) a[i] = x.month; });
      editTa(E.lk, "s", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.05) a[i] = 999999; });
    }
    if (rand() < 0.3) delete E.lk;
  },
  tickEconomy: (x) => {
    const E = x.economy;
    if (!E) return;
    if (E.cur) E.cur.m = x.month;
    if (rand() < 0.25) E.last = null;
    if (rand() < 0.3) { delete E.ema; delete E.posted; delete E.wageHist; delete E.aggH0; delete E.ih; delete E.emp; delete E.lnShare; }
    if (rand() < 0.4 && E.servedM) E.servedM = E.servedM.map((v) => (rand() < 0.3 ? null : rand() < 0.5 ? v * rand() : v));
    else if (rand() < 0.3) delete E.servedM;
    if (rand() < 0.3) E.L.bal.gov = -Math.abs(E.L.bal.gov ?? 1e6) - 1e6;
    if (rand() < 0.3) E.L.bal.land = -Math.abs(E.L.bal.land ?? 1e6) - 1e6;
    if (rand() < 0.3) delete x.econ.shortIndex;
    if (rand() < 0.3) delete x.econ.nat;
    if (rand() < 0.3) { x.econ.creditIdx = rand(); }
    if (rand() < 0.3 && x.households) delete x.households.vacLeft;
    if (rand() < 0.3 && x.households) delete x.households.flow.spendCat;
    if (rand() < 0.3) delete x.econ.onlineCat;
    // firms short of cash, firms not yet priced or paid, a book of debts
    editTa(E.L.slot, "cash", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.2) a[i] *= rand() * 4 - 2; });
    editTa(E.L.slot, "debt", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.2) a[i] *= rand() * 4; });
    editTa(E.f, "price", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.1) a[i] = 0; });
    editTa(E.f, "pay", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.1) a[i] = rand() < 0.5 ? 0 : a[i] * (0.8 + rand() * 0.4); });
    // a full year of the screens' trend and the posted pay (the oldest dropped), links to firms gone
    if (rand() < 0.5 && E.ih?.length) while (E.ih.length < 13) E.ih.unshift(E.ih[0]);
    if (rand() < 0.5 && E.wageHist?.length) while (E.wageHist.length < 13) E.wageHist.unshift(E.wageHist[0] * 0.97);
    if (E.lk) editTa(E.lk, "s", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.05) a[i] = 999999; });
    editTa(E.f, "owe", (a) => { for (let i = 0; i < a.length; i++) if (rand() < 0.3) a[i] = rand() * 0.3; });
  },
  // the month the books ran; some states at a year's end (the cause ledger's yearly entries), with orders
  // moved since a year ago and links won and lost; the opening's readings not yet kept, or a migrated save's
  economyToEngine: (x) => {
    const E = x.economy;
    if (rand() < 0.5) x.month = 12 * (1 + Math.floor(rand() * 3));
    if (E?.cur) E.cur.m = x.month;
    if (E) {
      if (rand() < 0.7) E.linkDz = { 12: 0.01, 7: -0.02 };
      editTa(E.f, "xo12", (a) => { for (let i = 0; i < a.length; i++) a[i] *= 0.7 + rand() * 0.6; });
      if (E.posted) { if (rand() < 0.3) delete E.posted.wage12; else E.posted.wage12 = (rand() - 0.5) * 0.1; }
      if (rand() < 0.2) { delete E.emp0; }
      if (rand() < 0.3) E.sigW = E.sigW.map((m) => (rand() < 0.5 ? {} : m));
      if (rand() < 0.2) E.w0 = 0;
    }
    if (rand() < 0.5) { delete x.econ.eco0; if (rand() < 0.5) x.econ.eco0 = { mig: { office: 1.2, retail: 0.8 } }; }
    if (rand() < 0.3 && x.households) { x.households.islandWant = 0.3; x.households.moveOutYr = 0.1; x.households.leaseMoveRate = 0.2; x.households.buyers = [{ m: 1, inc: 5e4, w: 2 }]; }
    if (rand() < 0.3 && x.households) delete x.households.flow.bought;
  },
  tickApprLag: (x) => {
    x.apprCheck ??= {};
    for (const k of ["office", "retail", "multifamily", "industrial"]) x.apprCheck[k] = Array.from({ length: 3 + Math.floor(rand() * 6) }, (_, i) => ({ m: x.month - i * 3, r: 0.7 + rand() * 0.6 }));
  },
};
/**
 * The street by quality (bands.ts tickBands) off the rolls' path: the street's
 * rolls dropped (the stock, absorption and moves of steps 1-3), bands opened
 * afresh or re-measured, every band array scaled, the comps signed this month
 * (renewals, no address, a dead index), the filters' variances absent, the
 * player's floors present or not.
 */
// the delivery queue against the physical jobs: rows whose job is gone, sold, standing or orphaned; legacy and ground-lease rows
function prepQueue(x) {
  const q = x.econ.deliveryQueue ?? [];
  const jobs = x.cityJobs ?? [];
  for (const j of jobs) {
    const r = rand();
    if (r < 0.15) j.orphaned = true;
    else if (r < 0.25) { (x.built ??= {})[j.bbl] = { ...(x.built[j.bbl] ?? {}), bldgArea: 20000, floors: 4, yearBuilt: 1990, class: "office" }; }
    else if (r < 0.35) { const h = Object.values(x.holdings ?? {})[0]; if (h) { x.holdings[j.bbl] = { ...h, bbl: j.bbl }; if (rand() < 0.5) j.groundLease = true; } }
    if (rand() < 0.3) j.deliverM = x.month + Math.floor(rand() * 9) - 2;
  }
  for (const p of q) if (rand() < 0.1) p.source = "legacy";
  if (jobs.length && rand() < 0.5) q.push({ id: "city:gone:1", bbl: "gone-lot", source: "city", startM: x.month - 3, deliverM: x.month + 4, sfByUse: { office: 1000 }, status: "active" });
  if (jobs.length && rand() < 0.4) q.push({ id: `city:${jobs[0].bbl}:dup`, bbl: jobs[0].bbl, source: "rival", startM: x.month - 1, deliverM: x.month + 9, sfByUse: { retail: 500 }, status: "stalled" });
  if (rand() < 0.2) { x.cityJobs = [...jobs, { ...(jobs[0] ?? {}), bbl: jobs[0]?.bbl ?? "x", deliverM: x.month + 20, orphaned: rand() < 0.5 }]; }
  if (rand() < 0.2) delete x.econ.deliveryQueue;
  for (const d of Object.values(x.developments ?? {})) if (rand() < 0.5) d.deliverM = x.month + Math.floor(rand() * 10);
}
function prepJobs(x) {
  const jobs = x.cityJobs ?? [];
  const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined);
  if (rand() < 0.3) x.econ.creditIdx = 0.5;
  for (const j of jobs) {
    if (!j.cost && rand() < 0.5) { j.cost = 4e6 + Math.floor(rand() * 2e7); j.spent = Math.floor(j.cost * rand() * 0.6); }
    const r0 = rand();
    if (r0 < 0.45 && firms.length) j.firmId = firms[Math.floor(rand() * firms.length)].id;
    else if (r0 < 0.5) j.firmId = "gone-firm";
    else if (r0 < 0.8) {
      delete j.firmId;
      if (rand() < 0.5) delete j.commitment;
      // a greenfield merchant job past its loan, barely begun
      if (rand() < 0.5) { j.cost ||= 8e6; j.spent = 0; j.startM = x.month - 3; j.deliverM = Math.max(j.deliverM, x.month + 12); j.equityLeft = 0; j.debt = 1e5; j.commitment = 1e5; }
    }
    if (rand() < 0.3) { j.commitment = Math.floor((j.debt ?? 0) + rand() * 1e5); }
    if (rand() < 0.3) j.equityLeft = 0;
    if (rand() < 0.2) j.ratePct = 9;
    if (rand() < 0.2) j.debt = (j.cost ?? 1e6) * 0.5;
    if (j.firmId && rand() < 0.25) { j.repudiatedM = x.month - 2; if (rand() < 0.5) j.replaceM = x.month - 1; else j.replaceM = x.month + 3; if (rand() < 0.5) delete j.lender; }
    if (rand() < 0.2) { j.slipCash = -1e6; j.slipM = x.month - (rand() < 0.5 ? 2 : 9); }
    if (rand() < 0.15) j.contingency = Math.floor(rand() * 4e5);
    if (rand() < 0.2) j.startM = x.month - Math.floor(rand() * 12);
    const r = firms.find((f) => f.id === j.firmId);
    if (r && rand() < 0.4) { (r.jvs ??= {})[j.bbl] = { lp: 1e6, gp: 2e5, m: x.month - 10, g: [0.1, 0.3, 1][Math.floor(rand() * 3)], ...(rand() < 0.5 ? { committed: 1.5e6, src: { ff: 4e5 } } : {}), ...(rand() < 0.3 ? { pitch: 0.17 } : {}) }; }
  }
  for (const r of firms) {
    const u = rand();
    if (u < 0.3) r.cash = Math.floor(rand() * 2e5);
    else if (u < 0.45) r.cash = -5e5;
    if (rand() < 0.3) { delete r.aum; delete r.markNoi; delete r.markLand; }
    if (rand() < 0.3) r.uncalled = 1e6;
    if (rand() < 0.2) r.ffNet = { cap: 2e6 };
  }
  if (firms.length && rand() < 0.3) firms[0].failedM = x.month - 1;
  // the firms' stream at a state whose next draw is a change order, a delay or a failed sub (dev.ts siteRisk)
  if (rand() < 0.6) {
    const [lo, hi] = [[0, 0.028], [0.028, 0.055], [0.055, 0.062]][Math.floor(rand() * 3)];
    x.streams ??= {};
    for (let a = 1 + Math.floor(rand() * 1e6); ; a++) { const v = E.mulberry32Step(a).value; if (v >= lo && v < hi) { x.streams.rivals = a; break; } }
  }
}
function prepCityGov(x) {
  const e = x.econ, g = e.gov;
  if (!g || rand() < 0.15) { delete e.gov; return; }
  const r = rand();
  if (r < 0.3) x.month = x.month - (x.month % 12) + 6;
  else if (r < 0.45) g.mayor.nextElectionM = x.month;
  else if (r < 0.55) x.month = 60;
  g.mayor.platform = ["growth", "populist", "austerity"][Math.floor(rand() * 3)];
  if (rand() < 0.3) g.mayor.terms = 3;
  if (rand() < 0.3) g.mayor.sinceM = x.month - 30;
  if (rand() < 0.25) { g.bonds.push({ face: 5e7, coupon: 0.04, matM: x.month, kind: "note" }); g.cash = -1e6; if (rand() < 0.6) { e.creditIdx = 0.4; g.defShare = 0.5; } }
  if (rand() < 0.2) {
    g.control = { sinceM: x.month - 48, balancedYrs: 2 };
    // a board in July with the books balanced and a market that would lend again: it hands them back
    if (rand() < 0.6) { x.month = x.month - (x.month % 12) + 18; g.cash = 5e8; g.spread = 0.5; e.creditIdx = 1; }
  }
  if (rand() < 0.2) delete g.reval;
  if (rand() < 0.3) { g.policy.abate = { pct: 0.7, years: 15 }; e.govStamp = (e.govStamp ?? 0) + 1; }
  if (rand() < 0.3) { g.policy.rentCap = { share: 0.7, sinceYr: 2000 }; e.govStamp = (e.govStamp ?? 0) + 1; }
  if (rand() < 0.3) g.policy.transferRate = [0.004, 0.008, 0.012][Math.floor(rand() * 3)];
  if (rand() < 0.3) g.policy.service = [0.7, 0.95, 1.1, 1.18][Math.floor(rand() * 4)];
  if (rand() < 0.3) g.works.push({ id: "w1", kind: "park", left: 3e6, perM: 2e5 }, { id: "w2", kind: "station", left: 1.5, perM: 9 });
  if (rand() < 0.3) { g.crises.push({ m: x.month - 20, face: 1e7, spread: 3.2, shut: true, cut: 0.1, surcharge: 0.1 }); }
  if (rand() < 0.3) g.capUnfunded = 2e7;
  if (rand() < 0.2) delete g.inc0;
  if (rand() < 0.3) { e.stock.office = (e.stock.office ?? 0) + 5e5; }
  if (rand() < 0.3) g.fy.rev.property = 1e6;
  if (rand() < 0.3) e.assessRoll = { a: 1e6, b: 2.5e6 };
  for (const c of x.comps ?? []) if (rand() < 0.2) c.m = x.month - 1;
  if (rand() < 0.2) e.panic = e.panic ?? { leftM: 3, force: 0.5 };
  if (!x.streams || rand() < 0.3) delete (x.streams ??= {}).citygov;
}
// hash.ts hash01 (FNV-1a, murmur finish), as the commission's schedule reads it
function hash01(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function prepPlanning(x) {
  // variance hearings on file: due and not, asked to a target or not, on deeds held and sold, relief already won, the old singular field
  const deeds = Object.keys(x.holdings ?? {});
  // a market where a taller scheme pays (rents x8) and deeds on lots where the board finds need (some out of character)
  if (deeds.length && rand() < 0.5) {
    for (const k in x.econ.rentIdx) x.econ.rentIdx[k] *= 8;
    if (x.econ.effRentIdx) for (const k in x.econ.effRentIdx) x.econ.effRentIdx[k] *= 8;
    const h0 = x.holdings[deeds[0]];
    for (const b of ["1000070005", "1001020001", "1002800002", "1000800002", "1001590002", "1000010001", "1000030004"]) if (!x.holdings[b]) { x.holdings[b] = { ...h0, bbl: b }; deeds.push(b); }
  }
  if (deeds.length && rand() < 0.7) {
    x.varianceApps = {};
    for (const b of [...deeds, "1000010001"]) {
      if (rand() < 0.3) continue;
      x.varianceApps[b] = { bbl: b, filedM: x.month - 9, decideM: x.month - (rand() < 0.8 ? 0 : -3), cost: 3e5, grant: [0.5, 2, 6][Math.floor(rand() * 3)], ...(rand() < 0.5 ? { targetFar: [1, 4, 12, 40][Math.floor(rand() * 4)] } : {}) };
      if (rand() < 0.3) (x.variance ??= {})[b] = 1.5;
    }
    if (rand() < 0.2) { x.varianceApp = Object.values(x.varianceApps)[0]; delete x.varianceApps; }
  }
  const owned = [...Object.keys(x.holdings ?? {}), ...(x.rivals ?? []).flatMap((r) => r.bbls.slice(0, 3))];
  const built = Object.keys(parcels).filter((b) => parcels[b].bldgArea > 0);
  const pick = [...owned, ...built.slice(0, 40).filter(() => rand() < 0.2)];
  x.landmarkCalendar = {};
  for (const b of pick) {
    if (rand() < 0.5) continue;
    const c = { calM: x.month - 6, voteM: x.month - (rand() < 0.8 ? 0 : -2) };
    if (rand() < 0.3) { c.designated = true; (x.landmarks ??= {})[b] = x.month - 30; }
    if (rand() < 0.2) c.contest = { by: "player", m: x.month - 3, cost: 2e5 };
    x.landmarkCalendar[b] = c;
    const h = x.holdings?.[b];
    if (h && rand() < 0.5) h.assessed = 1e10;
    if (h && rand() < 0.3) h.landmarked = true;
  }
  for (const r of x.rivals ?? []) if (rand() < 0.3) r.cash = rand() < 0.5 ? 1e3 : 1e9;
  if (rand() < 0.3) x.econ.rentIdx = Object.fromEntries(Object.entries(x.econ.rentIdx).map(([k, v]) => [k, v * 0.2]));
  if (rand() < 0.2) (x.merged ??= {})[pick[0] ?? "x"] = "y";
  // a month the commission calendars a building
  if (rand() < 0.6) for (let m = x.month; m < x.month + 400; m++) { const y = m * 0.006 + hash01(`${x.seed}:landmark`); if (Math.floor(y + 0.006) !== Math.floor(y)) { x.month = m; break; } }
}
// splits on file from an older save: the player's (minor, and major before the board at odds 0, 1 or a half; due,
// not due, done, lapsed; the deed sold, under development, listed, in the facility; a recipe without the parent or a
// building cut into one piece; loans split by value or released, short of cash for the release; a fund's deed; a
// corner lost, an easement's burden, a flag lot; the land's adjustments and use carried) and firms' (the firm gone, the
// deed not in its book, a city loan, a development, a listing). New lots get BBLs that read as array indexes and
// BBLs that do not, so the table's key order is tried both ways.
function prepSplits(x) {
  const m = x.month;
  const rivalOwned = new Set((x.rivals ?? []).flatMap((r) => r.bbls));
  const keys = Object.keys(parcels).filter((b) => !rivalOwned.has(b) && !x.holdings?.[b] && parcels[b].lotArea > 2500);
  const pick = () => keys.splice(Math.floor(rand() * keys.length), 1)[0];
  const loan = (bal) => ({ product: "harbor", principal: bal * 1.1, balance: bal, ratePct: 6 + rand() * 4, spread: 2, ioUntilM: m + (rand() < 0.5 ? 6 : -6), amortYears: 30, maturityM: m + 60,
    monthlyPmt: bal * 0.0065, minDSCR: rand() < 0.5 ? 1.25 : 0, maxLTV: [0.3, 0.6, 0.75][Math.floor(rand() * 3)], sweep: false, cleanQs: 0, originM: m - 20,
    ...(rand() < 0.6 ? { prepay: ["open", "stepdown", "yieldmaint"][Math.floor(rand() * 3)], prepayUntilM: m + 40 } : {}), ...(rand() < 0.3 ? { floating: true } : {}) });
  x.holdings ??= {};
  x.splits = [];
  if (rand() < 0.6) x.cash = 5e7;
  let id = 1;
  const recipe = (b, k, major) => {
    const P = parcels[b];
    const n = major ? 5 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 3);
    const idx = rand() < 0.5;
    const pieces = [];
    let left = P.lotArea;
    for (let i = 0; i < n; i++) {
      const a = i === n - 1 ? left : Math.round(left * (0.3 + rand() * 0.3));
      left -= a;
      // now and then a piece names a lot already in the table (the table keeps its record)
      const kid = i === 0 ? b : rand() < 0.05 ? keys[Math.floor(rand() * keys.length)] : idx ? `39${b.slice(-8, -2)}${k}${i}` : `${b}-s${k}${i}`;
      const pc = { bbl: kid, a, f: (P.lotFront ?? 25) * (0.3 + rand() * 0.7), d: P.lotDepth ?? 100, c: [P.centroid[0] + i * 1e-4, P.centroid[1]] };
      if (P.corner && rand() < 0.5) pc.corner = true;
      if (i > 0 && rand() < 0.3) { pc.over = b; pieces[0].burden = Math.round(a * 0.1); }
      pieces.push(pc);
    }
    // the building's own lot is not always first
    if (rand() < 0.3) pieces.reverse();
    return pieces;
  };
  const grades = ["good", "standard", "worn", "obsolete"];
  for (let k = 0; k < 9 && keys.length; k++) {
    const b = pick(), P = parcels[b];
    const built = P.class !== "land" && P.bldgArea > 0;
    const h = { bbl: b, boughtM: m - 30, costBasis: rand() < 0.15 ? 0 : 1e6 + rand() * 2e7, loan: null, condition: grades[Math.floor(rand() * 4)], tenants: built && rand() < 0.5 ? makeRoll(x, Math.floor(rand() * 4), P.bldgArea / 3) : [], cfHistory: [] };
    if (rand() < 0.7) h.assessed = 5e5 + rand() * 1e7;
    if (rand() < 0.4) { h.yrApprY = Math.floor(m / 12); h.yrApprV = h.costBasis * (0.8 + rand() * 0.6); }
    if (rand() < 0.6) h.loan = loan(h.costBasis * (0.3 + rand() * 0.6) + 1e5);
    if (rand() < 0.2) h.fundOwned = true; else if (rand() < 0.2) h.fundShare = 0.4;
    x.holdings[b] = h;
    if (rand() < 0.4) x.landAdj[b] = 0.9 + rand() * 0.2;
    if (rand() < 0.3) (x.zoneUse ??= {})[b] = "office";
    const major = rand() < 0.3;
    const sp = { id: id++, parent: b, cuts: [], pieces: recipe(b, k, major), kind: major ? "major" : "minor", filedM: m - 4, doneM: m - (rand() < 0.85 ? Math.floor(rand() * 3) : -2),
      cost: 2e4 + rand() * 1e5, odds: major ? [0, 1, 0.5][Math.floor(rand() * 3)] : 1 };
    if (rand() < 0.4) sp.debt = { mode: rand() < 0.5 ? "allocate" : "release" };
    const r = rand();
    if (r < 0.05) sp.done = true;
    else if (r < 0.1) sp.lapsed = "before";
    else if (r < 0.15) delete x.holdings[b];
    else if (r < 0.2 && Object.keys(x.developments ?? {}).length) x.developments[b] = { ...Object.values(x.developments)[0], bbl: b };
    else if (r < 0.25) h.sale = { ask: 1e7, listedM: m - 1 };
    else if (r < 0.3) x.facility = { bbls: [b], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "Harbor", productId: "facility", originM: m - 10, maturityM: m + 50, ioUntilM: m, amortYears: 25, monthlyPmt: 6e3, minDSCR: 1.25, maxLTV: 0.65, recourse: false };
    else if (r < 0.35) sp.pieces = sp.pieces.filter((p) => p.bbl !== b);
    else if (r < 0.4 && built) sp.pieces = sp.pieces.filter((p) => p.bbl === b);
    if (rand() < 0.15) x.cash = rand() < 0.5 ? 1e3 : -1e6;
    x.splits.push(sp);
  }
  // the firms' splits
  for (const rv of (x.rivals ?? []).slice(0, 6)) {
    const b = rv.bbls.find((q) => parcels[q] && parcels[q].lotArea > 2500 && !x.holdings[q] && !x.developments?.[q] && !(x.listings ?? []).some((l) => l.bbl === q));
    if (!b) continue;
    const sp = { id: id++, parent: b, cuts: [], n: 2, pieces: recipe(b, 20 + id, false), kind: rand() < 0.3 ? "major" : "minor", filedM: m - 3, doneM: m, cost: 3e4, odds: 1, by: rv.id };
    const r = rand();
    // a firm's deeds carry its mortgage (s.cityLoans); paid off, so the split can record
    if (!(r >= 0.2 && r < 0.3)) delete x.cityLoans?.[b];
    if (r < 0.1) sp.by = "gone";
    else if (r < 0.2 && keys.length) sp.parent = keys[0];
    else if (r < 0.4 && x.listings?.length) x.listings.push({ ...x.listings[0], bbl: b });
    else if (r < 0.5 && Object.keys(x.developments ?? {}).length) x.developments[b] = { ...Object.values(x.developments)[0], bbl: b };
    x.splits.push(sp);
  }
}
// the phone after the town knows your name (month 24 on): a book of buildings or not, money or not, holders you have
// closed with and holders not taking your call, firms you know (some under stress), conversations already open, the
// brokers told to stop, an idle desk; most of the time the sales stream is set so this month's roll rings
function prepBrokerCalls(x) {
  x.month = Math.max(x.month, 24 + Math.floor(rand() * 40));
  if (rand() < 0.6) prepDeeds(x);
  else if (rand() < 0.3) x.holdings = {};
  x.cash = [2e5, 3e6, 6e7][Math.floor(rand() * 3)];
  const y = JSON.parse(JSON.stringify(x), reviver);
  const keys = Object.keys(parcels);
  x.holderRel = {};
  // a bank holding deeds it took back (a lender on the register: no paper of its own, the broker's discount)
  if (rand() < 0.5) {
    (x.retiredHolders ??= []).push({ id: "h:bank", name: "Harbor Savings REO", kind: "lender", tier: "middle", since: 0, note: "" });
    x.deedHolder ??= {};
    for (let i = 0; i < 40; i++) { const b = keys[Math.floor(rand() * keys.length)]; if (!x.holdings[b]) x.deedHolder[b] = { id: "h:bank", m: x.month }; }
    x.holderRel["h:bank"] = { deals: 1 };
  }
  const nRel = [0, 0, 40, 400][Math.floor(rand() * 4)];
  for (let i = 0; i < nRel; i++) {
    const b = keys[Math.floor(rand() * keys.length)];
    const h = E.holderOf(y, parcels, b);
    if (!h) continue;
    const r = rand();
    if (r < 0.5) x.holderRel[h.id] = { deals: 1 + Math.floor(rand() * 3), lastM: x.month - 10 };
    else if (r < 0.65) x.holderRel[h.id] = { coldUntilM: x.month + (rand() < 0.7 ? 6 : -1), ...(rand() < 0.5 ? { deals: 1 } : {}) };
  }
  x.street = {};
  for (const r of x.rivals ?? []) {
    if (rand() < 0.5) x.street[r.id] = { deals: Math.floor(rand() * 4), beats: 0, insults: 0, lastM: x.month };
    if (rand() < 0.4) r.stressMs = 1 + Math.floor(rand() * 5);
    // a firm whose loan is over the building's worth lists at what clears it (its ask over the value)
    for (const b of r.bbls) { const l = x.cityLoans?.[b]; if (l && rand() < 0.6) l.balance *= 1.2 + rand() * 0.6; }
    // ...and a listing tape thin or thick enough for the yield test (worthTheCall)
    if (rand() < 0.3) x.listings = (x.listings ?? []).slice(0, 3);
  }
  if (rand() < 0.2) x.street = {};
  for (let i = 0; i < 60; i++) {
    const b = keys[Math.floor(rand() * keys.length)];
    if (x.holdings[b]) continue;
    (x.approaches ??= {})[b] = { q: x.month - Math.floor(rand() * 6), refused: rand() < 0.3, ...(rand() < 0.3 ? { askM: x.month - 1, ask: 1e6 } : {}) };
  }
  if (rand() < 0.1) x.brokersOff = true;
  if (rand() < 0.5) x.quietMs = rand() < 0.5 ? 5 : 1;
  if (rand() < 0.3) x.econ.creditIdx = 0.2 + rand();
  // the phone rings: this month's roll on the sales stream falls under the odds
  if (rand() < 0.8) { x.streams ??= {}; for (let a = 1 + Math.floor(rand() * 1e6); ; a++) if (E.mulberry32Step(a).value < 0.0003) { x.streams.sales = a; break; } }
}
function prepBands(x) {
  const e = x.econ;
  const scale = (a, lo = 0) => a?.forEach((v, i) => { a[i] = rand() < 0.1 ? 0 : v * (lo + rand() * (2 - lo)) + (v === 0 && rand() < 0.3 ? rand() * 1e5 : 0); });
  const zero = (n) => new Array(n).fill(0);
  if (rand() < 0.1) delete e.bands;
  if (rand() < 0.15) delete e.bandStamp;
  if (rand() < 0.1) delete e.tierCtx;
  if (rand() < 0.15) delete e.streetRolls;
  if (rand() < 0.1) delete e.rentFilt;
  if (rand() < 0.15) delete e.locBands;
  for (const k of ["office", "retail", "multifamily", "industrial"]) {
    const bk = e.bands?.[k];
    if (bk) {
      if (rand() < 0.15) { delete e.bands[k]; }
      else {
        scale(bk.stock); scale(bk.occ); scale(bk.prem, 0.5);
        if (rand() < 0.7) scale(bk.rent, rand() < 0.2 ? -1 : 0.3);
        // a band fully let, everywhere (no room to absorb into) / none let (nothing to move)
        if (rand() < 0.1) bk.occ = bk.stock.map((v) => v * (0.99 + rand() * 0.02));
        if (rand() < 0.1) bk.occ = zero(bk.stock.length);
        if (rand() < 0.1) bk.stock = zero(bk.stock.length);
        // measured this year already (the stock moves between measurements), or never
        const r = rand();
        if (r < 0.45 && e.tierCtx) bk.m = e.tierCtx.month; else if (r < 0.6) delete bk.m; else if (r < 0.7) bk.m = x.month - 30;
      }
    }
    const rolls = k === "multifamily" ? e.flatBands : e.streetSpace?.[k]?.byBand;
    if (rolls) {
      if (rand() < 0.5) { if (k === "multifamily") delete e.flatBands.stock; else delete e.streetSpace[k].byBand; }
      else { scale(rolls.stock); scale(rolls.occ); if (rand() < 0.1) rolls.stock = zero(rolls.stock.length); if (rand() < 0.15) rolls.occ = zero(rolls.occ.length); }
    }
    if (k === "multifamily" && e.flatBands) {
      const fb = e.flatBands;
      if (!fb.stock) fb.stock = zero(10);
      if (rand() < 0.2) delete fb.px; else scale(fb.px, -1);
      if (rand() < 0.2) delete fb.pxL; else scale(fb.pxL, -1);
      if (rand() < 0.2) delete fb.wL; else scale(fb.wL, -1);
    }
    const pb = e.playerNow?.band?.[k];
    if (pb) {
      if (rand() < 0.2) delete e.playerNow.band[k];
      else { for (let b = 0; b < 10; b++) { if (rand() < 0.4) { pb.sf[b] = rand() * 2e5; pb.occ[b] = pb.sf[b] * rand() * 1.2; } } }
    }
    const st = e.rentFilt?.[k];
    if (st) { if (rand() < 0.2) delete st.bP; else scale(st.bP, 0.2); if (rand() < 0.2) delete st.lP; else scale(st.lP, 0.2); }
    const L = e.locBands?.[k];
    if (L) { scale(L.rent, rand() < 0.2 ? -1 : 0.3); scale(L.w); if (rand() < 0.1) L.w = zero(L.w.length); }
    const list = e.comps?.[k];
    if (list) {
      if (e.effRentIdx && rand() < 0.1) e.effRentIdx[k] = rand() < 0.5 ? 0 : -1;
      for (const c of list) {
        const r = rand();
        if (r < 0.4) c.m = x.month; else if (r < 0.5) c.m = x.month - 1;
        if (rand() < 0.3) { if (c.r) delete c.r; else c.r = 1; }
        if (rand() < 0.15) delete c.lb;
        if (rand() < 0.3) c.b = Math.floor(rand() * 10);
        if (rand() < 0.3) c.lb = Math.floor(rand() * 10);
        if (rand() < 0.05) c.nb = -c.nb;
        if (rand() < 0.1) c.b = rand() < 0.5 ? -1 : 2.5;
        c.e *= 0.5 + rand(); c.sf = Math.round(c.sf * (rand() * 2));
      }
      if (rand() < 0.1) e.comps[k] = list.slice(0, 1);
    }
  }
}
// a quarter's month; some firms' minds forgotten, with every kind of capital, founder and age
// the player's fund, the liquidating trust's note, firms holding the player's loans
function prepSyndicates(x) {
  const keys = Object.keys(parcels), m = x.month;
  const h0 = Object.values(x.holdings ?? {})[0];
  if (h0) for (let i = 1; i < 5; i++) { const b = keys[i * 151]; x.holdings[b] = { ...structuredClone(h0), bbl: b }; }
  x.syndications = {};
  const bbls = [...Object.keys(x.holdings ?? {}), keys[7], keys[11]];
  for (const b of bbls) {
    if (rand() < 0.15) continue;
    const lpC = 1e6 + rand() * 4e6, called = lpC * (rand() < 0.3 ? 1 : rand());
    const flows = [];
    const u = rand();
    if (u < 0.4) flows.push(m - 30, -called, m - 6, called * 0.3, m - 1, called * (rand() * 1.5));
    else if (u < 0.6) flows.push(m - 20, -called);
    else if (u < 0.8) flows.push(m - 40, -called, m - 20, called * 0.1);
    const w = { bbl: b, investor: rand() < 0.5 ? "Friends and family" : "Local private investors", formedM: m - 40, lpShare: 0.8, lpCommit: lpC, lpCalled: called,
      lpDist: rand() * called, gpIn: called / 4, gpDist: 0, hurdles: rand() < 0.5 ? [0.08] : [0.1, 0.12, 0.18], promotes: [0.2], lpBal: [], gpBal: rand() < 0.3 ? 0 : 3e5,
      lpCap: rand() < 0.1 ? 0 : called, gpCap: called / 4, pending: [0, 4e5, -6e5, 2e6, -3e7][Math.floor(rand() * 5)], tagged: 0, settled: 0, lpFlows: flows };
    w.promotes = w.hurdles.map((_, k) => [0, 0.2, 0.3][k] ?? 0.2);
    w.lpBal = w.hurdles.map(() => (rand() < 0.2 ? 0 : called * (1 + rand())));
    if (rand() < 0.4) w.amFee = 0.0125;
    if (rand() < 0.4) w.devFee = 0.03;
    if (rand() < 0.5) w.pitchIrr = 0.14;
    if (rand() < 0.5) w.pitchDeliverM = m - Math.floor(rand() * 20);
    if (rand() < 0.5) { w.cashNeed = called * (0.5 + rand()); if (rand() < 0.5) w.landIn = 1e5; }
    if (rand() < 0.5) w.pitchNoi = [1e3, 1e5, 1e8][Math.floor(rand() * 3)];
    if (rand() < 0.3) w.flags = ["late"];
    if (rand() < 0.3) w.building = true;
    if (rand() < 0.4) w.sources = rand() < 0.5 ? { ff: lpC * 0.4, local: lpC * 0.6 } : { local: lpC };
    if (rand() < 0.2) w.goneM = m - 1;
    x.syndications[b] = w;
    const h = x.holdings[b];
    if (h && rand() < 0.6) h.deliveredM = m - Math.floor(rand() * 40);
    if (h && rand() < 0.2 && x.developments) { const d0 = Object.values(x.developments)[0]; if (d0) x.developments[b] = { ...d0, bbl: b }; }
  }
  const v = rand();
  if (v < 0.4) delete x.ffNetwork; else x.ffNetwork = { cap: rand() * 1e7 };
  if (rand() < 0.3) x.month -= x.month % 3;
}
function prepReputation(x) {
  const m = x.month, keys = Object.keys(parcels);
  prepSyndicates(x);
  x.exits = []; x.synClosed = [];
  for (let i = 0; i < 12; i++) {
    const bbl = keys[300 + i], soldM = m - Math.floor(rand() * 200), eqIn = 10 ** (5 + rand() * 3);
    const e = { bbl, address: `${i} Main St`, boughtM: soldM - 30, soldM, price: eqIn * 3, basis: eqIn * 2, gain: eqIn, equityIn: eqIn, equityOut: eqIn * [0.3, 0.8, 0.95, 1.2, 2, 3][Math.floor(rand() * 6)] };
    const u = rand();
    if (u < 0.15) delete e.equityIn; else if (u < 0.85) e.irr = rand() < 0.2 ? null : rand() * 0.3 - 0.05;
    if (rand() < 0.2) e.forced = true;
    if (rand() < 0.3) e.planIrr = 0.12;
    x.exits.push(e);
    if (rand() < 0.5) {
      const lpIn = rand() < 0.15 ? 0 : eqIn * 0.7;
      const c = { bbl, address: e.address, investor: "Friends and family", formedM: soldM - 30, closedM: soldM + Math.floor(rand() * 5) - 2, lpIn, lpOut: lpIn * [0.5, 1.1, 2.2][Math.floor(rand() * 3)],
        lpIrr: rand() < 0.2 ? null : rand() * 0.3 - 0.05, gpIn: eqIn * [0.05, 0.3][Math.floor(rand() * 2)], gpOut: eqIn * 0.4 };
      if (rand() < 0.5) c.pitchIrr = 0.14;
      if (rand() < 0.15) c.misconduct = true;
      if (rand() < 0.15) c.recap = true;
      x.synClosed.push(c);
    }
  }
  x.recaps = [{ bbl: keys[301], m: x.exits[1].soldM - 5, value: x.exits[1].price * (rand() < 0.5 ? 0.5 : 2) }];
  x.fundHistory = rand() < 0.5 ? [] : [{ raisedM: m - 150, closedM: m - 20, size: 5e7, called: 4e7, distributed: 4e7 * [0.6, 1.5][Math.floor(rand() * 2)], gpCommit: rand() < 0.5 ? 1e6 : 8e6 }];
  if (rand() < 0.4) x.fundConflicts = [{ m: m - 10, bbl: keys[1], address: "x", fundShare: 0.2, entitled: 0.8, equity: 1e6 }];
  x.sponsor.events = rand() < 0.5 ? [] : [{ m: x.exits[2].soldM, kind: "forced", address: x.exits[2].address, amount: 1e5 }, { m: m - 40, kind: "seized", address: "Nowhere", amount: 2e5 }];
  for (const h of Object.values(x.holdings ?? {})) {
    if (rand() < 0.6) h.boughtM = m - Math.floor(rand() * 60);
    if (rand() < 0.5) h.costBasis *= 0.3 + rand() * 1.5;
    if (!h.loan && rand() < 0.4) h.loan = { product: "x", principal: 3e6, balance: h.costBasis * 0.6, ratePct: 6, spread: 2, ioUntilM: 0, amortYears: 30, maturityM: m + 60, monthlyPmt: 2e4, minDSCR: 1.25, maxLTV: 0.75, sweep: false, cleanQs: 0, originM: h.boughtM };
    const u = rand();
    if (u < 0.6) {
      (x.deedCf ??= {})[h.bbl] = { cf: [h.boughtM, -h.costBasis * 0.4, m - 6, h.costBasis * 0.05, ...(rand() < 0.5 ? [m, 1e5] : [])], from: rand() < 0.2 ? h.boughtM + 1 : h.boughtM, ...(rand() < 0.15 ? { pooled: 1 } : {}) };
    } else if (x.deedCf) delete x.deedCf[h.bbl];
    if (h.loan && rand() < 0.4) h.loan.recourse = true;
    if (rand() < 0.2) h.jv = { partner: "P", share: 0.3, sinceM: m - 20, price: 1e6 };
  }
  // a deed held two years and more at 0.95x its cost: within an appraisal's noise
  const hn = Object.values(x.holdings ?? {})[0];
  if (hn && rand() < 0.4) { hn.boughtM = m - 40; hn.yrApprY = Math.floor(m / 12); hn.yrApprV = 4e6; hn.costBasis = 4e6 / 0.95; delete x.deedCf?.[hn.bbl]; delete hn.jv; }
  // a clean record: every exit a gain, nothing against the firm, so its band can rise
  if (rand() < 0.4) {
    for (const e of x.exits) { e.equityOut = (e.equityIn ?? 1e6) * 2.6; delete e.forced; }
    for (const c of x.synClosed) { delete c.misconduct; c.lpOut = c.lpIn * 2.2; c.lpIrr = 0.3; }
    x.recaps = []; x.fundHistory = []; delete x.fundConflicts; x.sponsor.events = [];
    for (const w of Object.values(x.syndications ?? {})) delete w.flags;
  }
  if (rand() < 0.5) x.nwHistory = [2.5e6, ...x.nwHistory.slice(1), 10 ** (6 + rand() * 3)];
  const bands = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
  const r = rand();
  if (r < 0.25) delete x.reputation;
  else {
    x.reputation = { band: bands[Math.floor(rand() * (rand() < 0.5 ? 3 : 7))], score: 0, rank: 1, of: 2, m: m - 3 };
    if (rand() < 0.5) { x.reputation.pending = bands[Math.floor(rand() * 7)]; x.reputation.pendingQ = Math.floor(rand() * 3); }
    if (rand() < 0.5) x.reputation.held = [{ bbl: "x", eqIn: 1e6, mult: 1.5, years: 3 }];
  }
}
function prepMark(x) {
  const m = x.month, keys = Object.keys(parcels);
  if (rand() < 0.6) prepFund(x);
  prepSyndicates(x);
  for (const h of Object.values(x.holdings ?? {})) {
    if (rand() < 0.2) h.jv = { partner: "P", share: 0.3, sinceM: m - 20, price: 1e6 };
    if (rand() < 0.3 && h.tenants[0]) h.tenants[0].deposit = 5e4;
    if (rand() < 0.3) h.mezz = { product: "mezz", principal: 2e6, balance: rand() < 0.2 ? 0 : 2e6, ratePct: 11, spread: 6, ioUntilM: 0, amortYears: 0, maturityM: m + 24, monthlyPmt: 0, minDSCR: 1, maxLTV: 0.9, sweep: false, cleanQs: 0, originM: 0 };
    if (rand() < 0.4) h.deprYr = rand() * 4e5;
  }
  const rv = x.rivals ?? [];
  x.notes = [];
  for (let i = 0; i < 4; i++) x.notes.push({ id: `n${i}`, bbl: keys[400 + i * 3], address: "x", originator: "x", obligorId: i === 3 ? "gone" : rv[i % Math.max(1, rv.length)]?.id ?? "gone", obligor: "x", face: 5e6,
    ratePct: 7, maturityM: m + 30, perf: rand() < 0.4 ? "performing" : "nonperforming", boughtM: m - 10, basis: 3e6 * (0.5 + rand()), collected: 0, mods: 0 });
  if (rand() < 0.5) x.receivership = [{ from: "Bank", amount: 4e5, payM: m + 6, seizedM: m - 2 }, { from: "Bank", amount: 1e5, payM: m + 6 }];
  if (rand() < 0.5) x.talks = { [keys[9]]: { bbl: keys[9], sellerKind: "estate", sellerName: "x", yourPrice: 1e6, theirPrice: 1.2e6, round: 1, maxRounds: 3, openedM: m - 1, note: "x", agreed: rand() < 0.7, ...(rand() < 0.7 ? { deposit: 3e4 } : {}) } };
  rand(); // (the auction deposit, gone with the auction; the draw is kept so the PREP stream after it does not move)
  if (rand() < 0.4) x.leasingPayables = [{ bbl: keys[3], amount: 4e4, m: m - 1 }];
  if (rand() < 0.3) x.facility = { bbls: [], balance: rand() < 0.2 ? 0 : 3e7, drawn: 3e7, ratePct: 6.5, lender: "x", productId: "x", originM: 0, maturityM: m + 60,
    ioUntilM: 0, amortYears: 30, monthlyPmt: 2e5, minDSCR: 1.25, maxLTV: 0.65, recourse: false };
  if (rand() < 0.4) x.loc.balance = rand() * 2e7;
}
function prepFund(x) {
  const m = x.month, ages = [12, 24, 36, 61, 96, 108, 120, 125, 144, 3, 6, 72];
  const age = ages[Math.floor(rand() * ages.length)], raisedM = m - age;
  const called = 2e7 + rand() * 1e7;
  x.fund = {
    mgmtFee: 0.0125, raisedM, size: 5e7, uncalled: rand() < 0.2 ? 0 : rand() * 2e7, cash: rand() < 0.2 ? 0 : rand() * 3e6,
    flows: { call: called, ...(rand() < 0.7 ? { purchase: -rand() * 3e7 } : {}) }, deedTagged: 0, deedSettled: 0, deedInvested: rand() < 0.5 ? rand() * 1e7 : 0,
    called, distributed: rand() * called * 1.4, promotePaid: 0, prefAccrued: rand() * 2e6, investEndM: raisedM + 60, lifeEndM: raisedM + 120,
    pref: 0.08, promote: 0.2, gpCommit: 1.5e6,
    ...(rand() < 0.5 ? { gpAdvance: rand() * (rand() < 0.3 ? 1e7 : 3e6), advInterest: rand() * 5e5 } : {}),
    ...(rand() < 0.3 ? { ffCommit: 3e6 } : {}), ...(rand() < 0.2 ? { extendedTo: m - 1 } : {}), ...(rand() < 0.1 ? { capReturned: called * 0.5 } : {}),
  };
  for (const h of Object.values(x.holdings ?? {})) { const u = rand(); if (u < 0.3) h.fundOwned = true; else if (u < 0.5) h.fundShare = 0.4; }
  // one mark already on the record: a failed wind-down then costs institutional standing
  if (rand() < 0.4) x.sponsor.events.push({ m: m - 5, kind: "deficiency", address: "x", amount: 1 });
  // an advance over the LPA's cap with no cash and nothing to call: the default
  if (rand() < 0.15) Object.assign(x.fund, { gpAdvance: 1.2e7, advInterest: 1e5, uncalled: 0, cash: 0 });
  if (rand() < 0.2) x.fund.settled = true;
  x.trustNote = rand() < 0.2 ? null : { balance: rand() < 0.3 ? 1e5 : rand() * 3e6, monthly: 2e5, fromM: m - (rand() < 0.2 ? 0 : 1) };
  const rv = x.rivals ?? [], held = Object.keys(x.holdings ?? {});
  x.firmHeldLoans = [];
  for (let i = 0; i < 5 && rv.length; i++) {
    const f = rv[Math.floor(rand() * rv.length)];
    const loanBbl = held.find((b) => x.holdings[b].loan);
    const u = rand();
    const bbl = u < 0.3 && loanBbl ? loanBbl : u < 0.5 && f.bbls.length ? f.bbls[0] : "nowhere" + i;
    if (bbl === loanBbl) x.holdings[bbl].loan.holderFirmId = f.id;
    x.firmHeldLoans.push({ bbl, firmId: rand() < 0.15 ? "gone" : f.id, paid: 0, bal: 1e6 + i, m: m - 5, ...(rand() < 0.4 ? { payoff: 8e5 } : {}) });
  }
}
function prepMinds(x) {
  if (rand() < 0.8) x.month -= x.month % 3;
  const caps = ["pension_sma", "core_open_end", "reit_listed", "reit_nontraded", "value_add_fund", "opportunity_fund", "family_office", "syndicator", "private_operator", "owner_user", "merchant_builder", "developer_owner", "land_fund", "cross_border"];
  for (const f of x.rivals ?? []) {
    if (rand() < 0.5) continue;
    delete f.mind;
    const r = rand();
    if (r < 0.7) f.capital = caps[Math.floor(rand() * caps.length)]; else if (r < 0.85) delete f.capital;
    if (rand() < 0.3) f.founder = rand() < 0.5 ? "Ada Quill" : "Solo";
    if (rand() < 0.3) f.bornM = rand() < 0.5 ? -24 : x.month - 30;
    if (rand() < 0.2) f.fundM = x.month - 50;
    if (rand() < 0.3) f.targetLtv = null;
    if (rand() < 0.2) f.classes = ["office", "retail"];
  }
}
/** The land market moved: its index and seed weight, a district's comps, a class's queue and sigma, the construction desk, an abatement. */
/** Rolls of every shape: leases short and long, in free rent and out, net, gross and on a base-year stop, some defaulted. */
function makeRoll(x, n, sfMax) {
  const sectors = ["finance", "law", "tech", "food", "logistics", "media"], uses = ["office", "retail", "industrial", "multifamily"], recs = ["nnn", "gross", "base"];
  return Array.from({ length: n }, (_, i) => ({
    name: `Tenant ${i}`, sector: sectors[i % sectors.length], credit: i % 3, sf: Math.round(300 + rand() * sfMax), rentPsf: 5 + rand() * 70,
    net: rand() < 0.5, startM: x.month - Math.floor(rand() * 60), endM: x.month + Math.floor(rand() * 120) - 6,
    ...(rand() < 0.3 ? { freeUntilM: x.month + Math.floor(rand() * 14) - 3 } : {}),
    ...(rand() < 0.4 ? { recovery: recs[Math.floor(rand() * 3)] } : {}),
    ...(rand() < 0.3 ? { baseStopPsf: rand() * 20 } : {}),
    ...(rand() < 0.3 ? { use: uses[Math.floor(rand() * 4)] } : {}),
    ...(rand() < 0.08 ? { defaulted: true } : {}),
  }));
}
/** The player's deeds on standing buildings (let, half let, in a gut, ground leased, abated, landmarked, on the market), disclosed rolls on listings and in conversations. */
function prepDeeds(x) {
  const owned = new Set(); for (const r of x.rivals ?? []) for (const b of r.bbls) owned.add(b);
  const built = Object.keys(parcels).filter((b) => parcels[b].class !== "land" && parcels[b].bldgArea > 0 && !owned.has(b));
  const pick = () => built[Math.floor(rand() * built.length)];
  const grades = ["good", "standard", "worn", "obsolete"];
  x.holdings ??= {};
  for (let i = 0; i < 40; i++) {
    const b = pick(), sf = parcels[b].bldgArea;
    if (x.holdings[b]) continue;
    const h = { bbl: b, boughtM: x.month - 10, costBasis: 2e6 + rand() * 4e7, loan: null, condition: grades[Math.floor(rand() * 4)], tenants: makeRoll(x, Math.floor(rand() * 6), sf / 3), cfHistory: [] };
    if (rand() < 0.7) h.condIdx = 0.2 + rand() * 0.75;
    if (rand() < 0.5) h.occ = rand();
    if (rand() < 0.3) h.resRentPsf = 10 + rand() * 40;
    if (rand() < 0.6) h.service = [-1, 0, 1][Math.floor(rand() * 3)];
    if (rand() < 0.4) h.stance = rand() * 3 - 1;
    if (rand() < 0.2) h.stanceBy = { office: rand() - 0.5, multifamily: rand() - 0.5 };
    if (rand() < 0.15) h.landmarked = true;
    if (rand() < 0.6) h.assessed = 1e6 + rand() * 3e7;
    if (rand() < 0.2) h.taxAbate = { pct: rand(), untilM: x.month + Math.floor(rand() * 40) - 10 };
    if (rand() < 0.2) h.programsDone = { systems: x.month - 30 };
    if (rand() < 0.1) h.groundRentOut = { holder: "Ground Co", rentYr: rand() * 5e5, stepPct: 2, startM: 0, endM: 999, lastStepM: 0, price: 1e6 };
    if (rand() < 0.1) h.renovatingUntilM = x.month + Math.floor(rand() * 10) - 3;
    if (rand() < 0.1) { h.groundLeased = true; if (rand() < 0.6) (x.groundLeases ??= {})[b] = { bbl: b, startM: 0, endM: 999, rentYr: rand() * 4e5 - 5e4, stepPct: 2, stepEveryM: 60, lastStepM: 0, tenant: "Lessee" }; }
    if (rand() < 0.4) h.sale = { ask: h.costBasis * 1.2, listedM: x.month - 1 };
    if (rand() < 0.3) h.deliveredM = x.month - Math.floor(rand() * 70);
    if (rand() < 0.1) h.program = { id: "systems", untilM: x.month + 4 };
    if (h.groundRentOut && rand() < 0.5) { h.groundRentOut.resetEveryM = 60 + Math.floor(rand() * 200); h.groundRentOut.lastResetM = x.month - Math.floor(rand() * 100); h.groundRentOut.endM = x.month + Math.floor(rand() * 600); h.groundRentOut.lastStepM = x.month - Math.floor(rand() * 14); }
    x.holdings[b] = h;
  }
  for (const li of x.listings ?? []) {
    const r = parcels[li.bbl];
    if (!r || r.class === "land" || !(r.bldgArea > 0) || rand() < 0.4) continue;
    li.roll = makeRoll(x, Math.floor(rand() * 7), r.bldgArea / 3);
    if (rand() < 0.5) li.occ = rand(); else delete li.occ;
    if (rand() < 0.3) li.resRentPsf = 10 + rand() * 40;
    if (rand() < 0.2) { delete li.roll; li.occ = rand(); }
  }
  for (let i = 0; i < 30; i++) {
    const b = pick();
    (x.approaches ??= {})[b] = { q: 0.5, refused: rand() < 0.3, ...(rand() < 0.8 ? { roll: makeRoll(x, Math.floor(rand() * 5), parcels[b].bldgArea / 3) } : {}),
      ...(rand() < 0.5 ? { occ: rand() } : {}), ...(rand() < 0.4 ? { cond: grades[Math.floor(rand() * 4)] } : {}), ...(rand() < 0.3 ? { condIdx: 0.3 + rand() * 0.6 } : {}) };
  }
  if (rand() < 0.6) x.opsPolicy = { service: [-1, 0, 1][Math.floor(rand() * 3)], plan: 1, ...(rand() < 0.5 ? { stance: rand() * 2 - 1 } : {}) };
  if (rand() < 0.5) for (let i = 0; i < 20; i++) (x.landmarks ??= {})[pick()] = x.month - 5;
  const e = x.econ;
  if (rand() < 0.4 && e.gov?.policy) e.gov.policy.rentCap = { share: rand(), sinceYr: 1960 + Math.floor(rand() * 60) };
}
/** Buildings that have signed new leases: their own rent reads (subjectRent.ts), on this building or an old one on the lot, fresh or months old. */
function prepSubject(x) {
  const e = x.econ, keys = Object.keys(parcels), uses = ["office", "retail", "industrial", "multifamily"];
  const sr = (e.subjRent ??= {});
  for (let i = 0; i < 400; i++) {
    const b = keys[Math.floor(rand() * keys.length)], d = x.built?.[b] ?? parcels[b];
    if (!d || !(d.bldgArea > 0)) continue;
    const by = (sr[b] ??= {});
    for (const k of uses) {
      if (rand() < 0.5) continue;
      by[k] = { y: +((rand() - 0.5) * 0.6).toFixed(5), P: +(0.005 + rand() * 0.02).toFixed(6), m: (x.month ?? 0) - Math.floor(rand() * 48) + (rand() < 0.1 ? 5 : 0),
        yb: rand() < 0.85 ? d.yearBuilt : d.yearBuilt - 10, a: rand() < 0.9 ? Math.round(d.bldgArea) : Math.round(d.bldgArea) + 1 };
    }
  }
}
function prepLenders(x) {
  const e = x.econ, m = x.month, ls = x.lenders ?? [], pick = (a) => a[Math.floor(rand() * a.length)];
  const names = ls.map((l) => l.name);
  for (const l of ls) {
    const r = rand();
    if (r < 0.15) l.capital *= rand() * 0.3 - 0.1;
    else if (r < 0.25) { l.capital = l.book * 0.015; if (rand() < 0.5) l.criticalM = m - 3 - Math.floor(rand() * 3); if (rand() < 0.5) x.bankId = l.id; }
    else if (r < 0.35) l.capital *= 2 + rand() * 3;
    else if (r < 0.45) { l.failedM = m - Math.floor(rand() * 30); if (rand() < 0.6) l.reopenM = Math.floor(rand() * 20); if (rand() < 0.5) l.namedOnly = true; else delete l.namedOnly; }
    if (rand() < 0.3) delete l.namedOnly;
    if (rand() < 0.4) l.lossM = { income: rand() * 2e6, ...(rand() < 0.5 ? { construction: rand() * 1e6 } : {}), ...(rand() < 0.3 ? { junior: rand() * 1e5 } : {}) };
    if (rand() < 0.2) delete l.fundCost;
    if (rand() < 0.2) delete l.bookYield;
    if (rand() < 0.3) { delete l.balEw; if (rand() < 0.5) delete l.lossEw; }
    if (l.dep) {
      if (rand() < 0.2) delete l.dep.rate;
      else if (rand() < 0.4) { l.dep.hist = Array.from({ length: 13 }, () => Math.round(l.dep.total * (0.6 + rand() * 0.8))); l.dep.flowYr = rand() * 0.4 - 0.25; }
    }
    if (rand() < 0.3) l.parentCall = rand() * 2e7;
    if (rand() < 0.3 && l.pitchNoted !== undefined) l.pitchNoted += rand() - 0.5;
    if (rand() < 0.2) delete l.pitchNoted;
    if (rand() < 0.3) l.shutNoted = true;
    if (rand() < 0.3) l.incYr = { interest: rand() * 1e6, funding: rand() * 5e5, losses: rand() * 3e5, opex: rand() * 1e5, tax: 0, ...(rand() < 0.5 ? { writeOffs: rand() * 1e5 } : {}) };
    if (rand() < 0.3) l.incPrevYr = { interest: rand() * 1e7, funding: rand() * 5e6, losses: rand() * 3e6, opex: rand() * 1e6, tax: 0, netIncome: 0, dividends: 0, chargeOffs: rand() * 1e6, ...(rand() < 0.5 ? { writeOffs: rand() * 1e5 } : {}) };
    if (rand() < 0.3) l.chargeOffsYr = rand() * 3e6;
    if (rand() < 0.2) l.capHist = Array.from({ length: 200 }, () => rand() * 0.2);
    if (rand() < 0.3) l.lossWhy = 1;
  }
  if (rand() < 0.4) (x.bankFails ??= []).push({ lender: pick(names), kind: "bank", m: m - 10, book: 1e8, delinq: 0.1, yours: 0 });
  if (rand() < 0.3) x.bankFails = Array.from({ length: 60 }, (_, i) => ({ lender: pick(names), kind: "bank", m: m - i, book: 1e8, delinq: 0.1, yours: 0, ...(rand() < 0.5 ? { reopenedM: m - 1 } : {}) }));
  if (rand() < 0.5) x.receivership = [
    { from: pick(names), amount: rand() * 3e6, payM: m - Math.floor(rand() * 3), seizedM: m - 20, lost: 1e5 },
    { from: pick(names), amount: rand() * 9e5, payM: m + 4 },
    { from: pick(names), amount: rand() * 5e5, payM: m, ...(rand() < 0.5 ? { seizedM: m - 12 } : {}) },
  ];
  if (rand() < 0.4) x.loanCompete = rand() < 0.5 ? {} : { [pick(names)]: { n: 3, sole: 1, gapSum: 0.4, marginSum: 0.9 } };
  if (rand() < 0.3) e.debtShut = rand() < 0.5;
  if (e.nat && rand() < 0.4) e.nat.creditNat = rand() * 1.2;
  if (e.nat && rand() < 0.3) e.nat.recM = rand() < 0.5 ? 3 : 0;
  if (rand() < 0.3) e.panic = { leftM: 3, force: rand() * 1.5 };
  if (rand() < 0.4) x.creditNoted = e.creditIdx + rand() * 0.4 - 0.2; else if (rand() < 0.3) delete x.creditNoted;
  if (rand() < 0.3) x.bankApp = rand() * 1.2; else if (rand() < 0.2) delete x.bankApp;
  if (rand() < 0.3) x.depositCover = rand() < 0.5 ? 2.5 : 1; else if (rand() < 0.3) delete x.depositCover;
  if (rand() < 0.3) { const b = ls.filter((l) => l.kind === "bank"); if (b.length) x.bankId = pick(b).id; }
  if (rand() < 0.3) x.alerts = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, q: m, kind: "swan", tone: "bad", title: "t", body: "b" }));
  // the town's loans: in default, on watch, held by a firm, floating; the firms' lines; the cranes' desks
  for (const c of Object.values(x.cityLoans ?? {})) {
    const r = rand();
    if (r < 0.2) c.status = "workout"; else if (r < 0.35) c.status = "watch";
    if (rand() < 0.1) c.heldBy = "r1";
    if (rand() < 0.2) { c.spread = 2 + rand(); c.cap = { strike: 9, expiresM: m + 24 }; }
    if (rand() < 0.2) c.originM = m - 1;
    if (rand() < 0.2 && names.length) c.lender = pick(names);
  }
  for (const c of Object.values(x.streetLoans ?? {})) {
    if (rand() < 0.15) c.status = pick(["watch", "default"]);
    if (rand() < 0.2) c.originM = m - 1;
    if (rand() < 0.1 && names.length) c.lender = pick(names);
  }
  for (const r of x.rivals ?? []) {
    if (rand() < 0.4 && names.length) { r.lineBal = rand() * 2e7; r.lineBank = pick(names); r.stressMs = Math.floor(rand() * 5); }
  }
  for (const j of x.cityJobs ?? []) {
    if (rand() < 0.3 && names.length) j.lender = pick(names);
    if (rand() < 0.1) j.orphaned = true;
    if (rand() < 0.1) delete j.repudiatedM;
  }
  for (const d of Object.values(x.developments ?? {})) {
    if (rand() < 0.5 && names.length) d.lender = pick(names);
    if (rand() < 0.3) delete d.repudiatedM;
    if (rand() < 0.3) d.bbl = "0" + d.bbl;   // a job on a deed the player does not hold
  }
  // the player's own bank, critical for a quarter with its capital not yet gone (the acquirer takes every deposit),
  // its construction loans on jobs the player does not hold
  const own = ls.find((l) => l.kind === "bank" && !E.parentOf(l.name) && l.namedBook > 0);
  if (own && rand() < 0.3) {
    Object.assign(own, { namedOnly: true, capital: own.namedBook * 0.01, criticalM: m - 5 });
    delete own.failedM; delete own.parentCall;
    x.bankId = own.id;
    for (const d of Object.values(x.developments ?? {})) { d.lender = own.name; delete d.repudiatedM; if (rand() < 0.5) d.bbl = "0" + d.bbl; }
  }
  for (const h of Object.values(x.holdings ?? {})) {
    if (h.loan && rand() < 0.3) { h.loan.arrearsMs = 1; if (rand() < 0.5) (x.workouts ??= {})[h.bbl] = { bbl: h.bbl, lender: h.loan.holder ?? "First Harbor Bank", startM: m - 1, stage: pick(["notice", "foreclosure", "forbearance"]), cause: pick(["arrears", "balloon", "covenant"]), cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 }; }
  }
}
function prepMarket(x) {
  const e = x.econ, r = rand();
  if (r < 0.2) e.landIdx *= 0.6 + rand() * 0.8;
  else if (r < 0.4) { for (const c of Object.values(e.landComps ?? {})) { c.r *= 0.7 + rand() * 0.6; c.w *= rand() * 2; } }
  else if (r < 0.5) delete e.landComps;
  else if (r < 0.6) { delete e.landQueue; delete e.landSigma; }
  else if (r < 0.7) { e.landSeedW = rand() * 3; e.locIdxDevP90 = 0.5 + rand(); }
  else if (r < 0.8 && e.gov?.policy) { e.gov.policy.abate = { pct: rand() * 0.8, years: 1 + Math.floor(rand() * 15) }; e.govStamp = (e.govStamp ?? 0) + 1; }
  if (rand() < 0.3) for (const k of Object.keys(e.rentIdx ?? {})) e.rentIdx[k] *= 0.6 + rand() * 0.8;
  if (rand() < 0.2) e.costIdx *= 0.8 + rand() * 0.5;
}
// growth poles on real blocks (an anchor's campus is the biggest lot on its pole's block); some towns keep their own
function prepPoles(x) {
  if ((x.poles?.length ?? 0) >= 2 && rand() < 0.5) return;
  const blocks = [...new Set(Object.values(parcels).map((r) => r.block))];
  x.poles = [0, 1, 2].map(() => ({ cx: rand() * 400, cy: rand() * 400, r: 300, drift: 0, level: -4 + 10 * rand(), name: blocks[Math.floor(rand() * blocks.length)] }));
}
function prepLots(x) {
  const keys = Object.keys(parcels), pick = () => keys[Math.floor(rand() * keys.length)];
  const cls = ["office", "retail", "multifamily", "industrial", "land"];
  x.built ??= {}; x.landAdj ??= {}; x.blockD ??= {};
  for (let i = 0; i < 40; i++) {
    const b = pick(), r = parcels[b];
    switch (i % 10) {
      case 0: x.landAdj[b] = 0.5 + rand(); break;
      case 1: x.blockD[r.block] = rand() * 30 - 15; if (rand() < 0.5) (x.blockA ??= {})[r.block] = rand() * 10 - 5; break;
      case 2: (x.zoneAdj ??= {})[r.district] = 0.8 + rand() * 0.6; break;
      case 3: (x.variance ??= {})[b] = +(rand() * 2).toFixed(2); break;
      case 4: (x.landmarks ??= {})[b] = x.month; break;
      case 5: (x.zoneUse ??= {})[b] = "C6-4"; break;
      case 6: (x.specOf ??= {})[b] = rand(); break;
      case 7: {
        const fl = 1 + Math.floor(rand() * 30);
        x.built[b] = { class: cls[i % 5], bldgArea: Math.round(r.lotArea * (0.5 + rand() * 8)), floors: fl, yearBuilt: 2000 + Math.floor(rand() * 20),
          ...(rand() < 0.5 ? { mix: { retail: 0.2, office: 0.5, multifamily: 0.3 } } : {}), ...(rand() < 0.3 ? { buildSpec: rand() } : {}),
          ...(rand() < 0.3 ? { product: "strip", draw: 40 + rand() * 40 } : {}) };
        break;
      }
      case 8: {
        // a site: a parent and up to three lots of its block
        const kids = keys.filter((k) => k !== b && parcels[k].block === r.block).slice(0, 1 + Math.floor(rand() * 3));
        for (const k of kids) (x.merged ??= {})[k] = b;
        break;
      }
      case 9: {
        // a cleared site of two blocks, big enough for an anchored centre (its trade-area draw, value.ts stampTradeDraw)
        if (rand() < 0.5) {
          const lots = keys.filter((k) => parcels[k].block === "55" || parcels[k].block === "109").sort((a, c) => parcels[c].lotArea - parcels[a].lotArea);
          if (lots.length > 1) {
            for (const k of lots.slice(1)) (x.merged ??= {})[k] = lots[0];
            x.built[lots[0]] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 };
          }
        }
        // a centre on one of the player's deeds, its anchor open or gone
        const hb = Object.keys(x.holdings ?? {})[0];
        if (!hb) break;
        const t = x.holdings[hb].tenants?.[0];
        x.built[hb] = { class: "retail", bldgArea: 30000, floors: 1, yearBuilt: 2001, draw: 77, anchors: t && rand() < 0.7 ? [t.name] : ["Nobody"] };
        if (t && rand() < 0.5) t.endM = x.month - 1;
        break;
      }
    }
  }
}
// --skip a,b: every step but these (CI replays the whole-town readers, which cost ~6x a step, on fewer states)
const SKIP = new Set(arg("--skip", "").split(",").filter(Boolean));
// --shard i/n: every n-th of those steps, from the i-th (CI runs the replay as parallel jobs, RUST_PORT_PLAN.md)
const [SHARD_I, SHARD_N] = arg("--shard", "0/1").split("/").map(Number);
if (!(SHARD_N >= 1 && SHARD_I >= 0 && SHARD_I < SHARD_N)) { console.error(`rs-step: --shard ${arg("--shard")} is not i/n with 0 <= i < n`); process.exit(1); }
// steps whose port waits on a piece another session owns: replayed only when named (--steps), listed on every run
const PENDING = {};
// --prep-only: only the replays a step's PREP made (a step whose real states reach a stub)
const PREP_ONLY = process.argv.includes("--prep-only");
const STEPS = arg("--steps", Object.keys(ALL).filter((k) => !PENDING[k]).join(",")).split(",").filter((k) => !SKIP.has(k)).filter((_, j) => j % SHARD_N === SHARD_I);
const FUZZ = Number(arg("--fuzz", 8));
/**
 * The scalars of s.econ a step keeps at the game's own values when the rest are jittered. The households'
 * month draws movers by how pay here buys against the nation's (households.ts hereRel, cubed): a pay or
 * price index scaled toward zero makes that ratio hundreds, and both engines then build a register of
 * millions and run out of memory. The ratio's inputs stay real; everything else the step reads is jittered.
 */
/**
 * A step's arguments, read off the state it runs on (TypeScript gets them as an object, Rust as JSON after the
 * step's name and a \u0002). claimJobAll: sites the register's owners hold and lots on the tape, each with a scheme
 * dev.ts underwriteDevelopment wrote and a builder to claim it, some next to the player, some with a deposit paid.
 */
const ARGS = {
  // sim.ts holdingsMonth and debtClaims: no memo of the line as they start; debtClaims the line at the month's opening
  holdingsMonth: () => ({ locMemo: null }),
  debtClaims: (x) => ({ drawnAtOpen: drawnAtOpenOf(x), locMemo: null }),
  claimJobAll: (x) => {
    const firms = (x.rivals ?? []).filter((r) => r.failedM === undefined && E.mindOf(x, r).build !== "none");
    if (!firms.length) return [];
    const sites = [...Object.keys(x.streetDeedHolder ?? {}).slice(0, 30), ...x.listings.map((l) => l.bbl), ...(x.rivals ?? []).flatMap((r) => r.bbls)]
      .filter((b, k, a) => a.indexOf(b) === k && !x.holdings[b])
      .map((b) => E.resolveRec(parcels, x, b)).filter((rec) => rec && rec.lotArea > 2500 && (rec.class === "land" || !(rec.bldgArea > 0)));
    const out = [];
    const keys = ["landBasis", "costTotal", "ltc", "ltcMax", "commitment", "contingency", "ratePct", "equity", "pointsCost", "months", "exitYield", "stabNoi", "sf", "floors"];
    for (let k = 0; k < sites.length && out.length < 8; k++) {
      const rec = sites[(k * 7) % sites.length];
      if (out.some((o) => o.bbl === rec.bbl)) continue;
      const use = permittedUse(E, rec, x.econ, ["office", "multifamily", "retail", "industrial"]);
      if (!use) continue;
      const top = E.maxFloorsFor(rec, 0.6, use);
      const floors = Math.max(1, Math.floor(top * [1, 0.5, 0.25][k % 3]));
      let u;
      try { u = E.underwriteDevelopment(x, parcels, rec.bbl, use, floors, 0.6); } catch { continue; }
      const plan = u?.plan;
      if (!plan || !keys.every((q) => Number.isFinite(plan[q]))) continue;
      out.push({ bbl: rec.bbl, use, sf: plan.sf, floors: plan.floors, deliverM: x.month + plan.months, near: k % 3 === 0,
        firm: firms[k % firms.length].id, deposit: k % 4 === 1 ? Math.round(plan.landBasis * 0.1) : 0, plan });
    }
    return JSON.parse(JSON.stringify(out));
  },
};
// holdingsMonth: a jittered locIdxMeanBy makes every building's opex NaN, and a NaN on the month's books is a separate gap
// (fund.rs `add` puts a NaN line back to 0 on the next amount, where TypeScript keeps NaN; RUST_PORT_PLAN.md)
const REAL = { holdingsMonth: ["locIdxMeanBy"], tickHouseholdRegister: ["wageIdx", "natWageIdx", "cpi", "natCpi", "priceLevel", "fiscalRel", "bsMigPull", "population"] };
let lcg = 0x2545f491;
const rand = () => ((lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0) / 4294967296);
/** Scales every number held directly on `o` (an object or an array) and on what is `depth` levels under it. */
function jitter(o, depth) {
  if (!o || typeof o !== "object" || o.__ta) return;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) o[k] = rand() < 0.15 ? v : v * (rand() * 4 - 1) + (v === 0 && rand() < 0.3 ? rand() - 0.5 : 0);
    else if (depth > 0) jitter(v, depth - 1);
  }
}

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const reviver = (_k, v) => {
  if (v && typeof v === "object" && typeof v.__ta === "string" && typeof v.b64 === "string") {
    const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new globalThis[v.__ta](u8.buffer);
  }
  return v;
};

/** Every difference between two values, keys compared as sets; at most `max` listed. */
/** JSON.stringify writes -0 as 0, and the TypeScript return is read through it; serde writes "-0.0". Read the Rust return the same way. */
const noNegZero = (_k, v) => (Object.is(v, -0) ? 0 : v);
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  // a typed column, element by element: a NaN is a NaN whatever its payload bits (V8 and Rust write
  // different ones, and no JavaScript value can tell them apart)
  if (a?.__ta && b?.__ta && a.b64 !== b.b64 && a.__ta === b.__ta) {
    const x = reviver("", a), y = reviver("", b);
    if (x.length !== y.length) { out.push(`${path}: length ${x.length} vs ${y.length}`); return; }
    for (let i = 0; i < x.length && out.length < max; i++) if (!Object.is(x[i], y[i])) out.push(`${path}[${i}]: ${x[i]} (TypeScript) vs ${y[i]} (Rust)`);
    return;
  }
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, +(process.env.RS_DIFF_W ?? 60))} vs ${JSON.stringify(b)?.slice(0, +(process.env.RS_DIFF_W ?? 60))}`); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
// the parcel table, handed to Rust once (state::PARCELS)
const PARCELS_TEXT = JSON.stringify(parcels);
{ const n = rs.parcels_load(PARCELS_TEXT); if (String(n).startsWith("error")) { console.error(`rs-step: parcels_load: ${n}`); process.exit(1); } }
// ...and the lot adjacency (state::ADJACENCY), which a firm's scheme assembles on
{ const n = rs.adjacency_load(JSON.stringify(adjacency ?? null)); if (String(n).startsWith("error")) { console.error(`rs-step: adjacency_load: ${n}`); process.exit(1); } }
/** The player buys the largest vacant lot its purse carries and builds the tallest job that pencils on it, gc unsigned (tickContractors tenders it). */
function breakGround(g) {
  const lots = g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
    .filter((x) => x.rec?.class === "land" && !(x.rec.bldgArea > 0) && x.rec.lotArea > 4000 && x.l.ask < g.cash * 0.3)
    .sort((a, b) => b.rec.lotArea - a.rec.lotArea);
  for (const x of lots.slice(0, 6)) {
    const pr = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, "cash", false, 1);
    if (pr.err || !pr.s.holdings[x.l.bbl]) continue;
    const rec = E.resolveRec(parcels, pr.s, x.l.bbl);
    const use = permittedUse(E, rec, pr.s.econ, ["office", "multifamily", "retail"]);
    if (!use) continue;
    for (let fl = E.maxFloorsFor(rec, 0.6, use); fl >= 1; fl--) {
      const st = E.startDevelopment(pr.s, parcels, x.l.bbl, use, fl, 0.6, "gmp");
      if (!st.err) return st.s;
    }
  }
  return g;
}
let checked = 0, bad = 0;
const bench = [];
for (const seed of SEEDS) {
  // a purse that can break ground, so the months carry a player's job (tickContractors awards it, other steps read it)
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (m > 0 && !Object.keys(g.developments ?? {}).length) g = breakGround(g);
    const base = JSON.stringify(g, replacer);
    // RS_BENCH=n: on the last state, each step's own time in TypeScript and in Rust (WebAssembly), n runs on
    // fresh copies, the reading and copying of the state taken out of both
    // RS_DUMP=<dir>: the last state and the parcel table, for engine-rs's step-bench (natively, or under a profiler)
    if (process.env.RS_DUMP && m === MONTHS) {
      const { mkdirSync, writeFileSync } = await import("node:fs");
      mkdirSync(process.env.RS_DUMP, { recursive: true });
      writeFileSync(`${process.env.RS_DUMP}/state-${seed}-${g.month}.json`, base);
      writeFileSync(`${process.env.RS_DUMP}/parcels.json`, JSON.stringify(parcels));
    }
    if (process.env.RS_BENCH && m === MONTHS) {
      const n = Number(process.env.RS_BENCH), clock = (fn) => { const t = performance.now(); fn(); return performance.now() - t; };
      for (const step of STEPS) {
        // the copies are read before the clock starts
        const copies = Array.from({ length: n }, () => JSON.parse(base, reviver));
        const ts = clock(() => { for (const x of copies) ALL[step](x); });
        // the copy of the state each run starts from is taken out too ("__clone")
        const rsN = clock(() => rs.state_step_n(step, base, n)) - clock(() => rs.state_step_n("__clone", base, n));
        bench.push({ seed, month: g.month, step, ts: ts / n, rs: rsN / n });
      }
    }
    for (let f = 0; f <= FUZZ; f++) {
    if (PREP_ONLY && !(f > 0 && f % 2 === 1)) continue;
    let text = base;
    if (f > 0) {
      const x = JSON.parse(base);
      // the month and the seed are kept: they are keys and clocks, not quantities
      const { month, seed } = x;
      jitter(x, 0); jitter(x.econ, 1); jitter(x.economy, 1);
      // the appraisers' books (tickApprLag): a class, then its marks
      jitter(x.apprLag, 1); jitter(x.apprCheck, 2);
      x.month = month; x.seed = seed;
      text = JSON.stringify(x);
    }
    for (const step of STEPS) {
      const t0 = performance.now();
      let text1 = text;
      if (f > 0 && PREP[step] && f % 2 === 1) { const x = JSON.parse(text); PREP[step](x); text1 = JSON.stringify(x); }
      // inputs a step reads at their real values (a jittered one builds a world no engine can hold, below)
      if (f > 0 && REAL[step]) { const x = JSON.parse(text1), b = JSON.parse(base); for (const k of REAL[step]) { if (k in b.econ) x.econ[k] = b.econ[k]; else delete x.econ[k]; } text1 = JSON.stringify(x); }
      const ts = JSON.parse(text1, reviver);
      let ret;
      // a jittered state the TypeScript refuses (sfc.transfer throws on a non-finite amount) is not a replay
      const args = ARGS[step] ? ARGS[step](JSON.parse(text1, reviver)) : undefined;
      try { ret = ALL[step](ts, args); } catch (err) { threw[step] = (threw[step] ?? 0) + 1; if (!f) throw err; continue; }
      const after = JSON.stringify(ts, replacer);
      const want = JSON.parse(after);
      // a replay where the step left the state as it found it proves nothing about it: count the ones that moved it
      if (after !== text1) moved[step] = (moved[step] ?? 0) + 1;
      // RS_COVER=1: which kinds of news the step wrote, to see the branches a replay reached
      if (process.env.RS_COVER) { const n0 = JSON.parse(text1).news?.[0]; for (const n of ts.news ?? []) { if (n0 && n.q === n0.q && n.text === n0.text) break; const k = `${step}: ${String(n.text).split(/ [·,]/)[0].slice(0, 40)}`; cover[k] = (cover[k] ?? 0) + 1; } }
      const [got, gotRet] = rs.state_step(args === undefined ? step : `${step}\u0002${JSON.stringify(args)}`, text1).split("\u0001");
      // tickSplits writes the Rust table: the next replay starts from the city's
      if (step === "tickSplits") rs.parcels_load(PARCELS_TEXT);
      if (got.startsWith("error: ")) { console.error(`FAIL  seed ${seed} month ${g.month} ${step}: ${got}`); process.exit(1); }
      const out = [];
      diff(want, JSON.parse(got), "$", out, +(process.env.RS_DIFF_N ?? 12));
      // ...and what the step returned, where it returns something
      if (ret !== undefined || gotRet !== undefined) diff(ret === undefined ? null : JSON.parse(JSON.stringify(ret)), gotRet === undefined ? null : JSON.parse(gotRet, noNegZero), "return", out);
      checked++; ran[step] = (ran[step] ?? 0) + 1;
      spent[step] = (spent[step] ?? 0) + performance.now() - t0;
      if (READERS.has(step)) {
        (retSeen[step] ??= new Set()).add(gotRet);
        // RS_COVER=1: which of a reader's rarer fields its answers carried
        if (process.env.RS_COVER) for (const f of ["tradeDraw", "retailDraw", "zoneDist\":\"C6-4", "buildSpec"]) if (gotRet?.includes(f)) cover[`${step}: ${f}`] = (cover[`${step}: ${f}`] ?? 0) + 1;
      }
      if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month}${f ? ` fuzz ${f}` : ""} ${step}:\n        ${out.join("\n        ")}`); }
      // RS_FAILDUMP=<dir>: the state a failing replay started from, to replay it alone (state-step.mjs)
      if (out.length && process.env.RS_FAILDUMP) {
        const { mkdirSync, writeFileSync } = await import("node:fs");
        mkdirSync(process.env.RS_FAILDUMP, { recursive: true });
        writeFileSync(`${process.env.RS_FAILDUMP}/${step}-${seed}-${g.month}-${f}.json`, text1);
      }
    }
    }
  }
  console.log(`ok    seed ${seed}: ${STEPS.length} step(s) on ${MONTHS + 1} states, each also ${FUZZ} times jittered`);
}
if (bench.length) {
  console.log("      bench (ms a run on the last state; TypeScript, Rust in WebAssembly, ratio):");
  for (const b of bench) console.log(`      bench seed ${b.seed} month ${b.month} ${b.step}: ${b.ts.toFixed(3)} ${b.rs.toFixed(3)} ${(b.ts / Math.max(1e-6, b.rs)).toFixed(1)}x`);
}
if (process.env.RS_COVER) for (const [k, n] of Object.entries(cover).sort()) console.log(`      cover ${k}: ${n}`);
for (const [k, why] of Object.entries(PENDING)) console.log(`      pending ${k}: ${why}`);
// a step that never moved a state was never tested
for (const step of STEPS) {
  console.log(`      ${step}: moved the state in ${moved[step] ?? 0} of ${ran[step] ?? 0} replays${threw[step] ? ` (${threw[step]} jittered states refused by the TypeScript, not replayed)` : ""}, ${((spent[step] ?? 0) / 1000).toFixed(1)} s`);
  if (READERS.has(step)) { const k = retSeen[step]?.size ?? 0; console.log(`      ${step}: ${k} different answers`); if (k < 2) { console.error(`FAIL  ${step} gave one answer on every state: the replay proves nothing about it`); bad++; } continue; }
  if (!moved[step]) { console.error(`FAIL  ${step} never moved a state: the replay proves nothing about it`); bad++; }
}
if (bad) { console.error(`rs-step: ${bad} of ${checked} replays differ`); process.exit(1); }
console.log(`rs-step: ${STEPS.join(", ")} in Rust leave every value as TypeScript does (${checked} replays)`);
