// THE MONTH'S STEPS IN RUST, PROVED BY REPLAY (RUST_PORT_PLAN.md phase 3).
//
// A step of the month ported to Rust (engine-rs/src/month) runs on the typed
// state (engine-rs/src/state). For each state of a real game (a new game and
// --months months on two seeds), each ported step is run twice on the same
// input — the state read back from its own JSON, so both sides start from the
// very same numbers — once by the TypeScript function and once in Rust, and
// every value of the two states after it must be the same (Object.is on
// numbers; object keys compared as sets: a Rust struct writes its fields in
// their declared order, a JavaScript object in the order they were set).
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-step.mjs --typed <dir> [--months 12] [--seeds 550991,12007] [--steps tickOilPrice,...] [--fuzz 8]
//
// --fuzz N: a real game's early months leave most branches unexercised (no
// oil shock yet, no loss year), so each state is also replayed N more times
// with its scalars jittered: every number held directly on s, s.econ,
// s.economy and the objects one level under them is scaled by a factor in
// [-1, 3) (some go negative, some cross zero), keys absent stay absent, the
// month and the seed kept. The
// inputs are off the game's path on purpose: the step must agree everywhere.
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const { permittedUse } = await import("./permitted-use.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-step: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 12));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
/** Each ported step and how TypeScript runs it on a state. */
const ALL = {
  tickOilPrice: (s) => E.tickOilPrice(s),
  tickOpexInputs: (s) => E.tickOpexInputs(s),
  tickApprLag: (s) => E.tickApprLag(s),
  syncFiledPlans: (s) => E.syncFiledPlans(s),
  stepCredit: (s) => E.stepCredit(s),
  tickIndustryCycle: (s) => E.tickIndustryCycle(s),
  // not a step: the cause ledger's economy entries, every one asked for (why.ts, economy.ts, households.ts)
  whyEcon: (s) => {
    for (const k of E.SECTORS) E.whyTrade(s, k);
    E.whyTown(s);
    for (let i = 0; i < E.INDUSTRY_IDS.length; i++) { E.whyIndustry(s, i); E.whyExports(s, i); }
    for (const c of Object.keys(E.SPEND_BRIDGE)) E.whyHouseholdSpend(s, c);
  },
  tickSwans: (s) => E.tickSwans(s),
  settleSupplyDeliveries: (s) => E.settleSupplyDeliveries(s),
  // not a step: a month of every street tenant's books (tenantBooks.ts tickTenantFin), as the rolls keep them
  tenantBooks: (s) => { for (const r of Object.values(s.econ.streetRolls ?? {})) for (const t of r.t) E.tickTenantFin(s.econ, t, t.rentPsf * t.sf, s.econ.creditIdx ?? 1); },
  tickStreetTenants: (s) => ["office", "retail", "industrial"].map((k) => E.tickStreetTenants(s.econ, k, E.SECTOR_CLASSES[k] ?? [], s.econ.sectorShare ?? {}, s.month)),
  tickNation: (s) => E.tickNation(s),
  tickContractors: (s) => E.tickContractors(s),
  tickCapitulation: (s) => { for (const k of ["office", "retail", "multifamily", "industrial"]) E.tickCapitulation(s.econ, k); },
};
/** What a step needs of the state to do anything: on the jittered copies it gets it (stepCredit writes only the window before there are banks). */
const moved = {}, cover = {};
const PREP = {
  stepCredit: (x) => { delete x.lenders; },
  // any phase of the cycle, with or without a rumour heard (derivePhase)
  tickIndustryCycle: (x) => {
    x.econ.phase = ["expansion", "peak", "recession", "recovery", "depression"][Math.floor(rand() * 5)];
    if (rand() < 0.5) x.econ.rumoredPhase = null;
    if (rand() < 0.3) { delete x.econ.cycLow; delete x.econ.cycLowM; }
  },
  // the nation's branches a few months of play never reach: a new nation, an old save's missing fields, a chair's term
  // up, a bank under pressure or held from outside, a recession under way, rates near zero, a supply shock drawn
  tickNation: (x) => {
    if (rand() < 0.08) { delete x.econ.nat; return; }
    const n = x.econ.nat;
    if (!n) return;
    if (rand() < 0.15) delete x.streams;
    for (const k of ["neutralAnchor", "shockClusterM", "rHist", "corpFixed", "gap", "dem", "credGap", "mortCoupon", "mortRef", "hpi", "hpiPay0",
      "hpiUc0", "hpiPrev", "hpiTrend", "curveSm", "lnY", "recM", "expM", "yPeak", "yTrough", "deep", "uHist", "easeEma", "inflSm", "shockSm",
      "uStarBelief", "chair", "inflTarget", "pressureM", "lastStep", "creditNat", "termPrem", "endShift", "ruleRate", "uStar"]) if (rand() < 0.06) delete n[k];
    if (n.chair && rand() < 0.3) n.chair.untilM = x.month;
    if (rand() < 0.25) n.pressureM = 1 + Math.floor(rand() * 30);
    if (rand() < 0.2) { n.policyHold = rand() < 0.5 ? { lo: 0, hi: 0.25 } : { lo: 3 }; if (rand() < 0.5) n.ruleShadow = n.policy + rand() * 2 - 1; }
    else if (rand() < 0.2) n.ruleShadow = n.policy + 1;
    if (rand() < 0.3) { n.recM = 1 + Math.floor(rand() * 12); n.uStart = n.unemp - rand() * 0.08; }
    if (rand() < 0.25) { n.policy = rand() * 0.6 - 0.1; n.unemp = 0.07 + rand() * 0.05; }
    if (rand() < 0.2) n.lastStep = [0, 0.25, -0.5][Math.floor(rand() * 3)];
    if (rand() < 0.3) {
      // the nation's third draw this month is under the shock hazard
      n.shockM = 0;
      x.streams ??= {};
      for (let a = 1 + Math.floor(rand() * 1e6); ; a++) {
        let st = a, v = 0;
        for (let i = 0; i < 3; i++) { const r = E.mulberry32Step(st); st = r.state; v = r.value; }
        if (v < 0.004) { x.streams.nation = a; break; }
      }
    }
  },
  // a year of marked sales, so the median (salesEvidence) is read, not the thin-evidence 1
  // a queue with deliveries due, some held by a slipped job (settleSupplyDeliveries)
  settleSupplyDeliveries: (x) => {
    for (const p of x.econ.deliveryQueue ?? []) if (rand() < 0.5) p.deliverM = x.month - Math.floor(rand() * 3);
    if (rand() < 0.3) { x.econ.cohorts = x.econ.cohorts ?? {}; delete x.econ.deliveryQueue; }
  },
  // books opened afresh (tenantFin) for some tenants, and a street with no rolls of its own for the cohorts
  tenantBooks: (x) => { let i = 0; for (const r of Object.values(x.econ.streetRolls ?? {})) for (const t of r.t) if (i++ % 5 === 0) { delete t.fin; if (rand() < 0.5) t.use = "industrial"; } },
  tickStreetTenants: (x) => { if (rand() < 0.5) delete x.econ.streetCohorts; },
  // the contractors' month: jobs out to tender, a contractor out of capital, a booked-up town short a builder, a new book
  tickContractors: (x) => {
    const B = x.econ.gcs;
    if (rand() < 0.15) { delete x.econ.gcs; return; }
    for (const d of Object.values(x.developments ?? {})) if (rand() < 0.5) { delete d.gc; delete d.gcBid; if (rand() < 0.5) d.gc = 1 + Math.floor(rand() * 6); }
    for (const j of x.cityJobs ?? []) if (rand() < 0.3) { delete j.gc; if (rand() < 0.3) j.gc = 1 + Math.floor(rand() * 6); }
    if (!B) return;
    if (rand() < 0.2) delete B.funded;
    if (rand() < 0.3) for (const f of B.firms) if (rand() < 0.3) f.cash = -Math.abs(f.cash) - 1;
    if (rand() < 0.3) { x.econ.crewWorkforce = 0.5; B.lastEntryM = x.month - 12; }
    if (rand() < 0.3) B.signed = [{ who: "firm", gc: B.firms[0]?.name ?? "x", markup: 0.1, sf: 30000, w: 1.2 }];
  },
  tickApprLag: (x) => {
    x.apprCheck ??= {};
    for (const k of ["office", "retail", "multifamily", "industrial"]) x.apprCheck[k] = Array.from({ length: 3 + Math.floor(rand() * 6) }, (_, i) => ({ m: x.month - i * 3, r: 0.7 + rand() * 0.6 }));
  },
};
const STEPS = arg("--steps", Object.keys(ALL).join(",")).split(",");
const FUZZ = Number(arg("--fuzz", 8));
let lcg = 0x2545f491;
const rand = () => ((lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0) / 4294967296);
/** Scales every number held directly on `o` (an object or an array) and on what is `depth` levels under it. */
function jitter(o, depth) {
  if (!o || typeof o !== "object" || o.__ta) return;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) o[k] = rand() < 0.15 ? v : v * (rand() * 4 - 1) + (v === 0 && rand() < 0.3 ? rand() - 0.5 : 0);
    else if (depth > 0) jitter(v, depth - 1);
  }
}

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const reviver = (_k, v) => {
  if (v && typeof v === "object" && typeof v.__ta === "string" && typeof v.b64 === "string") {
    const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new globalThis[v.__ta](u8.buffer);
  }
  return v;
};

