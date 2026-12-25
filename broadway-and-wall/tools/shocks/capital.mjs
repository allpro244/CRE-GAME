// CAPITAL-MARKET SHOCKS (SHOCK_TESTS_PLAN.md group 3): the price of money and
// how much of it a lender will advance. Entered through the nation (the
// central bank's policy rate, market.ts tickNation), the lenders' own product
// terms (the loan sheets and the construction desks, through a test-only switch)
// and the capital-wave swan's state (blackswans.ts capWave, which rivals.ts
// tickForeignMoney raises as named foreign funds). No rent, vacancy, cap rate
// or value is written; no RNG is drawn by an injector.
const CLASSES = ["office", "retail", "industrial", "multifamily"];
const LABEL = { office: "office", retail: "retail", industrial: "industrial", multifamily: "apartments" };

// The probes every capital shock records (in every run, the control included).
// Rates and caps are stored by the engine in percent; these read them as
// fractions so a `pp` scorecard reads in points (1.0pp = 100bp).
function probesFor() {
  const p = {
    pol: (g) => (g.econ.nat?.policy ?? NaN) / 100,
    ten: (g) => (g.econ.indexRate ?? NaN) / 100,
    short: (g) => (g.econ.shortIndex ?? NaN) / 100,
    // the street's mortgage book: every first mortgage — the rivals' (s.cityLoans) and the private owners'
    // (s.streetLoans, the town's share of a syndicated note). It read cityLoans alone, so the crunch's
    // charge-off share divided both books' losses by about half the book (battery triage 2026-11-07).
    debt: (g) => {
      let x = 0;
      for (const k in g.cityLoans ?? {}) x += g.cityLoans[k]?.balance ?? 0;
      for (const k in g.streetLoans ?? {}) { const l = g.streetLoans[k]; x += (l?.balance ?? 0) * (l?.share ?? 1); }
      return x;
    },
    trades: (g) => (g.capTape ?? []).filter((t) => t.m === g.month && t.kind === "t").length,
    starts: (g) => CLASSES.reduce((a, k) => a + (g.econ.starts?.[k] ?? 0), 0),
  };
  for (const k of CLASSES) p[`cap_${k}`] = (g) => (g.econ.capRate?.[k] ?? NaN) / 100;
  return p;
}
const P = (id, name) => `${id}.${name}`;
const at = (rows, i, id, name) => rows[i]?.probe?.[P(id, name)];
const meanGap = (c, t, id, name, a, b) => {
  let s = 0, n = 0;
  for (let i = a; i <= Math.min(b, c.length - 1, t.length - 1); i++) {
    const x = at(c, i, id, name), y = at(t, i, id, name);
    if (Number.isFinite(x) && Number.isFinite(y)) { s += y - x; n++; }
  }
  return n ? s / n : NaN;
};
const bp = (x) => (Number.isFinite(x) ? `${x >= 0 ? "+" : ""}${Math.round(x * 1e4)}bp` : "—");

