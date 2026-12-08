// HOW FAR A DEVELOPER'S MARKET STUDY MISSES. For every scheme the town starts,
// what the pro forma underwrote at the start against what the market gave the
// building once it stood: the source of the build studio's projection range
// (proforma.ts projectionRange). Read only: it runs the game and looks.
//
//   pnpm engine && node tools/projection-error.mjs                 3 seeds in parallel, then the report
//   node tools/projection-error.mjs --seed 11 --out <dir>          one seed (child)
//   node tools/projection-error.mjs --report <dir>                 the report from saved runs
//
// THE CITY AND THE SEEDS ARE THE SHOCK SUITE'S (tools/shocks.mjs): the
// generated town "somewhere", seeds 11, 22 and 33, a ten-year opening
// (SETTLE_M), then 180 months of starts read. A start's reads run on until
// twelve months after its delivery (to month SETTLE_M + 180 + TAIL_M).
//
// WHAT IS COMPARED, per start (lead class u = the class with most feet):
//   rent     the underwritten effective-rent index, effRentIdx[u] times the
//            market's belief rentExp/rentIdx exactly as underwritingEcon
//            applies it, against effRentIdx[u] twelve months after delivery.
//            A building's market rent is that index times its own parcel
//            terms (value.ts marketRentPsfYr), so the ratio is the miss on
//            the building's rent less any drift in its location's terms.
//   occ      the occupancy underwritten at stabilisation, 1 - forwardVacancy
//            (to its own delivery date, its own feet in it, the pro forma's
//            read before the tier adjustment), against 1 - the class's
//            vacancy twelve months after delivery.
//   leaseUp  the lease-up clock underwritten (leaseUpMonthsOf at that
//            vacancy, nothing pre-let), against the building's own clock:
//            the months from delivery until its street roll holds 1 - 1/e of
//            the stabilised occupancy (the clock is the e-folding time of the
//            empty feet, proforma.ts "ONE SHAPE FOR ONE LEASE-UP"). Commercial
//            buildings only (flats keep no street roll); a building not there
//            by the end of the run counts at the months it had (censored, and
//            counted in the report).
//   cap      the exit cap underwritten (the market cap, econ.capRate[u])
//            against the cap twelve months after delivery.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const SETTLE_M = Number(process.env.SETTLE_M ?? 120), READ_M = Number(process.env.READ_M ?? 180), TAIL_M = Number(process.env.TAIL_M ?? 72);
const CLASSES = ["office", "retail", "industrial", "multifamily"];
const COMM = new Set(["office", "retail", "industrial"]);
const PATH_M = 40;

