// THE ECONOMY SCOREBOARD — what a player feels, against sourced bands.
//
//   pnpm scoreboard                          (2 seeds, ~20 min with 3 jobs)
//   SEEDS=12007,550991,73303 JOBS=1 pnpm scoreboard
//   node tools/scoreboard.mjs --report DIR   (re-read saved worlds, print the board)
//
// Twelve outcomes a player meets in play — the bids in his sale room, the
// prices on the tape, whether the Build desk agrees with the town about what
// pays, whether vacancy cycles, how hard rents swing, whether leverage bites,
// what the banks lose, the cap rate over the ten-year, what each plain
// strategy earns, how often buildings trade, what a loan costs, what a forced
// sale fetches — each set against a band with its source beside it.
//
// A SMOKE ALARM, NOT A TARGET (CLAUDE.md: "a FAIL is a prompt to look for a
// broken mechanism ... never a target"; owner 2026-11-10: the town's history
// is its own). Each line prints PASS or WATCH (or NO DATA when the run held no
// evidence either way); WATCH means go and look for the mechanism that put the
// number there. There is no total and no score, on purpose: never tune a
// coefficient until a line turns PASS, and never report "PASS n" as progress.
// The scoreboard of the simulation itself is `pnpm mechanism`.
//
// THE WORLDS. Per seed, three games (tools/scoreboard-world.mjs), each a plain
// playtest bot playing from the opening:
//   hold      MONTHS (240): buys let buildings for cash and holds. This world
//             also samples the town every month, and tests the sale room on a
//             copy of itself every four years.
//   hold_lev  MONTHS (240): the same picks, financed. Same seed, so the same
//             nation and the same downturns as `hold`: the pair is the
//             leverage test.
//   valueadd  SHORT (120): buys emptier buildings, leases them up, runs broker
//             campaigns and sells.
// A seed is the market (the nation, the firms); the town is the reference
// town (test/city.mjs; BW_SEED pins another). The town readings are taken in
// the `hold` world: its player is one small buyer among ~80 firms, and its
// trades are part of the tape a player would see.
//
// COST. About 2-3 s a game month on one core. A seed is ~630 game months
// (hold 240 plus five sale-room copies of up to 6 months, hold_lev 240,
// valueadd 120). Measured 2026-11-30, two seeds, JOBS=1 on a 4-core box shared
// with two other simulations: 56 min of world time (hold 9-14 min, hold_lev
// 12-13, valueadd 3-5). JOBS (default: cores - 1, at most 3) runs worlds side
// by side; on a shared machine run JOBS=1. Every world is saved to OUT
// (default a temp dir) as it finishes, so a long run can be re-read with
// --report, and REUSE=1 skips worlds already saved there.
//
// A REPORT: it exits 0 whatever the bands say (1 only if a world crashed).
import { assertFreshBundle } from "../test/fresh.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLASSES = ["office", "retail", "industrial", "multifamily"];

// ---------------------------------------------------------------- statistics
const fin = (a) => a.filter(Number.isFinite);
const mean = (a) => { const b = fin(a); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : NaN; };
const median = (a) => {
  const b = fin(a).sort((x, y) => x - y);
  if (!b.length) return NaN;
  const h = b.length >> 1;
  return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2;
};
const q = (a, p) => { const b = fin(a).sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : NaN; };
const pc = (x, d = 1) => Number.isFinite(x) ? `${(100 * x).toFixed(d)}%` : "—";
const pp = (x, d = 1) => Number.isFinite(x) ? `${x.toFixed(d)}pp` : "—";
const x2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
const cagr = (a, b, years) => (a > 0 && years > 0) ? Math.pow(Math.max(1, b) / a, 1 / years) - 1 : NaN;
const inBand = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
/** The typical distance from the mark: the median of |ratio - 1|. */
const gapOf = (ratios) => median(ratios.map((r) => Math.abs(r - 1)));
/**
 * Legs of a series read as a zigzag: a leg is confirmed when the series moves
 * `swing` or more from its last extreme, and the next one when it reverses by
 * `swing` from the new extreme. Read on the 12-month trailing mean so a
 * month's noise is not a turn. A one-way drift is one leg; a cycle is two+.
 */
function legs(series, swing) {
  const m = [];
  for (let i = 11; i < series.length; i++) m.push(mean(series.slice(i - 11, i + 1)));
  let n = 0, dir = 0, hi = m[0], lo = m[0];
  for (const x of m) {
    if (!Number.isFinite(x)) continue;
    if (dir >= 0 && x > hi) hi = x;
    if (dir <= 0 && x < lo) lo = x;
    if (dir <= 0 && x >= lo + swing) { dir = 1; n++; hi = x; }
    else if (dir >= 0 && x <= hi - swing) { dir = -1; n++; lo = x; }
  }
  return n;
}
/** The month a world first went insolvent (gameOver), or Infinity. */
const firstDeath = (r) => (r?.deaths?.length ? Math.min(...r.deaths.map((d) => d.m)) : Infinity);
/**
 * Worst fall from a running peak, as a share of the peak, on the year-end net
 * worths, read only up to the world's first death. Insolvency is the whole
 * stake lost (creditors took the firm), so a death is a fall of 100% or more;
 * what the resurrection stake does afterwards is not this strategy's record.
 */
function drawdown(r) {
  const dead = firstDeath(r);
  let peak = -Infinity, worst = 0;
  for (const x of r.nw) {
    if (x.m >= dead) break;
    const v = x.nwExInj;
    if (v > peak) peak = v;
    if (peak > 0) worst = Math.max(worst, (peak - v) / peak);
  }
  return Number.isFinite(dead) ? Math.max(worst, 1) : worst;
}

