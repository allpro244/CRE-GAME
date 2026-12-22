import { makeCity } from "/home/user/CRE-GAME/broadway-and-wall/src/citygen/index.mjs"; import { writeFileSync } from "node:fs";
const D="/tmp/claude-0/s/622077186640/scratchpad/far/towns/";
for (const a of process.argv.slice(2)) { const [size, density, seed] = a.split(":"); const c = makeCity("somewhere", +seed, { size, density, streets: "natural" });
 const n = `${size}-${density}-${seed}`; writeFileSync(D+n+".parcels.json", JSON.stringify(c.parcels)); writeFileSync(D+n+".adj.json", JSON.stringify(c.adjacency)); console.log(n, Object.keys(c.parcels).length); }