async function child(seed, out) {
  const E = await import(pathToFileURL(join(APP, "test", ".engine.mjs")).href);
  const { makeCity } = await import(pathToFileURL(join(APP, "src", "citygen", "index.mjs")).href);
  const city = makeCity("somewhere", 1);
  E.normalizeParcels(city.parcels);
  const bbls = Object.keys(city.parcels);
  let g = E.firstListings(E.newGame(seed, city.parcels), city.parcels, bbls);
  const seen = new Set(), open = new Map(), rows = [];
  const lead = (sfBy) => CLASSES.reduce((a, k) => ((sfBy[k] ?? 0) > (sfBy[a] ?? 0) ? k : a), "office");
  const END = SETTLE_M + READ_M + TAIL_M;
  for (let m = 1; m <= END; m++) {
    g = E.advanceMonth(g, city.parcels, bbls, city.adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    const e = g.econ;
    // new starts this month
    for (const p of e.deliveryQueue ?? []) {
      if (seen.has(p.id) || p.awaiting || p.status !== "active" || p.startM > g.month) continue;
      seen.add(p.id);
      if (g.month <= SETTLE_M || g.month > SETTLE_M + READ_M || !p.bbl) continue;
      const u = lead(p.sfByUse);
      const ownSf = p.sfByUse[u] ?? 0;
      const ahead = Math.max(1, p.deliverM - g.month);
      const belief = e.rentExp?.[u] && e.rentIdx?.[u] ? Math.min(1.75, Math.max(0.55, e.rentExp[u] / e.rentIdx[u])) : 1;
      const eff = e.effRentIdx?.[u] ?? e.rentIdx?.[u];
      const vac = E.forwardVacancy(e, u, ownSf, ahead, undefined, p.bbl);
      const stab = E.stabilisedVacancy(e, u, vac);
      open.set(p.id, {
        seed, id: p.id, bbl: p.bbl, source: p.source, u, sf: ownSf, startM: g.month, planDeliverM: p.deliverM,
        uw: { rent: eff * belief, occ: 1 - stab, leaseUp: E.leaseUpMonthsOf(e, u, ownSf, 0, vac), cap: e.capRate?.[u] },
        deliverM: null, path: [],
      });
    }
    // open starts: delivery, the roll month by month, the reads at +12
    const inQ = new Set((e.deliveryQueue ?? []).map((p) => p.id));
    for (const [id, r] of open) {
      const q = (e.deliveryQueue ?? []).find((p) => p.id === id);
      if (q && q.status === "cancelled") { open.delete(id); continue; }
      if (r.deliverM === null) {
        if (inQ.has(id) && q?.status === "active") continue;
        if (q?.status === "stalled") continue;
        const rec = E.resolveRec(city.parcels, g, r.bbl);
        if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) { open.delete(id); continue; }
        r.deliverM = g.month;
      }
      const roll = e.streetRolls?.[r.bbl];
      if (COMM.has(r.u) && roll) {
        const let_ = (roll.t ?? []).filter((t) => (t.use ?? r.u) === r.u).reduce((a, t) => a + t.sf, 0);
        r.path.push(r.sf > 0 ? let_ / r.sf : 0);
      } else r.path.push(null);
      if (g.month === r.deliverM + 12) {
        r.at12 = { rent: e.effRentIdx?.[r.u] ?? e.rentIdx?.[r.u], occ: 1 - (e.cityVac?.[r.u] ?? 0), cap: e.capRate?.[r.u] };
      }
      // lease-up done (or out of run): the building's own e-folding month,
      // on the feet NOT let when it opened (the pro forma's clock runs on the
      // space not pre-let: empty = (1 - preLet) e^(-t/tau)). The roll's first
      // month after delivery is the opening: what was signed while it rose.
      const p0i = r.path.findIndex((x) => x !== null && x > 0);
      const rolled = r.path.some((x) => x !== null);
      const L0 = p0i >= 0 ? r.path[p0i] : 0;
      const full = L0 >= r.uw.occ * 0.97;
      const target = r.uw.occ - (r.uw.occ - L0) / Math.E;
      const hit = p0i < 0 || full ? -1 : r.path.findIndex((x, i) => i > p0i && x !== null && x >= target);
      // kept to PATH_M months after delivery for the report's lease-up read
      if (r.at12 && (!COMM.has(r.u) || r.path.length >= PATH_M || m === END)) {
        rows.push({ ...r, opened: rolled ? L0 : null, openedFull: rolled && full, leaseUpActual: !rolled || full ? null : hit >= 0 ? hit - p0i : r.path.length - Math.max(0, p0i), censored: rolled && !full && hit < 0, path: r.path.slice(0, PATH_M) });
        open.delete(id);
      }
    }
  }
  // starts that delivered but had no +12 read by the end are dropped (they are counted)
  writeFileSync(join(out, `pe-${seed}.json`), JSON.stringify({ seed, rows, dropped: open.size }));
  console.log(JSON.stringify({ seed, rows: rows.length, dropped: open.size }));
}

const q = (a, p) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); const i = (b.length - 1) * p; const lo = Math.floor(i); return b[lo] + (b[Math.min(b.length - 1, lo + 1)] - b[lo]) * (i - lo); };
const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";