// ------------------------------------------------------------------ 3a
const UP = "capital-rates-up300";
const ratesUp = {
  id: UP, group: "capital", title: "Rates +300bp, held",
  what: "The central bank's policy rate (econ.nat.policy, market.ts tickNation) floored, before every month, at what the CONTROL twin's rate was that month + 3 points (the framework runs the controls first and hands a shocked run its twin's path: `needsControl`). Inside a month the committee still meets (8 months in 12) and steps from the floor toward its own rule, a quarter to three-quarters of a point down, so the month runs a little under the floor; the floor is restored before the next month. The ten-year and the short index are left to the engine. The audit's old indexRate floor (econaudit.mjs exp. 4) is not used: tickNation rewrites indexRate later in the same month, so it never took.",
  sources: "2022-24: fed funds +4.25 points, the ten-year +2.5; cap rates widened 100-200bp over 1-3 years with partial pass-through (Chervachidze & Wheaton 2013); values fell 15-30% (apartments about −20%, office −30% or more); 2023 US deal volume about −50% (MSCI RCA); refinancing failures where balloons fell due; starts down after 1-2 years.",
  needsControl: true,
  inject(g, city, i, ctx) {
    const n = g.econ.nat;
    if (!n) return;
    const twin = ctx.ctrl?.[i]?.policy;
    if (!Number.isFinite(twin)) return;
    const floor = twin + 3;
    if (i === 0) ctx.notes.push(`policy floored at the control's rate + 3 before every month (${floor.toFixed(2)}% at the shock)`);
    if (n.policy < floor) n.policy = floor;
    // held through the month, not just before it: the committee's in-month step cannot undercut it (market.ts policyHold)
    n.policyHold = { lo: floor };
  },
  probes: probesFor(),
  land(c, t) {
    const d1 = at(t, 1, UP, "pol") - at(c, 1, UP, "pol"), t1 = at(t, 1, UP, "ten") - at(c, 1, UP, "ten");
    const avg = meanGap(c, t, UP, "pol", 1, 12);
    return { ok: d1 >= 0.025 && avg >= 0.02 && t1 > 0, msg: `policy ${bp(d1)} and ten-year ${bp(t1)} at +1 month; policy ${bp(avg)} over the first year` };
  },
  hold(c, t) {
    const d = at(t, 60, UP, "pol") - at(c, 60, UP, "pol");
    const avg = meanGap(c, t, UP, "pol", 1, 60), ten = meanGap(c, t, UP, "ten", 1, 60);
    return { ok: d >= 0.02 && avg >= 0.02, msg: `policy ${bp(d)} at +5 years (${bp(avg)} averaged over years 0-5; ten-year ${bp(ten)})` };
  },
  expect: [
    { obs: `probe.${UP}.ten`, unit: "pp", win: "impact", sign: +1, lo: 1.0, hi: 2.5, label: "ten-year (loan index)", want: "+1 to +2.5 points (2022: +2.5 on a +4.25 policy move)", trace: "market.ts expectedPolicyAvg / endShift: does the bond market believe a held rate?" },
    ...["office", "multifamily"].map((k) => ({ obs: `probe.${UP}.cap_${k}`, unit: "pp", win: "impact", sign: +1, lo: 0.5, hi: 2.0, label: `${LABEL[k]} cap rate`, want: "+50 to +200bp over 1-3 years, less than the rate move", trace: "cap-rate formation off the tape (propmarket.ts bids, the street's debt rate)" })),
    { obs: "val.office", unit: "rel", win: "impact", sign: -1, lo: -0.45, hi: -0.15, label: "office values", want: "fall 15-45%" },
    { obs: "val.multifamily", unit: "rel", win: "impact", sign: -1, lo: -0.30, hi: -0.10, label: "apartment values", want: "fall 10-30% (about −20%)" },
    { obs: `probe.${UP}.trades`, unit: "rel", win: "impact", sign: -1, lo: -0.8, hi: -0.2, tiny: 0.05, label: "deal volume (sales a month)", want: "falls 20-80% (2023: about −50%)" },
    { obs: "distress", unit: "rel", win: "impact", sign: +1, lo: 0.2, hi: 5, label: "distressed listings", want: "rise: balloons that cannot refinance" },
    // Charge-offs booked since the shock, against the control's over the same months. Bank CRE net
    // charge-off rates rose about tenfold or more 2021-24 and about thirtyfold 2006-10 (FDIC QBP), so a
    // flow can rise far more than the lifetime total this row once read (hi was 3 on that total).
    { obs: "chargeOffShareNew", unit: "pp", win: "mid", sign: +1, lo: 0.05, hi: 15, tiny: 0.05, label: "lenders' charge-offs since the shock, years 3-8 (% of the book)", want: "rise" },
    { obs: `probe.${UP}.starts`, unit: "rel", win: "mid", sign: -1, lo: -0.8, hi: -0.1, tiny: 0.05, label: "starts, all classes, years 3-8", want: "fall 10-80% after 1-2 years" },
    ...CLASSES.map((k) => ({ obs: `eff.${k}`, unit: "rel", win: "impact", sign: 0, hi: 0.05, label: `${LABEL[k]} effective rent, years 0-3`, want: "barely moves at first (within ±5%); NOI is not the channel" })),
  ],
  charts: [
    { title: "policy rate and ten-year, %", obs: `probe.${UP}.ten`, scale: 100 },
    { title: "office cap rate, %", obs: `probe.${UP}.cap_office`, scale: 100 },
    { title: "office values (sample)", obs: "val.office" },
  ],
};