/** Every difference between two values, keys compared as sets; at most `max` listed. */
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} vs ${JSON.stringify(b)?.slice(0, 60)}`); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
/** The player buys the largest vacant lot its purse carries and builds the tallest job that pencils on it, gc unsigned (tickContractors tenders it). */
function breakGround(g) {
  const lots = g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
    .filter((x) => x.rec?.class === "land" && !(x.rec.bldgArea > 0) && x.rec.lotArea > 4000 && x.l.ask < g.cash * 0.3)
    .sort((a, b) => b.rec.lotArea - a.rec.lotArea);
  for (const x of lots.slice(0, 6)) {
    const pr = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, "cash", false, 1);
    if (pr.err || !pr.s.holdings[x.l.bbl]) continue;
    const rec = E.resolveRec(parcels, pr.s, x.l.bbl);
    const use = permittedUse(E, rec, pr.s.econ, ["office", "multifamily", "retail"]);
    if (!use) continue;
    for (let fl = E.maxFloorsFor(rec, 0.6, use); fl >= 1; fl--) {
      const st = E.startDevelopment(pr.s, parcels, x.l.bbl, use, fl, 0.6, "gmp");
      if (!st.err) return st.s;
    }
  }
  return g;
}
let checked = 0, bad = 0;
for (const seed of SEEDS) {
  // a purse that can break ground, so the months carry a player's job (tickContractors awards it, other steps read it)
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (m > 0 && !Object.keys(g.developments ?? {}).length) g = breakGround(g);
    const base = JSON.stringify(g, replacer);
    for (let f = 0; f <= FUZZ; f++) {
    let text = base;
    if (f > 0) {
      const x = JSON.parse(base);
      // the month and the seed are kept: they are keys and clocks, not quantities
      const { month, seed } = x;
      jitter(x, 0); jitter(x.econ, 1); jitter(x.economy, 1);
      // the appraisers' books (tickApprLag): a class, then its marks
      jitter(x.apprLag, 1); jitter(x.apprCheck, 2);
      x.month = month; x.seed = seed;
      text = JSON.stringify(x);
    }
    for (const step of STEPS) {
      let text1 = text;
      if (f > 0 && PREP[step] && f % 2 === 1) { const x = JSON.parse(text); PREP[step](x); text1 = JSON.stringify(x); }
      const ts = JSON.parse(text1, reviver);
      const ret = ALL[step](ts);
      const after = JSON.stringify(ts, replacer);
      const want = JSON.parse(after);
      // a replay where the step left the state as it found it proves nothing about it: count the ones that moved it
      if (after !== text1) moved[step] = (moved[step] ?? 0) + 1;
      // RS_COVER=1: which kinds of news the step wrote, to see the branches a replay reached
      if (process.env.RS_COVER) { const n0 = JSON.parse(text1).news?.[0]; for (const n of ts.news ?? []) { if (n0 && n.q === n0.q && n.text === n0.text) break; const k = `${step}: ${String(n.text).split(/ [·,]/)[0].slice(0, 40)}`; cover[k] = (cover[k] ?? 0) + 1; } }
      const [got, gotRet] = rs.state_step(step, text1).split("\u0001");
      if (got.startsWith("error: ")) { console.error(`FAIL  seed ${seed} month ${g.month} ${step}: ${got}`); process.exit(1); }
      const out = [];
      diff(want, JSON.parse(got), "$", out);
      // ...and what the step returned, where it returns something
      if (ret !== undefined || gotRet !== undefined) diff(ret === undefined ? null : JSON.parse(JSON.stringify(ret)), gotRet === undefined ? null : JSON.parse(gotRet), "return", out);
      checked++;
      if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month}${f ? ` fuzz ${f}` : ""} ${step}:\n        ${out.join("\n        ")}`); }
    }
    }
  }
  console.log(`ok    seed ${seed}: ${STEPS.length} step(s) on ${MONTHS + 1} states, each also ${FUZZ} times jittered`);
}
if (process.env.RS_COVER) for (const [k, n] of Object.entries(cover).sort()) console.log(`      cover ${k}: ${n}`);
// a step that never moved a state was never tested
for (const step of STEPS) {
  console.log(`      ${step}: moved the state in ${moved[step] ?? 0} of ${checked / STEPS.length} replays`);
  if (!moved[step]) { console.error(`FAIL  ${step} never moved a state: the replay proves nothing about it`); bad++; }
}
if (bad) { console.error(`rs-step: ${bad} of ${checked} replays differ`); process.exit(1); }
console.log(`rs-step: ${STEPS.join(", ")} in Rust leave every value as TypeScript does (${checked} replays)`);
