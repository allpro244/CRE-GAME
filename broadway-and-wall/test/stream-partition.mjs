// THE FIRMS' DRAWS ARE PARTITIONED BY WHAT THEY DECIDE (competitor rebuild,
// step 6 PR 6.03).
//
// "roster" decides who is founded, "starts" a firm's own groundbreak, "calls"
// a private owner's answer to a firm's call, "reach" which door a desk knocks
// on. Before, they were "rivals" and "owners", so a change in how firms behave
// re-rolled who was founded, and every change in how many calls firms made
// re-rolled which private holders listed (the owners' stream is tickHolders').
//
//   (a) a new game seeds the four channels from the campaign seed, as every
//       channel is seeded (FNV-1a of seed and name, computed here on its own);
//   (b) a save that predates them is given them on load from the campaign
//       seed, and econ, s.rng and every other stream walk on as saved; a draw
//       on a state that was never migrated starts at the same seed;
//   (c) the moved sites draw from their own channel: firm calls move "reach"
//       and "calls" and never "owners" or "rivals"; no groundbreak and no
//       founding is a draw, so months of play leave "starts" and "roster"
//       alone; an idle player's "dev" stream never moves; and a firm
//       founded by the anonymous raise is the same firm whatever the firms'
//       behaviour streams hold.
//
// Run: node test/stream-partition.mjs   (about half a minute)
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import { qaEngine } from "./qa-engine.mjs";
import { replacer, reviver } from "./rs-engine.mjs";
const E = await qaEngine();
function crossing(text) {
  if(text.startsWith("error")) throw Error(text.slice(0,400));
  return JSON.parse(text.split("\u0001")[0],reviver);
}
const load = g => crossing(E.rs.creation_json("loadSave","[]",JSON.stringify(g,replacer)));
const initial = seed => Object.fromEntries(E.rs.rng_replay(seed,false,"").trim().split("\n")
  .map(l=>l.split("=")).filter(([k])=>k!=="rng").map(([k,v])=>[k,Number(v)]));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) bad++; };
const NEW = ["roster", "starts", "calls", "reach"];
// The channel seed, written out here rather than imported, so the test holds
// the engine to the formula and not to itself.
const fnv = (seed, ch) => {
  let h = (2166136261 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < ch.length; i++) { h ^= ch.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) || 1;
};
const SEED = 12007;
const P = () => JSON.parse(JSON.stringify(parcels));

// (a) a new game has all four, each seeded as initStreams seeds every channel
{
  const p = P();
  const g = E.newGame(SEED, p);
  for (const ch of NEW) ok(Object.keys(initial(SEED)).includes(ch), `"${ch}" is a channel a new game seeds`);
  const init = initial(SEED);
  for (const ch of NEW) ok(init[ch] === fnv(SEED, ch), `initStreams seeds "${ch}" from the campaign seed (${init[ch]})`);
  // newGame may already have drawn on a channel by the time it returns; a
  // channel it has not touched is still at its seed
  const fresh = NEW.filter((ch) => g.streams[ch] === fnv(SEED, ch));
  ok(NEW.every((ch) => typeof g.streams[ch] === "number"), `a new game's streams carry all four (${NEW.map((ch) => `${ch} ${g.streams[ch]}`).join(", ")}; at seed: ${fresh.join(", ") || "none"})`);
  ok(Object.keys(initial(SEED)).filter((ch) => ch !== "econ").every((ch) => init[ch] === fnv(SEED, ch)) && init.econ === SEED,
    "every other channel is seeded the same way, and econ is the seed itself");
}

