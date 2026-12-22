// ONE OWNER OF EMPTY DIRT, ONE NUMBER — WHOEVER RINGS.
//
// A private owner of a vacant lot has a reservation: `owner_ask_psf`
// (month/deskcalls.rs), the land price read through the owners' learned belief
// and the owner's own persistent misread. The listing stamps it as the floor
// and every builder in town underwrites the lot at it (the development desk's
// default land basis). The
// player's direct approach (`approachOwner`) and a firm's call
// (`owner_answers_call`) meet the same number: one owner, one reservation.
//
// For every private vacant lot at each sampled date this asks the owner on a
// clone (its streams reseeded per lot, or every call would draw the same
// refusal) and requires, whenever the owner talks:
//   - the stored floor is round(ownerAskPsf x lot x (1 + the player's own
//     assemblage holdout) / 1000) x 1000 — no holdout with no neighbours owned;
//   - any named ask is at or over that floor;
//   - the desk's default land basis (what the town's builders pay) equals the
//     floor to within the $1,000 rounding when there is no holdout;
//   - a firm ringing the same owner meets the same floor.
//
//   node test/land-approach.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
process.env.BW_SIZE ??= "town";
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
const reseed = (key, chans) => Object.fromEntries(chans.map((c) => [c, seedOf(key)]));

console.log("\nLAND APPROACH — a private owner of empty dirt names the reservation the town's builders pay\n");
let lots = 0, talked = 0, quoted = 0, refused = 0, deskChecked = 0, firmTalked = 0, pressed = 0, bad = 0;
const fails = [];
const fail = (msg) => { bad++; if (fails.length < 8) fails.push(msg); };
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  E.loadTown(parcels, adjacency);
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  let m = 0;
  for (const M of MONTHS) {
    while (m < M) { if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; g = E.advanceMonth(g, parcels, bbls, adjacency); m++; }
    E.reading(g, () => { for (const bbl of bbls) {
      const rec = E.resolveRec(parcels, g, bbl);
      if (!rec || rec.class !== "land" || !(rec.lotArea > 0) || rec.bldgArea > 0) continue;
      if (E.ownerOf(g, bbl) || E.isCivicLand(g, bbl) || g.holdings[bbl] || g.developments?.[bbl]) continue;
      if (g.listings.some((l) => l.bbl === bbl) || g.approaches?.[bbl]) continue;
      lots++;
      const res = Math.round(E.ownerAskPsf(rec, g.econ) * rec.lotArea / 1000) * 1000;
      const where = `seed ${seed} m${M} ${bbl}`;
      // The player's call.
      const r = E.callOwner(g, bbl, reseed(`${bbl}:${M}`, ["econ", "sales"]));
      if (r.err) { fail(`${where}: approach erred (${r.err})`); continue; }
      if (r.approach.refused) { refused++; }
      else {
        talked++;
        const ap = r.approach;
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
      // (the same owner, the same number, times only the holdout the calling firm's own neighbours earn: none, for most)
      // (a firm next door calls where there is one)
      const nextDoor = (adjacency[bbl] ?? []).map((n) => E.ownerOf(g, n)).find((r) => r && r.failedM === undefined);
      const firm = nextDoor ?? (g.rivals ?? []).find((r) => r.failedM === undefined);
      if (!firm) continue;
      const fp = E.assemblagePressure(g, adjacency, bbl, firm);
      const fres = Math.round(E.ownerAskPsf(rec, g.econ) * rec.lotArea * (1 + 0.22 * fp + 0.55 * Math.pow(fp, 3)) / 1000) * 1000;
      const a = E.ownerAnswersCall(g, parcels, adjacency, rec, held, firm, "calls", reseed(`${bbl}:${M}:firm`, ["calls"]));
      if (!a.refused) {
        firmTalked++;
        if (fp > 0) pressed++;
        if (a.reserve !== fres) fail(`${where}: firm's call met floor ${a.reserve} vs owner's reservation ${fres}`);
        if (fp === 0 && a.reserve !== res) fail(`${where}: a firm with no neighbours met ${a.reserve}, not the owner's reservation ${res}`);
      }
    } });
  }
}
console.log(`  ${lots} private vacant lots; the player's call: ${refused} refused, ${talked} talked (${quoted} named a price); desk basis checked on ${deskChecked}; firms' calls answered ${firmTalked}, ${pressed} of them from next door`);
for (const f of fails) console.log(`  · ${f}`);
if (lots < 40 || talked < 20 || deskChecked < 20 || firmTalked < 20 || pressed < 5) { console.log(`  FAIL  too few lots sampled to mean anything`); process.exit(1); }
if (bad) { console.log(`  FAIL  ${bad} disagreements — the owner has two numbers`); process.exit(1); }
console.log("  OK    one owner, one number: the approach, a firm's call and the builders' basis agree\n");