// ------------------------------------------------------------------ 3a2
// The same step the other way: the committee held 3 points under the twin's path, and no lower than the floor central
// banks met in 2009-15 and 2020 (US fed funds 0-0.25%).
const DOWN = "capital-rates-down300";
const RATE_FLOOR = 0.25;
const ratesDown = {
  id: DOWN, group: "capital", title: "Rates -300bp, held",
  what: `The central bank's policy rate capped, before and inside every month, at the CONTROL twin's rate that month less 3 points, and never under ${RATE_FLOOR}%.`,
  sources: "2001-03: fed funds 6.5% to 1%, US apartment and office cap rates down about 1-2 points over 2001-06; 2019-21: the ten-year -1.5 to -2 points, 2021 the record year for US deals (MSCI RCA); starts up after 1-2 years.",
  needsControl: true,
  inject(g, city, i, ctx) {
    const n = g.econ.nat, twin = ctx.ctrl?.[i]?.policy;
    if (!n || !Number.isFinite(twin)) return;
    const cap = Math.max(RATE_FLOOR, twin - 3);
    if (i === 0) ctx.notes.push(`policy ${n.policy.toFixed(2)}% capped at the control's rate - 3 (${cap.toFixed(2)}% at the shock)`);
    if (n.policy > cap) n.policy = cap;
    n.policyHold = { hi: cap };
  },
  probes: probesFor(),
  land(c, t) {
    const d1 = at(t, 1, DOWN, "pol") - at(c, 1, DOWN, "pol"), t1 = at(t, 1, DOWN, "ten") - at(c, 1, DOWN, "ten");
    return { ok: (d1 <= -0.025 || at(t, 1, DOWN, "pol") <= RATE_FLOOR / 100 + 1e-6) && t1 < 0, msg: `policy ${bp(d1)} and ten-year ${bp(t1)} at +1 month` };
  },
  hold(c, t) {
    const avg = meanGap(c, t, DOWN, "pol", 1, 60), ten = meanGap(c, t, DOWN, "ten", 1, 60);
    return { ok: avg <= -0.015, msg: `policy ${bp(avg)} averaged over years 0-5; ten-year ${bp(ten)}` };
  },
  expect: [
    { obs: `probe.${DOWN}.ten`, unit: "pp", win: "impact", sign: -1, lo: -2.5, hi: -0.75, label: "ten-year (loan index)", want: "-0.75 to -2.5 points" },
    ...["office", "multifamily"].map((k) => ({ obs: `probe.${DOWN}.cap_${k}`, unit: "pp", win: "impact", sign: -1, lo: -2.0, hi: -0.3, label: `${LABEL[k]} cap rate`, want: "-30 to -200bp over 1-3 years" })),
    { obs: "val.office", unit: "rel", win: "impact", sign: +1, lo: 0.05, hi: 0.45, label: "office values", want: "rise 5-45%" },
    { obs: "val.multifamily", unit: "rel", win: "impact", sign: +1, lo: 0.05, hi: 0.40, label: "apartment values", want: "rise 5-40%" },
    { obs: `probe.${DOWN}.trades`, unit: "rel", win: "impact", sign: +1, lo: 0.1, hi: 1.0, tiny: 0.05, label: "deal volume (sales a month)", want: "rises 10-100%" },
    { obs: `probe.${DOWN}.starts`, unit: "rel", win: "mid", sign: +1, lo: 0.1, hi: 1.5, tiny: 0.05, label: "starts, all classes, years 3-8", want: "rise" },
  ],
  charts: [
    { title: "policy rate and ten-year, %", obs: `probe.${DOWN}.ten`, scale: 100 },
    { title: "office values (sample)", obs: "val.office" },
  ],
};

// ------------------------------------------------------------------ 3a3
// THE SAME TWO STEPS, BELIEVED. In the two above the bond market expects the committee's own rule back within months
// (nation.rs expected_policy_avg), so the ten-year hardly moves and little reaches property. Here its long-run anchor
// (`econ.nat.endShift`, points) steps with the policy rate, so loans reprice, and what follows is property's own answer.
const believed = (base, id, pts) => ({
  ...base, id, title: `${base.title}, and the bond market believes it`,
  what: `${base.what} The bond market's long-run anchor (econ.nat.endShift) steps ${pts} points at the shock too, so the ten-year moves with it.`,
  inject(g, city, i, ctx) {
    if (i === 0 && g.econ.nat) g.econ.nat.endShift = (g.econ.nat.endShift ?? 0) + pts;
    base.inject(g, city, i, ctx);
  },
  probes: {},   // the base shock's, recorded in every run
  land(c, t) {
    const r = base.land(c, t), d = at(t, 12, base.id, "ten") - at(c, 12, base.id, "ten");
    return { ok: r.ok && Math.sign(d) === Math.sign(pts) && Math.abs(d) >= 0.01, msg: `${r.msg}; ten-year ${bp(d)} at +1 year` };
  },
});
const ratesUpBelieved = believed(ratesUp, "capital-rates-up300-believed", 3);
const ratesDownBelieved = believed(ratesDown, "capital-rates-down300-believed", -3);

