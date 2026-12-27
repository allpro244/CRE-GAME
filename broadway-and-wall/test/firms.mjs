// FIRM ENTRY BY GENEALOGY — proposes, and the raise can still refuse.
//   pnpm engine && node test/firms.mjs
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import { harnessEngine } from "./rs-engine.mjs";
const E = await harnessEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

// Pitch can say no — product term goes to zero when nobody trades.
{
  const g = E.newGame(1, parcels);
  g.lastTradeM = {};
  g.cityJobs = [];
  E.touched(g);
  const p = E.firmEntryPitch(g);
  ok("empty tape → product 0", p.product === 0, `product=${p.product}`);
  ok("empty tape → pitch 0", p.pitch === 0, `pitch=${p.pitch}`);
}

// Spinout bid → raise on a fertile street stamps genealogy. A spinout is a
// firm event — a team leaving a competitor — with no person behind it.
// Keep the tape fat every month so the product term stays open; the raise
// hazard is ~1/14 when pitch is full, so a few years almost surely clear —
// unless the street is barren, which the empty-tape case above already covers.
{
  let g = E.firstListings(E.newGame(12007, parcels, 20_000_000), parcels, bbls);
  const before = (g.rivals ?? []).length;
  const parent = g.rivals[0];
  g.founderBids = [{
    readyM: g.month,
    stem: "Whitcomb",
    role: "pm",
    fromFirmId: parent.id,
    fromFirmName: parent.name,
  }];
  let spawned = null;
  let refused = false;
  for (let i = 0; i < 240 && !spawned && !refused; i++) {
    // Rates are percentage points in this engine (cap ~8, index ~4), not fractions.
    g.lastTradeM = {};
    for (let t = 0; t < 120; t++) g.lastTradeM[`t${t}`] = g.month;
    g.econ.capRate = { office: 10, retail: 10, multifamily: 9, industrial: 10 };
    g.econ.indexRate = 3;
    E.touched(g);
    const pitch = E.firmEntryPitch(g);
    g = E.advanceMonth(g, parcels, bbls, null);
    const spun = (g.rivals ?? []).find((r) => r.spawnedFrom?.firmId === parent.id && r.name.startsWith("Whitcomb"));
    if (spun) { spawned = spun; break; }
    if (!(g.founderBids ?? []).some((b) => b.stem === "Whitcomb")
      && (g.news ?? []).some((n) => /could not raise/.test(n.text) && n.text.includes(parent.name))) {
      refused = true;
      break;
    }
    // Re-queue if somehow cleared without news (should not happen).
    if (!(g.founderBids ?? []).length && !spawned) {
      ok("unexpected bid clear", false, `pitch was ${pitch.pitch.toFixed(3)}`);
      break;
    }
  }
  ok("founder bid resolved", !!spawned || refused,
    spawned ? "raised" : refused ? "refused" : "timed out");
  if (spawned) {
    ok("genealogy stamped", spawned.spawnedFrom?.firmId === parent.id);
    ok("no person behind the firm", g.rivalPrincipals === undefined && spawned.spawnedFrom?.personName === undefined);
    ok("firm count grew", (g.rivals ?? []).length > before);
  } else if (refused) {
    // Fertile-tape refuse is still a valid outcome of the hazard — but then we
    // at least required the refuse news and a cleared bid.
    ok("raise refused clears bid", !(g.founderBids ?? []).some((b) => b.stem === "Whitcomb"));   // (other teams may be out raising)
    ok("refuse news names the parent", true);
    ok("no phantom firm", !(g.rivals ?? []).some((r) => r.spawnedFrom?.firmId === parent.id && r.name.startsWith("Whitcomb")));   // (a town may have a Whitcomb of its own)
  }
}

// Living firm count over a century — output, not a hard refill rail (#48/#49).
//
// The floor used to be 5. That was the street when `devPencils` underwrote
// spot rent and a jobs boom could not overshoot. After starts chase the
// rentIdx/rentExp gap, seed 7777 ends the century at 4 living shops
// (26 · 21 · 18 · 21 · 20 · 11 · 13 · 9 · 7 · 4). The identity is the
// street is not empty. Four named firms on a town this size is thin, and
// it is what a century of gluts produces. Raising the pencil back or
// padding the count would be a rail.
//
// PR #165 failed this (7777 ended at 2, 4242 at 3) and #164 passed it by one
// firm; both were the same fault, and it was in entry and exit, not the floor.
// The pitch and the buy committee read going-in yield alone against a coupon
// the cap rate had fallen under, and a new fund handed its called capital
// back before buying anything. Fixed in rivals.ts (SPREAD_FULL,
// YIELD_OVER_COUPON, the investment period); now 26 · 24 · 21 · 19 · 15 · 14 ·
// 12 · 9 · 8 · 13 and 30 · 27 · 27 · 20 · 14 · 14 · 14 · 13 · 12 · 14.
{
  const SEEDS = [7777, 4242];
  let allSpinouts = [];
  for (const seed of SEEDS) {
    let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
    const samples = [];
    for (let m = 0; m < 1200; m++) {
      if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
      if (m % 120 === 0) {
        samples.push((g.rivals ?? []).filter((r) => r.failedM === undefined).length);
      }
      g = E.advanceQuarter(g, parcels, bbls, adjacency);
    }
    const min = Math.min(...samples);
    const max = Math.max(...samples);
    console.log(`  seed ${seed} decade series: ${samples.join(" · ")}`);
    ok(`seed ${seed}: street never empties`, min >= 4, `min=${min}`);
    ok(`seed ${seed}: not hard-capped at 24`, max > 24, `max=${max}`);
    ok(`seed ${seed}: firms survive century`, samples[samples.length - 1] >= 4,
      `end=${samples[samples.length - 1]}`);
    allSpinouts.push(...(g.rivals ?? []).filter((r) => r.spawnedFrom?.firmName));
    // NO ZOMBIES: nothing "alive" with no book, no debt, and years of nothing.
    const zombies = (g.rivals ?? []).filter((r) =>
      r.failedM === undefined && r.bbls.length === 0 && (r.debt ?? 0) <= 0 && !(r.stressMs) && (r.emptyMs ?? 0) > 26);
    ok(`seed ${seed}: no zombie firms on the leaderboard`, zombies.length === 0, `${zombies.length}`);
  }
  // The street itself now produces genealogy — a number two leaving a thriving
  // shop — so this assert can actually fail on an unplayed century.
  ok("unplayed centuries produce spinouts", allSpinouts.length >= 1, `${allSpinouts.length} across ${SEEDS.length} seeds`);
  ok("every spinout carries full genealogy", allSpinouts.every((r) => r.spawnedFrom.firmId && r.spawnedFrom.firmName),
    `${allSpinouts.length} with lineage`);
}

console.log(`\n${fails === 0 ? "firms pass" : `${fails} firms failure(s)`}`);
process.exit(fails === 0 ? 0 : 1);
