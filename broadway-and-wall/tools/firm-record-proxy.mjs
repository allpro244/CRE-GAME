// TODAY'S FIRM RECORD, MEASURED FROM OUTSIDE (step 9.00 of the competitor
// rebuild; step 9 design §0 and §11). Read only: it never changes the game.
//
// The engine judges a firm on its race chart, eqHist (net equity each
// January), which counts LP money as performance: a capital call reads as a
// gain, a distribution as a loss (rivals.ts fiveYearReturn). Until the firm
// record lands (9.01), this rebuilds a flow-adjusted record beside the game:
//
//   each month, each living firm: equity at the start (v0) and the end (v1)
//   of the month — book at the mark less debt plus cash, the race chart's
//   own measure — and the outside equity that crossed its account (F): LP
//   raises, calls and JV partners in, distributions, wind-ups and take-over
//   prices out, founders' money (the money journal's legs with an outside
//   equity counterparty, test/journal.mjs);
//
//   the month's return by Modified Dietz, the flow at mid-month:
//   (v1 - v0 - F) / (v0 + F/2) [S: Dietz 1966; GIPS 2020, the money-weighted
//   approximation for a sub-period], floored at -1 (an LP cannot lose more
//   than it put in) [M], chain-linked into a time-weighted return [S: GIPS].
//
// Known gaps of the proxy: a merger moves a book between firms with no
// outside leg, so the survivor's jump reads as return; a month whose opening
// equity is not positive has no return and is skipped (an insolvent firm).
//
// Used by tools/competitor-proof.mjs.

/** A firm's net equity: book at the mark less debt, plus cash (rivals.ts eqOf, the race chart's measure). */
export const eqOf = (r) => (r.aum ?? 0) - r.debt + r.cash;
/** The journal's counterparties that are outside equity, not operations. */
const FLOW_CP = new Set(["x:investors", "x:partners", "x:founders"]);

/**
 * The record beside the game. `minds()` answers each living firm's kind of
 * money. Call before(g) before each month and after(g, legs) with the state
 * advanceMonth returned and the month's journal.
 */
export function recordProxy(minds) {
  const firms = new Map();
  let open = new Map();
  let lastM = 0;
  return {
    firms,
    get end() { return lastM; },
    before(g) {
      open = new Map();
      for (const r of g.rivals ?? []) if (r.failedM === undefined) open.set(r.id, eqOf(r));
    },
    after(g, legs) {
      const F = new Map(), raise = new Map();
      for (const l of legs) {
        if (l.f !== "cash" || !FLOW_CP.has(l.cp) || !l.a.startsWith("rival:")) continue;
        const id = l.a.slice(6);
        F.set(id, (F.get(id) ?? 0) + l.d);
        if (l.cat === "raise" && l.d > 0) raise.set(id, (raise.get(id) ?? 0) + l.d);
      }
      lastM = g.month;
      let kinds = null;
      for (const r of g.rivals ?? []) {
        let f = firms.get(r.id);
        if (!f) {
          if (r.failedM !== undefined) continue;
          f = { id: r.id, name: r.name, kind: (kinds ??= minds())[r.id].capital, bornM: g.month, rows: [], endM: null, why: null, eqHist: null };
          firms.set(r.id, f);
        }
        if (f.endM !== null) continue;
        const v0 = open.get(r.id);
        if (v0 !== undefined) f.rows.push({ m: g.month, v0, v1: eqOf(r), F: F.get(r.id) ?? 0, raise: raise.get(r.id) ?? 0 });
        f.eqHist = r.eqHist ?? null;
        if (r.failedM !== undefined) { f.endM = g.month; f.why = r.takenPrivateM !== undefined ? "taken private" : "failed"; }
      }
    },
  };
}

/** One month's Modified Dietz return, or null when the opening equity (with half the flow) is not positive. */
export function monthR(x) {
  const d = x.v0 + 0.5 * x.F;
  if (!(d > 0)) return null;
  const r = (x.v1 - x.v0 - x.F) / d;
  return Number.isFinite(r) ? Math.max(-1, r) : null;
}

