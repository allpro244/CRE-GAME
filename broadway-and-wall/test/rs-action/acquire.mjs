// THE PLAYER'S ACTIONS IN RUST, buying's reads (acquire.ts; engine-rs actions/acquire.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps. Read only.
import { E, held, OTHER, parcels, rand } from "./common.mjs";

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
  settleRead: q((s, [b]) => E.settleRead(s, parcels, b), (s) => bbls(s).map((b) => [b])),
};
