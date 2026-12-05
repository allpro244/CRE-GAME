// A FORCED SELLER'S QUIET SALE IS A TALK (step 5 PR12c; firmDeals.ts
// openQuiet / serviceQuiet, rivals.ts the quiet treaty).
//
// A fund at the end of its life (or a platform shedding its tail, or money
// called home) that would rather sell privately to the firm with the best
// number now negotiates with it on the one rulebook, to its own deadline,
// instead of splitting the difference at once. Checked month by month on a
// firm-only town:
//  - each quiet talk's deadline is at or after the month it opened;
//  - the buyer never stands over its walk-away, its offers never fall, and
//    the seller's never rise;
//  - while a talk is open the deed is not on the tape;
//  - a talk that ends is a sale to its buyer at or over the seller's floor,
//    or the deed goes on the tape at the seller's terms (or the seller lost
//    the deed for another reason).
//
//   pnpm engine && node test/quiet-treaty.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

let bad = 0;
const check = (ok, msg) => { if (!ok) { console.log(`  FAIL  ${msg}`); bad++; } };
const C = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(C.parcels));
let g = E.firstListings(E.newGame(Number(process.env.SEED ?? 12007), parcels), parcels, C.bbls);
// The route (rivals.ts: the split against the second number, on private
// capital's voluntary sales, step 6.10) rarely opens on a young town, so
// the talks are opened here as the forced block opens them: each quiet-style
// firm's largest deed, rung to the firm with the best number, to a deadline
// six months out.
let rung = 0;
for (const r of E.livingRivals(g)) {
  if (!["family_office", "private_operator", "owner_user", "developer_owner", "cross_border"].includes(E.mindOf(g, r).capital)) continue;
  const bbl = r.bbls.find((b) => { const rec = E.resolveRec(parcels, g, b); return rec && rec.class !== "land" && rec.bldgArea > 0 && !g.listings.some((l) => l.bbl === b); });
  if (!bbl) continue;
  const rec = E.resolveRec(parcels, g, bbl);
  const grade = E.assetGrade(r, rec);
  const v = E.conveyedValue(g, rec, bbl, false, grade);
  const terms = E.sellerTerms(g, parcels, r, rec, bbl, v, "forced", grade);
  const round = E.bidRound(g, parcels, rec, { bbl, ask: Math.max(1, v), reserve: terms.reserve });
  const [top, second] = [...round.bids].sort((x, y) => y.max - x.max);
  if (!top || top.max < terms.reserve) continue;
  const F = Math.max(terms.reserve, second?.max ?? 0);
  const q = E.openQuiet(g, parcels, r, rec, bbl, { F, A0: terms.ask, T: g.month + 6, top, reason: "fund-life" });
  rung++;
  if (q.kind === "sold") check(q.price >= F && q.price <= E.firmW(top), `${bbl}: a same-month deal sits between the seller's floor and the buyer's walk-away`);
  if (rung >= 12) break;
}
console.log(`rang ${rung} buyers privately at month ${g.month}`);
const MONTHS = Number(process.env.MONTHS ?? 8);
const seen = new Map();
let opened = 0, sold = 0, listed = 0, other = 0, months = 0;
function scan() {
  const open = new Map(Object.values(g.negs ?? {}).filter((n) => n.via === "quiet" && n.state === "open").map((n) => [n.id, n]));
  for (const [id, n] of open) {
    if (!seen.has(id)) opened++;
    check(n.T >= n.openedM, `${id}: deadline ${n.T} at or after it opened (${n.openedM})`);
    const b = E.standing(n, "buyer"), a = E.standing(n, "seller");
    check(!b || b.price <= (n.priv?.W ?? Infinity), `${id}: the buyer stands at or under its walk-away`);
    const prev = seen.get(id);
    // HONEST LIMITS (2026-12-05; firmDeals.ts firmMove): the buyer's offer
    // never falls, unless its number or cheque re-read today (priv.W) is under
    // the offer it stood at: then it re-trades down to its walk-away, no lower
    const W = n.priv?.W ?? Infinity;
    if (prev && b && prev.b) check(b.price >= prev.b || (prev.b > W && b.price <= W && b.price >= Math.min(prev.b, W) - 1000), `${id}: the buyer's offer never falls except back to its walk-away (${prev.b} -> ${b.price}, W ${W})`);
    if (prev && a && prev.a) check(a.price <= prev.a, `${id}: the seller's ask never rises`);
    check(!g.listings.some((l) => l.bbl === n.bbl), `${id}: a deed in quiet talks is not on the tape`);
    seen.set(id, { bbl: n.bbl, buyer: n.buyer.id, seller: n.seller.id, F: n.priv?.F ?? 0, W: n.priv?.W, T: n.T, b: b?.price, a: a?.price, done: false });
  }
  for (const [id, x] of seen) {
    if (x.done || open.has(id)) continue;
    x.done = true;
    if (process.env.VERBOSE) console.log(`  ..   ${id} ended month ${g.month} (T ${x.T}): last ask ${x.a}, last bid ${x.b}, F ${x.F}, W ${x.W}`);
    const owner = E.ownerOf(g, x.bbl);
    const trade = (g.comps ?? []).filter((c) => c.bbl === x.bbl).at(-1);
    if (owner?.id === x.buyer) { sold++; check(!trade || trade.price >= x.F, `${id}: sold at or over the seller's floor`); }
    else if (g.listings.some((l) => l.bbl === x.bbl && l.sellerId === x.seller)) listed++;
    else other++;
  }
}
scan();
for (let k = 0; k < MONTHS; k++) {
  g = E.advanceQuarter(g, parcels, C.bbls, C.adjacency);
  months++;
  scan();
}
check(opened > 0, "at least one quiet talk opened");
console.log(`quiet talks over ${months} months: ${opened} opened · ${sold} sold to the buyer · ${listed} fell through to the tape · ${other} ended otherwise · ${[...seen.values()].filter((x) => !x.done).length} still open`);
console.log(bad ? `\nquiet-treaty: ${bad} FAILED` : "\nquiet-treaty: OK");
process.exit(bad ? 1 : 0);
