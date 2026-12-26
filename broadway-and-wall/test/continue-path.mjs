// CONTINUE PATH WITHOUT INDEXEDDB — migrate, bump, rebuild twin, fingerprint.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { versionRefusal } = await import("../src/shared/save.ts");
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
    // (cash in the account earns interest, and so does the fee from the day it is back)
    const earned = (g) => g.booksMonthly.at(-1).interest;
    const more = earned(next) - earned(without);
    check(Math.abs(next.cash - without.cash - more - 12_000) < 1 && more >= 0 && more < 12_000 * 0.01, `and its fee is returned (${next.cash - without.cash}, ${more} of it the month's interest on it)`);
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

// THE HARD BREAK, AND PROOF THAT IT FIRES. A save opens on the version this game writes and on no other: the steps that carried
// an older one forward went with the TypeScript engine (#1620). The page says so before the engine sees it
// (state/nativeLoad.ts prepareResume: the region map, the version, then the engine), and the engine will not read one either.
{
  const base = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  base.citySeed = seed; base.citySize = "standard"; base.cityDev = "established";
  const at = (cityIsland, v, citySize = "standard") => Object.assign(structuredClone(base), { cityIsland, v, citySize });
  const engineSays = (s) => { try { return E.prepareSaveForResume(s); } catch (e) { return { ok: false, reason: String(e.message) }; } };

  // v31 the old map generator, v33 the Principal break, v35 to v38 lots cut anew, v39 the last before this one
  for (const v of [31, 33, 35, 36, 37, 38, 39]) {
    check(versionRefusal(v) === "it is from an older version of the game", `a v${v} campaign is refused in plain words`);
    const said = engineSays(at("somewhere", v));
    check(said.ok === false && said.reason.includes(`a save of version ${v} `), `...and the engine does not read it`);
  }
  check(versionRefusal(41) === "it is from a newer version of the game" && engineSays(at("somewhere", 41)).ok === false, "nor one from a version still to come");
  check(versionRefusal(base.v) === null && engineSays(at("somewhere", base.v)).ok === true, `a v${base.v} campaign on a generated island opens normally`);
  check(engineSays(at("manhattan", 39, "14th")).ok === false, "a v39 Manhattan campaign is refused: its plat is now the real cadastre");
  check(engineSays(at("manhattan", 40, "14th")).ok === true, "a v40 Manhattan campaign opens");
  for (const v of [34, base.v]) check(engineSays(at("newalden", v)).ok === false, `a campaign on a removed hand-drawn island is refused (v${v})`);

  // THE REGION MAP WAS TAKEN OUT OF THE GAME (2026-12-08): its saves, current
  // version or not, are refused in plain words before anything reads them.
  for (const v of [base.v, 39]) {
    const out = engineSays(at("region", v, "region"));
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
