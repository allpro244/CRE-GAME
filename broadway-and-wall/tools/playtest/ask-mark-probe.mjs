// THE ASK MOVES THE MARK? (PLAYTEST_STRATEGY.md, finding "the asking rent is
// capitalised"). Static probe: play the holdL_any strategy bot for YEARS on
// each seed, then on that one state set every owned building's asking stance
// to each value in STANCES (setStance, the screen's own control) and read,
// with nothing else changed and no month advanced:
//   the player's net worth (netWorth, on the year's held appraisal), each
//   deed's live value (liveHoldingValue: what January's appraisal strikes),
//   the lender's appraisal of it (marketAppraisal: what buyQuote and the refi
//   desks size a loan on), and the refi desks' largest proceeds (refiQuotes).
//
//   SEED_LIST=11,22 YEARS=3 node tools/playtest/ask-mark-probe.mjs
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const S = await import("./strategies.mjs");
const E = await import(join(ROOT, "test", ".engine.mjs"));
const SEEDS = process.env.SEED_LIST ? process.env.SEED_LIST.split(",").map(Number) : S.ALL_SEEDS.slice(0, Number(process.env.SEEDS ?? 4));
const YEARS = Number(process.env.YEARS ?? 3);
const PCTS = (process.env.PCTS ?? "-24,0,24,48,96,200,1000").split(",").map(Number);
const P1 = (x) => `${(x * 100).toFixed(1)}%`;
const rows = [];
for (const ms of SEEDS) {
  const st = S.playState("holdL_any", ms, YEARS * 12);
  const { g, P } = st;
  const deeds = Object.values(g.holdings).filter((h) => { const r = E.resolveRec(P, g, h.bbl); return r && r.class !== "land" && r.bldgArea > 0; });
  const read = (s) => {
    let mark = 0, appr = 0, refi = 0, vacSf = 0, sf = 0;
    for (const h of deeds) {
      const rec = E.resolveRec(P, s, h.bbl);
      // the live value: what January's appraisal strikes and holds all year (value.ts annualAppraisals)
      mark += E.liveHoldingValue(s, rec, s.holdings[h.bbl], P);
      appr += E.marketAppraisal(s, rec, h.bbl, E.conveyedGrade(s, rec, h.bbl), P);
      const q = E.refiQuotes(s, P, h.bbl).quotes ?? [];
      refi += Math.max(0, ...q.map((x) => x.maxProceeds));
      const occ = E.physicalOcc(rec, s.holdings[h.bbl]);
      vacSf += (1 - occ) * rec.bldgArea; sf += rec.bldgArea;
    }
    return { nw: E.netWorth(s, P), mark, appr, refi, vac: vacSf / sf };
  };
  const out = { ms, deeds: deeds.length };
  for (const pct of PCTS) {
    let s = g;
    for (const h of deeds) s = E.setStance(s, h.bbl, E.askStanceOfPct(pct));
    out[pct] = read(s);
  }
  rows.push(out);
  const b = out[0];
  console.log(`seed ${ms} · ${deeds.length} buildings · vacancy ${P1(b.vac)} · at ask 0: NW $${(b.nw / 1e6).toFixed(2)}M mark $${(b.mark / 1e6).toFixed(2)}M appraisal $${(b.appr / 1e6).toFixed(2)}M refi max $${(b.refi / 1e6).toFixed(2)}M`);
  console.log("   ask    NW/NW0    mark/mark0  appraisal/0  refi max/0");
  for (const pct of PCTS) { const r = out[pct]; console.log(`   ${String(pct).padStart(5)}%  ${(r.nw / b.nw).toFixed(3)}     ${(r.mark / b.mark).toFixed(3)}       ${(r.appr / b.appr).toFixed(3)}        ${(r.refi / Math.max(1, b.refi)).toFixed(3)}`); }
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sem = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1) / a.length); };
console.log(`\nacross ${rows.length} seeds (mean, s.e.; ratio to ask 0)`);
for (const pct of PCTS) {
  const f = (k) => rows.map((o) => o[pct][k] / Math.max(1, o[0][k]));
  console.log(`   ask ${String(pct).padStart(5)}%  NW ${mean(f("nw")).toFixed(3)} (${sem(f("nw")).toFixed(3)})  mark ${mean(f("mark")).toFixed(3)} (${sem(f("mark")).toFixed(3)})  appraisal ${mean(f("appr")).toFixed(3)} (${sem(f("appr")).toFixed(3)})  refi ${mean(f("refi")).toFixed(3)} (${sem(f("refi")).toFixed(3)})  up ${f("nw").filter((v) => v > 1.0005).length}/${rows.length}`);
}
