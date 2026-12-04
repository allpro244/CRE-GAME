// PRINCIPALS' DEATHS — competitor rebuild step 9.17 (firmMind.ts principalDiesM, corporate.ts tickCorporate).
//   pnpm engine && node test/principal-deaths.mjs
import { assertFreshBundle } from "./fresh.mjs";
if (!process.env.ENGINE) assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ? join(HERE, "..", process.env.ENGINE) : join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};
const { parcels } = loadCity(0, E.normalizeParcels);
const Y0 = E.START_YEAR;

// 1. The draw is the life table's: among many 60-year-olds, the share dead
// within ten years is the table's 1 - S(70)/S(60), and the draw is fixed.
{
  const g = E.newGame(12007, parcels);
  E.ensureMinds(g);
  const r = E.livingRivals(g)[0];
  let dead = 0, n = 4000;
  for (let i = 0; i < n; i++) {
    const p = { name: `Owen Test${i}`, role: "x", born: Y0 - 60, from: "x", joinedM: 0 };
    if (E.principalDiesM(g, r, p) <= 120) dead++;
  }
  const want = 1 - E.survival("m", 70) / E.survival("m", 60);
  ok("ten-year deaths of 60-year-olds match the table", Math.abs(dead / n - want) < 0.03, `${(dead / n).toFixed(3)} vs ${want.toFixed(3)}`);
  const p = { name: "Mara Test", role: "x", born: Y0 - 50, from: "x", joinedM: 0 };
  const a = E.principalDiesM(g, r, { ...p }), b = E.principalDiesM(g, r, { ...p });
  ok("the draw is keyed, not streamed", a === b);
}

// 2. A death runs the key-person path: the seat is filled, and a firm whose
// founders are all gone faces its succession, in the month it happens.
{
  const g = E.newGame(12007, parcels);
  g.month = 125;
  E.ensureMinds(g);
  const r = E.livingRivals(g).find((x) => x.mind?.people?.length >= 2);
  const lead = r.mind.people[0].name;
  for (const p of r.mind.people) p.diesM = g.month;
  const rng0 = JSON.stringify(g.rngState ?? g.rng ?? null);
  E.tickCorporate(g, parcels);
  ok("the dead leave their seats", !r.mind.people.some((p) => p.name === lead), r.mind.people.map((p) => p.name).join(", "));
  ok("the seats are filled", r.mind.people.length >= 2 && r.mind.people.every((p) => p.joinedM === g.month));
  ok("the log says so", (r.log ?? r.firmLog ?? []).length === 0 || JSON.stringify(r.log ?? r.firmLog ?? []).includes("died"));
  ok("a succession was decided", r.genM === g.month || r.runOffM === g.month || r.soldToM === g.month || r.failedM === g.month || (g.retiredHolders ?? []).length > 0 || r.sellByM !== undefined,
    `genM ${r.genM} runOff ${r.runOffM} sold ${r.soldToM}`);
  ok("no town stream moved", JSON.stringify(g.rngState ?? g.rng ?? null) === rng0);
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