// ---------------------------------------------------------------- the bands
// Each band: [lo, hi] and the source, tagged [S] sourced / [D] derived from a
// sourced figure / [K] a judgement. They are READINGS OF THE RECORD to set a
// number beside, not targets; widen a judgement band if it measures its own
// noise, but never narrow one to make a line pass.
const BANDS = {
  // Cannon & Cole (2011), "How Accurate Are Commercial Real Estate Appraisals?
  // Evidence from 25 Years of NCREIF Sales Data" (J. Portfolio Management):
  // appraisals sat about 12% from the eventual sale price on average, sales
  // above the appraisal in rising markets and under it in falling ones [S].
  // The band is that average gap either side of the mark [D].
  saleRoom: [0.88, 1.12, "Cannon & Cole 2011 (NCREIF sales 1984-2010): appraisals ~12% from the sale price on average [S]; ±12% around the mark [D]"],
  tape: [0.88, 1.12, "Cannon & Cole 2011: ordinary sales clear within ~12% of an appraisal on average [S/D]"],
  // The 12% is an average ABSOLUTE gap, not a bias: a room whose bids are
  // centred on the mark but scattered ±35% has a median on the mark and is
  // still three times the record's gap. So the typical (median) absolute gap
  // must sit inside it too; a right-skewed gap's median is at or under its
  // mean, so a market as accurate as NCREIF's reads at or under 12% [D].
  gap: [0, 0.12, "Cannon & Cole 2011: the ~12% is the mean absolute appraisal-to-sale gap [S]; the median absolute gap of a skewed spread sits at or under it [D]"],
  // A print at half or twice the value is four or more of those average gaps
  // out: a tape where more than one print in fifty does that is reading
  // something other than a price [D from the 12% gap; the 2% is [K]].
  wildPrints: [0, 0.02, "a halving or doubling is 4+ average gaps out (Cannon & Cole 2011) [D]; one print in fifty is the allowance [K]"],
  // Census/Dodge construction put-in-place, commercial + multifamily: starts
  // run about 1-3% of the stock a year (tools/proof.mjs uses 0.5-4%) [S].
  starts: [0.005, 0.04, "Census/Dodge: commercial + multifamily starts ~1-3% of stock a year (proof.mjs band 0.5-4%) [S]"],
  // One rulebook (PARITY_PLAN.md): the Build desk's hurdle and the town's
  // builders read the same plan; a factor of two either way is the allowance
  // for their different bars and purses [K].
  deskParity: [0.5, 2, "one rulebook (PARITY_PLAN.md): desk and town builders judge the same plan; within a factor of two [K]"],
  // Vacancy, each class, over a twenty-year window, US 2000-2020: office
  // (CBRE) about 8% to 17%, industrial (CBRE) about 4% to 14%, rental housing
  // (Census HVS) about 6% to 11%, retail centres (REIS) about 7% to 11% [S]:
  // every class swung 4pp or more. Under 2.5pp in twenty years does not cycle [D].
  vacRange: [0.025, 0.25, "US 2000-2020 (CBRE office/industrial, Census HVS, REIS retail): every class swung 4pp+ in 20 years [S]; under 2.5pp does not cycle [D]; over 25pp is beyond any US metro on record [K]"],
  // A range is not a cycle: a vacancy that drifts one way for twenty years has
  // a range and no turn. In 2000-2020 every class above both rose and fell by
  // a point or more on its annual average (office 8->17->12->17->12, industrial
  // 7->11.5->9->14->4.5, HVS rental 8->10.6->6.8, REIS retail 7->11->9.8) [S],
  // so a cycle is at least two legs — a rise and a fall — of 1pp or more on the
  // 12-month mean [D].
  vacSwing: { swing: 0.01, legs: 2, src: "US 2000-2020: every class both rose and fell 1pp+ on its annual average (CBRE office/industrial, Census HVS, REIS retail) [S]; a cycle = 2+ legs of 1pp on the 12-month mean [D]" },
  vacLevel: {
    office: [0.05, 0.20, "CBRE/REIS US office 1980-2024: 8-19%; metros 5-25% [S] (proof.mjs)"],
    retail: [0.04, 0.13, "REIS/CoStar US retail 1990-2024: 4-13% [S] (proof.mjs)"],
    industrial: [0.03, 0.14, "CBRE US industrial 1989-2024: 3-14% [S] (proof.mjs)"],
    multifamily: [0.03, 0.10, "Census HVS rental vacancy 1965-2024 5-11%; managed (NMHC) 3-8% [S] (proof.mjs)"],
  },
  // NCREIF/CBRE market rent growth: sd ~3-8% a year (proof.mjs) [S]; the
  // worst metro years on record are around 15-20% (Manhattan office asking
  // rents 2009, San Francisco 2001-02) [S]. The brief's line: flag any year
  // that moves more than 15% [K].
  rentYoY: [-0.15, 0.15, "NCREIF/CBRE market rent growth sd ~3-8%/yr [S]; the worst metro years ~15-20% (Manhattan 2009, SF 2001-02) [S]; flag beyond ±15% [K]"],
  // FDIC Quarterly Banking Profile, CRE net charge-offs 1991-2024: about 0-3%
  // of loans a year, peaks ~2-4% (1991, 2010), construction loans to ~8% [S].
  chargeOffs: [0, 0.03, "FDIC QBP CRE net charge-offs 1991-2024: ~0-3%/yr [S]"],
  chargeOffPeak: [0, 0.08, "FDIC QBP: peaks 2-4% (1991, 2010), C&D loans to ~8% [S]"],
  // NCREIF/RCA cap rates less the 10-year Treasury 1990-2024: ~1.5-5.5pp
  // (proof.mjs band 1-6pp) [S].
  capSpread: [1, 6, "NCREIF/RCA cap rate minus UST10 1990-2024: ~1.5-5.5pp (proof.mjs band 1-6pp) [S]"],
  // A money pump: Preqin/Cambridge Associates top-quartile opportunistic real
  // estate funds return net IRRs in the mid-to-high teens [S]; a mechanical
  // bot with no skill compounding past 20% a year for a decade is being paid
  // by a mechanism, not by the market [D].
  maxCagr: [-1, 0.20, "Preqin/Cambridge top-quartile opportunistic RE net IRR ~15-20% [S]; a skill-free bot past 20%/yr for a decade is a pump [D]"],
  // Dominance: NCREIF NPI (unlevered core) ~8-9%/yr since 1978 [S]; leverage
  // adds D/E x (yield - coupon): at 75% LTV and a 2pp positive spread, +6pp;
  // value-add over core ~2-4pp (NCREIF/Townsend) [S]. Best plain strategy over
  // the unlevered hold by more than 8pp a year is dominance [D].
  spread: [-1, 0.08, "NCREIF NPI core ~8-9%/yr [S]; leverage at 75% LTV and +2pp carry adds ~6pp, value-add ~2-4pp [D]: >8pp over the unlevered hold is dominance"],
  // RCA/MSCI US deal volume roughly $400-900bn a year 2015-2022 against a
  // stock NAREIT puts above $20tn: about 2-4.5% of value a year [S]; smaller
  // deals RCA does not track and institutional holds of 7-11 years (NCREIF)
  // put the town-wide figure higher [D]: 2-10% [K].
  turnover: [0.02, 0.10, "RCA/MSCI volume ~$400-900bn/yr vs ~$20tn+ stock (NAREIT): ~2-4.5% of value [S]; small deals and 7-11 yr institutional holds widen it to 2-10% [D/K]"],
  // ACLI quarterly commitments: life-company commercial mortgage spreads over
  // Treasuries about 1-2.5pp in ordinary years, ~4pp at the 2009 peak; bank and
  // conduit paper prices a little wider [S].
  loanSpread: [1, 4, "ACLI commitments 1996-2024: CRE mortgage spreads ~1-2.5pp over Treasuries, ~4pp at the 2009 peak [S]"],
  // REAL_ECONOMY_PLAN 3.4 (proof.mjs): distressed sales clear 10-30% under
  // ordinary ones, more in a crunch (RCA distress reports 2009-11) [S].
  distress: [-0.30, -0.10, "RCA distress reports 2009-11: distressed sales 10-30% under ordinary ones (REAL_ECONOMY_PLAN 3.4, proof.mjs) [S]"],
};

