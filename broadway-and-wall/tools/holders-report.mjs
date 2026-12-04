// THE HOLDERS' REPORT (the competitor rebuild, step 8 PR 8.00; read only).
//
// Step 8 replaces the private holders' exit dice with rules the holders follow
// (lives, minds, floors and dated needs). Every PR of it is measured on the
// same table, so this tool reads it, per town and per game year:
//
//   tape       listings and sales by seller and reason, the expired-unsold
//              share, relists within 24 months of the deed's last trade,
//              zero-bid rooms, firm buys and firm sales, building listings
//              per month (G2) and per thousand built deeds (G1);
//   holding    years held at sale, by seller kind (holderBasis: the record's
//              last trade, or the holder's arrival / the year built);
//   exits      today's exit dice (holderExit) against Σq, the hazard the
//              register carries that month (owners.ts tickHolders' rate,
//              summed over the eligible names: the expectation the uniform
//              pick estimates);
//   lives      deaths against Σq, estate durations, buyouts and windups:
//              read from s.holderLife once 8.03+ writes it (blank before);
//   maturity   every street loan whose balloon fell due: refinanced (and
//              cash-outs among them: a new note larger than the old balance),
//              extended, paid off, sold, defaulted;
//   tell       precision of the "likely to sell" line: the share of holders
//              flagged (holdersLikelyToSell) that list a deed within 12
//              months, and the share of book holders' listings that were
//              flagged in the 12 months before;
//   perf       ms a month, and with PERF=1 the time inside each holder-side
//              engine function (a CPU profile of the month, inclusive time by
//              function name; the tool's own reads are not counted);
//   memo       MEMO_CHECK=1: a sample of held deeds' floors F (holderFloor),
//              computed fresh each month beside F memoized at the quarter's
//              first month; the relative error and how many list/keep
//              decisions (value ≥ F) the memo would flip. A per-deed-per-
//              quarter memo of F is safe only if the flips are 0.
//
// Read only: it advances the towns with the engine as it is and reads.
//
//   node tools/holders-report.mjs                    run (RUNS=0 SIZE=town MONTHS=36)
//   node tools/holders-report.mjs report a.json b.json [--base x.json y.json]
//
// Each run writes tools/out/holders/<TAG>-<size>-<run>.json (TAG=base by
// default) and prints its tables. `report` reprints saved runs, and with
// --base checks the gates against the base runs of the same towns (G1: per-
// town listings and sales per stock neither halve nor double; G2: no town has
// 3+ consecutive months with zero building listings after year 1, and the
// opening tape is not below the base's).
//
// SHORT PROBE (one 36-month town, about 2-4 minutes; always under a timeout):
//   pnpm -s engine && timeout 300 node tools/holders-report.mjs
// THE FIVE 50-YEAR TOWNS (rent-collapse.mjs's: CITY_SEEDS=1, runs 0-4, market
// seed (run+1)·7919), one process each, then the gates against a base:
//   for i in 0 1 2 3 4; do TAG=pr RUNS=$i SIZE=city MONTHS=600 node tools/holders-report.mjs & done; wait
//   node tools/holders-report.mjs report tools/out/holders/pr-city-*.json --base tools/out/holders/base-city-*.json
//
// Env: RUNS (comma list) SIZE MONTHS TAG ENGINE (another bundle) PERF=1
//      PERF_FNS (extra function names) MEMO_CHECK=1 SAMPLE (one held deed in
//      SAMPLE for the memo check, default 20) TELL_EVERY (months, default 3).
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTDIR = join(ROOT, "tools", "out", "holders");
const argv = process.argv.slice(2);

const q = (a, p) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "—");
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "—");
const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(0) + "%" : "—");
const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const sumv = (o) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- run