/**
 * The firm's chain-linked return over months (m0, m1]: `link` the growth of
 * a dollar, `ann` a year, `n` months with a return, `span` months asked,
 * `flow` the gross outside flow.
 */
export function twr(f, m0, m1) {
  let link = 1, n = 0, flow = 0;
  for (const x of f.rows) {
    if (x.m <= m0 || x.m > m1) continue;
    flow += Math.abs(x.F);
    const r = monthR(x);
    if (r === null) continue;
    link *= 1 + r; n++;
  }
  return { link, n, span: m1 - m0, flow, ann: n ? Math.pow(Math.max(0, link), 12 / n) - 1 : NaN };
}

// ------------------------------------------------------------- statistics

const fin = (a) => a.filter(Number.isFinite);
export const quant = (a, p) => { const b = fin(a).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const mean = (a) => { const b = fin(a); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : NaN; };
const sd = (a) => { const b = fin(a), m = mean(b); return b.length > 1 ? Math.sqrt(b.reduce((s, x) => s + (x - m) ** 2, 0) / (b.length - 1)) : NaN; };
const iqr = (a) => quant(a, 0.75) - quant(a, 0.25);
/** Average ranks (ties share their mean rank). */
function ranks(a) {
  const s = a.map((x, i) => [x, i]).sort((x, y) => x[0] - y[0]);
  const r = new Array(a.length);
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j + 1 < s.length && s[j + 1][0] === s[i][0]) j++;
    for (let k = i; k <= j; k++) r[s[k][1]] = (i + j) / 2;
    i = j + 1;
  }
  return r;
}
/** Spearman's rank correlation over the pairs where both are finite (the 9.00 fix: a NaN row never sorts into the middle). */
export function spearman(xs, ys) {
  const p = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (p.length < 3) return { rho: NaN, n: p.length };
  const a = ranks(p.map((q) => q[0])), b = ranks(p.map((q) => q[1]));
  const ma = mean(a), mb = mean(b);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < p.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return { rho: num / Math.sqrt(da * db), n: p.length };
}
/** Ordinary least squares slope of y on x and its standard error. */
function ols(xs, ys) {
  const n = xs.length;
  if (n < 3) return { b: NaN, se: NaN, n };
  const mx = mean(xs), my = mean(ys);
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  const b = sxy / sxx, a = my - b * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i] - a - b * xs[i]) ** 2;
  return { b, se: Math.sqrt(sse / (n - 2) / sxx), n };
}
/** A small seeded generator for the placebo's shuffles (the tool's own; never the game's stream). */
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ------------------------------------------------------- the gap (9.00 §0)

/**
 * TODAY'S MEASURE AGAINST THE FLOW-ADJUSTED ONE, firm by firm: the race
 * chart's growth a year over its whole span (fiveYearReturn's basis) and the
 * chain-linked return over the same months. Firms with under two years of
 * chart, or a non-finite value, are dropped before anything is sorted or
 * ranked.
 */
export function gapRows(proxy) {
  const rows = [];
  for (const f of proxy.firms.values()) {
    const h = f.eqHist ?? [];
    if (h.length < 3) continue;
    const [y0, e0] = h[0], [yN, eN] = h[h.length - 1];
    const yrs = yN - y0;
    if (!(yrs >= 2) || !(e0 > 0) || !(eN > 0)) continue;
    const raw = Math.pow(eN / e0, 1 / yrs) - 1;
    const t = twr(f, Math.round(12 * y0), Math.round(12 * yN));
    if (!Number.isFinite(raw) || !Number.isFinite(t.ann) || t.n < 12) continue;
    rows.push({ id: f.id, name: f.name, kind: f.kind, yrs, raw, twr: t.ann, flow: t.flow, gap: raw - t.ann, alive: f.endM === null });
  }
  return rows;
}

