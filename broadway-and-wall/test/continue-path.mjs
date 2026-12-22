// CONTINUE PATH WITHOUT INDEXEDDB — migrate, bump, rebuild twin, fingerprint.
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
  live.v = 40;
  for (let i = 0; i < 18 && !live.gameOver; i++) {
    live = E.advanceMonth(live, parcels, bbls, adjacency);
  }
  const snap = structuredClone(live);
  snap.varianceApp = {
    bbl: Object.keys(snap.holdings)[0] ?? Object.keys(parcels)[0],
    filedM: snap.month, decideM: snap.month + 6, cost: 12_000, grant: 1.5, odds: 0.4,
  };

  const prepared = E.prepareSaveForResume(snap);
  check(prepared.ok === true, "v40 campaign prepares for resume after migration");
  check(prepared.state?.v === 40, "prepare keeps save version at current");
  {
    const next = E.advanceMonth(structuredClone(prepared.state), parcels, bbls, adjacency);
    check(!next.varianceApp && !next.varianceApps, "a zoning hearing from an older save ends the first month played");
    check((next.news ?? []).some((n) => /your hearing for .* is off/.test(n.text)), "the news says so");
    const plain = structuredClone(prepared.state); delete plain.varianceApp; delete plain.varianceApps;
    const without = E.advanceMonth(plain, parcels, bbls, adjacency);
    check(Math.abs(next.cash - without.cash - 12_000) < 1, "and its fee is returned");
  }

  let resumed = prepared.state; delete resumed.varianceApp; delete resumed.varianceApps;
  let twin = structuredClone(live);
  for (let i = 0; i < 12 && !resumed.gameOver; i++) {
    resumed = E.advanceMonth(resumed, parcels, bbls, adjacency);
    twin = E.advanceMonth(twin, parcels, bbls, adjacency);
  }
  check(fingerprint(resumed) === fingerprint(twin),
    "migrated Continue path matches an uninterrupted twin over 12 months");
}

// THE HARD BREAK, AND PROOF THAT IT FIRES.
{
  const base = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  base.citySeed = seed; base.citySize = "standard"; base.cityDev = "established";

  const gen = structuredClone(base); gen.cityIsland = "somewhere"; gen.v = 31;
  const genOut = E.prepareSaveForResume(gen);
  check(genOut.ok === false, "a pre-v39 campaign on a GENERATED island is refused");
  check(/older map generator/.test(genOut.reason ?? ""),
    "...and says the island moved, not just 'older build'");

  const drawn = structuredClone(base); drawn.cityIsland = "newalden"; drawn.v = 34;
  check(E.prepareSaveForResume(drawn).ok === false,
    "a campaign on a removed hand-drawn island is refused");

  // THE REGION MAP WAS TAKEN OUT OF THE GAME (2026-12-08): its saves, current
  // version or not, are refused in plain words before anything reads them.
  for (const v of [base.v, 39]) {
    const region = structuredClone(base); region.cityIsland = "region"; region.citySize = "region"; region.v = v;
    const out = E.prepareSaveForResume(region);
    check(out.ok === false && out.reason === "This save is on the region map, which has been removed from the game.",
      `a region-map campaign (v${v}) is refused with the region message`);
  }

  const other33 = structuredClone(base); other33.cityIsland = "somewhere"; other33.v = 33;
  check(E.prepareSaveForResume(other33).ok === false,
    "a v33 campaign on a generated island is refused too — that 33 was the Principal break, not this one");

  const now = structuredClone(base); now.cityIsland = "somewhere"; now.v = 39;
  check(E.prepareSaveForResume(now).ok === true,
    "a v39 campaign on a generated island opens normally");

  // Manhattan's ground moved at v40 (the real cadastre); the generated
  // island's did not, which is why the v39 row above still opens.
  const mh39 = structuredClone(base); mh39.cityIsland = "manhattan"; mh39.citySize = "14th"; mh39.v = 39;
  check(E.prepareSaveForResume(mh39).ok === false,
    "a v39 Manhattan campaign is refused — its plat is now the real cadastre");
  const mh40 = structuredClone(base); mh40.cityIsland = "manhattan"; mh40.citySize = "14th"; mh40.v = 40;
  check(E.prepareSaveForResume(mh40).ok === true,
    "a v40 Manhattan campaign opens");

  const old38 = structuredClone(base); old38.cityIsland = "somewhere"; old38.v = 38;
  check(E.prepareSaveForResume(old38).ok === false,
    "a v38 campaign is refused — the plat overhaul recut the lots");

  const old37 = structuredClone(base); old37.cityIsland = "somewhere"; old37.v = 37;
  check(E.prepareSaveForResume(old37).ok === false,
    "a v37 campaign is refused — the creek path recut the lots");

  const old36 = structuredClone(base); old36.cityIsland = "somewhere"; old36.v = 36;
  check(E.prepareSaveForResume(old36).ok === false,
    "a v36 campaign is refused — creek capsules recut the lots");

  const old35 = structuredClone(base); old35.cityIsland = "somewhere"; old35.v = 35;
  check(E.prepareSaveForResume(old35).ok === false,
    "a v35 campaign is refused — coast programmes recut the lots");
}

{
  const g = E.newGame(seed, parcels);
  delete g.citySeed;
  const prepared = E.prepareSaveForResume(g);
  check(prepared.ok === false, "campaign without a city seed is refused");
}

console.log("");
process.exit(bad ? 1 : 0);
