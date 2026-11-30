// THE SCOREBOARD'S LINES CAN MOVE (tools/scoreboard.mjs).
//
//   node test/scoreboard.mjs     (instant: no simulation)
//
// CLAUDE.md: "A test that cannot fail is itself a fake" — three tests once
// measured a capped counter and could never trip. So every line of the
// economy scoreboard is fed a synthetic set of worlds built to sit inside
// every band (all twelve must read PASS), then each line in turn is fed the
// fault it exists to catch (that line, and only that line, must read WATCH),
// and a world with no evidence for a line must read NO DATA, not PASS.
// The synthetic numbers are fixtures for the check's arithmetic, not readings
// of the engine.
import { board } from "../tools/scoreboard.mjs";

const CLASSES = ["office", "retail", "industrial", "multifamily"];
const M = 240;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// year-end net worth compounding at g, times dip[m] in the years a downturn takes it down
const nwPath = (start, g, months, dip = {}, debt = 0) => range(months / 12, (i) => { const m = 12 * (i + 1); const v = Math.round(start * (1 + g) ** (m / 12) * (dip[m] ?? 1)); return { m, nw: v, nwExInj: v, holdings: 5, debt }; });
// the downturn of months 100-110 marks values down after it: the unlevered hold's
// year-end net worth falls ~4% from its peak, the levered one's ~12% (after month
// 120, so the 10-year CAGRs are untouched)
const DIP_U = { 132: 0.90, 144: 0.95 }, DIP_L = { 132: 0.80, 144: 0.88 };

function healthy() {
  const runs = [];
  for (const seed of [1, 2]) {
    const mid = { office: 0.12, retail: 0.08, industrial: 0.08, multifamily: 0.06 };
    const town = {
      vac: Object.fromEntries(CLASSES.map((k) => [k, range(M, (i) => mid[k] + 0.02 * Math.sin(2 * Math.PI * i / 96))])),
      rent: Object.fromEntries(CLASSES.map((k) => [k, range(M, (i) => 20 * 1.02 ** (i / 12) * (1 + 0.03 * Math.sin(2 * Math.PI * i / 96)))])),
      cap: Object.fromEntries(CLASSES.map((k) => [k, range(M, () => 7)])),
      tenY: range(M, () => 4), jobs: range(M, (i) => 1000 + i), rec: range(M, (i) => (i >= 100 && i < 110 ? 1 : 0)), cpi: range(M, () => 1),
      comps: [...range(200, (i) => [i, "office", 950_000 + 500 * (i % 200), 1_000_000, 0, 0, 0]), ...range(20, (i) => [i, "retail", 800_000, 1_000_000, 1, 0, 0])],
      odd: [],
      years: range(20, (i) => ({ lots: 100, desk: 10, townYes: 10, residual: 10, lotStarts: 2, startsAll: 3, startsSf: 200, stockSf: 10_000, traded: 50, tradedValue: 5e6, stockValue: 1e8, buildings: 1000, chargeOffs: i === 10 ? 2e6 : 5e5, book: 1e8 })),
    };
    town.ask = town.rent;
    const call = (r) => ({ m: 30, bbl: "b", src: "probe", cls: "office", occ: 1, appr: 1_000_000, best: 1_000_000 * r, n: 4 });
    runs.push({ seed, strat: "hold", months: M, start: 2.5e6, nw: nwPath(2.5e6, 0.07, M, DIP_U), cash: nwPath(2.5e6, 0.03, M).map(({ m, nw }) => ({ m, nw })), deaths: [], lost: [], sold: 0, calls: [call(1), call(0.98), call(1.02)], loans: [], town, secs: 1 });
    runs.push({ seed, strat: "hold_lev", months: M, start: 2.5e6, nw: nwPath(2.5e6, 0.10, M, DIP_L, 5e6), cash: [], deaths: [], lost: [{ m: 115, bbl: "x", levered: true }], sold: 0, calls: [], loans: range(5, () => ({ m: 1, kind: "buy", product: "harbor", rate: 6, tenY: 4 })), town: null, secs: 1 });
    runs.push({ seed, strat: "valueadd", months: 120, start: 2.5e6, nw: nwPath(2.5e6, 0.09, 120), cash: [], deaths: [], lost: [], sold: 3, calls: [call(1.01), call(0.99), call(1.03)], loans: [], town: null, secs: 1 });
  }
  return runs;
}