export function gapSummary(rows) {
  const pp = (x) => Number.isFinite(x) ? (100 * x).toFixed(1) : "—";
  const line = (rs, label) => {
    const g = rs.map((r) => Math.abs(r.gap));
    const s = spearman(rs.map((r) => r.raw), rs.map((r) => r.twr));
    return `${label}: ${rs.length} firms; |chart growth - flow-adjusted| p50/p75/p90 ${pp(quant(g, 0.5))} / ${pp(quant(g, 0.75))} / ${pp(quant(g, 0.9))} pp; ${g.filter((x) => x > 0.05).length} above 5 pp; Spearman ${Number.isFinite(s.rho) ? s.rho.toFixed(2) : "—"}`;
  };
  return [line(rows, "all firms"), line(rows.filter((r) => r.flow > 0), "firms with outside flows")];
}

// ------------------------------------------------ the selection proof (§11)

/** The placebo's shuffles [K: 200 resamples put the 95th percentile within about ±1.5 points of rank; Efron & Tibshirani 1993 suggest 200+ for percentiles]. */
const PERMS = 200;

/**
 * 1. SPREAD at a checkpoint: the SD and IQR across firms of the W-year
 * return (W = 10, or the years run if fewer), against a permutation placebo
 * that shuffles firm labels among the same firms' annual returns year by
 * year (the year's market kept, any skill destroyed). Today's proxy shuffles
 * firm-years; the design's deed-level monthly shuffle waits for 9.14's
 * ledger.
 */
export function spreadAt(proxy, endM, seed = 1) {
  const W = Math.min(10, Math.floor(endM / 12));
  if (W < 1) return null;
  const years = Array.from({ length: W }, (_, i) => endM - 12 * (W - i));
  const R = [];
  for (const f of proxy.firms.values()) {
    const row = [];
    for (const m0 of years) { const t = twr(f, m0, m0 + 12); if (t.n < 12) break; row.push(t.link - 1); }
    if (row.length === W) R.push(row);
  }
  // the firms open when the window began that did not live through it: the spread below cannot see them
  const gone = [];
  for (const f of proxy.firms.values()) if (f.bornM <= years[0] && f.endM !== null && f.endM > years[0] && f.endM <= endM) { const t = twr(f, years[0], f.endM); if (t.n >= 12) gone.push(t.ann); }
  if (R.length < 4) return { W, n: R.length, gone: gone.length, goneAnn: quant(gone, 0.5) };
  const annOf = (rows) => rows.map((row) => Math.pow(row.reduce((a, r) => a * (1 + r), 1), 1 / W) - 1);
  const obs = annOf(R);
  const rnd = mulberry32(seed);
  const sds = [], iqrs = [];
  for (let p = 0; p < PERMS; p++) {
    const S = R.map((row) => row.slice());
    for (let y = 0; y < W; y++) {
      for (let i = S.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = S[i][y]; S[i][y] = S[j][y]; S[j][y] = t; }
    }
    const a = annOf(S);
    sds.push(sd(a)); iqrs.push(iqr(a));
  }
  return { W, n: R.length, gone: gone.length, goneAnn: quant(gone, 0.5), med: quant(obs, 0.5), sd: sd(obs), iqr: iqr(obs), sd95: quant(sds, 0.95), iqr95: quant(iqrs, 0.95) };
}

/** Years in a persistence block: a closed-end fund's investment period plus its hold, about five years [S~: CAPITAL rows, value-add 3-5 year holds, a 2-3 year investment period]; the fund record (9.01) replaces blocks with funds. */
const BLOCK_M = 60;

/**
 * MONEY THAT COMES WITHOUT BEING RAISED. A pension's account, an open-ended core fund, a REIT and a family are paid their
 * share of the year's savings every January whatever they returned (firmentry.rs `own_pools`), and a builder raises
 * nothing after its start (`raising`). Ranked with the firms that go to investors on their record, the accounts fill the
 * third quarter and raise every year, and the table read as if the best firms raised less than the ones below them.
 */
const PAID_ANYWAY = new Set(["pension_sma", "core_open_end", "reit_listed", "reit_nontraded", "family_office", "merchant_builder", "developer_owner"]);

/**
 * Everything but the spread, over a whole run. Persistence pairs carry the
 * town so pooled towns keep their own block means.
 */
