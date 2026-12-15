// THE PLAYER'S ACTIONS IN RUST, reads from the sale desk and the month bar (actions.ts, sim.ts; engine-rs
// actions/deskreads.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, held, parcels, pick, rand } from "./common.mjs";

/**
 * States for the reads: the street's record of you (firms you have traded with, a contract record clean or burnt),
 * deeds on the market marketed, quiet or not at all, fund deeds, the book's stress (insolvency months, workouts, the
 * line over-advanced, negative or thin cash), and the clock's stop setting.
 */
function deskState(x) {
  const m = x.month, live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
  for (const r of live) if (rand() < 0.3) (x.street ??= {})[r.id] = { beats: 0, insults: 0, lastM: m - 3, ...(x.street?.[r.id] ?? {}), deals: 1 + Math.floor(rand() * 3) };
  if (rand() < 0.3) x.buyerRecord = { player: { signed: 6, failed: Math.floor(rand() * 4) } };
  for (const h of Object.values(x.holdings ?? {})) {
    const u = rand();
    if (u < 0.3) h.sale = { ask: 5e6, listedM: m - 1, mode: "marketed" };
    else if (u < 0.6) h.sale = { ask: 5e6, listedM: m - 1, mode: "quiet" };
    else if (u < 0.7) h.sale = { ask: 5e6, listedM: m - 1 };
    if (rand() < 0.15) h.fundOwned = true;
  }
  if (rand() < 0.3) x.fund = { raisedM: m - 20, size: 5e7, uncalled: 1e7, cash: 2e6, called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0, investEndM: m + 30, lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 0.02 };
  const k = rand();
  if (k < 0.12) x.insolventMs = 1 + Math.floor(rand() * 5);
  else if (k < 0.24) { const hs = held(x); for (const b of hs.slice(0, 1 + Math.floor(rand() * 2))) (x.workouts ??= {})[b] = { bbl: b, lender: "First Harbor Bank", startM: m - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: m + 4, asks: 0, missedMs: 0 }; }
  else if (k < 0.36) x.locOverMs = pick([1, 2, 3, 5]);
  else if (k < 0.48) x.cash = -2e5;
  else if (k < 0.6) x.cash = 1e4;
  else if (k < 0.7) x.cash = 1e9;
  const c = rand(); if (c < 0.25) x.clockStops = "everything"; else if (c < 0.5) x.clockStops = "opportunities"; else if (c < 0.6) x.clockStops = "money"; else delete x.clockStops;
}
const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: deskState, ...extra });

export default {
  // actions.ts: a quiet listing's fee on the street's record of you; a sale's fee, marketed or quiet, with the
  // state passed or not
  quietFeeRate: q((s) => E.quietFeeRate(s), () => [[]], {
    // a town whose firms are all gone: no street to reach
    prep: (x) => { deskState(x); if (rand() < 0.25) for (const r of x.rivals ?? []) r.failedM = x.month - 1; },
  }),
  saleFeeRate: q((s, [b, withS]) => E.saleFeeRate(s.holdings[b], withS ? s : undefined), (s) => held(s).slice(0, 4).flatMap((b) => [[b, true], [b, false]])),
  // actions.ts counterTakeOdds: an ask named or quoted, none; your counter at it, a shave under it, within a room,
  // two rooms under, nothing
  counterTakeOdds: q((s, [b, a, px]) => E.counterTakeOdds(s, null, b, a, px),
    () => [{ ask: 2e6 }, { ask: 2e6, named: true }, {}, { ask: 0 }].flatMap((a) => [2e6, 1.95e6, 1.85e6, 1.7e6, 1.4e6, 0, -5].map((px) => ["x", a, px]))),
  // sim.ts
  opportunitiesStop: q((s) => E.opportunitiesStop(s), () => [[]]),
  monthCashBit: q((s, [d]) => E.monthCashBit(d), () => [[0], [4e3], [-9e3], [2.5e4], [-2.5e4], [999_400], [1.234e6], [-7.891e6], [Infinity], [NaN]]),
  // actions.ts saleExchangeLadder: a sale at a gain, at a loss, far over; a JV partner's share off the replacement, a
  // fund deed (no 1031 of the sponsor's), depreciation taken
  saleExchangeLadder: q((s, [b, px]) => E.saleExchangeLadder(s, parcels, s.holdings[b], px),
    (s) => held(s).slice(0, 4).flatMap((b) => { const c = s.holdings[b].costBasis || 3e6; return [c * 0.7, c * 1.1, c * 1.6, c * 4].map((px) => [b, Math.round(px)]); }), {
      prep: (x) => {
        deskState(x);
        for (const h of Object.values(x.holdings ?? {})) {
          if (rand() < 0.25) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
          if (rand() < 0.4) h.deprTaken = Math.round((h.costBasis || 3e6) * 0.1 * rand());
        }
      },
    }),
  firmBookStress: q((s) => E.firmBookStress(s), () => [[]], {
    // each of the book's conditions as often as the others
    prep: (x) => {
      deskState(x);
      delete x.workouts; x.insolventMs = 0; delete x.locOverMs;
      const k = Math.floor(rand() * 7), m = x.month;
      if (k === 0) x.insolventMs = 2;
      else if (k === 1) { for (const b of held(x).slice(0, 1 + Math.floor(rand() * 2))) (x.workouts ??= {})[b] = { bbl: b, lender: "First Harbor Bank", startM: m - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: m + 4, asks: 0, missedMs: 0 }; }
      else if (k === 2) x.locOverMs = 4;
      else if (k === 3) x.locOverMs = 1;
      else if (k === 4) x.cash = -2e5;
      else if (k === 5) x.cash = 1e4;
      else x.cash = 1e9;
    },
  }),
};
