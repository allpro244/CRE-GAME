// THE ASK AN OWNER SETS IS THE ASK THE SCREEN READS BACK (owner, 2026-12-22: "Set the ask" did not save). The engine
// took it; the page read it back by handing the engine a whole building where it wants the lot number, so every
// building answered 0, the market's ask, and the slider jumped back. The page now reads the ask off the building it
// holds (src/shared/value.ts). This holds those three sums to the engine's, over every ask a slider can give, and
// plays one ask through: set, read back, set by use, back to the market.
import { rsEngine } from "./rs-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const P = await import(pathToFileURL(join(HERE, "..", "src", "shared", "value.ts")).href);
const E = await rsEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let fail = 0;
const ok = (c, msg) => { console.log(`${c ? "ok  " : "FAIL"} ${msg}`); if (!c) fail++; };

let g = E.newGame(7919, parcels);
const off = [];
for (let p = -120; p <= 250; p += 0.5) if (P.askStanceOfPct(p) !== E.askStanceOfPct(p)) off.push(p);
for (const p of [NaN, Infinity, -Infinity]) if (P.askStanceOfPct(p) !== E.askStanceOfPct(p)) off.push(p);
ok(!off.length, `a percent becomes the engine's own step, -120% to 250%${off.length ? `: not at ${off.slice(0, 5).join(", ")}` : ""}`);
const back = [];
for (let p = P.ASK_MIN_PCT; p <= 250; p++) { const s = P.askStanceOfPct(p); if (P.askPctOfStance(s) !== p || E.askPctOfStance(s) !== p) back.push(p); }
ok(!back.length, `and comes back as the same percent${back.length ? `: not at ${back.slice(0, 5).join(", ")}` : ""}`);

const b = bbls.find((x) => E.resolveRec(parcels, g, x)?.class === "office");
g.holdings = { [b]: { bbl: b, costBasis: 1, tenants: [], boughtM: 0, condition: "good", loan: null, cfHistory: [], stance: 0 } };
E.touched(g);
const reads = (use) => [P.askPctOfStance(P.stanceOf(g.holdings[b], use)), E.askPctOfStance(E.stanceOf(g.holdings[b], use))];
g = E.setStance(g, b, P.askStanceOfPct(12));
ok(reads("office").every((x) => x === 12), `an ask set 12% over the market reads 12% over: page ${reads("office")[0]}, engine ${reads("office")[1]}`);
g = E.setStance(g, b, P.askStanceOfPct(-7), "retail");
ok(reads("retail").every((x) => x === -7) && reads("office").every((x) => x === 12), `the shops alone at 7% under leave the offices at 12% over: ${reads("retail").join("/")}, ${reads("office").join("/")}`);
g = E.setStance(g, b, 0);
ok(reads("office").every((x) => x === 0) && reads("retail").every((x) => x === 0), `back to the market ask, every use: ${reads("office").join("/")}, ${reads("retail").join("/")}`);
if (fail) process.exit(1);