async function runTown(E, loadCity, ri, size, months) {
  process.env.CITY_SEEDS = "1";
  process.env.BW_SIZE = size;
  const c = loadCity(ri, E.normalizeParcels);
  const P = c.parcels;
  let g = E.firstListings(E.newGame((ri + 1) * 7919, P), P, c.bbls);
  const PERF = process.env.PERF === "1", MEMO = process.env.MEMO_CHECK === "1";
  const SAMPLE = Number(process.env.SAMPLE ?? 20), TELL_EVERY = Number(process.env.TELL_EVERY ?? 3);
  const built = (st) => c.bbls.filter((b) => { const r = E.resolveRec(P, st, b); return r && r.class !== "land" && r.bldgArea > 0; });
  const isBuilt = (st, b) => { const r = E.resolveRec(P, st, b); return !!r && r.class !== "land" && r.bldgArea > 0; };
  const sellerOf = (st, b) => {
    if (!isBuilt(st, b)) return "land";
    if (E.ownerOf(st, b)) return "firm";
    if (st.holdings?.[b]) return "player";
    return E.holderOf(st, P, b)?.kind ?? "unknown";
  };
  const HOLDER_KINDS = new Set(["estate", "institution", "partnership", "developer", "local", "lender"]);
  const reasonOf = (li, seller) => li.reason ?? (li.distress ? "distress" : HOLDER_KINDS.has(seller) ? "review" : "—");
  const keyOf = (li) => `${li.bbl}:${li.listedM}`;

  const out = { size, ri, citySeed: c.seed, lots: c.bbls.length, months, opening: 0, openingBuilt: 0, years: [], monthly: [], perf: null, memo: null };
  out.opening = (g.listings ?? []).length;
  out.openingBuilt = (g.listings ?? []).filter((l) => isBuilt(g, l.bbl)).length;

  const newYear = (y, st) => ({
    y, stock: built(st).length, list: {}, sold: {}, expired: {}, relist24: 0, relistN: 0, revealed: 0, overpaid: 0, zeroBid: 0, firmBuys: 0, firmSells: 0,
    hold: {}, exits: {}, sigmaQ: 0, deaths: 0, deathQ: 0, estateDur: [], buyouts: 0, windups: 0,
    maturity: {}, cashouts: 0, tellFlags: 0, tellHits: 0, bookListings: 0, bookFlagged: 0, ms: 0, n: 0,
  });
  let Y = newYear(0, g); out.years.push(Y);
  let prev = new Map((g.listings ?? []).map((l) => [keyOf(l), { seller: sellerOf(g, l.bbl), reason: reasonOf(l, sellerOf(g, l.bbl)), bbl: l.bbl, holder: E.holderOf(g, P, l.bbl)?.id }]));
  const seenLoans = new Set();
  const flags = [];          // { id, m, y }: a holder on the tell
  const holderLists = [];    // { id, m, y, book }: a holder's new listing
  const lifeSeen = new Set();

  // the profile: inclusive time by function name, under the month's own frame
  const FNS = ["tickHolders", "listHolderExit", "refreshListings", "tickStreetLoans", "readHolders", "payMonth", "rollBalloon",
    "tickListingAbsorption", "bidRound", "holderFloor", "holderOf", "register", "holdingsOf", "holderSheet", "holdersLikelyToSell",
    "tickOffMarketCalls", "landSales", "distressList", "ensureHolderLives", "situationOf", "holderPlanValues",
    ...(process.env.PERF_FNS ?? "").split(",").filter(Boolean)];
  const MONTH_FNS = new Set(["advanceMonth", "advanceQuarter"]);
  const base = (n) => n.replace(/\d+$/, "");
  let session = null;
  const prof = {};
  if (PERF) {
    const { Session } = await import("node:inspector/promises");
    session = new Session(); session.connect();
    await session.post("Profiler.enable");
    await session.post("Profiler.setSamplingInterval", { interval: 500 });
  }
  const foldProfile = (p) => {
    const byId = new Map(p.nodes.map((n) => [n.id, n]));
    const self = new Map();
    for (let i = 0; i < p.samples.length; i++) self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + (p.timeDeltas[i + 1] ?? 0) / 1000);
    const stack = [[p.nodes[0].id, []]];
    while (stack.length) {
      const [id, act] = stack.pop();
      const n = byId.get(id);
      const nm = base(n.callFrame.functionName || "");
      let a = act;
      if ((MONTH_FNS.has(nm) || FNS.includes(nm)) && !act.includes(nm)) a = [...act, nm];
      const t = self.get(id) ?? 0;
      if (t && a.some((x) => MONTH_FNS.has(x))) for (const x of a) inc(prof, x, t);
      for (const ch of n.children ?? []) stack.push([ch, a]);
    }
  };

  // the memo check: F fresh each month beside F struck at the quarter's first month
  const memo = { n: 0, rel: [], flips: 0, ms: 0, struck: new Map() };
  const memoSample = MEMO ? built(g).filter((_, i) => i % SAMPLE === 0) : [];

  for (let m = 0; m < months; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    const y = Math.floor(g.month / 12);
    if (y !== Y.y) { Y = newYear(y, g); out.years.push(Y); }
    // before the month: the loans that fall due, the zero-bid count, the hazard, the tell
    const loans = new Map(Object.entries(g.streetLoans ?? {}).map(([b, l]) => [b, { originM: l.originM, maturityM: l.maturityM, balance: l.balance, extensions: l.extensions ?? 0 }]));
    const noBid0 = Object.values(g.econ.capRead ?? {}).reduce((a, r) => a + (r?.noBid ?? 0), 0);
    const exited0 = new Set(Object.keys(g.holderExit ?? {}));
    const reg = E.register(g, P).filter((h) => h.tier !== "small" && g.holderExit?.[h.id] === undefined);
    for (const h of reg) Y.sigmaQ += E.exitHazardYr(h.kind) / 12 * (h.tier === "major" ? 0.7 : 1) * (0.5 + E.holderSheet(g, h).readiness / 100);
    if (m % TELL_EVERY === 0) for (const { h } of E.holdersLikelyToSell(g, P)) { flags.push({ id: h.id, m: g.month, y }); Y.tellFlags++; }
    const m0 = g.month;

    if (session) await session.post("Profiler.start");
    const t0 = performance.now();
    g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
    const dt = performance.now() - t0;
    if (session) { const { profile } = await session.post("Profiler.stop"); foldProfile(profile); }
    Y.ms += dt; Y.n++;

    // the tape: what came on, what went off and how
    const now = new Map((g.listings ?? []).map((l) => [keyOf(l), l]));
    let builtListings = 0;
    for (const [k, li] of now) {
      if (isBuilt(g, li.bbl)) builtListings++;
      if (prev.has(k)) continue;
      const seller = sellerOf(g, li.bbl), reason = reasonOf(li, seller);
      const h = HOLDER_KINDS.has(seller) ? E.holderOf(g, P, li.bbl) : null;
      inc(Y.list, `${seller} · ${reason}`);
      const lt = g.lastTradeM?.[li.bbl];
      if (lt !== undefined && lt < li.listedM) { Y.relistN++; if (li.listedM - lt <= 24) Y.relist24++; }
      let held;
      if (h && isBuilt(g, li.bbl)) {
        held = E.holderBasis(g, E.resolveRec(P, g, li.bbl), li.bbl, h, 0).yearsHeld;
        if (h.tier !== "small") holderLists.push({ id: h.id, m: g.month, y });
      }
      prev.set(k, { seller, reason, bbl: li.bbl, holder: h?.id, held });
    }
    for (const [k, meta] of prev) {
      if (now.has(k)) continue;
      prev.delete(k);
      const key = `${meta.seller} · ${meta.reason}`;
      const lt = g.lastTradeM?.[meta.bbl];
      if (lt !== undefined && lt >= m0) {
        inc(Y.sold, key);
        if (E.ownerOf(g, meta.bbl)) Y.firmBuys++;
        if (meta.seller === "firm") Y.firmSells++;
        if (meta.held !== undefined) (Y.hold[meta.seller] ??= []).push(meta.held);
      } else inc(Y.expired, key);
    }
    // revealed premiums (8.04): purchases the register read this month, and how many overpaid
    for (const r of Object.values(g.holderPrem ?? {})) if (r.m === g.month) { Y.revealed++; if (r.overpaid) Y.overpaid++; }
    // zero-bid rooms: the month's increments of capRead.noBid (which decays 0.92 a month)
    const noBid1 = Object.values(g.econ.capRead ?? {}).reduce((a, r) => a + (r?.noBid ?? 0), 0);
    Y.zeroBid += Math.max(0, Math.round(noBid1 - noBid0 * 0.92));
    // the exit dice
    for (const id of Object.keys(g.holderExit ?? {})) if (!exited0.has(id)) {
      const h = E.register(g, P).find((x) => x.id === id);
      inc(Y.exits, h?.kind ?? "?");
    }
    // lives (8.03+): deaths, estates, buyouts, windups — whatever s.holderLife carries
    for (const [id, L] of Object.entries(g.holderLife ?? {})) {
      const est = L?.estate;
      if (est?.diedM !== undefined && est.diedM >= m0 && !lifeSeen.has(`d:${id}:${est.diedM}`)) { lifeSeen.add(`d:${id}:${est.diedM}`); Y.deaths++; }
      if (est?.settledM !== undefined && !lifeSeen.has(`s:${id}:${est.diedM}`)) { lifeSeen.add(`s:${id}:${est.diedM}`); Y.estateDur.push(est.settledM - est.diedM); }
      for (const b of L?.buyouts ?? []) { const kk = `b:${id}:${b.m ?? JSON.stringify(b)}`; if (!lifeSeen.has(kk)) { lifeSeen.add(kk); Y.buyouts++; } }
      if (L?.dissolvedM !== undefined && !lifeSeen.has(`w:${id}`)) { lifeSeen.add(`w:${id}`); Y.windups++; }
    }
    if (typeof E.holderDeathQ === "function") for (const h of E.register(g, P)) Y.deathQ += E.holderDeathQ(g, h) ?? 0;
    // maturity outcomes: every loan whose balloon fell due this month
    for (const [b, l0] of loans) {
      if (l0.maturityM > g.month) continue;
      const kk = `${b}:${l0.originM}:${l0.maturityM}`;
      if (seenLoans.has(kk)) continue;
      seenLoans.add(kk);
      const l1 = g.streetLoans?.[b];
      const lt = g.lastTradeM?.[b];
      let o;
      if (g.workouts?.[b] || l1?.status === "default" || l1?.balloonM !== undefined) o = "default";
      else if (!l1) o = lt !== undefined && lt >= m0 ? "sold" : "paid off";
      else if (l1.originM !== l0.originM) { o = "refinanced"; if (l1.balance > l0.balance * 1.01) Y.cashouts++; }
      else if (l1.maturityM > l0.maturityM || (l1.extensions ?? 0) > l0.extensions) o = "extended";
      else { seenLoans.delete(kk); continue; }   // not yet resolved: read it again next month
      inc(Y.maturity, o);
    }
    out.monthly.push({ m: g.month, built: builtListings });
    // the memo check
    if (MEMO) {
      const qStart = g.month % 3 === 0;
      for (const b of memoSample) {
        const rec = E.resolveRec(P, g, b);
        if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
        const h = E.holderOf(g, P, b);
        if (!h || h.kind === "lender" || E.ownerOf(g, b) || g.holdings?.[b]) { memo.struck.delete(b); continue; }
        const hv = E.holderView(g, rec, b);
        if (!hv) continue;
        const t = performance.now();
        const f = E.holderFloor(g, P, h, rec, b, hv.view, hv.value, h.kind === "estate" ? E.holdingsOf(g, P, h.id) : undefined);
        memo.ms += performance.now() - t;
        if (!f || !Number.isFinite(f.F)) continue;
        const s = memo.struck.get(b);
        if (qStart || !s || s.h !== h.id) { memo.struck.set(b, { F: f.F, h: h.id }); continue; }
        memo.n++;
        memo.rel.push(Math.abs(f.F - s.F) / Math.max(1, f.F));
        if ((hv.value >= f.F) !== (hv.value >= s.F)) memo.flips++;
      }
    }
  }
  if (session) { await session.post("Profiler.disable"); session.disconnect(); }

  // the tell: a flag is a hit when the holder lists within 12 months after it
  for (const fl of flags) if (holderLists.some((x) => x.id === fl.id && x.m > fl.m && x.m <= fl.m + 12)) out.years.find((v) => v.y === fl.y).tellHits++;
  for (const x of holderLists) {
    const yr = out.years.find((v) => v.y === x.y);
    yr.bookListings++;
    if (flags.some((fl) => fl.id === x.id && fl.m < x.m && fl.m >= x.m - 12)) yr.bookFlagged++;
  }
  const monthsRun = out.years.reduce((a, v) => a + v.n, 0);
  if (PERF) out.perf = Object.fromEntries(Object.entries(prof).map(([k, v]) => [k, +(v / Math.max(1, monthsRun)).toFixed(2)]));
  if (MEMO) out.memo = { n: memo.n, p50: q(memo.rel, 0.5), p90: q(memo.rel, 0.9), max: memo.rel.length ? Math.max(...memo.rel) : NaN, flips: memo.flips, msPerF: memo.ms / Math.max(1, memo.n) };
  return out;
}

