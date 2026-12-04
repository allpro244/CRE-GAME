// HOW DIFFERENTLY DO BUYERS SEE THE SAME DEAL? (BUYERS_HANDOFF.md)
//
// Runs a town MONTHS months (default 24), then puts up to N buildings (and N
// vacant lots) through the street's own bid round (propmarket.ts bidRound /
// the land round) at their appraisal, and reports:
//   - bidders per round
//   - each bidder's room: its walk-away (min of its own number and what it can
//     fund) over its bid — what a seller's counter has to work with
//   - the spread of the bidders' own numbers in a room (max/min - 1)
//   - who bids, by style
//
//   pnpm engine && node tools/buyer-variety.mjs            (BW_SEED / BW_SIZE as test/city.mjs)
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
const MONTHS = Number(process.env.MONTHS ?? 24), N = Number(process.env.N ?? 120);
const c = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(7919, c.parcels), c.parcels, c.bbls);
for (let m = 0; m < MONTHS; m++) g = E.advanceQuarter(g, c.parcels, c.bbls, c.adjacency);
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const pct = (x) => (x * 100).toFixed(1) + "%";
function report(label, rounds) {
  const ns = [], gaps = [], spreads = [], styles = {};
  for (const r of rounds) {
    if (!r.bids.length) continue;
    ns.push(r.bids.length);
    for (const b of r.bids) {
      gaps.push(Math.min(b.max, b.afford ?? b.max) / b.bid - 1);
      styles[b.r.capital] = (styles[b.r.capital] ?? 0) + 1;
    }
    if (r.bids.length >= 2) { const mx = r.bids.map((b) => b.max); spreads.push(Math.max(...mx) / Math.min(...mx) - 1); }
  }
  console.log(`\n${label}: ${ns.length} rounds with bids`);
  console.log(`  bidders per round  p25 ${q(ns, .25)}  median ${q(ns, .5)}  p75 ${q(ns, .75)}`);
  console.log(`  walk-away over bid p10 ${pct(q(gaps, .1))}  p25 ${pct(q(gaps, .25))}  median ${pct(q(gaps, .5))}  p75 ${pct(q(gaps, .75))}  p90 ${pct(q(gaps, .9))}  · under 1%: ${pct(gaps.filter((x) => x < 0.01).length / Math.max(1, gaps.length))}`);
  console.log(`  own-number spread  p25 ${pct(q(spreads, .25))}  median ${pct(q(spreads, .5))}  p75 ${pct(q(spreads, .75))}`);
  console.log(`  bidders by style   ${Object.entries(styles).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
}
const recs = c.bbls.map((b) => E.resolveRec(c.parcels, g, b)).filter(Boolean);
const bld = recs.filter((r) => r.class !== "land" && r.bldgArea > 20000).slice(0, N)
  .map((rec) => E.bidRound(g, c.parcels, rec, { bbl: rec.bbl, ask: E.marketAppraisal(g, rec, rec.bbl, undefined, c.parcels) }));
report("BUILDINGS", bld);
const lots = recs.filter((r) => r.class === "land" && r.lotArea > 3000 && !g.holdings[r.bbl]).slice(0, N)
  .map((rec) => { try { return E.landBidRound(g, c.parcels, rec, { bbl: rec.bbl, ask: E.marketAppraisal(g, rec, rec.bbl, undefined, c.parcels) }); } catch (err) { console.error(String(err)); return { bids: [] }; } });
report("VACANT LOTS", lots);
