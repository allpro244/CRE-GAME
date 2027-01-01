// A RELIEF REQUEST THE AUTO-LEASE DESK ANSWERS IS ANSWERED ONCE.
//
//   pnpm engine && pnpm exec node test/relief-ask-once.mjs
//
// Found in play (seed 20261, 137 Quimby St): the desk declined a tenant's
// request, and because the answer was handed back with Object.assign — which
// copies keys and cannot remove the deleted `asks` — the request stayed on the
// desk. It was "declined" again the next month, the card kept asking the player
// to answer by May after the tenant had filed and gone, and Deals still offered
// Grant / Decline ("That tenant is no longer on the roll"). A request the desk
// GRANTED was logged "lapsed unanswered" a month later and strained the tenant.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
console.log("\nA RELIEF REQUEST IS ANSWERED ONCE\n");

const { parcels, bbls } = loadCity(0, E.normalizeParcels);
/** The space let by lease: everything but the flats. */
const shops = (rec) => E.leasableUses(rec).reduce((a, u) => a + E.useRentableSf(rec, u), 0);
/** Let commercial buildings on the opening tape, each bought for cash and put on auto-lease, with the tenant that asks:
 * a small one, since a tenant with most of the space, or 10,000 sf, comes to the owner. */
function* bought() {
  for (let seed = 9001; seed < 9005; seed++) {
    const g = E.firstListings(E.newGame(seed, parcels, 80_000_000), parcels, bbls);
    for (const L of g.listings ?? []) {
      const rec = E.resolveRec(parcels, g, L.bbl);
      if (!rec || rec.class === "land" || rec.class === "multifamily" || L.ask > g.cash) continue;
      const r = E.executePurchase(g, parcels, L.bbl, L.ask, "cash", false, 1), h = r.s?.holdings[L.bbl];
      const small = r.err ? -1 : h.tenants.findIndex((t) => t.sf < 10_000 && t.sf < 0.35 * shops(rec));
      if (small < 0) continue;
      h.autoLease = true; h.stance = 0; r.s.lois = [];
      yield { g0: r.s, bbl: L.bbl, rec, small };
    }
  }
}
const seen = { declined: 0, granted: 0, waits: 0 };
for (const { g0, bbl, rec, small } of bought()) {
  const t0 = g0.holdings[bbl].tenants[small];
  /** The state with the tenant asking for `psf`, and the desk worked on it. */
  const asked = (psf, sf = t0.sf) => {
    const g = structuredClone(g0);
    if (sf !== t0.sf) g.holdings[bbl].tenants = [{ ...g.holdings[bbl].tenants[small], sf }];
    g.asks = [{ id: 1, bbl, name: t0.name, tenantStartM: t0.startM, sf, currentPsf: t0.rentPsf, askPsf: +psf.toFixed(2), addM: 24,
      arrivedM: g.month, expiresM: g.month + 3 }];
    E.autoLeaseDesk(g, parcels);
    return g;
  };
  const said = (g, what) => g.news.filter((n) => n.text.startsWith(what) && n.text.includes(t0.name)).length;
  const fair = Math.max(t0.rentPsf, E.managedRentPsfYr(rec, g0.econ, g0.holdings[bbl], t0.use ?? rec.class) * 1.01);
  // half the rent, which the desk on Market mostly declines; then the rent it would sign anyway, which it grants
  for (const psf of [t0.rentPsf / 2, fair]) {
    const g = asked(psf), answer = said(g, "Relief granted") ? "granted" : "declined";
    if (seen[answer]++ && !g.asks?.length) continue;
    check(!g.asks?.length, `${answer}: the request is off the desk (${g.asks?.length ?? 0} left)`);
    E.autoLeaseDesk(g, parcels);
    check(said(g, `Relief ${answer}`) === 1, `${answer} once, said once (${said(g, `Relief ${answer}`)} news lines after a second month)`);
    const t = g.holdings[bbl].tenants.find((x) => x.name === t0.name && x.startM === t0.startM), add = answer === "granted" ? 24 : 0;
    check(t.endM === t0.endM + add, `and the lease runs ${t.endM - t0.endM} months longer (${add} due)`);
  }
  // a tenant with most of the building: where the desk would decline, its request waits for the owner, and is said so once
  const g = seen.waits ? null : asked(t0.rentPsf / 2, Math.round(rec.bldgArea * 0.9));
  if (g && !said(g, "Relief granted")) {
    seen.waits++;
    E.autoLeaseDesk(g, parcels);
    check(g.asks?.length === 1, `most of the building: the request waits for the owner (${g.asks?.length ?? 0} left)`);
    check(g.autoLeaseLog?.filter((e) => e.v === "referred").length === 1, "and is counted once as referred");
  }
  if (Object.values(seen).every(Boolean)) break;
}
for (const [what, n] of Object.entries(seen)) check(n, `a request the desk ${{ declined: "declines", granted: "grants", waits: "leaves to the owner" }[what]} was found`);
console.log(bad ? `\nrelief-ask-once: ${bad} FAILED\n` : "\nrelief-ask-once: ok\n");
process.exit(bad ? 1 : 0);