export function selectionAt(proxy, town = "") {
  const end = proxy.end;
  const F = [...proxy.firms.values()];
  // 2. PERSISTENCE: block k+1's return on block k's, each over the block's cross-firm mean
  //    [D: removes the common market, as vintage-year effects do in Kaplan & Schoar 2005]
  const pairs = [];
  const blocks = Math.floor(end / BLOCK_M);
  const byBlock = [];
  for (let k = 0; k < blocks; k++) {
    const m = new Map();
    for (const f of F) { const t = twr(f, k * BLOCK_M, (k + 1) * BLOCK_M); if (t.n === BLOCK_M) m.set(f.id, t.ann); }
    const mu = mean([...m.values()]);
    for (const [id, v] of m) m.set(id, v - mu);
    byBlock.push(m);
  }
  for (let k = 0; k + 1 < blocks; k++) for (const [id, x] of byBlock[k]) if (byBlock[k + 1].has(id)) pairs.push({ town, x, y: byBlock[k + 1].get(id) });
  // 3. CAPITAL-WEIGHTED against EQUAL-WEIGHTED street return, year by year, compounded
  let cw = 1, ew = 1, yrs = 0;
  for (let y = 1; 12 * y <= end; y++) {
    let num = 0, den = 0; const rs = [];
    for (const f of F) {
      const t = twr(f, 12 * (y - 1), 12 * y);
      if (t.n < 12) continue;
      const first = f.rows.find((x) => x.m === 12 * (y - 1) + 1);
      rs.push(t.link - 1);
      if (first && first.v0 > 0) { num += first.v0 * (t.link - 1); den += first.v0; }
    }
    if (!rs.length || !(den > 0)) continue;
    cw *= 1 + num / den; ew *= 1 + mean(rs); yrs++;
  }
  // 4-5. Each January from year 2: the trailing return (up to five years, at least two), by quartile;
  //      a raise, and an exit, in the next twelve months
  //      The raise is asked among the firms that raise on their record, ranked against each other.
  const quart = [0, 1, 2, 3].map(() => ({ n: 0, raised: 0, ended: 0, nR: 0 }));
  for (let y = 2; 12 * y + 12 <= end; y++) {
    const at = 12 * y;
    const xs = [];
    for (const f of F) {
      if (f.bornM > at || (f.endM !== null && f.endM <= at)) continue;
      const t = twr(f, Math.max(0, at - 60), at);
      if (t.n < 24 || !Number.isFinite(t.ann)) continue;
      xs.push({ f, r: t.ann });
    }
    const byQuarter = (v, each) => { if (v.length < 4) return; const rk = ranks(v.map((x) => x.r)); v.forEach((x, i) => each(x, quart[Math.min(3, Math.floor(4 * rk[i] / v.length))])); };
    byQuarter(xs.filter((x) => !PAID_ANYWAY.has(x.f.kind)), (x, q) => {
      q.nR++;
      if (x.f.rows.some((row) => row.m > at && row.m <= at + 12 && row.raise > 0)) q.raised++;
    });
    byQuarter(xs, (x, q) => {
      q.n++;
      if (x.f.why === "failed" && x.f.endM > at && x.f.endM <= at + 12) q.ended++;
    });
  }
  // 6. SURVIVORS AGAINST EXITS, by decade of birth: the whole life's return, the terminal month included
  const cohorts = {};
  for (const f of F) {
    const t = twr(f, f.bornM - 1, f.endM ?? end);
    if (t.n < 12 || !Number.isFinite(t.ann)) continue;
    const c = (cohorts[Math.floor((f.bornM - 1) / 120)] ??= { alive: [], gone: [] });
    (f.endM === null ? c.alive : c.gone).push(t.ann);
  }
  // 7. OUT OF SAMPLE: the first half's return against the second's
  const half = Math.floor(end / 2);
  const a = [], b = [];
  for (const f of F) {
    const t1 = twr(f, 0, half), t2 = twr(f, half, end);
    if (t1.n >= 24 && t2.n >= 24) { a.push(t1.ann); b.push(t2.ann); }
  }
  return { town, end, gap: gapRows(proxy), pairs, cw: yrs ? Math.pow(cw, 1 / yrs) - 1 : NaN, ew: yrs ? Math.pow(ew, 1 / yrs) - 1 : NaN, yrs, quart, cohorts, oos: spearman(a, b) };
}

