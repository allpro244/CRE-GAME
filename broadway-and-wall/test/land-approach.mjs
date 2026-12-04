// ONE OWNER OF EMPTY DIRT, ONE NUMBER — WHOEVER RINGS.
//
// A private owner of a vacant lot has a reservation: `ownerAskPsf` (value.ts),
// the land price read through the owners' learned belief and the owner's own
// persistent misread. The listing stamps it as the floor (sim.ts) and every
// builder in town underwrites the lot at it (dev.ts planDevelopment's default
// land basis). The player's direct approach (`approachOwner`) and a firm's
// call (`ownerAnswersCall`, offmarket.ts) used to build a second number for
// the same owner — a going-concern premium of 1.06-1.56x on empty dirt, a
// fresh misread, the holder's premium and the dream — so the approach floor
// ran p50 2.56x what the town's builders paid on the very lots they built
// (seed 12007, months 1-40), and the desk read hurdle 0.80 there against 0.99
// at the builders' price. One owner, two reservations (CLAUDE.md fake #3;
// PARITY_PLAN: one rulebook). See actions.ts vacantPrivateLot.
//
// For every private vacant lot at each sampled date this asks the owner on a
// clone (its stream reseeded per lot, or every call would draw the same
// refusal) and requires, whenever the owner talks:
//   - the stored floor is round(ownerAskPsf x lot x (1 + the player's own
//     assemblage holdout) / 1000) x 1000 — no holdout with no neighbours owned;
//   - any named ask is at or over that floor;
//   - the desk's default land basis (what the town's builders pay) equals the
//     floor to within the $1,000 rounding when there is no holdout;
//   - a firm ringing the same owner meets the same floor.
//
//   pnpm engine && node test/land-approach.mjs
import { assertFreshBundle } from "./fresh.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ?? join(HERE, ".engine.mjs"));
if (!process.env.ENGINE) assertFreshBundle();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);

const SEEDS = (process.env.SEEDS ?? "12007,550991").split(",").map(Number);
const MONTHS = (process.env.MONTHS ?? "0,36").split(",").map(Number);
const USES = ["multifamily", "retail", "office", "industrial"];

// A per-lot stream position: FNV-1a of the lot and the month, never 0.
const seedOf = (key) => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) || 1;
};
const reseed = (g, key, chans) => {
  const h = seedOf(key);
  if (!g.streams) return { ...g, rng: h };
  const streams = { ...g.streams };
  for (const c of chans) streams[c] = h;
  return { ...g, streams, ...(chans.includes("econ") ? { rng: h } : {}) };
};

console.log("\nLAND APPROACH — a private owner of empty dirt names the reservation the town's builders pay\n");
let lots = 0, talked = 0, quoted = 0, refused = 0, deskChecked = 0, firmTalked = 0, bad = 0;
const fails = [];
const fail = (msg) => { bad++; if (fails.length < 8) fails.push(msg); };
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  let m = 0;
  for (const M of MONTHS) {
    while (m < M) { if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; g = E.advanceMonth(g, parcels, bbls, adjacency); m++; }
    for (const bbl of bbls) {
      const rec = E.resolveRec(parcels, g, bbl);
      if (!rec || rec.class !== "land" || !(rec.lotArea > 0) || rec.bldgArea > 0) continue;
      if (E.ownerOf(g, bbl) || E.isCivicLand(g, bbl) || g.holdings[bbl] || g.developments?.[bbl]) continue;
      if (g.listings.some((l) => l.bbl === bbl) || g.approaches?.[bbl]) continue;
      lots++;
      const res = Math.round(E.ownerAskPsf(rec, g.econ) * rec.lotArea / 1000) * 1000;
      const where = `seed ${seed} m${M} ${bbl}`;
      // The player's call.
      const r = E.approachOwner(reseed(g, `${bbl}:${M}`, ["econ", "sales"]), parcels, adjacency, bbl);
      if (r.err) { fail(`${where}: approach erred (${r.err})`); continue; }
      if (r.refused) { refused++; }
      else {
        talked++;
        const ap = r.s.approaches[bbl];
        const pressure = E.assemblagePressure(g, adjacency, bbl);
        const want = Math.round(E.ownerAskPsf(rec, g.econ) * rec.lotArea * (1 + 0.22 * pressure + 0.55 * Math.pow(pressure, 3)) / 1000) * 1000;
        if (ap.reserve !== want) fail(`${where}: approach floor ${ap.reserve} vs owner's reservation ${want}`);
        if (ap.ask !== undefined) { quoted++; if (!(ap.ask >= ap.reserve)) fail(`${where}: ask ${ap.ask} under floor ${ap.reserve}`); }
        if (pressure === 0) {
          for (const use of USES) {
            const p = E.planDevelopment(g, parcels, bbl, use, 1, 0.5, "gmp", undefined, undefined, undefined, 0.5, undefined);
            if (!p) continue;
            deskChecked++;
            if (Math.abs(p.landBasis - ap.reserve) > 1000) fail(`${where}: desk's land basis ${p.landBasis} vs approach floor ${ap.reserve}`);
            break;
          }
        }
      }
      // A firm ringing the same owner.
      const held = E.holderOf(g, parcels, bbl);
      // (step 5 PR12a: the same owner, the same number, times only the
      // holdout the calling firm's own neighbours earn — none, for most)
      const firm = (g.rivals ?? []).find((r) => r.failedM === undefined);
      if (!firm) continue;
      const fp = E.assemblagePressure(g, adjacency, bbl, firm);
      const fres = Math.round(E.ownerAskPsf(rec, g.econ) * rec.lotArea * (1 + 0.22 * fp + 0.55 * Math.pow(fp, 3)) / 1000) * 1000;
      const a = E.ownerAnswersCall(reseed(g, `${bbl}:${M}:firm`, ["calls"]), parcels, adjacency, rec, held, firm, "calls");
      if (!a.refused) {
        firmTalked++;
        if (a.reserve !== fres) fail(`${where}: firm's call met floor ${a.reserve} vs owner's reservation ${fres}`);
        if (fp === 0 && a.reserve !== res) fail(`${where}: a firm with no neighbours met ${a.reserve}, not the owner's reservation ${res}`);
      }
    }
  }
}
console.log(`  ${lots} private vacant lots; the player's call: ${refused} refused, ${talked} talked (${quoted} named a price); desk basis checked on ${deskChecked}; firms' calls answered ${firmTalked}`);
for (const f of fails) console.log(`  · ${f}`);
if (lots < 40 || talked < 20 || deskChecked < 20 || firmTalked < 20) { console.log(`  FAIL  too few lots sampled to mean anything`); process.exit(1); }
if (bad) { console.log(`  FAIL  ${bad} disagreements — the owner has two numbers`); process.exit(1); }
console.log("  OK    one owner, one number: the approach, a firm's call and the builders' basis agree\n");
