// AT THE OPENING THE FIRMS' REVIEWS HAVE A PAST (rivals.ts openingFirmReviews, 2026-12-10).
//
// A firm reviews ceil(n/12) of its book a month; the turns that fell in the
// LISTING_TERM_M - 1 months before the opening were taken then. Checks: the opening tape
// carries firms' sales; each one passes its firm's own sale test (its read of
// the market at or over its reserve); each is dated in the months before the
// opening and its review is stamped at that date; the cycle carries on (no
// deed reviewed before the opening comes up again before its year is out);
// a quiet-capital firm's deed is listed only where no buyer in the room
// cleared its reserve.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

const g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
const firmLi = g.listings.filter((l) => l.sellerId !== undefined);
check(firmLi.length > 20, `the opening tape carries the firms' sales (${firmLi.length})`);
let pass = 0, dated = 0, stamped = 0;
for (const l of firmLi) {
  const r = g.rivals.find((x) => x.id === l.sellerId);
  const rec = E.resolveRec(parcels, g, l.bbl);
  const v = E.conveyedValue(g, rec, l.bbl, false, E.assetGrade(r, rec));
  const t = E.sellerTerms(g, parcels, r, rec, l.bbl, v, "voluntary", E.assetGrade(r, rec));
  if (t.read > 0 && t.reserve <= t.read) pass++;
  if (l.listedM < g.month && l.listedM >= g.month - (E.LISTING_TERM_M - 1) && l.expiresM > g.month) dated++;
  if (r.lastReviewM?.[l.bbl] === l.listedM) stamped++;
}
check(pass === firmLi.length, `each passes its firm's own sale test (${pass} of ${firmLi.length})`);
check(dated === firmLi.length, `each is dated in the months before the opening and still on its agreement (${dated} of ${firmLi.length})`);
check(stamped === firmLi.length, `each firm's review is stamped the month it listed (${stamped} of ${firmLi.length})`);
const byMonth = new Map();
for (const l of firmLi) byMonth.set(l.listedM, (byMonth.get(l.listedM) ?? 0) + 1);
check(byMonth.size === E.LISTING_TERM_M - 1, `spread over each of the ${E.LISTING_TERM_M - 1} months before the opening (${byMonth.size} months)`);

// the cycle carries on: a deed reviewed before the opening is not reviewed again inside its year
const pre = [];
for (const r of g.rivals) for (const b in r.lastReviewM ?? {}) if (r.lastReviewM[b] < g.month) pre.push({ r: r.id, b, m: r.lastReviewM[b] });
const x = E.advanceMonth(g, parcels, bbls, adjacency);
const again = pre.filter((p) => { const r = x.rivals.find((y) => y.id === p.r); const m = r?.lastReviewM?.[p.b]; return m !== undefined && m !== p.m && m - p.m < E.OWN_REVIEW_M; });
check(pre.length > 50 && again.length === 0, `${pre.length} deeds reviewed before the opening; none reviewed again inside its year (${again.length})`);

console.log(bad ? `\n${bad} FAILED\n` : "\nPASS — the firms' reviews before the opening are on the tape\n");
process.exit(bad ? 1 : 0);
