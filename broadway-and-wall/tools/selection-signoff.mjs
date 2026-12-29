// THE CENTURY SIGN-OFF (competitor rebuild step 9.18; design step9-final
// §11). Reads the verdicts tools/competitor-proof.mjs wrote for the selection
// section (VERDICT=...), once with the minds as dealt and once with every
// mind at the median founding (MIND_FLAT=1), and says item by item whether
// selection works. A report: the nightly full suite runs it after the
// century runs (.github/workflows/full.yml, job century); it exits 1 when an
// item fails so the run shows red, and gates nothing.
//
//   node tools/selection-signoff.mjs tools/out/selection.json tools/out/selection-flat.json
//
// The items and their tests (all [D] from the design's §11; no tuned bar):
//   1 spread      the last checkpoint's SD and IQR of the W-year return above
//                 the shuffled-label placebo's 95th percentile, in every town
//   2 persistence the next block's return on this block's: slope > 0 at 2 SE
//   3 weights     capital-weighted street return above equal-weighted, every town
//   4 raise       P(raise) by return quartile monotone, top above bottom
//   5 hazard      P(end) bottom quartile over top above 1
//   6 survivors   survivors' life return above exits', every birth decade with three firms or more of both
//   7 out of sample  first half's rank against the second's > 0 at two standard errors, pooled by firms
//   8 minds       the flat run's spread SD and persistence slope below the dealt run's
//   9 learning    Spearman(λ, next year's accuracy over the street's) > 0
//  10 safety net  no record closed by the safety net
import { readFileSync } from "node:fs";

const [a, b] = process.argv.slice(2);
if (!a) { console.error("usage: node tools/selection-signoff.mjs <verdict.json> [<verdict-flat.json>]"); process.exit(2); }
const V = JSON.parse(readFileSync(a, "utf8"));
const F = b ? JSON.parse(readFileSync(b, "utf8")) : null;
const fin = Number.isFinite;
const items = [];
const item = (n, name, pass, detail) => items.push({ n, name, pass, detail });

item(1, "spread above the placebo", V.spread.length > 0 && V.spread.every((s) => s.sd > s.sd95 && s.iqr > s.iqr95),
  V.spread.map((s) => `${s.town}: SD ${s.sd?.toFixed(3)} vs ${s.sd95?.toFixed(3)}`).join("; "));
const p = V.persistence;
item(2, "persistence slope > 0 at 2 SE", fin(p.b) && fin(p.se) && p.b > 2 * p.se, `slope ${p.b?.toFixed?.(3)} SE ${p.se?.toFixed?.(3)} (${p.n} pairs)`);
item(3, "capital-weighted above equal-weighted", V.weights.length > 0 && V.weights.every((w) => fin(w.cw) && fin(w.ew) && w.cw > w.ew),
  V.weights.map((w) => `${w.town}: ${(100 * w.cw).toFixed(2)}% vs ${(100 * w.ew).toFixed(2)}%`).join("; "));
const pr = V.quartiles.map((q) => q.raise);
item(4, "P(raise) monotone by quartile, top above bottom", pr.every((x) => x !== null) && pr.every((x, i) => i === 0 || x >= pr[i - 1]) && pr[3] > pr[0], pr.map((x) => x === null ? "—" : (100 * x).toFixed(1) + "%").join(" / "));
const hz = V.quartiles.map((q) => q.end);
item(5, "hazard bottom / top above 1", hz[0] !== null && hz[3] !== null && (hz[3] === 0 ? hz[0] > 0 : hz[0] / hz[3] > 1), `${hz[0]} / ${hz[3]}`);
// (a median of three firms or more on each side: the last decade read 11.8% against 13.9%, one firm still going and one gone)
const MANY = 3, both = V.cohorts.filter((c) => c.nA >= MANY && c.nG >= MANY && fin(c.alive) && fin(c.gone));
item(6, "survivors beat exits in each birth decade", both.length > 0 && both.every((c) => c.alive > c.gone), both.map((c) => `${c.d} (${c.nA} and ${c.nG} firms): ${(100 * c.alive).toFixed(1)}% vs ${(100 * c.gone).toFixed(1)}%`).join("; "));
const oN = V.oos.reduce((s, o) => s + (fin(o.rho) ? o.n : 0), 0), oR = oN ? V.oos.reduce((s, o) => s + (fin(o.rho) ? o.n * o.rho : 0), 0) / oN : NaN;
// (over about forty firms the luck of the draw is 0.16 either way: +0.04, -0.11, +0.18 and -0.13 on four nights, so this item
// passed and failed by turns. Two standard errors, as item 2 asks)
item(7, "out of sample rank correlation > 0 at 2 SE", fin(oR) && oR * Math.sqrt(oN - 1) > 2, `pooled ${fin(oR) ? oR.toFixed(2) : "—"} over ${oN} firms`);
if (F) {
  const sdOf = (v) => { const xs = v.spread.map((s) => s.sd).filter(fin); return xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : NaN; };
  const sd0 = sdOf(V), sd1 = sdOf(F), b0 = V.persistence.b, b1 = F.persistence.b;
  item(8, "flat minds collapse spread and persistence", fin(sd0) && fin(sd1) && sd1 < sd0 && fin(b0) && fin(b1) && b1 < b0, `SD ${sd1?.toFixed?.(3)} vs ${sd0?.toFixed?.(3)}; slope ${b1?.toFixed?.(3)} vs ${b0?.toFixed?.(3)}`);
} else item(8, "flat minds collapse spread and persistence", false, "no MIND_FLAT run given");
item(9, "learning: Spearman(λ, accuracy) > 0", fin(V.learning?.rho) && V.learning.rho > 0, `${V.learning?.rho?.toFixed?.(2)} over ${V.learning?.n} firm-class-years`);
item(10, "no safety-net closes", V.safetyNet === 0, `${V.safetyNet}`);

for (const x of items) console.log(`${x.pass ? "PASS" : "FAIL"}  ${x.n}. ${x.name} — ${x.detail}`);
const failed = items.filter((x) => !x.pass).length;
console.log(failed ? `\n${failed} of ${items.length} items failed` : `\nall ${items.length} items pass`);
process.exit(failed ? 1 : 0);
