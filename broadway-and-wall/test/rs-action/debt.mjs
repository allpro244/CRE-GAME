// THE PLAYER'S ACTIONS IN RUST, the player's debt: the line, loans, the facility, workouts, notes, the private desk
// and their quotes (engine-rs actions/debt.rs, quotes.rs): this module's entries in test/rs-action.mjs's ACTIONS,
// with their states' preps.
import { ACTIONS, bbls, E, parcels, pick, rand } from "./common.mjs";

export default {
  // credit.ts: the line drawn (nothing, a little, what is left, too much) and paid down
  drawLoc: {
    ts: (s, a) => E.drawLoc(s, parcels, ...a),
    cases: (s) => { const av = E.locAvailable(s, parcels); return [[0], [-5e4], [NaN], [5e4], [Math.max(1, av * 0.5)], [av], [av + 1e5], [1e12]]; },
    prep: (x) => { const u = rand(); if (u < 0.3) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; else if (u < 0.5) x.loc.balance = (x.loc.balance ?? 0) + 5e6; if (rand() < 0.3) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e5 }] }; },
  },
  // debt.ts payOffLoan: every deed, one not held; the player flush or not, a deed pledged to the facility, a JV
  // partner, a mezz behind the senior, a penalty, a balance already zero, a fund deed near its advance cap
  payOffLoan: {
    ts: (s, a) => E.payOffLoan(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => {
      const hs = Object.values(x.holdings ?? {});
      const u = rand();
      if (u < 0.3) x.cash = 5e8; else if (u < 0.5) x.cash = 1e4;
      hs.forEach((h, i) => {
        if (!h.loan) return;
        const v = rand();
        if (v < 0.15) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
        else if (v < 0.3) h.mezz = { ...h.loan, holder: "Cordage Debt Partners", balance: 3e5, principal: 3e5, recourse: false, monthlyPmt: 3000 };
        else if (v < 0.4) h.loan.balance = 0;
        if (rand() < 0.4) { h.loan.prepay = ["open", "stepdown", "yieldmaint"][Math.floor(rand() * 3)]; h.loan.prepayUntilM = x.month + 24; }
        if (i === 0 && rand() < 0.2) x.facility = { bbls: [h.bbl], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
      });
      if (rand() < 0.15 && hs[1]?.loan) { delete hs[1].loan; hs[1].loan = null; }
    },
  },
  // debt.ts paydownLoan: each deed by nothing, a bad amount, a little, half, and the whole balance; the payOffLoan
  // states, and covenants breached (a sweep on, months in breach) that a smaller loan may cure
  paydownLoan: {
    ts: (s, a) => E.paydownLoan(s, parcels, ...a),
    cases: (s) => [...Object.values(s.holdings ?? {}).flatMap((h) => { const b = h.loan?.balance ?? 1e6; return [[h.bbl, 0], [h.bbl, NaN], [h.bbl, 1e5], [h.bbl, b * 0.5], [h.bbl, b * 0.95], [h.bbl, b]]; }), ["9999999999", 1e5]],
    prep: (x) => {
      ACTIONS.payOffLoan.prep(x);
      for (const h of Object.values(x.holdings ?? {})) if (h.loan && rand() < 0.5) { h.loan.dscrFail = rand() < 0.6; h.loan.breachMs = Math.floor(rand() * 4); h.loan.sweep = true; h.loan.cleanQs = 1; }
    },
  },
  // debt.ts refinance: each deed onto every sheet (and an unknown id, which reads as the first), at full, half and
  // no leverage; the payOffLoan states (JV, mezz, the facility, penalties), the player short of cash and line, a
  // workout open, the standing marked (sheets shut), the same note again (the no-op refusal)
  refinance: {
    ts: (s, a) => E.refinance(s, parcels, ...a),
    cases: (s) => {
      const ids = ["harbor", "savings", "savings25", "pelican", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed", "ashford", "bowline", "cordage", "mezz", "land", "tideLand", "nope"];
      const out = [];
      for (const h of Object.values(s.holdings ?? {})) {
        for (const id of ids) out.push([h.bbl, id]);
        if (h.loan) { out.push([h.bbl, h.loan.product, 0.5]); out.push([h.bbl, h.loan.product, 1]); out.push([h.bbl, "harbor", 0.05]); }
      }
      out.push(["9999999999", "harbor"]);
      return out;
    },
    prep: (x) => {
      ACTIONS.payOffLoan.prep(x);
      if (rand() < 0.3) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e9 }; }
      for (const h of Object.values(x.holdings ?? {})) {
        if (h.loan && rand() < 0.3) { h.loan.originM = x.month - Math.floor(rand() * 3); h.loan.maturityM = x.month + 120; }
        if (rand() < 0.15) x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } };
      }
      if (rand() < 0.2) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }, { m: x.month - 1, kind: "seized", address: "2 Main St", amount: 1e6 }] };
    },
  },
  // facility.ts openFacility: the deeds pledged in pairs and all together (one held, one not), onto every desk and
  // one that writes no facility, at full, a tenth and no leverage; a facility already live (refinanced), the
  // accelerating desk, mezz and workouts on the deeds, the player short of cash and line, the window shut
  openFacility: {
    ts: (s, a) => E.openFacility(s, parcels, ...a),
    cases: (s) => {
      const hs = Object.keys(s.holdings ?? {});
      const pools = [hs, hs.slice(0, 2), hs.slice(1), [hs[0], "9999999999"]].filter((x) => x.length);
      const ids = ["harbor", "savings", "pelican", "conduit", "harborFloat", "agencyArm", "bowline", "cordage"];
      const out = [];
      for (const pool of pools) for (const id of ids) out.push([pool, id]);
      if (hs.length) { out.push([hs, "harbor", 0.5]); out.push([hs, "savings", 0]); out.push([hs, "pelican", 0.01]); }
      return out;
    },
    prep: (x) => {
      ACTIONS.payOffLoan.prep(x);
      const hs = Object.values(x.holdings ?? {});
      if (rand() < 0.3) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e9 }; }
      if (rand() < 0.25 && hs.length >= 2) x.facility = { bbls: [hs[0].bbl, hs[1].bbl], balance: 2e6 * rand(), drawn: 2e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true, ...(rand() < 0.4 ? { accelM: x.month - 1 } : {}) };
      for (const h of hs) if (rand() < 0.15) x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } };
      if (rand() < 0.2) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }, { m: x.month - 1, kind: "seized", address: "2 Main St", amount: 1e6 }] };
    },
  },
  // a live facility on two or three of the deeds (the states the facility actions need): balance, breach, sweep,
  // arrears, acceleration and a notice, a desk shut by the sponsor's record, the player short of cash and line
  facilityState: (x) => {
    const hs = Object.values(x.holdings ?? {});
    if (hs.length < 2 || rand() < 0.1) return;
    const bbls = hs.slice(0, rand() < 0.5 ? 2 : 3).map((h) => h.bbl);
    for (const b of bbls) { x.holdings[b].loan = null; x.holdings[b].mezz = null; }
    const u = rand();
    x.facility = { bbls, balance: u < 0.1 ? 0 : 1e6 + 4e6 * rand(), drawn: 5e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month + (rand() < 0.5 ? 6 : 0), amortYears: 30, monthlyPmt: 25e3, minDSCR: 1.2 + rand(), maxLTV: 0.3 + 0.5 * rand(), recourse: true };
    if (rand() < 0.4) { x.facility.breachedSince = x.month - 3; x.facility.sweep = true; }
    if (rand() < 0.2) x.facility.arrearsMs = 1;
    if (rand() < 0.2) x.facility.noticedM = x.month - 1;
    if (rand() < 0.2) x.facility.accelM = x.month - 1;
    if (rand() < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: rand() < 0.5 ? 1e9 : 0 }; }
  },
  // facility.ts releaseFromFacility: each deed (pledged or not) out of the pool
  releaseFromFacility: {
    ts: (s, a) => E.releaseFromFacility(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => ACTIONS.facilityState(x),
  },
  // facility.ts refinanceFacility: the pool onto every facility desk (and one that writes none) at full, a tenth and
  // no leverage
  refinanceFacility: {
    ts: (s, a) => E.refinanceFacility(s, parcels, ...a),
    cases: () => [...["harbor", "savings", "pelican", "conduit", "harborFloat", "agencyArm", "bowline", "cordage"].map((id) => [id]), ["harbor", 0.5], ["savings", 0], ["pelican", 0.01], ["harborFloat", 2]],
    prep: (x) => { ACTIONS.facilityState(x); if (rand() < 0.2) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }, { m: x.month - 1, kind: "seized", address: "2 Main St", amount: 1e6 }] }; },
  },
  // facility.ts repayFacility: nothing, a little, half, all and more; from cash, or the line too
  repayFacility: {
    ts: (s, a) => E.repayFacility(s, a[0], parcels, a[1]),
    cases: (s) => { const b = s.facility?.balance ?? 1e6; return [0, -5, NaN, 1e4, b / 2, b, b * 3].flatMap((v) => [[v, false], [v, true]]); },
    prep: (x) => ACTIONS.facilityState(x),
  },
  // default files on the deeds (the states the workout actions need): each cause and stage, a junior file on a mezz,
  // an ask already spent or an extension already given, arrears, default flags, the player short of cash and line
  workoutState: (x) => {
    const hs = Object.values(x.holdings ?? {});
    x.workouts = {};
    for (const h of hs) {
      if (rand() < 0.15) continue;
      const junior = rand() < 0.2;
      if (junior) h.mezz = { ...(h.loan ?? {}), product: "mezz", holder: "Cordage Debt Partners", balance: 3e5 + 5e5 * rand(), principal: 8e5, ratePct: 11, monthlyPmt: 3000, maturityM: x.month + (rand() < 0.5 ? -3 : 30), originM: x.month - 30, arrearsMs: Math.floor(rand() * 4) };
      else if (!h.loan && rand() < 0.5) continue;
      const L = junior ? h.mezz : h.loan;
      if (L && rand() < 0.3) L.dflt = true;
      if (L && rand() < 0.15) L.extensions = 1;
      if (L && rand() < 0.3) L.arrearsMs = Math.floor(rand() * 5);
      x.workouts[h.bbl] = { bbl: h.bbl, lender: junior ? "Cordage Debt Partners" : "First Harbor Bank", startM: x.month - 2, stage: pick(["notice", "forbearance", "foreclosure"]), cause: pick(["balloon", "covenant", "arrears"]), ...(junior ? { junior: true } : {}), cure: 1e5, decideM: x.month + 4, asks: rand() < 0.2 ? 1 : 0, missedMs: 0, ...(rand() < 0.3 ? { accrued: 2e4 * rand() } : {}), ...(rand() < 0.3 ? { servicing: rand() < 0.5 } : {}) };
    }
    const u = rand();
    if (u < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: 1e9 }; } else if (u < 0.5) x.cash = 5e8;
    if (rand() < 0.25) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }] };
  },
  // workout.ts serviceWorkout: each deed's file paid or stopped
  serviceWorkout: {
    ts: (s, a) => E.serviceWorkout(s, a[0], a[1], parcels),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].flatMap((b) => [[b, true], [b, false]]),
    prep: (x) => ACTIONS.workoutState(x),
  },
  // workout.ts cureWorkout: each deed's file cured
  cureWorkout: {
    ts: (s, a) => E.cureWorkout(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => ACTIONS.workoutState(x),
  },
  // workout.ts requestForbearance: each deed's file extended (or refused)
  requestForbearance: {
    ts: (s, a) => E.requestForbearance(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => ACTIONS.workoutState(x),
  },
  // workout.ts deedInLieu: each deed's keys handed back on its file (a loss or none, mezz behind, a ground lease)
  deedInLieu: {
    ts: (s, a) => E.deedInLieu(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => { ACTIONS.workoutState(x); for (const h of Object.values(x.holdings ?? {})) if (h.loan && rand() < 0.4) h.loan.balance *= 1 + 3 * rand(); },
  },
  // notes on the firms' buildings (the states the note desk needs): desks' offers to buy, notes held (performing or
  // not, filed, restructured once, privately originated), the obligor flush or broke or failed, the book full
  noteState: (x) => {
    const rs = (x.rivals ?? []).filter((r) => r.bbls?.length);
    x.noteOffers = []; x.notes = x.notes ?? [];
    for (let k = 0; k < 4 && rs.length; k++) {
      const r = pick(rs), bbl = pick(r.bbls), face = 5e5 + 4e6 * rand();
      const perf = rand() < 0.5 ? "performing" : "nonperforming";
      x.noteOffers.push({ id: `O${k}`, bbl, address: `${k} Test St`, lender: "First Harbor Bank", obligorId: r.id, obligor: r.name, face, ratePct: 5 + 4 * rand(), maturityM: x.month + 6 + Math.floor(30 * rand()), perf, askPct: 0.4 + 0.6 * rand(), cure: 0.3, offeredM: x.month, expiresM: x.month + 3, why: "" });
      x.notes.push({ id: `T${k}`, bbl, address: `${k} Note St`, originator: "First Harbor Bank", obligorId: r.id, obligor: r.name, face, ratePct: 5 + 4 * rand(), maturityM: x.month + 6 + Math.floor(30 * rand()), perf, boughtM: x.month - 3, basis: face * 0.6, collected: 0, mods: rand() < 0.2 ? 1 : 0, ...(rand() < 0.2 ? { filedM: x.month - 1, saleM: x.month + 6 } : {}), ...(rand() < 0.2 ? { privateOriginated: true } : {}) });
      if (rand() < 0.3) r.cash = rand() < 0.5 ? 0 : 5e7;
      if (rand() < 0.1) r.failedM = x.month - 1;
    }
    const u = rand();
    if (u < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: 1e9 }; } else if (u < 0.45) x.cash = 5e8;
  },
  buyNote: { ts: (s, a) => E.buyNote(s, parcels, ...a), cases: (s) => [...(s.noteOffers ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  modifyNote: { ts: (s, a) => E.modifyNote(s, parcels, ...a), cases: (s) => [...(s.notes ?? []).map((n) => [n.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  fileOnNote: { ts: (s, a) => E.fileOnNote(s, parcels, ...a), cases: (s) => [...(s.notes ?? []).map((n) => [n.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  sellNote: { ts: (s, a) => E.sellNote(s, parcels, ...a), cases: (s) => [...(s.notes ?? []).map((n) => [n.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  // read only: what the street would pay for a note, and who (the note is the argument)
  noteBid: { read: true, refused: (r) => !r.buyer, ts: (s, a) => E.noteBid(s, parcels, ...a), cases: (s) => (s.notes ?? []).map((n) => [n]), prep: (x) => ACTIONS.noteState(x) },
  // notes.ts discountedPayoff (and the read-only payoffQuote): each deed's defaulted senior retired below par; desks
  // pressed for capital, a firm that bought the loan
  discountedPayoff: {
    ts: (s, a) => E.discountedPayoff(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => {
      ACTIONS.workoutState(x);
      for (const l of x.lenders ?? []) if (rand() < 0.4) l.capital *= 0.1 + 0.5 * rand();
      const h = Object.values(x.holdings ?? {}).find((h) => h.loan);
      const r = (x.rivals ?? [])[0];
      if (h && r && rand() < 0.3) { h.loan.holderFirmId = r.id; x.firmHeldLoans = [{ bbl: h.bbl, firmId: r.id, paid: h.loan.balance * 0.6, bal: h.loan.balance, m: x.month - 2 }]; }
    },
  },
  payoffQuote: { read: true, refused: (r) => !r || !r.open, ts: (s, a) => E.payoffQuote(s, parcels, ...a), cases: (s) => ACTIONS.discountedPayoff.cases(s), prep: (x) => ACTIONS.discountedPayoff.prep(x) },
  // firms' asks to borrow from you, and firms' quotes to lend to you (the private desk): lapsed, the borrower failed
  // or gone from the deed, a lien already there, the sleeve, the reserve and the one-borrower limit; a pledged
  // deed, a lender with no money, a takeout that does not cover the stack
  privateState: (x) => {
    const rs = (x.rivals ?? []).filter((r) => r.bbls?.length);
    x.privateAsks = []; x.privateBorrowQuotes = [];
    for (let k = 0; k < 3 && rs.length; k++) {
      const r = pick(rs), bbl = rand() < 0.85 ? pick(r.bbls) : "9999999999";
      x.privateAsks.push({ id: `A${k}`, rivalId: r.id, rivalName: r.name, bbl, address: `${k} Ask St`, face: 2e5 + 3e6 * rand(), ratePct: 9 + 3 * rand(), points: 0.02, termM: 24, ltv: 0.6, asIs: 5e6, why: "", offeredM: x.month, expiresM: x.month + (rand() < 0.15 ? -1 : 2) });
      if (rand() < 0.1) r.failedM = x.month - 1;
    }
    const hs = Object.values(x.holdings ?? {});
    for (let k = 0; k < hs.length; k++) {
      const r = (x.rivals ?? [])[Math.floor(rand() * (x.rivals ?? []).length)];
      if (!r) break;
      const h = hs[k];
      x.privateBorrowQuotes.push({ id: `Q${k}`, lenderId: r.id, lenderName: r.name, bbl: h.bbl, address: `${k} Quote St`, principal: (h.loan?.balance ?? 1e6) * (0.5 + rand()), ratePct: 10 + 2 * rand(), points: 0.02, termM: 24, ltv: 0.7, asIs: 4e6, why: "", offeredM: x.month, expiresM: x.month + (rand() < 0.15 ? -1 : 2) });
      if (rand() < 0.5) { r.cash = 5e8; r.stressMs = 0; if (r.mind?.box?.plans && !r.mind.box.plans.includes("buy_debt")) r.mind.box.plans.push("buy_debt"); }
    }
    const u = rand();
    if (u < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: 1e9 }; } else if (u < 0.6) x.cash = 5e8;
    if (rand() < 0.2 && hs.length >= 2) x.facility = { bbls: [hs[0].bbl, hs[1].bbl], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
  },
  fundPrivateAsk: { ts: (s, a) => E.fundPrivateAsk(s, parcels, ...a), cases: (s) => [...(s.privateAsks ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  declinePrivateAsk: { ts: (s, a) => E.declinePrivateAsk(s, ...a), cases: (s) => [...(s.privateAsks ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  acceptPrivateBorrowQuote: { ts: (s, a) => E.acceptPrivateBorrowQuote(s, parcels, ...a), cases: (s) => [...(s.privateBorrowQuotes ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  declinePrivateBorrowQuote: { ts: (s, a) => E.declinePrivateBorrowQuote(s, ...a), cases: (s) => [...(s.privateBorrowQuotes ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  // read only: the refinance card on each deed (the refinance states), and its advice line on it at a few needs
  refiQuotes: { read: true, refused: (r) => !r.quotes.length, ts: (s, a) => E.refiQuotes(s, parcels, ...a), cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]), prep: (x) => ACTIONS.refinance.prep(x) },
  deskAdvice: {
    read: true, refused: (r) => r === undefined,
    ts: (s, a) => E.deskAdvice(...a),
    cases: (s) => Object.keys(s.holdings ?? {}).flatMap((b) => { const q = E.refiQuotes(s, parcels, b).quotes; return [[q, 0, false], [q, 5e5, true], [q, 3e6, true], [q, 5e7, false]]; }),
    prep: (x) => ACTIONS.refinance.prep(x),
  },
  // read only: the facility card on a pool (the openFacility states) and the facility page's status line
  facilityQuotes: {
    read: true, refused: (r) => !r.some((q) => q.available),
    ts: (s, a) => E.facilityQuotes(s, parcels, ...a),
    cases: (s) => { const hs = Object.keys(s.holdings ?? {}); return [hs, hs.slice(0, 2), hs.slice(1), [hs[0], "9999999999"]].filter((x) => x.length && x[0]).map((x) => [x]); },
    prep: (x) => ACTIONS.openFacility.prep(x),
  },
  facilityStatus: { read: true, refused: (r) => r === "", ts: (s) => E.facilityStatus(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.facilityState(x) },
  // read only: the small numbers the screens read (the line, the cheque split, payoffs and penalties, the facility's
  // metrics and draw terms, a desk's mood on a file, the credit book's rooms)
  spendable: { read: true, oneSided: true, refused: (r) => !(r.total > 0), ts: (s) => E.spendable(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  locRate: { read: true, oneSided: true, refused: (r) => !(r > 0), ts: (s) => E.locRate(s), cases: () => [[]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  locAvailable: { read: true, refused: (r) => !(r > 0), ts: (s) => E.locAvailable(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  locLimit: { read: true, refused: (r) => !(r > 0), ts: (s) => E.locLimit(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.drawLoc.prep(x) },
  locDrawFor: { read: true, refused: (r) => r.short > 0, ts: (s, a) => E.locDrawFor(s, parcels, ...a), cases: () => [[0], [1e4], [5e5], [3e6], [1e9], [5e5, { allowLoc: false }]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  payOffDue: { read: true, refused: (r) => !(r.penalty > 0), ts: (s, a) => E.payOffDue(a[0], a[1], s.econ), cases: (s) => Object.values(s.holdings ?? {}).flatMap((h) => [h.loan, h.mezz].filter(Boolean).map((l) => [l, s.month])), prep: (x) => ACTIONS.payOffLoan.prep(x) },
  prepayPenalty: { read: true, refused: (r) => !(r > 0), ts: (s, a) => E.prepayPenalty(a[0], a[1], s.econ), cases: (s) => Object.values(s.holdings ?? {}).flatMap((h) => [h.loan, h.mezz].filter(Boolean).flatMap((l) => [[l, s.month], [{ ...l, balance: l.balance / 2 }, s.month]])), prep: (x) => ACTIONS.payOffLoan.prep(x) },
  facilityMetrics: { read: true, refused: (r) => r.dscr === null, ts: (s) => E.facilityMetrics(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.facilityState(x) },
  facilityDrawTerms: { read: true, refused: (r) => !(r.annualDs > 0), ts: (s, a) => E.facilityDrawTerms(...a), cases: () => [[5e6, 6, 12, 25, 6e5, 1e7], [5e6, 6.5, 0, 30, 4e5, 8e6], [0, 6, 0, 30, 4e5, 0], [2e6, 7, 0, 25, 0, 3e6]], prep: null },
  creditBookRoom: { read: true, refused: (r) => !(r > 0), ts: (s) => E.creditBookRoom(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.noteState(x) },
  privateSleeveCapacity: { read: true, refused: (r) => !(r > 0), ts: (s) => E.privateSleeveCapacity(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.privateState(x) },
  workoutMood: { read: true, refused: (r) => !r.willExtend, ts: (s, a) => E.workoutMood(s, ...a), cases: (s) => [...(s.lenders ?? []).map((l) => [l.name]), ...Object.values(s.workouts ?? {}).map((w) => [w.lender, w.bbl])], prep: (x) => { ACTIONS.workoutState(x); for (const l of x.lenders ?? []) if (rand() < 0.4) l.capital *= 0.1 + 0.5 * rand(); } },
  // read only: the deeds a pool could take (the facility states, files, sales, partners)
  pledgeable: { read: true, refused: (r) => !r.length, ts: (s) => E.pledgeable(s, parcels), cases: () => [[]], prep: (x) => { ACTIONS.payOffLoan.prep(x); if (rand() < 0.3) ACTIONS.workoutState(x); } },
  // read only: a deed's debt readings, on its holding and on a what-if one with the loan halved
  ...Object.fromEntries([["dscr", (s, r, h) => E.dscr(r, s, h)], ["ltv", (s, r, h) => E.ltv(r, s, h, parcels)], ["lenderValue", (s, r, h) => E.lenderValue(s, r, h, parcels)],
    ["equityCureNeed", (s, r, h) => E.equityCureNeed(r, s, h, parcels)], ["covenantNoiYr", (s, r, h) => E.covenantNoiYr(s, r, h)]].map(([k, f]) => [k, {
    read: true, oneSided: k === "lenderValue" || k === "ltv", refused: (r) => r === null || !(r > 0),
    ts: (s, a) => { const r = E.resolveRec(parcels, s, a[0]); const h = a[1] ?? s.holdings[a[0]]; return r && h ? f(s, r, h) : null; },
    cases: (s) => Object.values(s.holdings ?? {}).flatMap((h) => [[h.bbl], ...(h.loan ? [[h.bbl, { ...h, loan: { ...h.loan, balance: h.loan.balance / 2, monthlyPmt: h.loan.monthlyPmt / 2 } }]] : [])]),
    prep: (x) => ACTIONS.paydownLoan.prep(x),
  }])),
  // debt.ts buyRateCap: each deed and one not held; floating or fixed (by the flag or a "float" product), a short
  // or long bench, a cap already bought, the premium beyond cash and the line or paid partly from the line
  buyRateCap: {
    ts: (s, a) => E.buyRateCap(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => {
      const u = rand();
      if (u < 0.3) x.cash = 1e3 * rand(); else if (u < 0.5) x.cash = -2e4;
      { const w = rand(); if (w < 0.3) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; else if (w < 0.6) x.loc = { ...(x.loc ?? {}), balance: 1e9 }; }
      for (const h of Object.values(x.holdings ?? {})) {
        if (!h.loan) continue;
        const v = rand();
        if (v < 0.5) h.loan.floating = true; else if (v < 0.65) { delete h.loan.floating; h.loan.product = "float"; } else if (v < 0.75) h.loan.floating = false;
        if (rand() < 0.4) h.loan.bench = rand() < 0.5 ? "short" : "long";
        if (rand() < 0.15) h.loan.cap = { strike: 5, expiresM: x.month + 12 };
      }
    },
  },
  // debt.ts placeMezz: each deed and one not held; a senior Cordage or private holds, mezz already on, the
  // facility, a workout, a fund deed, a big senior that leaves no room, the line drawn (the idle-cash sweep)
  placeMezz: {
    ts: (s, a) => E.placeMezz(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => {
      const hs = Object.values(x.holdings ?? {});
      if (rand() < 0.4) x.loc = { ...(x.loc ?? {}), balance: (x.loc?.balance ?? 0) + 3e6 * rand() };
      hs.forEach((h, i) => {
        if (!h.loan) return;
        const v = rand();
        if (v < 0.1) h.loan.product = ["cordage", "bridge", "pelican", "conduit"][Math.floor(rand() * 4)];
        else if (v < 0.2) h.loan.holder = "Some Fund LP";
        else if (v < 0.3) h.mezz = { ...h.loan, holder: "Cordage Debt Partners", balance: rand() < 0.5 ? 0 : 3e5, principal: 3e5 };
        else if (v < 0.4) { x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } }; }
        else if (v < 0.5) h.loan.balance *= 0.3 + rand();
        if (i === 0 && rand() < 0.15) x.facility = { bbls: [h.bbl], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
        if (i === 1 && rand() < 0.2) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
      });
      if (rand() < 0.3) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e5 }] };
    },
  },
  // read only: the quote the mezz panel shows (the same states)
  mezzQuote: {
    read: true,
    ts: (s, a) => E.mezzQuote(s, parcels, ...a),
    cases: (s) => ACTIONS.placeMezz.cases(s),
    prep: (x) => ACTIONS.placeMezz.prep(x),
  },
  repayLoc: {
    ts: (s, a) => E.repayLoc(s, ...a),
    cases: (s) => [[0], [-1], [NaN], [1e4], [(s.loc?.balance ?? 0) / 2], [s.loc?.balance ?? 0], [1e12]],
    prep: (x) => { const u = rand(); if (u < 0.25) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; else x.loc.balance = (x.loc.balance ?? 0) + 2e6 * rand(); if (rand() < 0.3) x.cash = -5e4; else if (rand() < 0.3) x.cash = 3e5; },
  },
  // read only: the docket (sim.ts attentionItems), on states that carry a little of everything it reads: files,
  // the facility, notes and offers, the private desk, the fund, sales and offers, letters, rolls, balloons, sweeps,
  // arrears, mezz, a buy box, broker files and first looks, talks, 1031s, the line over, cash short
  attentionItems: {
    read: true, kinds: true, refused: (r) => !r.length,
    ts: (s) => E.attentionItems(s, parcels),
    cases: () => [[]],
    prep: (x) => {
      for (const k of ["workoutState", "facilityState", "noteState", "privateState", "fundState"]) if (rand() < 0.5) ACTIONS[k](x);
      const hs = Object.values(x.holdings ?? {});
      for (const h of hs) {
        const u = rand();
        if (u < 0.2) h.sale = { ask: 3e6, listedM: x.month - 2, mode: "marketed", offer: { price: 2.5e6, expiresM: x.month + 1, ...(rand() < 0.5 ? { contract: true } : {}), ...(rand() < 0.3 ? { held: true } : {}) } };
        else if (u < 0.3) h.sale = { ask: 3e6, listedM: x.month - 2, mode: "marketed", bids: [{ name: "Bidder A", price: 2.9e6, credibility: 0.9, note: "" }, { name: "Bidder B", price: 2.7e6, credibility: 0.8, note: "" }] };
        if (h.loan && rand() < 0.4) { h.loan.maturityM = x.month + 1 + Math.floor(12 * rand()); }
        if (h.loan && rand() < 0.25) { h.loan.sweep = true; h.loan.breachMs = Math.floor(4 * rand()); }
        if (h.loan && rand() < 0.2) h.loan.arrearsMs = 1 + Math.floor(2 * rand());
        if (h.loan && rand() < 0.15) h.loan.renewedM = x.month;
        if (rand() < 0.2) h.deliveredM = x.month;
        if (rand() < 0.2) { h.planCutM = x.month; if (rand() < 0.5) h.planCutSinceM = x.month - 3; }
        if (rand() < 0.15) h.wentDark = { q: x.month, name: "Dark Co", sf: 12000, share: 0.3 };
        if (rand() < 0.3) h.autoLease = rand() < 0.5;
        for (const t of h.tenants ?? []) { const v = rand(); if (v < 0.15) t.endM = x.month + 1 + Math.floor(6 * rand()); else if (v < 0.25) { t.nonRenewM = x.month; t.endM = x.month + 6; } }
      }
      if (rand() < 0.3) x.buyBox = pick([{ uses: ["office"] }, { minCap: 6 }, { maxAsk: 5e6 }, { land: true }, { land: true, uses: ["retail"], minCap: 5 }]);
      if (rand() < 0.3) x.brokerStops = pick(["never", "affordable"]);
      if (rand() < 0.4) x.debtPolicy = { rollMaxJumpBp: pick([0, 25, 100]) };
      for (const li of (x.listings ?? []).slice(0, 4)) { const v = rand(); if (v < 0.3) li.earlyUntilM = x.month + 1 + Math.floor(3 * rand()); else if (v < 0.5) { li.reason = "receiver"; li.listedM = x.month; li.mark = li.ask * 1.2; li.receiverFor = "First Harbor Bank"; } }
      if (rand() < 0.4) x.watch = (x.listings ?? []).slice(0, 2).map((l) => l.bbl);
      for (const [b, a] of Object.entries(x.approaches ?? {}).slice(0, 3)) if (rand() < 0.5) { a.inbound = true; a.ask = 2e6 + 4e6 * rand(); a.askM = x.month - 5; }
      if (rand() < 0.3) x.exchanges = [{ deferredTax: 4e5, rolledGain: 2e6, minPrice: 5e6, deadlineM: x.month + 1, replaced: 1e6, what: "the sale of 1 Main St" }];
      if (rand() < 0.2) x.locOverMs = 1;
      const c = rand(); if (c < 0.15) { x.cash = -5e4; x.insolventMs = Math.floor(3 * rand()); } else if (c < 0.3) x.cash = 2e4;
      if (rand() < 0.2) x.gameOver = { cause: "test" };
      // the rarer rows: a bank seized with your money, bids on your portfolio, talks and contracts, a note gone dark,
      // a street book, a board offering its company, mezz behind a senior, the facility near its balloon or renewed,
      // the fund near the end of its investment period
      if (rand() < 0.2) x.receivership = [{ from: "Bowline National Bank", amount: 3e6, payM: x.month + 6, seizedM: x.month - (rand() < 0.5 ? 0 : 1), lost: rand() < 0.5 ? 2e5 : undefined }];
      const own = Object.keys(x.holdings ?? {});
      if (rand() < 0.2 && own.length) x.portfolioSale = { bbls: own, ask: 2e7, listedM: x.month - 1, sumOfParts: 2.2e7, bids: [{ name: "Big Fund", price: 1.9e7, expiresM: x.month + 2 }] };
      const lst = x.listings ?? [];
      if (rand() < 0.4 && lst.length) { const t = {}; for (const li of lst.slice(0, 2)) t[li.bbl] = { bbl: li.bbl, sellerKind: "estate", sellerName: "Estate of X", yourPrice: li.ask * 0.9, theirPrice: li.ask, round: 1, maxRounds: 4, openedM: x.month - Math.floor(3 * rand()), note: "", ...(rand() < 0.4 ? { agreed: true, agreedPrice: li.ask * 0.95, closeByM: x.month + 2 } : {}), ...(rand() < 0.3 ? { final: true } : {}) }; x.talks = t; }
      for (const n of x.notes ?? []) if (rand() < 0.4) { n.perf = "nonperforming"; delete n.filedM; n.toldM = x.month - 1; }
      if (rand() < 0.3 && lst.length) x.portfolios = [{ id: "P1", bbls: lst.slice(0, 2).map((l) => l.bbl), ask: 8e6, gross: 1e7, listedM: x.month - 1, expiresM: x.month + 4, cuts: 0, reason: "receiver", ...(rand() < 0.5 ? { reo: true, sellerLender: "First Harbor Bank" } : {}) }];
      if (rand() < 0.2 && (x.rivals ?? []).length) { const r = x.rivals[0]; x.takePrivate = { offer: { firmId: r.id, name: r.name, m: x.month - 1, expiresM: x.month + 2, ask: 4e7, why: "" } }; }
      for (const h of hs) if (h.loan && rand() < 0.3) h.mezz = { ...h.loan, product: "mezz", holder: rand() < 0.5 ? "Cordage Debt Partners" : undefined, balance: 4e5, principal: 4e5, monthlyPmt: 4000, maturityM: x.month + 1 + Math.floor(12 * rand()), arrearsMs: rand() < 0.4 ? 1 : 0 };
      if (x.facility && rand() < 0.5) x.facility.maturityM = x.month + 1 + Math.floor(12 * rand());
      if (x.facility && rand() < 0.3) x.facility.renewedM = x.month;
      if (x.fund && !x.fund.settled && rand() < 0.5) x.fund.investEndM = x.month + pick([12, 6, 3, 1]);
      // a balloon whose renewal jumps past the debt policy (an old coupon well under today's), letters on fund deeds
      // with the vehicle's purse empty, a construction capital call this month
      for (const h of hs) if (h.loan && rand() < 0.3) { h.loan.ratePct = 0.5; h.loan.maturityM = x.month + 3; x.debtPolicy = { rollMaxJumpBp: 25 }; }
      if (x.fund && !x.fund.settled && rand() < 0.5) { for (const l of x.lois ?? []) if (x.holdings[l.bbl]) x.holdings[l.bbl].fundOwned = true; x.fund.cash = 0; x.fund.uncalled = 0; }
      for (const d of Object.values(x.developments ?? {})) if (rand() < 0.6) { d.lastCapitalCallM = x.month; d.lastCapitalCall = pick([4e5, 2.5e6]); }
      // broker files on the phone (some about to lapse), and a fund behind its pace before the LPs meet
      for (const li of lst.slice(0, 3)) if (rand() < 0.5) { x.approaches = x.approaches ?? {}; x.approaches[li.bbl] = { q: x.month - 2, refused: rand() < 0.15, inbound: true, ask: li.ask, askM: x.month - pick([0, 1, 2, 3]) }; }
      if (x.fund && !x.fund.settled && rand() < 0.5) { x.fund.raisedM = x.month - 10; x.fund.investEndM = x.month + 30; x.fund.flows = { call: 6e6, purchase: 0 }; delete x.fund.deployUnmeasured; delete x.fund.lpEndedM; }
    },
  },
  // read only: what stops the clock (sim.ts stopRuleData, stopAt; AutoPlay reads them through the switch), on the
  // docket's states, with each stop mode and swans or the Fed's alerts raised. The rule with nothing seen, an empty
  // list, and some of the docket's keys seen
  stopRuleData: {
    read: true, oneSided: true, refused: (r) => !r.before.length,
    ts: (s, a) => E.stopRuleData(s, parcels, a[0] ?? undefined),
    cases: (s) => [[null], [[]], [E.attentionItems(s, parcels).slice(0, 3).map((x) => x.key)]],
    prep: (x) => {
      ACTIONS.attentionItems.prep(x);
      const v = rand(); if (v < 0.25) x.clockStops = "opportunities"; else if (v < 0.5) x.clockStops = "everything"; else if (v < 0.6) x.clockStops = "money";
      if (rand() < 0.4) x.alerts = [...(x.alerts ?? []), { id: 900001, q: x.month, kind: pick(["swan", "fed", "bank"]), tone: "bad", title: "Test", body: "test", ...(rand() < 0.3 ? { stops: true } : {}) }];
    },
  },
  // stopAt on the rule a run began with, and on rules that make the docket new (nothing before it, nothing due at the
  // start, some keys seen, no swans before, each mode): the item that stops the run, or none
  stopAt: {
    read: true, refused: (r) => r === undefined,
    ts: (s, a) => E.stopAt(a[0], s, parcels),
    cases: (s) => {
      const r = E.stopRuleData(s, parcels);
      return [[r], [{ ...r, before: [] }], [{ ...r, before: [], dueAtStart: [] }], [{ ...r, before: [], seen: r.before.slice(0, 2) }],
        [{ ...r, swansBefore: [] }], [{ ...r, before: [], mode: "opportunities" }], [{ ...r, before: [], dueAtStart: [], mode: "everything" }]];
    },
    prep: (x) => ACTIONS.stopRuleData.prep(x),
  },
};