// THE SAME TWO STEPS FOR TWO YEARS. Held for ten years the rate stays 3 points off the twin's however deep the slump or
// high the prices it makes, so nothing can fade. Here the committee gets its own rule back after two years.
const PULSE_M = 24;
const pulse = (base, id) => ({
  ...base, id, until: PULSE_M + 1, title: `${base.title.replace(", held", "")} for two years, then released`,
  what: `${base.what} After ${PULSE_M} months the hold is lifted and the committee follows its own rule.`,
  inject(g, city, i, ctx) { if (i < PULSE_M) base.inject(g, city, i, ctx); else if (g.econ.nat) delete g.econ.nat.policyHold; },
  probes: {},
  land(c, t) { return base.land(c.slice(0, 13), t.slice(0, 13)); },
  hold(c, t) {
    const d = (i) => at(t, i, base.id, "pol") - at(c, i, base.id, "pol");
    // averaged like the held step's; a cut also holds if it sits on the floor, all there is where rates were low already (as land)
    const avg = meanGap(c, t, base.id, "pol", 1, PULSE_M);
    const low = at(t, PULSE_M, base.id, "pol") <= RATE_FLOOR / 100 + 1e-6;
    return { ok: Math.abs(avg) >= 0.015 || low, msg: `policy ${bp(avg)} averaged over the two years${low ? ", on the floor" : ""}, ${bp(d(60))} at +5` };
  },
});
const ratesUp2y = pulse(ratesUp, "capital-rates-up300-2y"), ratesDown2y = pulse(ratesDown, "capital-rates-down300-2y");

// ------------------------------------------------------------------ 3b
const EASY = "capital-rates-easy10y";
const ZERO_RATE = 0.25, ZERO_M = 120;
const ratesEasy = {
  id: EASY, group: "capital", title: "Policy held under the committee's rule for 10 years",
  what: `The central bank's policy rate (econ.nat.policy, market.ts tickNation) set to ${ZERO_RATE}% before every month for ${ZERO_M} months, then released to the committee's own rule. Inside a month the committee still meets and steps from ${ZERO_RATE}% toward its rule (up a quarter to three-quarters of a point at a meeting); the peg is restored before the next month. The ten-year and the short index are the engine's.`,
  sources: "THE SHOCK THIS INJECTOR IS (battery triage 2026-11-07): policy pegged 2-7 points under the committee's own rule into a nation running tight. The record for a rate held under the rule is the US 1965-80 (policy under any Taylor-type rule: Taylor 1999, 'A historical analysis of monetary policy rules'), FRED annual averages: CPI inflation 1.6% (1965), 5.9% (1970), 9.1% (1975), 13.5% (1980); the ten-year 4.28% (1965), 7.35% (1970), 7.99% (1975), 11.46% (1980): +3.1 points in five years and +3.7 in ten. Inflation accelerates, credibility goes, the long end rises.",
  inject(g, city, i, ctx) {
    const n = g.econ.nat;
    if (!n) return;
    if (i >= ZERO_M) { delete n.policyHold; return; }
    if (i === 0) ctx.notes.push(`policy pegged at ${ZERO_RATE}% (snapshot ${n.policy.toFixed(2)}%) for the first ${ZERO_M} months, then released`);
    n.policy = ZERO_RATE;
    // held through the month (market.ts policyHold): before this the committee's in-month step climbed to 21% by year 10
    n.policyHold = { lo: ZERO_RATE, hi: ZERO_RATE };
  },
  probes: { ...probesFor(), cpi: (g) => g.econ.cpi ?? NaN },
  land(c, t) {
    const p1 = at(t, 1, EASY, "pol"), d1 = p1 - at(c, 1, EASY, "pol"), t1 = at(t, 1, EASY, "ten") - at(c, 1, EASY, "ten");
    // the shock is "policy held near zero": that is what lands (the gap to the control is whatever the control's rate is)
    return { ok: p1 <= 0.0125, msg: `policy ${(100 * p1).toFixed(2)}% (${bp(d1)}) and ten-year ${bp(t1)} at +1 month` };
  },
  hold(c, t) {
    const p = at(t, 60, EASY, "pol"), avg = meanGap(c, t, EASY, "pol", 1, 60), ten = meanGap(c, t, EASY, "ten", 1, 60);
    // THE WHOLE PEG, not its first five years (audit 2026-11-05): read only to
    // +60 months the hold passed while the end-of-month rate climbed to 6-21%
    // in years 6-10, so everything after year 5 was graded as a zero-rate
    // decade that did not happen.
    let mx = 0, mxAt = 0, off = 0;
    for (let i = 1; i <= Math.min(ZERO_M, t.length - 1); i++) {
      const v = at(t, i, EASY, "pol");
      if (v > mx) { mx = v; mxAt = i; }
      if (v > 0.0125) off++;
    }
    return { ok: p <= 0.0125 && mx <= 0.0125, msg: `policy ${(100 * p).toFixed(2)}% at +5 years; over the ${ZERO_M}-month peg at most ${(100 * mx).toFixed(2)}% (month +${mxAt}), above 1.25% in ${off} months (${bp(avg)} against the control over years 0-5; ten-year ${bp(ten)})` };
  },
  expect: [
    { obs: `probe.${EASY}.ten`, unit: "pp", win: "mid", sign: +1, lo: 1.0, hi: 8.0, label: "ten-year (loan index), years 3-8", want: "rises: US ten-year +3.1 points 1965-70 and +3.7 by 1975 (FRED GS10)" },
    { obs: `probe.${EASY}.cpi`, unit: "rel", win: "mid", sign: +1, lo: 0.03, hi: 1.0, label: "price level, years 3-8", want: "inflation accelerates: US CPI inflation 1.6% (1965) to 5.9% (1970) and 9.1% (1975) (FRED CPIAUCSL)" },
  ],
  charts: [
    { title: "policy rate, %", obs: `probe.${EASY}.pol`, scale: 100 },
    { title: "office cap rate, %", obs: `probe.${EASY}.cap_office`, scale: 100 },
    { title: "land value index", obs: "land" },
  ],
};