const verdicts = (runs) => board(runs).map((r) => r.verdict);
const each = (runs, strat, f) => { for (const r of runs) if (r.strat === strat) f(r); return runs; };
// [line, the fault it exists to catch, the world with that fault]
const FAULTS = [
  [1, "sale room: bids at 60% of the mark", (w) => each(w, "hold", (r) => r.calls.forEach((c) => { c.best = 0.6 * c.appr; })) && each(w, "valueadd", (r) => r.calls.forEach((c) => { c.best = 0.6 * c.appr; }))],
  [1, "sale room: bids centred on the mark, scattered ±35%", (w) => each(w, "hold", (r) => { r.calls = [0.65, 1, 1.35].map((x) => ({ ...r.calls[0], best: x * r.calls[0].appr })); }) && each(w, "valueadd", (r) => { r.calls = [0.66, 1.01, 1.34].map((x) => ({ ...r.calls[0], best: x * r.calls[0].appr })); })],
  [2, "tape: a fifth of prints at three times value", (w) => each(w, "hold", (r) => r.town.comps.push(...range(60, (i) => [i, "industrial", 3_000_000, 1_000_000, 0, 0, 1])))],
  [2, "tape: ordinary prints centred on value, scattered ±30%", (w) => each(w, "hold", (r) => r.town.comps.forEach((c, i) => { if (!c[4]) c[2] = c[3] * (i % 2 ? 1.3 : 0.7); }))],
  [3, "development: the desk clears a tenth of what the town builds", (w) => each(w, "hold", (r) => r.town.years.forEach((y) => { y.desk = 1; }))],
  [4, "vacancy: office never moves", (w) => each(w, "hold", (r) => { r.town.vac.office = range(M, () => 0.12); })],
  [4, "vacancy: office drifts one way, 8% to 18%, and never turns", (w) => each(w, "hold", (r) => { r.town.vac.office = range(M, (i) => 0.08 + 0.10 * i / (M - 1)); })],
  [5, "rent: office jumps 30% in a year", (w) => each(w, "hold", (r) => { r.town.rent.office = r.town.rent.office.map((x, i) => (i >= 60 ? x * 1.3 : x)); })],
  [6, "leverage: the unlevered hold loses a deed", (w) => each(w, "hold", (r) => { r.lost = [{ m: 50, bbl: "y", levered: false }]; })],
  [6, "leverage: the levered hold falls no further than the unlevered", (w) => each(w, "hold_lev", (r) => { r.nw = nwPath(2.5e6, 0.10, M, DIP_U, 5e6); })],
  // a town in downturn two years in five (78% of months within 24 months of one):
  // three of four losses after a downturn is "most", and still no likelier than chance
  [6, "leverage: losses no likelier after a downturn than any month is", (w) => each(each(w, "hold", (r) => { r.town.rec = range(M, (i) => (i % 60 < 24 ? 1 : 0)); }), "hold_lev", (r) => { r.lost = [30, 50, 90, 150].map((m) => ({ m, bbl: "x", levered: true })); })],
  [7, "banks: charge-offs 5% of book every year", (w) => each(w, "hold", (r) => r.town.years.forEach((y) => { y.chargeOffs = 5e6; }))],
  [8, "cap rate: half a point over the 10-year", (w) => each(w, "hold", (r) => CLASSES.forEach((k) => { r.town.cap[k] = r.town.tenY.map((t) => t + 0.5); }))],
  [9, "returns: value-add compounds 30% a year", (w) => each(w, "valueadd", (r) => { r.nw = nwPath(2.5e6, 0.30, 120); })],
  [10, "turnover: a fifth of the stock trades a year", (w) => each(w, "hold", (r) => r.town.years.forEach((y) => { y.tradedValue = 2e7; }))],
  [11, "loans: six points over the 10-year", (w) => each(w, "hold_lev", (r) => r.loans.forEach((l) => { l.rate = 10; }))],
  [12, "forced sales: no discount", (w) => each(w, "hold", (r) => r.town.comps.forEach((c) => { if (c[4]) c[2] = c[3]; }))],
];