// (b) an old save: the four channels are missing from its streams
const p0 = P();
let g = E.firstListings(E.newGame(SEED, p0), p0, bbls);
g = E.advanceMonth(g, p0, bbls, adjacency);
{
  const old = structuredClone(g);
  for (const ch of NEW) delete old.streams[ch];
  const before = { ...old.streams }, rng0 = old.rng;
  const m = load(structuredClone(old));
  for (const ch of NEW) ok(m.streams[ch] === fnv(m.seed, ch), `an old save is given "${ch}" from its campaign seed on load (${m.streams[ch]})`);
  ok(m.rng === rng0 && Object.keys(before).every((k) => m.streams[k] === before[k]),
    "econ, s.rng and every stream the save had are exactly as saved");
  const again = load(structuredClone(g));
  ok(JSON.stringify(again.streams) === JSON.stringify(g.streams), "a save that has the channels loads with its streams untouched");
  // a state that never went through the migration draws from the same seed
  const raw = structuredClone(old);
  E.checkpoint(raw);
  const [u,rng,streams] = E.qaRead("draw","calls");
  Object.assign(raw,{rng,streams});
  const seed0 = fnv(raw.seed,"calls");
  const want = {value:E.rs.rng_draws(seed0,1)[0], state:(seed0 + 0x6d2b79f5)|0};
  ok(u === want.value && raw.streams.calls === want.state, "an unmigrated state's first draw on a missing channel starts at its seed");
  ok(raw.rng === rng0 && raw.streams.econ === before.econ && raw.streams.owners === before.owners,
    "and it never reads or moves econ's or the owners' state");
  // a save from before named streams keeps its single walk
  const single = structuredClone(old); delete single.streams;
  const ms = load(single);
  ok(ms.streams === undefined, "a save with no streams keeps its single walk (no streams invented)");
}

// (c1) firm calls draw "reach" and "calls", never "owners" or "rivals"
{
  const c = structuredClone(g);
  const before = { ...c.streams };
  let tries = 0;
  for (; tries < 12 && c.streams.calls === before.calls; tries++) Object.assign(c,crossing(E.rs.state_step("tickOffTape",JSON.stringify(c,replacer))));
  const moved = Object.keys(c.streams).filter((k) => c.streams[k] !== before[k]);
  ok(c.streams.reach !== before.reach, `firms' desks knock on doors on "reach" (${tries} desk rounds)`);
  ok(c.streams.calls !== before.calls, `owners answer firms' calls on "calls"`);
  ok(c.streams.owners === before.owners, `firm calls never move "owners", the holders' exit stream (moved: ${moved.join(", ")})`);
  ok(c.streams.rivals === before.rivals, `nor "rivals"`);
}

// (c2) a firm's own groundbreak is its own decision now, and draws on nothing
for (let m = 0; m < 5; m++) g = E.advanceMonth(g, p0, bbls, adjacency);
ok(g.streams.starts === fnv(SEED, "starts"), `months of play leave "starts" at its seed: no groundbreak is a draw (${g.streams.starts})`);
// (c2b) "dev" holds only the player's own construction draws: with no development
// of the player's, months of a building town leave it at its seed.
ok(!(g.developments ?? []).length, "the player has no development of its own here");
ok((g.cityJobs ?? []).length + (g.cityPlans ?? []).length > 0, `the town is building (${(g.cityJobs ?? []).length} jobs, ${(g.cityPlans ?? []).length} plans)`);
ok(g.streams.dev === fnv(SEED, "dev"), `and "dev", the player's construction stream, has not moved (${g.streams.dev})`);

// (c3) who is founded does not depend on the firms' behaviour streams: the
// same anonymous raise founds the same firm when "rivals", "starts", "calls"
// and "reach" hold different numbers.
{
  const founded = (perturb) => {
    const p = JSON.parse(JSON.stringify(p0));
    const c = structuredClone(g);
    c.founderBids = []; c.entryProgress = 10;
    if (perturb) for (const ch of ["rivals", "starts", "calls", "reach"]) c.streams[ch] = (c.streams[ch] ^ 0x5bd1e995) >>> 0 || 1;
    const n0 = c.rivals.length;
    const r0 = c.streams.roster;
    const d = E.advanceMonth(c, p, bbls, adjacency);
    return { names: d.rivals.slice(n0).filter((r) => !r.spawnedFrom && !r.wave).map((r) => r.name), roster: d.streams.roster !== r0 };
  };
  // Nobody raises a fund while lenders are shut to new firms or the town has all the investors it can hold
  // (`maybe_new_firm` drops the raise), so play on to the first month one can: with the lending rules of #1917, not month 6.
  let a = founded(false);
  for (let m = 0; m < 24 && !a.names.length; m++) { g = E.advanceMonth(g, p0, bbls, adjacency); a = founded(false); }
  const b = founded(true);
  ok(a.names.length > 0, `a forced raise founds a firm (${a.names.join(", ") || "none"})`);
  ok(!a.roster, `the founding follows the founder's own record and draws nothing on "roster"`);
  ok(JSON.stringify(a.names) === JSON.stringify(b.names), `and founds the same firm whatever the behaviour streams hold (${a.names.join(", ")} / ${b.names.join(", ")})`);
}

console.log(bad ? `\n${bad} failed` : "\nall good");
process.exit(bad ? 1 : 0);