// ------------------------------------------------------------------ 3b2
// THE ZERO-RATE DECADE AS IT HAPPENED (battery triage 2026-11-07): the neutral
// real rate fell and the committee's own rule took policy to the floor. The
// peg above is a different shock (policy held under the rule).
const ZERO = "capital-rates-zero10y";
/** The fall in the US natural real rate from the mid-2000s to the 2010s: about 2 points (Holston, Laubach & Williams 2017, JIE 108; Laubach-Williams). */
const RSTAR_FALL = 0.02;
const ratesZero = {
  id: ZERO, group: "capital", title: "Rates near zero for 10 years (the neutral rate falls)",
  what: `The nation's neutral real rate (econ.nat.neutralAnchor and neutralReal, market.ts tickNation) lowered by ${100 * RSTAR_FALL} points at the snapshot and held there for ${ZERO_M} months by cancelling the anchor's own reversion each month, then released. Policy is not pegged: the committee follows its own rule, which now wants a lower rate.`,
  sources: "2009-15 and 2020-21: policy at the zero bound because the rule itself wanted it (r* about 2 points lower: Holston, Laubach & Williams 2017); the ten-year near 2%; US cap rates compressed over years (about 8% to 5.5% 2009-2019); land prices and leverage rose; starts rose. When rates normalised (2022-24), the reverse, and distress concentrated in loans written at the top.",
  inject(g, city, i, ctx) {
    const n = g.econ.nat;
    if (!n) return;
    if (i === 0) {
      n.neutralAnchor = (n.neutralAnchor ?? n.neutralReal) - RSTAR_FALL;
      n.neutralReal -= RSTAR_FALL;
      ctx.notes.push(`neutral real rate lowered ${100 * RSTAR_FALL} points (anchor ${(100 * n.neutralAnchor).toFixed(2)}%) for ${ZERO_M} months`);
      return;
    }
    if (i < ZERO_M) n.neutralAnchor -= 0.0023 * RSTAR_FALL;   // cancel the anchor's reversion toward 1.4% (market.ts tickNation, 0.0023 a month)
    // released whole, the neutral rate as well as its anchor: the normalisation
    // of 2022-24 was abrupt (policy +5 points in eighteen months), not a drift
    else if (i === ZERO_M) { n.neutralAnchor += RSTAR_FALL; n.neutralReal += RSTAR_FALL; }
  },
  probes: { ...probesFor(), rstar: (g) => g.econ.nat?.neutralReal ?? NaN, rule: (g) => (g.econ.nat?.ruleRate ?? NaN) / 100 },
  land(c, t) {
    const d = at(t, 1, ZERO, "rstar") - at(c, 1, ZERO, "rstar");
    return { ok: d <= -0.9 * RSTAR_FALL, msg: `neutral real rate ${bp(d)} against the control at +1 month` };
  },
  hold(c, t) {
    const d = at(t, 60, ZERO, "rstar") - at(c, 60, ZERO, "rstar");
    let low = 0, n = 0;
    for (let i = 1; i <= Math.min(ZERO_M, t.length - 1); i++) { const v = at(t, i, ZERO, "pol"); if (Number.isFinite(v)) { n++; if (v <= 0.0125) low++; } }
    return { ok: d <= -0.75 * RSTAR_FALL, msg: `neutral real rate ${bp(d)} at +5 years; policy at or under 1.25% in ${low} of ${n} months of the decade` };
  },
  expect: [
    { obs: `probe.${ZERO}.ten`, unit: "pp", win: "mid", sign: -1, lo: -3.5, hi: -0.75, label: "ten-year (loan index), years 3-8", want: "falls 0.75-3.5 points as the market learns the bank rests at zero" },
    ...["office", "multifamily"].map((k) => ({ obs: `probe.${ZERO}.cap_${k}`, unit: "pp", win: "mid", sign: -1, lo: -2.5, hi: -0.5, label: `${LABEL[k]} cap rate, years 3-8`, want: "compresses 50-250bp over years", trace: "a cap under what any lender's spread allows is the failure signature" })),
    { obs: "land", unit: "rel", win: "mid", sign: +1, lo: 0.1, hi: 1.5, label: "land value, years 3-8", want: "inflates (10-150%)" },
    { obs: `probe.${ZERO}.debt`, unit: "rel", win: "mid", sign: +1, lo: 0.1, hi: 1.0, label: "the street's mortgage book, years 3-8", want: "leverage builds up (10-100%)" },
    { obs: `probe.${ZERO}.starts`, unit: "rel", win: "mid", sign: +1, lo: 0.1, hi: 1.5, tiny: 0.05, label: "starts, all classes, years 3-8", want: "rise" },
    { obs: "val.office", unit: "rel", win: "mid", sign: +1, lo: 0.1, hi: 0.8, label: "office values, years 3-8", want: "rise" },
    { obs: "distress", unit: "rel", win: "post10", sign: +1, lo: 0.1, hi: 5, label: "distressed listings, years 10-15 (after release at year 10)", want: "rise when rates normalise: loans written at the top" },
  ],
  charts: [
    { title: "policy rate, %", obs: `probe.${ZERO}.pol`, scale: 100 },
    { title: "office cap rate, %", obs: `probe.${ZERO}.cap_office`, scale: 100 },
    { title: "land value index", obs: "land" },
  ],
};

