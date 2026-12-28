// THE STANDING ORDER ON RENEWALS (engine-rs/src/month/standingorders.rs, autolease.rs renew_desk): ten leased buildings held for
// five years, played with no order, with one, and with one no tenant can meet. The order signs what is inside its limit,
// leaves the rest on the desk, declines nobody, and logs what it signed.
//   node test/standing-orders.mjs
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { harnessEngine } = await import("./rs-engine.mjs");
const E = await harnessEngine();
const { loadCity } = await import(join(dirname(fileURLToPath(import.meta.url)), "city.mjs"));
const { parcels: P, adjacency: A, bbls: B } = loadCity(0, E.normalizeParcels);
let bad = 0;
const ok = (c, what) => { console.log(`${c ? "PASS" : "FAIL"}  ${what}`); if (!c) bad++; };

// Buildings of several tenants: a renewal of one that has more than half of its building is never signed by the order (the
// owner's to say, autolease.rs is_major_lease), and a town's one-tenant sheds bring no others.
const shared = (h) => h.tenants.length >= 3 && h.tenants.filter((t) => t.sf < h.tenants.reduce((n, x) => n + x.sf, 0) / 3).length >= 2;
function town(seed) {
  let start = E.firstListings(E.newGame(seed, P, 60e6), P, B);
  for (let m = 0; m < 8; m++) {
    for (const li of [...start.listings]) {
      const rec = E.resolveRec(P, start, li.bbl);
      if (Object.keys(start.holdings).length >= 10 || !rec || !["office", "retail", "industrial"].includes(rec.class) || li.ask > 14e6) continue;
      const r = E.executePurchase(start, P, li.bbl, li.ask, "cash", false, 1);
      if (!r.err && r.s.holdings[li.bbl] && shared(r.s.holdings[li.bbl])) start = r.s;
    }
    start = E.advanceMonth(start, P, B, A);
  }
  return start;
}
const start = town(12007);
// conserve's identity: the month's cash is what its books say, the line and the tenants' deposits
const deposits = (g) => Object.values(g.holdings).reduce((n, h) => n + h.tenants.reduce((a, x) => a + (x.deposit ?? 0), 0), 0);
function unbooked(a, z) {
  const b = z.booksMonthly.find((x) => x.m === z.month) ?? {}, v = (k) => b[k] ?? 0;
  const booked = v("noi") + v("sold") + v("interest") + v("borrowed") + v("lpCalled") + v("fees") - v("debtSvc") - v("leasing") - v("capex") - v("dev") - v("taxes") - v("bought") - v("ga") - v("lpDistributed");
  return z.cash - a.cash - booked - (z.loc.balance - a.loc.balance) - (deposits(z) - deposits(a));
}
function play(orders, draw = 0, from = start) {
  let g = orders ? E.setStanding(from, orders) : from, off = 0;
  if (draw) { const d = E.drawLoc(g, P, draw); if (d.err) throw Error(d.err); g = d.s ?? d; }
  const asked = new Map(), did = [], walked = [], kinds = new Set();   // (the log goes back as far as the month's books: read as it is written)
  for (let m = 0; m < 60; m++) {
    const was = g;
    g = E.advanceMonth(g, P, B, A);
    off = Math.max(off, Math.abs(unbooked(was, g)));
    for (const l of g.lois) if (l.kind === "renewal") asked.set(l.id, l);
    for (const x of g.standingLog ?? []) if (x.m === g.month) kinds.add(x.k);
    for (const x of g.standingLog ?? []) if (x.m === g.month && x.k === "renew") did.push(x); else if (x.m === g.month && x.k === "walked") walked.push(x);
  }
  return { g, asked, did, walked, off, kinds };
}
console.log(`${Object.keys(start.holdings).length} buildings, ${Object.values(start.holdings).reduce((n, h) => n + h.tenants.length, 0)} leases`);
const none = play(null), at90 = play({ renewAt: 0.9 }), high = play({ renewAt: 9 }), small = play({ renewAt: 0.9, renewMaxSf: 1 }), counter = play({ renewAt: 0.9, renewCounter: true });
console.log(`renewals to answer: ${none.asked.size} with no order, ${at90.asked.size} at 90% of market, which signed ${at90.did.length}`);
ok(none.asked.size > 0 && !none.g.standing && !none.g.standingLog, "with no order every renewal is asked and nothing is logged");
ok(at90.did.length > 0 && at90.did.every((x) => x.name && x.bbl && x.v > 0), "at 90% it signs, and says who, where and the rent");
ok(at90.asked.size < none.asked.size, "fewer are left to answer");
ok(high.did.length === 0 && high.asked.size === none.asked.size, "one no tenant meets signs nothing and leaves every letter");
// (one town answers a dozen letters in five years, so two more are counted with it)
const more = [12008, 12009].map((seed) => { const from = town(seed); return { at90: play({ renewAt: 0.9 }, 0, from), counter: play({ renewAt: 0.9, renewCounter: true }, 0, from) }; });
const all = (k, f) => f(k === "at90" ? at90 : counter) + more.reduce((n, x) => n + f(x[k]), 0), signed = (x) => x.did.length, left = (x) => x.asked.size;
console.log(`three towns: signed ${all("at90", signed)} at 90%, ${all("counter", signed)} with a counter. Left ${all("at90", left)} and ${all("counter", left)}`);
console.log(`countering once at market: signed ${counter.did.length}, ${counter.walked.length} walked, ${counter.asked.size} left to answer`);
ok(all("counter", signed) > all("at90", signed) && all("counter", left) < all("at90", left), "with a counter at market it signs more and leaves fewer");
ok(small.did.length === 0 && small.asked.size === none.asked.size, "nor does one under 1 sf");
ok(high.g.cash === none.g.cash && high.g.nwHistory.at(-1) === none.g.nwHistory.at(-1), "an order that signs nothing moves nothing");
const every = play({ renewAt: 0.9, renewCounter: true, parts: true, keep: 1e6 }, 2e6);
console.log(`all orders on, $2M drawn: did ${[...every.kinds].join(", ")}; most cash unbooked in a month $${every.off.toFixed(4)}`);
ok(["renew", "parts", "sweep"].every((k) => every.kinds.has(k)), "each order did its work");
ok(every.off < 0.005 && none.off < 0.005 && counter.off < 0.005, "every month's cash is booked, with orders and without");
process.exit(bad ? 1 : 0);
