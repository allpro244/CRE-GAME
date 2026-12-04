// A BUILDING FIRM'S DEVELOPMENT TEAM, READ WITHOUT TOUCHING IT (devTeam.ts
// devTeamOf; competitor rebuild step 7, PR 7.02).
//
// Nothing in the engine reads devTeamOf yet, so it must write nothing: the
// competitor proof and the build-cycle report call it between months. This
// plays a town and, at each checkpoint, hashes the whole state and the parcel
// table before and after reading every living firm's team. It also checks the
// arithmetic of design D1: a team only for a firm whose mind builds, at least
// one manager, slots = managers x PROJECTS_PER_PM, N = slots x 12 / D,
// L = ceil(N x LOOKS_PER_CLOSE / 12), and the managers sized from the lesser
// of what its money and its deal flow carry. No draw.
//
//   pnpm engine && node test/dev-team.mjs        (SEED=7919 MONTHS=12,24 BW_SIZE=town)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "town";
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const SEED = Number(process.env.SEED ?? 7919);
const MONTHS = (process.env.MONTHS ?? "12,24").split(",").map(Number);

let fails = 0;
const fail = (m) => { fails++; if (fails <= 20) console.error("FAIL", m); };
const hash = (x) => createHash("sha1").update(JSON.stringify(x, (k, v) => (typeof v === "number" && !Number.isFinite(v) ? String(v) : v))).digest("hex");

const c = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(SEED, c.parcels), c.parcels, c.bbls);
let m = 0, teams = 0, builders = 0, none = 0;
for (const until of MONTHS) {
  for (; m < until; m++) {
    g = E.advanceQuarter(g, c.parcels, c.bbls, c.adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  }
  const before = hash(g) + hash(c.parcels);
  for (const r of g.rivals ?? []) {
    const t = E.devTeamOf(g, c.parcels, r);
    const living = r.failedM === undefined && r.retiredM === undefined;
    const build = E.mindOf(g, r).build;
    if (!living || build === "none") { if (t) fail(`${r.name}: a team for a firm that ${living ? "does not build" : "is gone"}`); else none++; continue; }
    if (!t) { fail(`${r.name} (${build}): no team`); continue; }
    teams++; if (r.builderProf) builders++;
    if (!(t.D >= 1 && Number.isFinite(t.D))) fail(`${r.name}: D ${t.D}`);
    if (!(t.P >= 1 && Number.isInteger(t.P))) fail(`${r.name}: managers ${t.P}`);
    if (t.slots !== t.P * E.PROJECTS_PER_PM) fail(`${r.name}: slots ${t.slots} for ${t.P} managers`);
    if (Math.abs(t.N - t.slots * 12 / t.D) > 1e-9) fail(`${r.name}: N ${t.N}`);
    if (t.L !== Math.ceil(t.N * E.LOOKS_PER_CLOSE / 12)) fail(`${r.name}: L ${t.L}`);
    if (Math.abs(t.pencilCap - t.pencils12 * t.D / 12) > 1e-9) fail(`${r.name}: pencilCap ${t.pencilCap}`);
    const want = Math.max(1, Math.ceil(Math.min(t.moneyCap, t.pencilCap) / E.PROJECTS_PER_PM));
    if (t.P !== want) fail(`${r.name}: managers ${t.P}, want ${want}`);
    if (!(t.deployable >= 0) || !(t.returning >= 0)) fail(`${r.name}: money ${t.deployable} ${t.returning}`);
    if (t.used < 0) fail(`${r.name}: used ${t.used}`);
  }
  const after = hash(g) + hash(c.parcels);
  if (before !== after) fail(`month ${g.month}: reading the teams changed the state`);
  console.log(`month ${g.month}: ${teams} teams so far (${builders} builder firms), ${none} firms without one`);
}
if (!builders) fail("no builder firm had a team");
if (fails) { console.error(`dev-team: ${fails} failure(s)`); process.exit(1); }
console.log("dev-team: PASS");
