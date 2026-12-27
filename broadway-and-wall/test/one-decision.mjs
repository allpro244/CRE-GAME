// A DECISION NEVER WAITS FOR ANOTHER DECISION. The store lets one in at a time (store.ts holdWhileTicking): one called from inside
// another waits for that one to end, and it waits for the first, so every button after it does nothing until the game is opened
// again (Great City, seed 42, March 2002: a sale whose buyer could not pay). A second question goes to the engine by runNow or gameAfter.
//   node test/one-decision.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/state/store.ts"), "utf8");
// the store's actions, each with its own text: `  name: async (...) => {` up to the next one at that depth
const heads = [...src.matchAll(/^ {2}(\w+): (?:async )?\([^\n]*=> ?[{(]?/gm)], body = new Map();
heads.forEach((h, i) => body.set(h[1], src.slice(h.index, heads[i + 1]?.index ?? src.length)));
const decides = new Set([...body].filter(([, t]) => /\b(runNow|gameAfter|runForEach)\(/.test(t)).map(([k]) => k));
if (decides.size < 50) { console.log(`FAIL  only ${decides.size} decisions found: has the store changed shape?`); process.exit(1); }
const bad = [];
for (const k of decides) for (const m of body.get(k).matchAll(/(?:await|return) (?:get|useStore\.getState)\(\)\.(\w+)\(/g)) if (decides.has(m[1])) bad.push(`${k} waits for ${m[1]}`);
console.log(bad.length ? `FAIL  ${bad.join("; ")}` : `PASS  ${decides.size} decisions, none waits for another`);
process.exit(bad.length ? 1 : 0);
