// CONTINUE PATH WITHOUT INDEXEDDB — prepare, resume, rebuild twin, fingerprint.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels, adjacency, bbls, seed } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

const fingerprint = (g) => JSON.stringify({
  month: g.month,
  cash: Math.round(g.cash),
  holdings: Object.keys(g.holdings).sort(),
  listings: g.listings.map((l) => l.bbl).sort(),
  rentOffice: +(g.econ.rentIdx.office).toFixed(4),
  vacOffice: +(g.econ.cityVac?.office ?? 0).toFixed(5),
});

console.log("\nCONTINUE PATH\n");

{
  let live = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  live.citySeed = seed;
  live.cityIsland = "somewhere";
  live.citySize = "standard";
  live.cityDev = "established";
  for (let i = 0; i < 18 && !live.gameOver; i++) {
    live = E.advanceMonth(live, parcels, bbls, adjacency);
  }
  const snap = structuredClone(live);
  const filed = Object.keys(snap.holdings)[0] ?? Object.keys(parcels)[0];
  snap.varianceApp = {
    bbl: filed, filedM: snap.month, decideM: snap.month + 6, cost: 12_000, grant: 1.5, odds: 0.4,
  };

  const prepared = E.prepareSaveForResume(snap);
  check(prepared.ok === true, "v40 campaign prepares for resume");
  check(prepared.state?.v === 40, "prepare keeps save version at current");

  let resumed = prepared.state;
  let twin = structuredClone(live);
  for (let i = 0; i < 12 && !resumed.gameOver; i++) {
    resumed = E.advanceMonth(resumed, parcels, bbls, adjacency);
    twin = E.advanceMonth(twin, parcels, bbls, adjacency);
    if (i === 0) check(!resumed.varianceApp && !!resumed.varianceApps?.[filed], "the first month moves a single variance filing into the book of filings");
  }
  check(fingerprint(resumed) === fingerprint(twin),
    "the Continue path matches an uninterrupted twin over 12 months");
}

// THE HARD BREAK, AND PROOF THAT IT FIRES: a save from before version 40 is
// not opened, on any island. The engine refuses it by its version, and the
// page shows the reason (state/nativeLoad.ts).
const oldRefusal = (s) => { try { E.prepareSaveForResume(s); return null; } catch (e) { return e.message; } };
{
  const base = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  base.citySeed = seed; base.citySize = "standard"; base.cityDev = "established";
  check(base.v === 40, `a new campaign is version ${base.v}`);

  for (const [island, v] of [["somewhere", 31], ["somewhere", 33], ["somewhere", 35], ["somewhere", 36], ["somewhere", 37], ["somewhere", 38], ["somewhere", 39], ["manhattan", 39]]) {
    const old = structuredClone(base); old.cityIsland = island; old.v = v;
    if (island === "manhattan") old.citySize = "14th";
    const why = oldRefusal(old);
    check(why?.includes(`a save of version ${v} `), `a v${v} campaign on ${island === "manhattan" ? "Manhattan" : "a generated island"} is refused by its version`);
  }

  const now = structuredClone(base); now.cityIsland = "somewhere";
  check(E.prepareSaveForResume(now).ok === true, "a v40 campaign on a generated island opens normally");
  const mh40 = structuredClone(base); mh40.cityIsland = "manhattan"; mh40.citySize = "14th";
  check(E.prepareSaveForResume(mh40).ok === true, "a v40 Manhattan campaign opens");

  const drawn = structuredClone(base); drawn.cityIsland = "newalden";
  const drawnOut = E.prepareSaveForResume(drawn);
  check(drawnOut.ok === false && /hand-drawn island/.test(drawnOut.reason), "a campaign on a removed hand-drawn island is refused");
  const later = structuredClone(base); later.cityIsland = "a-later-island";
  const laterOut = E.prepareSaveForResume(later);
  check(laterOut.ok === false && laterOut.reason.includes("a-later-island"), "a campaign on an island this build does not have is refused, by name");

  // THE REGION MAP WAS TAKEN OUT OF THE GAME (2026-12-08): its saves, current
  // version or not, are refused in plain words before anything reads them.
  for (const v of [base.v, 39]) {
    const region = structuredClone(base); region.cityIsland = "region"; region.citySize = "region"; region.v = v;
    const out = E.prepareSaveForResume(region);
    check(out.ok === false && out.reason === "This save is on the region map, which has been removed from the game.",
      `a region-map campaign (v${v}) is refused with the region message`);
  }
}

{
  const g = E.newGame(seed, parcels);
  delete g.citySeed;
  const prepared = E.prepareSaveForResume(g);
  check(prepared.ok === false, "campaign without a city seed is refused");
}

console.log("");
process.exit(bad ? 1 : 0);
