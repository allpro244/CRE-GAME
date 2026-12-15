// THE PLAYER'S ACTIONS IN RUST, buying's reads (acquire.ts; engine-rs actions/acquire.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps. Read only.
import { E, held, OTHER, parcels, rand } from "./common.mjs";

const APPROACHES = (m) => [undefined, { q: m - 1, refused: false }, { q: m - 1, refused: true }, { q: m - 4, refused: false, askM: m - 1, ask: 2e6 }, { q: m, refused: false, askM: null }, { q: m - 2, refused: false, reserve: 1e6 }];
// a talk on a listing, the seller's word in it, walked from, closed; a receiver's distress listing; a firm stressed
function acqPrep(x) {
  const m = x.month;
  x.listings.slice(0, 8).forEach((li, i) => {
    const b = li.bbl, n = { id: `${b}|player`, bbl: b, via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "h1" }, openedM: li.listedM, t0: li.listedM, T: li.expiresM - 1, clock: "listing", A0: li.ask, offers: [], state: "open" };
    if (i % 4 === 0) (x.negs ??= {})[n.id] = { ...n, offers: [{ m: m - 1, by: "buyer", price: li.ask * 0.8 }, { m: m - 1, by: "seller", price: li.ask * 0.95 }] };
    else if (i % 4 === 1) (x.negs ??= {})[n.id] = { ...n, state: rand() < 0.5 ? "walked" : "closed" };
    else if (i % 4 === 2) { li.distress = true; li.reason = "receiver"; }
  });
  for (const r of x.rivals ?? []) if (rand() < 0.2) r.stressMs = 6;
}
const bbls = (s) => [...new Set([...s.listings.slice(0, 10).map((l) => l.bbl), ...(s.rivals ?? []).flatMap((r) => r.bbls.slice(0, 1)).slice(0, 6), ...Object.keys(s.streetDeedHolder ?? {}).slice(0, 6), ...held(s).slice(0, 2), ...OTHER])];
const q = (ts, cases) => ({ read: true, noWhy: true, ts, cases, prep: acqPrep });

export default {
  approachLastM: q((_s, [a]) => E.approachLastM(a), (s) => APPROACHES(s.month).filter(Boolean).map((a) => [a])),
  approachLive: q((_s, [a, m]) => E.approachLive(a, m), (s) => APPROACHES(s.month).flatMap((a) => [[a, s.month], [a, s.month + 3]])),
  lastMonthOf: q((s, [li]) => E.lastMonthOf(s, li), (s) => [...s.listings.slice(0, 4).map((l) => [{ expiresM: l.expiresM }]), [{ expiresM: s.month - 5 }]]),
  sellerOf: q((s, [b]) => E.sellerOf(s, parcels, b), (s) => bbls(s).map((b) => [b])),
  sellerText: q((_s, [k]) => E.sellerText(k), () => ["estate", "institution", "partnership", "developer", "local", "lender"].map((k) => [k])),
  settleRead: q((s, [b]) => E.settleRead(s, parcels, b), (s) => bbls(s).map((b) => [b])),
};
