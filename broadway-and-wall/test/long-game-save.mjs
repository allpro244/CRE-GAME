// What the long games share (test/long-game.mjs, test/endings.mjs): the player's cash against the ledger, two saves
// compared, and a save opened the way the app opens it.
import { replacer } from "./rs-engine.mjs";

/** Everything that may move the player's cash: the ledger's lines, the credit line's balance, deposits held (conserve.mjs). */
export function cashSide(g) {
  let booked = 0, dep = 0;
  for (const y of g.books ?? []) {
    for (const k of ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"]) booked += y[k] ?? 0;
    for (const k of ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"]) booked -= y[k] ?? 0;
  }
  for (const h of Object.values(g.holdings)) for (const t of h.tenants) dep += t.deposit ?? 0;
  return { cash: g.cash + (g.fund?.cash ?? 0), booked, loc: g.loc?.balance ?? 0, dep, fund: g.fund };
}
/** Player cash that moved from side `a` to side `b` with no ledger line for it. */
export function cashGap(a, b) {
  // a wound-up fund pays out whole dollars (fund.rs settle_fund): the cents left in it go when the next fund takes its place
  const cents = a.fund?.settled && b.fund?.raisedM !== a.fund.raisedM && a.fund.cash < 1 ? a.fund.cash : 0;
  return b.cash - a.cash + cents - (b.booked - a.booked) - (b.loc - a.loc) - (b.dep - a.dep);
}
/** The save's text with its numbers written one way: Rust keeps some columns' own spelling (5 and 5.0 are one number). */
export function plain(text) { return JSON.stringify(JSON.parse(text)); }
export function diffKeys(a, b) {
  const x = JSON.parse(a), y = JSON.parse(b);
  // monthReserve is the month's own note, dropped by a save on purpose (types.ts: a loaded save reads fresh)
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => k !== "monthReserve" && JSON.stringify(x[k]) !== JSON.stringify(y[k])).join(",");
}
/** src/state/store.ts resume: the town's lots cut again as the save cut them (nativeMonth.ts nativeRestoreCuts), then the save prepared. */
export function open(E, s, P, B, A) {
  E.reloadTown(P, A);
  if (s.cutOrder?.length || s.splits?.length) {
    const ok = (r, what) => { if (String(r).startsWith("error")) throw Error(`${what}: ${String(r).slice(0, 200)}`); return r; };
    ok(E.rs.creation_json("restoreCuts", "[]", JSON.stringify(s, replacer)), "restoreCuts");
    const got = ok(E.rs.creation_json("parcelsDump", "[]", "null"), "parcelsDump");
    const cut = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1)));
    for (const [b, r] of Object.entries(cut)) { if (!P[b]) { P[b] = r; B.push(b); } }
    for (const sp of s.splits ?? []) if (cut[sp.parent]) P[sp.parent] = cut[sp.parent];
    E.reloadTown(P, A);
  }
  const r = E.prepareSaveForResume(s);
  if (!r.ok) throw Error(`the save was refused: ${r.reason}`);
  return r.state;
}
