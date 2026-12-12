// THE ENGINE'S CONSTANT TABLES IN RUST, GENERATED (RUST_PORT_PLAN.md phase 3).
//
// The month's steps read tables the TypeScript holds as data — the 68
// industries, the trades' map onto them, what households' spending buys.
// Copying them by hand is how a port drifts: this reads them from the engine
// bundle (test/.engine.mjs, `pnpm engine`) and writes them as Rust constants
// in engine-rs/src/month/tables.rs, every number as the shortest decimal that
// reads back to the same double, every object as (key, value) pairs in
// JavaScript's key order.
//
//   node tools/rs-tables.mjs           write tables.rs
//   node tools/rs-tables.mjs --check   fail if tables.rs is not what the engine holds
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "engine-rs/src/month/tables.rs");
const E = await import(join(ROOT, "test/.engine.mjs"));

/** The tables: a Rust name, and the value (read from the engine). */
const TABLES = [
  ["SECTORS", E.SECTORS],
  ["INDUSTRY_VOL", E.INDUSTRY_VOL],
  ["INDUSTRY_LABEL", E.INDUSTRY_LABEL],
  ["INDUSTRY_IDS", E.INDUSTRY_IDS],
  // what the cause ledger reads of an industry: its label
  ["INDUSTRY_LABELS", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].label)],
  ["TRADE_TO_INDUSTRY", E.TRADE_TO_INDUSTRY],
  ["SPEND_BRIDGE", E.SPEND_BRIDGE],
  ["NAT_TREND_HALF_Y", E.NAT_TREND_HALF_Y],
  // an industry's national trend, by index (INDUSTRY_IDS order), and their mean
  ["NAT_TREND", E.INDUSTRY_IDS.map((id) => E.NAT_TREND[id])],
  ["NAT_TREND_MEAN", E.NAT_TREND_MEAN],
  ["CAT_WORD", E.CAT_WORD],
  ["RENT_BASE", E.RENT_BASE],
  ["WAGE_SHARE", E.WAGE_SHARE],
  ["AGGLOM", E.AGGLOM],
  ["MOM_UNITS", E.MOM_UNITS],
  ["PKG_EASE", E.PKG_EASE],
  ["CREDIT_SHUT", E.CREDIT_SHUT],
  ["APPR_ALPHA_Q", E.APPR_ALPHA_Q],
  ["PLAN_LEAD_M", E.PLAN_LEAD_M],
  ["RUMORS", E.RUMORS],
  ["CYCLE_WIN_M", E.CYCLE_WIN_M],
  ["CYCLE_PHASE_MIN_M", E.CYCLE_PHASE_MIN_M],
  ["RECESSION_DEPTH", E.RECESSION_DEPTH],
  ["SWANS_OFF", E.SWANS_OFF],
  // the trades' books (market.ts FIRM_PROFILE), its numbers; where a trade sits is FIRM_SPACE
  ["FIRM_PROFILE", Object.fromEntries(Object.entries(E.FIRM_PROFILE).map(([k, p]) => [k, Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === "number"))]))],
  ["FIRM_SPACE", Object.fromEntries(Object.entries(E.FIRM_PROFILE).map(([k, p]) => [k, p.space]))],
  ["LENDER_COVER", E.LENDER_COVER],
  ["SF_PER_JOB", E.SF_PER_JOB],
  // an industry's space, by index (INDUSTRY_IDS order), and what a shed tenant's books read of it
  ["INDUSTRY_SPACE", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].space)],
  ["INDUSTRY_SF_PER_WORKER", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].sfPerWorker)],
  ["INDUSTRY_OUT_PER_WORKER_K", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].outPerWorkerK)],
  ["INDUSTRY_GOS", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].gos)],
  // tenantBooks.ts
  ["SHED_RENT_PSF_2023", E.SHED_RENT_PSF_2023],
  ["SHED_MARGIN", E.SHED_MARGIN],
  ["Z_RHO", E.Z_RHO],
  ["Z_SIG", E.Z_SIG],
  ["Z_GRADE", E.Z_GRADE],
  ["CASH_KEEP_M", E.CASH_KEEP_M],
  ["GRADE", E.GRADE],
  ["STREET_GRADE_SF", E.STREET_GRADE_SF],
  ["STREET_PER_COHORT", E.STREET_PER_COHORT],
  ["BACKGROUND_FAIL", E.BACKGROUND_FAIL],
  ["SECTOR_CLASSES", E.SECTOR_CLASSES],
  // contractors.ts, and the costs a tender is priced on (value.ts)
  ...["OHP", "BID_SLOPE", "BID_SD", "OVERHEAD", "MAINT_NET", "CAPITAL_YEARS", "INDEX_RHO", "SHARE_TAU_M", "CREW_LEAVE", "N_GC", "ENTRANT_SHARE",
    "BOND_MULT", "TRAVEL", "SITE_TEAM_TRAVEL", "OUT_OF_TOWN", "OUT_OF_TOWN_NAME", "GC_JOB_SF", "JOB_MONTHS", "NAMES", "EXP_LOADS",
    "HARD_COST_PSF", "SOFT_COST", "CONTINGENCY", "SITE_COST_TERM_M"].map((k) => [k, E[k]]),
  // the city's month (market.ts tickEcon)
  ...["TFP_SD", "TFP_TAU_M", "CAPITAL_SHARE", "HEADSHIP_TREND", "HEADSHIP_JOBS", "NAT_JOB_TREND", "ONLINE_TECH", "ONLINE_COST",
    "ONLINE_0", "ONLINE_REACH", "ONLINE_REACH_BY", "ONLINE_GROCERY_W", "MANUF_FX", "ONLINE_SHED", "OPENING_UNEMP", "CREDIT_MEMORY_M",
    "LEASE_ROLL", "OPENING_VAC", "CITY_STOCK", "TURNOVER_YR", "SEARCH_AT_PARITY", "MAKE_READY_M", "RENT_Q", "MIN_NEW",
    "RENT_COMP_WINDOW_M", "CONC_DEPTH", "SECTOR_LABEL", "SHED_MOVE", "DEMISABLE", "SUBLET_MAX", "SUBLET_TAU", "DEMAND_FORM_M",
    "MOVE_IN_M", "MOVE_OUT_M", "MATERIALS_OIL", "VOL_WINDOW_M", "VOL_MIN_M", "VOL_OPENING_M"].map((k) => [k, E[k]]),
  // the nation's month (market.ts tickNation, spendNation, tickHouseholds, the bank)
  ...["SUPPLY_SHARE", "WAGE_CHANGE_SD", "EASE_LAG_M", "NAT_U_STAR", "DEFLATION_FLOOR", "CRED_PER_EASY_PT", "CRED_PER_WINDOW",
    "CRED_PER_GAP", "CRED_RECESSION_WRITEOFF", "CRED_TREND_M", "REC_DROP", "CORP_FLOAT", "CORP_LADDER_M", "SPREAD_U",
    "SPREAD_U_MEAN", "OKUN", "U_UP_SPEED", "U_DOWN_SPEED", "CAPACITY_LINEAR", "CAPACITY_CEILING", "HPI_UC_ELAST",
    "HPI_CHASE_M", "FOMC", "INDEX_HORIZON_M", "RULE_GAP_RHO", "RULE_DEV_RHO", "CHAIR_NAMES"].map((k) => [k, E[k]]),
  // the nation's spending and the rest of the world, one constant a field (DEM_C0, ROW_RHO, ...)
  ...Object.entries(E.DEM).map(([k, v]) => [`DEM_${k}`, v]),
  ...Object.entries(E.ROW).map(([k, v]) => [`ROW_${k}`, v]),
];