// ------------------------------------------------------------------ 3c
const CRUNCH = "capital-credit-crunch";
const CRUNCH_M = 36;
// THE LENDERS' SHEETS ARE CONSTANTS in the engine, so the test build carries one switch over them (test/journal.rs
// `lending_share`, set into the lending code by tools/qa-observer.mjs; the shipped engine has none): every product's
// advance ceiling at a share of itself, its debt-yield floor over that share, every construction desk's advance at the
// share. Each twin runs in its own process (tools/shocks.mjs), so it touches only the shocked run.
const CRUNCH_SHARE = 0.5;
// What the street can borrow today on a fixed reference building (a $10M
// building earning a 7% NOI): dealview.rs street_refi_proceeds, the best of the
// desks a non-player refinances or buys with, through the same `quote` every
// borrower is sized on. Read-only: it draws nothing and writes nothing.
const REF = { value: 10_000_000, noi: 700_000 };
function refAdvance(g, E) {
  return E.streetAdvance(g, REF.value, REF.noi, 0.95) / REF.value;
}
const crunch = {
  id: CRUNCH, group: "capital", until: CRUNCH_M + 1, title: "Credit crunch: max LTV and loan sizing halved for 3 years",
  what: `For ${CRUNCH_M} months every lender's product terms are cut through the sheets themselves: each permanent, bridge, land and mezzanine sheet's advance ceiling (tables.rs PRODUCT_ROWS, the clamp every desk's own advance sits under: quote.rs stated_ltv) halved and its debt-yield floor doubled, so the value and debt-yield sizing tests write about half the loan (coverage is the desk's own loss model, not a sheet term, and is not touched); and every construction desk's advance (devdesk.rs DESKS, room.rs open_construction_desks, land/value.rs construction_quote) halved. Every loan in town is sized through these: the player's quotes, the street's refinancings and acquisition loans, the bidders' debt in a sale, facilities, construction loans and the land residual a builder pays from. Covenants on loans already written are not touched. Restored at +${CRUNCH_M} months.`,
  sources: "2008-10: CMBS issuance stopped, bank advance rates fell from 75-80% to 50-60% and coverage tests rose (Fed SLOOS); US commercial deal volume fell about 70-80% 2007-09 (RCA); distressed and forced sales rose as balloons could not refinance; prices fell more than rents (Moody's/RCA CPPI −35-40%); equity-rich buyers bought cheap.",
  inject(g, city, i, ctx, E) {
    if (i === 0) {
      const before = refAdvance(g, E);
      E.lendingShare(CRUNCH_SHARE);
      ctx.notes.push(`every loan sheet and construction desk halved for ${CRUNCH_M} months; the street's best advance on a reference building ${(100 * before).toFixed(0)}% → ${(100 * refAdvance(g, E)).toFixed(0)}% of value`);
    }
    if (i === CRUNCH_M) E.lendingShare(1);
  },
  probes: { ...probesFor(), adv: (g, city, E) => refAdvance(g, E) },
  land(c, t) {
    const r = at(t, 1, CRUNCH, "adv") / at(c, 1, CRUNCH, "adv");
    return { ok: r <= 0.6 && r >= 0.3, msg: `the street's best advance on a reference building ×${Number.isFinite(r) ? r.toFixed(2) : "—"} at +1 month (${(100 * at(t, 1, CRUNCH, "adv")).toFixed(0)}% against ${(100 * at(c, 1, CRUNCH, "adv")).toFixed(0)}%)` };
  },
  hold(c, t) {
    // in force through month 35, released at 36: by +5 years the sheets match again
    const r30 = at(t, 30, CRUNCH, "adv") / at(c, 30, CRUNCH, "adv");
    const r60 = at(t, 60, CRUNCH, "adv") / at(c, 60, CRUNCH, "adv");
    return { ok: r30 <= 0.6 && r60 >= 0.8, msg: `advance ×${Number.isFinite(r30) ? r30.toFixed(2) : "—"} at +30 months (in force), ×${Number.isFinite(r60) ? r60.toFixed(2) : "—"} at +5 years (released at +3)` };
  },
  expect: [
    { obs: `probe.${CRUNCH}.trades`, unit: "rel", win: "impact", sign: -1, lo: -0.85, hi: -0.3, tiny: 0.05, label: "deal volume (sales a month)", want: "collapses 30-85%" },
    { obs: "distress", unit: "rel", win: "impact", sign: +1, lo: 0.3, hi: 5, label: "distressed listings", want: "rise: balloons that cannot refinance" },
    { obs: "chargeOffShareNew", unit: "pp", win: "impact", sign: +1, lo: 0.05, hi: 15, tiny: 0.05, label: "lenders' charge-offs since the shock (% of the book)", want: "rise: US CRE charge-offs ran ~1-3% of loans a year in 2009-11 (FDIC QBP)" },
    { obs: `probe.${CRUNCH}.debt`, unit: "rel", win: "impact", sign: -1, lo: -0.5, hi: -0.05, label: "the street's mortgage book", want: "shrinks as loans pay down and are not rewritten" },
    { obs: "val.office", unit: "rel", win: "impact", sign: -1, lo: -0.45, hi: -0.1, label: "office values", want: "fall 10-45%, more than rents" },
    { obs: "val.multifamily", unit: "rel", win: "impact", sign: -1, lo: -0.4, hi: -0.1, label: "apartment values", want: "fall 10-40%" },
    { obs: `probe.${CRUNCH}.starts`, unit: "rel", win: "impact", sign: -1, lo: -0.9, hi: -0.2, tiny: 0.05, label: "starts, all classes", want: "fall 20-90% (construction loans halved)" },
    ...CLASSES.map((k) => ({ obs: `eff.${k}`, unit: "rel", win: "impact", sign: 0, hi: 0.05, label: `${LABEL[k]} effective rent`, want: "within ±5%: prices fall more than rents" })),
  ],
  charts: [
    { title: "sales a month, all classes", obs: `probe.${CRUNCH}.trades` },
    { title: "distressed listings", obs: "distress" },
    { title: "office values (sample)", obs: "val.office" },
  ],
};

