// A half-built building is finished, cleared or sold; it does not stand for decades. In 50-year games lots stood
// half-built for up to 40 years: a firm that owned one had to hold $2M of idle cash (in 1980s money) to finish a job
// that needed a few hundred thousand, a sponsor could never restart its own job however rich it became, an owner
// that could not pay never sold, and builders bought frames with no money left to finish them.
//
//   node test/stalled-frames.mjs
import assert from "node:assert/strict";
import { harnessEngine } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const step = (s, name) => {
  E.touched(s); E.checkpoint(s);
  const r = E.rs.state_step_held(name);
  assert.ok(!r.startsWith("error"), r);
  return JSON.parse(E.heldText());
};

/** A town with one stalled job on a bare lot, held by `owner`; every other firm is broke unless `rich` names it. */
function town({ sponsor, ownerCash, rich = null, listedM }) {
  const s = E.newGame(777, parcels);
  s.month = 60;
  const builders = s.rivals.filter((r) => !r.failedM && s.minds?.[r.id]?.build !== "none" && r.builderProf);
  const [own, other] = builders.length > 1 ? builders : s.rivals;
  const held = new Set(s.rivals.flatMap((r) => r.bbls));
  const bbl = bbls.find((b) => parcels[b].class === "land" && !held.has(b) && !s.holdings[b] && parcels[b].lotArea > 4000 && !s.cityJobs?.some((j) => j.bbl === b));
  assert.ok(own && other && bbl, "a builder, a rival builder and a bare lot");
  for (const r of s.rivals) if (r !== own && r !== other) r.cash = 0;
  own.cash = ownerCash; other.cash = rich ?? 0;
  own.bbls.push(bbl); (own.heldSince ??= {})[bbl] = 40;
  s.listings = s.listings.filter((l) => l.bbl !== bbl);
  const cost = 3_000_000;
  s.cityJobs = [...(s.cityJobs ?? []), { bbl, use: "multifamily", sf: Math.round(parcels[bbl].lotArea * 1.8), floors: 3, startM: 24, deliverM: 48, cost, spent: cost - 700_000,
    equityLeft: 0, debt: 0, commitment: 1_900_000, ratePct: 8, lender: "Alden Savings & Trust", orphaned: true, ...(sponsor ? { firmId: own.id } : {}), ...(listedM != null ? { listedM } : {}) }];
  return { s, bbl, own: own.id, other: other.id };
}
const jobOn = (s, bbl) => s.cityJobs.find((j) => j.bbl === bbl);

{
  const t = town({ sponsor: false, ownerCash: 1_500_000 });
  const after = step(t.s, "rescueOrphan"), j = jobOn(after, t.bbl);
  check(j?.orphaned === false && j.firmId === t.own, "an owner with $1.5M finishes a job that needs $0.7M");
}
{
  const t = town({ sponsor: true, ownerCash: 60_000_000, listedM: 53 });
  const after = step(t.s, "rescueOrphan"), j = jobOn(after, t.bbl);
  check(j?.orphaned === false && j.firmId === t.own, "a sponsor that still holds the land restarts its own job once it has the money");
}
{
  const t = town({ sponsor: false, ownerCash: 5_000, rich: 60_000_000 });
  const after = step(step(t.s, "rescueOrphan"), "orphanToTape"), j = jobOn(after, t.bbl), li = after.listings.find((l) => l.bbl === t.bbl);
  check(j?.orphaned === true, "an owner with no money does not restart it");
  check(li?.sellerId === t.own && li.halfBuilt && !li.distress, "it puts the site and frame up for sale");
}
{
  const t = town({ sponsor: false, ownerCash: 60_000_000 });
  const after = step(step(t.s, "rescueOrphan"), "orphanToTape");
  check(!after.listings.some((l) => l.bbl === t.bbl), "an owner that restarts it does not list it");
}
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