/** A double as a Rust literal that reads back to the same double. */
function f64Lit(x) {
  if (Number.isNaN(x)) return "f64::NAN";
  if (x === Infinity) return "f64::INFINITY";
  if (x === -Infinity) return "f64::NEG_INFINITY";
  if (Object.is(x, -0)) return "-0.0";
  let t = String(x).replace("e+", "e");
  if (!/[.e]/.test(t)) t += ".0";
  return t;
}

/** The Rust type of a value, and its literal. Arrays of one type are slices, of mixed types tuples; objects are (key, value) slices. */
function emit(v) {
  if (typeof v === "number") return { ty: "f64", lit: f64Lit(v) };
  if (typeof v === "string") return { ty: "&str", lit: JSON.stringify(v) };
  if (typeof v === "boolean") return { ty: "bool", lit: String(v) };
  if (Array.isArray(v)) {
    const parts = v.map(emit);
    const tys = new Set(parts.map((p) => p.ty));
    if (tys.size > 1) return { ty: `(${parts.map((p) => p.ty).join(", ")})`, lit: `(${parts.map((p) => p.lit).join(", ")})` };
    const ty = parts[0]?.ty ?? "f64";
    return { ty: `&[${ty}]`, lit: `&[${parts.map((p) => p.lit).join(", ")}]` };
  }
  if (v && typeof v === "object") {
    const parts = Object.keys(v).map((k) => ({ k, ...emit(v[k]) }));
    const tys = new Set(parts.map((p) => p.ty));
    if (tys.size > 1) throw new Error(`rs-tables: an object of mixed value types (${[...tys].join(" | ")}): map it to one type in TABLES`);
    const ty = parts[0]?.ty ?? "f64";
    return { ty: `&[(&str, ${ty})]`, lit: `&[${parts.map((p) => `(${JSON.stringify(p.k)}, ${p.lit})`).join(", ")}]` };
  }
  throw new Error(`rs-tables: cannot write ${typeof v}`);
}

const out = [
  "//! GENERATED by tools/rs-tables.mjs from the engine's tables: do not edit.",
  "//! Objects are (key, value) pairs in JavaScript's key order; `get` reads one.",
  "#![allow(dead_code)]",
  "",
  "/// `o[k]` on a generated object.",
  "pub fn get<T: Copy>(o: &[(&str, T)], k: &str) -> Option<T> { o.iter().find(|(x, _)| *x == k).map(|(_, v)| *v) }",
  "",
];
for (const [name, v] of TABLES) {
  const { ty, lit } = emit(v);
  // a slice constant names its lifetime
  out.push(`pub const ${name}: ${ty.replace(/&\[/g, "&'static [").replace(/&str/g, "&'static str")} = ${lit};`);
}
const text = out.join("\n") + "\n";
if (process.argv.includes("--check")) {
  let have = "";
  try { have = readFileSync(OUT, "utf8"); } catch { /* none */ }
  if (have !== text) { console.error("rs-tables: engine-rs/src/month/tables.rs is not what the engine holds (node tools/rs-tables.mjs)"); process.exit(1); }
  console.log(`rs-tables: tables.rs matches the engine (${TABLES.length} tables)`);
} else {
  writeFileSync(OUT, text);
  console.log(`rs-tables: ${TABLES.length} tables -> engine-rs/src/month/tables.rs`);
}