function report(dir) {
  const all = [];
  let dropped = 0;
  const seeds = [];
  for (const f of readdirSync(dir).filter((x) => /^pe-\d+\.json$/.test(x))) { const j = JSON.parse(readFileSync(join(dir, f), "utf8")); all.push(...j.rows); dropped += j.dropped; seeds.push(j.seed); }
  // THE LEASE-UP MISS IN THE PRO FORMA'S OWN UNITS: the empty share of the
  // stabilised building, month by month over the first LU_WIN months after it
  // opens, summed (the income forgone, proforma.ts leaseUpForgone), against
  // what the study's clock gives from the same opening: (occ - opened) e^(-t/tau).
  // Only a real lease-up is timed: a building that opens with less than
  // LU_MIN of its stabilised space to let is down to its last suite or two,
  // and a ratio on that sliver measures the suite, not the study.
  const LU_WIN = 36, LU_MIN = 0.25;
  const luMiss = (r) => {
    if (!r.path || r.uw.leaseUp > 0 === false) return NaN;
    const i0 = r.path.findIndex((x) => x !== null);
    if (i0 < 0) return NaN;
    const occ = r.uw.occ, L0 = r.path[i0];
    if (occ - L0 < LU_MIN * occ) return NaN;
    let act = 0, study = 0;
    for (let t = 0; t < LU_WIN; t++) {
      const x = r.path[i0 + t];
      if (x === undefined) return NaN;
      act += Math.max(0, occ - (x ?? L0));
      study += (occ - L0) * Math.exp(-t / r.uw.leaseUp);
    }
    return study > 0 ? act / study : NaN;
  };
  const valueMiss = (r) => (r.at12.rent / r.uw.rent) * (r.at12.occ / r.uw.occ) / (r.at12.cap / r.uw.cap);
  const span = (r) => r.deliverM - r.startM;
  const band = (r) => span(r) <= 15 ? "≤15 mo" : span(r) <= 24 ? "16-24 mo" : "25+ mo";
  const lines = [`seeds ${seeds.sort((a, b) => a - b).join(", ")} · starts read ${all.length} (dropped without a +12 read: ${dropped})`, ""];
  const metric = (name, rs, fn) => { const v = rs.map(fn).filter(Number.isFinite); return `${name.padEnd(9)} n ${String(v.length).padStart(4)}  p10 ${f2(q(v, 0.1))}  p50 ${f2(q(v, 0.5))}  p90 ${f2(q(v, 0.9))}`; };
  const block = (title, rs) => {
    lines.push(`## ${title} (${rs.length} starts)`);
    lines.push(metric("rent", rs, (r) => r.at12.rent / r.uw.rent));
    lines.push(metric("occ", rs, (r) => r.at12.occ / r.uw.occ));
    const lu = rs.filter((r) => Number.isFinite(luMiss(r)));
    const rolled = rs.filter((r) => r.opened !== null && r.opened !== undefined);
    lines.push(metric("opened", rolled, (r) => r.opened) + `  (share let at opening; ${rolled.filter((r) => r.openedFull).length} opened at stabilised)`);
    lines.push(metric("leaseUp", lu, luMiss) + `  (empty feet-months over ${LU_WIN} months, actual / study; opened with ${Math.round(LU_MIN * 100)}%+ to let)`);
    lines.push(metric("cap", rs, (r) => r.at12.cap / r.uw.cap));
    lines.push(metric("value", rs, valueMiss));
    lines.push("");
  };
  block("all", all);
  for (const k of CLASSES) block(k, all.filter((r) => r.u === k));
  for (const b of ["≤15 mo", "16-24 mo", "25+ mo"]) block(`start to delivery ${b}`, all.filter((r) => band(r) === b));
  // the constants for src/engine/projection.ts, by class (a class with too few starts reads the pool)
  const qq = (v) => ({ p10: +q(v, 0.1).toFixed(3), p90: +q(v, 0.9).toFixed(3) });
  const MIN_N = 20;
  const pick = (k, fn) => { const own = all.filter((r) => r.u === k).map(fn).filter(Number.isFinite); return qq(own.length >= MIN_N ? own : all.map(fn).filter(Number.isFinite)); };
  const luF = luMiss;
  const miss = {}, val = {};
  for (const k of CLASSES) {
    miss[k] = { rent: pick(k, (r) => r.at12.rent / r.uw.rent), occ: pick(k, (r) => r.at12.occ / r.uw.occ), leaseUp: pick(k, luF), cap: pick(k, (r) => r.at12.cap / r.uw.cap) };
    val[k] = pick(k, valueMiss);
  }
  lines.push(`STUDY_MISS = ${JSON.stringify(miss)}`, `VALUE_MISS = ${JSON.stringify(val)}`, `(a class with fewer than ${MIN_N} reads of a measure takes all classes' reads for it)`);
  const txt = lines.join("\n");
  console.log(txt);
  return txt;
}

if (flag("report")) report(flag("report"));
else if (flag("seed")) await child(Number(flag("seed")), flag("out"));
else {
  const out = flag("out", join(tmpdir(), "projection-error"));
  mkdirSync(out, { recursive: true });
  const seeds = flag("seeds", "11,22,33").split(",").map(Number);
  await Promise.all(seeds.map((s) => new Promise((res, rej) => {
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url), "--seed", String(s), "--out", out], { stdio: "inherit" });
    c.on("exit", (code) => (code === 0 ? res() : rej(new Error(`seed ${s} exit ${code}`))));
  })));
  if (existsSync(out)) report(out);
}