/** The pooled report, as markdown lines. */
export function selectionReport(spreads, sels, flat) {
  const pc = (x) => Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "—";
  const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
  const L = [];
  L.push(`## Selection (step 9): today's proxy record${flat ? " — MIND_FLAT on (every mind at the median founding)" : ""}`, "",
    "Read only. The record is rebuilt outside the game (tools/firm-record-proxy.mjs): monthly Modified Dietz on net equity, LP and founders' money as flows, chain-linked. Until 9.01 the engine itself still judges firms on eqHist.", "",
    "### 0. Today's measure against the flow-adjusted one (the race chart's growth a year, which fiveYearReturn reads, over each firm's chart)", "",
    ...gapSummary(sels.flatMap((s) => s.gap)).map((l) => `- ${l}`), "",
    "### 1. Spread of the W-year return across firms against a shuffled-label placebo (95th percentile of 200 shuffles)", "",
    "| town · month | W years | firms | SD | placebo SD p95 | IQR | placebo IQR p95 | spread above placebo | median | firms that closed in those years | their median to the end |", "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const s of spreads) {
    if (!s.r || !Number.isFinite(s.r.sd)) { L.push(`| ${s.town} · ${s.m} | ${s.r?.W ?? "—"} | ${s.r?.n ?? 0} | — | — | — | — | too few firms | — | ${s.r?.gone ?? 0} | — |`); continue; }
    const r = s.r;
    L.push(`| ${s.town} · ${s.m} | ${r.W} | ${r.n} | ${pc(r.sd)} | ${pc(r.sd95)} | ${pc(r.iqr)} | ${pc(r.iqr95)} | ${r.sd > r.sd95 && r.iqr > r.iqr95 ? "yes" : r.sd > r.sd95 || r.iqr > r.iqr95 ? "one of two" : "no"} | ${pc(r.med)} | ${r.gone} | ${pc(r.goneAnn)} |`);
  }
  const pairs = sels.flatMap((s) => s.pairs);
  const p = ols(pairs.map((q) => q.x), pairs.map((q) => q.y));
  L.push("", `### 2. Persistence: the next ${BLOCK_M / 12}-year block's return (over the block's mean) on this block's`, "",
    `${p.n} firm pairs: slope ${f2(p.b)}, SE ${f2(p.se)}${Number.isFinite(p.b) ? `, ${p.b > 2 * p.se ? "above zero at 2 SE" : "not above zero at 2 SE"}` : ""}.`);
  L.push("", "### 3. Capital-weighted against equal-weighted street return, a year", "", "| town | years | capital-weighted | equal-weighted | capital-weighted above |", "|---|---|---|---|---|");
  for (const s of sels) L.push(`| ${s.town} | ${s.yrs} | ${pc(s.cw)} | ${pc(s.ew)} | ${Number.isFinite(s.cw - s.ew) ? (s.cw > s.ew ? "yes" : "no") : "—"} |`);
  const Q = [0, 1, 2, 3].map((i) => sels.reduce((o, s) => ({ n: o.n + s.quart[i].n, nR: o.nR + s.quart[i].nR, raised: o.raised + s.quart[i].raised, ended: o.ended + s.quart[i].ended }), { n: 0, nR: 0, raised: 0, ended: 0 }));
  L.push("", "### 4-5. By trailing return quartile each January (up to 5 years, at least 2): a raise, and an end, within 12 months", "",
    "| quartile | firm-years | P(failure or wind-up) | of them, firms that raise on their record | P(raise) |", "|---|---|---|---|---|");
  Q.forEach((q, i) => L.push(`| ${["bottom", "second", "third", "top"][i]} | ${q.n} | ${q.n ? pc(q.ended / q.n) : "—"} | ${q.nR} | ${q.nR ? pc(q.raised / q.nR) : "—"} |`));
  const pr = Q.map((q) => q.nR ? q.raised / q.nR : NaN), hz = Q.map((q) => q.n ? q.ended / q.n : NaN);
  L.push("", `P(raise) monotone: ${pr.every((x, i) => i === 0 || x >= pr[i - 1]) ? "yes" : "no"}; top above bottom: ${pr[3] > pr[0] ? "yes" : "no"}. Hazard bottom / top: ${Number.isFinite(hz[0] / hz[3]) ? f2(hz[0] / hz[3]) : hz[0] > 0 ? "∞ (top: none)" : "—"}.`);
  const C = {};
  for (const s of sels) for (const [d, c] of Object.entries(s.cohorts)) { const o = (C[d] ??= { alive: [], gone: [] }); o.alive.push(...c.alive); o.gone.push(...c.gone); }
  L.push("", "### 6. Survivors against exits, by decade of birth: the whole life's return a year, the terminal month included (median)", "",
    "| decade born | survivors | their return | exits | their return to exit | survivors above |", "|---|---|---|---|---|---|");
  for (const [d, c] of Object.entries(C).sort((a, b) => +a[0] - +b[0])) {
    const sa = quant(c.alive, 0.5), sg = quant(c.gone, 0.5);
    L.push(`| ${d} | ${c.alive.length} | ${pc(sa)} | ${c.gone.length} | ${pc(sg)} | ${Number.isFinite(sa) && Number.isFinite(sg) ? (sa > sg ? "yes" : "no") : "—"} |`);
  }
  L.push("", "### 7. Out of sample: rank correlation of the first half's return with the second's (firms with 2+ years in each)", "",
    "| town | firms | Spearman |", "|---|---|---|");
  for (const s of sels) L.push(`| ${s.town} | ${s.oos.n} | ${f2(s.oos.rho)} |`);
  L.push("", "Items 8-10 (the MIND_FLAT comparison, learning, the safety-net close and the LP identity): run once with MIND_FLAT=1 and compare item 1 and 2; learning from 9.04; the identity from 9.01.", "");
  return L;
}