// ---------------------------------------------------------------- the checks
// Each returns { title, measures, value, band, verdict, src, detail[] }.
function board(runs) {
  const seeds = [...new Set(runs.map((r) => r.seed))].sort((a, b) => a - b);
  const W = (seed, strat) => runs.find((r) => r.seed === seed && r.strat === strat);
  const townRuns = seeds.map((s) => W(s, "hold")).filter((r) => r?.town);
  const rows = [];
  const add = (row) => rows.push(row);

  // 1 ---- the sale room
  {
    const calls = runs.flatMap((r) => r.calls.map((c) => ({ ...c, seed: r.seed })));
    const bid = calls.filter((c) => c.n > 0 && c.appr > 0);
    const ratios = bid.map((c) => c.best / c.appr);
    const v = median(ratios), gap = gapOf(ratios);
    const [lo, hi, src] = BANDS.saleRoom;
    add({
      title: "Sale room: best bid / the mark, marketed let buildings",
      measures: "each broker campaign's first bid list: its best live bid over the building's appraisal (ownedHoldingValue) the month the bids land; hold-world copies every 4 yrs + valueadd's own campaigns",
      value: `median ${x2(v)} (p10 ${x2(q(ratios, 0.1))} – p90 ${x2(q(ratios, 0.9))}), typical gap from the mark ${pc(gap)}; ${bid.length} lists, ${calls.length - bid.length} campaigns drew no bid; median ${median(bid.map((c) => c.n))} bidders`
        + ` [${[...new Set(calls.map((c) => c.src))].map((s) => { const b = bid.filter((c) => c.src === s); return `${s}: median ${x2(median(b.map((c) => c.best / c.appr)))} on ${b.length} of ${calls.filter((c) => c.src === s).length}`; }).join("; ")}]`,
      band: `median ${lo}–${hi}; typical gap ≤ ${pc(BANDS.gap[1], 0)}`, src: `${src}; ${BANDS.gap[2]}`,
      verdict: bid.length < 3 ? "NO DATA" : inBand(v, lo, hi) && inBand(gap, ...BANDS.gap) ? "PASS" : "WATCH",
      detail: bid.slice(0, 12).map((c) => `seed ${c.seed} m${c.m} ${c.src} ${c.cls} ${(c.occ * 100).toFixed(0)}% let: best ${x2(c.best / c.appr)} of the mark (${c.n} bids)`),
    });
  }

  // 2 ---- the tape
  // the opening five years apart: proof.mjs discards them as settling, but the player plays them
  const wildShare = (rows) => rows.length ? rows.filter((c) => c[2] / c[3] < 0.5 || c[2] / c[3] > 2).length / rows.length : NaN;
  const prints = townRuns.map((r) => ({ seed: r.seed, rows: r.town.comps, ord: r.town.comps.filter((c) => !c[4] && !c[5]).map((c) => c[2] / c[3]), dist: r.town.comps.filter((c) => c[4]).map((c) => c[2] / c[3]), all: r.town.comps.map((c) => c[2] / c[3]), odd: r.town.odd }));
  {
    const ord = prints.flatMap((p) => p.ord), all = prints.flatMap((p) => p.all);
    const v = median(ord), gap = gapOf(ord);
    const wild = all.length ? all.filter((x) => x < 0.5 || x > 2).length / all.length : NaN;
    // how many of the wild prints are buildings earning nothing on their own roll (going-in cap <= 0)
    const wildRows = townRuns.flatMap((r) => r.town.comps.filter((c) => c[2] / c[3] < 0.5 || c[2] / c[3] > 2));
    const wildNoIncome = wildRows.length ? wildRows.filter((c) => c[6]).length / wildRows.length : NaN;
    const [lo, hi, src] = BANDS.tape;
    add({
      title: "The tape: what the town's buildings sell for / their value",
      measures: "every building that traded in the hold world (street, firms, player): price over the value the index gave it that day (comps.ts `mv`, assetValue); ordinary = marketed, neither distressed nor off-market",
      value: `ordinary median ${x2(v)} (p10 ${x2(q(ord, 0.1))} – p90 ${x2(q(ord, 0.9))}, ${ord.length} prints), typical gap ${pc(gap)}; ${pc(wild)} of all ${all.length} prints under half or over twice the value (${pc(wildNoIncome, 0)} of those earn nothing on their own roll)`,
      band: `ordinary median ${lo}–${hi}; typical gap ≤ ${pc(BANDS.gap[1], 0)}; wild prints ≤ ${pc(BANDS.wildPrints[1], 0)}`, src: `${src}; ${BANDS.gap[2]}; ${BANDS.wildPrints[2]}`,
      verdict: ord.length < 10 ? "NO DATA" : inBand(v, lo, hi) && inBand(gap, ...BANDS.gap) && inBand(wild, ...BANDS.wildPrints) ? "PASS" : "WATCH",
      detail: [
        ...prints.map((p) => `seed ${p.seed}: ordinary median ${x2(median(p.ord))} over ${p.ord.length}, typical gap ${pc(gapOf(p.ord))}; wild ${pc(wildShare(p.rows))} of ${p.rows.length} (years 1-5 ${pc(wildShare(p.rows.filter((c) => c[0] <= 60)))}, after ${pc(wildShare(p.rows.filter((c) => c[0] > 60)))})`),
        ...prints.flatMap((p) => p.odd.slice(0, 4).map((o) => `seed ${p.seed} m${o.m} ${o.cls} ${o.bbl}: $${o.price.toLocaleString("en-US")} against value $${o.mv.toLocaleString("en-US")} (${x2(o.price / o.mv)}x; land alone $${(o.land ?? 0).toLocaleString("en-US")}; going-in cap ${o.cap}%) ${o.seller} -> ${o.buyer}${o.distress ? " distress" : ""}${o.offMarket ? " off-market" : ""}`)),
      ],
    });
  }

  // 3 ---- development: the desk against the town
  {
    const per = townRuns.map((r) => {
      const y = r.town.years.filter((x) => x.lots > 0);
      return {
        seed: r.seed,
        desk: mean(y.map((x) => x.desk / x.lots)), town: mean(y.map((x) => x.townYes / x.lots)),
        residual: mean(y.map((x) => x.residual / x.lots)), lotStarts: mean(y.map((x) => x.lotStarts / x.lots)),
        starts: mean(y.map((x) => x.stockSf > 0 ? x.startsSf / x.stockSf : NaN)), years: y.length,
        deskZero: y.filter((x) => x.desk === 0).length,
      };
    });
    const desk = median(per.map((p) => p.desk)), town = median(per.map((p) => p.town));
    const starts = median(per.map((p) => p.starts));
    const parity = town > 0 ? desk / town : (desk > 0 ? Infinity : NaN);
    add({
      title: "Development: vacant lots clearing the Build desk's hurdle, against the town's own builders and starts",
      measures: "every year, every vacant lot: the desk's best scheme (4 uses x 1-12 floors, planDevelopment at the owner's asking price) clears hurdleRatio >= 1; the town's builders would build that same plan (townBuilderRead h >= 1); the town broke ground on the lot within the year; starts sf / stock sf",
      value: `desk clears ${pc(desk)} of lots; town builders would build ${pc(town)} of the same plans (desk/town ${x2(parity)}); town broke ground on ${pc(median(per.map((p) => p.lotStarts)))} of lots a year; starts ${pc(starts, 2)} of stock a year`,
      band: `desk/town ${BANDS.deskParity[0]}–${BANDS.deskParity[1]}; starts ${pc(BANDS.starts[0])}–${pc(BANDS.starts[1])}`,
      src: `${BANDS.deskParity[2]}; ${BANDS.starts[2]}`,
      verdict: !per.length ? "NO DATA" : inBand(parity, BANDS.deskParity[0], BANDS.deskParity[1]) && inBand(starts, BANDS.starts[0], BANDS.starts[1]) ? "PASS" : "WATCH",
      detail: per.map((p) => `seed ${p.seed}: desk ${pc(p.desk)} (zero in ${p.deskZero}/${p.years} yrs) · town builders ${pc(p.town)} · land residual >= ask ${pc(p.residual)} · lots broken ${pc(p.lotStarts)}/yr · starts ${pc(p.starts, 2)} of stock/yr`),
    });
  }

  // 4 ---- vacancy cycles
  {
    const detail = [];
    let ok = true;
    for (const r of townRuns) {
      const parts = [];
      for (const k of CLASSES) {
        const s = r.town.vac[k];
        const lo = Math.min(...s), hi = Math.max(...s), md = median(s);
        const atLow = s.filter((x) => x <= lo + 0.0025).length / s.length;
        const [blo, bhi] = BANDS.vacLevel[k];
        const n = legs(s, BANDS.vacSwing.swing);
        if (!inBand(hi - lo, BANDS.vacRange[0], BANDS.vacRange[1]) || !inBand(md, blo, bhi) || n < BANDS.vacSwing.legs) ok = false;
        parts.push(`${k} ${pc(lo)}–${pc(hi)} (range ${pp(100 * (hi - lo))}, median ${pc(md)}, ${n} legs of 1pp+, ${pc(atLow, 0)} of months within 0.25pp of its low)`);
      }
      detail.push(`seed ${r.seed}: ${parts.join(" · ")}`);
    }
    add({
      title: "Vacancy by class: does it cycle, and at what level",
      measures: "the city's vacancy (econ.cityVac) every month of the hold world: lowest to highest over the run, the median, and the legs (rises and falls of 1pp+) of its 12-month mean",
      value: townRuns.map((r) => `seed ${r.seed}: ${CLASSES.map((k) => `${k[0].toUpperCase()} ${pp(100 * (Math.max(...r.town.vac[k]) - Math.min(...r.town.vac[k])))} @${pc(median(r.town.vac[k]), 0)} ${legs(r.town.vac[k], BANDS.vacSwing.swing)}L`).join(" ")}`).join(" | "),
      band: `range ${pp(100 * BANDS.vacRange[0])}–${pp(100 * BANDS.vacRange[1], 0)}; ${BANDS.vacSwing.legs}+ legs (L) of ${pp(100 * BANDS.vacSwing.swing, 0)}; median ${CLASSES.map((k) => `${pc(BANDS.vacLevel[k][0], 0)}-${pc(BANDS.vacLevel[k][1], 0)}`).join(" / ")} (O/R/I/M)`,
      src: `${BANDS.vacRange[2]}; ${BANDS.vacSwing.src}; levels: ${CLASSES.map((k) => BANDS.vacLevel[k][2]).join("; ")}`,
      verdict: !townRuns.length ? "NO DATA" : ok ? "PASS" : "WATCH",
      detail,
    });
  }

  // 5 ---- market rent, year over year
  {
    const flags = [], chg = Object.fromEntries(CLASSES.map((k) => [k, []]));
    for (const r of townRuns) {
      for (const k of CLASSES) {
        const s = r.town.rent[k];
        const seen = new Set();
        for (let i = 12; i < s.length; i++) {
          const d = s[i] / s[i - 12] - 1;
          chg[k].push(d);
          if (!inBand(d, ...BANDS.rentYoY)) {
            const yr = Math.ceil((i + 1) / 12);
            const key = `${r.seed}:${k}:${yr}`;
            if (!seen.has(key)) { seen.add(key); flags.push({ seed: r.seed, k, m: i + 1, d }); }
            else { const f = flags.find((x) => x.seed === r.seed && x.k === k && Math.ceil(x.m / 12) === yr); if (Math.abs(d) > Math.abs(f.d)) Object.assign(f, { m: i + 1, d }); }
          }
        }
      }
    }
    add({
      title: "Market rent, year over year, by class",
      measures: "the effective rent index a lease is struck at (econ.effRentIdx, as the leasing pages read it), every 12-month change in the hold world: its spread, and every class-year that moved more than 15%",
      value: CLASSES.map((k) => `${k} p10 ${pc(q(chg[k], 0.1))} / med ${pc(median(chg[k]))} / p90 ${pc(q(chg[k], 0.9))}`).join(" · ") + ` — ${flags.length} class-years beyond ±15%`,
      band: `|change| ≤ ${pc(BANDS.rentYoY[1], 0)}`, src: BANDS.rentYoY[2],
      verdict: !townRuns.length ? "NO DATA" : flags.length ? "WATCH" : "PASS",
      detail: flags.slice(0, 16).map((f) => `seed ${f.seed} ${f.k}: ${pc(f.d)} in the 12 months to month ${f.m}`),
    });
  }

  // 6 ---- leverage bites
  {
    const per = seeds.map((seed) => {
      const u = W(seed, "hold"), l = W(seed, "hold_lev");
      if (!u?.town || !l) return null;
      const T = u.town;
      // a downturn month: the nation in recession, or the city's jobs down half a
      // per cent or more on a year earlier (proof.mjs's job-loss year; BLS CES
      // metros: payrolls fall in ~1-3 years a decade) [S/K]
      const down = T.rec.map((x, i) => x === 1 || (i >= 12 && T.jobs[i] < 0.995 * T.jobs[i - 12]));
      const downN = down.filter(Boolean).length;
      const recN = T.rec.filter((x) => x === 1).length, jobN = T.jobs.filter((x, i) => i >= 12 && x < 0.995 * T.jobs[i - 12]).length;
      // a loss is "in a downturn" if a downturn month fell in the 24 months up to it (defaults trail the turn)
      const inDown = (m) => down.slice(Math.max(0, m - 24), m).some(Boolean);
      const lossIn = l.lost.filter((x) => inDown(x.m)).length;
      // the share of all months that sit in such a window: what "after a
      // downturn" reads by chance. Losses that cluster in downturns (FDIC QBP
      // noncurrent CRE, 1991 and 2009-11) land there more often than that.
      const base = T.rec.length ? T.rec.reduce((a, _, i) => a + (inDown(i + 1) ? 1 : 0), 0) / T.rec.length : NaN;
      return {
        seed, downN, recN, jobN, base, months: T.rec.length, uLost: u.lost.length, uDeaths: u.deaths.length, lLost: l.lost.length, lossIn, lDeaths: l.deaths.length, lMonths: l.lost.map((x) => x.m), lDeathM: l.deaths.map((d) => d.m),
        uDD: drawdown(u), lDD: drawdown(l), lDebt: Math.max(0, ...l.nw.map((x) => x.debt ?? 0)),
      };
    }).filter(Boolean);
    // What leverage does in a downturn is arithmetic before it is anything else:
    // equity under a loan moves by the value's move over (1 - LTV), so a levered
    // owner's net worth must fall further than an unlevered owner's of the same
    // picks in the same market [mechanism]. Losing the deed is the extreme form,
    // and it is reported, not required: a mild downturn that meets no balloon
    // takes no buildings in life either (2001: few CRE foreclosures; 1990-91 and
    // 2009-11: many — FDIC QBP noncurrent CRE) [S]. A downturn in which the
    // levered owner falls no further is a crunch where no price fell, or a loan
    // that carried no risk: the smoke this line is for.
    const problems = [];
    for (const p of per) {
      if (p.uLost || p.uDeaths) problems.push(`seed ${p.seed}: the unlevered hold lost ${p.uLost} deeds`);
      // Not "most losses came after a downturn": in a town where 86-90% of months
      // sit within two years of one (seeds 12007 and 550991, 2026-11-30), that
      // could hardly be false. The losses must land there more often than the
      // months do, or the downturn is not what took the buildings.
      if (p.lLost && !(p.lossIn / p.lLost > p.base)) problems.push(`seed ${p.seed}: ${p.lossIn} of ${p.lLost} levered losses (${pc(p.lossIn / p.lLost, 0)}) came within 24 months of a downturn, no more often than the months do (${pc(p.base, 0)}): the downturn does not explain them`);
      if (p.downN >= 6 && p.lDebt > 0 && !(p.lDD > p.uDD)) problems.push(`seed ${p.seed}: ${p.downN} downturn months and the levered hold's worst fall (${pc(p.lDD)}) was no deeper than the unlevered one's (${pc(p.uDD)})`);
    }
    // untested: no downturn in the window, or the levered bot never borrowed (the bot not acting is not a pass)
    const tested = per.some((p) => p.downN >= 6 && p.lDebt > 0);
    add({
      title: "Leverage bites: in a downturn the levered hold falls further and loses buildings, the unlevered one does not",
      measures: "hold vs hold_lev, same seed (same nation, same downturns): the worst fall in year-end net worth from its running peak up to any insolvency (insolvency = the stake lost, 100%+), and deeds that left involuntarily (exits marked forced: foreclosure, seizure, deed in lieu); a downturn month = national recession or city jobs down 0.5%+ on a year earlier; a loss counts as a downturn loss if one fell in the 24 months before it, set against the share of all months that do",
      value: per.map((p) => `seed ${p.seed}: worst fall levered ${pc(p.lDD)}${p.lDeaths ? " (bust)" : ""} vs unlevered ${pc(p.uDD)}; levered lost ${p.lLost} deeds (${p.lossIn} after a downturn, against ${pc(p.base, 0)} of months; insolvent ${p.lDeaths}x), unlevered lost ${p.uLost}; ${p.downN}/${p.months} downturn months`).join(" | "),
      band: "with a downturn: levered fall deeper than unlevered; unlevered loses no deed; levered losses, if any, after a downturn more often than the months are",
      src: "the mechanism itself: equity under debt moves by the value's move / (1 - LTV); the refinancing cliff and the covenant test bite in a bad market (CLAUDE.md, what makes CRE hard) [K]; foreclosures cluster in the deep downturns (FDIC QBP noncurrent CRE 1991, 2009-11) [S]",
      verdict: !per.length ? "NO DATA" : problems.length ? "WATCH" : tested ? "PASS" : "NO DATA",
      detail: [...problems, ...per.map((p) => `seed ${p.seed}: levered losses at months ${p.lMonths.join(", ") || "none"}${p.lDeathM.length ? `; insolvent at ${p.lDeathM.join(", ")}` : ""}; levered debt peaked at $${Math.round(p.lDebt).toLocaleString("en-US")}; downturn months: ${p.recN} national recession, ${p.jobN} with city jobs down 0.5%+ on a year earlier`)],
    });
  }

  // 7 ---- bank charge-offs
  {
    const per = townRuns.map((r) => {
      const y = r.town.years.filter((x) => x.book > 0);
      const rates = y.map((x) => x.chargeOffs / x.book);
      return { seed: r.seed, mean: mean(rates), max: Math.max(...rates), zero: rates.filter((x) => x === 0).length, n: rates.length };
    });
    const m = median(per.map((p) => p.mean)), mx = Math.max(...per.map((p) => p.max));
    const okMean = per.every((p) => p.mean > 0 && inBand(p.mean, ...BANDS.chargeOffs));
    add({
      title: "Bank charge-offs, % of book a year",
      measures: "every desk's charge-offs in the year (lenders' chargeOffsTotal, month by month) over the loan book at year end (namedBook: every loan on the record, lenders.ts; the retired anonBook adds only on old saves), hold world",
      value: `mean ${pc(m, 2)}/yr (seeds ${per.map((p) => pc(p.mean, 2)).join(", ")}); worst year ${pc(mx, 2)}`,
      band: `mean above 0 and ≤ ${pc(BANDS.chargeOffs[1], 0)}; worst year ≤ ${pc(BANDS.chargeOffPeak[1], 0)}`,
      src: `${BANDS.chargeOffs[2]}; ${BANDS.chargeOffPeak[2]}; a book that never loses a dollar in 20 years is the other smoke [K]`,
      verdict: !per.length ? "NO DATA" : okMean && inBand(mx, ...BANDS.chargeOffPeak) ? "PASS" : "WATCH",
      detail: per.map((p) => `seed ${p.seed}: mean ${pc(p.mean, 2)}, worst ${pc(p.max, 2)}, ${p.zero}/${p.n} years without a charge-off`),
    });
  }

  // 8 ---- cap rate over the ten-year
  {
    const s = Object.fromEntries(CLASSES.map((k) => [k, townRuns.flatMap((r) => r.town.cap[k].map((c, i) => c - r.town.tenY[i]))]));
    const [lo, hi, src] = BANDS.capSpread;
    const ok = CLASSES.every((k) => inBand(median(s[k]), lo, hi) && s[k].filter((x) => inBand(x, lo, hi)).length / Math.max(1, s[k].length) >= 0.75);
    add({
      title: "Cap rate spread over the 10-year",
      measures: "each class's market cap rate (econ.capRate) less the 10-year (econ.indexRate), every month of the hold world: the median and the share of months inside the band",
      value: CLASSES.map((k) => `${k} ${pp(median(s[k]), 2)} (${pp(q(s[k], 0.1))} to ${pp(q(s[k], 0.9))}, ${pc(s[k].filter((x) => inBand(x, lo, hi)).length / Math.max(1, s[k].length), 0)} in band)`).join(" · "),
      band: `${lo}–${hi}pp, median and 75% of months`, src,
      verdict: !townRuns.length ? "NO DATA" : ok ? "PASS" : "WATCH",
      detail: [],
    });
  }

  // 9 ---- strategy returns
  {
    const at = (r, m) => r?.nw.find((x) => x.m === m);
    // the common horizon: ten years, or the shortest world's whole years if a run is shorter
    const H = Math.min(120, 12 * Math.floor(Math.min(...runs.map((r) => r.months)) / 12));
    const per = seeds.map((seed) => {
      const row = { seed };
      for (const st of ["hold", "hold_lev", "valueadd"]) {
        const r = W(seed, st);
        const p = at(r, H);
        // A strategy that went insolvent lost its stake: -100%, not whatever the
        // resurrection stake earned afterwards (seed 12007's levered hold died
        // at month 49 and read 11.7% a year to month 120 on the stake's gains).
        const dead = firstDeath(r);
        row[st] = !p ? NaN : dead <= H ? -1 : cagr(r.start, p.nwExInj, H / 12);
        const e = r?.nw.at(-1);
        row[st + "End"] = !e ? NaN : Number.isFinite(dead) ? -1 : cagr(r.start, e.nwExInj, e.m / 12);
        row[st + "DeadM"] = dead;
        row[st + "Deaths"] = r?.deaths.length ?? 0;
        const before = r ? r.nw.filter((x) => x.m < dead).map((x) => x.nwExInj) : [];
        row[st + "Low"] = before.length ? Math.min(...before) : NaN;   // NaN: dead before its first year-end
      }
      const h = W(seed, "hold"), c = h && at({ nw: h.cash }, H);
      row.cash = c ? cagr(h.start, c.nw, H / 12) : NaN;
      const prop = ["hold", "hold_lev", "valueadd"].map((k) => row[k]).filter(Number.isFinite);
      row.max = prop.length ? Math.max(...prop) : NaN;
      row.spread = Number.isFinite(row.hold) && prop.length ? row.max - row.hold : NaN;
      return row;
    });
    const mx = Math.max(...per.map((p) => p.max).filter(Number.isFinite));
    const sp = Math.max(...per.map((p) => p.spread).filter(Number.isFinite));
    add({
      title: `Strategy returns: ${H / 12}-year CAGR by plain strategy (no money pump, no dominant strategy)`,
      measures: `net worth at month ${H} over the opening stake, per strategy; a strategy that went insolvent by then reads -100% (bust: the stake is lost; what the resurrection stake earns after is not its record); cash = the same stake in the engine's idle-cash yield (cashInterestMonthly, before tax); spread = best property strategy less the unlevered hold`,
      value: per.map((p) => `seed ${p.seed}: hold ${pc(p.hold)} · hold_lev ${pc(p.hold_lev)} · valueadd ${pc(p.valueadd)} · cash ${pc(p.cash)}`).join(" | ") + ` — max ${pc(mx)}, widest spread ${pp(100 * sp)}`,
      band: `max ≤ ${pc(BANDS.maxCagr[1], 0)}; spread ≤ ${pp(100 * BANDS.spread[1], 0)}`,
      src: `${BANDS.maxCagr[2]}; ${BANDS.spread[2]}`,
      verdict: !per.length || !Number.isFinite(mx) ? "NO DATA" : mx <= BANDS.maxCagr[1] && sp <= BANDS.spread[1] ? "PASS" : "WATCH",
      detail: per.map((p) => {
        const end = (st) => `${st} ${pc(p[st + "End"])}${Number.isFinite(p[st + "DeadM"]) ? ` (bust at month ${p[st + "DeadM"]})` : ""}`;
        return `seed ${p.seed}: over the whole run ${end("hold")} · ${end("hold_lev")} (insolvent ${p.hold_levDeaths}x, lowest year-end net worth before any insolvency ${Number.isFinite(p.hold_levLow) ? `$${Math.round(p.hold_levLow).toLocaleString("en-US")}` : "—"}) · ${end("valueadd")} (insolvent ${p.valueaddDeaths}x)`;
      }),
    });
  }

  // 10 ---- turnover
  {
    const per = townRuns.map((r) => {
      const y = r.town.years.filter((x) => x.stockValue > 0);
      return { seed: r.seed, value: mean(y.map((x) => x.tradedValue / x.stockValue)), count: mean(y.map((x) => x.traded / Math.max(1, x.buildings))) };
    });
    const v = median(per.map((p) => p.value));
    const [lo, hi, src] = BANDS.turnover;
    add({
      title: "Turnover: share of the standing stock that trades in a year",
      measures: "building trades in the year (every print on the tape, player's included): their price over the value of every standing building (assetValue), and their count over the buildings standing",
      value: `${pc(v)} of value a year (seeds ${per.map((p) => pc(p.value)).join(", ")}); ${pc(median(per.map((p) => p.count)))} of buildings`,
      band: `${pc(lo, 0)}–${pc(hi, 0)} of value`, src,
      verdict: !per.length ? "NO DATA" : inBand(v, lo, hi) ? "PASS" : "WATCH",
      detail: [],
    });
  }

  // 11 ---- what a loan costs
  {
    const loans = runs.flatMap((r) => r.loans.filter((l) => Number.isFinite(l.rate) && Number.isFinite(l.tenY)).map((l) => ({ ...l, seed: r.seed, strat: r.strat })));
    const s = loans.map((l) => l.rate - l.tenY);
    const v = median(s);
    const [lo, hi, src] = BANDS.loanSpread;
    add({
      title: "What a loan costs: the coupon the player is written, over the 10-year",
      measures: "every senior loan the levered bots actually closed (purchases and balloon refinancings): its coupon less the 10-year that month",
      value: `median ${pp(v, 2)} (p10 ${pp(q(s, 0.1), 2)} – p90 ${pp(q(s, 0.9), 2)}) over ${loans.length} loans`,
      band: `${lo}–${hi}pp`, src,
      verdict: loans.length < 3 ? "NO DATA" : inBand(v, lo, hi) ? "PASS" : "WATCH",
      detail: Object.entries(loans.reduce((a, l) => { (a[l.product] ??= []).push(l.rate - l.tenY); return a; }, {})).map(([p, xs]) => `${p}: ${xs.length} loans, median ${pp(median(xs), 2)}`),
    });
  }

  // 12 ---- forced sales
  {
    const per = prints.map((p) => ({ seed: p.seed, n: p.dist.length, disc: p.dist.length >= 5 && p.ord.length >= 5 ? median(p.dist) / median(p.ord) - 1 : NaN }));
    const v = median(per.map((p) => p.disc));
    const [lo, hi, src] = BANDS.distress;
    add({
      title: "Forced sales: what a distressed print fetches against an ordinary one",
      measures: "median price/value of distressed prints over the same for ordinary marketed prints, less one, hold world",
      value: `${pc(v)} (seeds ${per.map((p) => `${pc(p.disc)} on ${p.n}`).join(", ")})`,
      band: `${pc(lo, 0)} to ${pc(hi, 0)}`, src,
      verdict: !Number.isFinite(v) ? "NO DATA" : inBand(v, lo, hi) ? "PASS" : "WATCH",
      detail: [],
    });
  }
  return rows;
}

