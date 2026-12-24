// Decade tables of town-market runs (engine-rs/src/bin/town-market.rs; FINDINGS_TOWN_MARKET.md).
//   node tools/town-market-table.mjs <dir of rows> [t|g|<file prefix>] [--census] [--json]
import { readdirSync, readFileSync } from "node:fs";
const [dir, pre = "t"] = process.argv.slice(2);
const runs = readdirSync(dir).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl")).map((f) => ({ f, rows: readFileSync(`${dir}/${f}`, "utf8").trim().split("\n").map((l) => JSON.parse(l)) }));
const mean = (v) => { const x = v.filter((n) => Number.isFinite(n)); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN; };
const pick = (r, k) => k.startsWith("f:") ? (r.flows[k.slice(2)] ?? 0) : k.split(".").reduce((o, p) => o?.[p], r);
const M = { listings: "listings", newList: (r) => ["firm", "private", "lender"].reduce((t, k) => t + (r.flows["listed:" + k] ?? 0), 0), sold: "f:sold", forced: "f:soldForced", firmsAlive: "firms",
  founded: "f:founded", failed: "f:ended:failed", retired: "f:ended:retired", woundUp: "f:ended:woundUp", cashM: "cashM", aumM: "aumM", debtM: "debtM", heldMed: "heldMed", soldHeldMed: "soldHeldMed",
  pastPlan: (r) => r.overN / Math.max(1, r.planN), planShare: (r) => r.planN / Math.max(1, r.firmDeeds), top1Share: (r) => r.top1 / r.builtLots, firmDeeds: "firmDeeds", builtLots: "builtLots", stockM: "stockM", psf: "psfMed", capSold: "capMed",
  capOff: "cap.off", capApt: "cap.apt", capRet: "cap.ret", capInd: "cap.ind", pitch: "pitch.pitch", product: "pitch.product", lev: "pitch.lev", unemp: "unemp", pop: "pop", index: "index" };
const get = (r, m) => typeof m === "string" ? pick(r, m) : m(r);
const dec = [[1, 10], [11, 20], [21, 30], [31, 40], [41, 50], [51, 60]];
const f = (x) => Number.isFinite(x) ? (Math.abs(x) >= 1000 ? x.toFixed(0) : Math.abs(x) >= 20 ? x.toFixed(1) : x.toFixed(2)) : "";
console.log(`${dir} ${pre}: ${runs.length} runs, years ${runs.map((r) => r.rows.length).join(" ")}`);
for (const [n, m] of Object.entries(M)) console.log(n.padEnd(12), dec.map(([a, b]) => f(mean(runs.map((r) => mean(r.rows.filter((x) => x.y >= a && x.y <= b).map((x) => get(x, m)))))).padStart(9)).join(""));
const per = (m, a, b) => runs.map((r) => f(mean(r.rows.filter((x) => x.y >= a && x.y <= b).map((x) => get(x, m))))).join(" ");
console.log("by run, years 31-60: listings", per("listings", 31, 60), "| sold", per("f:sold", 31, 60), "| firms", per("firms", 31, 60));
if (process.argv.includes("--census")) for (const g of ["keeper", "past", "inPlan"]) for (const y of [5, 15, 25, 35, 45, 60]) {
  const c = runs.map((r) => r.rows.find((x) => x.y === y)?.census?.[g]).filter((x) => x && x.n);
  if (!c.length) continue;
  const n = c.reduce((t, x) => t + x.n, 0), sh = (k) => (100 * c.reduce((t, x) => t + x[k], 0) / n).toFixed(0) + "%", w = (k) => f(c.reduce((t, x) => t + (Number.isFinite(x[k]) ? x[k] * x.n : 0), 0) / n);
  console.log(g.padEnd(7), `y${y}`, `n ${(n / c.length).toFixed(0)}`, `inUse ${w("inUse")} tax ${w("tax")} cost ${w("cost")} pen ${w("pen")} redep ${w("redeploy")} reserve ${w("reserve")} top ${w("top")} 2nd ${w("second")} bids ${w("bids")} | lists ${sh("lists")} keepWins ${sh("keepWins")} costsBlock ${sh("costsBlock")} taxAlone ${sh("blockedByTaxAlone")} noBid ${sh("noBid")} worth ${w("worth")} readM ${w("readM")} worthButShort ${sh("worthButShort")} topClears ${sh("topClears")} clearsNotListed ${sh("topClearsNotListed")}`);
}