// ---------------------------------------------------------------- tables

function townTables(t) {
  const L = [];
  L.push(`## ${t.size} #${t.ri} (city seed ${t.citySeed}, ${t.lots} lots, ${t.months} months)`, "");
  L.push(`Opening tape: ${t.opening} listings, ${t.openingBuilt} of them buildings.`, "");
  L.push(`| year | built deeds | listings | per 1000 deeds | sales | per 1000 deeds | expired share | relists ≤24m | premiums revealed (overpaid) | zero-bid rooms ≈ | firm buys | firm sales | ms/month |`);
  L.push(`|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const v of t.years) {
    const nl = sumv(v.list), ns = sumv(v.sold), ne = sumv(v.expired), yrs = v.n / 12 || 1;
    L.push(`| ${v.y + 1} | ${v.stock} | ${nl} | ${f1(1000 * nl / Math.max(1, v.stock) / yrs)} | ${ns} | ${f1(1000 * ns / Math.max(1, v.stock) / yrs)} | ${pct(ne / Math.max(1, ns + ne))} | ${v.relist24}/${v.relistN} | ${v.revealed} (${v.overpaid}) | ${v.zeroBid} | ${v.firmBuys} | ${v.firmSells} | ${(v.ms / Math.max(1, v.n)).toFixed(0)} |`);
  }
  const keys = [...new Set(t.years.flatMap((v) => [...Object.keys(v.list), ...Object.keys(v.sold), ...Object.keys(v.expired)]))].sort();
  L.push("", `Listed / sold / expired by seller · reason, per year:`, "");
  L.push(`| seller · reason | ${t.years.map((v) => `y${v.y + 1}`).join(" | ")} |`, `|---|${t.years.map(() => "---").join("|")}|`);
  for (const k of keys) L.push(`| ${k} | ${t.years.map((v) => `${v.list[k] ?? 0}/${v.sold[k] ?? 0}/${v.expired[k] ?? 0}`).join(" | ")} |`);
  const kinds = [...new Set(t.years.flatMap((v) => Object.keys(v.hold)))].sort();
  if (kinds.length) {
    L.push("", `Years held at sale, p50 (n), by seller:`, "");
    L.push(`| seller | ${t.years.map((v) => `y${v.y + 1}`).join(" | ")} |`, `|---|${t.years.map(() => "---").join("|")}|`);
    for (const k of kinds) L.push(`| ${k} | ${t.years.map((v) => (v.hold[k]?.length ? `${f1(q(v.hold[k], 0.5))} (${v.hold[k].length})` : "—")).join(" | ")} |`);
  }
  L.push("", `Exits, lives, maturities and the tell, per year:`, "");
  L.push(`| year | exits (dice) | exit Σq | deaths | death Σq | estate months p50 (n) | buyouts | windups | maturities | cash-outs | tell precision | tell recall |`);
  L.push(`|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const v of t.years) {
    const ex = sumv(v.exits);
    const exs = Object.entries(v.exits).map(([k, n]) => `${k} ${n}`).join(", ");
    const mat = Object.entries(v.maturity).map(([k, n]) => `${k} ${n}`).join(", ") || "—";
    L.push(`| ${v.y + 1} | ${ex}${exs ? ` (${exs})` : ""} | ${f1(v.sigmaQ)} | ${v.deaths} | ${v.deathQ ? f1(v.deathQ) : "—"} | ${v.estateDur.length ? `${f1(q(v.estateDur, 0.5))} (${v.estateDur.length})` : "—"} | ${v.buyouts} | ${v.windups} | ${mat} | ${v.cashouts} | ${v.tellFlags ? `${pct(v.tellHits / v.tellFlags)} of ${v.tellFlags}` : "—"} | ${v.bookListings ? `${pct(v.bookFlagged / v.bookListings)} of ${v.bookListings}` : "—"} |`);
  }
  if (t.perf) {
    L.push("", `Time inside each engine function, ms a month (inclusive, under the month's frame):`, "");
    L.push(`| function | ms/month |`, `|---|---|`);
    for (const [k, v] of Object.entries(t.perf).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${v} |`);
  }
  if (t.memo) {
    L.push("", `MEMO_CHECK: ${t.memo.n} monthly floors beside the quarter's; |ΔF|/F p50 ${f2(t.memo.p50 * 100)}%, p90 ${f2(t.memo.p90 * 100)}%, max ${f2(t.memo.max * 100)}%; decisions flipped ${t.memo.flips}; ${f2(t.memo.msPerF)} ms a floor. ${t.memo.flips ? "A quarterly memo of F would change decisions: do not memoize." : "A quarterly memo of F changes no decision on this sample."}`);
  }
  L.push("");
  return L.join("\n");
}

// G1/G2 against the base runs of the same towns
function gates(runs, bases) {
  const L = ["## Gates against the base", ""];
  let fail = 0;
  const rate = (t, f) => {
    const ys = t.years.filter((v) => v.y >= 1 && v.n);
    const n = ys.reduce((a, v) => a + f(v), 0), st = ys.reduce((a, v) => a + v.stock * v.n / 12, 0);
    return st ? n / st : NaN;
  };
  L.push(`| town | listings/stock·yr PR / base | sales/stock·yr PR / base | G1 | longest run of months with no building listing after year 1 | G2 | opening tape PR / base |`);
  L.push(`|---|---|---|---|---|---|---|`);
  for (const t of runs) {
    const b = bases.find((x) => x.size === t.size && x.ri === t.ri);
    let run = 0, worst = 0;
    for (const r of t.monthly) { if (r.m < 12) continue; run = r.built ? 0 : run + 1; worst = Math.max(worst, run); }
    const g2 = worst < 3 && (!b || t.openingBuilt >= b.openingBuilt);
    if (!b) { L.push(`| ${t.size} #${t.ri} | — | — | no base | ${worst} | ${g2 ? "pass" : "FAIL"} | — |`); if (!g2) fail++; continue; }
    const rl = rate(t, (v) => sumv(v.list)) / rate(b, (v) => sumv(v.list));
    const rs = rate(t, (v) => sumv(v.sold)) / rate(b, (v) => sumv(v.sold));
    const g1 = [rl, rs].every((x) => Number.isFinite(x) && x > 0.5 && x < 2);
    if (!g1) fail++;
    if (!g2) fail++;
    L.push(`| ${t.size} #${t.ri} | ${f2(rl)} | ${f2(rs)} | ${g1 ? "pass" : "FAIL"} | ${worst} | ${g2 ? "pass" : "FAIL"} | ${t.openingBuilt} / ${b.openingBuilt} |`);
  }
  L.push("", fail ? `${fail} gate failure(s). G1's band exception (a fall into the sourced 2-8%/yr sales turnover, with G2 holding) is for the PR to argue.` : `All gates pass.`, "");
  return { text: L.join("\n"), fail };
}

// ---------------------------------------------------------------- main

if (argv[0] === "report") {
  const bi = argv.indexOf("--base");
  const files = bi >= 0 ? argv.slice(1, bi) : argv.slice(1);
  const baseFiles = bi >= 0 ? argv.slice(bi + 1) : [];
  const runs = files.map((f) => JSON.parse(readFileSync(f, "utf8")));
  const bases = baseFiles.map((f) => JSON.parse(readFileSync(f, "utf8")));
  console.log(`# The holders' report`, "\n");
  for (const t of runs) console.log(townTables(t));
  if (bases.length) { const g = gates(runs, bases); console.log(g.text); if (g.fail) process.exitCode = 1; }
} else {
  const E = await import(process.env.ENGINE ? (process.env.ENGINE.startsWith("/") ? process.env.ENGINE : join(process.cwd(), process.env.ENGINE)) : join(ROOT, "test", ".engine.mjs"));
  const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
  const RUNS = (process.env.RUNS ?? "0").split(",").map(Number);
  const SIZE = process.env.SIZE ?? "town", MONTHS = Number(process.env.MONTHS ?? 36), TAG = process.env.TAG ?? "base";
  mkdirSync(OUTDIR, { recursive: true });
  console.log(`# The holders' report`, "\n");
  for (const ri of RUNS) {
    const t0 = Date.now();
    const t = await runTown(E, loadCity, ri, SIZE, MONTHS);
    const file = join(OUTDIR, `${TAG}-${SIZE}-${ri}.json`);
    writeFileSync(file, JSON.stringify(t));
    console.log(townTables(t));
    console.error(`${SIZE} #${ri}: ${MONTHS} months in ${((Date.now() - t0) / 1000).toFixed(0)} s → ${basename(file)}`);
  }
}