// ------------------------------------------------------------------ 3d
const WAVE = "capital-foreign-wave";
const WAVE_LEN = 36, WAVE_SHARE = 0.10;   // the top of start_capital_wave's range: share 0.03 + 0.07
const waveFunds = (g) => (g.rivals ?? []).filter((r) => r.wave);
const wave = {
  id: WAVE, group: "capital", until: WAVE_LEN + 1, title: "Foreign capital wave, high end",
  what: `Money abroad worth ${100 * WAVE_SHARE}% of what the town's firms own, raised over ${WAVE_LEN} months by firmentry.rs tick_foreign_money as named foreign funds (one first close a month, cash, no buildings), which then bid like any other firm. They stay when the raising ends.`,
  sources: "Japan 1985-91: Japanese investors held about 5-10% of US institutional commercial property at the peak, a third of downtown Los Angeles offices (Farrell 1993); trophy assets first; prices up with rents flat (caps compressed); reversal 1991-95 with heavy losses for late buyers.",
  // THE MONEY WITHOUT THE EVENT. The swans are off (blackswans.rs BLACK_SWANS_OFF) and the month winds a wave down as
  // soon as it is set, so the injector sets it again before each of its 36 months, with what has been raised carried
  // over. The funds then buy as any founded firm does. When it ends they stay (wind_down: nobody calls them home).
  inject(g, city, i, ctx) {
    const e = g.econ;
    if (i > 0 && e.capWave) ctx.wave = { money: e.capWave.money, raised: e.capWave.raised };
    if (i >= WAVE_LEN) { if (i === WAVE_LEN) delete e.capWave; return; }
    e.capWave = { phase: "in", leftM: 36, len: 36, from: 0, to: 0, share: WAVE_SHARE, ...ctx.wave };
    if (i !== 0) return;
    const aum = (g.rivals ?? []).filter((r) => !r.failedM && !r.goneM).reduce((a, r) => a + Math.max(0, r.aum ?? 0), 0);
    ctx.notes.push(`capWave set: phase in, 36 months, share ${WAVE_SHARE} of a street book of about $${(aum / 1e6).toFixed(0)}M`);
  },
  probes: {
    ...probesFor(),
    funds: (g) => waveFunds(g).length,
    raised: (g) => (g.econ.capWave?.raised ?? waveFunds(g).reduce((a, r) => a + (r.cash ?? 0) + (r.uncalled ?? 0), 0)),
    target: (g) => g.econ.capWave?.money ?? NaN,
    owned: (g) => waveFunds(g).reduce((a, r) => a + (r.bbls?.length ?? 0), 0),
  },
  land(c, t) {
    const f1 = at(t, 1, WAVE, "funds"), c1 = at(c, 1, WAVE, "funds");
    return { ok: f1 >= 1 && c1 === 0, msg: `${f1} foreign fund(s) raised at +1 month (control ${c1}); the wave's money $${((at(t, 1, WAVE, "target") || 0) / 1e6).toFixed(0)}M` };
  },
  hold(c, t) {
    let best = 0, iBest = 0, money = NaN;
    for (let i = 1; i <= Math.min(60, t.length - 1); i++) {
      const r = at(t, i, WAVE, "raised"); if (r > best) { best = r; iBest = i; }
      const m = at(t, i, WAVE, "target"); if (Number.isFinite(m)) money = m;
    }
    const share = best / money, own = Math.max(...t.slice(1, 61).map((r) => r.probe?.[P(WAVE, "owned")] ?? 0));
    // half the money or more is a wave; how much more is held back by the ten fund names there are (TODO.md)
    return { ok: share >= 0.5 && own > 0, msg: `${(100 * share).toFixed(0)}% of the wave's $${(money / 1e6).toFixed(0)}M raised by +${iBest} months, in ${at(t, iBest, WAVE, "funds")} funds; at most ${own} deeds held by them` };
  },
  expect: [
    { obs: "val.office", unit: "rel", win: "impact", sign: +1, lo: 0.05, hi: 0.5, label: "office values", want: "rise 5-50%, trophy first" },
    { obs: `probe.${WAVE}.cap_office`, unit: "pp", win: "impact", sign: -1, lo: -1.5, hi: -0.2, label: "office cap rate", want: "compresses 20-150bp" },
    { obs: `probe.${WAVE}.cap_multifamily`, unit: "pp", win: "impact", sign: -1, lo: -1.5, hi: -0.1, label: "apartment cap rate", want: "compresses" },
    { obs: `probe.${WAVE}.trades`, unit: "rel", win: "impact", sign: +1, lo: 0.05, hi: 1.5, tiny: 0.05, label: "deal volume", want: "rises: the funds buy" },
    ...CLASSES.map((k) => ({ obs: `eff.${k}`, unit: "rel", win: "impact", sign: 0, hi: 0.05, label: `${LABEL[k]} effective rent`, want: "unchanged (within ±5%): rents moving is a miswiring" })),
    { obs: "val.office", unit: "rel", win: "late", sign: 0, hi: 0.1, label: "office values, years 8-15", want: "back to the control (±10%) once the money is spent" },
  ],
  charts: [
    { title: "office cap rate, %", obs: `probe.${WAVE}.cap_office`, scale: 100 },
    { title: "office values (sample)", obs: "val.office" },
    { title: "foreign funds' deeds", obs: `probe.${WAVE}.owned` },
  ],
};

export const SHOCKS = [ratesUp, ratesDown, ratesUpBelieved, ratesDownBelieved, ratesUp2y, ratesDown2y, ratesZero, ratesEasy, crunch, wave];