/**
 * THE ITEMS' NUMBERS, for the century sign-off (tools/selection-signoff.mjs,
 * step 9.18): the same quantities the report prints, pooled. Pure.
 */
export function selectionVerdict(spreads, sels) {
  const last = new Map();
  for (const s of spreads) if (s.r && Number.isFinite(s.r.sd)) last.set(s.town, s);
  const spread = [...last.values()].map((s) => ({ town: s.town, m: s.m, sd: s.r.sd, sd95: s.r.sd95, iqr: s.r.iqr, iqr95: s.r.iqr95 }));
  const pairs = sels.flatMap((s) => s.pairs);
  const p = ols(pairs.map((q) => q.x), pairs.map((q) => q.y));
  const Q = [0, 1, 2, 3].map((i) => sels.reduce((o, s) => ({ n: o.n + s.quart[i].n, nR: o.nR + s.quart[i].nR, raised: o.raised + s.quart[i].raised, ended: o.ended + s.quart[i].ended }), { n: 0, nR: 0, raised: 0, ended: 0 }));
  const C = {};
  for (const s of sels) for (const [d, c] of Object.entries(s.cohorts)) { const o = (C[d] ??= { alive: [], gone: [] }); o.alive.push(...c.alive); o.gone.push(...c.gone); }
  return {
    spread,
    persistence: { n: p.n, b: p.b, se: p.se },
    weights: sels.map((s) => ({ town: s.town, cw: s.cw, ew: s.ew })),
    quartiles: Q.map((q) => ({ n: q.n, raise: q.nR ? q.raised / q.nR : null, end: q.n ? q.ended / q.n : null })),
    cohorts: Object.entries(C).map(([d, c]) => ({ d: +d, alive: quant(c.alive, 0.5), gone: quant(c.gone, 0.5), nA: c.alive.length, nG: c.gone.length })),
    oos: sels.map((s) => ({ town: s.town, n: s.oos.n, rho: s.oos.rho })),
  };
}
