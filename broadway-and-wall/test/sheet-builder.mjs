// A FIRM HAS A TRAIT SHEET IF AND ONLY IF IT IS NOT A BUILDER.
//   pnpm engine && node test/sheet-builder.mjs          (SEED=550991 YEARS=10 by default)
//
// Step 10 of the competitor rebuild (step10-final 10.00) swaps the guards that
// read `!r.sheet` / `r.sheet &&` for `r.builderProf` / `!r.builderProf`
// (dealRoom, roomFreedByClose, packageRoom, notePackage, propmarket, the
// portfolio sale and the assembly scan), and calls the swap bit-identical. It
// is only bit-identical if the two facts are the same fact: every firm on the
// street either carries a sheet (cast from a profile) or is one of the town's
// builders (dev.ts, which carry the register's habits and no sheet). This
// checks it two ways:
//
//   1. DYNAMIC: every living rival, at the start and after every month of a
//      ten-year game on the reference town, has !!r.sheet === !r.builderProf.
//   2. STATIC: every place in src/engine that founds a Rival (a `: Rival = {`
//      literal or `rivals.push({`) is one of three shapes — a builder
//      (builderProf, no sheet, no seatProfile), a copy of a sheeted parent (a
//      sheet key, no builderProf: the corporate split), or a firm cast by
//      seatProfile in the same function. And only seatProfile assigns a sheet,
//      seatProfile never touches builderProf, nothing assigns builderProf
//      outside the builder literal, and nothing deletes either.
// The static half covers founding sites a ten-year run does not reach (an
// heir, a corporate split, a foreign entrant may not happen on this seed).
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINE = join(HERE, "..", "src", "engine");
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (c, m) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${m}`); if (!c) fails++; };

// ------------------------------------------------------------------ static
console.log("\nSTATIC — the founding sites in src/engine");
// comments blanked line by line (good enough for this code base; the sites are code)
const src = Object.fromEntries(readdirSync(ENGINE).filter((f) => f.endsWith(".ts")).map((f) => [f,
  readFileSync(join(ENGINE, f), "utf8").split("\n").map((l) => (/^\s*(\/\/|\*|\/\*)/.test(l) ? "" : l.replace(/\s\/\/\s.*$/, ""))).join("\n")]));
const lineOf = (text, i) => text.slice(0, i).split("\n").length;
/** The object literal opening at `open` (the index of its `{`), brace-matched. */
function literalAt(text, open) {
  let d = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") d++;
    else if (text[i] === "}" && --d === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}
/** From `i` to the end of the enclosing top-level function (the next `}` in column 0). */
const restOfFunction = (text, i) => { const e = text.indexOf("\n}", i); return text.slice(i, e < 0 ? text.length : e); };
/** The name of the top-level function that encloses `i`. */
function functionAt(text, i) {
  const before = text.slice(0, i);
  const m = [...before.matchAll(/^(?:export\s+)?function\s+(\w+)/gm)].pop();
  return m ? m[1] : "?";
}

const sites = [];
for (const [f, text] of Object.entries(src)) {
  for (const m of text.matchAll(/:\s*Rival\s*=\s*\{|rivals\.push\(\{/g)) {
    const open = m.index + m[0].length - 1;
    const lit = literalAt(text, open);
    const after = restOfFunction(text, open + lit.length);
    const hasKey = (k) => new RegExp(`(^|[\\s,{])${k}\\s*[:,}]`).test(lit);
    sites.push({
      at: `${f}:${lineOf(text, m.index)} ${functionAt(text, m.index)}`,
      builder: hasKey("builderProf"), sheet: hasKey("sheet"),
      seated: /\bseatProfile\s*\(/.test(after),
    });
  }
}
for (const x of sites) {
  const shape = x.builder ? (!x.sheet && !x.seated ? "builder (no sheet)" : null)
    : x.sheet ? "copies a sheeted parent"
    : x.seated ? "cast by seatProfile" : null;
  ok(!!shape, `${x.at}: ${shape ?? `founds a firm with ${x.builder ? "builderProf AND a sheet" : "neither a sheet nor builderProf"}`}`);
}
ok(sites.length >= 8, `${sites.length} founding sites found (8 at 10.00: the opening, the dealt opening, entry, foreign, the land banker, an heir, the corporate split, and the builder)`);
ok(sites.filter((x) => x.builder).length === 1, `one builder founding site (dev.ts newBuilderFirm): ${sites.filter((x) => x.builder).map((x) => x.at).join(", ")}`);

const writers = [];
for (const [f, text] of Object.entries(src)) {
  for (const m of text.matchAll(/\b([A-Za-z_$][\w$]*)\??\.sheet\s*=(?!=)/g)) if (m[1] !== "plan") writers.push(`${f}:${lineOf(text, m.index)} ${functionAt(text, m.index)}`);
}
ok(writers.length === 1 && / seatProfile$/.test(writers[0]), `only seatProfile assigns a firm's sheet: ${writers.join(", ") || "none"}`);
const seat = src["rivals.ts"].match(/export function seatProfile[\s\S]*?\n}/)?.[0] ?? "";
ok(seat.length > 0 && !/builderProf/.test(seat), "seatProfile never touches builderProf");
const profWrites = [], deletes = [];
for (const [f, text] of Object.entries(src)) {
  for (const m of text.matchAll(/\.builderProf\s*=(?!=)/g)) profWrites.push(`${f}:${lineOf(text, m.index)}`);
  for (const m of text.matchAll(/\bdelete\s+[\w$.?!]+\.(sheet|builderProf)\b/g)) deletes.push(`${f}:${lineOf(text, m.index)}`);
}
ok(!profWrites.length, `nothing assigns builderProf outside the builder literal${profWrites.length ? `: ${profWrites.join(", ")}` : ""}`);
ok(!deletes.length, `nothing deletes a sheet or builderProf${deletes.length ? `: ${deletes.join(", ")}` : ""}`);

// ------------------------------------------------------------------ dynamic
const SEED = Number(process.env.SEED ?? 550991);
const YEARS = Number(process.env.YEARS ?? 10);
console.log(`\nDYNAMIC — every living rival, every month, seed ${SEED}, ${YEARS} years`);
const { parcels: P0, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(P0));
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const bad = [];
let checks = 0, builders = 0, sheeted = 0;
const seen = new Set();
const look = () => {
  for (const r of E.livingRivals(g)) {
    checks++;
    if (!seen.has(r.id)) { seen.add(r.id); if (r.builderProf) builders++; else if (r.sheet) sheeted++; }
    if (!!r.sheet !== !r.builderProf) bad.push(`m${g.month} ${r.id} ${r.name}: sheet ${r.sheet ? "yes" : "no"}, builderProf ${r.builderProf ? "yes" : "no"}`);
  }
};
look();
const t0 = Date.now();
for (let m = 0; m < YEARS * 12; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  look();
}
console.log(`      ${checks} firm-months over ${seen.size} firms (${sheeted} with a sheet, ${builders} builders) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
ok(builders > 0 && sheeted > 0, "both kinds were on the street");
ok(!bad.length, `!!r.sheet === !r.builderProf on every living rival every month${bad.length ? ` — ${bad.length} misses, first: ${bad.slice(0, 5).join("; ")}` : ""}`);

console.log(fails ? `\n${fails} FAILED` : "\nsheet ⇔ not a builder: holds");
process.exit(fails ? 1 : 0);