function print(runs) {
  const seeds = [...new Set(runs.map((r) => r.seed))].sort((a, b) => a - b);
  const plan = [...new Set(runs.map((r) => `${r.strat} ${r.months}m`))].join(", ");
  const mins = runs.reduce((s, r) => s + r.secs, 0) / 60;
  const L = [];
  L.push(`ECONOMY SCOREBOARD — seeds ${seeds.join(", ")} · ${plan} · ${mins.toFixed(0)} min of runs`);
  L.push("A smoke alarm, not a target: WATCH = go and find the mechanism that put the number there (CLAUDE.md). No total, on purpose.");
  L.push("");
  board(runs).forEach((r, i) => {
    L.push(`${String(i + 1).padStart(2)}. ${r.verdict.padEnd(7)} ${r.title}`);
    L.push(`             ${r.value}`);
    L.push(`      band   ${r.band}`);
    L.push(`      what   ${r.measures}`);
    L.push(`      source ${r.src}`);
    for (const d of r.detail) L.push(`             · ${d}`);
    L.push("");
  });
  console.log(L.join("\n"));
}

// ---------------------------------------------------------------- main
function load(dir) {
  return readdirSync(dir).filter((f) => /^world-\d+-[a-z_]+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

export { board, BANDS };

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--report") {
    print(load(args[1]));
    process.exit(0);
  }

  assertFreshBundle();
  const SEEDS = (process.env.SEEDS ?? "12007,550991").split(",").map(Number);
  const MONTHS = Number(process.env.MONTHS ?? 240);
  const SHORT = Number(process.env.SHORT ?? 120);
  const JOBS = Math.max(1, Number(process.env.JOBS ?? Math.min(3, availableParallelism() - 1)));
  const OUT = process.env.OUT ?? join(tmpdir(), `scoreboard-${process.pid}`);
  mkdirSync(OUT, { recursive: true });

  // longest first, so the short worlds fill in behind them
  const jobs = SEEDS.flatMap((seed) => [
    { seed, strat: "hold", months: MONTHS, flags: ["--town", "--probe"] },
    { seed, strat: "hold_lev", months: MONTHS, flags: [] },
    { seed, strat: "valueadd", months: Math.min(SHORT, MONTHS), flags: [] },
  ]).sort((a, b) => b.months - a.months);
  const totalMonths = jobs.reduce((s, j) => s + j.months, 0);
  console.error(`scoreboard: seeds ${SEEDS.join(",")} · ${jobs.length} worlds · ${totalMonths} game months · ${JOBS} at a time · ~${Math.round(totalMonths * 2.2 / 60 / JOBS)} min · saving to ${OUT}`);

  let failed = 0;
  async function runJob(j) {
    const file = join(OUT, `world-${j.seed}-${j.strat}.json`);
    if (process.env.REUSE && existsSync(file)) return;   // REUSE=1: keep worlds already saved in OUT
    await new Promise((resolve) => {
      const p = spawn(process.execPath, [join(HERE, "scoreboard-world.mjs"), String(j.seed), j.strat, String(j.months), file, ...j.flags], { stdio: ["ignore", "inherit", "inherit"] });
      p.on("exit", (code) => { if (code !== 0) { failed++; console.error(`  ${j.strat} seed ${j.seed} exited ${code}`); } resolve(); });
    });
  }
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, async () => { while (queue.length) await runJob(queue.shift()); }));
  print(load(OUT));
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
