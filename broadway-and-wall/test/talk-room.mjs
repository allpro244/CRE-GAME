// THE TALKS A FIRM'S TEAM CAN CARRY (firmDeals.ts talkRoom, tapePursuits;
// 2026-12-04).
//
// Every firm in a listing's room opened a talk on it and kept it to its
// horizon: seed 7777, months 1-24, a one-professional firm held up to 250
// open negotiations and the town 2,300-3,500 on 110-160 listings. A team
// offers on OFFERS_PER_LOOK of its L looks a month [S: GKM 2016 Table 19] and
// keeps a talk at most CHASE_M months, so it carries at most
// ceil(L x OFFERS_PER_LOOK x CHASE_M) [D]; over it, it keeps the pursuits that
// rank first and walks from the rest ("pursuit").
//
//   pnpm engine && node test/talk-room.mjs [seed] [months]
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const seed = Number(process.argv[2] ?? 7777);
const months = Number(process.argv[3] ?? 12);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
console.log("\nTHE ROOM IS THE TEAM'S (talkRoom)\n");
const staffed = E.livingRivals(g).find((r) => !r.builderProf && r.team);
check(!!staffed, `a staffed firm on seed ${seed}`);
if (staffed) {
  const want = Math.ceil(staffed.team.L * E.OFFERS_PER_LOOK * E.CHASE_M);
  check(E.talkRoom(g, staffed) === want, `${staffed.name}: L ${staffed.team.L} looks a month x ${E.OFFERS_PER_LOOK} offered x ${E.CHASE_M} months = ${want} talks (got ${E.talkRoom(g, staffed)})`);
  const big = { ...staffed, team: { ...staffed.team, L: staffed.team.L * 2 } };
  check(E.talkRoom(g, big) > E.talkRoom(g, staffed), "a team that looks at more carries more talks");
}

console.log(`\nNO FIRM CARRIES MORE THAN ITS TEAM CAN, months 1-${months}\n`);
let worst = 0, over = 0, firmMonths = 0, pursuitWalks = 0, townMax = 0;
for (let m = 1; m <= months; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  const open = new Map();
  let town = 0;
  for (const n of Object.values(g.negs ?? {})) {
    if (n.buyer.k !== "firm") continue;
    if (n.state === "walked" && n.why === "pursuit") pursuitWalks++;
    if (n.state !== "open") continue;
    town++;
    open.set(n.buyer.id, (open.get(n.buyer.id) ?? 0) + 1);
  }
  townMax = Math.max(townMax, town);
  const room = E.reading(g, () => new Map((g.rivals ?? []).map((r) => [r.id, open.get(r.id) ? E.talkRoom(g, r) : 0])));
  for (const r of g.rivals ?? []) {
    const k = open.get(r.id) ?? 0;
    if (!k) continue;
    firmMonths++;
    worst = Math.max(worst, k);
    // off the tape (approaches, quiet sales) a firm may already hold more than its room: those are not dropped here
    const offTape = Object.values(g.negs ?? {}).filter((n) => n.state === "open" && n.buyer.k === "firm" && n.buyer.id === r.id && n.via !== "listing").length;
    if (k > Math.max(room.get(r.id), offTape)) { over++; if (over <= 5) console.log(`    month ${g.month}: ${r.name} carries ${k} talks, room ${room.get(r.id)}`); }
  }
}
check(over === 0, `${firmMonths} firm-months in talks, none over its team's room (most held by one firm: ${worst})`);
check(pursuitWalks > 0, `the room binds: ${pursuitWalks} talks walked for a pursuit on file at month ends`);
console.log(`        the town's open talks peak at ${townMax} (2,300-3,500 before the room, seed 7777, months 1-24)`);

console.log(bad ? `\n${bad} FAILED\n` : "\nall passed\n");
process.exit(bad ? 1 : 0);
