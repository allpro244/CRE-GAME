// A BUILDING FIRM'S DEVELOPMENT TEAM, READ WITHOUT TOUCHING IT (engine-rs
// month/room.rs dev_team_sized_with).
//
// Plays a town and, at each checkpoint, reads every living firm's team and
// checks the state the engine holds is the same text before and after. It also
// checks the arithmetic: a team only for a firm whose mind builds, at least one
// manager, slots = managers x PROJECTS_PER_PM, L = ceil(N x LOOKS_PER_CLOSE / 12)
// with N = slots x 12 / D schemes a year, and the managers sized from the lesser
// of what its money and its deal flow carry. The engine hands back the team and
// not the two caps, so the deal flow is counted here from the public record, and
// each cap is read alone: with money without end only the deal flow binds; with
// none of its own jobs due inside D nothing comes back, and the money is what
// the firm has free to place. No draw.
//
//   node test/dev-team.mjs        (SEED=7919 MONTHS=12,24 BW_SIZE=town)
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "town";
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const SEED = Number(process.env.SEED ?? 7919);
const MONTHS = (process.env.MONTHS ?? "12,24").split(",").map(Number);

let fails = 0;
const fail = (m) => { fails++; if (fails <= 20) console.error("FAIL", m); };
/** the sites a firm took on in the last twelve months: planned, started, committed to or priced */
const dealFlow = (g, r) => {
  const since = g.month - 12, sites = new Set();
  for (const p of g.cityPlans ?? []) if (p.firmId === r.id && p.decidedM > since) sites.add(p.bbl);
  for (const j of g.cityJobs ?? []) if (j.firmId === r.id && j.startM > since) sites.add(j.bbl);
  for (const e of g.why?.ev ?? []) if (e.k === "dev.commit" && e.aid === r.id && e.bbl && e.m > since) sites.add(e.bbl);
  for (const x of r.pencils ?? []) if (x.m > since) sites.add(x.bbl);
  return sites.size || ((r.lastPencilM ?? -Infinity) > since || r.bornM > since ? 1 : 0);
};
const managers = (schemes) => Math.max(1, Math.ceil(schemes / E.PROJECTS_PER_PM));

const c = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(SEED, c.parcels), c.parcels, c.bbls);
let m = 0, teams = 0, builders = 0, none = 0, onMoney = 0, moneyBinds = 0, flowBinds = 0;
for (const until of MONTHS) {
  for (; m < until; m++) {
    g = E.advanceQuarter(g, c.parcels, c.bbls, c.adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  }
  E.hold(g);
  const before = E.heldText();
  E.reading(g, () => {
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
    const N = t.slots * 12 / t.D;
    if (t.L !== Math.ceil(N * E.LOOKS_PER_CLOSE / 12)) fail(`${r.name}: L ${t.L}`);
    if (!(t.deployable >= 0)) fail(`${r.name}: money ${t.deployable}`);
    const flow = dealFlow(g, r) * t.D / 12, money = t.E > 0 ? t.deployable / t.E : 0;
    const rich = E.devTeamOf(g, c.parcels, { ...r, cash: 1e15 });
    if (t.E > 0 && rich.P !== managers(flow)) fail(`${r.name}: ${rich.P} managers with money without end, its deal flow carries ${managers(flow)}`);
    if (managers(flow) > 1 && t.E > 0) flowBinds++;
    const due = (g.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned && j.repudiatedM === undefined && j.deliverM <= g.month + t.D && j.cost > 0);
    const want = managers(Math.min(money, flow));
    if (due ? t.P < want || t.P > managers(flow) : t.P !== want) fail(`${r.name}: managers ${t.P}, want ${want}${due ? ` to ${managers(flow)}` : ""}`);
    if (!due) onMoney++;
    if (!due && want < managers(flow)) moneyBinds++;
  }
  });
  if (before !== E.heldText()) fail(`month ${g.month}: reading the teams changed the state`);
  console.log(`month ${g.month}: ${teams} teams so far (${builders} builder firms), ${none} firms without one; deal flow carries more than one manager at ${flowBinds}; ${onMoney} sized on money in hand alone, which binds at ${moneyBinds}`);
}
if (!builders) fail("no builder firm had a team");
if (!flowBinds) fail("no firm's deal flow carries more than one manager");
if (!onMoney) fail("no firm was sized on its money in hand alone");
if (fails) { console.error(`dev-team: ${fails} failure(s)`); process.exit(1); }
console.log("dev-team: PASS");
