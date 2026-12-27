// WHAT FIRMS WOULD PAY FOR THE SAME BUILDINGS PART EMPTY, OVER WHAT THEY WOULD PAY FOR THEM LET, beside the appraisal, from the
// lines engine-rs/src/bin/empty-bids.rs writes.   node tools/empty-bids.mjs <dir> [--class office]
// "Bid" is the second highest number any firm puts on it; "without core funds" leaves out those that buy nothing under 75% let.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2], opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const cls = opt("class", ""), by = new Map();
for (const f of readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) for (const l of readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean)) {
  const x = JSON.parse(l), k = `${f} ${x.m} ${x.bbl}`;
  if (cls && x.k !== cls) continue;
  if (!by.has(k)) by.set(k, new Map());
  by.get(k).set(x.share, x);
}
const second = (v) => v[1] ?? v[0] ?? 0, mid = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]?.toFixed(3) ?? ".";
console.log("| Share of its usual lettings let | Buildings | Appraisal | Rent lost and commission alone | Bid | Bid without core funds | Bid over appraisal |\n|---|---|---|---|---|---|---|");
for (const share of [1, 0.9, 0.8, 0.76, 0.74, 0.5, 0.25, 0]) {
  const r = [...by.values()].map((d) => [d.get(share), d.get(1)]).filter(([x, y]) => x && y && second(x.inc) && second(y.inc) && x.floor < 0.98 * x.ap);
  const over = (f) => mid(r.map(([x, y]) => f(x) / f(y)).filter(Number.isFinite));
  console.log(`| ${Math.round(100 * share)}% | ${r.length} | ${over((x) => x.ap)} | ${over((x) => x.firstUp)} | ${over((x) => second(x.any))} | ${over((x) => second(x.rest))} | ${mid(r.map(([x]) => second(x.any) / x.ap))} |`);
}
