// THE SELLER'S READ AGAINST THE APPRAISAL (PLAYTEST_STRATEGY.md, finding
// "flats over shops list for the shops"). At month 2 of each seed, for every
// building a private holder owns: the value the deed conveys (conveyedValue,
// the appraisal's basis) and the holder's own read of what the market pays
// (sellerReadOf, which a review lists at: sim.ts, the annual review), with the
// in-place NOI the read is struck on (inPlace). Grouped by how much of the
// building is flats.
//
//   SEED_LIST=11,22 node tools/playtest/seller-read-probe.mjs
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const S = await import("./strategies.mjs");
const E = await import(join(ROOT, "test", ".engine.mjs"));
const { med } = S.kit;
const MONTH = Number(process.env.MONTH ?? 2);
const SEEDS = process.env.SEED_LIST ? process.env.SEED_LIST.split(",").map(Number) : S.ALL_SEEDS.slice(0, 2);
const rows = [];
for (const ms of SEEDS) {
  S.play("read", ms, MONTH, (x) => {
    if (x.g.month !== MONTH) return;
    for (const bbl of x.c.bbls) {
      if (x.g.holdings[bbl] || E.ownerOf(x.g, bbl)) continue;
      const h = E.holderOf(x.g, x.P, bbl);
      if (!h || h.kind === "lender") continue;
      const rec = E.resolveRec(x.P, x.g, bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      const conv = E.conveyedValue(x.g, rec, bbl, false);
      if (!(conv > 0)) continue;
      const read = E.sellerReadOf(x.g, x.P, rec, bbl, conv, h.id);
      const flats = 1 - E.commercialShare(rec);
      rows.push({ ms, bbl, cls: rec.class, flats, conv, read, r: read > 0 ? read / conv : NaN });
    }
  });
}
const bucket = (lab, a) => a.length && console.log(`${lab.padEnd(30)} n ${String(a.length).padStart(4)}  seller read / conveyed value: median ${med(a.map((o) => o.r)).toFixed(3)}  under 0.5: ${a.filter((o) => o.r < 0.5).length}  under 0.25: ${a.filter((o) => o.r < 0.25).length}  no read: ${a.filter((o) => !Number.isFinite(o.r)).length}`);
bucket("all holder buildings", rows);
bucket("no flats", rows.filter((o) => o.flats <= 0.001));
bucket("flats 0-50% (shops, offices over)", rows.filter((o) => o.flats > 0.001 && o.flats < 0.5));
bucket("flats 50-99% (flats over shops)", rows.filter((o) => o.flats >= 0.5 && o.flats < 0.999));
bucket("all flats", rows.filter((o) => o.flats >= 0.999));
for (const c of ["office", "retail", "industrial", "multifamily"]) bucket(`class ${c}`, rows.filter((o) => o.cls === c));
for (const o of rows.filter((o) => o.r < 0.5)) console.log(`   under half: seed ${o.ms} ${o.bbl} ${o.cls} flats ${o.flats.toFixed(2)} conveyed ${Math.round(o.conv / 1e3)}K read ${Math.round(o.read / 1e3)}K`);
