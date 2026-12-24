// Trials against the same seeds without them (FINDINGS_TOWN_MARKET.md).
//   node tools/town-market-pairs.mjs <dir of trial dirs> <t|g> <from year> <to year> <base> <trial> [<trial> …]
// Each cell: the trial's average, and in brackets how many seeds rose of those that moved, with the two-sided sign test's p.
import { existsSync, readFileSync } from "node:fs";
const [root, pre, a, b, base, ...trials] = process.argv.slice(2);
const F = (k) => (r) => r.flows[k] ?? 0;
const M = { "listings": (r) => r.listings, "new listings/yr": (r) => ["firm", "private", "lender"].reduce((t, k) => t + F("listed:" + k)(r), 0), "sales/yr": F("sold"), "sales, % of built lots": (r) => 100 * F("sold")(r) / r.builtLots,
  "forced sales/yr": F("soldForced"), "firms": (r) => r.firms, "founded/yr": F("founded"), "failed/yr": F("ended:failed"), "wound up+retired/yr": (r) => F("ended:woundUp")(r) + F("ended:retired")(r),
  "median hold, yrs": (r) => r.heldMed, "past plan, %": (r) => 100 * r.overN / Math.max(1, r.planN), "top firm, % of lots": (r) => 100 * r.top1 / r.builtLots,
  "firm cash $M": (r) => r.cashM, "firm cash, % of book": (r) => 100 * r.cashM / r.aumM, "debt, % of book": (r) => 100 * r.debtM / r.aumM, "price psf sold": (r) => r.psfMed,
  "cap office": (r) => r.cap.off, "cap retail": (r) => r.cap.ret, "cap apartments": (r) => r.cap.apt, "cap sheds": (r) => r.cap.ind, "floor space, M sf": (r) => r.stockM, "unemployment %": (r) => 100 * r.unemp, "population": (r) => r.pop };
const avg = (v) => { const x = v.filter(Number.isFinite); return x.length ? x.reduce((p, q) => p + q, 0) / x.length : NaN; };
const read = (t) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => `${pre}${i + 1}`).filter((n) => existsSync(`${root}/${t}/${n}.jsonl`)).map((n) => [n, readFileSync(`${root}/${t}/${n}.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))]).filter(([, r]) => r.length >= +b));
const B = read(base), T = trials.map(read);
const of = (rows, m) => avg(rows.filter((r) => r.y >= +a && r.y <= +b).map(m));
const f = (x) => !Number.isFinite(x) ? "" : Math.abs(x) >= 1000 ? x.toFixed(0) : Math.abs(x) >= 20 ? x.toFixed(1) : x.toFixed(2);
const sign = (k, n) => { let c = 1, s = 0; const t = Math.min(k, n - k); for (let i = 0; i <= t; i++) { s += c; c = c * (n - i) / (i + 1); } return Math.min(1, 2 * s / 2 ** n); };
console.log(`years ${a}-${b}, ${pre}: seeds ` + trials.map((t, i) => `${t} ${Object.keys(T[i]).length}`).join(", "));
console.log("| |" + [base, ...trials].join(" | ") + " |\n|---|" + "---|".repeat(trials.length + 1));
for (const [n, m] of Object.entries(M)) {
  const all = Object.keys(B).filter((s) => T.every((t) => t[s]) || !T.some((t) => t[s]) ? T.every((t) => t[s]) : true);
  console.log(`| ${n} | ${f(avg(all.map((s) => of(B[s], m))))} | ` + T.map((t) => {
    const s = Object.keys(t).filter((x) => B[x]), d = s.map((x) => of(t[x], m) - of(B[x], m)).filter((x) => x), up = d.filter((x) => x > 0).length;
    return `${f(avg(s.map((x) => of(t[x], m))))} (${up}/${d.length}, p ${sign(up, d.length).toFixed(2)})`;
  }).join(" | ") + " |");
}
