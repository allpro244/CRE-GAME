// THE ENGINE DRAWS ONLY FROM ITS OWN STREAMS.
//   node test/rng-discipline.mjs
//
// A run is its seed: the same seed and the same moves give the same town,
// which is what makes a save rebuild exactly and a bug reproducible. One
// `Math.random()` or wall-clock read in src/engine breaks that silently — the
// game still plays, it just never plays the same way twice. Every draw goes
// through `rng(s, stream)`; the clock is read only to stamp a save.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = join(APP, "src", "engine");
const BANNED = /\bMath\.random\s*\(|\bDate\.now\s*\(|\bperformance\.now\s*\(|\bnew Date\s*\(/;
// save.ts stamps when a slot was written; it never feeds the simulation.
const ALLOWED = new Set(["save.ts:Date.now"]);
let bad = 0;
for (const f of readdirSync(ENGINE).filter((x) => x.endsWith(".ts"))) {
  readFileSync(join(ENGINE, f), "utf8").split("\n").forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, "");
    const m = code.match(BANNED);
    if (!m) return;
    if (ALLOWED.has(`${f}:${m[0].replace(/\s*\($/, "").replace(/^new /, "new ")}`)) return;
    console.log(`  FAIL  src/engine/${f}:${i + 1}  ${line.trim()}`);
    bad++;
  });
}

// FILES THAT DRAW NOTHING AT ALL (step 5, the negotiation rebuild). A seller's
// floor and its answer to an offer are worked out from the deal, never rolled,
// so these files may not import or call any random primitive: the names
// tools/mechanism-audit.mjs counts as draws (rng, rrange, hash01, hashNormal,
// gumbel, marketRng), the stream step and the news coin (mulberry32Step,
// newsChance) and the local gauss helpers; nor read the stream state
// (`.rng`, `.streams`). A listed file that does not exist yet is skipped.
const RNG_FREE = ["src/engine/negotiation.ts", "src/engine/holderFloor.ts", "src/engine/holderLife.ts", "src/engine/holderEvents.ts", "src/engine/holderAlloc.ts", "src/engine/firmDeals.ts"];
const DRAWS = ["rng", "rrange", "hash01", "hashNormal", "gumbel", "marketRng", "mulberry32Step", "newsChance", "gauss", "gaussLeasing"];
const CALL = new RegExp(`\\b(${DRAWS.join("|")})\\s*\\(|\\.\\s*(rng|streams)\\b`);
for (const rel of RNG_FREE) {
  if (!existsSync(join(APP, rel))) { console.log(`  skip  ${rel} (not written yet)`); continue; }
  // comments out first (kept as blank lines), so a sentence about rng() is not a call
  const code = readFileSync(join(APP, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/\/\/.*$/gm, "");
  for (const m of code.matchAll(/\bimport\b([^;]*?)\bfrom\b/g)) {
    const names = (m[1].match(/\w+/g) ?? []).filter((w) => DRAWS.includes(w));
    if (names.length) { console.log(`  FAIL  ${rel}:${code.slice(0, m.index).split("\n").length}  imports ${names.join(", ")}; this file must draw nothing`); bad++; }
  }
  code.split("\n").forEach((line, i) => {
    if (/\bimport\b/.test(line) || !CALL.test(line)) return;
    console.log(`  FAIL  ${rel}:${i + 1}  ${line.trim()}  (this file must draw nothing)`);
    bad++;
  });
}
console.log(bad ? `\nFAIL — ${bad} non-deterministic call${bad === 1 ? "" : "s"} or draw${bad === 1 ? "" : "s"} in the engine` : "PASS — no Math.random or clock reads in the engine; the rng-free files draw nothing");
process.exit(bad ? 1 : 0);