let bad = 0;
const base = verdicts(healthy());
const ok0 = base.every((v) => v === "PASS");
console.log(`healthy worlds: ${base.join(" ")} ${ok0 ? "ok" : "<- every line should PASS"}`);
if (!ok0) bad++;
const covered = new Set(FAULTS.map(([line]) => line));
for (let line = 1; line <= base.length; line++) if (!covered.has(line)) { console.log(`line ${line} has no fault fed to it  <- every line must be shown able to move`); bad++; }
for (const [line, name, f] of FAULTS) {
  const i = line - 1;
  const v = verdicts(f(healthy()));
  const only = v.every((x, j) => (j === i ? x === "WATCH" : x === base[j]));
  console.log(`${String(line).padStart(2)} ${name.padEnd(62)} ${v[i]}${only ? "" : `  <- expected WATCH on line ${line} only: ${v.join(" ")}`}`);
  if (!only) bad++;
}
// no evidence is not a pass
{
  const w = each(each(healthy(), "hold", (r) => { r.calls = []; }), "valueadd", (r) => { r.calls = []; });
  const v = verdicts(w);
  console.log(`   no campaign landed: line 1 reads ${v[0]}${v[0] === "NO DATA" ? "" : "  <- expected NO DATA"}`);
  if (v[0] !== "NO DATA") bad++;
  const w2 = each(each(healthy(), "hold", (r) => { r.town.rec = r.town.rec.map(() => 0); }), "hold_lev", (r) => { r.lost = []; });
  const v2 = verdicts(w2);
  console.log(`   no downturn, no losses: line 6 reads ${v2[5]}${v2[5] === "NO DATA" ? "" : "  <- expected NO DATA (untested, not a pass)"}`);
  if (v2[5] !== "NO DATA") bad++;
  // the levered bot never borrowed: a downturn it was not exposed to tests nothing
  const w3 = each(healthy(), "hold_lev", (r) => { r.nw = nwPath(2.5e6, 0.07, M, DIP_U, 0); r.lost = []; });
  const v3 = verdicts(w3);
  console.log(`   the levered bot never borrowed: line 6 reads ${v3[5]}${v3[5] === "NO DATA" ? "" : "  <- expected NO DATA (the bot not acting, not a pass)"}`);
  if (v3[5] !== "NO DATA") bad++;
}
// a bust is a bust: a strategy that went insolvent is read up to its death, not
// on what the resurrection stake earned afterwards
{
  const w = each(healthy(), "valueadd", (r) => { r.deaths = [{ m: 30, why: "insolvent" }]; r.nw = nwPath(2.5e6, 0.30, 120); });
  const rows = board(w), v = rows.map((r) => r.verdict);
  const ok = v[8] === "PASS" && /valueadd -100\.0%/.test(rows[8].value);
  console.log(`   value-add bust at month 30, its resurrection stake then compounding 30%: line 9 reads ${v[8]} (${rows[8].value.match(/valueadd [^ ]+/g)?.join(", ")})${ok ? "" : "  <- expected PASS with valueadd at -100% (the stake's gains are not the strategy's)"}`);
  if (!ok) bad++;
  const w2 = each(healthy(), "hold_lev", (r) => { r.deaths = [{ m: 126, why: "insolvent" }]; });
  const r2 = board(w2)[5];
  const ok2 = r2.verdict === "PASS" && /levered 100\.0% \(bust\)/.test(r2.value);
  console.log(`   levered hold bust at month 126: line 6 reads its fall as ${r2.value.match(/levered [0-9.]+% \(bust\)/)?.[0] ?? "?"} ${r2.verdict}${ok2 ? "" : "  <- expected a 100% fall (the stake lost) and PASS"}`);
  if (!ok2) bad++;
}
console.log(bad ? `\n${bad} check(s) failed` : "\nevery scoreboard line reads PASS on healthy worlds, WATCH on its own fault, NO DATA without evidence");
process.exit(bad ? 1 : 0);
