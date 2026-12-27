// THE TABLE OF WHAT A BUILDER WOULD MAKE ON EACH USE, from the lines engine-rs/src/bin/use-sums.rs writes.
//   node tools/use-sums.mjs <file.jsonl> ... [--from 0] [--to 99] [--by year|town]
// Dollars are the start year's, a gross foot for costs and a rentable foot for rent, each the middle of its sites.
import { readFileSync } from "node:fs";
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args.splice(i, 2)[1]; };
const from = Number(opt("from", 0)), to = Number(opt("to", 99)), by = opt("by", "");
const USES = ["office", "multifamily", "retail", "industrial"];
const rows = args.flatMap((f) => readFileSync(f, "utf8").trim().split("\n").map((l) => ({ ...JSON.parse(l), file: f.split("/").pop().replace(".jsonl", "") }))).filter((r) => r.year >= from && r.year <= to);
const med = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[(b.length - 1) >> 1] : NaN; };
const f = (x, d = 1) => Number.isFinite(x) ? x.toFixed(d) : "-";
const table = (rs, name) => {
  const sites = new Set(rs.filter((r) => r.use).map((r) => `${r.file}:${r.year}:${r.bbl}`)).size;
  console.log(`\n${name}: ${sites} site-years\n| | ${USES.join(" | ")} |\n|---|---|---|---|---|`);
  for (const [k, d] of [["floors", 0], ["net", 2], ["idx", 2], ["loc", 2], ["swing", 2], ["plate", 2], ["fresh", 2], ["belief", 2], ["rent", 2], ["vac", 3], ["recovered", 2], ["opex", 2], ["noi", 2], ["hard", 0], ["soft", 0], ["leaseUp", 0], ["carried", 0], ["forgone", 0], ["interest", 0], ["land", 0], ["months", 0], ["letM", 0], ["ltc", 2], ["rate", 2], ["cap", 2], ["tax", 2], ["exit", 2], ["yoc", 2], ["need", 2], ["ratio", 2]])
    console.log(`| ${k} | ${USES.map((u) => f(med(rs.filter((r) => r.use === u).map((r) => r[k])), d)).join(" | ")} |`);
  const g = {};
  for (const r of rs.filter((r) => r.use)) { const k = `${r.file}:${r.year}:${r.bbl}`; if (!g[k] || r.ratio > g[k].ratio) g[k] = r; }
  console.log(`| best use of | ${USES.map((u) => Object.values(g).filter((x) => x.use === u).length).join(" | ")} |`);
  console.log(`| pays on | ${USES.map((u) => rs.filter((x) => x.use === u && x.ratio >= 1).length).join(" | ")} |`);
};
if (by) for (const k of [...new Set(rows.map((r) => by === "town" ? r.file : r.year))]) table(rows.filter((r) => (by === "town" ? r.file : r.year) === k), `${by} ${k}`);
else { table(rows.filter((r) => !r.cleared), "Empty lots"); table(rows.filter((r) => r.town || r.cleared), "The best addresses, under the smallest old buildings"); }
console.log("\nstarted, thousand sf, and vacancy by year\n");
for (const fl of new Set(rows.map((r) => r.file))) {
  console.log(fl);
  for (const u of USES) console.log(`  ${u.padEnd(12)} ` + rows.filter((r) => r.town && r.file === fl).map((r) => `${f((r.town[u].started ?? 0) / 1000, 0)}/${f(r.town[u].vac * 100, 0)}%`).join(" "));
}
