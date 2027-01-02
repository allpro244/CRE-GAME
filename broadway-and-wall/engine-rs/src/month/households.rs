//! THE HOUSEHOLDS LIVE A MONTH (households.ts `tickHouseholdRegister`, with
//! the jobs market `matchJobs` / `settleLabour`, the region's rented homes
//! `tickMainland`, tenure `tickTenure`, the island's blocks `readBlocks` /
//! `writeRolls`, life (births, deaths, unions, splits, children leaving
//! home), the register's upkeep `compact` / `consolidate`, and the causes it
//! writes; homeprice.ts `fundamentalHomePsf` / `mortgageRate`; streetRolls.ts
//! `priceFlats`, `flatWaitAt`, `flatComps`, `heldFlatsDoor`).
//!
//! The register is a set of typed columns, one row a household. A column's
//! store converts as JavaScript's typed array does (`Col::set`: a
//! Float32Array rounds to f32, the integer arrays wrap), so every write here
//! is the TypeScript's write.
//!
//! Not ported: the opening's register (`seedHouseholdRegister`) and a packed
//! register (`unpackHouseholds`); a state reaching either stops with a named
//! panic.
#![allow(non_snake_case)]

// FxHash instead of SipHash: these maps are read by key; std's maps iterate in a random order per run, so nothing
// here can depend on their order, and the faster hash cannot change a result (CPU_USE_REPORT.md).
type HashMap<K, V> = std::collections::HashMap<K, V, crate::fxhash::FxBuild>;
type HashSet<K> = std::collections::HashSet<K, crate::fxhash::FxBuild>;
use crate::fmath::{cos, exp, exp_col, log};
use super::pows::pow;
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{fixed, max, min, round};
use crate::state::whole;
use crate::state::{Col, Elem, JsMap, JsNum};
use crate::state::types::{
    EconFlatSpace, FlatRoll, FlatRollCqItem, FlatRollLItem, FlatTour, GameState, HomeBuyer, HouseholdArrays as Cols, HouseholdFlows,
    HouseholdRegister as Reg, HouseholdRegisterMk, HouseholdRegisterMkPipeItem, HouseholdRegisterMkQueueItem, HouseholdRegisterMkSoldItem,
    HouseholdRegisterYr, Holding, HoldingFlats, HoldingFlatsPricing, HoldingFlatsRenew, ParcelRecord, Tenant, WhyEventA,
};
use super::tables as T;
use super::economy::ById;
use super::why::{why, why_once, Ev};
use super::{econ, flats, holding, lanes, lots, rent, streetmonth, why_econ};

type P = JsMap<ParcelRecord>;
const N_IND: usize = T::INDUSTRY_IDS.len();

// ---------------------------------------------------------------- codes
const TEN_RENT: f64 = T::TEN_RENT;
const TEN_OWN: f64 = T::TEN_OWN;
const TEN_DOUBLED: f64 = T::TEN_DOUBLED;
const TEN_MAINLAND: f64 = T::TEN_MAINLAND;
const EMP_NONE: f64 = T::EMP_NONE;
const EMP_UNEMP: f64 = T::EMP_UNEMP;
const EMP_OTHER: f64 = T::EMP_OTHER;
const EMP_RETIRED: f64 = T::EMP_RETIRED;
const EMP_OFF: f64 = T::EMP_OFF;
const IND_NONE: f64 = T::IND_NONE;
fn is_placed(x: f64) -> bool { x >= 0.0 || x < EMP_OFF }
fn is_working(x: f64) -> bool { is_placed(x) || x == EMP_OTHER }

// ---------------------------------------------------------------- constants (households.ts, as written there)
const MAX_AGENTS: f64 = 10_000.0;
fn own_move_yr() -> [f64; 6] {
    let prof = [0.35, 0.22, 0.12, 0.08, 0.06, 0.04];
    let mix = [0.02, 0.09, 0.16, 0.18, 0.22, 0.33];
    let mut avg = 0.0;
    for k in 0..6 { avg += prof[k] * mix[k]; }
    prof.map(|p| (0.05 * p) / avg)
}
const SELL_SHARE: f64 = 0.017 / 0.05;
const STARTER: f64 = 0.60;
const DOWN_FIRST: f64 = 0.035;
const CLOSING: f64 = 0.03;
const MAINT: f64 = 0.01;
const OWN_SIGMA: f64 = 0.5;
const OWN_RHO: f64 = 0.8;
const OWN_BY_AGE: [f64; 6] = [0.26, 0.39, 0.62, 0.70, 0.75, 0.79];
const EQUITY_PAY: f64 = 3.2 * 0.5 * 0.94;
const LOC_SIGMA: f64 = 0.5;
const CROSS_KM: f64 = 8.0;
const MOVE_LOG: f64 = 1.5 / 12.0;
const LEASE_M: f64 = 12.0;
const MAKE_READY_M: f64 = 1.0;
const JOB_SHORTLIST: usize = 2;
const SWITCH_PAY: f64 = 0.95;
const OJS_M: f64 = 0.05;
const QUIT_GAIN: f64 = 0.05;
const MATCH_SD: f64 = 0.15;
const SHORTLIST: usize = 6;
const NOTICE_M: f64 = 2.0;
const LF_AGE: [(f64, f64); 8] = [(52.0, 1.0), (57.0, 0.86), (60.5, 0.77), (63.0, 0.61), (67.0, 0.40), (72.0, 0.23), (80.0, 0.10), (90.0, 0.03)];
const OTHER_LF: f64 = 0.626;
const YOUNG_LF: [(f64, f64); 3] = [(18.5, 0.50), (22.0, 0.713), (29.5, 0.83)];
const FORM_M: f64 = 0.138 / 12.0;
const SEP_RATE: f64 = 0.0132;
const UE_RATE: f64 = 0.238;
/// THE NATION'S USUAL TIGHTNESS, openings for each person out of work: 0.49 over 2001 to 2019 (FRED JTSJOL over UNEMPLOY).
/// UE_RATE and SEP_RATE are the odds of finding and losing a job in the nation's usual market, so a town's market is held
/// against that one. It was held against the town's own past (thetaRef, now only on record): a town with more openings for
/// each jobless person than the nation, but no more than it was used to, found them work no faster.
const NAT_THETA_USUAL: f64 = 0.49;
fn theta_memory_rate() -> f64 { 1.0 - exp(-std::f64::consts::LN_2 / 240.0) }
const SEP_ETA: f64 = 0.3;
const LEAVE_JOBLESS_M: f64 = 0.05 / 12.0;
const MOVE_M: f64 = 0.025 / 12.0;
const MOVE_ELAST: f64 = 3.0;
const MOVE_OWN_M: f64 = MOVE_M * 1.0 / (0.65 * 1.0 + 0.35 * 4.3);
const MOVE_RENT_M: f64 = MOVE_M * 4.3 / (0.65 * 1.0 + 0.35 * 4.3);
/// WHAT A REGION BUILDS where a new home sells for what it costs, its builder's usual margin in the cost: a home for each household it gains.
/// The nation's homes grew 0.97% a year from 2000 to 2024, net of those lost (115.90M to 146.77M, Census units2000 and Vintage 2024), and its
/// households 0.98% (104.7M to 132.2M, Census HH-1).
const BUILD_YR: f64 = 0.0097;
/// How much more it builds where the price is higher: 3% more for each 1%, most of it within a year (Topel and Rosen, "Housing Investment in the
/// United States", Journal of Political Economy 1988, US quarters 1963 to 1983). Theirs is an elasticity about the usual price; a straight line
/// through that point is this file's own choice, since a power of three has a region at twice the cost add 8% to its homes in a year, and the
/// large metro that permits most, Austin, does about 4% (18.3 for 1,000 residents in 2022, Apartment List). The 3% is of what the nation
/// usually builds, not of what the region does.
const BUILD_ELAST: f64 = 3.0;
/// The two years before the opening alone (`opening_starts`): Saiz, "The Geographic Determinants of Housing Supply", 2010.
const OPENING_SUPPLY_ELAST: f64 = 1.75;
/// WHAT A TOWN'S UNEMPLOYMENT DOES TO WHO MOVES THERE: with a point more of it than usual against the nation, net migration is
/// 0.26% of the people a year lower (standard error 0.03). House, Proebsting and Tesar, "Quantifying the Benefits of Labor Mobility in a
/// Currency Union", Review of Economic Studies 2025, section 3.2, the US states; the same with pay beside it, and near it where
/// demand alone moves unemployment (their note 13). Most of it is fewer coming, not more going (Foschi, House, Proebsting and Tesar
/// 2025). It is the whole of the response, so those who leave out of work are a part of it. The odds of work were the employed share of the labour
/// force here over the nation's, to the third power: a third of the measured size, and a town whose trades shrank kept
/// its people and 10% out of work for decades.
const MOVE_UNEMP: f64 = 0.26;
/// WHO COMES FROM ABROAD, net, people a year for each 1,000 living here, by the size of the place: 1.25 where 100,000 live, and
/// 0.27 of a percent more for each percent more people. Census, metropolitan and micropolitan areas, components of change 2011
/// to 2019 (cbsa-est2019-alldata.csv, INTERNATIONALMIG over POPESTIMATE, 926 areas, a Poisson fit): 0.8 at 40,000 to 80,000,
/// 1.7 at 320,000 to 640,000, 4.4 over 5 million, 2.8 in all. 2021 to 2024 gives twice the level and the same slope (0.273).
/// NAT_LABOUR_FORCE_GROWTH, which the nation's orders grow by, counts them (CBO: they are all the growth there is once deaths
/// pass births). The register had only births, deaths and moves within the nation, so its towns fell behind the nation's
/// orders for good.
const ABROAD_AT_100K: f64 = 1.25 / 1000.0;
const ABROAD_SIZE_ELAST: f64 = 0.27;
fn wage_sigma() -> f64 { (2.0 * log(65470.0 / 48069.0)).sqrt() }
const UI_REPLACE: f64 = T::UI_REPLACE;
const UI_MONTHS: f64 = T::UI_MONTHS;
const SS_REPLACE: f64 = 0.40;
const MIN_PRINCIPAL: f64 = 0.01;
const CARD_SPREAD: [f64; 4] = [0.08, 0.13, 0.19, 0.24];
const CARD_LIMIT: [f64; 4] = [0.35, 0.25, 0.12, 0.03];
const KAPPA: f64 = 0.05;
fn buffer_months(age: f64) -> f64 { 2.0 + 4.0 * max(0.0, min(1.0, (age - 35.0) / 30.0)) }
const PERM_ROLL: f64 = 1.0 / 24.0;
const POVERTY_1: f64 = 15_060.0;
const POVERTY_ADD: f64 = 5_380.0;
const SUBSIST_SHARE: f64 = 0.65;
const EVICT_M: f64 = 3.0;
const EVICT_OWED: f64 = 1.0;
const FORECLOSE_M: f64 = 9.0;
const FORECLOSE_OWED: f64 = 3.0;
const LIFE_Q: [(f64, f64); 22] = [
    (0.0, 0.0056), (1.0, 0.0004), (5.0, 0.00012), (10.0, 0.0001), (15.0, 0.0003), (20.0, 0.0009), (25.0, 0.0011), (30.0, 0.0013),
    (35.0, 0.0016), (40.0, 0.0021), (45.0, 0.0029), (50.0, 0.0041), (55.0, 0.0063), (60.0, 0.0091), (65.0, 0.0128), (70.0, 0.0190),
    (75.0, 0.0300), (80.0, 0.0485), (85.0, 0.083), (90.0, 0.143), (95.0, 0.24), (100.0, 0.36),
];
const ADULT_AT: f64 = 18.0;
const SIB_GAP: f64 = 2.5;
const UNION_YR: [f64; 6] = [0.09, 0.11, 0.07, 0.045, 0.025, 0.008];
const SPLIT_YR: [f64; 6] = [0.06, 0.04, 0.03, 0.02, 0.012, 0.005];
const SPEND_CATS: [&str; 6] = ["groceries", "goods", "eatingOut", "services", "health", "education"];
const CE_Q: [[f64; 5]; 6] = [
    [4280.0, 5300.0, 5970.0, 7070.0, 9250.0],
    [6900.0, 10700.0, 14000.0, 18000.0, 27000.0],
    [1850.0, 2680.0, 3500.0, 4580.0, 7560.0],
    [8230.0, 10960.0, 13550.0, 16970.0, 25400.0],
    [3300.0, 4800.0, 5700.0, 6800.0, 8800.0],
    [700.0, 650.0, 900.0, 1500.0, 4200.0],
];
/// (worked out once: every household's spending is shared out by it)
fn ce_share() -> &'static [[f64; 6]; 5] {
    static SHARE: std::sync::OnceLock<[[f64; 6]; 5]> = std::sync::OnceLock::new();
    SHARE.get_or_init(|| {
        let mut out = [[0.0; 6]; 5];
        for q in 0..5 {
            let mut tot = 0.0;
            for c in 0..6 { tot += CE_Q[c][q]; }
            for c in 0..6 { out[q][c] = CE_Q[c][q] / tot; }
        }
        out
    })
}
const AGE_RENT: [f64; 6] = [0.11, 0.27, 0.20, 0.15, 0.13, 0.14];
const AGE_LO: [f64; 6] = [19.0, 25.0, 35.0, 45.0, 55.0, 65.0];
const AGE_HI: [f64; 6] = [24.0, 34.0, 44.0, 54.0, 64.0, 85.0];
const ADULTS: [f64; 3] = [0.28, 0.52, 0.20];
const KIDS: [f64; 4] = [0.50, 0.20, 0.19, 0.11];
const MOVE_REASONS: [&str; 8] = ["rent", "afford", "job", "buy", "jobloss", "evict", "other", "ended"];
const REASON_WORD: [&str; 8] = ["rent up", "could not carry the rent", "closer to work", "bought a home", "left town after a job loss", "evicted", "family or other reasons", "household ended"];
fn reason_ix(r: &str) -> usize { MOVE_REASONS.iter().position(|x| *x == r).unwrap() }
const SNAP_MAX: [f64; 8] = [291.0, 535.0, 766.0, 973.0, 1155.0, 1386.0, 1532.0, 1751.0];
const SNAP_ADD: f64 = 219.0;
const SNAP_STD: f64 = 198.0;
const SNAP_SHELTER_CAP: f64 = 672.0;
const EITC: [[f64; 4]; 4] = [[0.0765, 632.0, 0.0765, 10_330.0], [0.34, 4213.0, 0.1598, 22_720.0], [0.40, 6960.0, 0.2106, 22_720.0], [0.45, 7830.0, 0.2106, 22_720.0]];
const EITC_MARRIED_ADD: [f64; 4] = [17_250.0 - 10_330.0, 29_640.0 - 22_720.0, 29_640.0 - 22_720.0, 29_640.0 - 22_720.0];
const SNAP_TAKEUP: f64 = 0.82;
const EITC_TAKEUP: f64 = 0.78;
const SCREEN: f64 = 0.5;
const SCREEN_TRIES: usize = 3;
const DOWN_SAVE: f64 = 0.06;
const FIRST_BUY_YR: f64 = 2.0 / 43.0;
const RESALE_MONTHS: f64 = 5.0;
const MOVE_IN_SAVE: f64 = 4.0;
const MAIN_BUILD_M: f64 = 18.0;
const RENTER_MOVE_YR: f64 = 0.20;
const MARKET_M: f64 = 1.0;
const MAIN_OPEX: f64 = 0.42;
const FILTER_YR: f64 = 0.019;
const OLDER_TIERS: usize = 3;
const COUPLE_SHARE: f64 = 0.55;
const ROOMMATE_SHARE: f64 = 0.30;
const MERGE_AT: f64 = 0.85;
const MERGE_TO: f64 = 0.7;
const SPEND_NOTE: f64 = 0.02;
const FLAT_LOOKBACK_M: usize = 3;
const CARD_Q: usize = 16;

fn tab(t: &[(&str, f64)], k: &str) -> f64 { T::get(t, k).unwrap() }
fn age_band(age: f64) -> usize { if age < 25.0 { 0 } else if age < 35.0 { 1 } else if age < 45.0 { 2 } else if age < 55.0 { 3 } else if age < 65.0 { 4 } else { 5 } }
fn opt(v: Option<JsNum>) -> Option<f64> { v.map(|x| x.0) }
fn or(v: Option<JsNum>, d: f64) -> f64 { v.map_or(d, |x| x.0) }
fn add(o: &mut Option<JsNum>, x: f64) { *o = Some(JsNum(o.map_or(0.0, |v| v.0) + x)); }
fn mget(m: &JsMap<JsNum>, k: &str) -> Option<f64> { m.get(k).map(|v| v.0) }
/// A number as a key: two are one key exactly when JavaScript writes them the same (one NaN, one nought). Turned, so
/// that a small whole number's bits fall low, where the hash reads them.
fn key_bits(x: f64) -> u64 { if x.is_nan() { u64::MAX } else { (x + 0.0).to_bits().rotate_left(16) } }
/// `x % 12 == 0`, a whole number's off its whole remainder.
fn is_twelfth(x: f64) -> bool { let n = x as i64; if n as f64 == x { n % 12 == 0 } else { x % 12.0 == 0.0 } }
/// `x ? a : b` for a number.
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

// ---------------------------------------------------------------- the columns
macro_rules! cols {
    ($a:expr) => {
        [&mut $a.rent as &mut dyn Column, &mut $a.id, &mut $a.wt, &mut $a.age, &mut $a.adults, &mut $a.kids, &mut $a.ten, &mut $a.blk, &mut $a.leaseEnd,
         &mut $a.emp1, &mut $a.wage1, &mut $a.un1, &mut $a.emp2, &mut $a.wage2, &mut $a.un2, &mut $a.sav, &mut $a.debt, &mut $a.debtRate,
         &mut $a.mort, &mut $a.mortRate, &mut $a.mortPmt, &mut $a.hval, &mut $a.arrears, &mut $a.credit, &mut $a.clean, &mut $a.yperm,
         &mut $a.ind1, &mut $a.ind2, &mut $a.emp3, &mut $a.wage3, &mut $a.un3, &mut $a.ind3, &mut $a.taste, &mut $a.owed, &mut $a.kOld,
         &mut $a.kYoung, &mut $a.partner, &mut $a.oAge, &mut $a.bufM, &mut $a.disp, &mut $a.own, &mut $a.renew, &mut $a.tasteB, &mut $a.free]
    };
}
/// What the month does to a whole column, whatever it holds.
trait Column: Send {
    fn copy_row(&mut self, dst: usize, src: usize);
    fn zero_row(&mut self, i: usize);
    /// its first `n` rows, and room up to `cap`
    fn fit(&mut self, n: usize, cap: usize);
    /// each run of rows (`from`, `to`) moved down to its place, and the rows from `left` to `n` emptied
    fn close_up(&mut self, runs: &[(usize, usize, usize)], left: usize, n: usize);
}
impl<T: Elem> Column for Col<T> {
    fn copy_row(&mut self, dst: usize, src: usize) { self.0[dst] = self.0[src]; }
    fn zero_row(&mut self, i: usize) { self.0[i] = T::default(); }
    fn fit(&mut self, n: usize, cap: usize) { self.0.truncate(n); self.0.resize(cap, T::default()); }
    fn close_up(&mut self, runs: &[(usize, usize, usize)], left: usize, n: usize) {
        for &(from, to, at) in runs { self.0.copy_within(from..to, at); }
        self.0[left..n].fill(T::default());
    }
}
/// Every column: `a[k][dst] = a[k][src]`.
fn copy_row(a: &mut Cols, dst: usize, src: usize) { for c in cols!(a) { c.copy_row(dst, src); } }
/// Every column: `a[k][i] = 0`.
fn zero_row(a: &mut Cols, i: usize) { for c in cols!(a) { c.zero_row(i); } }

fn n_of(r: &Reg) -> usize { r.n.0 as usize }
/// The first `n` of column `c`, each times `by` its row.
fn scale(c: &mut Col<f32>, n: usize, by: impl Fn(usize) -> f64) { for (i, x) in c.0.iter_mut().take(n).enumerate() { *x = (*x as f64 * by(i)) as f32; } }

/// A `Uint8Array` the month marks rows in (`gone`, `out`): past its end it reads 0 and takes no write.
struct Marks(Vec<u8>);
impl Marks {
    fn new(n: usize) -> Marks { Marks(vec![0; n]) }
    fn get(&self, i: usize) -> bool { self.0.get(i).is_some_and(|x| *x != 0) }
    fn set(&mut self, i: usize, v: u8) { if let Some(x) = self.0.get_mut(i) { *x = v; } }
    fn len(&self) -> usize { self.0.len() }
}

// ---------------------------------------------------------------- the stream
/// households.ts `stream`: mulberry32 on the register's own stream (`rng::mulberry32_step`, its state kept as the
/// whole number it is).
pub struct Rand { st: i32 }
impl Rand {
    fn of(s: &GameState) -> Rand {
        let st = s.streams.as_ref().and_then(|m| m.get("households")).map(|v| v.0)
            .unwrap_or_else(|| crate::rng::channel_seed(s.seed.0, "households"));
        Rand { st: crate::jsnum::to_int32(st) }
    }
    #[inline]
    fn u(&mut self) -> f64 {
        let was = self.st;
        self.st = was.wrapping_add(0x6d2b79f5);
        let a = self.st as u32;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t));
        let v = (t ^ (t >> 14)) as f64 / 4294967296.0;
        debug_assert_eq!((self.st as f64, v), crate::rng::mulberry32_step(was as f64));
        v
    }
    fn n(&mut self) -> f64 {
        let a = max(1e-12, self.u());
        let b = self.u();
        (-2.0 * log(a)).sqrt() * cos(2.0 * std::f64::consts::PI * b)
    }
    fn done(&self, s: &mut GameState) { if let Some(m) = s.streams.as_mut() { m.set("households", JsNum(self.st as f64)); } }
}
fn pick(R: &mut Rand, p: &[f64]) -> usize {
    let mut x = R.u();
    for (i, v) in p.iter().enumerate() { x -= v; if x < 0.0 { return i; } }
    p.len() - 1
}
fn shuffle<T>(R: &mut Rand, l: &mut [T]) {
    let mut j = l.len();
    while j > 1 { j -= 1; let q = (R.u() * (j + 1) as f64).floor() as usize; l.swap(j, q); }
}
fn draw_ix(R: &mut Rand, n: usize) -> usize { (R.u() * n as f64).floor() as usize }

// ---------------------------------------------------------------- what the month reads of the economy (constant through it)
pub struct X {
    wage_idx: f64, cpi: f64, price_level: f64, nat_wage_idx: f64, nat_cpi: f64, fiscal_rel: Option<f64>, unemployment: Option<f64>,
    index_rate: f64, cost_idx: f64, infl_exp: Option<f64>, hpi_g3: Option<f64>, nat_unemp: Option<f64>, short: f64,
    /// COMMUTE's `perKm` at this month's wage, `vot` and `kmh`: read by name for every earner's crossing and trip otherwise
    per_km: f64, vot: f64, kmh: f64,
}
impl X {
    fn of(s: &GameState) -> X {
        let e = &s.econ;
        X {
            wage_idx: or(e.wageIdx, 1.0), cpi: or(e.cpi, 1.0), price_level: or(e.priceLevel, 1.0),
            nat_wage_idx: e.natWageIdx.or(e.wageIdx).map_or(1.0, |v| v.0), nat_cpi: e.natCpi.or(e.cpi).map_or(1.0, |v| v.0),
            fiscal_rel: opt(e.fiscalRel), unemployment: opt(e.unemployment), index_rate: e.indexRate.0, cost_idx: e.costIdx.0,
            infl_exp: e.nat.as_ref().map(|n| n.inflExp.0), hpi_g3: e.nat.as_ref().and_then(|n| opt(n.hpiG3)),
            nat_unemp: e.nat.as_ref().map(|n| n.unemp.0), short: super::pricing::short_index_of(e) / 100.0,
            per_km: tab(T::COMMUTE, "perKm") * or(e.wageIdx, 1.0), vot: tab(T::COMMUTE, "vot"), kmh: tab(T::COMMUTE, "kmh"),
        }
    }
    fn fiscal(&self) -> f64 { self.fiscal_rel.unwrap_or(1.0) }
}
/// homeprice.ts medianIncome
fn median_income(x: &X) -> f64 { T::HH_INCOME_REF * x.wage_idx }
/// homeprice.ts mortgageRate
fn mortgage_rate(x: &X) -> f64 { x.index_rate / 100.0 + T::MORTGAGE_SPREAD }
/// homeprice.ts fundamentalHomePsf (qualifyingPrice at NEW_BUYER_MULT of the median household)
fn fundamental_home_psf(x: &X) -> f64 {
    let rate = mortgage_rate(x);
    let m = rate / 12.0;
    let amort = m / (1.0 - pow(1.0 + m, -360.0));
    let per_dollar = (1.0 - T::HOME_DOWN) * amort + T::TAX_INS / 12.0;
    let income = T::NEW_BUYER_MULT * median_income(x);
    (income * T::DTI) / 12.0 / per_dollar / T::REF_HOME_SF
}
fn real_pay_rel(x: &X) -> f64 {
    let pay = x.wage_idx / max(1e-9, x.nat_wage_idx);
    let px = x.cpi / max(1e-9, x.nat_cpi);
    pay / max(1e-9, px)
}
fn here_rel(x: &X) -> f64 { real_pay_rel(x) * x.fiscal() }
fn work_odds(x: &X) -> f64 {
    let uN = min(0.9, max(0.0, x.nat_unemp.unwrap_or(0.05)));
    let uL = min(0.9, max(0.0, x.unemployment.unwrap_or(uN)));
    (1.0 - uL) / (1.0 - uN)
}
fn theta_nat(x: &X) -> f64 {
    let uN = min(0.5, max(0.01, x.nat_unemp.unwrap_or(0.0586)));
    T::NAT_OPEN_RATE / (1.0 - T::NAT_OPEN_RATE) * (1.0 - uN) / uN
}
fn industry_cash_pay(ind: usize, wage_idx: f64) -> f64 { T::COMP_PER_WORKER_2023 * T::INDUSTRY_WAGE_REL[ind] * wage_idx * tab(T::PAY_SPLIT, "cash") }

// ---------------------------------------------------------------- one household's arithmetic
fn lf_age(age: f64) -> f64 {
    if age <= LF_AGE[0].0 { return 1.0; }
    for k in 1..LF_AGE.len() {
        let ((a1, v1), (a0, v0)) = (LF_AGE[k], LF_AGE[k - 1]);
        if age <= a1 { return v0 * pow(v1 / v0, (age - a0) / (a1 - a0)); }
    }
    LF_AGE[LF_AGE.len() - 1].1
}
fn young_lf(age: f64) -> f64 {
    let L = YOUNG_LF;
    if age <= L[0].0 { return L[0].1; }
    for k in 1..L.len() {
        let ((a1, v1), (a0, v0)) = (L[k], L[k - 1]);
        if age <= a1 { return v0 * pow(v1 / v0, (age - a0) / (a1 - a0)); }
    }
    L[L.len() - 1].1
}
/// Read off a table, worked out once, for the ages a row can come to: whole years and, for the mean of two, halves.
fn death_m(age: f64) -> f64 {
    static HALVES: std::sync::OnceLock<[f64; 512]> = std::sync::OnceLock::new();
    let h = (2.0 * age) as usize;
    if h < 512 && h as f64 == 2.0 * age { HALVES.get_or_init(|| std::array::from_fn(|h| death_at(h as f64 / 2.0)))[h] } else { death_at(age) }
}
fn death_at(age: f64) -> f64 {
    let L = LIFE_Q;
    if age <= 0.0 { return L[0].1 / 12.0; }
    for k in 1..L.len() {
        let ((a1, q1), (a0, q0)) = (L[k], L[k - 1]);
        if age <= a1 { return q0 * pow(q1 / q0, (age - a0) / (a1 - a0)) / 12.0; }
    }
    min(0.6, L[L.len() - 1].1 * exp(0.08 * (age - 100.0))) / 12.0
}
fn asfr_m(age: f64) -> f64 {
    static YEARS: std::sync::OnceLock<[f64; 256]> = std::sync::OnceLock::new();
    let y = age as usize;
    if y < 256 && y as f64 == age { YEARS.get_or_init(|| std::array::from_fn(|y| asfr_at(y as f64)))[y] } else { asfr_at(age) }
}
fn asfr_at(age: f64) -> f64 { if age < 15.0 || age >= 50.0 { 0.0 } else { T::ASFR[min(6.0, ((age - 15.0) / 5.0).floor()) as usize] / 1000.0 / 12.0 } }
fn others_of(a: &Cols, i: usize) -> f64 { max(0.0, a.adults.get(i) - 1.0 - if a.partner.get(i) == 1.0 { 1.0 } else { 0.0 }) }
fn birth_m(a: &Cols, i: usize) -> f64 {
    let others = others_of(a, i);
    (if a.partner.get(i) == 1.0 { 1.0 } else { 0.5 }) * asfr_m(a.age.get(i)) + if others > 0.0 { 0.5 * others * asfr_m(a.oAge.get(i)) } else { 0.0 }
}
fn tax_rate(gross: f64, x: &X) -> f64 {
    if !(gross > 0.0) { return 0.0; }
    let z = log(gross / max(1.0, median_income(x))) / T::INCOME_SIGMA;
    let (zs, tr) = (T::TAX_Z, T::TAX_RATES);
    if z <= zs[0] { return tr[0]; }
    if z >= zs[4] { return tr[4]; }
    let mut i = 0;
    while z > zs[i + 1] { i += 1; }
    tr[i] + (tr[i + 1] - tr[i]) * (z - zs[i]) / (zs[i + 1] - zs[i])
}
fn pay_share(a: &Cols, i: usize, k: usize) -> f64 {
    let (e2, e3) = (a.emp2.get(i), a.emp3.get(i));
    let two = e2 != EMP_NONE && e2 != EMP_RETIRED;
    let other = e3 != EMP_NONE && e3 != EMP_RETIRED;
    let w = [1.0, if two { 0.667 } else { 0.0 }, if other { if two { 0.4 } else { 0.5 } } else { 0.0 }];
    let t = w[0] + w[1] + w[2];
    w[k] / t
}
fn enter_labour_force(a: &mut Cols, i: usize, x: &X) {
    a.emp3.set(i, EMP_UNEMP); a.un3.set(i, UI_MONTHS + 1.0); a.ind3.set(i, IND_NONE);
    let v = 0.64 * median_income(x) * pay_share(a, i, 2);
    a.wage3.set(i, v);
}
fn buffer_of(a: &Cols, i: usize) -> f64 {
    let b = a.bufM.get(i);
    if b.is_finite() && b >= 0.0 { b } else { buffer_months(a.age.get(i)) }
}
fn open_perm_income(a: &mut Cols, i: usize, x: &X) {
    let pay = |e: f64, w: f64| if e == EMP_NONE { 0.0 } else { w / 12.0 };
    let g = pay(a.emp1.get(i), a.wage1.get(i)) + pay(a.emp2.get(i), a.wage2.get(i)) + pay(a.emp3.get(i), a.wage3.get(i));
    a.yperm.set(i, g * (1.0 - tax_rate(g * 12.0, x)));
    let y = a.yperm.get(i);
    let b = if y > 0.0 { a.sav.get(i) / y } else { f64::NAN };
    a.bufM.set(i, b);
}
fn slot_income(e: f64, wage: f64, un: f64) -> f64 {
    if e == EMP_NONE { return 0.0; }
    if e == EMP_UNEMP { return if un <= UI_MONTHS { (UI_REPLACE * wage) / 12.0 } else { 0.0 }; }
    wage / 12.0
}
fn gross_of(a: &Cols, i: usize) -> f64 {
    slot_income(a.emp1.get(i), a.wage1.get(i), a.un1.get(i)) + slot_income(a.emp2.get(i), a.wage2.get(i), a.un2.get(i)) + slot_income(a.emp3.get(i), a.wage3.get(i), a.un3.get(i))
}
fn slot_earn(e: f64, wage: f64) -> f64 { if is_working(e) { wage / 12.0 } else { 0.0 } }
fn takes_up(id: f64, salt: i32, rate: f64) -> bool {
    use crate::jsnum::{imul, to_int32};
    let mut h = imul(to_int32(id) ^ imul(salt, 0x9e3779b9u32 as i32), 0x85ebca6bu32 as i32);
    h ^= ((h as u32) >> 13) as i32; h = imul(h, 0xc2b2ae35u32 as i32); h ^= ((h as u32) >> 16) as i32;
    (h as u32) as f64 / 4294967296.0 < rate
}
fn fed_transfers(a: &Cols, i: usize, x: &X, gross_mo: f64, housing: f64) -> f64 {
    let px = x.price_level * x.cpi;
    let size = a.adults.get(i) + a.kids.get(i);
    let mut snap = 0.0;
    let poverty = (POVERTY_1 + POVERTY_ADD * max(0.0, size - 1.0)) * px / 12.0;
    if gross_mo <= 1.3 * poverty && takes_up(a.id.get(i), 1, SNAP_TAKEUP) {
        let earned = slot_earn(a.emp1.get(i), a.wage1.get(i)) + slot_earn(a.emp2.get(i), a.wage2.get(i)) + slot_earn(a.emp3.get(i), a.wage3.get(i));
        let adj = max(0.0, gross_mo - 0.2 * earned - SNAP_STD * px);
        let shelter = min(SNAP_SHELTER_CAP * px, max(0.0, housing - 0.5 * adj));
        let mx = (if size <= 8.0 { SNAP_MAX[(max(1.0, size) - 1.0) as usize] } else { SNAP_MAX[7] + SNAP_ADD * (size - 8.0) }) * px;
        snap = max(0.0, mx - 0.3 * max(0.0, adj - shelter));
    }
    let kids_k = min(3.0, a.kids.get(i)) as usize;
    let mut eitc = 0.0;
    let age = a.age.get(i);
    if (kids_k > 0 || (age >= 25.0 && age < 65.0)) && takes_up(a.id.get(i), 2, EITC_TAKEUP) {
        let earn_yr = 12.0 * (slot_earn(a.emp1.get(i), a.wage1.get(i)) + slot_earn(a.emp2.get(i), a.wage2.get(i))) / px;
        let [rate, mx, out, start] = EITC[kids_k];
        let from = start + if a.partner.get(i) == 1.0 { EITC_MARRIED_ADD[kids_k] } else { 0.0 };
        eitc = max(0.0, min(rate * earn_yr, mx) - out * max(0.0, earn_yr - from)) * px / 12.0;
    }
    snap + eitc
}
fn subsistence(x: &X, persons: f64) -> f64 {
    SUBSIST_SHARE * (POVERTY_1 + POVERTY_ADD * max(0.0, persons - 1.0)) * x.price_level * x.cpi / 12.0
}
fn pay_of(a: &Cols, i: usize) -> f64 { a.wage1.get(i) + a.wage2.get(i) + a.wage3.get(i) }
fn verified_pay(a: &Cols, i: usize) -> f64 { 12.0 * gross_of(a, i) }
fn cross_cost_mo(x: &X, wage: f64) -> f64 {
    let km = 2.0 * 1.3 * 250.0 * CROSS_KM;
    (km * (x.per_km + (x.vot * (wage / 2080.0)) / x.kmh)) / 12.0
}
fn commute_saving(a: &Cols, i: usize, x: &X) -> f64 {
    let mut s = 0.0;
    let E = [a.emp1.get(i), a.emp2.get(i), a.emp3.get(i)];
    let W = [a.wage1.get(i), a.wage2.get(i), a.wage3.get(i)];
    for k in 0..3 {
        if E[k] >= 0.0 { s += cross_cost_mo(x, W[k]); } else if E[k] < EMP_OFF { s -= cross_cost_mo(x, W[k]); }
    }
    s
}
fn ensure_taste(R: &mut Rand, a: &mut Cols, i: usize) { if a.taste.get(i).is_nan() { let v = LOC_SIGMA * R.n(); a.taste.set(i, v); } }
fn own_taste(R: &mut Rand, a: &mut Cols, i: usize) -> f64 {
    let z0 = a.own.get(i);
    let z = if z0.is_finite() { OWN_RHO * z0 + (1.0 - OWN_RHO * OWN_RHO).sqrt() * R.n() } else { R.n() };
    a.own.set(i, z);
    z
}
/// WHAT A HOME ACROSS THE WATER RENTS FOR, LIKE FOR LIKE: the rent the town's flats are weighed against. It moves by what
/// the same homes let for from month to month, each part of the stock counting by its homes, as the CPI follows "a panel of
/// about 40,000 rental units, which are surveyed every six months" (Gallin, Loewenstein, Montag and Verbrugge 2024). It was the newest homes' rent (`mainRent`), and where nobody built, the
/// few new homes left went to the few richest renters: their rent rose 45% in a slump while the rest stood still.
fn main_like(r: &Reg) -> f64 { max(1.0, opt(r.mainLike).unwrap_or(r.mainRent.0)) }
// Keep the quality differences already priced into the opening rents. An older
// flat that always cost half as much is no bargain just for being older.
// For saves without this observation, start at the last known rents, before
// this month's bids. The cost floors (ask0, aB0) are not observed rents.
fn remember_main_rents(r: &mut Reg) {
    if r.mainTierBase.is_some() || r.locMu.is_none() { return; }
    let Some(older) = r.mk.as_ref().and_then(|mk| mk.aB.as_ref()) else { return };
    if older.len() != OLDER || !(r.mainRent.0 > 0.0) || older.iter().any(|p| !(p.0 > 0.0)) { return; }
    let mut base = vec![JsNum(main_like(r)), r.mainRent];
    base.extend_from_slice(older);
    r.mainTierBase = Some(base);
}
fn main_comparable(r: &Reg, a: &Cols, i: usize) -> f64 {
    let Some(base) = r.mainTierBase.as_ref() else { return main_like(r) };
    let Some(will) = main_will(a, i) else { return main_like(r) };
    let (tier, price) = main_asking_rent(r, will);
    if tier > OLDER || base.len() != OLDER + 2 || !(base[tier + 1].0 > 0.0 && base[0].0 > 0.0 && price > 0.0) { return main_like(r); }
    base[0].0 * (price / base[tier + 1].0)
}
/// Value the location premium on the home the household can actually rent.
/// The quality adjustment for a different vintage and travel costs are dollars.
/// Neither gets multiplied by the household's preference for the island.
fn location_terms(r: &Reg, a: &Cols, i: usize, x: &X) -> (f64, f64) {
    let comparable = main_comparable(r, a, i);
    let posted = main_will(a, i).map_or(comparable, |will| main_asking_rent(r, will).1);
    // A current lease is also an option until it resets on its anniversary.
    let bill = if a.ten.get(i) == TEN_MAINLAND && a.rent.get(i) > 0.0 { min(posted, a.rent.get(i)) } else { posted };
    (bill, (comparable - posted) + commute_saving(a, i, x))
}
fn island_bid(r: &Reg, a: &Cols, i: usize, x: &X) -> f64 {
    let (bill, extra) = location_terms(r, a, i, x);
    max(1.0, bill * exp(a.taste.get(i) + or(r.locMu, 0.0)) + extra)
}
/// ...against a home of like quality (households.ts `wantsIsland`, 2026-12-14): `q` is the flat's market rent against the island's typical flat's (Block.q)
fn wants_island(r: &Reg, a: &Cols, i: usize, x: &X, rent_isl: f64, mv: f64, q: f64) -> bool {
    if r.locMu.is_none() { return true; }
    let inc = verified_pay(a, i);
    if mv <= 0.0 && (!(inc > 0.0) || (12.0 * rent_isl) / inc > SCREEN) { return false; }
    rent_isl <= island_bid(r, a, i, x) * q * exp(mv)
}
fn budget_of(r: &Reg, a: &Cols, i: usize, x: &X, mv: f64, q: f64) -> Option<f64> {
    r.locMu?;
    let inc = verified_pay(a, i);
    if !(inc > 0.0) { return Some(0.0); }
    Some(min(island_bid(r, a, i, x) * q * exp(-mv), (SCREEN * inc) / 12.0))
}
// ---------------------------------------------------------------- what a flat is worth to a household (households.ts, FLATS_SEARCH_PLAN.md step 2)
const HOUSING_INC_ELAST: f64 = 0.5;
const MF_MONTHS_ON_MARKET: f64 = 1.0;
const MF_EPS: f64 = 1.0 + LEASE_M / MF_MONTHS_ON_MARKET;
const MF_BEST_M: f64 = LEASE_M / (MF_EPS - 1.0);
const MF_TASTE: f64 = (SHORTLIST as f64 / (SHORTLIST as f64 + 1.0)) / MF_EPS;
const EULER: f64 = 0.5772156649015329;
/// households.ts `JobGeo`: where the island's firms work (step 2b): each firm by its id (`at`), the lot of each, and of
/// each lot its place and its mean way to the flats (NaN: no household works there); and of each block its place and
/// the renters' mean way from it to their work.
struct JobGeo { at: ById, lot_of: Vec<usize>, lots: Vec<(f64, f64, f64)>, bx: Vec<f64>, by: Vec<f64>, rel: Vec<f64> }
impl JobGeo { fn work(&self, code: f64) -> Option<(f64, f64, f64)> { firm_at(&self.at, code).map(|f| self.lots[self.lot_of[f]]) } }
fn firm_at(at: &ById, code: f64) -> Option<usize> { if code >= 0.0 { at.get(code as i64 as f64) } else { None } }
/// households.ts `commuteRate`
fn commute_rate(x: &X, wage: f64) -> f64 {
    (2.0 * 1.3 * 250.0 * (x.per_km + (x.vot * (wage / 2080.0)) / x.kmh)) / 12.0
}
#[inline]
fn km_apart(x0: f64, y0: f64, x1: f64, y1: f64) -> f64 { ((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)).sqrt() }
/// For each of `n` places, the sum of `term` over `from`, in `from`'s order: eight places at a time, each its own running
/// sum, shared out over the cores.
fn sums_over<F: Sync>(n: usize, from: &[F], at: impl Fn(usize) -> (f64, f64) + Sync, term: impl Fn(&F, f64, f64) -> f64 + Sync) -> Vec<f64> {
    let eights = lanes::each(n.div_ceil(8), 1 + 1500 / from.len().max(1), |c| {
        let (mut x, mut y, mut t) = ([0.0; 8], [0.0; 8], [0.0; 8]);
        for j in 0..(n - 8 * c).min(8) { (x[j], y[j]) = at(8 * c + j); }
        for f in from { for j in 0..8 { t[j] += term(f, x[j], y[j]); } }
        t
    });
    let out: Vec<f64> = eights.into_iter().flatten().take(n).collect();
    debug_assert!(n == 0 || { let (x, y) = at(n - 1); let mut t = 0.0; for f in from { t += term(f, x, y); } t.to_bits() == out[n - 1].to_bits() });
    out
}
/// For each of `homes` (its weight and place), the sum over `trips` (a cost a km, and which of `works` it goes to) of the
/// cost times how much longer the way there is than the work's mean way, in the trips' order: eight homes at a time, the
/// way to a work found once for all the trips to it.
fn trips_from(homes: &[(f64, f64, f64)], works: &[(f64, f64, f64)], trips: &[(f64, usize)]) -> Vec<f64> {
    let eights = lanes::each_with(homes.len().div_ceil(8), 1 + 40_000 / (works.len() + trips.len()).max(1), Vec::new, |ways: &mut Vec<[f64; 8]>, c| {
        let (mut x, mut y, mut t) = ([0.0; 8], [0.0; 8], [0.0; 8]);
        for (j, h) in homes[8 * c..].iter().take(8).enumerate() { (x[j], y[j]) = (h.1, h.2); }
        ways.clear();
        ways.extend(works.iter().map(|w| { let mut d = [0.0; 8]; for j in 0..8 { d[j] = km_apart(x[j], y[j], w.0, w.1) - w.2; } d }));
        for &(cost, to) in trips { let d = &ways[to]; for j in 0..8 { t[j] += cost * d[j]; } }
        t
    });
    eights.into_iter().flatten().take(homes.len()).collect()
}
/// households.ts `jobGeo`
fn job_geo(s: &GameState, parcels: &P, r: &Reg, a: &Cols, x: &X, list: &[Block], by_hh: bool) -> Option<JobGeo> {
    if !by_hh || r.blocks.is_empty() { return None; }
    let c0 = parcels.get(&r.blocks[0])?.centroid;
    let (c0x, c0y) = (c0.0.0, c0.1.0);
    let km_lat = T::M_PER_DEG_LAT / 1000.0;
    let km_lon = km_lat * cos((c0y * std::f64::consts::PI) / 180.0);
    let at = |bbl: &str| -> Option<(f64, f64)> { parcels.get(bbl).map(|p| ((p.centroid.0.0 - c0x) * km_lon, (p.centroid.1.0 - c0y) * km_lat)) };
    // each firm's building: the largest floor it holds (ties: the lower lot code), in the order first seen
    let rolls: &[_] = s.econ.streetRolls.as_ref().map_or(&[], |r| &r.0[..]);
    let deeds = &s.holdings.0;
    let lot = |k: usize| if k < rolls.len() { rolls[k].0.as_str() } else { deeds[k - rolls.len()].0.as_str() };
    let floors = gather_by(256, rolls.len() + deeds.len(), |k, v| {
        let ts: &[Tenant] = if k < rolls.len() { &rolls[k].1.t } else { &deeds[k - rolls.len()].1.tenants };
        for t in ts { if let Some(fid) = t.fid { if t.sf.0 > 0.0 { v.push((fid.0 as i64, t.sf.0, k)); } } }
    });
    let (mut best, mut seen): (Vec<(i64, f64, usize)>, ById) = (Vec::new(), ById::default());
    for (fid, sf, k) in floors {
        match seen.get(fid as f64) {
            None => { seen.set(fid as f64, best.len()); best.push((fid, sf, k)); }
            Some(j) => { let o = &mut best[j]; if sf > o.1 || (sf == o.1 && lot(k) < lot(o.2)) { (o.1, o.2) = (sf, k); } }
        }
    }
    // the lots they stand on, each once (a lot houses several firms), and where those and the register's blocks are
    let (mut lots_in, mut lot_ix): (Vec<usize>, Vec<Option<usize>>) = (Vec::new(), vec![None; rolls.len() + deeds.len()]);
    let lot_of: Vec<usize> = best.iter().map(|b| *lot_ix[b.2].get_or_insert_with(|| { lots_in.push(b.2); lots_in.len() - 1 })).collect();
    let (n_l, n_b) = (lots_in.len(), r.blocks.len());
    let spots = lanes::each(n_l + n_b, 200, |k| at(if k < n_l { lot(lots_in[k]) } else { &r.blocks[k - n_l] }));
    let (bx, by): (Vec<f64>, Vec<f64>) = spots[n_l..].iter().map(|p| p.unwrap_or((f64::NAN, f64::NAN))).unzip();
    let mut firms = ById::default();
    for (f, b) in best.iter().enumerate() { if spots[lot_of[f]].is_some() { firms.set(b.0 as f64, f); } }
    let mut flats: Vec<(usize, f64)> = Vec::new();
    let mut w_f = 0.0;
    for b in list { let cap = b.cap_u.unwrap_or(0.0); if (b.street || b.mine) && cap > 0.0 && bx[b.idx].is_finite() { flats.push((b.idx, cap)); w_f += cap; } }
    if !(w_f > 0.0) { return None; }
    let homes: Vec<(f64, f64, f64)> = flats.iter().map(|&(k, w)| (w, bx[k], by[k])).collect();
    // some thousands of rows at a time: the renters' weights, their trips to a firm with a place, and the lots any
    // household works on
    const ROWS: usize = 4096;
    let n = n_of(r);
    let rows = lanes::each(n.div_ceil(ROWS), 1, |c| {
        let (mut ws, mut trips, mut works): (Vec<f64>, Vec<(usize, f64)>, _) = (Vec::new(), Vec::new(), vec![false; n_l]);
        for i in c * ROWS..n.min((c + 1) * ROWS) {
            let (wt, rents) = (a.wt.get(i), a.ten.get(i) == TEN_RENT);
            if rents { ws.push(wt); }
            for (code, wage) in [(a.emp1.get(i), a.wage1.get(i)), (a.emp2.get(i), a.wage2.get(i)), (a.emp3.get(i), a.wage3.get(i))] {
                let Some(f) = firm_at(&firms, code) else { continue };
                works[lot_of[f]] = true;
                if rents { trips.push((f, wt * commute_rate(x, wage))); }
            }
        }
        (ws, trips, works)
    });
    // the mean way to the flats, of the lots somebody works on: nobody asks for another's
    let worked: Vec<usize> = (0..n_l).filter(|&l| rows.iter().any(|p| p.2[l])).collect();
    let far = sums_over(worked.len(), &homes, |k| spots[worked[k]].unwrap(), |&(w, x, y), fx, fy| w * km_apart(x, y, fx, fy));
    let mut lots = vec![(f64::NAN, f64::NAN, f64::NAN); n_l];
    for (&l, d) in worked.iter().zip(far) { let (x, y) = spots[l].unwrap(); lots[l] = (x, y, d / w_f); }
    // the renters' trips, by firm, in the order the register first names each firm
    let mut trips: Vec<(usize, f64)> = Vec::new();
    let mut trip_of: Vec<Option<usize>> = vec![None; best.len()];
    let mut hh = 0.0;
    for (ws, to, _) in rows {
        for w in ws { hh += w; }
        for (f, t) in to { match trip_of[f] { Some(k) => trips[k].1 += t, None => { trip_of[f] = Some(trips.len()); trips.push((f, t)); } } }
    }
    let mut rel = vec![0.0; n_b];
    if hh > 0.0 {
        let (mut works, mut work_ix): (Vec<(f64, f64, f64)>, Vec<Option<usize>>) = (Vec::new(), vec![None; n_l]);
        let trips: Vec<(f64, usize)> = trips.iter().map(|&(f, t)| (t, *work_ix[lot_of[f]].get_or_insert_with(|| { works.push(lots[lot_of[f]]); works.len() - 1 }))).collect();
        for (&(k, _), c) in flats.iter().zip(trips_from(&homes, &works, &trips)) { rel[k] = c / hh; }
    }
    Some(JobGeo { at: firms, lot_of, lots, bx, by, rel })
}
/// households.ts `needOf`
fn need_of(a: &Cols, i: usize) -> f64 { POVERTY_1 + POVERTY_ADD * max(0.0, a.adults.get(i) + a.kids.get(i) - 1.0) }
struct FlatValueCtx<'g> { y_ref: f64, y_bar: f64, n_bar: f64, ln_m: f64, inv_m: f64, ln_p: f64, ln_s: f64, geo: Option<&'g JobGeo> }
fn flat_value_ctx<'g>(r: &Reg, a: &Cols, x: &X, list: &[Block], terms: &[FlatTerms], by_hh: bool, geo: Option<&'g JobGeo>) -> FlatValueCtx<'g> {
    let y_ref = max(1.0, median_income(x));
    let (mut ys, mut yw, mut ns) = (0.0, 0.0, 0.0);
    for (y, n, w) in gather_parts(4096, n_of(r), |i, v| if a.ten.get(i) == TEN_RENT { let w = a.wt.get(i); v.push((w * pow(max(0.0, verified_pay(a, i)) / y_ref, HOUSING_INC_ELAST), w * need_of(a, i), w)); }).into_iter().flatten() { ys += y; ns += n; yw += w; }
    let (mut w, mut mu, mut ps, mut ss) = (0.0, 0.0, 0.0, 0.0);
    for (b, t) in list.iter().zip(terms) {
        if !(by_hh && (b.street || b.mine)) { continue; }
        let cap = b.cap_u.unwrap_or(0.0);
        if !(cap > 0.0) || !(t.mkt > 0.0) || !(b.unit_sf > 0.0) { continue; }
        w += cap; mu += cap * t.ln_mkt; ps += cap * t.ln_psf; ss += cap * t.ln_sf;
    }
    let ln_m = if w > 0.0 { mu / w } else { 0.0 };
    FlatValueCtx { y_ref, y_bar: if yw > 0.0 && ys > 0.0 { ys / yw } else { 1.0 }, n_bar: if yw > 0.0 { ns / yw } else { POVERTY_1 },
        ln_m, inv_m: exp(-ln_m), ln_p: if w > 0.0 { ps / w } else { 0.0 }, ln_s: if w > 0.0 { ss / w } else { 0.0 }, geo }
}
/// `jobs`: each job's trip cost a km and its firm's lot (`JobGeo::lots`)
struct HouseholdView { ln_pull: f64, kq: f64, kn: f64, sig: f64, screen: f64, jobs: Vec<(f64, (f64, f64, f64))> }
fn household_view(r: &Reg, a: &Cols, i: usize, x: &X, v: &FlatValueCtx, mv: f64) -> HouseholdView {
    let pay = verified_pay(a, i);
    let y = pow(max(0.0, pay) / v.y_ref, HOUSING_INC_ELAST) / v.y_bar;
    let mut jobs = Vec::new();
    if let Some(g) = v.geo { for (f, w) in [(a.emp1.get(i), a.wage1.get(i)), (a.emp2.get(i), a.wage2.get(i)), (a.emp3.get(i), a.wage3.get(i))] {
        if let Some(p) = g.work(f) { debug_assert!(!p.2.is_nan()); jobs.push((commute_rate(x, w), p)); }
    } }
    // The mainland quote stands for a home the household picked. Its
    // expected fit is the best of the same shortlist used for a sitting
    // island tenant (taste_kept). For standard Gumbels that is log(n)+γ.
    // Otherwise a wider search on the island alone creates a location bonus.
    let fit = MF_TASTE * y * (log(SHORTLIST as f64) + EULER);
    HouseholdView { ln_pull: log(island_bid(r, a, i, x)) - mv - fit, kq: y, kn: need_of(a, i) / v.n_bar, sig: MF_TASTE * y, screen: (SCREEN * pay) / 12.0, jobs }
}
// Rents and sizes are fixed from renewal notices through tours. Keep
// household preferences, job locations and the current vacancy count live.
// `at`, `rel`: the block's place and the renters' mean way from it (`JobGeo`; `at` is NaN where trips do not count).
struct FlatTerms { mkt: f64, ln_mkt: f64, ln_psf: f64, ln_sf: f64, ln_rel: f64, face: f64, at: (f64, f64), rel: f64 }
impl FlatTerms {
    fn of(b: &Block, geo: Option<&JobGeo>) -> Self {
        let rel = b.rel.unwrap_or(1.0);
        let mkt = b.let_ / rel;
        let (at, way) = geo.filter(|g| g.bx[b.idx].is_finite() && mkt > 0.0).map_or(((f64::NAN, f64::NAN), 0.0), |g| ((g.bx[b.idx], g.by[b.idx]), g.rel[b.idx]));
        Self { mkt, ln_mkt: log(mkt), ln_psf: log(mkt / b.unit_sf), ln_sf: log(b.unit_sf), ln_rel: log(rel), face: face_of(b), at, rel: way }
    }
}
/// At the typical flat, the marginal price of a proportional improvement
/// is one typical rent. Keep that dollar price as the flat gets dearer.
/// Log benefits give diminishing returns to quality and space. Subtracting
/// log market rent instead used to cancel the entire bill for an average
/// renter, and made every upgrade an improvement for a high earner.
/// The ask against market still enters in logs, as do the counteroffers.
#[inline]
fn value_at(hv: &HouseholdView, v: &FlatValueCtx, ln_psf: f64, ln_sf: f64, mkt: f64, ln_rel: f64) -> f64 {
    hv.ln_pull - v.ln_m + hv.kq * (ln_psf - v.ln_p) + hv.kn * (ln_sf - v.ln_s) - (mkt * v.inv_m - 1.0) - ln_rel
}
#[inline]
fn flat_value(hv: &HouseholdView, terms: &FlatTerms, v: &FlatValueCtx) -> f64 {
    let mut val = value_at(hv, v, terms.ln_psf, terms.ln_sf, terms.mkt, terms.ln_rel);
    if !terms.at.0.is_nan() {
        let mut c = 0.0;
        for &(rate, p) in &hv.jobs { c += rate * (km_apart(terms.at.0, terms.at.1, p.0, p.1) - p.2); }
        val -= (c - terms.rel) / terms.mkt;
    }
    val
}
/// A list of flats to let, a column for each of their terms and for the listing's weight: a household looks down all of them
/// at once, several flats at a time where the processor can.
struct FlatCols { ln_psf: Vec<f64>, ln_sf: Vec<f64>, ln_rel: Vec<f64>, x: Vec<f64>, y: Vec<f64>, rel: Vec<f64>, mkt: Vec<f64>, face: Vec<f64>, weight: Vec<f64> }
/// What a household makes of each flat of a list: what it is worth to it (-inf: one it can't have), its pull against the best
/// of them (`mx`; nought for one it can't have), and those summed.
#[derive(Default)]
struct Look { worth: Vec<f64>, pull: Vec<f64>, mx: f64, sum: f64 }
/// A renter's look at the street worked out ahead of its answer: whether it goes, where that was plain, or the look.
#[derive(Clone, Copy, Debug)]
enum Ahead { Sure(bool), Seen(Option<(f64, f64, f64)>) }
/// `$body` built twice: as it stands, and for processors with AVX2, which run it several numbers at a time. Neither joins a
/// multiplication to an addition, so both give the same bits.
macro_rules! wide {
    ($name:ident, $wide:ident, $body:ident, ($($a:ident: $t:ty),*) -> $r:ty) => {
        fn $name($($a: $t),*) -> $r {
            #[cfg(target_arch = "x86_64")]
            // SAFETY: only on a processor that has it
            if std::arch::is_x86_feature_detected!("avx2") { return unsafe { $wide($($a),*) }; }
            $body($($a),*)
        }
        #[cfg(target_arch = "x86_64")]
        #[target_feature(enable = "avx2")]
        unsafe fn $wide($($a: $t),*) -> $r { $body($($a),*) }
    };
}
wide!(worths, worths_wide, worths_of, (c: &FlatCols, hv: &HouseholdView, v: &FlatValueCtx, room: &[f64], need: f64, out: &mut [f64]) -> f64);
/// Each flat's `flat_value`, by its own steps in its own order; -inf where its face is over what the household can carry, it
/// has no room for it or it isn't on the tour. Returns the best.
#[inline(always)]
fn worths_of(c: &FlatCols, hv: &HouseholdView, v: &FlatValueCtx, room: &[f64], need: f64, out: &mut [f64]) -> f64 {
    const AT_ONCE: usize = 64;
    let mut best = [f64::NEG_INFINITY; AT_ONCE];
    let (jobs, screen) = (&hv.jobs[..], hv.screen);
    let mut from = 0;
    while from < out.len() {
        let n = AT_ONCE.min(out.len() - from);
        let to = from + n;
        let (p, s, l, face) = (&c.ln_psf[from..to], &c.ln_sf[from..to], &c.ln_rel[from..to], &c.face[from..to]);
        let (x, y, rel, mkt) = (&c.x[from..to], &c.y[from..to], &c.rel[from..to], &c.mkt[from..to]);
        let (room, weight, out) = (&room[from..to], &c.weight[from..to], &mut out[from..to]);
        let mut trips = [0.0; AT_ONCE];
        let trips = &mut trips[..n];
        for &(rate, to) in jobs { for k in 0..n { trips[k] += rate * (km_apart(x[k], y[k], to.0, to.1) - to.2); } }
        let best = &mut best[..n];
        for k in 0..n {
            let val = value_at(hv, v, p[k], s[k], mkt[k], l[k]);
            let less = val - (trips[k] - rel[k]) / mkt[k];
            let val = if x[k].is_nan() { val } else { less };
            let takes = (face[k] <= screen) & (room[k] >= need) & (weight[k] > 0.0) & (val > f64::NEG_INFINITY);
            let val = if takes { val } else { f64::NEG_INFINITY };
            out[k] = val;
            best[k] = if val > best[k] { val } else { best[k] };
        }
        from = to;
    }
    best_of(&best)
}
wide!(gaps_to, gaps_to_wide, gaps_to_of, (worth: &[f64], mx: f64, sig: f64, out: &mut [f64]) -> ());
/// How far each is under the best, in the scale of its taste (nought for one it can't have).
#[inline(always)]
fn gaps_to_of(worth: &[f64], mx: f64, sig: f64, out: &mut [f64]) { for (o, v) in out.iter_mut().zip(worth) { let gap = (*v - mx) / sig; *o = if *v > f64::NEG_INFINITY { gap } else { 0.0 }; } }
wide!(weighed, weighed_wide, weighed_of, (worth: &[f64], weight: &[f64], out: &mut [f64]) -> ());
#[inline(always)]
fn weighed_of(worth: &[f64], weight: &[f64], out: &mut [f64]) { for ((o, v), w) in out.iter_mut().zip(worth).zip(weight) { let x = *w * *o; *o = if *v > f64::NEG_INFINITY { x } else { 0.0 }; } }
wide!(pulls_within, pulls_within_wide, pulls_within_of, (worth: &[f64], weight: &[f64], face: &[f64], mx: f64, sig: f64, screen: f64) -> (f64, f64, f64));
/// Bounds on what `FlatCols::pulls` sums, without an exponential: for a gap g under the best, exp(-g) is at most
/// 1 / (1 + g + g^2 / 2) and at least (1 - g / 8)^8 up to 8. And the weight of the flats the household can carry.
#[inline(always)]
fn pulls_within_of(worth: &[f64], weight: &[f64], face: &[f64], mx: f64, sig: f64, screen: f64) -> (f64, f64, f64) {
    const AT_ONCE: usize = 8;
    let (mut most, mut least, mut all) = ([0.0; AT_ONCE], [0.0; AT_ONCE], [0.0; AT_ONCE]);
    let n = worth.len().min(weight.len()).min(face.len());
    let mut from = 0;
    while from < n {
        let to = n.min(from + AT_ONCE);
        let (v, w, f) = (&worth[from..to], &weight[from..to], &face[from..to]);
        for k in 0..to - from {
            // (one it can't have is without end under the best: nought either way)
            let gap = (mx - v[k]) / sig;
            most[k] += w[k] / (1.0 + gap + gap * gap / 2.0);
            let left = 1.0 - gap / 8.0;
            let left = if left > 0.0 { left } else { 0.0 };
            let sq = left * left;
            let sq = sq * sq;
            least[k] += w[k] * (sq * sq);
            all[k] += if f[k] <= screen { w[k] } else { 0.0 };
        }
        from = to;
    }
    let sum = |x: [f64; AT_ONCE]| x.iter().fold(0.0, |t, v| t + v);
    (sum(least), sum(most), sum(all))
}
impl FlatCols {
    fn of(list: &[(&FlatTerms, f64)]) -> Self {
        let col = |f: fn(&FlatTerms) -> f64| list.iter().map(|x| f(x.0)).collect();
        Self { ln_psf: col(|t| t.ln_psf), ln_sf: col(|t| t.ln_sf), ln_rel: col(|t| t.ln_rel), x: col(|t| t.at.0), y: col(|t| t.at.1), rel: col(|t| t.rel), mkt: col(|t| t.mkt), face: col(|t| t.face), weight: list.iter().map(|x| x.1).collect() }
    }
    /// What the household makes of the flats, with `room` left in each and room for `need` asked.
    fn look(&self, hv: &HouseholdView, v: &FlatValueCtx, room: &[f64], need: f64, out: &mut Look) {
        out.worth.resize(self.face.len(), 0.0);
        out.mx = worths(self, hv, v, room, need, &mut out.worth);
        self.pulls(hv, out);
    }
    /// The pulls and their sum, from what each is worth and the best of them.
    fn pulls(&self, hv: &HouseholdView, out: &mut Look) {
        out.sum = 0.0;
        out.pull.resize(out.worth.len(), 0.0);
        if !(out.mx > f64::NEG_INFINITY) { out.pull.fill(0.0); return; }
        gaps_to(&out.worth, out.mx, hv.sig, &mut out.pull);
        exp_col(&mut out.pull);
        weighed(&out.worth, &self.weight, &mut out.pull);
        // (in the list's order: one it can't have adds nought, and moves nothing)
        out.sum = out.pull.iter().fold(0.0, |t, p| t + p);
    }
}
fn best_of(vs: &[f64]) -> f64 { let mut mx = f64::NEG_INFINITY; for &v in vs { if v > mx { mx = v; } } mx }
/// households.ts `reserveOf` over listings looked at (the best is worth `mx`, their pulls come to `sum`) and drawn by weights
/// that come to `w_tot`: the value of each count of looks left, `looks` of them
fn reserve_from(hv: &HouseholdView, mx: f64, sum: f64, w_tot: f64, looks: usize) -> Vec<f64> {
    let ln_s = if sum > 0.0 && w_tot > 0.0 { log(SHORTLIST as f64) + mx / hv.sig + log(sum / w_tot) } else { f64::NEG_INFINITY };
    let mut res = vec![0.0];
    for _ in 1..looks {
        let prev = res[res.len() - 1];
        if ln_s == f64::NEG_INFINITY { res.push(prev); continue; }
        let z = prev / hv.sig;
        let lse = max(z, ln_s) + log(1.0 + exp(-(z - ln_s).abs()));
        res.push(hv.sig * (EULER + lse));
    }
    res
}
/// households.ts MOVERS_1 / MOVERS_ADD / MOVE_DAYS / `moveLogOf`: this household's move, in log points of a year's rent
const MOVERS_1: f64 = 1250.0;
const MOVERS_ADD: f64 = 250.0;
const MOVE_DAYS: f64 = 2.0;
fn move_log_of(a: &Cols, i: usize, rent: f64, x: &X) -> f64 {
    let persons = a.adults.get(i) + a.kids.get(i);
    let movers = (MOVERS_1 + MOVERS_ADD * min(3.0, max(0.0, persons - 1.0))) * x.price_level * x.cpi;
    let days = MOVE_DAYS * 8.0 * tab(T::COMMUTE, "vot") * (slot_earn(a.emp1.get(i), a.wage1.get(i)) + slot_earn(a.emp2.get(i), a.wage2.get(i)) + slot_earn(a.emp3.get(i), a.wage3.get(i))) * 12.0 / 2080.0;
    (movers + days) / max(1.0, 12.0 * rent)
}
/// households.ts `keptTaste`: its taste for its own block, or the best of a shortlist's when none is kept
fn kept_taste(a: &mut Cols, i: usize) -> f64 {
    if a.tasteB.get(i).is_nan() { let t = taste_kept(a, i); a.tasteB.set(i, t); }
    a.tasteB.get(i)
}
/// `kept_taste`, for a reader that writes nothing.
fn taste_kept(a: &Cols, i: usize) -> f64 {
    let kept = a.tasteB.get(i);
    if !kept.is_nan() { return kept; }
    (1..=SHORTLIST).fold(f64::NEG_INFINITY, |t, k| max(t, taste_of(a.id.get(i), k as f64, a.blk.get(i) as usize)))
}
/// Its taste for a block: demand.rs `hash01` of the text `fl:<household>:<look>:<block>`, the text's bytes hashed as they
/// come and never put together. What a look's flats share of it (`taste_head`) is hashed once.
fn taste_of(id: f64, h: f64, block_idx: usize) -> f64 {
    let t = taste_at(taste_head(id, h), block_idx);
    debug_assert_eq!(t.to_bits(), super::tenantmkt::gumbel(super::demand::hash01(&format!("fl:{}:{}:{}", number_to_string(id), number_to_string(h), block_idx))).to_bits());
    t
}
fn hash_byte(h: u32, b: u8) -> u32 { (h ^ b as u32).wrapping_mul(16777619) }
/// `number_to_string(x)`'s bytes: a whole number's are its digits.
fn hash_number(h: u32, x: f64) -> u32 {
    if !(x >= 0.0 && x < 1e15 && x as u64 as f64 == x) { return number_to_string(x).bytes().fold(h, hash_byte); }
    let (mut n, mut d, mut k) = (x as u64, [0u8; 16], 16);
    loop { k -= 1; d[k] = b'0' + (n % 10) as u8; n /= 10; if n == 0 { break; } }
    d[k..].iter().fold(h, |h, &b| hash_byte(h, b))
}
fn taste_head(id: f64, h: f64) -> u32 {
    let head = b"fl:".iter().fold(2166136261, |h, &b| hash_byte(h, b));
    hash_byte(hash_number(hash_byte(hash_number(head, id), b':'), h), b':')
}
fn taste_at(head: u32, block_idx: usize) -> f64 {
    let mut h = hash_number(head, block_idx as f64);
    h ^= h >> 16; h = h.wrapping_mul(2246822507);
    h ^= h >> 13; h = h.wrapping_mul(3266489909);
    h ^= h >> 16;
    super::tenantmkt::gumbel(h as f64 / 4294967296.0)
}
/// The listing a tour's draw falls on: the first at which `u`, less the weights up to it one by one, is not above nought (or
/// the last). `on`: the listing at a place of the list, none where the tour leaves it out.
fn pick_walk(n: usize, on: impl Fn(usize) -> Option<usize>, weights: &[f64], mut u: f64) -> usize {
    let mut last = 0;
    for k in (0..n).filter_map(on) { u -= weights[k]; if u <= 0.0 { return k; } last = k; }
    last
}
/// A shortlist's draws from a list, each listing kept in `seen` once: `pick_walk` read off the weights' running sums (`cum`,
/// a listing left out adding nothing; `even`: no weight is below nought). The walk and the sums each round off less than a
/// bit a listing of the whole weight, so a draw further than `near` from the sums on either side of a listing falls on that
/// listing in both; a closer one is walked.
fn draw_shortlist(R: &mut Rand, seen: &mut Vec<usize>, cum: &[f64], on: impl Fn(usize) -> Option<usize>, weights: &[f64], even: bool) {
    let whole = cum[cum.len() - 1];
    let near = whole * cum.len() as f64 * 1e-15;
    for _ in 0..SHORTLIST {
        let u = R.u() * whole;
        let k = cum.partition_point(|c| *c < u);
        let sure = even && k < cum.len() && cum[k] - u > near && (k == 0 || u - cum[k - 1] > near);
        let x = if sure { on(k).expect("a listing that adds to the sum is on the list") } else { pick_walk(cum.len(), &on, weights, u) };
        debug_assert_eq!(x, pick_walk(cum.len(), &on, weights, u));
        if !seen.contains(&x) { seen.push(x); }
    }
}
/// Each mainland row represents several households with staggered lease ends.
/// Count the very same cohort when it first looks and when its leases end.
fn mainland_due(m: f64, id: f64, weight: f64) -> f64 {
    let ph = id % LEASE_M;
    ((m + ph + 1.0) * weight / LEASE_M).floor() - ((m + ph) * weight / LEASE_M).floor()
}

/// The first of the two notice-month searches. A flat empty or turning now
/// can be ready next month. A sitting tenant's notice alone is too early.
/// Several households can see the same flat. None has reserved it.
fn advance_tours(R: &mut Rand, r: &Reg, a: &Cols, gone: &Marks, m: f64, listings: &[(usize, f64, f64)]) -> Option<Vec<FlatTour>> {
    let weights: Vec<_> = listings.iter().map(|x| x.2).collect();
    let mut tours = Vec::new();
    let mut cum = Vec::with_capacity(listings.len());
    let mut seen = Vec::with_capacity(SHORTLIST);
    for i in 0..n_of(r) {
        if gone.get(i) { continue; }
        let id = a.id.get(i);
        let within = a.ten.get(i) == TEN_RENT;
        let n = if within && a.renew.get(i) < 0.0 && a.leaseEnd.get(i) == m + 1.0 { 1 }
            else if a.ten.get(i) == TEN_MAINLAND { mainland_due(m + 1.0, id, a.wt.get(i) / r.wIsland.0) as usize }
            else { continue };
        if n == 0 { continue; }
        let screen = SCREEN * verified_pay(a, i) / 12.0;
        if !(screen > 0.0) { continue; }
        let mut w = 0.0;
        cum.clear();
        for &(_, face, weight) in listings {
            if face <= screen { w += weight; }
            cum.push(w);
        }
        if !(w > 0.0) { continue; }
        let mut blocks = Vec::with_capacity(n);
        for _ in 0..n {
            seen.clear();
            draw_shortlist(R, &mut seen, &cum, |k| (listings[k].1 <= screen).then_some(k), &weights, true);
            blocks.push(seen.iter().map(|&k| JsNum(listings[k].0 as f64)).collect());
        }
        tours.push(FlatTour { id: JsNum(id), within, blocks });
    }
    (!tours.is_empty()).then_some(tours)
}

fn lend_pay(a: &Cols, i: usize) -> f64 {
    let k = |e: f64| is_working(e) || e == EMP_RETIRED;
    (if k(a.emp1.get(i)) { a.wage1.get(i) } else { 0.0 }) + (if k(a.emp2.get(i)) { a.wage2.get(i) } else { 0.0 })
}
fn screened(median: f64, rent_mo: f64, mut z: impl FnMut(usize) -> f64) -> f64 {
    let mut best = 0.0;
    for k in 0..SCREEN_TRIES {
        let income = median * exp(T::INCOME_SIGMA * z(k));
        if (12.0 * rent_mo) / income <= SCREEN { return income; }
        best = max(best, income);
    }
    best
}
fn alike(a: &Cols, i: usize, j: usize) -> bool {
    (a.age.get(i) - a.age.get(j)).abs() <= 5.0 && a.adults.get(i) == a.adults.get(j) && a.partner.get(i) == a.partner.get(j)
        && (a.kids.get(i) > 0.0) == (a.kids.get(j) > 0.0)
}
fn erf(x: f64) -> f64 {
    let t = 1.0 / (1.0 + 0.3275911 * x.abs());
    let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
    if x >= 0.0 { y } else { -y }
}
fn norm_cdf(z: f64) -> f64 { 0.5 * (1.0 + erf(z / std::f64::consts::SQRT_2)) }
fn norm_inv(p: f64) -> f64 {
    if !(p > 0.0) { return -8.0; }
    if !(p < 1.0) { return 8.0; }
    let (mut lo, mut hi) = (-8.0, 8.0);
    for _ in 0..48 { let mid = (lo + hi) / 2.0; if norm_cdf(mid) < p { lo = mid; } else { hi = mid; } }
    (lo + hi) / 2.0
}

// ---------------------------------------------------------------- the month's context
/// A household that left one of the player's blocks this month, for its cause (`noteOut`).
struct OutNote { reason: usize, n: Vec<(String, f64)>, t: String, cause: Option<f64> }
/// A block's door this month: the guest cards (`x`, log over its market rent), its flats to let (`u`), the budgets still to settle (`h`) and its ask over market (`a`).
struct Door { x: Vec<f64>, u: f64, h: Vec<f64>, a: f64, n: f64 }
/// What households.ts keeps beside the register for the month (`CTX`, `HELD`, `MINE`, `OUTS`, `DOORS`, `SETTLING`).
struct Mo {
    R: Rand,
    x: X,
    settling: bool,
    /// CTX: the month's average island rent, once it is known
    ctx: Option<f64>,
    /// CTX.q: each block's flat against the island's typical flat (Block.q), by block index
    qby: Vec<f64>,
    /// HELD: the renters across the water at the month's first room check, and the signings then
    held: Option<(f64, f64)>,
    mine: HashSet<String>,
    outs: Option<(Vec<String>, HashMap<String, Vec<OutNote>>)>,
    doors: Option<(Vec<usize>, HashMap<usize, Door>)>,
    own_move_yr: [f64; 6],
    /// The rows whose own columns (their weight aside) another household's turn has written in the households' loop:
    /// what was worked out ahead for one (`money_month`) no longer holds.
    stirred: Marks,
    /// households.ts FREED: the rent each block's households' free weeks let them off this month, by block index
    freed: HashMap<usize, f64>,
}

type Detail<'d> = Box<dyn FnOnce(&mut GameState) -> (Vec<(String, f64)>, String, Option<f64>) + 'd>;
/// `noteOut`: one household out of an island flat, by reason (and, out of one of the player's blocks, its cause).
fn note_out(mo: &mut Mo, s: &mut GameState, r: &mut Reg, a: &Cols, i: usize, reason: &str, detail: Option<Detail>) {
    let w = a.wt.get(i);
    let ri = reason_ix(reason);
    {
        let out = r.flow.out.get_or_insert_with(zero_out);
        let v = out.get(reason).map_or(0.0, |x| x.0);
        out.set(reason, JsNum(v + w));
    }
    let blk = a.blk.get(i);
    let bbl = if blk >= 0.0 { r.blocks.get(blk as usize) } else { None };
    let Some(bbl) = bbl.filter(|b| mo.mine.contains(*b)).cloned() else { return };
    let Some((order, by)) = mo.outs.as_mut() else { return };
    if !by.contains_key(&bbl) { order.push(bbl.clone()); by.insert(bbl.clone(), Vec::new()); }
    let len = by[&bbl].len();
    let note = if len < 6 {
        match detail { Some(d) => { let (n, t, cause) = d(s); OutNote { reason: ri, n, t, cause } } None => OutNote { reason: ri, n: Vec::new(), t: "A household moved out".into(), cause: None } }
    } else { OutNote { reason: ri, n: Vec::new(), t: String::new(), cause: None } };
    mo.outs.as_mut().unwrap().1.get_mut(&bbl).unwrap().push(note);
}
fn zero_out() -> JsMap<JsNum> { let mut m = JsMap::new(); for k in MOVE_REASONS { m.set(k, JsNum(0.0)); } m }
fn zero_cat() -> JsMap<JsNum> { let mut m = JsMap::new(); for k in SPEND_CATS { m.set(k, JsNum(0.0)); } m }
fn nv(pairs: &[(&str, f64)]) -> Vec<(String, f64)> { pairs.iter().map(|(k, v)| (k.to_string(), *v)).collect() }
fn fmt0(x: f64) -> String { to_locale_string(round(x)) }

// ---------------------------------------------------------------- the register grows
/// Room for `need` rows: the columns double, also in the middle of a month whose town grows by more than the room it set
/// aside (one row in sixteen and 64).
fn ensure_cap(r: &mut Reg, a: &mut Cols, need: usize) {
    let cap0 = r.cap.0 as usize;
    if need <= cap0 { return; }
    let mut cap = cap0.max(64);
    while cap < need { cap *= 2; }
    let n = n_of(r);
    for c in cols!(a) { c.fit(n, cap); }
    r.cap = JsNum(cap as f64);
}
/// The room a month of `n` households sets aside for the ones it adds.
fn room_for(n: usize) -> usize {
    #[cfg(test)]
    if tests::NO_ROOM.get() { return n; }
    n + 64 + (n >> 4)
}
fn add_agent(r: &mut Reg, a: &mut Cols) -> usize {
    ensure_cap(r, a, n_of(r) + 1);
    let i = n_of(r);
    r.n = JsNum(r.n.0 + 1.0);
    zero_row(a, i);
    a.id.set(i, r.nextId.0); r.nextId = JsNum(r.nextId.0 + 1.0);
    a.blk.set(i, -1.0); a.emp1.set(i, EMP_NONE); a.emp2.set(i, EMP_NONE); a.emp3.set(i, EMP_NONE);
    a.ind1.set(i, IND_NONE); a.ind2.set(i, IND_NONE); a.ind3.set(i, IND_NONE);
    a.taste.set(i, f64::NAN); a.bufM.set(i, f64::NAN); a.own.set(i, f64::NAN); a.tasteB.set(i, f64::NAN);
    i
}
/// A row copied whole into a new agent (`for (const k of FIELD_NAMES) a[k][i] = a[k][j]`), with its own id.
fn clone_agent(r: &mut Reg, a: &mut Cols, from: usize) -> usize {
    let c = add_agent(r, a);
    copy_row(a, c, from);
    a.id.set(c, r.nextId.0); r.nextId = JsNum(r.nextId.0 + 1.0);
    c
}
fn draw_partner(R: &mut Rand, a: &mut Cols, i: usize) {
    let p = if a.adults.get(i) >= 2.0 && R.u() < 0.75 { 1.0 } else { 0.0 };
    a.partner.set(i, p);
    let age = a.age.get(i);
    let o = if others_of(a, i) > 0.0 {
        if age >= 38.0 { max(18.0, age - 20.0 - (R.u() * 13.0).floor()) } else { max(18.0, age - 3.0 + (R.u() * 7.0).floor()) }
    } else { 0.0 };
    a.oAge.set(i, o);
}
fn draw_kid_ages(R: &mut Rand, a: &mut Cols, i: usize) {
    if !(a.kids.get(i) > 0.0) { a.kOld.set(i, 0.0); a.kYoung.set(i, 0.0); return; }
    let span = max(0.0, min(ADULT_AT - 1.0, a.age.get(i) - 18.0));
    a.kOld.set(i, (R.u() * (span + 1.0)).floor());
    let y = max(0.0, round(a.kOld.get(i) - SIB_GAP * (a.kids.get(i) - 1.0)));
    a.kYoung.set(i, y);
}
/// Children in the average household as `fill_people` deals them: what City Hall counts on before the register is grown.
pub(super) fn kids_per_household() -> f64 {
    let kids: f64 = KIDS.iter().enumerate().map(|(n, p)| n as f64 * p).sum();
    let with: f64 = (0..AGE_RENT.len()).map(|b| {
        let (lo, hi) = (AGE_LO[b] as i32, AGE_HI[b] as i32);
        AGE_RENT[b] * (lo..=hi).filter(|a| (20..60).contains(a)).count() as f64 / (hi - lo + 1) as f64
    }).sum();
    with * kids
}
fn fill_people(R: &mut Rand, a: &mut Cols, i: usize, age_p: &[f64], income: f64, unemp: f64, pension: f64) {
    let band = pick(R, age_p);
    let age = AGE_LO[band] + (R.u() * (AGE_HI[band] - AGE_LO[band] + 1.0)).floor();
    a.age.set(i, age);
    let ad = 1.0 + pick(R, &ADULTS) as f64;
    a.adults.set(i, ad);
    draw_partner(R, a, i);
    let kids = if a.age.get(i) >= 20.0 && a.age.get(i) < 60.0 { pick(R, &KIDS) as f64 } else { 0.0 };
    a.kids.set(i, kids);
    draw_kid_ages(R, a, i);
    fn job(R: &mut Rand, emp: &mut Col<i32>, un: &mut Col<u16>, i: usize, unemp: f64) {
        emp.set(i, if R.u() < unemp { EMP_UNEMP } else { EMP_OTHER });
        if emp.get(i) == EMP_UNEMP { un.set(i, 1.0 + (R.u() * 10.0).floor()); }
    }
    let works = R.u() < lf_age(a.age.get(i));
    let other = others_of(a, i) > 0.0 && R.u() < OTHER_LF;
    if !works {
        a.emp1.set(i, EMP_RETIRED); a.wage1.set(i, income * pension);
        if other { a.wage3.set(i, income * 0.4); job(R, &mut a.emp3, &mut a.un3, i, unemp); }
        return;
    }
    let two = a.partner.get(i) == 1.0 && R.u() < 0.70 * lf_age(a.age.get(i));
    if two { job(R, &mut a.emp2, &mut a.un2, i, unemp); }
    if other { job(R, &mut a.emp3, &mut a.un3, i, unemp); }
    job(R, &mut a.emp1, &mut a.un1, i, unemp);
    let w1 = income * pay_share(a, i, 0);
    a.wage1.set(i, w1);
    let w2 = if two { income * pay_share(a, i, 1) } else { 0.0 };
    a.wage2.set(i, w2);
    let w3 = if other { income * pay_share(a, i, 2) } else { 0.0 };
    a.wage3.set(i, w3);
}
fn fill_money(R: &mut Rand, a: &mut Cols, i: usize, income: f64, owner: bool, x: &X) {
    let mo = income / 12.0;
    let sav = mo * exp(log(if owner { 3.0 } else { 1.5 }) + 1.1 * R.n());
    a.sav.set(i, sav);
    let cr = max(0.0, min(3.0, ((if owner { 0.8 } else { 1.4 }) + 1.1 * R.u() + 0.5 * R.n()).floor()));
    a.credit.set(i, cr);
    let d = if R.u() < 0.5 { income * 0.15 * exp(0.8 * R.n()) } else { 0.0 };
    a.debt.set(i, d);
    let cap = min(a.debt.get(i), CARD_LIMIT[a.credit.get(i) as usize] * income * 1.2);
    a.debt.set(i, cap);
    a.debtRate.set(i, x.short + CARD_SPREAD[a.credit.get(i) as usize]);
    a.clean.set(i, (R.u() * 36.0).floor());
    a.yperm.set(i, mo * (1.0 - tax_rate(income, x)));
    let y = a.yperm.get(i);
    a.bufM.set(i, if y > 0.0 { a.sav.get(i) / y } else { f64::NAN });
}

// ---------------------------------------------------------------- owning
/// `std` is what the standard new house sells for and `cost` what it costs to build, land and the builder's margin with it; a starter home is
/// `STARTER` of either.
struct HomeMkt { std: f64, starter: f64, cost: f64, rate: f64, amort: f64, uc_mo: f64 }
fn home_market(x: &X) -> HomeMkt {
    let std = fundamental_home_psf(x) * T::REF_HOME_SF;
    let (starter, rate) = (STARTER * std, mortgage_rate(x));
    let mo = rate / 12.0;
    let amort = if mo > 0.0 { mo / (1.0 - pow(1.0 + mo, -360.0)) } else { 1.0 / 360.0 };
    let g_exp = x.infl_exp.unwrap_or(0.02) + 0.3 * max(-0.03, min(0.05, x.hpi_g3.unwrap_or(0.0)));
    let uc = max(0.035, rate + T::TAX_INS + MAINT - g_exp);
    HomeMkt { std, starter, cost: T::REF_HOME_PRICE * x.cost_idx, rate, amort, uc_mo: (starter * uc) / 12.0 }
}
fn lender_takes(a: &Cols, i: usize, H: &HomeMkt) -> bool {
    if a.age.get(i) >= 75.0 || a.credit.get(i) >= 3.0 || a.owed.get(i) > 0.0 { return false; }
    let inc = lend_pay(a, i);
    if !(inc > 0.0) { return false; }
    let P = H.starter;
    P * (1.0 - DOWN_FIRST) * H.amort + (T::TAX_INS / 12.0) * P <= (T::DTI * inc) / 12.0
}
fn buy_check(a: &Cols, i: usize, H: &HomeMkt, rent_mo: f64) -> Option<f64> {
    if !lender_takes(a, i, H) { return None; }
    if a.sav.get(i) < (DOWN_FIRST + CLOSING) * H.starter { return None; }
    Some(log(H.uc_mo / max(1.0, rent_mo)))
}
/// the quality of an island renter's flat (Block.q), 1 across the water or outside a month's tick (households.ts `qOf`)
fn q_of(mo: &Mo, a: &Cols, i: usize) -> f64 {
    if a.ten.get(i) != TEN_RENT || mo.ctx.is_none() { return 1.0; }
    let bi = a.blk.get(i);
    if bi >= 0.0 { mo.qby.get(bi as usize).copied().unwrap_or(1.0) } else { 1.0 }
}
fn buy_rent(mo: &Mo, r: &Reg, a: &Cols, i: usize, rent_mo: f64) -> f64 {
    if a.ten.get(i) != TEN_RENT || !(r.mainRent.0 > 0.0) { return rent_mo; }
    let main = min(rent_mo, main_rent_for(r, a, i));
    if r.locMu.is_none() || a.taste.get(i).is_nan() || mo.ctx.is_none() { return main; }
    min(main, (rent_mo / q_of(mo, a, i)) * main_comparable(r, a, i) / island_bid(r, a, i, &mo.x))
}
fn plans_to_buy(mo: &Mo, r: &Reg, a: &Cols, i: usize, H: &HomeMkt) -> bool {
    let t = a.ten.get(i);
    if (t != TEN_RENT && t != TEN_MAINLAND) || r.ownMu.is_none() || !lender_takes(a, i, H) { return false; }
    log(H.uc_mo / max(1.0, buy_rent(mo, r, a, i, a.rent.get(i)))) <= r.ownMu.unwrap().0
}
/// The most a lender and its savings let a first-time buyer pay.
fn most_for_a_home(a: &Cols, i: usize, H: &HomeMkt) -> f64 {
    min(((T::DTI * lend_pay(a, i)) / 12.0) / ((1.0 - DOWN_FIRST) * H.amort + T::TAX_INS / 12.0), a.sav.get(i) / (DOWN_FIRST + CLOSING))
}
fn buy_home(r: &mut Reg, a: &mut Cols, i: usize, H: &HomeMkt, m: f64) {
    let P = max(H.starter, min(H.std, most_for_a_home(a, i, H)));
    buy_at(r, a, i, H, P, m);
}
/// Is there a home for a buyer to buy? (From the day the game opens. Homes were bought with none for sale.)
fn any_for_sale(r: &Reg, m: f64) -> bool { m < 0.0 || or(r.resale, 0.0) > 0.0 }
/// One leaves the market at the price it fetched, which the builders read (`tick_mainland`). A row of the register stands for many households, so
/// a month's last buyer can take a few more than were left: they come off the next month's.
fn take_home(r: &mut Reg, H: &HomeMkt, w: f64, P: f64, m: f64) {
    let had = or(r.resale, 0.0);
    r.resale = Some(JsNum(if m < 0.0 { max(0.0, had - w) } else { had - w }));
    let Some(mk) = r.mk.as_mut().filter(|_| m >= 0.0) else { return };
    if let Some(new) = mk.fresh { mk.fresh = Some(JsNum(if had > 0.0 { new.0 * max(0.0, had - w) / had } else { 0.0 })); }
    if let Some(x) = mk.sold.as_mut().and_then(|v| v.last_mut()) { x.w.0 += w; x.x.0 += w * min(P, H.starter) / (STARTER * H.cost); }
}
fn buy_at(r: &mut Reg, a: &mut Cols, i: usize, H: &HomeMkt, P: f64, m: f64) {
    let inc = lend_pay(a, i);
    r.buyers.get_or_insert_with(Vec::new).push(HomeBuyer { m: JsNum(m), inc: JsNum(inc), w: JsNum(a.wt.get(i)) });
    take_home(r, H, a.wt.get(i), P, m);
    a.sav.add(i, -((DOWN_FIRST + CLOSING) * P));
    if a.ten.get(i) == TEN_DOUBLED { a.disp.set(i, 0.0); }
    a.ten.set(i, TEN_OWN); a.rent.set(i, 0.0); a.blk.set(i, -1.0);
    a.mort.set(i, P * (1.0 - DOWN_FIRST)); a.mortRate.set(i, H.rate);
    let pmt = a.mort.get(i) * H.amort;
    a.mortPmt.set(i, pmt); a.hval.set(i, P);
}
/// WHO OWNED WHERE IT CAME FROM. The nation's households own by age as the opening's do (`OWN_BY_AGE`), and an owner moves away less often
/// than a renter (`MOVE_OWN_M`, `MOVE_RENT_M`): of those who come, as of those who go, this share owned.
fn mover_owned(band: usize) -> f64 { let p = OWN_BY_AGE[band]; p * MOVE_OWN_M / (p * MOVE_OWN_M + (1.0 - p) * MOVE_RENT_M) }
/// What such a household earns: the opening's rule (`seed_household_register`), which has owners the top of their age by pay and by a taste of
/// their own, read the other way round.
fn owner_income(R: &mut Rand, band: usize, x: &X) -> f64 {
    let all = T::INCOME_SIGMA * T::INCOME_SIGMA + 0.8 * 0.8;
    let score = -all.sqrt() * norm_inv(OWN_BY_AGE[band] * R.u());
    median_income(x) * exp(score * T::INCOME_SIGMA * T::INCOME_SIGMA / all + T::INCOME_SIGMA * 0.8 / all.sqrt() * R.n())
}
/// AN OWNER WHO MOVES HERE BUYS HERE, with what its last home left it (`equity`) and a loan on the pay it comes for. It was sent to rent until it
/// had worked here, and then bought as a renter would, if ever: owners left town every month and none came, so owning fell from 62% of
/// the region's households to a third in sixty years (65.9% in the nation, Census HVS), and the rest wanted flats.
fn buy_on_arrival(r: &mut Reg, a: &mut Cols, i: usize, H: &HomeMkt, income: f64, equity: f64, m: f64) -> bool {
    if a.credit.get(i) >= 3.0 { return false; }
    let most = (T::DTI * income / 12.0 + equity * H.amort) / ((1.0 + CLOSING) * H.amort + T::TAX_INS / 12.0);
    let P = min(H.std, min(most, equity / (DOWN_FIRST + CLOSING)));
    if P < H.starter || !any_for_sale(r, m) { return false; }
    let loan = max(0.0, (1.0 + CLOSING) * P - equity);
    r.buyers.get_or_insert_with(Vec::new).push(HomeBuyer { m: JsNum(m), inc: JsNum(income), w: JsNum(a.wt.get(i)) });
    take_home(r, H, a.wt.get(i), P, m);
    a.sav.add(i, max(0.0, equity - (1.0 + CLOSING) * P));
    a.ten.set(i, TEN_OWN); a.rent.set(i, 0.0); a.blk.set(i, -1.0); a.disp.set(i, 0.0);
    a.mort.set(i, loan); a.mortRate.set(i, if loan > 0.0 { H.rate } else { 0.0 });
    a.mortPmt.set(i, loan * H.amort); a.hval.set(i, P);
    true
}
fn solve_own_mu(mo: &Mo, r: &Reg, a: &Cols) -> f64 {
    let H = home_market(&mo.x);
    let mut renters = 0.0;
    let (mut cs, mut ws) = (Vec::new(), Vec::new());
    for i in 0..n_of(r) {
        let (w, t) = (a.wt.get(i), a.ten.get(i));
        if t != TEN_RENT && t != TEN_MAINLAND { continue; }
        renters += w;
        if let Some(c) = buy_check(a, i, &H, buy_rent(mo, r, a, i, a.rent.get(i))) { cs.push(c); ws.push(w); }
    }
    let out = (FIRST_BUY_YR / 12.0) * renters;
    let buys = |mu: f64| { let mut t = 0.0; for k in 0..cs.len() { t += ws[k] * norm_cdf((mu - cs[k]) / OWN_SIGMA); } t / 12.0 };
    let (mut lo, mut hi) = (-6.0, 6.0);
    if buys(hi) < out { return hi; }
    for _ in 0..50 { let mid = (lo + hi) / 2.0; if buys(mid) < out { lo = mid; } else { hi = mid; } }
    (lo + hi) / 2.0
}
fn settle_own_taste(mo: &mut Mo, r: &Reg, a: &mut Cols) {
    let H = home_market(&mo.x);
    let Some(mu) = opt(r.ownMu) else { return };
    for i in 0..n_of(r) {
        let t = a.ten.get(i);
        if t != TEN_RENT && t != TEN_MAINLAND { continue; }
        let Some(c) = buy_check(a, i, &H, buy_rent(mo, r, a, i, a.rent.get(i))) else { continue };
        let top = norm_cdf((c - mu) / OWN_SIGMA);
        let v = norm_inv(mo.R.u() * top);
        a.own.set(i, v);
    }
}
/// Infer the opening island premium from observed leases net of the crossing
/// saved by those renters. Never solve for a head count or create a waiting list.
/// Existing towns keep their original estimate, as with the other opening prices.
fn opening_premium(mo: &Mo, r: &Reg, a: &Cols, rent_of: &dyn Fn(&Cols, usize) -> f64) -> f64 {
    let (mut paid, mut homes) = (0.0, 0.0);
    for i in 0..n_of(r) {
        if a.ten.get(i) != TEN_RENT { continue; }
        let w = a.wt.get(i);
        paid += w * (rent_of(a, i) - commute_saving(a, i, &mo.x));
        homes += w;
    }
    if paid > 0.0 && homes > 0.0 { log(paid / (homes * main_like(r))) } else { 0.0 }
}
/// The opening leases were signed before the register existed. An incumbent
/// has already chosen this rent over moving across the water. Keep its rank
/// within the part of the taste distribution consistent with that choice
/// (inverse transform for a truncated normal, as in settle_own_taste).
/// A mainland lease tells us nothing about which island flats were available.
/// No preferences change after this first reading in the opening settlement.
fn opening_renter_taste(taste: f64, premium: f64, rent: f64, bill: f64, extra: f64) -> f64 {
    let required = rent * exp(-MOVE_LOG) - extra;
    if !(required > 0.0 && bill > 0.0) { return taste; }
    let lower = norm_cdf((log(required / bill) - premium) / LOC_SIGMA);
    let rank = norm_cdf(taste / LOC_SIGMA);
    LOC_SIGMA * norm_inv(lower + rank * (1.0 - lower))
}
/// A comparator's number as `Array.prototype.sort` reads it (NaN and 0 keep the order; the sort is stable).
fn js_cmp(d: f64) -> std::cmp::Ordering {
    if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal }
}

/// A list of rows (rising) and a number for each (never NaN), the largest number first and ties in the list's order: put
/// in order a part at a time as they are asked for, since who asks often stops long before the last.
struct Largest { v: Vec<(usize, f64)>, at: usize, sorted: usize }
impl Largest {
    fn of(v: Vec<(usize, f64)>) -> Largest {
        debug_assert!(v.windows(2).all(|p| p[0].0 < p[1].0) && v.iter().all(|x| !x.1.is_nan()));
        Largest { v, at: 0, sorted: 0 }
    }
}
impl Iterator for Largest {
    type Item = (usize, f64);
    fn next(&mut self) -> Option<(usize, f64)> {
        if self.at == self.sorted {
            let first = |p: &(usize, f64), q: &(usize, f64)| js_cmp(q.1 - p.1).then(p.0.cmp(&q.0));
            let left = &mut self.v[self.at..];
            let n = left.len().min(512 + 2 * self.at);
            if n < left.len() { left.select_nth_unstable_by(n, first); }
            left[..n].sort_unstable_by(first);
            self.sorted += n;
        }
        let x = self.v.get(self.at).copied();
        self.at += 1;
        x
    }
}

// ---------------------------------------------------------------- renting across the water
fn main_will(a: &Cols, i: usize) -> Option<f64> {
    let inc = verified_pay(a, i);
    if !(inc > 0.0) { return None; }
    Some((T::HH_RENT_SHARE0 * inc) / 12.0)
}
// The same income and posted prices choose the alternative and the lease.
// Only the actual lease receives the household's rent limit.
fn main_asking_rent(r: &Reg, will: f64) -> (usize, f64) {
    if will < r.mainRent.0 {
        if let Some(mk) = r.mk.as_ref() {
            if let Some(older) = mk.aB.as_ref().filter(|v| !v.is_empty()) {
                let tier = older.iter().position(|p| p.0 <= will).unwrap_or(older.len() - 1);
                return (tier + 1, older[tier].0);
            }
            if let Some(b) = mk.askB.filter(|v| truthy(v.0)) { return (1, b.0); }
        }
    }
    (0, r.mainRent.0)
}
fn main_rent_for(r: &Reg, a: &Cols, i: usize) -> f64 {
    let pay = pay_of(a, i);
    let (_, going) = main_asking_rent(r, main_will(a, i).unwrap_or(0.0));
    if pay > 0.0 { min(going, (SCREEN * pay) / 12.0) } else { going }
}
fn sign_mainland(r: &mut Reg, a: &Cols, i: usize) -> f64 {
    if let Some(mk) = r.mk.as_mut() { mk.signed = JsNum(mk.signed.0 + a.wt.get(i)); }
    main_rent_for(r, a, i)
}
fn rent_or_double(mo: &mut Mo, r: &mut Reg, a: &mut Cols, i: usize) -> bool {
    if main_has_room(mo, r, a, i) {
        a.ten.set(i, TEN_MAINLAND); a.blk.set(i, -1.0);
        let v = sign_mainland(r, a, i);
        a.rent.set(i, v);
        return true;
    }
    a.ten.set(i, TEN_DOUBLED); a.rent.set(i, 0.0); a.blk.set(i, -1.0); a.disp.set(i, 1.0);
    false
}
fn ready_to_rent(r: &Reg, a: &Cols, i: usize) -> bool {
    a.ten.get(i) == TEN_DOUBLED && lend_pay(a, i) > 0.0 && (a.disp.get(i) == 1.0 || a.sav.get(i) > 3.0 * main_rent_for(r, a, i))
}
fn main_has_room(mo: &mut Mo, r: &Reg, a: &Cols, i: usize) -> bool { main_room_for(mo, r, a, a.wt.get(i)) }
fn main_room_for(mo: &mut Mo, r: &Reg, a: &Cols, w: f64) -> bool {
    let Some(mk) = r.mk.as_ref() else { return true };
    let base = match mo.held {
        Some(b) => b,
        None => {
            // households.ts: the renters across the water as they stand (the register's columns are always here;
            // the TypeScript's `else held = mk.occ` is for a register without them). Until 2026-12-14 that `else`
            // bound to the inner `if` and reset the count at every other row (RUST_PORT_PLAN.md, the findings kept).
            let mut held = 0.0;
            for i in 0..n_of(r) { if a.ten.get(i) == TEN_MAINLAND { held += a.wt.get(i); } }
            let b = (held, mk.signed.0);
            mo.held = Some(b);
            b
        }
    };
    base.0 + (mk.signed.0 - base.1) + w <= mk.homes.0 + or(mk.homesB, 0.0) - or(mk.idle, 0.0)
}

// ---------------------------------------------------------------- the region's rented homes
const OLDER: usize = OLDER_TIERS;
struct Bid { i: i64, w: f64, wt: f64, renter: bool }
fn tick_mainland(mo: &mut Mo, r: &mut Reg, a: &mut Cols, cost: f64, cap: f64, m: f64) {
    let n = n_of(r);
    let mut opening = false;
    let (mut occ, mut owned, mut households) = (0.0, 0.0, 0.0);
    for i in 0..n { let (t, w) = (a.ten.get(i), a.wt.get(i)); if t != TEN_RENT { households += w; } if t == TEN_MAINLAND { occ += w; } else if t == TEN_OWN { owned += w; } }
    if r.mk.is_none() {
        let (mut occ_a, mut occ_b) = (0.0, 0.0);
        let main = r.mainRent.0;
        for i in 0..n {
            if a.ten.get(i) != TEN_MAINLAND { continue; }
            if a.rent.get(i) < main * 0.999 { occ_b += a.wt.get(i); } else { occ_a += a.wt.get(i); }
        }
        let mut by_rent: Vec<(usize, f64, f64)> = Vec::new();
        for i in 0..n { if a.ten.get(i) == TEN_MAINLAND && a.rent.get(i) < main * 0.999 { by_rent.push((i, a.rent.get(i), a.wt.get(i))); } }
        by_rent.sort_by(|p, q| js_cmp(q.1 - p.1));
        let v = 1.0 - tab(T::OPENING_VAC, "multifamily");
        let (mut hB, mut aB): (Vec<f64>, Vec<f64>) = (Vec::new(), Vec::new());
        let (mut acc, mut k) = (0.0, 0usize);
        for tr in 0..OLDER {
            let lo = k;
            let cut = occ_b * (tr + 1) as f64 / OLDER as f64;
            let mut w = 0.0;
            while k < by_rent.len() && (acc < cut || tr == OLDER - 1) { acc += by_rent[k].2; w += by_rent[k].2; k += 1; }
            let (mut mid, mut wm) = (lo, 0.0);
            while (mid as i64) < k as i64 - 1 && wm + by_rent[mid].2 < w / 2.0 { wm += by_rent[mid].2; mid += 1; }
            let ask = if k > lo { by_rent[mid].1 } else if tr >= 1 { aB[tr - 1] } else { main };
            for j in lo..k { if a.rent.get(by_rent[j].0) > ask { a.rent.set(by_rent[j].0, ask); } }
            hB.push(w / v); aB.push(ask);
        }
        let ab1 = *aB.get(1).unwrap_or(&aB[0]);
        let js = |v: &Vec<f64>| v.iter().map(|x| JsNum(*x)).collect::<Vec<_>>();
        r.mk = Some(HouseholdRegisterMk {
            homes: JsNum(occ_a / v), homes0: JsNum(occ_a / v), ask0: JsNum(main), cap0: JsNum(cap), cost0: JsNum(cost), occ: JsNum(occ),
            roll: flat_roll0(), pipe: Vec::new(), cards: Vec::new(), signed: JsNum(0.0), ask12: None, turn: None, idle: None,
            homesB: Some(JsNum(occ_b / v)), askB: Some(JsNum(ab1)), askB0: Some(JsNum(ab1)), homeValue: None, homeCost: None,
            pencil: None, pencil0: None, homesB0: None, fresh: None, sold: None, queue: None, hB: Some(js(&hB)), aB: Some(js(&aB)), aB0: Some(js(&aB)),
        });
        opening = true;
    }
    let main_rent0 = r.mainRent.0;
    let asks0: Vec<f64> = r.mk.as_ref().unwrap().aB.iter().flatten().map(|x| x.0).collect();
    {
        let mk = r.mk.as_mut().unwrap();
        if mk.homesB.is_none() { mk.homesB = Some(JsNum(0.0)); }
        if mk.askB.is_none() { mk.askB = Some(JsNum(main_rent0 * 0.6)); }
        if mk.askB0.is_none() { mk.askB0 = Some(JsNum(mk.ask0.0 * 0.6)); }
        if mk.hB.as_ref().map_or(true, |h| h.len() != OLDER) {
            mk.hB = Some(vec![JsNum(mk.homesB.unwrap().0 / OLDER as f64); OLDER]);
            mk.aB = Some(vec![mk.askB.unwrap(); OLDER]);
            mk.aB0 = Some(vec![mk.askB0.unwrap(); OLDER]);
        }
        // A FINISHED HOME GOES UP FOR SALE, and who pays most for it lives in it or lets it (`tick_tenure`). Every one was a rental, in a nation
        // where three in four are built for their owners (75.5% of those finished 2000 to 2024, Census NRC), so no owner ever had a new
        // home to buy, and as owners sold up and left the rest had to rent.
        while !mk.pipe.is_empty() && mk.pipe[0].m.0 <= m {
            let p = mk.pipe.remove(0);
            if m < 0.0 { mk.homes = JsNum(mk.homes.0 + p.n.0); continue; }
            let listed = or(r.resale, 0.0) + p.n.0;
            r.resale = Some(JsNum(listed)); mk.fresh = Some(JsNum(min(or(mk.fresh, 0.0) + p.n.0, max(0.0, listed))));
        }
        let hB = mk.hB.as_mut().unwrap();
        for tr in (0..OLDER).rev() {
            let from = if tr == 0 { mk.homes.0 } else { hB[tr - 1].0 };
            let f = from * FILTER_YR / 12.0;
            if tr == 0 { mk.homes = JsNum(mk.homes.0 - f); } else { hB[tr - 1] = JsNum(hB[tr - 1].0 - f); }
            hB[tr] = JsNum(hB[tr].0 + f);
        }
        let sum = hB.iter().fold(0.0, |x, y| x + y.0);
        mk.homesB = Some(JsNum(sum));
    }
    let (idle, on_market, room_a, room_b, price_a, price_t) = {
        let mk = r.mk.as_mut().unwrap();
        let out = max(0.0, mk.occ.0 + mk.signed.0 - occ);
        let turning = mk.turn.get_or_insert_with(Vec::new);
        turning.push(JsNum(out + occ * RENTER_MOVE_YR / 12.0));
        while turning.len() as f64 > (MAKE_READY_M + MARKET_M).ceil() + 1.0 { turning.remove(0); }
        let (mut idle, mut on_market) = (0.0, 0.0);
        for k in 0..turning.len() {
            let t = turning[turning.len() - 1 - k].0;
            idle += t * max(0.0, min(1.0, MAKE_READY_M - k as f64));
            on_market += t * max(0.0, min(1.0, MAKE_READY_M + MARKET_M - k as f64));
        }
        mk.idle = Some(JsNum(idle));
        let hb = mk.homesB.unwrap().0;
        let all = mk.homes.0 + hb;
        let room_a = max(0.0, mk.homes.0 - idle * mk.homes.0 / max(1.0, all));
        let room_b = max(0.0, hb - idle * hb / max(1.0, all));
        let price_a = max(0.0, mk.homes.0 - on_market * mk.homes.0 / max(1.0, all));
        let price_t: Vec<f64> = mk.hB.as_ref().unwrap().iter().map(|h| max(0.0, h.0 - on_market * h.0 / max(1.0, all))).collect();
        (idle, on_market, room_a, room_b, price_a, price_t)
    };
    let _ = idle;
    let mut bid: Vec<Bid> = Vec::new();
    for i in 0..n {
        let renter = a.ten.get(i) == TEN_MAINLAND;
        if !renter && !ready_to_rent(r, a, i) { continue; }
        match main_will(a, i) {
            None => { if renter { bid.push(Bid { i: i as i64, w: 0.0, wt: a.wt.get(i), renter }); } }
            Some(w) => bid.push(Bid { i: i as i64, w, wt: a.wt.get(i), renter }),
        }
    }
    {
        let mk = r.mk.as_mut().unwrap();
        let keep = max(1.0, MARKET_M.ceil());
        let q: Vec<HouseholdRegisterMkQueueItem> = mk.queue.take().unwrap_or_default().into_iter().filter(|q| m - q.m.0 <= keep).collect();
        for x in &q { bid.push(Bid { i: -1, w: x.bid.0, wt: x.w.0, renter: false }); }
        mk.queue = Some(q);
    }
    bid.sort_by(|p, q| js_cmp(q.w - p.w));
    let (cost0, ask0) = { let mk = r.mk.as_ref().unwrap(); (mk.cost0.0, mk.ask0.0) };
    let mut acc = 0.0;
    let mut pA = -1.0;
    let mut pT = [-1.0; OLDER];
    let mut cumT: Vec<f64> = Vec::new();
    { let mut c = price_a; for x in &price_t { c += x; cumT.push(c); } }
    let floor_a = MAIN_OPEX * ask0 * (cost / cost0);
    let (mut last_pos, mut acc_in) = (0.0, 0.0);
    let mut housed: Vec<usize> = Vec::new();
    for b in &bid {
        acc += b.wt;
        if b.i >= 0 { acc_in += b.wt; }
        if b.w > 0.0 { last_pos = b.w; }
        if pA < 0.0 && acc >= price_a { pA = if b.w > 0.0 { b.w } else { last_pos }; }
        for tr in 0..OLDER { if pT[tr] < 0.0 && acc >= cumT[tr] { pT[tr] = if b.w > 0.0 { b.w } else { last_pos }; } }
        // THE HOMES GO TO WHO OFFERS MOST FOR THEM, as the rent they are let at is read: every household looking is in
        // the one line. Only those already renting were held to it, and the homes they lost went to whoever came first
        // in the register, so a town's newcomers, last in it, stayed doubled up for years on pay that would rent one. (From
        // the day the game opens: the two years before it are still lived the old way, so that opening rents stay where they
        // are while the owner has them on hold.)
        if b.i < 0 { continue; }
        let j = b.i as usize;
        if acc_in > room_a + room_b {
            if b.renter { a.ten.set(j, TEN_DOUBLED); a.rent.set(j, 0.0); a.blk.set(j, -1.0); a.disp.set(j, 1.0); occ -= b.wt; }
        } else if !b.renter && m >= 0.0 { a.ten.set(j, TEN_MAINLAND); a.blk.set(j, -1.0); a.disp.set(j, 0.0); occ += b.wt; housed.push(j); }
    }
    mo.held = None;
    let last = last_pos;
    r.mainRent = JsNum(max(floor_a, if pA >= 0.0 { pA } else { last }));
    {
        let main = r.mainRent.0;
        let mk = r.mk.as_mut().unwrap();
        let mut aB: Vec<f64> = mk.aB.as_ref().unwrap().iter().map(|x| x.0).collect();
        let mut aB0: Vec<f64> = mk.aB0.as_ref().unwrap().iter().map(|x| x.0).collect();
        for tr in 0..OLDER {
            let floor_t = MAIN_OPEX * aB0[tr] * (cost / cost0);
            aB[tr] = min(if tr == 0 { main } else { aB[tr - 1] }, max(floor_t, if pT[tr] >= 0.0 { pT[tr] } else { last }));
        }
        mk.askB = Some(JsNum(aB[OLDER / 2]));
        if opening {
            if main > floor_a { mk.ask0 = JsNum(main); }
            for tr in 0..OLDER { if aB[tr] > MAIN_OPEX * aB0[tr] * (cost / cost0) { aB0[tr] = aB[tr]; } }
            mk.askB0 = Some(JsNum(aB0[OLDER / 2]));
        }
        mk.aB = Some(aB.iter().map(|x| JsNum(*x)).collect());
        mk.aB0 = Some(aB0.iter().map(|x| JsNum(*x)).collect());
        // the same homes at last month's rents and at this month's, from the day the game opens
        let (mut was, mut now) = (mk.homes.0 * main_rent0, mk.homes.0 * main);
        for (tr, h) in mk.hB.iter().flatten().enumerate() { was += h.0 * asks0.get(tr).copied().unwrap_or(aB[tr]); now += h.0 * aB[tr]; }
        r.mainLike = Some(JsNum(match opt(r.mainLike) { Some(v) if !opening && r.locMu.is_some() && m >= 0.0 && was > 0.0 => v * now / was, _ => main }));
    }
    if opening { for i in 0..n { if a.ten.get(i) == TEN_MAINLAND { let v = main_rent_for(r, a, i); a.rent.set(i, v); } } }
    for j in housed { let v = main_rent_for(r, a, j); a.rent.set(j, v); }
    let main = r.mainRent.0;
    let mk = r.mk.as_mut().unwrap();
    mk.occ = JsNum(occ); mk.signed = JsNum(0.0); mk.cards = Vec::new();
    let a12 = mk.ask12.get_or_insert_with(Vec::new);
    a12.push(JsNum(main));
    if a12.len() > 12 { a12.remove(0); }
    // THE REGION'S BUILDERS BUILD FOR THE HOUSEHOLDS IT GAINS off the island, less the homes to let that stand empty beyond those between
    // tenants (or more, where there are fewer than that), as new homes needed are counted (households gained, the vacant homes a normal turnover
    // takes, and any shortage there is: Harvard JCHS, McCue 2024), and for more or fewer as a home sells for more or less than one costs to build.
    // The gain and the price are the past year's. (They built to a level set by the rent of the region's best flats against that rent at the
    // opening, so a growing town had to see it climb for ever to house anyone: none for ten years, while the 3% of households living
    // with others became 10%, and each new flat on the island housed the next of them at the going rent.)
    let H = home_market(&mo.x);
    let sold = mk.sold.get_or_insert_with(Vec::new);
    let (w, x) = sold.iter().fold((0.0, 0.0), |t, s| (t.0 + s.w.0, t.1 + s.x.0));
    let pays = if w > 0.0 { x / w } else { H.std / H.cost };
    let to_let = mk.homes.0 + or(mk.homesB, 0.0);
    let homes = owned + or(r.resale, 0.0) + to_let;
    let gained = if m >= 0.0 && sold.len() >= 12 { households - sold[0].hh.0 } else { homes * BUILD_YR };
    if sold.len() >= 12 { sold.remove(0); }
    sold.push(HouseholdRegisterMkSoldItem { w: JsNum(0.0), x: JsNum(0.0), hh: JsNum(households) });
    mk.homeValue = Some(JsNum(pays * STARTER * H.cost)); mk.homeCost = Some(JsNum(STARTER * H.cost)); mk.pencil = Some(JsNum(pays));
    // The two years before the game opens are lived the old way, as opening rents are on hold: what is finished in them is what always was, and
    // a usual year's homes are under way when the game opens.
    let start = if m + MAIN_BUILD_M <= 0.0 { opening_starts(mk, &bid, price_a, floor_a, cost, cap) } else if m < 0.0 { gained / 12.0 } else {
        let empty = to_let - occ - on_market;
        (gained + homes * BUILD_YR * BUILD_ELAST * (pays - 1.0)) / 12.0 - empty / MAIN_BUILD_M
    };
    if m >= 0.0 { mk.pencil0 = None; mk.homesB0 = None; }
    if start > 0.0 { mk.pipe.push(HouseholdRegisterMkPipeItem { m: JsNum(m + MAIN_BUILD_M), n: JsNum(start) }); }
}
/// What was started in the first months of the two years before the opening, on the rent of the region's best flats against that rent when its
/// market was set up. Opening rents were solved with it.
fn opening_starts(mk: &mut HouseholdRegisterMk, bid: &[Bid], price_a: f64, floor_a: f64, cost: f64, cap: f64) -> f64 {
    let a12 = mk.ask12.as_deref().unwrap_or(&[]);
    let ask = a12.iter().fold(0.0, |x, y| x + y.0) / a12.len() as f64;
    let mut piped = 0.0;
    for p in &mk.pipe { piped += p.n.0; }
    let (mut acc_x, mut at_stock, mut last_x) = (0.0, -1.0, 0.0);
    for b in bid { acc_x += b.wt; if b.w > 0.0 { last_x = b.w; } if acc_x >= price_a + piped { at_stock = if b.w > 0.0 { b.w } else { last_x }; break; } }
    let let_at = max(floor_a, if at_stock >= 0.0 { at_stock } else { last_x });
    let value = (12.0 * min(ask, let_at) * (1.0 - MAIN_OPEX)) / max(0.01, cap / 100.0);
    let build = T::SF_PER_HOME * tab(T::HARD_COST_PSF, "multifamily") * tab(T::CONSTRUCTION_TYPE_MULT_3, "multifamily") * cost * (1.0 + T::SOFT_COST) * (1.0 + T::CONTINGENCY);
    let pencil = (value * (1.0 - T::LAND_SHARE_TYPICAL)) / max(1.0, build);
    let (pencil0, older) = (mk.pencil0.get_or_insert(JsNum(pencil)).0, mk.homesB0.get_or_insert(JsNum(or(mk.homesB, 0.0))).0);
    ((mk.homes0.0 + older) * pow(pencil / max(1e-6, pencil0), OPENING_SUPPLY_ELAST) - mk.homes.0 - or(mk.homesB, 0.0) - piped) / MAIN_BUILD_M
}
fn flat_roll0() -> FlatRoll { FlatRoll { occ: JsNum(0.0), vac: None, l: None, mkt: None, w: None, lim: None, ask: None, px: None, ld: None, cq: None, fm: None, fw: None, fr: None, frM: None, lx: None, ln: None } }

// ---------------------------------------------------------------- the island's blocks, as the month reads them
#[derive(Clone)]
struct Block {
    idx: usize, target: f64, let_: f64, unit_sf: f64,
    street: bool, cap_u: Option<f64>, w: Option<f64>, lim_u: Option<f64>, rel: Option<f64>,
    mine: bool, cut: Option<f64>, ins: Option<f64>,
    /// step 6: weeks free on a new lease (`let_` is then the face less them), and a renewal at the face
    fw: Option<f64>, ra: bool,
    /// its flat against the island's typical flat (households.ts Block.q)
    q: Option<f64>,
}
/// households.ts `faceOf`
fn face_of(b: &Block) -> f64 { b.let_ / (1.0 - b.fw.unwrap_or(0.0) / 52.0) }
/// households.ts `freeMonthsOf`
fn free_months_of(b: &Block) -> f64 { (b.fw.unwrap_or(0.0) * 12.0) / 52.0 }
/// streetRolls.ts FREE_WEEKS_MAX / `freeWeeksFor`
const FREE_WEEKS_MAX: f64 = 12.0;
fn free_weeks_for(ask_psf: f64, in_place: Option<f64>) -> f64 {
    let Some(ip) = in_place else { return 0.0 };
    if !(ask_psf > 0.0) || !(ip > ask_psf) { return 0.0; }
    min(FREE_WEEKS_MAX, round(52.0 * (1.0 - ask_psf / ip)))
}
/// streetRolls.ts `inPlacePsf`
fn in_place_psf(l: Option<&[FlatRollLItem]>) -> Option<f64> {
    let (mut sf, mut r) = (0.0, 0.0);
    for x in l.unwrap_or(&[]) { sf += x.sf.0; r += x.sf.0 * x.rent.0; }
    if sf > 0.0 { Some(r / sf) } else { None }
}

// ---------------------------------------------------------------- moving in and out
fn move_in(mo: &mut Mo, r: &mut Reg, a: &mut Cols, b: &Block, m: f64, pool: &[usize], want: &[usize], gone: &mut Marks) {
    let w = r.wIsland.0;
    let mut j: i64 = -1;
    let mut k = 0;
    while k < 16 && !want.is_empty() {
        k += 1;
        let c = want[draw_ix(&mut mo.R, want.len())];
        if gone.get(c) || a.ten.get(c) != TEN_MAINLAND || a.wt.get(c) < w { continue; }
        if wants_island(r, a, c, &mo.x, b.let_, -MOVE_LOG, b.q.unwrap_or(1.0)) { j = c as i64; break; }
    }
    let (mut best_c, mut best_inc): (i64, f64) = (-1, -1.0);
    let mut k = 0;
    while j < 0 && k < SCREEN_TRIES && !pool.is_empty() {
        k += 1;
        let c = pool[draw_ix(&mut mo.R, pool.len())];
        if gone.get(c) || a.ten.get(c) != TEN_MAINLAND || a.wt.get(c) < w { continue; }
        let inc = verified_pay(a, c);
        if inc > 0.0 && (12.0 * b.let_) / inc <= SCREEN { j = c as i64; } else if inc > best_inc { best_inc = inc; best_c = c as i64; }
    }
    if j < 0 { j = best_c; }
    let i = add_agent(r, a);
    if j >= 0 {
        let j = j as usize;
        copy_row(a, i, j);
        a.id.set(i, r.nextId.0); r.nextId = JsNum(r.nextId.0 + 1.0);
        a.wt.add(j, -w);
        if a.wt.get(j) < 1e-6 { gone.set(j, 1); }
    } else {
        let R = &mut mo.R;
        let income = screened(r.renterInc.0 * median_income(&mo.x), b.let_, |_| R.n());
        let unemp = mo.x.unemployment.unwrap_or(0.05);
        fill_people(&mut mo.R, a, i, &AGE_RENT, income, unemp, 1.0);
        fill_money(&mut mo.R, a, i, income, false, &mo.x);
    }
    a.wt.set(i, w); a.ten.set(i, TEN_RENT); a.blk.set(i, b.idx as f64);
    a.rent.set(i, face_of(b)); a.free.set(i, free_months_of(b)); a.leaseEnd.set(i, m + 12.0); a.renew.set(i, 0.0); a.owed.set(i, 0.0); a.arrears.set(i, 0.0);
    r.flow.movedIn = JsNum(r.flow.movedIn.0 + w);
}
// The tour already compared this specific flat with the mainland home
// and checked the landlord's screen. Only the chosen household can sign.
fn let_to(r: &mut Reg, a: &mut Cols, b: &Block, m: f64, c: usize, gone: &mut Marks, w: f64) -> bool {
    if gone.get(c) || !(a.ten.get(c) == TEN_MAINLAND || ready_to_rent(r, a, c)) { return false; }
    let mut donor: i64 = -1;
    if a.wt.get(c) < w {
        let short = w - a.wt.get(c);
        let n = n_of(r);
        let start = ((a.id.get(c) * 7919.0) % (n.max(1) as f64)) as usize;
        let mut any: i64 = -1;
        for q in 0..n {
            let j = (start + q) % n;
            if j == c || gone.get(j) || a.ten.get(j) != TEN_MAINLAND || a.wt.get(j) < short + w { continue; }
            if alike(a, c, j) { donor = j as i64; break; }
            if any < 0 { any = j as i64; }
        }
        if donor < 0 { donor = any; }
        if donor < 0 { return false; }
    }
    let i = clone_agent(r, a, c);
    if donor >= 0 { let d = donor as usize; let x = w - a.wt.get(c); a.wt.add(d, -x); a.wt.set(c, w); }
    a.wt.add(c, -w);
    if a.wt.get(c) < 1e-6 { gone.set(c, 1); }
    a.wt.set(i, w); a.ten.set(i, TEN_RENT); a.blk.set(i, b.idx as f64);
    a.rent.set(i, face_of(b)); a.free.set(i, free_months_of(b)); a.leaseEnd.set(i, m + 12.0); a.renew.set(i, 0.0); a.owed.set(i, 0.0); a.arrears.set(i, 0.0);
    r.flow.movedIn = JsNum(r.flow.movedIn.0 + w);
    true
}
/// `kindOf`: what the head does, as households.ts spells it (`r`, `u`, `n`, or `w` and the industry).
fn kind_of(x: f64, ind: f64) -> (u8, f64) {
    if x == EMP_RETIRED { (b'r', 0.0) } else if x == EMP_UNEMP { (b'u', 0.0) } else if x == EMP_NONE { (b'n', 0.0) } else { (b'w', ind) }
}
fn to_mainland(mo: &mut Mo, r: &mut Reg, a: &mut Cols, i: usize, pool: &[usize], gone: &mut Marks, wants: Option<bool>) {
    gone.set(i, 1);
    r.flow.movedOut = JsNum(r.flow.movedOut.0 + a.wt.get(i));
    let mine = kind_of(a.emp1.get(i), a.ind1.get(i));
    let (mut best, mut rank): (i64, i32) = (-1, 9);
    let mut k = 0;
    while k < 128 && !pool.is_empty() && rank > 0 {
        k += 1;
        let j = pool[draw_ix(&mut mo.R, pool.len())];
        if gone.get(j) || a.ten.get(j) != TEN_MAINLAND || !alike(a, i, j) { continue; }
        let theirs = kind_of(a.emp1.get(j), a.ind1.get(j));
        if theirs.0 != mine.0 { continue; }
        let side = match (wants, mo.ctx) {
            (None, _) | (_, None) => true,
            (Some(wn), Some(let_avg)) => if a.taste.get(j).is_nan() { !wn } else { wants_island(r, a, j, &mo.x, let_avg, -MOVE_LOG, 1.0) == wn },
        };
        let q = (if theirs == mine { 0 } else { 1 }) + (if side { 0 } else { 2 });
        if q < rank { best = j as i64; rank = q; }
    }
    if best >= 0 && main_has_room(mo, r, a, i) {
        if let Some(mk) = r.mk.as_mut() { mk.signed = JsNum(mk.signed.0 + a.wt.get(i)); }
        let w = a.wt.get(i);
        a.wt.add(best as usize, w);
        return;
    }
    gone.set(i, 0);
    rent_or_double(mo, r, a, i);
}
fn tick_tenure(mo: &mut Mo, r: &mut Reg, a: &mut Cols, gone: &mut Marks, H: &HomeMkt, cap: f64, m: f64) {
    let n = gone.len();
    if r.ownMu.is_none() { r.ownMu = Some(JsNum(solve_own_mu(mo, r, a))); }
    let (mut bought, mut sold, mut rebought) = (0.0, 0.0, 0.0);
    for i in 0..n {
        if gone.get(i) { continue; }
        let t = a.ten.get(i);
        if t == TEN_OWN {
            let u = mo.R.u();
            let mv = mo.own_move_yr[age_band(a.age.get(i))] / 12.0;
            let sell_m = SELL_SHARE * mv;
            let rebuy_m = mv - sell_m;
            if u < sell_m && main_has_room(mo, r, a, i) {
                let x = max(0.0, a.hval.get(i) - a.mort.get(i)) * 0.94;
                a.sav.add(i, x);
                a.mort.set(i, 0.0); a.mortPmt.set(i, 0.0); a.hval.set(i, 0.0);
                rent_or_double(mo, r, a, i);
                sold += a.wt.get(i);
                r.resale = Some(JsNum(or(r.resale, 0.0) + a.wt.get(i)));
            } else if u >= sell_m && u < sell_m + rebuy_m {
                let lp = lend_pay(a, i);
                let inc = if truthy(lp) { lp } else { pay_of(a, i) };
                if inc > 0.0 { r.buyers.get_or_insert_with(Vec::new).push(HomeBuyer { m: JsNum(m), inc: JsNum(inc), w: JsNum(a.wt.get(i)) }); rebought += a.wt.get(i); }
            }
            continue;
        }
        if t != TEN_MAINLAND || (m + a.id.get(i)) % 12.0 != 0.0 { continue; }
        let c = buy_check(a, i, H, a.rent.get(i));
        if let Some(c) = c {
            let mu = r.ownMu.unwrap().0;
            if mu + OWN_SIGMA * own_taste(&mut mo.R, a, i) >= c && any_for_sale(r, m) { buy_home(r, a, i, H, m); bought += a.wt.get(i); continue; }
        }
        let pay = pay_of(a, i);
        if pay > 0.0 && (12.0 * a.rent.get(i)) / pay > SCREEN { let v = sign_mainland(r, a, i); a.rent.set(i, v); }
    }
    let listed = or(r.resale, 0.0);
    if listed > 0.0 {
        let mut to_sell = listed / RESALE_MONTHS;
        // who might buy, and the rent owning would spare it: what it pays, or, living with others for want of a home, what it would pay. (One in
        // five first-time buyers comes straight from the home of a relative or a friend, 19% on average 2005 to 2014, NAR; none did here.)
        let mut seek: Vec<(usize, f64)> = Vec::new();
        for i in 0..n {
            if gone.get(i) { continue; }
            match a.ten.get(i) {
                TEN_MAINLAND => seek.push((i, a.rent.get(i))),
                TEN_DOUBLED if m >= 0.0 => if let Some(will) = main_will(a, i) { seek.push((i, will)); },
                _ => {}
            }
        }
        let mut cand: Vec<(usize, f64)> = Vec::new();
        for &(i, rent) in &seek { if let Some(c) = buy_check(a, i, H, rent) { if c <= 0.0 { cand.push((i, c)); } } }
        cand.sort_by(|x, y| js_cmp(x.1 - y.1));
        for (i, _) in cand {
            if to_sell <= 0.0 { break; }
            to_sell -= a.wt.get(i);
            buy_home(r, a, i, H, m); bought += a.wt.get(i);
        }
        // WHAT NOBODY TAKES AT THE GOING PRICE GOES TO WHO OFFERS MOST FOR IT, and a landlord is one bidder of many: it pays what the rent is
        // worth, a household what a lender and its savings let it, and no more than makes owning dearer than its rent. All go at the
        // first offer turned down, or at the landlord's where homes are left for it. (It had every one, at a price no renter was asked.)
        let worth = r.mk.as_ref().and_then(|k| Some((k.aB.as_ref()?.first()?.0, or(k.fresh, 0.0)))).map(|(older, new)| {
            let new = min(1.0, new / max(1e-9, or(r.resale, 0.0)));
            let of = |rent: f64| 12.0 * rent * (1.0 - MAIN_OPEX) / max(0.01, cap / 100.0);
            (of(older * (1.0 - new) + r.mainRent.0 * new), new, of(r.mainRent.0))
        });
        if let Some((floor, ..)) = worth.filter(|_| to_sell > 0.0 && m >= 0.0) {
            let uc = H.uc_mo / H.starter;
            let mut bids: Vec<(usize, f64)> = Vec::new();
            for &(i, rent) in &seek {
                if a.ten.get(i) == TEN_OWN || a.age.get(i) >= 75.0 || a.credit.get(i) >= 3.0 || a.owed.get(i) > 0.0 { continue; }
                let bid = min(H.starter, min(most_for_a_home(a, i, H), rent / uc));
                if bid > floor { bids.push((i, bid)); }
            }
            bids.sort_by(|x, y| js_cmp(y.1 - x.1));
            let mut k = 0;
            while k < bids.len() && to_sell > 0.0 { to_sell -= a.wt.get(bids[k].0); k += 1; }
            let price = bids.get(k).map_or(floor, |b| b.1);
            for &(i, _) in &bids[..k] { buy_at(r, a, i, H, price, m); bought += a.wt.get(i); }
        }
        if to_sell > 0.0 && r.mk.as_ref().and_then(|k| k.hB.as_ref()).is_some_and(|h| !h.is_empty()) {
            let let_ = min(to_sell, or(r.resale, 0.0));
            let (_, new, fetches) = worth.unwrap_or((0.0, 0.0, 0.0));
            take_home(r, H, let_, fetches, m);
            let mk = r.mk.as_mut().unwrap();
            mk.homes = JsNum(mk.homes.0 + let_ * new);
            let h = mk.hB.as_mut().unwrap();
            h[0] = JsNum(h[0].0 + let_ * (1.0 - new));
        }
    }
    add(&mut r.flow.bought, bought);
    add(&mut r.flow.sold, sold);
    add(&mut r.flow.rebought, rebought);
}
fn owner_like(mo: &mut Mo, r: &Reg, a: &Cols, i: usize, gone: &Marks) -> i64 {
    let kind = a.ind1.get(i);
    let mut best: i64 = -1;
    for _ in 0..192 {
        let j = (mo.R.u() * r.n.0).floor() as usize;
        if gone.get(j) || a.ten.get(j) != TEN_OWN || a.wt.get(j) < 1.0 || !alike(a, i, j) { continue; }
        if a.ind1.get(j) == kind { return j as i64; }
        if best < 0 { best = j as i64; }
    }
    best
}

// ---------------------------------------------------------------- households forming and parting
fn form_from_child(mo: &mut Mo, r: &mut Reg, a: &mut Cols, i: usize, pool: &[usize], singles: &[usize], at_home: &[usize], gone: &mut Marks) -> bool {
    let mut w = a.wt.get(i);
    let emp = a.emp3.get(i);
    let wage = a.wage3.get(i);
    let pay = if is_working(emp) { wage } else { 0.0 };
    let age = max(18.0, a.oAge.get(i));
    let cheap = 12.0 * r.mainRent.0 * exp(-0.674 * 0.25);
    let u = mo.R.u();
    let together = u < COUPLE_SHARE + ROOMMATE_SHARE;
    let couple = u < COUPLE_SHARE;
    let (mut j, mut k): (i64, i64) = (-1, -1);
    if together {
        if mo.R.u() * ((singles.len() + at_home.len()) as f64) < singles.len() as f64 {
            if couple || cheap / 2.0 <= SCREEN * pay { j = find_mate(mo, a, couple, if couple { singles } else { pool }, gone, age); }
        } else { k = find_home_mate(mo, r, a, at_home, gone, i, w, age, cheap, pay); }
    }
    let blocked = (j < 0 && k < 0 && !(cheap <= SCREEN * pay)) || (j < 0 && !main_has_room(mo, r, a, i));
    if blocked {
        if !(others_of(a, i) > 1.0) { return false; }
        let (un0, ind0) = (a.un3.get(i), a.ind3.get(i));
        leave_home(mo, r, a, i);
        let n = add_agent(r, a);
        a.wt.set(n, w); a.age.set(n, age); a.adults.set(n, 1.0); a.kids.set(n, 0.0);
        a.emp1.set(n, emp); a.wage1.set(n, wage); a.un1.set(n, un0); a.ind1.set(n, ind0);
        fill_money(&mut mo.R, a, n, wage, false, &mo.x);
        a.ten.set(n, TEN_DOUBLED); a.rent.set(n, 0.0); a.blk.set(n, -1.0); a.disp.set(n, 0.0);
        return true;
    }
    let mm = if j >= 0 { min(w, a.wt.get(j as usize)) } else if k >= 0 { min(w, a.wt.get(k as usize)) } else { w };
    if w > mm + 1e-6 {
        let c = clone_agent(r, a, i);
        a.wt.set(c, w - mm); a.wt.set(i, mm); w = mm;
    }
    let (un, ind) = (a.un3.get(i), a.ind3.get(i));
    let sav = if j >= 0 { min(1.5 * wage / 12.0, max(0.0, a.sav.get(i)) / 2.0) } else { 0.0 };
    a.sav.add(i, -sav);
    leave_home(mo, r, a, i);
    if j >= 0 { move_in_with(mo, r, a, j as usize, couple, w, age, emp, wage, un, ind, sav); return true; }
    if k >= 0 {
        let k = k as usize;
        let (emp2, wage2, un2, ind2, age2) = (a.emp3.get(k), a.wage3.get(k), a.un3.get(k), a.ind3.get(k), max(18.0, a.oAge.get(k)));
        mo.stirred.set(k, 1);
        leave_home(mo, r, a, k);
        let n = add_agent(r, a);
        a.wt.set(n, w); a.age.set(n, age); a.adults.set(n, 2.0); a.kids.set(n, 0.0);
        a.emp1.set(n, emp); a.wage1.set(n, wage); a.un1.set(n, un); a.ind1.set(n, ind);
        if couple {
            a.partner.set(n, 1.0); a.emp2.set(n, emp2); a.wage2.set(n, wage2); a.un2.set(n, un2); a.ind2.set(n, ind2);
            add(&mut r.flow.unions, w);
        } else {
            a.emp3.set(n, emp2); a.wage3.set(n, wage2); a.un3.set(n, un2); a.ind3.set(n, ind2); a.oAge.set(n, age2);
        }
        fill_money(&mut mo.R, a, n, wage + wage2, false, &mo.x);
        a.ten.set(n, TEN_MAINLAND);
        let v = sign_mainland(r, a, n); a.rent.set(n, v);
        return true;
    }
    if w < 0.5 * r.wRegion.0 {
        let mut t = 0;
        while t < 24 && !pool.is_empty() {
            let tt = t; t += 1;
            let q = pool[draw_ix(&mut mo.R, pool.len())];
            if gone.get(q) || a.ten.get(q) != TEN_MAINLAND || a.adults.get(q) != 1.0 || a.kids.get(q) > 0.0 || (a.age.get(q) - age).abs() > 5.0 { continue; }
            if tt < 16 && a.ind1.get(q) != ind { continue; }
            if let Some(mk) = r.mk.as_mut() { mk.signed = JsNum(mk.signed.0 + w); }
            a.wt.add(q, w);
            return true;
        }
    }
    let n = add_agent(r, a);
    a.wt.set(n, w); a.age.set(n, age); a.adults.set(n, 1.0); a.kids.set(n, 0.0);
    a.emp1.set(n, emp); a.wage1.set(n, wage); a.un1.set(n, un); a.ind1.set(n, ind);
    fill_money(&mut mo.R, a, n, wage, false, &mo.x);
    a.ten.set(n, TEN_MAINLAND);
    let v = sign_mainland(r, a, n); a.rent.set(n, v);
    true
}
fn leave_home(mo: &mut Mo, r: &mut Reg, a: &mut Cols, i: usize) {
    a.adults.add(i, -1.0); a.emp3.set(i, EMP_NONE); a.wage3.set(i, 0.0); a.un3.set(i, 0.0); a.ind3.set(i, IND_NONE);
    let o = if others_of(a, i) > 0.0 { max(18.0, a.oAge.get(i) - SIB_GAP) } else { 0.0 };
    a.oAge.set(i, o);
    if others_of(a, i) > 0.0 && a.oAge.get(i) < 35.0 && mo.R.u() < young_lf(a.oAge.get(i)) { enter_labour_force(a, i, &mo.x); }
    add(&mut r.flow.formed, a.wt.get(i));
}
fn find_mate(mo: &mut Mo, a: &Cols, couple: bool, list: &[usize], gone: &Marks, age: f64) -> i64 {
    let mut k = 0;
    while k < 24 && !list.is_empty() {
        k += 1;
        let j = list[draw_ix(&mut mo.R, list.len())];
        if gone.get(j) || a.adults.get(j) != 1.0 || a.partner.get(j) != 0.0 || a.age.get(j) < 18.0 || (a.age.get(j) - age).abs() > 5.0 { continue; }
        if !couple && (a.kids.get(j) > 0.0 || a.ten.get(j) != TEN_MAINLAND) { continue; }
        return j as i64;
    }
    -1
}
fn find_home_mate(mo: &mut Mo, r: &mut Reg, a: &mut Cols, list: &[usize], gone: &Marks, i: usize, w: f64, age: f64, cheap: f64, pay: f64) -> i64 {
    let mut t = 0;
    while t < 24 && !list.is_empty() {
        t += 1;
        let k = list[draw_ix(&mut mo.R, list.len())];
        if k == i || gone.get(k) || others_of(a, k) <= 0.0 || (max(18.0, a.oAge.get(k)) - age).abs() > 5.0 { continue; }
        if cheap > SCREEN * (pay + if is_working(a.emp3.get(k)) { a.wage3.get(k) } else { 0.0 }) { continue; }
        if a.wt.get(k) > w + 1e-6 {
            let c = clone_agent(r, a, k);
            let x = a.wt.get(k) - w;
            a.wt.set(c, x); a.wt.set(k, w);
        }
        return k as i64;
    }
    -1
}
#[allow(clippy::too_many_arguments)]
fn move_in_with(mo: &mut Mo, r: &mut Reg, a: &mut Cols, j: usize, couple: bool, w: f64, age: f64, emp: f64, wage: f64, un: f64, ind: f64, sav: f64) {
    let wj = a.wt.get(j);
    if wj > w + 1e-6 { let c = clone_agent(r, a, j); a.wt.set(c, wj - w); }
    mo.stirred.set(j, 1);
    a.wt.set(j, w); a.adults.set(j, 2.0);
    if couple {
        a.partner.set(j, 1.0); a.emp2.set(j, emp); a.wage2.set(j, wage); a.un2.set(j, un); a.ind2.set(j, ind);
        add(&mut r.flow.unions, w);
    } else {
        a.emp3.set(j, emp); a.wage3.set(j, wage); a.un3.set(j, un); a.ind3.set(j, ind); a.oAge.set(j, age);
    }
    a.sav.add(j, sav);
    a.yperm.add(j, (wage / 12.0) * (1.0 - tax_rate(wage, &mo.x)));
}
fn unite(mo: &mut Mo, s: &mut GameState, r: &mut Reg, a: &mut Cols, i0: usize, list: &[usize], cum: &[f64], gone: &mut Marks, month: f64) {
    let mut i = i0;
    let mut wi = a.wt.get(i);
    let isl = a.ten.get(i) == TEN_RENT;
    let tot = if list.is_empty() { 0.0 } else { cum[list.len() - 1] };
    let mut k = 0;
    while k < 16 && !list.is_empty() {
        k += 1;
        let x = mo.R.u() * tot;
        let (mut lo, mut hi) = (0usize, list.len() - 1);
        while lo < hi { let mid = (lo + hi) >> 1; if cum[mid] > x { hi = mid; } else { lo = mid + 1; } }
        let j = list[lo];
        if j == i || gone.get(j) || a.adults.get(j) != 1.0 || a.partner.get(j) != 0.0 || (a.age.get(j) - a.age.get(i)).abs() > 8.0 { continue; }
        if (a.ten.get(j) == TEN_RENT) != isl { continue; }
        let wj = a.wt.get(j);
        let m = min(wi, wj);
        let mut rest: i64 = -1;
        if wi > m + 1e-6 {
            let c = clone_agent(r, a, i);
            a.wt.set(c, wi - m);
            rest = c as i64;
        }
        if a.ten.get(j) == TEN_RENT {
            r.flow.movedOut = JsNum(r.flow.movedOut.0 + m);
            note_out(mo, s, r, a, j, "other", Some(Box::new(|_| (Vec::new(), "A household moved in with a partner".into(), None))));
        }
        // (two owners keep one home, and the other goes up for sale, from the day the game opens: it was paid for and then was nowhere, about
        // one of the region's homes in 250 every year)
        if a.ten.get(i) == TEN_OWN && a.ten.get(j) == TEN_OWN {
            let v = 0.94 * max(0.0, a.hval.get(j) - a.mort.get(j)); a.sav.add(i, v);
            if month >= 0.0 { r.resale = Some(JsNum(or(r.resale, 0.0) + m)); }
        }
        else if a.ten.get(j) == TEN_OWN || (a.ten.get(i) == TEN_DOUBLED && a.ten.get(j) == TEN_MAINLAND) {
            for c in [&mut a.ten as &mut dyn Column, &mut a.rent, &mut a.blk, &mut a.leaseEnd, &mut a.renew, &mut a.free, &mut a.mort, &mut a.mortRate, &mut a.mortPmt, &mut a.hval] { c.copy_row(i, j); }
        }
        let (e1, w1, u1, d1) = (a.emp1.get(j), a.wage1.get(j), a.un1.get(j), a.ind1.get(j));
        a.emp2.set(i, e1); a.wage2.set(i, w1); a.un2.set(i, u1); a.ind2.set(i, d1);
        a.adults.add(i, 1.0); a.partner.set(i, 1.0);
        if a.kids.get(j) > 0.0 {
            let had = a.kids.get(i) > 0.0;
            let kk = min(8.0, a.kids.get(i) + a.kids.get(j)); a.kids.set(i, kk);
            let ko = if had { max(a.kOld.get(i), a.kOld.get(j)) } else { a.kOld.get(j) }; a.kOld.set(i, ko);
            let ky = if had { min(a.kYoung.get(i), a.kYoung.get(j)) } else { a.kYoung.get(j) }; a.kYoung.set(i, ky);
        }
        let d = a.debt.get(i) + a.debt.get(j);
        let dr = if d > 0.0 { (a.debt.get(i) * a.debtRate.get(i) + a.debt.get(j) * a.debtRate.get(j)) / d } else { a.debtRate.get(i) };
        a.debtRate.set(i, dr);
        { let y = a.yperm.get(i) + a.yperm.get(j); if y > 0.0 { let b = (buffer_of(a, i) * a.yperm.get(i) + buffer_of(a, j) * a.yperm.get(j)) / y; a.bufM.set(i, b); } }
        a.debt.set(i, d);
        let (sj, oj, yj) = (a.sav.get(j), a.owed.get(j), a.yperm.get(j));
        a.sav.add(i, sj); a.owed.add(i, oj); a.yperm.add(i, yj);
        let ar = max(a.arrears.get(i), a.arrears.get(j)); a.arrears.set(i, ar);
        let cr = max(a.credit.get(i), a.credit.get(j)); a.credit.set(i, cr);
        let cl = min(a.clean.get(i), a.clean.get(j)); a.clean.set(i, cl);
        a.wt.set(i, m);
        if wj > m + 1e-6 { a.wt.set(j, wj - m); } else { gone.set(j, 1); }
        add(&mut r.flow.unions, m);
        if rest < 0 { return; }
        i = rest as usize; wi = a.wt.get(i);
    }
}
fn part(mo: &mut Mo, r: &mut Reg, a: &mut Cols, i: usize, pool: &[usize], gone: &Marks) {
    let w = a.wt.get(i);
    let (mut emp, mut wage, mut un) = (a.emp2.get(i), a.wage2.get(i), a.un2.get(i));
    let ind = a.ind2.get(i);
    if emp == EMP_NONE {
        if a.age.get(i) >= 62.0 { emp = EMP_RETIRED; wage = 0.5 * if a.emp1.get(i) == EMP_RETIRED { a.wage1.get(i) } else { SS_REPLACE * a.wage1.get(i) }; }
        else { emp = EMP_UNEMP; un = UI_MONTHS + 1.0; wage = 0.667 * a.wage1.get(i); }
    }
    let sav = max(0.0, a.sav.get(i)) / 2.0;
    let debt = a.debt.get(i) / 2.0;
    a.sav.add(i, -sav); a.debt.add(i, -debt);
    a.adults.add(i, -1.0); a.partner.set(i, 0.0);
    a.emp2.set(i, EMP_NONE); a.wage2.set(i, 0.0); a.un2.set(i, 0.0); a.ind2.set(i, IND_NONE);
    add(&mut r.flow.splits, w);
    if w < 0.5 * r.wRegion.0 {
        let mut k = 0;
        while k < 24 && !pool.is_empty() {
            let kk = k; k += 1;
            let j = pool[draw_ix(&mut mo.R, pool.len())];
            if gone.get(j) || a.ten.get(j) != TEN_MAINLAND || a.adults.get(j) != 1.0 || a.kids.get(j) > 0.0 || (a.age.get(j) - a.age.get(i)).abs() > 5.0 { continue; }
            if kk < 16 && a.ind1.get(j) != ind { continue; }
            a.wt.add(j, w);
            return;
        }
    }
    let j = add_agent(r, a);
    let age = a.age.get(i);
    a.wt.set(j, w); a.age.set(j, age); a.adults.set(j, 1.0); a.kids.set(j, 0.0);
    a.emp1.set(j, emp); a.wage1.set(j, wage); a.un1.set(j, un); a.ind1.set(j, ind);
    let (dr, cr, cl, bm) = (a.debtRate.get(i), a.credit.get(i), a.clean.get(i), a.bufM.get(i));
    a.sav.set(j, sav); a.debt.set(j, debt); a.debtRate.set(j, dr); a.credit.set(j, cr); a.clean.set(j, cl);
    a.yperm.set(j, (wage / 12.0) * (1.0 - tax_rate(wage, &mo.x)));
    a.bufM.set(j, bm);
    rent_or_double(mo, r, a, j);
}
fn find_work(R: &mut Rand, find: f64, emp: &mut Col<i32>, wg: &mut Col<f32>, un: &mut Col<u16>, i: usize) {
    if R.u() < find { emp.set(i, EMP_OTHER); let v = wg.get(i) * exp(-0.03 + 0.08 * R.n()); wg.set(i, v); un.set(i, 0.0); }
    else if un.get(i) < 65535.0 { un.add(i, 1.0); }
}
fn retire(emp: &mut Col<i32>, wg: &mut Col<f32>, i: usize) {
    if emp.get(i) != EMP_NONE && emp.get(i) != EMP_RETIRED { emp.set(i, EMP_RETIRED); let v = wg.get(i) * SS_REPLACE; wg.set(i, v); }
}

// ---------------------------------------------------------------- the register, visible to the causes
/// Runs `f` with the register back in `s.households`, as the TypeScript's causes see it mid-month
/// (`whyIndustry` reads the households' spending and layoffs); the columns stay out, as nothing there reads them.
fn with_reg<T>(s: &mut GameState, r: &mut Reg, f: impl FnOnce(&mut GameState) -> T) -> T {
    std::mem::swap(r, s.households.as_mut().unwrap());
    let out = f(s);
    std::mem::swap(r, s.households.as_mut().unwrap());
    out
}
fn jm(pairs: &[(&str, f64)]) -> JsMap<JsNum> { let mut m = JsMap::new(); for (k, v) in pairs { m.set(k, JsNum(*v)); } m }
fn jm_of(pairs: &[(String, f64)]) -> JsMap<JsNum> { let mut m = JsMap::new(); for (k, v) in pairs { m.set(k, JsNum(*v)); } m }

fn shelter_read(r: &mut Reg, a: &Cols, s: &mut GameState) {
    let mf = s.econ.rentIdx.get("multifamily").map_or(1.0, |v| v.0);
    let (mut isl, mut main) = (0.0, 0.0);
    let n = n_of(r);
    for i in 0..n {
        if a.ten.get(i) == TEN_RENT { isl += a.wt.get(i) * a.rent.get(i); }
        else if a.ten.get(i) == TEN_MAINLAND { main += a.wt.get(i) * a.rent.get(i); }
    }
    let sh = if isl + main > 0.0 { isl / (isl + main) } else { 1.0 };
    let last = { let h = r.shelterIdx.get_or_insert_with(|| vec![JsNum(1.0)]); h[h.len() - 1].0 };
    let d_mf = match opt(r.mfRef) { Some(x) if truthy(x) && x > 0.0 && mf > 0.0 => log(mf / x), _ => 0.0 };
    let mut wM = 0.0;
    for i in 0..n { if a.ten.get(i) == TEN_MAINLAND { wM += a.wt.get(i); } }
    let paid = if wM > 0.0 { main / wM } else { r.mainRent.0 };
    let d_main = match opt(r.mainRefS) { Some(x) if truthy(x) && x > 0.0 => log(paid / x), _ => 0.0 };
    r.mfRef = Some(JsNum(mf)); r.mainRefS = Some(JsNum(paid));
    let h = r.shelterIdx.as_mut().unwrap();
    h.push(JsNum(last * exp(sh * d_mf + (1.0 - sh) * d_main)));
    if h.len() > 13 { h.remove(0); }
    s.econ.shelter12 = if h.len() == 13 { Some(JsNum(h[12].0 / h[0].0 - 1.0)) } else { None };
}
fn why_fiscal(s: &mut GameState, x: &X, moved: f64, dir: &str) {
    let f = x.fiscal();
    if !(moved > 0.0) || (f - 1.0).abs() < 0.005 { return; }
    let key = format!("hhfiscal:{dir}:{}", number_to_string((s.month.0 / 12.0).floor()));
    let rp = real_pay_rel(x);
    let t = if dir == "left" {
        format!("Households left town: after its taxes, a household gets less from the city's services than at the start, by {}% of pay", to_fixed((1.0 - f) * 100.0, 1))
    } else {
        format!("Households moved to town: after its taxes, a household gets more from the city's services than at the start, by {}% of pay", to_fixed((f - 1.0) * 100.0, 1))
    };
    why_once(s, &key, move |_| {
        let mut ev = Ev::new("households.fiscal", t);
        ev.a = Some(WhyEventA::Household);
        ev.n = Some(jm(&[("fiscalRel", fixed(f, 4)), ("realPay", fixed(rp, 4)), ("moved", moved)]));
        ev
    }, |s| vec![econ::why_at(s, "tax"), econ::why_at(s, "city:mayor")]);
}

// ---------------------------------------------------------------- the jobs the town's firms hold
/// `at`: each firm's place in `hc` (its code and heads) and in `rel` (its pay against its trade's), by its code as a whole number.
struct Demand { heads: Vec<f64>, codes: Vec<Vec<f64>>, cum: Vec<Vec<f64>>, pay: Vec<f64>, at: ById, hc: Vec<(i64, f64)>, rel: Vec<f64> }
impl Demand {
    fn place(&self, c: f64) -> Option<usize> { self.at.get(c as i64 as f64) }
    fn hc(&self, c: f64) -> Option<f64> { self.place(c).map(|k| self.hc[k].1) }
}
fn read_demand(s: &GameState) -> Option<Demand> {
    let E = s.economy.as_ref()?;
    let cur = E.cur.as_ref()?;
    if cur.m.0 != s.month.0 { return None; }
    let f = &E.f;
    let n = E.L.slot.n.0 as usize;
    let mut lists: Vec<Vec<(f64, f64)>> = vec![Vec::new(); N_IND];
    let (mut hc, mut at, mut rel): (Vec<(i64, f64)>, _, Vec<f64>) = (Vec::with_capacity(n), ById::default(), Vec::with_capacity(n));
    let post = E.posted.as_ref().map(|p| &p.payIdx);
    for k in 0..n {
        let id = f.id.get(k);
        let code = if id >= 0.0 { id } else { EMP_OFF + id };
        let ck = code as i64;
        let h = f.hc.get(k);
        let ix = match at.get(ck as f64) { Some(ix) => { hc[ix].1 = h; ix } None => { at.set(ck as f64, hc.len()); hc.push((ck, h)); rel.push(1.0); hc.len() - 1 } };
        let ind = f.ind.get(k) as usize;
        if let Some(p) = post { let pi = p.get(ind).map_or(f64::NAN, |v| v.0); if f.pay.get(k) > 0.0 && pi > 0.0 { rel[ix] = f.pay.get(k) / pi; } }
        if h > 0.0 { lists[ind].push((code, h)); }
    }
    let codes = lists.iter().map(|l| l.iter().map(|x| x.0 as i32 as f64).collect()).collect();
    let cum = lists.iter().map(|l| { let mut t = 0.0; l.iter().map(|x| { t += x.1; t }).collect() }).collect();
    let w = or(s.econ.wageIdx, 1.0);
    let pubv = s.econ.eco.as_ref().and_then(|e| e.payIdx.as_ref());
    let pay = (0..N_IND).map(|i| industry_cash_pay(i, match pubv { Some(p) if p.len() == N_IND => p[i].0, _ => w })).collect();
    Some(Demand { heads: cur.heads.iter().map(|v| v.0).collect(), codes, cum, pay, at, hc, rel })
}
fn firm_pay(D: &Demand, ind: usize, code: f64) -> f64 { D.pay[ind] * D.place(code).map_or(1.0, |k| D.rel[k]) }
fn draw_firm(R: &mut Rand, D: &Demand, ind: usize) -> f64 {
    let c = &D.cum[ind];
    let n = c.len();
    let x = R.u() * if n > 0 { c[n - 1] } else { 0.0 };
    if n == 0 { return EMP_OTHER; }
    let (mut lo, mut hi) = (0usize, n - 1);
    while lo < hi { let mid = (lo + hi) >> 1; if c[mid] < x { lo = mid + 1; } else { hi = mid; } }
    D.codes[ind][lo]
}

/// The three earner slots of a household: emp, ind, wage, un for slot `k`.
fn emp_c(a: &mut Cols, k: usize) -> &mut Col<i32> { match k { 0 => &mut a.emp1, 1 => &mut a.emp2, _ => &mut a.emp3 } }
fn ind_c(a: &mut Cols, k: usize) -> &mut Col<u8> { match k { 0 => &mut a.ind1, 1 => &mut a.ind2, _ => &mut a.ind3 } }
fn wage_c(a: &mut Cols, k: usize) -> &mut Col<f32> { match k { 0 => &mut a.wage1, 1 => &mut a.wage2, _ => &mut a.wage3 } }
fn un_c(a: &mut Cols, k: usize) -> &mut Col<u16> { match k { 0 => &mut a.un1, 1 => &mut a.un2, _ => &mut a.un3 } }
fn emp_g(a: &Cols, k: usize, i: usize) -> f64 { match k { 0 => a.emp1.get(i), 1 => a.emp2.get(i), _ => a.emp3.get(i) } }
fn ind_g(a: &Cols, k: usize, i: usize) -> f64 { match k { 0 => a.ind1.get(i), 1 => a.ind2.get(i), _ => a.ind3.get(i) } }
fn wage_g(a: &Cols, k: usize, i: usize) -> f64 { match k { 0 => a.wage1.get(i), 1 => a.wage2.get(i), _ => a.wage3.get(i) } }
fn un_g(a: &Cols, k: usize, i: usize) -> f64 { match k { 0 => a.un1.get(i), 1 => a.un2.get(i), _ => a.un3.get(i) } }

fn sep_rate(r: &Reg) -> f64 {
    match opt(r.theta) {
        Some(t) if t > 0.0 => SEP_RATE * pow(t / NAT_THETA_USUAL, -SEP_ETA),
        _ => SEP_RATE,
    }
}
fn settle_labour(mo: &mut Mo, s: &mut GameState, r: &mut Reg, a: &mut Cols, D: &Demand) {
    let openings = |r: &Reg, a: &Cols| {
        let (mut emp, mut pos) = (0.0, 0.0);
        for i in 0..n_of(r) { for x in [a.emp1.get(i), a.emp2.get(i), a.emp3.get(i)] { if is_working(x) { emp += a.wt.get(i); } } }
        for h in &D.heads { pos += h; }
        pos - emp
    };
    let keep = r.flow.clone();
    mo.settling = true;
    let mut was = openings(r, a);
    let mut flat = 0;
    for _ in 0..60 {
        let sep = sep_rate(r);
        for i in 0..n_of(r) {
            for k in 0..3 {
                let x = emp_g(a, k, i);
                if x == EMP_NONE || x == EMP_RETIRED || x == EMP_UNEMP { continue; }
                if mo.R.u() < sep { emp_c(a, k).set(i, EMP_UNEMP); un_c(a, k).set(i, 0.0); }
            }
        }
        let n = n_of(r);
        match_jobs(mo, s, r, a, D, n, &[0.0; N_IND]);
        let now = openings(r, a);
        if now <= was { flat += 1; if flat >= 2 { break; } }
        was = max(was, now);
    }
    mo.settling = false;
    r.flow = keep;
}
/// What `f` pushes for each of `n` rows, in the rows' order, the rows read on the lanes some thousands at a time.
fn gather<T: Send>(n: usize, f: impl Fn(usize, &mut Vec<T>) + Sync) -> Vec<T> { gather_by(4096, n, f) }
/// `gather`, `rows` at a time, each lot of rows' own list.
fn gather_parts<T: Send>(rows: usize, n: usize, f: impl Fn(usize, &mut Vec<T>) + Sync) -> Vec<Vec<T>> {
    lanes::each(n.div_ceil(rows), 1, |c| { let mut v = Vec::new(); for i in c * rows..n.min((c + 1) * rows) { f(i, &mut v); } v })
}
/// `gather`, `rows` at a time.
fn gather_by<T: Send>(rows: usize, n: usize, f: impl Fn(usize, &mut Vec<T>) + Sync) -> Vec<T> {
    let parts = gather_parts(rows, n, f);
    let mut out = Vec::with_capacity(parts.iter().map(Vec::len).sum());
    for p in parts { out.extend(p); }
    out
}
/// The earner slots (3 a row) `f` takes, in order.
fn slots_at(r: &Reg, a: &Cols, f: impl Fn(&Cols, usize) -> bool + Sync) -> Vec<usize> {
    gather(n_of(r), |i, v| for sl in 3 * i..3 * i + 3 { if f(a, sl) { v.push(sl); } })
}
/// The earner slots whose work `f` takes, in order.
fn slots_of(r: &Reg, a: &Cols, f: impl Fn(f64) -> bool + Sync) -> Vec<usize> { slots_at(r, a, |a, sl| f(emp_g(a, sl % 3, sl / 3))) }
struct Job { ind: usize, code: f64, pay: f64, value: f64 }
/// The chance that a job in a trade ends this month, its closed firms' workers aside. SEP_RATE is every way out of work
/// into looking for it, a layoff and a closing among them, so what the closings took is part of it and not on top.
fn sep_after(sep: f64, at_work: f64, shut: f64) -> f64 { if shut > 0.0 { max(0.0, sep * at_work - shut) / max(1e-9, at_work - shut) } else { sep } }
/// THE HOUSEHOLDS THAT COME THIS MONTH TO A TOWN THAT PAYS AS THE NATION DOES, before what its pay makes of it.
/// Whoever leaves one town arrives in another, so where nothing is better or worse here as many come as go. A town is a
/// sliver of the nation: its homes to let take in renters at the rate the nation's renters move, its owners' homes owners at
/// theirs (places people leave often are the ones they come to often: Coen-Pirani 2010, JME 57(7)), and those who left other
/// towns out of work (LEAVE_JOBLESS_M) land here too, at the nation's unemployment. It was MOVE_M flat, the average of a
/// nation where 65% own: a town with more renters lost them at their own rate, and its jobless on top, and got neither
/// back, some 3 households in 1,000 every year at better pay than the nation's. Beside them, who comes from abroad.
/// (The two years before the game opens are still lived the old way, as a share of the households: opening rents are on hold.)
fn arrivals_m(r: &Reg, a: &Cols, x: &X, m: f64) -> f64 {
    if m < 0.0 { return MOVE_M; }
    let (mut movers, mut jobless, mut people, mut hh) = (0.0, 0.0, 0.0, 0.0);
    for i in 0..n_of(r) {
        let w = a.wt.get(i);
        let (e1, e2, e3) = (a.emp1.get(i), a.emp2.get(i), a.emp3.get(i));
        hh += w; people += w * (a.adults.get(i) + a.kids.get(i));
        movers += w * if a.ten.get(i) == TEN_OWN { MOVE_OWN_M } else { MOVE_RENT_M };
        if !(is_working(e1) || is_working(e2) || is_working(e3)) && (e1 == EMP_UNEMP || e2 == EMP_UNEMP) { jobless += w; }
    }
    let (u_n, u_l) = (max(0.01, x.nat_unemp.unwrap_or(0.05)), max(0.01, x.unemployment.unwrap_or(0.05)));
    let abroad = ABROAD_AT_100K / 12.0 * pow(max(1.0, people) / 1e5, ABROAD_SIZE_ELAST) * hh;
    let all = movers + jobless * LEAVE_JOBLESS_M * u_n / u_l + abroad;
    // (what unemployment takes off, less what those who left out of work took already; of a flow that cannot fall under nothing)
    let fewer = MOVE_UNEMP / 12.0 * (u_l - u_n) * hh - jobless * LEAVE_JOBLESS_M * (1.0 - u_n / u_l);
    all * exp(-fewer / max(1e-9, all))
}
/// `lost`: by trade, the weight of the workers who have already gone from standing firms this month. A shrinking trade
/// counts them toward its cut: it leaves their jobs empty first and lays off only what is left. Employers that shrink a
/// little do it without layoffs, and past that layoffs follow the cut one for one (Davis, Faberman and Haltiwanger 2012,
/// https://www.nber.org/papers/w17294).
fn match_jobs(mo: &mut Mo, s: &mut GameState, r: &mut Reg, a: &mut Cols, D: &Demand, n0: usize, lost: &[f64]) -> Vec<usize> {
    let mut N = vec![0.0; N_IND];
    let mut members: Vec<Vec<usize>> = vec![Vec::new(); N_IND];
    let pull = pow(max(0.01, here_rel(&mo.x)), MOVE_ELAST);
    let mut leave: Vec<usize> = Vec::new();
    if !mo.settling {
        for i in 0..n0 {
            if !(mo.R.u() < if a.ten.get(i) == TEN_OWN { MOVE_OWN_M } else { MOVE_RENT_M }) { continue; }
            leave.push(i); add(&mut r.flow.left, a.wt.get(i));
            for k in 0..3 { if emp_g(a, k, i) != EMP_NONE { emp_c(a, k).set(i, EMP_NONE); ind_c(a, k).set(i, IND_NONE); wage_c(a, k).set(i, 0.0); un_c(a, k).set(i, 0.0); } }
            if a.ten.get(i) == TEN_RENT {
                break_lease(s, r, a, i);
                r.flow.movedOut = JsNum(r.flow.movedOut.0 + a.wt.get(i));
                let (rp, fr) = (real_pay_rel(&mo.x), mo.x.fiscal());
                note_out(mo, s, r, a, i, "other", Some(Box::new(move |_| {
                    let mut parts = Vec::new();
                    if rp < 1.0 { parts.push(format!("pay here buys {}% less than in the nation", to_fixed((1.0 - rp) * 100.0, 0))); }
                    if fr < 1.0 { parts.push(format!("after taxes, the city's services are worth less than at the start, by {}% of pay", to_fixed((1.0 - fr) * 100.0, 1))); }
                    (nv(&[("here", fixed(pull, 3)), ("realPay", fixed(rp, 3)), ("fiscalRel", fixed(fr, 3))]), format!("A household left town for elsewhere: {}", parts.join("; ")), None)
                })));
            }
        }
        if mo.x.fiscal() < 1.0 { let moved = leave.iter().fold(0.0, |t, &i| t + a.wt.get(i)); let x = &mo.x; with_reg(s, r, |s| why_fiscal(s, x, moved, "left")); }
    }
    let mut leaving = Marks::new(n0);
    for &i in &leave { leaving.set(i, 1); }
    // (each pass over every slot below reads on the lanes and writes only what it read of its own slot, here in order)
    let in_trade = |a: &Cols, sl: usize| is_placed(emp_g(a, sl % 3, sl / 3)) && ind_g(a, sl % 3, sl / 3) != IND_NONE;
    // (each slot at work, its trade, its household's weight and what the slot is paid by it)
    let at_work = |r: &Reg, a: &Cols| gather_parts(4096, n_of(r), |i, v| for k in 0..3 { if in_trade(a, 3 * i + k) {
        let w = a.wt.get(i);
        v.push((3 * i + k, ind_g(a, k, i) as usize, w, w * wage_g(a, k, i)));
    } });
    for (sl, ind, w, _) in at_work(r, a).into_iter().flatten() { N[ind] += w; members[ind].push(sl); }
    // last month's heads, and where each firm's are by its number: asked for at every hire
    let mut prev: Vec<(String, JsNum)> = r.firmHc.take().map_or(Vec::new(), |p| p.0);
    let mut prev_at = ById::default();
    for (k, code) in lanes::each(prev.len(), 1000, |k| prev[k].0.parse::<i64>().ok()).into_iter().enumerate() { if let Some(c) = code { prev_at.set(c as f64, k); } }
    let prev_of = |code: f64| if code as i64 as f64 == code { prev_at.get(code).map(|k| prev[k].1.0) } else { None };
    let grow = |code: f64| { let h = D.hc(code).unwrap_or(0.0); (h, prev_of(code).unwrap_or(h)) };
    let shrink_frac = |code: f64| { let (h, p) = grow(code); if p > 0.0 { max(0.0, (p - h) / p) } else { 0.0 } };
    let mut cut_to = D.heads.clone();
    if let Some(E) = s.economy.as_ref() {
        let f = &E.f;
        let nS = E.L.slot.n.0 as usize;
        let (mut pH, mut nH) = (vec![0.0; N_IND], vec![0.0; N_IND]);
        for k in 0..nS {
            let id = f.id.get(k);
            let code = if id >= 0.0 { id } else { EMP_OFF + id };
            let h = f.hc.get(k);
            let ind = f.ind.get(k) as usize;
            nH[ind] += h; pH[ind] += prev_of(code).unwrap_or(h);
        }
        for ind in 0..N_IND { if pH[ind] > nH[ind] && pH[ind] > 0.0 { cut_to[ind] = min(D.heads[ind], (N[ind] + lost[ind]) * nH[ind] / pH[ind]); } }
    }
    let mut laid: Vec<(f64, f64)> = Vec::new();
    for ind in 0..N_IND {
        if !(N[ind] > cut_to[ind]) { continue; }
        // the draws in the members' order first, then what each makes of its draw
        let us: Vec<f64> = members[ind].iter().map(|_| mo.R.u()).collect();
        let (sls, now) = (&members[ind], &*a);
        let order = lanes::each(sls.len(), 400, |m| (sls[m], pow(us[m], 1.0 / (1.0 + 20.0 * shrink_frac(emp_g(now, sls[m] % 3, sls[m] / 3))))));
        let lightest = sls.iter().fold(f64::INFINITY, |t, sl| t.min(now.wt.get(sl / 3)));
        for (sl, _) in Largest::of(order) {
            let (i, k) = (sl / 3, sl % 3);
            let w = a.wt.get(i);
            // (what is left to cut only falls: once the lightest is too heavy for it, all are)
            if N[ind] - cut_to[ind] < lightest / 2.0 { break; }
            if N[ind] - cut_to[ind] < w / 2.0 { continue; }
            let code = emp_g(a, k, i);
            match laid.iter_mut().find(|x| x.0 == code) { Some(x) => x.1 += w, None => laid.push((code, w)) }
            emp_c(a, k).set(i, EMP_UNEMP); un_c(a, k).set(i, 0.0); N[ind] -= w;
            add(&mut r.flow.layoffs, w);
        }
    }
    let mut V: Vec<f64> = D.heads.iter().enumerate().map(|(i, h)| h - N[i]).collect();
    let mut search_w = 0.0;
    for sl in slots_of(r, a, |e| e == EMP_UNEMP) { search_w += a.wt.get(sl / 3); }
    let thN = theta_nat(&mo.x);
    let jr: Option<Vec<f64>> = s.economy.as_ref().and_then(|E| E.posted.as_ref()).and_then(|p| p.jr.as_ref()).map(|v| v.iter().map(|x| x.0).collect());
    let hsum = D.heads.iter().fold(0.0, |t, h| t + h);
    let mut v_posted = 0.0;
    if !mo.settling && hsum > 0.0 {
        let (mut cap, mut want) = (0.0, 0.0);
        let mut g = vec![0.0; N_IND];
        for ind in 0..N_IND {
            let j = max(0.0, jr.as_ref().and_then(|v| v.get(ind).copied()).unwrap_or(1.0));
            cap += thN * pow(j, 1.0 / (1.0 - T::MATCH_ETA)) * search_w * D.heads[ind] / hsum * (1.0 + T::Q_FILL);
            g[ind] = max(0.0, V[ind]) * j; want += g[ind];
        }
        if want > 0.0 { for ind in 0..N_IND { V[ind] = min(V[ind], cap * g[ind] / want); } }
    }
    for ind in 0..N_IND { v_posted += max(0.0, V[ind]); }
    r.vacPosted = Some(JsNum(v_posted));
    let mut F: Option<Vec<f64>> = None;
    let mut Fu: Option<Vec<f64>> = None;
    let q_now = if !mo.settling && search_w > 0.0 && thN > 0.0 { T::Q_FILL * pow(max(1e-3, v_posted / search_w) / thN, -(1.0 - T::MATCH_ETA)) } else { T::Q_FILL };
    let p_fill = q_now / (1.0 + q_now);
    let med = max(1.0, median_income(&mo.x));
    let wsig = wage_sigma();
    // the closures of matchJobs, as functions of what they read
    fn room(V: &[f64], F: &Option<Vec<f64>>, Fu: &Option<Vec<f64>>, ind: usize, w: f64) -> bool {
        V[ind] >= w / 2.0 && F.as_ref().map_or(true, |F| F[ind] >= w * Fu.as_ref().unwrap()[ind])
    }
    // the trades with room for `w`, and their openings summed
    fn open_to(V: &[f64], F: &Option<Vec<f64>>, Fu: &Option<Vec<f64>>, w: f64) -> ([bool; N_IND], f64) {
        let open: [bool; N_IND] = std::array::from_fn(|i| room(V, F, Fu, i, w));
        let mut t = 0.0;
        for i in 0..N_IND { if open[i] { t += V[i]; } }
        (open, t)
    }
    fn pick_ind(R: &mut Rand, V: &[f64], (open, t): ([bool; N_IND], f64)) -> i64 {
        let mut x = R.u() * t;
        if !(t > 0.0) { return -1; }
        for i in 0..N_IND { if open[i] { x -= V[i]; if x < 0.0 { return i as i64; } } }
        for i in (0..N_IND).rev() { if open[i] { return i as i64; } }
        -1
    }
    let cross = |a: &Cols, x: &X, i: usize, code: f64, wage: f64| -> f64 {
        if (code >= 0.0) != (a.ten.get(i) == TEN_RENT) && (code >= 0.0 || code < EMP_OFF) { 12.0 * cross_cost_mo(x, wage) } else { 0.0 }
    };
    let standing = |a: &Cols, i: usize, k: usize| -> f64 {
        let ps = pay_share(a, i, k);
        let share = if truthy(ps) { ps } else { 1.0 };
        let z = log(max(1.0, wage_g(a, k, i) / share) / med) / T::INCOME_SIGMA;
        exp(wsig * z - wsig * wsig / 2.0)
    };
    let pay_at = |a: &Cols, i: usize, k: usize, ind: usize, code: f64| -> f64 {
        let (old, wg, here) = (ind_g(a, k, i), wage_g(a, k, i), firm_pay(D, ind, code));
        let base = if old == IND_NONE { here * standing(a, i, k) } else { wg * here / max(1e-9, firm_pay(D, old as usize, emp_g(a, k, i))) };
        if old != IND_NONE && old as usize != ind { base * SWITCH_PAY } else { base }
    };
    // whether each of the town's firms has grown since last month, by its place in `D.hc`: asked at every draw
    let grown: Vec<bool> = D.hc.iter().map(|x| { let (h, p) = grow(x.0 as f64); h > p }).collect();
    let has_grown = |code: f64| {
        let g = D.place(code).is_some_and(|k| grown[k]);
        debug_assert_eq!(g, { let (h, p) = grow(code); h > p });
        g
    };
    let firm_in = |R: &mut Rand, ind: usize| -> f64 {
        let mut c = draw_firm(R, D, ind);
        if !has_grown(c) && D.codes[ind].len() > 1 { let c2 = draw_firm(R, D, ind); if has_grown(c2) { c = c2; } }
        c
    };
    let best_job = |R: &mut Rand, a: &Cols, x: &X, V: &[f64], F: &Option<Vec<f64>>, Fu: &Option<Vec<f64>>, i: usize, k: usize, only: Option<usize>| -> Option<Job> {
        let mut best: Option<Job> = None;
        let open = if only.is_none() { open_to(V, F, Fu, a.wt.get(i)) } else { ([false; N_IND], 0.0) };
        for t in 0..JOB_SHORTLIST {
            let ind = match only { Some(o) => o as i64, None => pick_ind(R, V, open) };
            if ind < 0 { break; }
            let ind = ind as usize;
            let code = firm_in(R, ind);
            let pay = pay_at(a, i, k, ind, code) * exp(MATCH_SD * R.n() - MATCH_SD * MATCH_SD / 2.0);
            let value = pay - cross(a, x, i, code, pay);
            if best.as_ref().map_or(true, |b| value > b.value) { best = Some(Job { ind, code, pay, value }); }
            if only.is_some() && t >= 1 { break; }
        }
        best
    };
    fn place(r: &mut Reg, a: &mut Cols, V: &mut [f64], F: &mut Option<Vec<f64>>, i: usize, k: usize, job: &Job) {
        wage_c(a, k).set(i, job.pay);
        emp_c(a, k).set(i, job.code); ind_c(a, k).set(i, job.ind as f64); un_c(a, k).set(i, 0.0);
        let w = a.wt.get(i);
        V[job.ind] -= w;
        if let Some(F) = F.as_mut() { F[job.ind] -= w; add(&mut r.flow.filled, w); }
        add(&mut r.flow.hires, a.wt.get(i));
    }
    let mut seekers = slots_of(r, a, |e| e == EMP_OTHER);
    let mut s2w = 0.0;
    if !seekers.is_empty() {
        let (mut n, mut m1, mut m2) = (0.0, 0.0, 0.0);
        for &sl in &seekers { let W = wage_g(a, sl % 3, sl / 3); let w = a.wt.get(sl / 3); if W > 0.0 { let l = log(W); n += w; m1 += w * l; m2 += w * l * l; } }
        let (mut h, mut p1, mut p2) = (0.0, 0.0, 0.0);
        for ind in 0..N_IND { if V[ind] > 0.0 && D.pay[ind] > 0.0 { let l = log(D.pay[ind]); h += V[ind]; p1 += V[ind] * l; p2 += V[ind] * l * l; } }
        let var_w = if n > 0.0 { m2 / n - pow(m1 / n, 2.0) } else { 0.0 };
        let var_b = if h > 0.0 { p2 / h - pow(p1 / h, 2.0) } else { 0.0 };
        s2w = max(1e-3, var_w - var_b);
    }
    let ind_for = |R: &mut Rand, V: &[f64], F: &Option<Vec<f64>>, Fu: &Option<Vec<f64>>, w: f64, W: f64| -> i64 {
        let mut wt = [0.0; N_IND];
        let mut t = 0.0;
        for ind in 0..N_IND {
            if !room(V, F, Fu, ind, w) || !(D.pay[ind] > 0.0) { continue; }
            let z = log(W / D.pay[ind]) + s2w / 2.0;
            wt[ind] = V[ind] * exp(-0.5 * z * z / s2w); t += wt[ind];
        }
        if !(t > 0.0) { return pick_ind(R, V, open_to(V, F, Fu, w)); }
        let mut x = R.u() * t;
        for ind in 0..N_IND { if wt[ind] > 0.0 { x -= wt[ind]; if x < 0.0 { return ind as i64; } } }
        pick_ind(R, V, open_to(V, F, Fu, w))
    };
    shuffle(&mut mo.R, &mut seekers);
    for &sl in &seekers {
        let (i, k) = (sl / 3, sl % 3);
        let W = wage_g(a, k, i);
        if W > 0.0 && ind_g(a, k, i) == IND_NONE {
            let ind = ind_for(&mut mo.R, &V, &F, &Fu, a.wt.get(i), W);
            if ind >= 0 { let ind = ind as usize; let code = firm_in(&mut mo.R, ind); place(r, a, &mut V, &mut F, i, k, &Job { ind, code, pay: W, value: 0.0 }); continue; }
        }
        let job = best_job(&mut mo.R, a, &mo.x, &V, &F, &Fu, i, k, None);
        match job { Some(j) => place(r, a, &mut V, &mut F, i, k, &j), None => { emp_c(a, k).set(i, EMP_UNEMP); un_c(a, k).set(i, 1.0); } }
    }
    F = Some(V.iter().map(|v| p_fill * max(0.0, *v)).collect());
    Fu = Some(V.iter().map(|_| mo.R.u()).collect());
    let mut working = slots_at(r, a, in_trade);
    shuffle(&mut mo.R, &mut working);
    for &sl in &working {
        if !(mo.R.u() < OJS_M) { continue; }
        let (i, k) = (sl / 3, sl % 3);
        let cur = wage_g(a, k, i) - cross(a, &mo.x, i, emp_g(a, k, i), wage_g(a, k, i));
        let job = best_job(&mut mo.R, a, &mo.x, &V, &F, &Fu, i, k, None);
        let Some(job) = job else { continue };
        if !(job.value > cur * (1.0 + QUIT_GAIN)) { continue; }
        let old = ind_g(a, k, i) as usize;
        let w = a.wt.get(i);
        V[old] += w; F.as_mut().unwrap()[old] += p_fill * w;
        place(r, a, &mut V, &mut F, i, k, &job);
        add(&mut r.flow.hires, -a.wt.get(i));
        add(&mut r.flow.quits, a.wt.get(i));
    }
    let mut jobless: Vec<usize> = Vec::new();
    for sl in slots_of(r, a, |e| e == EMP_UNEMP) {
        if un_g(a, sl % 3, sl / 3) == 0.0 { un_c(a, sl % 3).set(sl / 3, 1.0); continue; }
        jobless.push(sl);
    }
    let (mut uW, mut vW) = (0.0, 0.0);
    for &sl in &jobless { uW += a.wt.get(sl / 3); }
    if let Some(vl) = r.vacLeft.as_ref() { if vl.len() == N_IND { for ind in 0..N_IND { vW += vl[ind].0; } } }
    let at_search = !(vW > 0.0);
    if at_search { for ind in 0..N_IND { vW += max(0.0, V[ind]); } }
    let mut find = UE_RATE;
    if uW > 0.0 && vW > 0.0 && !(at_search && r.thetaRef.is_none()) {
        let theta = vW / uW;
        if !at_search && r.thetaRef.is_some() && !truthy(or(r.thetaJolts, 0.0)) {
            let mut v0 = 0.0;
            for ind in 0..N_IND { v0 += max(0.0, V[ind]); }
            if v0 > 0.0 { r.thetaRef = Some(JsNum(r.thetaRef.unwrap().0 * (vW / v0))); }
        }
        if !at_search { r.thetaJolts = Some(JsNum(1.0)); }
        r.thetaRef = Some(JsNum(match opt(r.thetaRef) { None => theta, Some(t0) => t0 + (theta - t0) * theta_memory_rate() }));
        find = min(1.0, UE_RATE * pow(theta / NAT_THETA_USUAL, T::MATCH_ETA));
        r.theta = Some(JsNum(theta));
    }
    let mut budget = find * uW;
    shuffle(&mut mo.R, &mut jobless);
    for &sl in &jobless {
        let (i, k) = (sl / 3, sl % 3);
        let hire = mo.R.u() < find;
        let scar = mo.R.n();
        let job = if hire { best_job(&mut mo.R, a, &mo.x, &V, &F, &Fu, i, k, None) } else { None };
        if let Some(job) = job {
            place(r, a, &mut V, &mut F, i, k, &job); budget -= a.wt.get(i);
            let v = wage_g(a, k, i) * exp(-0.03 + 0.08 * scar); wage_c(a, k).set(i, v);
        } else if un_g(a, k, i) < 65535.0 { un_c(a, k).add(i, 1.0); }
    }
    let still: Vec<usize> = jobless.iter().copied().filter(|&sl| emp_g(a, sl % 3, sl / 3) == EMP_UNEMP).collect();
    let open: Vec<f64> = V.iter().enumerate().map(|(i, v)| max(0.0, min(*v, r.vacLeft.as_ref().and_then(|x| x.get(i)).map_or(*v, |x| x.0)))).collect();
    let mut left: Vec<f64> = open.iter().enumerate().map(|(ind, o)| min(V[ind], *o)).collect();
    fn pick_left(R: &mut Rand, left: &[f64], V: &[f64], F: &Option<Vec<f64>>, Fu: &Option<Vec<f64>>, w: f64) -> i64 {
        let mut t = 0.0;
        for ind in 0..N_IND { if left[ind] >= w / 2.0 && room(V, F, Fu, ind, w) { t += left[ind]; } }
        if !(t > 0.0) { return -1; }
        let mut x = R.u() * t;
        for ind in 0..N_IND { if left[ind] >= w / 2.0 && room(V, F, Fu, ind, w) { x -= left[ind]; if x < 0.0 { return ind as i64; } } }
        -1
    }
    for &sl in &still {
        let (i, k) = (sl / 3, sl % 3);
        let w = a.wt.get(i);
        if emp_g(a, k, i) != EMP_UNEMP { continue; }
        if budget < w / 2.0 { break; }
        let mut job: Option<Job> = None;
        for _ in 0..JOB_SHORTLIST {
            let ind = pick_left(&mut mo.R, &left, &V, &F, &Fu, w);
            if ind < 0 { break; }
            let c = best_job(&mut mo.R, a, &mo.x, &V, &F, &Fu, i, k, Some(ind as usize));
            if let Some(c) = c { if job.as_ref().map_or(true, |j| c.value > j.value) { job = Some(c); } }
        }
        let Some(job) = job else {
            let Fv = F.as_ref().unwrap();
            let any = (0..N_IND).any(|ind| left[ind] >= 0.5 && Fv[ind] > 0.0);
            if !any { break; }
            continue;
        };
        place(r, a, &mut V, &mut F, i, k, &job); left[job.ind] -= w; budget -= w;
        let v = wage_g(a, k, i) * exp(-0.03 + 0.08 * mo.R.n()); wage_c(a, k).set(i, v);
    }
    r.vacLeft = Some(V.iter().map(|v| JsNum(fixed(max(0.0, *v), 2))).collect());
    {
        let (mut sw, mut sn) = (vec![0.0; N_IND], vec![0.0; N_IND]);
        let placed = at_work(r, a);
        for &(_, ind, w, pay) in placed.iter().flatten() { sw[ind] += pay; sn[ind] += w; }
        let scale: Vec<f64> = sw.iter().enumerate().map(|(ind, v)| if *v > 0.0 { D.pay[ind] * sn[ind] / v } else { 1.0 }).collect();
        for (sl, ind, _, _) in placed.into_iter().flatten() { let (i, k) = (sl / 3, sl % 3); let v = wage_g(a, k, i) * scale[ind]; wage_c(a, k).set(i, v); }
    }
    if !laid.is_empty() {
        let mut top: Vec<(f64, f64)> = laid.iter().copied().filter(|&(c, w)| c >= 0.0 && w >= 1.0 && { let g = grow(c); g.0 < g.1 }).collect();
        top.sort_by(|p, q| js_cmp(q.1 - p.1));
        top.truncate(12);
        let names = super::economy::names_of(s, &top.iter().map(|x| x.0).collect::<Vec<_>>());
        let top: Vec<(f64, f64, String)> = top.into_iter().zip(names).map(|((c, w), name)| (c, w, name.unwrap_or("A firm").to_string())).collect();
        let mut ids: Vec<(f64, f64)> = Vec::new();
        for (code, w, name) in top {
            let ind_of = D.codes.iter().position(|l| l.contains(&code));
            let (h, p) = grow(code);
            let ws = round(w);
            let mut ev = Ev::new("firm.layoff", format!("{name} laid off {} worker{} · staff {} to {}", number_to_string(ws), if ws == 1.0 { "" } else { "s" }, number_to_string(round(p)), number_to_string(round(h))));
            ev.a = Some(WhyEventA::Firm); ev.aid = Some(number_to_string(code)); ev.name = Some(name);
            ev.n = Some(jm(&[("workers", ws), ("headsBefore", round(p)), ("heads", round(h))]));
            let id = with_reg(s, r, |s| {
                let c = streetmonth::why_firm_loss(s, code).or_else(|| ind_of.and_then(|i| why_econ::why_industry(s, i)))
                    // (the first month: no industry has closed a month yet, and a layoff with no cause ended the reader's chain there)
                    .or_else(|| Some(super::why::why_nation(s)));
                why(s, ev, &[c])
            });
            ids.push((code, id));
        }
        ids.sort_by(|p, q| js_cmp(p.0 - q.0));
        let mut m = JsMap::new();
        for (c, id) in ids { m.set(&number_to_string(c), JsNum(id)); }
        r.layoffWhy = Some(m);
    } else { r.layoffWhy = Some(JsMap::new()); }
    // a Record's keys: the non-negative integers ascending, then the rest as inserted (each firm is there once)
    let (mut ints, rest): (Vec<(i64, f64)>, Vec<(i64, f64)>) = D.hc.iter().copied().partition(|x| x.0 >= 0);
    ints.sort_by_key(|x| x.0);
    ints.extend(rest);
    // (a firm that was there last month keeps its key's text)
    r.firmHc = Some(JsMap::of(ints.into_iter().map(|(code, h)| {
        let key = prev_at.get(code as f64).map_or_else(|| code.to_string(), |k| std::mem::take(&mut prev[k].0));
        debug_assert_eq!(key, code.to_string());
        (key, JsNum(fixed(h, 2)))
    }).collect()));
    if mo.settling { return leave; }
    // only a household with a slot out of work can draw below, and a turn writes its own row alone
    for i in gather(n0, |i, v| if (0..3).any(|k| emp_g(a, k, i) == EMP_UNEMP) { v.push(i); }) {
        if leaving.get(i) { continue; }
        let (e1, e2, e3) = (a.emp1.get(i), a.emp2.get(i), a.emp3.get(i));
        if e3 == EMP_UNEMP && a.un3.get(i) > UI_MONTHS && mo.R.u() < LEAVE_JOBLESS_M {
            if others_of(a, i) > 0.0 { a.adults.add(i, -1.0); let o = if others_of(a, i) > 0.0 { max(18.0, a.oAge.get(i) - SIB_GAP) } else { 0.0 }; a.oAge.set(i, o); }
            a.emp3.set(i, EMP_NONE); a.wage3.set(i, 0.0); a.un3.set(i, 0.0); a.ind3.set(i, IND_NONE);
        }
        if is_working(e1) || is_working(e2) || is_working(a.emp3.get(i)) { continue; }
        let out = e1 == EMP_UNEMP || e2 == EMP_UNEMP;
        if out && mo.R.u() < LEAVE_JOBLESS_M {
            leave.push(i); add(&mut r.flow.left, a.wt.get(i));
            if a.ten.get(i) == TEN_RENT {
                break_lease(s, r, a, i);
                r.flow.movedOut = JsNum(r.flow.movedOut.0 + a.wt.get(i));
                let ind = a.ind1.get(i);
                let mo_out = a.un1.get(i);
                note_out(mo, s, r, a, i, "jobloss", Some(Box::new(move |s| {
                    let tail = if ind != IND_NONE { format!(" ({})", T::INDUSTRY_LABELS[ind as usize].to_lowercase()) } else { String::new() };
                    let cause = if ind != IND_NONE { why_econ::why_industry(s, ind as usize) } else { None };
                    (nv(&[("monthsOut", mo_out)]), format!("A household left town after {} months out of work{tail}", number_to_string(mo_out)), cause)
                })));
            }
        }
    }
    leave
}

// ---------------------------------------------------------------- the blocks
/// A block's typical flat and its feet to let, off the register's memo of them while that is under a year old.
fn block_unit_sf(s: &GameState, parcels: &P, bbl: &str, memo: &mut JsMap<Vec<JsNum>>) -> (f64, f64) {
    let m = s.month.0;
    let had = memo.position(bbl);
    if let Some(h) = had.map(|k| &mut memo.0[k].1) {
        if h.len() > 3 && h[2].0 == m - 1.0 && m - h[1].0 < 12.0 { h[2] = JsNum(m); return (h[0].0, h[3].0); }
    }
    let rec = lots::resolve_rec_only(parcels, s, bbl);
    let cap = rec.as_ref().map_or(0.0, |r| lots::use_rentable_sf(r, "multifamily"));
    let unit_sf = match rec.as_ref() { Some(r) if cap > 0.0 => max(300.0, flats::flat_unit_sf(r, cap)), _ => 0.0 };
    let mut h: i32 = 0;
    for c in bbl.encode_utf16() { h = h.wrapping_mul(31).wrapping_add(c as i32); }
    let start = if had.is_some() { m } else { m - ((h as f64).abs() % 12.0) };
    memo.set(bbl, vec![JsNum(unit_sf), JsNum(start), JsNum(m), JsNum(cap)]);
    (unit_sf, cap)
}
struct RawBlock<'s> { bbl: &'s str, units: f64, unit_sf: f64, psf: Option<f64>, street: bool, cap_u: Option<f64>, w: Option<f64>, lim_u: Option<f64>, rel: Option<f64>, mine: bool, cut: Option<f64>, fw: Option<f64>, ra: bool }
fn raw_blocks<'s>(s: &'s GameState, parcels: &P, memo: &mut JsMap<Vec<JsNum>>, all: bool) -> (Vec<RawBlock<'s>>, f64) {
    let mut raw = Vec::new();
    let (mut rs, mut sf) = (0.0, 0.0);
    if let Some(rolls) = s.econ.flatRolls.as_ref() {
        for (bbl, roll) in &rolls.0 {
            if !(roll.occ.0 > 0.0) && !all { continue; }
            let (unit_sf, cap_sf) = block_unit_sf(s, parcels, bbl, memo);
            if !(unit_sf > 0.0) { continue; }
            let mut newest: Option<&FlatRollLItem> = None;
            for x in roll.l.as_deref().unwrap_or(&[]) { if newest.map_or(true, |n| x.endM.0 > n.endM.0) { newest = Some(x); } }
            let psf = opt(roll.ask).or(opt(roll.mkt)).or(newest.map(|n| n.rent.0));
            let fw = match psf { Some(p) => free_weeks_for(p, in_place_psf(roll.l.as_deref())), None => 0.0 };
            if let Some(p) = psf { rs += p * roll.occ.0; sf += roll.occ.0; }
            if all && psf.is_none() { continue; }
            raw.push(if all {
                let rel = if truthy(or(roll.ask, 0.0)) && truthy(or(roll.mkt, 0.0)) { roll.ask.unwrap().0 / roll.mkt.unwrap().0 } else { 1.0 };
                RawBlock { bbl, units: roll.occ.0 / unit_sf, unit_sf, psf, street: true, cap_u: Some(cap_sf / unit_sf), w: Some(or(roll.w, 1.0)),
                    lim_u: Some(or(roll.lim, 2.0 * unit_sf) / unit_sf), rel: Some(rel), mine: false, cut: None, fw: Some(fw), ra: false }
            } else {
                RawBlock { bbl, units: roll.occ.0 / unit_sf, unit_sf, psf, street: false, cap_u: None, w: None, lim_u: None, rel: None, mine: false, cut: None, fw: None, ra: false }
            });
        }
    }
    let psf_avg = if sf > 0.0 { rs / sf } else { 0.0 };
    for (_, h) in &s.holdings.0 {
        if all {
            if s.developments.get(&h.bbl).is_some() || h.groundLeased == Some(true) { continue; }
            let Some(rec) = lots::resolve_rec_only(parcels, s, &h.bbl) else { continue };
            if rec.class.as_str() == "land" || rec.class.as_str() == "house" || !(rec.bldgArea.0 > 0.0) { continue; }
            let cap = lots::use_rentable_sf(&rec, "multifamily");
            if !(cap > 0.0) { continue; }
            let unit_sf = max(300.0, flats::flat_unit_sf(&rec, cap));
            let cap_u = cap / unit_sf;
            let units = or(h.occ, 0.0) * cap_u;
            let d = held_flats_door(s, &rec, h, cap);
            let cut_by_owner = h.flats.as_ref().is_some_and(|f| or(h.occ, 0.0) < f.at.0 - 1e-9);
            let (fw, ask, _) = held_terms(h, d);
            raw.push(RawBlock {
                bbl: &h.bbl, units, unit_sf, psf: Some(ask), street: false, cap_u: Some(cap_u), w: Some(d.0), lim_u: Some(d.1 / unit_sf),
                rel: Some(if d.3 > 0.0 { ask / d.3 } else { 1.0 }), mine: true, cut: if cut_by_owner { Some(units) } else { None },
                fw: Some(fw), ra: h.flatsRenew == Some(HoldingFlatsRenew::Ask),
            });
            continue;
        }
        let Some(occ) = opt(h.occ) else { continue };
        if !(occ > 0.0) { continue; }
        let Some(rec) = lots::resolve_rec_only(parcels, s, &h.bbl) else { continue };
        let cap = lots::use_rentable_sf(&rec, "multifamily");
        if !(cap > 0.0) { continue; }
        let unit_sf = max(300.0, flats::flat_unit_sf(&rec, cap));
        raw.push(RawBlock { bbl: &h.bbl, units: occ * cap / unit_sf, unit_sf, psf: None, street: false, cap_u: None, w: None, lim_u: None, rel: None, mine: false, cut: None, fw: None, ra: false });
    }
    (raw, psf_avg)
}
/// households.ts: a held block's posted terms (step 6): weeks free, the rent less them, and the market's
fn held_terms(h: &Holding, d: (f64, f64, f64, f64)) -> (f64, f64, f64) {
    let own = opt(h.flatsFreeW);
    let fw = match own { Some(o) => max(0.0, min(12.0, round(o))), None => if h.flatsPricing == Some(HoldingFlatsPricing::Office) { free_weeks_for(d.2, in_place_psf(h.flats.as_ref().and_then(|f| f.l.as_deref()))) } else { 0.0 } };
    (fw, if own.is_some() { d.2 * (1.0 - fw / 52.0) } else { d.2 }, d.3)
}
/// streetRolls.ts heldFlatsDoor: (w, lim, ask, mkt)
fn held_flats_door(s: &GameState, rec: &ParcelRecord, h: &Holding, cap: f64) -> (f64, f64, f64, f64) {
    let e = &s.econ;
    let ci = opt(h.condIdx);
    let mkt = rent::use_rent_psf_yr(rec, e, h.condition.as_str(), "multifamily", ci);
    let ask = holding::flats_ask_psf(rec, e, h);
    let stale = flats::stale_discount(match h.flats.as_ref().and_then(|f| opt(f.vac)) { None => 0.0, Some(v) => s.month.0 - v });
    // (no score term since 2026-12-14: households value the block themselves, `flat_value`)
    let w = pow(1.0 / stale, 2.0);
    let lim = if h.leasingHold == Some(true) { 0.0 } else { cap };
    (w, lim, ask, mkt)
}
struct Blocks { list: Vec<Block>, by_idx: Vec<Option<usize>>, psf_avg: f64 }
impl Blocks {
    /// The place on the list of the block a row's `blk` names, if the month reads it.
    fn at(&self, blk: f64) -> Option<usize> { if blk >= 0.0 { self.by_idx.get(blk as usize).copied().flatten() } else { None } }
}
fn read_blocks(s: &GameState, parcels: &P, r: &mut Reg, by_hh: bool) -> Blocks {
    let mut memo = r.unitMemo.take().unwrap_or_default();
    let (raw, psf_avg) = raw_blocks(s, parcels, &mut memo, by_hh);
    let keys: Vec<String> = memo.0.iter().filter(|(_, v)| v.get(2).is_some_and(|x| x.0 < s.month.0)).map(|(k, _)| k.clone()).collect();
    for k in keys { memo.remove(&k); }
    r.unitMemo = Some(memo);
    // each block's number in the register: the one it has, or the next for a block it has not met
    let known: HashMap<&str, usize> = r.blocks.iter().enumerate().map(|(i, b)| (b.as_str(), i)).collect();
    let had: Vec<Option<usize>> = raw.iter().map(|x| known.get(x.bbl).copied()).collect();
    let mut met: HashMap<&str, usize> = HashMap::default();
    let mut idx_of = |r: &mut Reg, k: usize, bbl| had[k].unwrap_or_else(|| *met.entry(bbl).or_insert_with(|| { r.blocks.push(bbl.to_string()); r.blocks.len() - 1 }));
    let mut list: Vec<Block> = Vec::with_capacity(raw.len());
    let (mut cum, mut done) = (0.0, 0.0);
    let wI = r.wIsland.0;
    for (k, x) in raw.into_iter().enumerate() {
        let psf = x.psf.unwrap_or(psf_avg);
        if x.mine {
            let cut = if x.cut.is_some() { x.cut } else { x.cap_u.map(|c| (c + 1e-6).floor()) };
            let b = Block { idx: idx_of(r, k, x.bbl), target: round(x.units / wI), let_: (psf * x.unit_sf) / 12.0, unit_sf: x.unit_sf, street: false, cap_u: x.cap_u,
                w: x.w, lim_u: x.lim_u, rel: x.rel, mine: true, cut, ins: Some(0.0), fw: x.fw, ra: x.ra, q: None };
            list.push(b);
            continue;
        }
        cum += x.units / wI;
        let target = round(cum) - done;
        done += target;
        let b = Block { idx: idx_of(r, k, x.bbl), target, let_: (psf * x.unit_sf) / 12.0, unit_sf: x.unit_sf, street: x.street, cap_u: x.cap_u,
            w: x.w, lim_u: x.lim_u, rel: x.rel, mine: false, cut: None, ins: None, fw: x.fw, ra: false, q: None };
        list.push(b);
    }
    let mut by_idx = vec![None; r.blocks.len()];
    for (k, b) in list.iter().enumerate() { by_idx[b.idx] = Some(k); }
    // each flat against the island's typical flat (households.ts readBlocks)
    let (mut q_w, mut q_s) = (0.0, 0.0);
    for b in &list { let mu = b.let_ / b.rel.unwrap_or(1.0); if mu > 0.0 && b.target > 0.0 { q_w += b.target; q_s += b.target * log(mu); } }
    if q_w > 0.0 { let rf = q_s / q_w; for b in list.iter_mut() { let mu = b.let_ / b.rel.unwrap_or(1.0); if mu > 0.0 { b.q = Some(exp(log(mu) - rf)); } } }
    Blocks { list, by_idx, psf_avg }
}
/// households.ts BREAK_FEE_M / `breakLease`: a renter leaving before its lease ends pays the rent to its end, at most two months, from its savings; a block of the player's books it as rent
const BREAK_FEE_M: f64 = 2.0;
fn break_lease(s: &mut GameState, r: &Reg, a: &mut Cols, i: usize) {
    let left = a.leaseEnd.get(i) - s.month.0;
    if !(left > 0.0) { return; }
    let paid = max(0.0, min(a.rent.get(i) * min(left, BREAK_FEE_M), a.sav.get(i)));
    if !(paid > 0.0) { return; }
    let v = a.sav.get(i) - paid;
    a.sav.set(i, v);
    let bi = a.blk.get(i);
    if bi >= 0.0 {
        let bbl = r.blocks[bi as usize].clone();
        if s.holdings.get(&bbl).is_some() {
            let amt = paid * a.wt.get(i);
            s.cash = JsNum(s.cash.0 + amt);
            super::fund::log_books_deed(s, "noi", amt, &bbl, false);
        }
    }
}
/// Concede the physical turn saved by keeping the tenant. A block's marketing
/// delay has already moved its ask in price_flats. It is not extra downtime
/// incurred on every lease, especially those marketed during notice.
fn renewal_offer(b: &Block) -> f64 {
    let face = face_of(b);
    if b.ra { face } else { face * LEASE_M / (LEASE_M + MAKE_READY_M) }
}
fn renew_flat(s: &mut GameState, a: &mut Cols, i: usize, b: &Block, m: f64, offer: f64, by_hh: bool) {
    a.rent.set(i, offer);
    a.renew.set(i, 0.0);
    a.leaseEnd.set(i, a.leaseEnd.get(i) + LEASE_M);
    if by_hh && (b.street || b.mine) {
        flats::record_deal(s, m, b.rel.unwrap_or(1.0) * a.rent.get(i) / max(1.0, b.let_), b.unit_sf * a.wt.get(i), true);
    }
}
/// The renewal offered in one of the player's buildings today, $/sf a year: what the month offers a household there (`renewal_offer`).
pub fn held_renewal_psf(s: &GameState, rec: &ParcelRecord, h: &Holding) -> Option<f64> {
    let cap = lots::use_rentable_sf(rec, "multifamily");
    if !(cap > 0.0) { return None; }
    let unit_sf = max(300.0, flats::flat_unit_sf(rec, cap));
    let (fw, ask, mkt) = held_terms(h, held_flats_door(s, rec, h, cap));
    let b = Block { idx: 0, target: 0.0, let_: ask * unit_sf / 12.0, unit_sf, street: false, cap_u: None, w: None, lim_u: None, rel: Some(if mkt > 0.0 { ask / mkt } else { 1.0 }),
        mine: true, cut: None, ins: None, fw: Some(fw), ra: h.flatsRenew == Some(HoldingFlatsRenew::Ask), q: None };
    Some(renewal_offer(&b) * 12.0 / unit_sf)
}
fn move_within(r: &mut Reg, a: &mut Cols, b: &Block, i: usize, m: f64) -> bool {
    a.blk.set(i, b.idx as f64); a.rent.set(i, face_of(b)); a.free.set(i, free_months_of(b)); a.leaseEnd.set(i, m + 12.0); a.renew.set(i, 0.0);
    r.flow.movedIn = JsNum(r.flow.movedIn.0 + a.wt.get(i));
    true
}
fn settle_doors(mo: &mut Mo) {
    let Some((order, doors)) = mo.doors.as_mut() else { return };
    for k in order.iter() {
        let d = doors.get_mut(k).unwrap();
        if d.h.is_empty() { continue; }
        d.h.sort_by(|p, q| js_cmp(q - p));
        let flats = max(1.0, d.u.ceil());
        let top = if d.h.len() as f64 > flats { max(d.a, d.h[flats as usize]) } else { d.a };
        let h = std::mem::take(&mut d.h);
        for b in h { d.x.push(fixed(min(b, top), 4)); }
    }
}

// ---------------------------------------------------------------- the flats' landlords (streetRolls.ts)
/// What `price_flats` reads of a street block's roll or a held block's flats: its cards of late (`cq`) and its price.
struct Priced<'a> { cq: &'a [FlatRollCqItem], px: Option<JsNum> }
/// What it writes there: this month's cards, if any came, and the price, the wait and the cards' count.
struct Pricing { card: Option<FlatRollCqItem>, px: Option<JsNum>, fm: f64, ld: f64 }
const CARDS_KEPT: usize = FLAT_LOOKBACK_M - 1;
fn cards_of(cq: &Option<Vec<FlatRollCqItem>>) -> &[FlatRollCqItem] { cq.as_deref().unwrap_or(&[]) }
/// The latest months' cards, with this month's.
fn keep_cards(cq: &mut Option<Vec<FlatRollCqItem>>, card: Option<FlatRollCqItem>) {
    let mut hist = cq.take().unwrap_or_default();
    let latest = |v: &mut Vec<FlatRollCqItem>| { v.drain(..v.len().saturating_sub(CARDS_KEPT)); };
    latest(&mut hist);
    if let Some(c) = card { hist.push(c); latest(&mut hist); }
    *cq = if hist.is_empty() { None } else { Some(hist) };
}
fn wait_m(free: f64, k: f64) -> f64 { (free + 1.0) / (2.0 * k) }
fn price_flats(roll: Priced, cards: Option<&Vec<f64>>, free: f64, comp: Option<f64>, idx_now: f64, clock: Option<f64>, ready_m: f64, fresh: f64, own: Option<f64>) -> Pricing {
    let mut now: Vec<f64> = cards.map_or(Vec::new(), |c| c.clone());
    now.sort_by(|p, q| js_cmp(q - p));
    let hist = &roll.cq[roll.cq.len().saturating_sub(CARDS_KEPT)..];
    let past = hist.len();
    let mut pts: Vec<(f64, f64)> = now.iter().map(|x| (*x, 1.0)).collect();
    for h in hist {
        let shift = log(max(1e-9, h.i.0) / max(1e-9, idx_now));
        for x in &h.q { pts.push((x.0 + shift, h.n.0 / h.q.len() as f64)); }
    }
    let card = (FLAT_LOOKBACK_M > 1 && !now.is_empty()).then(|| {
        let k = CARD_Q.min(now.len());
        let q: Vec<JsNum> = (0..k).map(|j| JsNum(fixed(now[(((j as f64) + 0.5) * now.len() as f64 / k as f64).floor() as usize], 4))).collect();
        FlatRollCqItem { i: JsNum(fixed(idx_now, 4)), n: JsNum(now.len() as f64), q }
    });
    let px0 = match roll.px { Some(v) if v.0.is_finite() => v.0, _ => comp.unwrap_or(0.0) };
    let mut px = roll.px;
    let priced = free > 0.0 && clock.is_some();
    let slow = own.unwrap_or(1.0);
    if priced {
        // streetRolls.ts `priceFlats`: a flat's whole time empty, at its own ask against the rents the clock was read at (`comp`), toward the best months on the market plus the make-ready, by the share of the clock that is new this month (`fresh`, 1 / seen)
        let post = match clock { Some(c) => slow * (ready_m + clock_wait_at(c, ready_m, px0, comp)), None => 0.0 };
        px = Some(JsNum(fixed(if post > 0.0 { px0 + fresh * log((MF_BEST_M + ready_m) / post) / MF_EPS } else { px0 }, 5)));
    } else if free > 0.0 && !pts.is_empty() { px = Some(JsNum(fixed(px0, 5))); }
    if !pts.is_empty() && free > 0.0 {
        let months = 1.0 + past as f64;
        let bx = px.map_or(0.0, |v| v.0);
        let mut Wb = 0.0;
        for p in &pts { if p.0 >= bx - 1e-4 { Wb += p.1; } }
        // streetRolls.ts: the wait it prices on, the town's clock at its own ask (its cards before the town has let a flat)
        let fm = match clock { Some(c) => own_wait_at(c, ready_m, px.map_or(px0, |v| v.0), comp, slow), None => min(LEASE_M, wait_m(free, max(1e-9, Wb / months))) };
        return Pricing { card, px, fm: fixed(fm, 2), ld: now.len() as f64 };
    }
    let fm = match clock { Some(c) if free > 0.0 => fixed(own_wait_at(c, ready_m, px.map_or(px0, |v| v.0), comp, slow), 2), _ => 0.0 };
    // a full building asks the street's rent, and over or under it what its own lettings say. (It asked the street's alone, so
    // none could learn that it was too cheap. Moving its last rent by the town's clock instead, with nothing standing empty to
    // time, swung a small town's rents every three years.)
    if let Some(c) = comp.filter(|_| !priced) { px = Some(JsNum(fixed(c - log(slow) / MF_EPS, 5))); }
    Pricing { card, px, fm, ld: 0.0 }
}
/// streetRolls.ts `clockWaitAt`: the months past its make-ready a flat stands empty at ask `x`, off the town's clock.
fn clock_wait_at(clock: f64, ready_m: f64, x: f64, comp: Option<f64>) -> f64 { max(0.0, clock - ready_m) * exp(MF_EPS * (x - comp.unwrap_or(0.0))) }
/// The same in a building that takes `slow` times as long to let as the town's clock says at its ask.
fn own_wait_at(clock: f64, ready_m: f64, x: f64, comp: Option<f64>, slow: f64) -> f64 { max(0.0, slow * (ready_m + clock_wait_at(clock, ready_m, x, comp)) - ready_m) }
/// WHAT A BUILDING'S OWN LETTINGS SAY OF ITS RENT (FLATS_SEARCH_PLAN.md, step 7). Every landlord read the town's average
/// time to let and nothing of its own, so all of them moved their rents by the same step: over fifty years the cheapest
/// quarter of the flats, with a queue for each one that came free, stayed as far under the dearest as the
/// day they were first priced, and a new tower beside them filled in a month.
/// `lx`: the lettings the town's clock looks for from the flats that stood empty in it, at the rent it asked that month.
/// `ln`: those it signed. Both over the clock's own six months, the latest counting most.
/// How far one building's count is news and how far luck is read off the town every month: where the counts lie no wider
/// than chance would throw them (a Poisson's spread is its mean) none of it is news, and the wider they lie past that the
/// more is. That is the gamma-Poisson estimate by moments (Robbins 1956; Efron and Morris 1975): `k` lettings of the town's word
/// to each building's own.
struct Lettings { tie: f64, k: f64 }
use T::RENT_COMP_WINDOW_M as CLOCK_M;
impl Lettings {
    fn count(was: (Option<JsNum>, Option<JsNum>), empty: f64, town: f64, signed: f64) -> (f64, f64) {
        let keep = 1.0 - 1.0 / CLOCK_M;
        (fixed(keep * or(was.0, 0.0) + empty / town, 4), fixed(keep * or(was.1, 0.0) + signed, 4))
    }
    fn of(rows: &[(f64, f64)]) -> Lettings {
        let (x, n) = rows.iter().fold((0.0, 0.0), |t, r| (t.0 + r.0, t.1 + r.1));
        let tie = if x > 0.0 && n > 0.0 { n / x } else { 1.0 };
        let (over, sq) = rows.iter().fold((0.0, 0.0), |t, r| { let e = r.0 * tie; (t.0 + (r.1 - e) * (r.1 - e) - e, t.1 + e * e) });
        Lettings { tie, k: if over > 0.0 && sq > 0.0 { sq / over } else { f64::INFINITY } }
    }
    /// How many times the town's time to let this building takes.
    fn slow(&self, x: f64, n: f64) -> f64 { if self.k.is_finite() { (x * self.tie + self.k) / (n + self.k) } else { 1.0 } }
}
fn flat_wait_at(hist: &[FlatRollCqItem], free: f64, x: f64, idx_now: f64) -> f64 {
    if hist.is_empty() || !(free > 0.0) { return 0.0; }
    let mut W = 0.0;
    for h in hist {
        let shift = log(max(1e-9, h.i.0) / max(1e-9, idx_now));
        for q in &h.q { if q.0 + shift >= x - 1e-9 { W += h.n.0 / h.q.len() as f64; } }
    }
    if W > 0.0 { min(LEASE_M, wait_m(free, W / hist.len() as f64)) } else { LEASE_M }
}
fn flat_comps(s: &GameState, m: f64) -> Option<f64> {
    let (mut sf, mut c) = (0.0, 0.0);
    let now = s.econ.rentIdx.get("multifamily").map_or(f64::NAN, |v| v.0);
    let esc = flats::price_drift(s);
    if let Some(list) = s.econ.deals.as_ref().and_then(|d| d.get("multifamily")) {
        for d in list {
            if !truthy(or(d.r, 0.0)) && d.m.0 > m - 6.0 {
                sf += d.sf.0;
                let i = or(d.i, 0.0);
                // (a letting of some months ago in today's money: the going rent has kept up with prices since, `read_flats`)
                c += (d.c.0 + if truthy(i) && now > 0.0 { log(i / now) } else { 0.0 } + esc * (m - d.m.0)) * d.sf.0;
            }
        }
    }
    if sf > 0.0 { Some(c / sf) } else { None }
}

// ---------------------------------------------------------------- what the month writes back
fn write_rolls(mo: &Mo, s: &mut GameState, r: &Reg, a: &Cols, B: &Blocks, seek_w: f64) {
    let m = s.month.0;
    let (mut street, mut mine): (Vec<&Block>, Vec<&Block>) = (Vec::new(), Vec::new());
    let (mut by_idx, mut mine_ix): (HashMap<usize, &Block>, HashMap<usize, &Block>) = (HashMap::default(), HashMap::default());
    for b in &B.list {
        // a Map's set: a key already there keeps its place and takes the new value
        if b.street { if by_idx.insert(b.idx, b).is_none() { street.push(b); } else { for x in street.iter_mut() { if x.idx == b.idx { *x = b; } } } }
        else if b.mine { if mine_ix.insert(b.idx, b).is_none() { mine.push(b); } else { for x in mine.iter_mut() { if x.idx == b.idx { *x = b; } } } }
    }
    // the block each index is, and its renters in the register's order
    let mut at: Vec<Option<&Block>> = vec![None; r.blocks.len()];
    for b in mine.iter().chain(&street) { at[b.idx] = Some(b); }
    let mut lives: Vec<(usize, usize)> = Vec::new();
    for i in 0..n_of(r) { if a.ten.get(i) == TEN_RENT { let bi = a.blk.get(i) as usize; if at.get(bi).is_some_and(|b| b.is_some()) { lives.push((bi, i)); } } }
    // (block `k`'s stand in `homes` from `from[k]` to `from[k + 1]`)
    let mut from = vec![0; at.len() + 1];
    for (bi, _) in &lives { from[bi + 1] += 1; }
    for k in 0..at.len() { from[k + 1] += from[k]; }
    let (mut next, mut homes) = (from.clone(), vec![0; lives.len()]);
    for (bi, i) in lives { homes[next[bi]] = i; next[bi] += 1; }
    // each block's leases by end and rent, in the order first met, a block's all worked out on one lane
    let mut leases: Vec<Vec<FlatRollLItem>> = lanes::each(at.len(), 64, |k| {
        let Some(b) = at[k] else { return Vec::new() };
        let (mut l, mut keys): (Vec<FlatRollLItem>, Vec<(u64, u64)>) = (Vec::new(), Vec::new());
        for &i in &homes[from[k]..from[k + 1]] {
            let (sf, rent, end) = (a.wt.get(i) * b.unit_sf, fixed((12.0 * a.rent.get(i)) / b.unit_sf, 2), a.leaseEnd.get(i));
            let key = (key_bits(end), key_bits(rent));
            match keys.iter().position(|x| *x == key) { Some(j) => l[j].sf.0 += sf, None => { keys.push(key); l.push(FlatRollLItem { sf: JsNum(sf), rent: JsNum(rent), endM: JsNum(end) }); } }
        }
        for x in &mut l { x.sf = JsNum(round(x.sf.0)); }
        l
    });
    let (mut let_, mut cap, mut unit) = (0.0, 0.0, 0.0);
    let comp = flat_comps(s, m);
    let idx_now = s.econ.rentIdx.get("multifamily").map_or(1.0, |v| v.0);
    let door = |idx: usize| mo.doors.as_ref().and_then(|d| d.1.get(&idx));
    // the town's clock (households.ts `writeRolls`): a flat's whole time empty, over the months of lettings it has
    let (mut new_sf, mut first) = (0.0, m);
    if let Some(list) = s.econ.deals.as_ref().and_then(|d| d.get("multifamily")) {
        for d in list { if !truthy(or(d.r, 0.0)) && d.m.0 > m - CLOCK_M { new_sf += d.sf.0; first = min(first, d.m.0); } }
    }
    let seen = m - first + 1.0;
    let clock = match s.econ.flatSpace.as_ref() { Some(fs) if fs.cap.0 > 0.0 && new_sf > 0.0 => Some((fs.cap.0 - fs.r#let.0) / (new_sf / seen)), _ => None };
    // each building's own lettings beside what the town's clock looks for (from the day the game opens: opening rents are on hold)
    let empty = |b: &Block| max(0.0, b.cap_u.unwrap_or(0.0) - homes[from[b.idx]..from[b.idx + 1]].iter().fold(0.0, |t, &i| t + a.wt.get(i)));
    let count = |b: &Block, was: (Option<JsNum>, Option<JsNum>), ask: f64, c: f64| Lettings::count(was, empty(b), MAKE_READY_M + clock_wait_at(c, MAKE_READY_M, ask, comp), door(b.idx).map_or(0.0, |d| d.n));
    let mut seen_by: Vec<(f64, f64)> = Vec::new();
    if let (Some(c), true) = (clock, m >= 0.0) {
        for b in &street {
            let Some(roll) = s.econ.flatRolls.as_mut().and_then(|f| f.get_mut(&r.blocks[b.idx])) else { continue };
            let row = count(b, (roll.lx, roll.ln), or(roll.px, 0.0), c);
            (roll.lx, roll.ln) = (Some(JsNum(row.0)), Some(JsNum(row.1)));
            seen_by.push(row);
        }
    }
    let town = (!seen_by.is_empty()).then(|| Lettings::of(&seen_by));
    // each street block's roll and its new price: off its own cards, so worked out over the lanes
    let rolls = s.econ.flatRolls.as_ref();
    let priced = lanes::each(street.len(), 64, |k| {
        let (at, d) = (rolls?.position(&r.blocks[street[k].idx])?, door(street[k].idx));
        let roll = &rolls?.0[at].1;
        let own = town.as_ref().map(|t| t.slow(or(roll.lx, 0.0), or(roll.ln, 0.0)));
        Some((at, price_flats(Priced { cq: cards_of(&roll.cq), px: roll.px }, d.map(|d| &d.x), d.map_or(0.0, |d| d.u), comp, idx_now, clock, MAKE_READY_M, 1.0 / seen, own)))
    });
    for (b, priced) in street.iter().zip(priced) {
        let Some((at, p)) = priced else { continue };
        let roll = &mut s.econ.flatRolls.as_mut().unwrap().0[at].1;
        keep_cards(&mut roll.cq, p.card);
        (roll.px, roll.fm, roll.ld) = (p.px, Some(JsNum(p.fm)), Some(JsNum(p.ld)));
        let l = if mine_ix.contains_key(&b.idx) { leases[b.idx].clone() } else { std::mem::take(&mut leases[b.idx]) };
        roll.occ = JsNum(l.iter().fold(0.0, |t, x| t + x.sf.0));
        roll.l = Some(l);
        roll.fw = match b.fw { Some(v) if truthy(v) => Some(JsNum(v)), _ => None };
        let cap_sf = b.cap_u.unwrap_or(0.0) * b.unit_sf;
        let vacant = cap_sf - roll.occ.0 > b.unit_sf;
        if vacant && roll.vac.is_none() { roll.vac = Some(JsNum(m)); } else if !vacant { roll.vac = None; }
        let_ += roll.occ.0; cap += cap_sf; unit += cap_sf / max(1.0, b.cap_u.unwrap_or(1.0));
    }
    for b in &mine {
        let bbl = r.blocks[b.idx].clone();
        if s.holdings.get(&bbl).is_none() { continue; }
        let l = std::mem::take(&mut leases[b.idx]);
        let occ_sf = l.iter().fold(0.0, |t, x| t + x.sf.0);
        let cap_sf = b.cap_u.unwrap_or(0.0) * b.unit_sf;
        let d = door(b.idx);
        let outs = mo.outs.as_ref().and_then(|o| o.1.get(&bbl)).map_or(0.0, |v| v.len() as f64);
        let h = s.holdings.get_mut(&bbl).unwrap();
        let prev = h.flats.as_ref();
        let mut f = HoldingFlats {
            occ: JsNum(occ_sf), vac: prev.and_then(|p| p.vac), l: Some(l), mkt: None, w: None, lim: None, ask: None, px: None, ld: None,
            cq: prev.and_then(|p| p.cq.clone()), fm: None, m: JsNum(m), at: JsNum(0.0), r#in: JsNum(b.ins.unwrap_or(0.0)), out: JsNum(outs), yes: JsNum(0.0),
            fw: None, fr: None, frM: None, lx: None, ln: None,
        };
        let rel = log(max(1e-6, b.rel.unwrap_or(1.0)));
        // (its leasing office goes on from the rent it asks, as a street landlord does)
        if h.flatsPricing == Some(HoldingFlatsPricing::Office) { f.px = prev.and_then(|p| p.px); }
        let own = match (&town, clock) {
            (Some(t), Some(c)) => {
                let (x, n) = count(b, prev.map_or((None, None), |p| (p.lx, p.ln)), rel, c);
                (f.lx, f.ln) = (Some(JsNum(x)), Some(JsNum(n)));
                Some(t.slow(x, n))
            }
            _ => None,
        };
        let p = price_flats(Priced { cq: cards_of(&f.cq), px: f.px }, d.map(|d| &d.x), d.map_or(0.0, |d| d.u), comp, idx_now, clock, MAKE_READY_M, 1.0 / seen, own);
        keep_cards(&mut f.cq, p.card);
        f.px = p.px;
        f.ld = Some(JsNum(d.map_or(0.0, |d| d.x.len() as f64)));
        if let Some(d) = d { for x in &d.x { if *x >= rel - 1e-9 { f.yes = JsNum(f.yes.0 + 1.0); } } }
        let fm = match clock { Some(c) if d.map_or(0.0, |d| d.u) > 0.0 => own_wait_at(c, MAKE_READY_M, rel, comp, own.unwrap_or(1.0)), _ => flat_wait_at(cards_of(&f.cq), d.map_or(0.0, |d| d.u), rel, idx_now) };
        f.fm = Some(JsNum(fixed(fm, 2)));
        let ask = fixed((12.0 * b.let_) / max(1.0, b.unit_sf), 2);
        f.ask = Some(JsNum(ask));
        f.mkt = Some(JsNum(fixed(ask / max(1e-6, b.rel.unwrap_or(1.0)), 2)));
        if let Some(v) = b.fw { if truthy(v) { f.fw = Some(JsNum(v)); } }
        let freed = mo.freed.get(&b.idx).copied().unwrap_or(0.0);
        if freed > 0.0 { f.fr = Some(JsNum(fixed(freed, 2))); f.frM = Some(JsNum(m)); }
        let vacant = cap_sf - occ_sf > b.unit_sf - 0.5;
        if vacant && f.vac.is_none() { f.vac = Some(JsNum(m)); } else if !vacant { f.vac = None; }
        let occ = if cap_sf > 0.0 { min(1.0, occ_sf / cap_sf) } else { 0.0 };
        f.at = JsNum(occ);
        let rr = if occ_sf > 0.0 { Some(fixed(f.l.as_ref().unwrap().iter().fold(0.0, |t, x| t + x.sf.0 * x.rent.0) / occ_sf, 4)) } else { None };
        h.flats = Some(f);
        h.occ = Some(JsNum(occ));
        if let Some(v) = rr { h.resRentPsf = Some(JsNum(v)); }
    }
    let avg_unit = if !street.is_empty() { unit / street.len() as f64 } else { 850.0 };
    s.econ.flatSpace = Some(EconFlatSpace { r#let: JsNum(let_), cap: JsNum(cap), seek: JsNum(seek_w * avg_unit) });
    if let Some(y) = opt(r.moveOutYr) { s.econ.turnMeas.get_or_insert_with(JsMap::new).set("multifamily", JsNum(y)); }
}
fn write_out_why(mo: &mut Mo, s: &mut GameState, parcels: &P, r: &mut Reg) {
    r.flatWhy = Some(JsMap::new());
    let Some((order, mut by)) = mo.outs.take() else { return };
    for bbl in order {
        let l = by.remove(&bbl).unwrap();
        let mut ids: Vec<Option<f64>> = Vec::new();
        for x in l.iter().filter(|x| !x.t.is_empty()).take(4) {
            let mut ev = Ev::new(&format!("household.{}", MOVE_REASONS[x.reason]), x.t.clone());
            ev.a = Some(WhyEventA::Household); ev.bbl = Some(bbl.clone()); ev.n = Some(jm_of(&x.n));
            ids.push(Some(why(s, ev, &[x.cause])));
        }
        let mut cnt = [0.0; 8];
        for x in &l { cnt[x.reason] += 1.0; }
        let mut ks: Vec<usize> = (0..8).filter(|k| cnt[*k] > 0.0).collect();
        ks.sort_by(|p, q| js_cmp(cnt[*q] - cnt[*p]));
        let parts: Vec<String> = ks.iter().map(|k| format!("{} {}", number_to_string(cnt[*k]), REASON_WORD[*k])).collect();
        let addr = lots::resolve_rec_only(parcels, s, &bbl).map_or(bbl.clone(), |r| r.address.clone());
        let n = l.len();
        let mut nm = jm(&[("households", n as f64)]);
        for k in 0..8 { nm.set(MOVE_REASONS[k], JsNum(cnt[k])); }
        let mut ev = Ev::new("flats.out", format!("{} household{} left {} · {}", n, if n == 1 { "" } else { "s" }, addr, parts.join(" · ")));
        ev.a = Some(WhyEventA::Household); ev.bbl = Some(bbl.clone()); ev.n = Some(nm);
        let id = why(s, ev, &ids);
        r.flatWhy.as_mut().unwrap().set(&bbl, JsNum(id));
    }
}
fn compact(r: &mut Reg, a: &mut Cols, gone: &Marks) {
    let n = n_of(r);
    let mut runs: Vec<(usize, usize, usize)> = Vec::new();
    let (mut j, mut i) = (0usize, 0usize);
    while i < n {
        if gone.get(i) { i += 1; continue; }
        let mut end = i + 1;
        while end < n && !gone.get(end) { end += 1; }
        if j != i { runs.push((i, end, j)); }
        j += end - i; i = end;
    }
    // (each column is its own list: shared out)
    lanes::over(&mut cols!(a), if n < 2000 { usize::MAX } else { 2 }, |c| c.close_up(&runs, j, n));
    r.n = JsNum(j as f64);
}
/// A household's kind, which `consolidate` never mixes: its tenure, its people, its age to ten years, and for each
/// earner the standing (retired, looking, ...) or the side of the water the job is on.
fn kind_key(a: &Cols, i: usize) -> [i32; 8] {
    let side = |x: f64| if x >= 0.0 { 1 } else if x < EMP_OFF { 2 } else { x as i32 };
    [a.ten.get(i) as i32, a.adults.get(i) as i32, a.kids.get(i) as i32, a.partner.get(i) as i32, (a.age.get(i) / 10.0) as i32,
        side(a.emp1.get(i)), side(a.emp2.get(i)), side(a.emp3.get(i))]
}
/// THE REGION'S SAMPLE KEPT TO ITS SIZE. Off the island a row stands for `wt` households, and every child who leaves
/// home and every couple that forms splits a row so the two sides weigh the same: the rows multiply while the
/// households do not (a small town: 3,200 rows at year 5, 12,400 at year 50, for a tenth more households). So past
/// MERGE_AT of MAX_AGENTS the lightest are put back together, down to MERGE_TO. Within a kind (`kind_key`), in order of
/// income, neighbours join one row until it weighs `bar`, the least weight that brings the rows down to the target;
/// rows already that heavy are left alone. The households, their people, their earners and their dollars are kept
/// exactly. What cannot be averaged (the employer, the trade, the tastes) is one member's, each as likely as it is
/// heavy, so on average no employer or trade gains or loses anyone.
/// (Merging asked for the same employer, trade, income and savings until 2026-12: no two rows ever matched.)
fn consolidate(R: &mut Rand, r: &mut Reg, a: &mut Cols) {
    let n = n_of(r);
    let mut rows: Vec<([i32; 8], f64, usize)> = (0..n).filter(|&i| a.ten.get(i) != TEN_RENT).map(|i| (kind_key(a, i), a.yperm.get(i), i)).collect();
    rows.sort_unstable_by(|p, q| p.0.cmp(&q.0).then(p.1.total_cmp(&q.1)).then(p.2.cmp(&q.2)));
    let wt: Vec<f64> = rows.iter().map(|x| a.wt.get(x.2)).collect();
    let kinds: Vec<usize> = rows.chunk_by(|p, q| p.0 == q.0).map(|k| k.len()).collect();
    // the light rows of each kind, in bundles that reach the bar (what is left over joins the kind's last bundle)
    let bundles = |bar: f64| -> (Vec<Vec<usize>>, usize) {
        let (mut out, mut heavy): (Vec<Vec<usize>>, usize) = (Vec::new(), 0);
        let mut at = 0;
        for n in &kinds {
            let first = out.len();
            let (mut open, mut sum): (Vec<usize>, f64) = (Vec::new(), 0.0);
            for k in at..at + n {
                if wt[k] >= bar { heavy += 1; } else {
                    open.push(k); sum += wt[k];
                    if sum >= bar { out.push(std::mem::take(&mut open)); sum = 0.0; }
                }
            }
            at += n;
            if open.is_empty() { continue; }
            if out.len() > first { out.last_mut().unwrap().append(&mut open); } else { out.push(open); }
        }
        (out, heavy)
    };
    // the rows a bar leaves: its bundles and its heavy rows, counted
    let left_at = |bar: f64| -> usize {
        let (mut left, mut at) = (0, 0);
        for n in &kinds {
            let (mut bundled, mut open, mut sum) = (0, false, 0.0);
            for w in &wt[at..at + n] {
                if *w >= bar { left += 1; } else {
                    open = true; sum += w;
                    if sum >= bar { bundled += 1; open = false; sum = 0.0; }
                }
            }
            at += n;
            left += if open { bundled.max(1) } else { bundled };
        }
        debug_assert_eq!(left, { let (b, heavy) = bundles(bar); b.len() + heavy });
        left
    };
    let target = (MERGE_TO * MAX_AGENTS) as usize;
    // at twice the mean weight of the target's rows, half of them would do: the bar is below it
    let (mut lo, mut hi) = (0.0, 2.0 * wt.iter().sum::<f64>() / target as f64);
    for _ in 0..24 { let mid = (lo + hi) / 2.0; if left_at(mid) > target { lo = mid; } else { hi = mid; } }
    let mut gone = Marks::new(n);
    for b in bundles(hi).0 {
        let w: f64 = b.iter().map(|&k| wt[k]).sum();
        if b.len() < 2 || !(w > 0.0) { continue; }
        let mut x = R.u() * w;
        let keep = rows[*b.iter().find(|&&k| { x -= wt[k]; x < 0.0 }).unwrap_or(&b[b.len() - 1])].2;
        let rates: [(&Col<f32>, &Col<f32>); 2] = [(&a.debtRate, &a.debt), (&a.mortRate, &a.mort)];
        let rates = rates.map(|(rate, on)| {
            let d: f64 = b.iter().map(|&k| wt[k] * on.get(rows[k].2)).sum();
            if d > 0.0 { b.iter().map(|&k| wt[k] * on.get(rows[k].2) * rate.get(rows[k].2)).sum::<f64>() / d } else { rate.get(keep) }
        });
        a.debtRate.set(keep, rates[0]); a.mortRate.set(keep, rates[1]);
        for c in [&mut a.rent, &mut a.wage1, &mut a.wage2, &mut a.wage3, &mut a.sav, &mut a.debt, &mut a.mort, &mut a.mortPmt, &mut a.hval, &mut a.yperm, &mut a.owed] {
            let v = b.iter().map(|&k| wt[k] * c.get(rows[k].2)).sum::<f64>() / w;
            c.set(keep, v);
        }
        a.wt.set(keep, w);
        for &k in &b { if rows[k].2 != keep { gone.set(rows[k].2, 1); } }
    }
    compact(r, a, &gone);
}
fn spend_shares(gross: f64, med: f64) -> [f64; 6] {
    let zs = T::TAX_Z;
    let z = if gross > 0.0 { log(gross / max(1.0, med)) / T::INCOME_SIGMA } else { zs[0] };
    let mut q = 0usize;
    let t = if z <= zs[0] { 0.0 } else if z >= zs[4] { q = 3; 1.0 } else { while z > zs[q + 1] { q += 1; } (z - zs[q]) / (zs[q + 1] - zs[q]) };
    let cs = ce_share();
    let mut out = [0.0; 6];
    for c in 0..6 { out[c] = cs[q][c] + (cs[(q + 1).min(4)][c] - cs[q][c]) * t; }
    out
}
fn book_spend(r: &mut Reg, a: &Cols, i: usize, spend: f64, sh: [f64; 6]) {
    let ws = a.wt.get(i) * spend;
    let cat = r.flow.spendCat.get_or_insert_with(zero_cat);
    // This month's map is freshly built by zero_cat in SPEND_CATS order.
    // Update amounts in place, without twelve string lookups per household.
    debug_assert!(cat.0.iter().map(|(key, _)| key.as_str()).eq(SPEND_CATS));
    for ((_, v), share) in cat.0.iter_mut().zip(sh) { v.0 += ws * share; }
}
/// What column `c` holds of `x` once it is stored there.
fn kept(c: &Col<f32>, x: f64) -> f64 { c.kept(x) }
/// What a household's month comes to in money, before anything is drawn (tickHouseholdRegister's loop): its free weeks'
/// rent (`off`), its housing, pay, transfers and what it takes home, its columns after it has paid, what it could not
/// pay, what it spent and on what.
#[derive(Clone, Copy, Default)]
struct Money { life: Life, off: f64, housing: f64, gross: f64, xfer: f64, net: f64, yperm: f64, rate: f64, debt: f64, owed: f64, sav: f64, unpaid: f64, spend: f64, shares: [f64; 6] }
impl Money { fn bits(&self) -> [u64; 6] { [self.housing, self.net, self.yperm, self.debt, self.sav, self.spend].map(f64::to_bits) } }
/// THE MONTH'S CHANCES IN A HOUSEHOLD'S LIFE, worked out ahead with its money: what each of its draws has to stay at or over
/// for nothing to happen (a birth, a grown child leaving, a union or a split, a death), in the order they are drawn; `n` of
/// them, or none for a household whose month has more to it (a birthday, a child come of age). Nearly every household draws
/// clear of all of them. One that does not goes back to its first draw and lives its month in full.
#[derive(Clone, Copy, Default)]
struct Life { n: u8, over: [f64; 7] }
impl Life {
    fn of(a: &Cols, i: usize) -> Life {
        let (kids, k_old, others, age, partner) = (a.kids.get(i), a.kOld.get(i), others_of(a, i), a.age.get(i), a.partner.get(i));
        let mut out = Life::default();
        if kids > 0.0 && k_old >= ADULT_AT { return out; }
        let mut chance = |over: f64| { out.over[out.n as usize] = over; out.n += 1; };
        if kids < 8.0 { chance(birth_m(a, i)); }
        if others > 0.0 && (a.oAge.get(i) < 35.0 || is_working(a.emp3.get(i))) { chance(min(1.0, others * FORM_M)); }
        let band = age_band(age);
        if partner == 0.0 && age >= 18.0 { chance(UNION_YR[band] / 24.0); } else if partner == 1.0 { chance(SPLIT_YR[band] / 12.0); }
        if kids > 0.0 { chance(kids * death_m((k_old + a.kYoung.get(i)) / 2.0) + if a.kYoung.get(i) == 0.0 { death_m(0.0) } else { 0.0 }); }
        if others > 0.0 { chance(others * death_m(a.oAge.get(i))); }
        let dies = death_m(age);
        chance(dies);
        if partner == 1.0 { chance(dies); }
        out
    }
    /// Whether nothing happens: the draws taken, or none of them.
    fn quiet(&self, R: &mut Rand) -> bool {
        let was = R.st;
        let clear = self.n > 0 && self.over[..self.n as usize].iter().fold(true, |ok, over| { let u = R.u(); ok & !(u < *over) });
        if !clear { R.st = was; }
        clear
    }
}
/// Reads the household's own row and what the loop holds still (`mo.x`, `mo.ctx`, `mo.qby`, `mainRent`, the asks across
/// the water, `ownMu`, `locMu`).
fn money_month(mo: &Mo, r: &Reg, a: &Cols, i: usize, H: &HomeMkt, mood_x: f64, med: f64) -> Money {
    let ten = a.ten.get(i);
    let (mut housing, mut off) = (0.0, 0.0);
    if ten == TEN_RENT || ten == TEN_MAINLAND { housing = a.rent.get(i); }
    else if ten == TEN_OWN { housing = a.mortPmt.get(i) + (T::TAX_INS / 12.0) * a.hval.get(i); }
    // households.ts: its lease's free weeks, from the first month billed (step 6)
    if ten == TEN_RENT && a.free.get(i) > 0.0 { off = housing * min(1.0, a.free.get(i)); housing -= off; }
    let gross = gross_of(a, i);
    let xfer = fed_transfers(a, i, &mo.x, gross, housing);
    let net = gross * (1.0 - tax_rate(gross * 12.0, &mo.x)) + xfer;
    let yperm = kept(&a.yperm, a.yperm.get(i) + PERM_ROLL * (net - a.yperm.get(i)));
    let credit = a.credit.get(i) as usize;
    let rate = kept(&a.debtRate, mo.x.short + CARD_SPREAD[credit]);
    let mut debt = a.debt.get(i);
    if debt > 0.0 { debt = kept(&a.debt, debt * (1.0 + rate / 12.0)); }
    let min_pay = if debt > 25.0 { debt * (rate / 12.0 + MIN_PRINCIPAL) } else { debt };
    let target = buffer_of(a, i) * yperm + (if plans_to_buy(mo, r, a, i, H) { (DOWN_SAVE + CLOSING) * H.starter } else { 0.0 })
        + (if ten == TEN_DOUBLED && lend_pay(a, i) > 0.0 { MOVE_IN_SAVE * max(1.0, main_rent_for(r, a, i)) } else { 0.0 });
    let limit = CARD_LIMIT[credit] * 12.0 * max(0.0, yperm);
    let room0 = max(0.0, limit - max(0.0, debt - min_pay));
    let had = a.sav.get(i);
    let can = had + net - min_pay - housing + room0;
    let sub = subsistence(&mo.x, a.adults.get(i) + a.kids.get(i));
    let free = yperm - housing - min_pay;
    let want = max(sub, free + max(0.0, free) * (mood_x - 1.0) + KAPPA * (had - target));
    let spend = if can < 0.0 { sub } else { min(want, can) };
    let mut cash = had + net - spend - min_pay - housing;
    debt = kept(&a.debt, max(0.0, debt - min_pay));
    if cash < 0.0 {
        let b = min(-cash, max(0.0, limit - debt));
        debt = kept(&a.debt, debt + b); cash += b;
    }
    let (mut unpaid, mut owed) = (0.0, a.owed.get(i));
    if cash < -1.0 { unpaid = if housing > 0.0 { min(housing, -cash) } else { 0.0 }; cash = 0.0; }
    else if owed > 0.0 { let p = min(owed, max(0.0, cash - sub)); owed = kept(&a.owed, owed + -p); cash -= p; if owed < 1.0 { owed = 0.0; } }
    else if cash > 1.5 * target && debt > 0.0 { let p = min(debt, cash - target); debt = kept(&a.debt, debt + -p); cash -= p; }
    owed = kept(&a.owed, owed + unpaid);
    Money { life: Life::of(a, i), off, housing, gross, xfer, net, yperm, rate, debt, owed, sav: kept(&a.sav, cash), unpaid, spend, shares: spend_shares(pay_of(a, i), med) }
}
fn first_month(r: &mut Reg, a: &mut Cols, i: usize, x: &X) {
    let w = a.wt.get(i);
    let gross = gross_of(a, i);
    let housing = a.rent.get(i);
    let xfer = fed_transfers(a, i, x, gross, housing);
    let net = gross * (1.0 - tax_rate(gross * 12.0, x)) + xfer;
    add(&mut r.flow.transfers, w * xfer);
    let target = buffer_of(a, i) * a.yperm.get(i);
    let spend = max(subsistence(x, a.adults.get(i) + a.kids.get(i)), a.yperm.get(i) - housing + KAPPA * (a.sav.get(i) - target));
    let v = max(0.0, a.sav.get(i) + net - spend - housing); a.sav.set(i, v);
    r.flow.spend = JsNum(r.flow.spend.0 + w * spend); r.flow.income = JsNum(r.flow.income.0 + w * net);
    book_spend(r, a, i, spend, spend_shares(pay_of(a, i), median_income(x)));
}
fn roll_spend_year(s: &mut GameState, r: &mut Reg, a: &Cols) {
    let k = 1.0 / 12.0;
    let roll = |prev: Option<f64>, x: f64| match prev { None => x, Some(p) => p + k * (x - p) };
    let mut hh = 0.0;
    for i in 0..n_of(r) { hh += a.wt.get(i); }
    let unemp = or(s.econ.unemployment, 0.0);
    if r.yr.is_none() {
        r.yr = Some(HouseholdRegisterYr { cat: JsMap::new(), income: r.flow.income, layoffs: JsNum(or(r.flow.layoffs, 0.0)), unemp: JsNum(unemp), wage: Some(r.wageRef), hh: Some(JsNum(hh)), noted: JsMap::new() });
    }
    let cat = r.flow.spendCat.clone().unwrap_or_else(zero_cat);
    let (f_income, f_layoffs) = (r.flow.income.0, or(r.flow.layoffs, 0.0));
    let wage_ref = r.wageRef.0;
    let lab_u = unemp;
    for c in SPEND_CATS {
        let y = r.yr.as_ref().unwrap();
        let prev = mget(&y.cat, c);
        let now = mget(&cat, c).unwrap_or(f64::NAN);
        let chg = if prev.is_some_and(truthy) { now / prev.unwrap() - 1.0 } else { 0.0 };
        let real = (1.0 + chg) * (or(y.hh, hh) / max(1.0, hh)) * or(y.wage, wage_ref) / max(1e-9, wage_ref) - 1.0;
        let hurt = f_layoffs > 1.2 * y.layoffs.0 || f_income < (1.0 - SPEND_NOTE) * y.income.0 || lab_u > y.unemp.0 + 0.005;
        let noted = mget(&y.noted, c).unwrap_or(-99.0);
        if prev.is_some_and(truthy) && real < -SPEND_NOTE && hurt && !(s.month.0 - noted < 12.0) {
            let (yl, yi, yu) = (y.layoffs.0, y.income.0, y.unemp.0);
            r.yr.as_mut().unwrap().noted.set(c, JsNum(s.month.0));
            let word = T::get(T::CAT_WORD, c).unwrap();
            let mut ev = Ev::new("households.spend", format!("Households spent {}% less each on {word} than over the past year, after pay growth · {} laid off in the year · {}% unemployed",
                to_fixed(100.0 * -real, 1), fmt0(12.0 * yl), to_fixed(100.0 * lab_u, 1)));
            ev.a = Some(WhyEventA::Household); ev.aid = Some(c.into()); ev.name = Some(word.into());
            ev.n = Some(jm(&[("spend", now), ("spendYear", chg), ("real", real), ("income", f_income / max(1.0, yi) - 1.0), ("layoffs", f_layoffs), ("layoffsYear", 12.0 * yl), ("unemp", lab_u), ("unempYear", lab_u - yu)]));
            let mut causes: Vec<Option<f64>> = r.layoffWhy.as_ref().map_or(Vec::new(), |w| w.0.iter().take(3).map(|(_, v)| Some(v.0)).collect());
            causes.push(why_econ::why_town(s));
            why(s, ev, &causes);
        }
        let y = r.yr.as_mut().unwrap();
        y.cat.set(c, JsNum(roll(prev, now)));
    }
    let y = r.yr.as_mut().unwrap();
    y.income = JsNum(roll(Some(y.income.0), f_income));
    y.layoffs = JsNum(roll(Some(y.layoffs.0), f_layoffs));
    y.unemp = JsNum(roll(Some(y.unemp.0), lab_u));
    y.wage = Some(JsNum(roll(opt(y.wage), wage_ref)));
    y.hh = Some(JsNum(roll(opt(y.hh), hh)));
}

// ---------------------------------------------------------------- the opening's register
const REGION_N: usize = 2000;
const MORTGAGED: f64 = 0.62;
const AGE_ALL: [f64; 6] = [0.05, 0.16, 0.17, 0.17, 0.19, 0.26];
/// households.ts seedHouseholdRegister: the town's renters, one agent a flat its blocks let (at their rents, screened
/// to an income), and the region's sample (owners by age and income score, the rest renting across the water),
/// weighted to the jobs the town opens with.
pub fn seed_household_register(s: &mut GameState, parcels: &P) -> Reg {
    let e = &s.econ;
    let wage = or(e.wageIdx, 1.0);
    let rent0 = e.effRentIdx.as_ref().and_then(|m| m.get("multifamily")).or_else(|| e.rentIdx.get("multifamily")).map_or(1.0, |v| v.0);
    let text = format!(r#"{{"v":1,"n":0,"cap":0,"nextId":1,"wIsland":1,"wRegion":1,"wageRef":{w},"costRef":{c},"homeRef":{w},"renterInc":1,"mainRent":0,"blocks":[],"rent0":{r0},"wage0":{w},"flow":{{"movedOut":0,"movedIn":0,"evictions":0,"foreclosures":0,"spend":0,"income":0}}}}"#,
        w = serde_json::to_string(&wage).unwrap(), c = serde_json::to_string(&e.costIdx.0).unwrap(), r0 = serde_json::to_string(&rent0).unwrap());
    let mut r: Reg = serde_json::from_str(&text).expect("the opening's register");
    let mut a: Cols = crate::creation::load::household_arrays(0);
    let mut mo = Mo {
        R: Rand::of(s), x: X::of(s), settling: false, ctx: None, qby: Vec::new(), held: None,
        mine: s.holdings.0.iter().map(|(k, _)| k.clone()).collect(), outs: Some((Vec::new(), HashMap::default())), doors: None,
        own_move_yr: own_move_yr(), stirred: Marks::new(0), freed: HashMap::default(),
    };
    let u0 = mo.x.unemployment.unwrap_or(0.05);
    let mut B = read_blocks(s, parcels, &mut r, false);
    let units = B.list.iter().fold(0.0, |t, b| t + b.target);
    if units + REGION_N as f64 > MAX_AGENTS { r.wIsland = JsNum(2.0); B = read_blocks(s, parcels, &mut r, false); }
    let mut rents: Vec<f64> = Vec::new();
    for b in &B.list {
        let mut k = 0.0;
        while k < b.target {
            let i = add_agent(&mut r, &mut a);
            a.wt.set(i, r.wIsland.0); a.ten.set(i, TEN_RENT); a.blk.set(i, b.idx as f64);
            let z = mo.R.n();
            a.rent.set(i, b.let_ * exp(0.06 * z));
            let u = mo.R.u();
            a.leaseEnd.set(i, s.month.0 + 1.0 + (u * 12.0).floor());
            rents.push(a.rent.get(i));
            k += 1.0;
        }
    }
    let mut sorted = rents.clone();
    sorted.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));
    let rent_med = if sorted.is_empty() { (B.psf_avg * 850.0) / 12.0 } else { sorted[sorted.len() >> 1] };
    let n = n_of(&r);
    let zs: Vec<f64> = (0..n * SCREEN_TRIES).map(|_| mo.R.n()).collect();
    let burden_med = |med: f64| -> f64 {
        let mut b: Vec<f64> = (0..n).map(|i| (12.0 * a.rent.get(i)) / screened(med, a.rent.get(i), |k| zs[i * SCREEN_TRIES + k])).collect();
        // Float64Array.prototype.sort: ascending, NaN last
        b.sort_by(|x, y| match (x.is_nan(), y.is_nan()) { (true, true) => std::cmp::Ordering::Equal, (true, false) => std::cmp::Ordering::Greater, (false, true) => std::cmp::Ordering::Less, _ => x.partial_cmp(y).unwrap() });
        if b.is_empty() { T::HH_RENT_SHARE0 } else { b[b.len() >> 1] }
    };
    let (mut lo, mut hi) = ((12.0 * rent_med) / T::HH_RENT_SHARE0 / 4.0, (12.0 * rent_med) / T::HH_RENT_SHARE0 * 4.0);
    for _ in 0..40 { let mid = (lo * hi).sqrt(); if burden_med(mid) > T::HH_RENT_SHARE0 { lo = mid; } else { hi = mid; } }
    let inc_med = (lo * hi).sqrt();
    r.renterInc = JsNum(inc_med / max(1.0, median_income(&mo.x)));
    r.mainRent = JsNum(rent_med);
    for i in 0..n {
        let income = screened(inc_med, a.rent.get(i), |k| zs[i * SCREEN_TRIES + k]);
        fill_people(&mut mo.R, &mut a, i, &AGE_RENT, income, u0, 1.0);
        fill_money(&mut mo.R, &mut a, i, income, false, &mo.x);
    }
    let lf_of = |a: &Cols, i: usize| [a.emp1.get(i), a.emp2.get(i), a.emp3.get(i)].iter().filter(|x| **x != EMP_NONE && **x != EMP_RETIRED).count() as f64;
    let mut island_lf = 0.0;
    for i in 0..n { island_lf += r.wIsland.0 * lf_of(&a, i); }
    let first = n;
    let (mut score, mut inc) = (Vec::with_capacity(REGION_N), Vec::with_capacity(REGION_N));
    let mut sample_lf = 0.0;
    for _ in 0..REGION_N {
        let i = add_agent(&mut r, &mut a);
        let income = median_income(&mo.x) * exp(T::INCOME_SIGMA * mo.R.n());
        inc.push(income);
        fill_people(&mut mo.R, &mut a, i, &AGE_ALL, income, u0, SS_REPLACE);
        sample_lf += lf_of(&a, i);
        score.push(log(income / median_income(&mo.x)) + 0.8 * mo.R.n());
    }
    let lf_need = s.econ.jobs.map_or(0.0, |v| v.0) / max(0.5, 1.0 - u0);
    r.wRegion = JsNum(max(0.01, (lf_need - island_lf) / max(1.0, sample_lf)));
    for k in 0..REGION_N { a.wt.set(first + k, r.wRegion.0); }
    let (mut isl_b, mut reg_b) = ([0.0; 6], [0.0; 6]);
    for i in 0..first { isl_b[age_band(a.age.get(i))] += r.wIsland.0; }
    let mut by_band: Vec<Vec<f64>> = vec![Vec::new(); 6];
    for k in 0..REGION_N { let b = age_band(a.age.get(first + k)); reg_b[b] += r.wRegion.0; by_band[b].push(score[k]); }
    let cut_b: Vec<f64> = by_band.iter().enumerate().map(|(b, l)| {
        let own = OWN_BY_AGE[b] * (isl_b[b] + reg_b[b]);
        let n_own = min(l.len() as f64, round(own / r.wRegion.0));
        if n_own <= 0.0 { return f64::INFINITY; }
        let mut d = l.clone();
        crate::month::firmops::js_sort_by(&mut d, |x, y| y - x);
        d[n_own as usize - 1]
    }).collect();
    let m_rate = mortgage_rate(&mo.x);
    for k in 0..REGION_N {
        let i = first + k;
        let income = inc[k];
        let owner = score[k] >= cut_b[age_band(a.age.get(i))];
        fill_money(&mut mo.R, &mut a, i, income, owner, &mo.x);
        if owner {
            a.ten.set(i, TEN_OWN);
            if mo.R.u() < MORTGAGED {
                let rate = max(0.025, min(0.12, m_rate - 0.01 + 0.01 * mo.R.n()));
                let left = 24.0 + (mo.R.u() * 312.0).floor();
                let pmt = 0.20 * (income / 12.0) * exp(0.25 * mo.R.n());
                let m = rate / 12.0;
                a.mortRate.set(i, rate); a.mortPmt.set(i, pmt);
                a.mort.set(i, (pmt * (1.0 - pow(1.0 + m, -left))) / m);
                let mort = a.mort.get(i);
                a.hval.set(i, mort / (0.35 + 0.5 * mo.R.u()));
            } else {
                a.hval.set(i, 4.0 * income * exp(0.3 * mo.R.n()));
            }
        } else {
            a.ten.set(i, TEN_MAINLAND);
            let pay = pay_of(&a, i);
            a.rent.set(i, if pay > 0.0 { min(rent_med, (SCREEN * pay) / 12.0) } else { rent_med });
        }
    }
    for i in 0..n_of(&r) { open_perm_income(&mut a, i, &mo.x); }
    mo.R.done(s);
    r.a = Some(a.into());
    r
}

// ---------------------------------------------------------------- the month
/// households.ts tickHouseholdRegister
pub fn tick_household_register(s: &mut GameState, parcels: &P) {
    if s.households.is_none() { let r = seed_household_register(s, parcels); s.households = Some(r); return; }
    if s.households.as_ref().unwrap().a.is_none() { panic!("households: a packed register (unpackHouseholds) is not ported"); }
    // the register leaves the state for the month (a stand-in holds its place for the causes, `with_reg`)
    let reg = s.households.as_mut().unwrap();
    let mut a = whole(reg.a.take().unwrap());
    // (the stand-in goes without the long lists no cause reads)
    // Consume the last tour even in a month with no listings. Old saves and
    // first-time seekers have only the search they can make today.
    let prior = reg.tours.take();
    let lists = (reg.firmHc.take(), reg.unitMemo.take(), reg.buyers.take());
    let stand_in = reg.clone();
    let mut r = std::mem::replace(reg, stand_in);
    (r.firmHc, r.unitMemo, r.buyers) = lists;
    let x = X::of(s);
    let m = s.month.0;
    let mut mo = Mo {
        R: Rand::of(s), x, settling: false, ctx: None, qby: Vec::new(), held: None,
        mine: s.holdings.0.iter().map(|(k, _)| k.clone()).collect(), outs: Some((Vec::new(), HashMap::default())), doors: None,
        own_move_yr: own_move_yr(), stirred: Marks::new(0), freed: HashMap::default(),
    };
    let D = read_demand(s);
    let by_hh = D.is_some() && r.locMu.is_some() && s.econ.flatRolls.as_ref().is_some_and(|f| !f.0.is_empty());
    let mut B = read_blocks(s, parcels, &mut r, by_hh);
    r.flow = HouseholdFlows {
        movedOut: JsNum(0.0), movedIn: JsNum(0.0), evictions: JsNum(0.0), foreclosures: JsNum(0.0), evictIsland: None, evictJobless: None,
        spend: JsNum(0.0), income: JsNum(0.0), arrived: Some(JsNum(0.0)), left: Some(JsNum(0.0)), bought: Some(JsNum(0.0)), sold: Some(JsNum(0.0)),
        out: Some(zero_out()), leaseEnds: Some(JsNum(0.0)), leaseMoves: Some(JsNum(0.0)), formed: Some(JsNum(0.0)), rebought: Some(JsNum(0.0)),
        hires: Some(JsNum(0.0)), quits: Some(JsNum(0.0)), layoffs: Some(JsNum(0.0)), filled: Some(JsNum(0.0)),
        births: Some(JsNum(0.0)), deaths: Some(JsNum(0.0)), unions: Some(JsNum(0.0)), splits: Some(JsNum(0.0)), spendCat: Some(zero_cat()), transfers: Some(JsNum(0.0)),
    };
    let med = median_income(&mo.x);
    let wage = mo.x.wage_idx;
    let cost = s.econ.costIdx.0;
    let home = wage;
    let gW = wage / max(1e-9, r.wageRef.0);
    let gH = home / max(1e-9, r.homeRef.0);
    r.wageRef = JsNum(wage); r.costRef = JsNum(cost); r.homeRef = JsNum(home);
    let pay_idx: Option<Vec<f64>> = s.econ.eco.as_ref().and_then(|e| e.payIdx.as_ref()).map(|v| v.iter().map(|x| x.0).collect());
    let g_ind: Option<Vec<f64>> = match (&pay_idx, &r.payRef) {
        (Some(p), Some(pr)) if pr.len() == p.len() => Some(p.iter().enumerate().map(|(i, v)| v / max(1e-9, pr[i].0)).collect()),
        _ => None,
    };
    if let Some(p) = &pay_idx { r.payRef = Some(p.iter().map(|v| JsNum(*v)).collect()); }
    let mut hh_now = 0.0;
    for i in 0..n_of(&r) { hh_now += a.wt.get(i); }
    r.hhRef = Some(JsNum(hh_now));
    shelter_read(&mut r, &a, s);
    let n0 = n_of(&r);
    if let Some(D) = D.as_ref() {
        if r.firmHc.is_none() {
            mo.settling = true;
            let n = n_of(&r);
            match_jobs(&mut mo, s, &mut r, &mut a, D, n, &[0.0; N_IND]);
            mo.settling = false;
            settle_labour(&mut mo, s, &mut r, &mut a, D);
            for i in 0..n_of(&r) { open_perm_income(&mut a, i, &mo.x); }
        }
    }
    let (mut lf, mut un) = (0.0, 0.0);
    let mut lost = [0.0; N_IND];
    {
        let sep = sep_rate(&r);
        // a row's month moves its own row alone, so a column at a time comes to the same; the draws stay in the rows' order
        let f = |ind: f64| match &g_ind { Some(g) if ind != IND_NONE => g[ind as usize], _ => gW };
        lanes::over(&mut [(&mut a.wage1, Some(&a.ind1)), (&mut a.wage2, Some(&a.ind2)), (&mut a.wage3, Some(&a.ind3)), (&mut a.yperm, None)], 1, |(c, ind)| match ind {
            Some(ind) => scale(c, n0, |i| f(ind.get(i))),
            None => scale(c, n0, |_| gW),
        });
        for i in 0..n0 {
            let t = a.ten.get(i);
            if t == TEN_MAINLAND && is_twelfth(m + a.id.get(i)) { let v = main_rent_for(&r, &a, i); a.rent.set(i, v); }
            if t == TEN_OWN { let v = a.hval.get(i) * gH; a.hval.set(i, v); }
        }
        // every slot in the labour force, and whether its firm has gone
        let slots = gather_parts(4096, n0, |i, v| for k in 0..3 {
            let x = emp_g(&a, k, i);
            if x != EMP_NONE && x != EMP_RETIRED { v.push((i, k, x, D.as_ref().is_some_and(|D| is_placed(x) && D.place(x).is_none()))); }
        });
        // each trade's workers, and those whose firm has gone (the last place: work in no trade)
        let trade = |a: &Cols, k: usize, i: usize| { let t = ind_g(a, k, i); if t == IND_NONE { N_IND } else { t as usize } };
        let (mut at_work, mut closed) = ([0.0; N_IND + 1], [0.0; N_IND + 1]);
        for &(i, k, x, shut) in slots.iter().flatten() { if x != EMP_UNEMP { let (t, w) = (trade(&a, k, i), a.wt.get(i)); at_work[t] += w; if shut { closed[t] += w; } } }
        let sep: [f64; N_IND + 1] = std::array::from_fn(|t| sep_after(sep, at_work[t], closed[t]));
        for (i, k, x, shut) in slots.into_iter().flatten() {
            let w = a.wt.get(i);
            let t = trade(&a, k, i);
            let out = x != EMP_UNEMP && (shut || mo.R.u() < sep[t]);
            if out && !shut && t < N_IND { lost[t] += w; }
            if out { emp_c(&mut a, k).set(i, EMP_UNEMP); un_c(&mut a, k).set(i, 0.0); add(&mut r.flow.layoffs, w); }
            lf += w;
            if out || x == EMP_UNEMP { un += w; }
        }
    }
    ensure_cap(&mut r, &mut a, room_for(n0));
    let n1 = n0;
    let mut gone = Marks::new(n1);
    if D.is_none() {
        let target = mo.x.unemployment.unwrap_or(0.05) * lf;
        let find = if un > 0.0 { max(0.0, min(1.0, (un - target) / un)) } else { 0.0 };
        for i in 0..n0 {
            if a.emp1.get(i) == EMP_UNEMP { find_work(&mut mo.R, find, &mut a.emp1, &mut a.wage1, &mut a.un1, i); }
            if a.emp2.get(i) == EMP_UNEMP { find_work(&mut mo.R, find, &mut a.emp2, &mut a.wage2, &mut a.un2, i); }
            if a.emp3.get(i) == EMP_UNEMP { find_work(&mut mo.R, find, &mut a.emp3, &mut a.wage3, &mut a.un3, i); }
        }
    }
    let mood = s.econ.nat.as_ref().and_then(|n| n.dem.as_ref()).and_then(|d| d.cMood).map_or(0.0, |v| v.0);
    if r.mood0.is_none() { r.mood0 = Some(JsNum(mood)); }
    let mood_x = exp(mood - r.mood0.unwrap().0);
    let H = home_market(&mo.x);
    // each block's renters now: their weight and their rows
    let mut at_start: Vec<(f64, usize)> = vec![(0.0, 0); r.blocks.len()];
    for i in 0..n1 { if a.ten.get(i) == TEN_RENT { let bi = a.blk.get(i); if bi >= 0.0 { if let Some(x) = at_start.get_mut(bi as usize) { x.0 += a.wt.get(i); x.1 += 1; } } } }
    let (mut let_sum, mut let_n) = (0.0, 0.0);
    for b in &B.list { let_sum += b.target * b.let_; let_n += b.target; }
    let let_avg = if let_n > 0.0 { let_sum / let_n } else { r.mainRent.0 };
    mo.qby = vec![1.0; r.blocks.len()];
    for b in &B.list { if let Some(q) = b.q { mo.qby[b.idx] = q; } }
    mo.ctx = Some(let_avg);
    if m > 0.0 { remember_main_rents(&mut r); }
    tick_mainland(&mut mo, &mut r, &mut a, cost, s.econ.capRate.get("multifamily").map_or(1.0, |v| v.0), m);
    let mut pool: Vec<usize> = Vec::new();
    for i in 0..n1 { if !gone.get(i) && a.ten.get(i) == TEN_MAINLAND { pool.push(i); } }
    let (mut singles_isl, mut singles_reg): (Vec<usize>, Vec<usize>) = (Vec::new(), Vec::new());
    for i in 0..n1 { if a.adults.get(i) == 1.0 && a.age.get(i) >= 18.0 { if a.ten.get(i) == TEN_RENT { singles_isl.push(i) } else { singles_reg.push(i) } } }
    let cum_of = |l: &[usize], a: &Cols| { let mut t = 0.0; l.iter().map(|&j| { t += a.wt.get(j); t }).collect::<Vec<f64>>() };
    let (cum_isl, cum_reg) = (cum_of(&singles_isl, &a), cum_of(&singles_reg, &a));
    let mut at_home: Vec<usize> = Vec::new();
    for i in 0..n1 { if others_of(&a, i) > 0.0 && a.oAge.get(i) < 40.0 { at_home.push(i); } }
    // each household's month in money is worked out ahead on the lanes, some thousands of rows at a time, and again in
    // its turn if a turn before it has written its row (`stirred`)
    const AHEAD: usize = 8192;
    mo.stirred = Marks::new(n1);
    let mut ahead: Vec<Money> = Vec::new();
    for i in 0..n1 {
        if i % AHEAD == 0 { ahead = lanes::each(AHEAD.min(n1 - i), 200, |k| if gone.get(i + k) { Money::default() } else { money_month(&mo, &r, &a, i + k, &H, mood_x, med) }); }
        if gone.get(i) { continue; }
        let w = a.wt.get(i);
        let ten = a.ten.get(i);
        let paid = if mo.stirred.get(i) { money_month(&mo, &r, &a, i, &H, mood_x, med) } else { ahead[i % AHEAD] };
        debug_assert_eq!(paid.bits(), money_month(&mo, &r, &a, i, &H, mood_x, med).bits());
        let Money { housing, gross, unpaid, .. } = paid;
        if ten == TEN_RENT && a.free.get(i) > 0.0 {
            let fl = max(0.0, a.free.get(i) - 1.0); a.free.set(i, fl);
            let bk = a.blk.get(i);
            if bk >= 0.0 { *mo.freed.entry(bk as usize).or_insert(0.0) += w * paid.off; }
        }
        add(&mut r.flow.transfers, w * paid.xfer);
        a.yperm.set(i, paid.yperm); a.debtRate.set(i, paid.rate); a.debt.set(i, paid.debt); a.owed.set(i, paid.owed); a.sav.set(i, paid.sav);
        r.flow.spend = JsNum(r.flow.spend.0 + w * paid.spend); r.flow.income = JsNum(r.flow.income.0 + w * paid.net);
        book_spend(&mut r, &a, i, paid.spend, paid.shares);
        if ten == TEN_OWN && a.mort.get(i) > 0.0 && !(unpaid > 0.0) {
            let princ = a.mortPmt.get(i) - (a.mort.get(i) * a.mortRate.get(i)) / 12.0;
            let v = max(0.0, a.mort.get(i) - max(0.0, princ)); a.mort.set(i, v);
            if a.mort.get(i) <= 1.0 { a.mort.set(i, 0.0); a.mortPmt.set(i, 0.0); }
        }
        if a.owed.get(i) > 0.0 { if a.arrears.get(i) < 255.0 { a.arrears.add(i, 1.0); } } else { a.arrears.set(i, 0.0); }
        if unpaid > 0.0 {
            if a.arrears.get(i) == 2.0 && a.credit.get(i) < 3.0 { a.credit.add(i, 1.0); }
            a.clean.set(i, 0.0);
        } else if !(a.owed.get(i) > 0.0) {
            if a.clean.get(i) < 255.0 { a.clean.add(i, 1.0); }
            if a.clean.get(i) >= 36.0 && a.credit.get(i) > 0.0 { a.credit.add(i, -1.0); a.clean.set(i, 0.0); }
        }
        if (ten == TEN_RENT || ten == TEN_MAINLAND) && a.arrears.get(i) >= EVICT_M && a.owed.get(i) >= EVICT_OWED * a.rent.get(i) {
            r.flow.evictions = JsNum(r.flow.evictions.0 + w);
            if ten == TEN_RENT { add(&mut r.flow.evictIsland, w); }
            if !(is_working(a.emp1.get(i)) || is_working(a.emp2.get(i)) || is_working(a.emp3.get(i))) { add(&mut r.flow.evictJobless, w); }
            let (owed, months) = (a.owed.get(i), a.arrears.get(i));
            a.owed.set(i, 0.0); a.arrears.set(i, 0.0);
            if ten == TEN_RENT {
                r.flow.movedOut = JsNum(r.flow.movedOut.0 + w);
                note_out(&mut mo, s, &mut r, &a, i, "evict", Some(Box::new(move |_| (nv(&[("owed", owed), ("months", months)]),
                    format!("A household was evicted · ${} owed after {} months behind", fmt0(owed), number_to_string(months)), None))));
            }
            let pay = lend_pay(&a, i);
            if gross > 0.0 && pay > 0.0 {
                if ten == TEN_RENT { r.flow.movedOut = JsNum(r.flow.movedOut.0 - w); to_mainland(&mut mo, &mut r, &mut a, i, &pool, &mut gone, Some(false)); continue; }
                let v = min(a.rent.get(i), (T::HH_RENT_SHARE0 * pay) / 12.0); a.rent.set(i, v);
            } else { a.ten.set(i, TEN_DOUBLED); a.rent.set(i, 0.0); a.blk.set(i, -1.0); }
        } else if ten == TEN_OWN && a.arrears.get(i) >= FORECLOSE_M && a.owed.get(i) >= FORECLOSE_OWED * max(1.0, housing) {
            r.flow.foreclosures = JsNum(r.flow.foreclosures.0 + w);
            r.resale = Some(JsNum(or(r.resale, 0.0) + w));
            a.owed.set(i, 0.0); a.arrears.set(i, 0.0); a.ten.set(i, TEN_DOUBLED); a.mort.set(i, 0.0); a.mortPmt.set(i, 0.0); a.hval.set(i, 0.0);
        } else if m < 0.0 && ready_to_rent(&r, &a, i) && main_has_room(&mut mo, &r, &a, i) {
            a.ten.set(i, TEN_MAINLAND); let v = sign_mainland(&mut r, &a, i); a.rent.set(i, v); a.disp.set(i, 0.0);
        }
        let birthday = is_twelfth(m + a.id.get(i)) && a.age.get(i) < 110.0;
        // (what has happened to it this far this month moves its money and its home, and none of its people)
        debug_assert!(paid.life.over == Life::of(&a, i).over);
        if !birthday && paid.life.quiet(&mut mo.R) { continue; }
        if birthday {
            a.age.add(i, 1.0);
            if a.kids.get(i) > 0.0 { a.kOld.add(i, 1.0); a.kYoung.add(i, 1.0); }
            if others_of(&a, i) > 0.0 && a.oAge.get(i) < 110.0 {
                a.oAge.add(i, 1.0);
                let o = a.oAge.get(i);
                if a.emp3.get(i) == EMP_NONE && o > ADULT_AT && o < 35.0 {
                    let (p0, p1) = (young_lf(o - 1.0), young_lf(o));
                    if p1 > p0 && mo.R.u() < (p1 - p0) / (1.0 - p0) { enter_labour_force(&mut a, i, &mo.x); }
                }
            }
            if a.age.get(i) > LF_AGE[0].0 {
                let h = 1.0 - lf_age(a.age.get(i)) / lf_age(a.age.get(i) - 1.0);
                if mo.R.u() < h { retire(&mut a.emp1, &mut a.wage1, i); }
                if mo.R.u() < h { retire(&mut a.emp2, &mut a.wage2, i); }
            }
        }
        if a.kids.get(i) < 8.0 && mo.R.u() < birth_m(&a, i) {
            if a.kids.get(i) == 0.0 { a.kOld.set(i, 0.0); }
            a.kids.add(i, 1.0); a.kYoung.set(i, 0.0);
            add(&mut r.flow.births, w);
        }
        if a.kids.get(i) > 0.0 && a.kOld.get(i) >= ADULT_AT {
            let k0 = a.kids.get(i);
            a.kids.add(i, -1.0);
            if a.kids.get(i) == 0.0 { a.kOld.set(i, 0.0); a.kYoung.set(i, 0.0); }
            else { let v = if a.kids.get(i) == 1.0 { a.kYoung.get(i) } else { round(a.kOld.get(i) - (a.kOld.get(i) - a.kYoung.get(i)) / (k0 - 1.0)) }; a.kOld.set(i, v); }
            if others_of(&a, i) == 0.0 { a.oAge.set(i, ADULT_AT); }
            if a.adults.get(i) < 250.0 { a.adults.add(i, 1.0); }
            if a.emp3.get(i) == EMP_NONE && mo.R.u() < young_lf(ADULT_AT) { enter_labour_force(&mut a, i, &mo.x); }
        }
        if others_of(&a, i) > 0.0 && (a.oAge.get(i) < 35.0 || is_working(a.emp3.get(i))) && mo.R.u() < min(1.0, others_of(&a, i) * FORM_M) {
            form_from_child(&mut mo, &mut r, &mut a, i, &pool, &singles_reg, &at_home, &mut gone);
        }
        {
            let band = age_band(a.age.get(i));
            if a.partner.get(i) == 0.0 && a.age.get(i) >= 18.0 {
                if mo.R.u() < UNION_YR[band] / 24.0 {
                    let isl = a.ten.get(i) == TEN_RENT;
                    unite(&mut mo, s, &mut r, &mut a, i, if isl { &singles_isl } else { &singles_reg }, if isl { &cum_isl } else { &cum_reg }, &mut gone, m);
                }
            } else if a.partner.get(i) == 1.0 && mo.R.u() < SPLIT_YR[band] / 12.0 {
                part(&mut mo, &mut r, &mut a, i, &pool, &gone);
            }
        }
        {
            let age = a.age.get(i);
            let qA = death_m(age);
            let others = others_of(&a, i);
            if a.kids.get(i) > 0.0 {
                let qK = a.kids.get(i) * death_m((a.kOld.get(i) + a.kYoung.get(i)) / 2.0) + if a.kYoung.get(i) == 0.0 { death_m(0.0) } else { 0.0 };
                if mo.R.u() < qK {
                    a.kids.add(i, -1.0); add(&mut r.flow.deaths, w);
                    if a.kids.get(i) <= 1.0 { let v = a.kOld.get(i); a.kYoung.set(i, v); }
                    if a.kids.get(i) == 0.0 { a.kOld.set(i, 0.0); a.kYoung.set(i, 0.0); }
                }
            }
            if others > 0.0 && mo.R.u() < others * death_m(a.oAge.get(i)) {
                a.adults.add(i, -1.0); add(&mut r.flow.deaths, w);
                if others == 1.0 { a.emp3.set(i, EMP_NONE); a.wage3.set(i, 0.0); a.un3.set(i, 0.0); a.ind3.set(i, IND_NONE); a.oAge.set(i, 0.0); }
            }
            let head_dies = mo.R.u() < qA;
            let partner_dies = a.partner.get(i) == 1.0 && mo.R.u() < qA;
            if head_dies || partner_dies {
                add(&mut r.flow.deaths, w * ((if head_dies { 1.0 } else { 0.0 }) + (if partner_dies { 1.0 } else { 0.0 })));
                let pen = max(if a.emp1.get(i) == EMP_RETIRED { a.wage1.get(i) } else { 0.0 }, if a.emp2.get(i) == EMP_RETIRED { a.wage2.get(i) } else { 0.0 });
                let survivor = (head_dies && a.partner.get(i) == 1.0 && !partner_dies) || (!head_dies && partner_dies);
                if survivor {
                    if head_dies { let (e2, w2, u2, i2) = (a.emp2.get(i), a.wage2.get(i), a.un2.get(i), a.ind2.get(i)); a.emp1.set(i, e2); a.wage1.set(i, w2); a.un1.set(i, u2); a.ind1.set(i, i2); }
                    a.emp2.set(i, EMP_NONE); a.wage2.set(i, 0.0); a.un2.set(i, 0.0); a.ind2.set(i, IND_NONE);
                    a.adults.add(i, -1.0); a.partner.set(i, 0.0);
                    if pen > 0.0 && (a.emp1.get(i) == EMP_RETIRED || a.emp1.get(i) == EMP_NONE) {
                        let own = if a.emp1.get(i) == EMP_RETIRED { a.wage1.get(i) } else { 0.0 };
                        a.emp1.set(i, EMP_RETIRED); a.wage1.set(i, max(pen, own));
                    }
                } else if others_of(&a, i) > 0.0 {
                    let v = a.adults.get(i) - (1.0 + a.partner.get(i)); a.adults.set(i, v); a.partner.set(i, 0.0);
                    let (e3, w3, u3, i3) = (a.emp3.get(i), a.wage3.get(i), a.un3.get(i), a.ind3.get(i));
                    a.emp1.set(i, e3); a.wage1.set(i, w3); a.un1.set(i, u3); a.ind1.set(i, i3);
                    a.emp2.set(i, EMP_NONE); a.wage2.set(i, 0.0); a.un2.set(i, 0.0); a.ind2.set(i, IND_NONE);
                    a.emp3.set(i, EMP_NONE); a.wage3.set(i, 0.0); a.un3.set(i, 0.0); a.ind3.set(i, IND_NONE);
                    let ag = max(18.0, a.oAge.get(i)); a.age.set(i, ag);
                    let o = if others_of(&a, i) > 0.0 { max(18.0, a.oAge.get(i) - SIB_GAP) } else { 0.0 }; a.oAge.set(i, o);
                    if a.emp1.get(i) == EMP_NONE && a.age.get(i) < 65.0 { a.emp1.set(i, EMP_UNEMP); a.un1.set(i, UI_MONTHS + 1.0); a.wage1.set(i, 0.64 * med); }
                } else {
                    if a.ten.get(i) == TEN_RENT {
                        r.flow.movedOut = JsNum(r.flow.movedOut.0 + w);
                        note_out(&mut mo, s, &mut r, &a, i, "ended", Some(Box::new(move |_| (nv(&[("age", age)]), format!("A household ended · its last member died at {}", number_to_string(age)), None))));
                    }
                    if a.ten.get(i) == TEN_OWN { r.resale = Some(JsNum(or(r.resale, 0.0) + w)); }
                    gone.set(i, 1);
                }
            }
        }
    }
    if D.is_some() { tick_tenure(&mut mo, &mut r, &mut a, &mut gone, &H, s.econ.capRate.get("multifamily").map_or(1.0, |v| v.0), m); }
    let mut want: Vec<usize> = Vec::new();
    for &i in &pool {
        if gone.get(i) || a.ten.get(i) != TEN_MAINLAND { continue; }
        ensure_taste(&mut mo.R, &mut a, i);
        if r.locMu.is_some() && wants_island(&r, &a, i, &mo.x, let_avg, -MOVE_LOG, 1.0) { want.push(i); }
    }
    {
        let over: Vec<usize> = (0..B.list.len()).filter(|k| B.list[*k].mine && B.list[*k].cut.is_some()).collect();
        if !over.is_empty() {
            let mut members: HashMap<usize, Vec<usize>> = HashMap::default();
            for &k in &over { members.insert(B.list[k].idx, Vec::new()); }
            for i in 0..n1 { if a.ten.get(i) == TEN_RENT && !gone.get(i) { let bi = a.blk.get(i); if bi >= 0.0 { if let Some(l) = members.get_mut(&(bi as usize)) { l.push(i); } } } }
            for &k in &over {
                let (idx, cut) = (B.list[k].idx, B.list[k].cut.unwrap());
                let mut l = members.get(&idx).unwrap().clone();
                let mut occ_w = 0.0;
                for &i in &l { occ_w += a.wt.get(i); }
                while occ_w > cut + 1e-6 && !l.is_empty() {
                    let kk = draw_ix(&mut mo.R, l.len());
                    let i = l[kk]; let last = l.len() - 1; l[kk] = l[last]; l.pop();
                    note_out(&mut mo, s, &mut r, &a, i, "other", Some(Box::new(|_| (Vec::new(), "A household gave up its apartment to the landlord".into(), None))));
                    occ_w -= a.wt.get(i);
                    to_mainland(&mut mo, &mut r, &mut a, i, &pool, &mut gone, Some(true));
                }
                members.insert(idx, l);
            }
        }
    }
    // households.ts: what the street offers a sitting tenant as it answers its renewal (step 4)
    let GEO = job_geo(s, parcels, &r, &a, &mo.x, &B.list, by_hh);
    let terms = lanes::each(B.list.len(), 400, |k| FlatTerms::of(&B.list[k], GEO.as_ref()));
    let V0 = flat_value_ctx(&r, &a, &mo.x, &B.list, &terms, by_hh, GEO.as_ref());
    // the street's flats to let: the block, the face a month, the room and the listing's weight
    let mut street0: Vec<(usize, f64, f64, f64)> = Vec::new();
    if by_hh { for bk in 0..B.list.len() { let b = &B.list[bk];
        if !(b.street || b.mine) || b.lim_u == Some(0.0) { continue; }
        let room = b.cap_u.unwrap_or(0.0).floor() - at_start[b.idx].0;
        if room > 0.0 { street0.push((bk, terms[bk].face, room, b.w.unwrap_or(1.0) * max(0.0, room / r.wIsland.0))); } } }
    // a renter's look at the street: the value of looking on, its own flat's, and the scale of its taste (None: it cannot pay for the island)
    let street0_cols = FlatCols::of(&street0.iter().map(|s| (&terms[s.0], s.3)).collect::<Vec<_>>());
    let room0: Vec<f64> = street0.iter().map(|s| s.2).collect();
    let even0 = street0_cols.weight.iter().all(|w| *w >= 0.0);
    // what a renter's look has to beat for it to go: its own flat's worth, at the offer against its market rent, with its
    // taste for its block and what the move would cost it
    let stays = |a: &Cols, x: &X, i: usize, bk: usize, offer: f64, own: f64, sig: f64, taste: f64| own + log(max(1.0, B.list[bk].let_) / max(1.0, offer)) + sig * taste + move_log_of(a, i, offer, x);
    // `offer`: where bounds on the look (`pulls_within`) settle whether it goes, only that. Most renters are far from the
    // line, and nothing else of the look is read.
    let look_round = |r: &Reg, a: &Cols, x: &X, i: usize, bk: usize, offer: Option<f64>, look: &mut Look| -> Ahead {
        if !budget_of(r, a, i, x, 0.0, 1.0).is_some_and(|bu| bu > 0.0) { return Ahead::Seen(None); }
        let hv = household_view(r, a, i, x, &V0, 0.0);
        look.worth.resize(street0.len(), 0.0);
        look.mx = worths(&street0_cols, &hv, &V0, &room0, a.wt.get(i), &mut look.worth);
        debug_assert!(street0.iter().zip(&look.worth).all(|(&(bk, face, room, lw), v)| v.to_bits() == (if face <= hv.screen && room >= a.wt.get(i) && lw > 0.0 { flat_value(&hv, &terms[bk], &V0) } else { f64::NEG_INFINITY }).to_bits()));
        let own = flat_value(&hv, &terms[bk], &V0);
        let reserve = |mx: f64, sum: f64, w_aff: f64| reserve_from(&hv, mx, sum, w_aff, NOTICE_M as usize + 1)[NOTICE_M as usize];
        if let Some(offer) = offer.filter(|_| even0 && look.mx > f64::NEG_INFINITY && hv.sig > 0.0) {
            let stay = stays(a, x, i, bk, offer, own, hv.sig, taste_kept(a, i));
            let (least, most, w_aff) = pulls_within(&look.worth, &street0_cols.weight, &street0_cols.face, look.mx, hv.sig, hv.screen);
            // (a hair for the rounding of the sums)
            let hair = 1e-9 * (1.0 + stay.abs());
            if reserve(look.mx, most * (1.0 + 1e-9), w_aff) < stay - hair { return Ahead::Sure(false); }
            if reserve(look.mx, least * (1.0 - 1e-9), w_aff) > stay + hair { return Ahead::Sure(true); }
        }
        street0_cols.pulls(&hv, look);
        let w_aff = street0_cols.face.iter().zip(&street0_cols.weight).fold(0.0, |t, (face, w)| t + if *face <= hv.screen { *w } else { 0.0 });
        Ahead::Seen(Some((reserve(look.mx, look.sum, w_aff), own, hv.sig)))
    };
    // what buying would cost a renter against the flat it is offered (None: it cannot, or the town's buyers are not known yet)
    let buying = |mo: &Mo, r: &Reg, a: &Cols, i: usize, rent: f64| if D.is_some() && r.ownMu.is_some() { buy_check(a, i, &H, buy_rent(mo, r, a, i, rent)) } else { None };
    // The looks of the renters whose answer is due, and what buying would cost them, worked out ahead over the cores. Each
    // reads its own row, the street as it stood at the month's start and the region's rents: the loop below writes a
    // renter's row only at its own turn (one leaving town adds its weight to a household across the water or an owner), and
    // no rent. A renter whose taste is still to be drawn looks at its turn.
    let due: Vec<(usize, usize)> = gather(if by_hh { n1 } else { 0 }, |i, v| {
        if a.ten.get(i) != TEN_RENT || gone.get(i) || !(a.leaseEnd.get(i) <= m + NOTICE_M && a.renew.get(i) == 0.0) || a.taste.get(i).is_nan() { return; }
        if let Some(bk) = B.at(a.blk.get(i)).filter(|bk| B.list[*bk].street || B.list[*bk].mine) { v.push((i, bk)); }
    });
    let looks = lanes::each_with(due.len(), 1 + 2000 / street0.len().max(1), Look::default, |look, k| {
        let (i, bk) = due[k];
        let offer = renewal_offer(&B.list[bk]);
        (buying(&mo, &r, &a, i, offer), look_round(&r, &a, &mo.x, i, bk, Some(offer), look))
    });
    let mut looked = due.iter().map(|d| d.0).zip(looks).peekable();
    let mut again = Look::default();
    // (a block starts with room for the rows it had)
    let mut in_block: Vec<Vec<usize>> = at_start.iter().map(|x| Vec::with_capacity(x.1)).collect();
    // Households looking at expiry keep their lease until they sign elsewhere.
    let mut searching = Vec::new();
    let mut stay_value = vec![0.0; n1];
    for i in 0..n1 {
        if a.ten.get(i) != TEN_RENT || gone.get(i) { continue; }
        let w = a.wt.get(i);
        let Some(bk) = B.at(a.blk.get(i)) else {
            note_out(&mut mo, s, &mut r, &a, i, "other", Some(Box::new(|_| (Vec::new(), "A household moved out of a block being emptied".into(), None))));
            to_mainland(&mut mo, &mut r, &mut a, i, &pool, &mut gone, None);
            continue;
        };
        let b = &B.list[bk];
        ensure_taste(&mut mo.R, &mut a, i);
        // its answer, given NOTICE_M before its lease ends (households.ts, FLATS_SEARCH_PLAN step 3)
        if a.leaseEnd.get(i) <= m + NOTICE_M && a.renew.get(i) == 0.0 {
            let offer = renewal_offer(b);
            while looked.next_if(|l| l.0 < i).is_some() {}
            let (c, ahead) = looked.next_if(|l| l.0 == i).map_or_else(|| (buying(&mo, &r, &a, i, offer), None), |l| (l.1 .0, Some(l.1 .1)));
            debug_assert_eq!(c, buying(&mo, &r, &a, i, offer));
            let mut goes = match c { Some(c) => r.ownMu.unwrap().0 + OWN_SIGMA * own_taste(&mut mo.R, &mut a, i) >= c, None => false };
            if !goes {
                // households.ts: renewal against the street (step 4)
                let look = if !(by_hh && (b.street || b.mine)) { Ahead::Seen(None) } else { ahead.unwrap_or_else(|| look_round(&r, &a, &mo.x, i, bk, None, &mut again)) };
                let whole = |a: &Cols, taste: f64, (look, own, sig): (f64, f64, f64)| look > stays(a, &mo.x, i, bk, offer, own, sig, taste);
                debug_assert!(ahead.is_none_or(|l| match (l, look_round(&r, &a, &mo.x, i, bk, None, &mut again)) {
                    (Ahead::Seen(l), Ahead::Seen(now)) => l == now,
                    (Ahead::Sure(g), Ahead::Seen(Some(now))) => g == whole(&a, taste_kept(&a, i), now),
                    _ => false,
                }));
                if let Ahead::Sure(g) = look { kept_taste(&mut a, i); goes = g; }
                else if let Ahead::Seen(Some(look)) = look {
                    let taste = kept_taste(&mut a, i);
                    goes = whole(&a, taste, look);
                } else { goes = !wants_island(&r, &a, i, &mo.x, offer, MOVE_LOG, b.q.unwrap_or(1.0)); }
            }
            // A negative quote means shopping. Keep the amount the landlord
            // actually offered through both tours, including across a save.
            a.renew.set(i, if goes { -offer } else { offer });
        }
        if a.leaseEnd.get(i) <= m && a.renew.get(i) > 0.0 {
            add(&mut r.flow.leaseEnds, w);
            let offer = a.renew.get(i);
            renew_flat(s, &mut a, i, b, m, offer, by_hh);
        } else if a.leaseEnd.get(i) <= m {
            add(&mut r.flow.leaseEnds, w);
            // Old saves retained only a -1 notice, without the quote.
            let renew = if a.renew.get(i) == -1.0 { renewal_offer(b) } else { -a.renew.get(i) };
            a.renew.set(i, 0.0);
            let c = buying(&mo, &r, &a, i, renew);
            let buys = match c { Some(c) => r.ownMu.unwrap().0 + OWN_SIGMA * own_taste(&mut mo.R, &mut a, i) >= c && any_for_sale(&r, m), None => false };
            if buys {
                let j = owner_like(&mut mo, &r, &a, i, &gone);
                let (st, rt) = (H.starter, H.rate);
                note_out(&mut mo, s, &mut r, &a, i, "buy", Some(Box::new(move |_| (nv(&[("price", st), ("rate", rt)]),
                    format!("A household bought a home · starter homes from ${} at {}%", fmt0(st), to_fixed(100.0 * rt, 1)), None))));
                r.flow.movedOut = JsNum(r.flow.movedOut.0 + w); add(&mut r.flow.bought, w); add(&mut r.flow.leaseMoves, w);
                if j >= 0 {
                    r.buyers.get_or_insert_with(Vec::new).push(HomeBuyer { m: JsNum(m), inc: JsNum(lend_pay(&a, i)), w: JsNum(w) });
                    a.wt.add(j as usize, w); gone.set(i, 1);
                    take_home(&mut r, &H, w, H.starter, m);
                } else { buy_home(&mut r, &mut a, i, &H, m); }
                continue;
            }
            if by_hh && (b.street || b.mine) && verified_pay(&a, i) > 0.0 {
                let hv = household_view(&r, &a, i, &mo.x, &V0, 0.0);
                let own = flat_value(&hv, &terms[bk], &V0);
                stay_value[i] = stays(&a, &mo.x, i, bk, renew, own, hv.sig, taste_kept(&a, i));
            } else {
                stay_value[i] = if wants_island(&r, &a, i, &mo.x, renew, MOVE_LOG, b.q.unwrap_or(1.0)) { 0.0 } else { f64::NEG_INFINITY };
            }
            searching.push((i, bk, renew));
        }
        in_block[b.idx].push(i);
    }
    struct RoomX { bk: usize, room: f64, free: f64, empty: f64, bw: f64, rel: f64, let_: f64, idx: usize }
    let mut rooms: Vec<RoomX> = Vec::new();
    for bk in 0..B.list.len() {
        let (idx, street, mine, cap_u, lim_u) = { let b = &B.list[bk]; (b.idx, b.street, b.mine, b.cap_u, b.lim_u) };
        if !(by_hh && (street || mine)) { continue; }
        let mut l = std::mem::take(&mut in_block[idx]);
        let cap = cap_u.unwrap_or(0.0).floor();
        let mut occ_w = 0.0;
        for &i in &l { occ_w += a.wt.get(i); }
        let mut extra = occ_w - cap;
        while extra > 0.0 {
            let k = draw_ix(&mut mo.R, l.len());
            let i = l[k]; let last = l.len() - 1; l[k] = l[last]; l.pop();
            note_out(&mut mo, s, &mut r, &a, i, "other", Some(Box::new(|_| (Vec::new(), "A household moved out of a block being rebuilt".into(), None))));
            extra -= a.wt.get(i); occ_w -= a.wt.get(i);
            to_mainland(&mut mo, &mut r, &mut a, i, &pool, &mut gone, Some(true));
        }
        let room = if lim_u == Some(0.0) { 0.0 } else { max(0.0, min(cap - at_start[idx].0, cap - occ_w)) };
        in_block[idx] = l;
        // A prospective mover still occupies a flat. Only advertise it after departure.
        let free = max(room, cap - occ_w) / r.wIsland.0;
        if room > 0.0 || free > 0.0 { let b = &B.list[bk]; rooms.push(RoomX { bk, room, free, empty: cap - occ_w, bw: b.w.unwrap_or(1.0), rel: b.rel.unwrap_or(1.0), let_: b.let_, idx: b.idx }); }
    }
    mo.doors = None;
    // households.ts: the households that came last month look once, this month
    let fresh: std::collections::HashSet<u64> = r.fresh.take().map_or_else(Default::default, |v| v.iter().map(|x| x.0 as u64).collect());
    let mut unmet = 0.0;
    if rooms.is_empty() && by_hh { for &c in &want { unmet += (a.wt.get(c) / r.wIsland.0).floor() * r.wIsland.0; } }
    if !rooms.is_empty() {
        let list_w = |x: &RoomX| x.bw * max(0.0, x.free);
        // full now, with a flat still to come free: no card is left there
        let passed = |x: &RoomX| x.room == 0.0 && x.empty > 0.0;
        // the blocks' doors in order, and each room's place among them (they go to `mo` when the touring is done)
        let (mut order, mut doors, mut door_of): (Vec<usize>, Vec<Door>, Vec<usize>) = (Vec::new(), Vec::new(), Vec::new());
        let mut door_ix: HashMap<usize, usize> = HashMap::default();
        for x in &rooms {
            let b = &B.list[x.bk];
            let d = Door { x: Vec::new(), u: x.free, h: Vec::new(), a: log(max(1e-6, b.rel.unwrap_or(1.0))), n: 0.0 };
            let k = *door_ix.entry(b.idx).or_insert(doors.len());
            if k < doors.len() { doors[k] = d; } else { order.push(b.idx); doors.push(d); }
            door_of.push(k);
        }
        // the cards left at the doors, in order: the door, and the rent over the market's
        let mut cards: Vec<(usize, f64)> = Vec::new();
        let mut seekers: Vec<(usize, f64)> = Vec::new();
        let mut ready: Vec<usize> = Vec::new();
        for i in 0..n_of(&r) { if !gone.get(i) && ready_to_rent(&r, &a, i) { ready.push(i); } }
        // A household displaced since the mainland pool was read is already
        // in ready. Give it just one round of tours.
        for &c in pool.iter().filter(|&&i| a.ten.get(i) == TEN_MAINLAND).chain(ready.iter()) {
            if gone.get(c) { continue; }
            let W = a.wt.get(c) / r.wIsland.0;
            let n = if a.ten.get(c) == TEN_DOUBLED || fresh.contains(&(a.id.get(c) as u64)) { max(1.0, W.floor()) }
                else { mainland_due(m, a.id.get(c), W) };
            if n > 0.0 { seekers.push((c, n)); }
        }
        for &(i, _, _) in &searching { seekers.push((i, 1.0)); }
        let prior: HashMap<_, _> = prior.into_iter().flatten().map(|t| ((t.id.0 as u64, t.within), t.blocks)).collect();
        let room_by_block: HashMap<_, _> = rooms.iter().enumerate().map(|(k, x)| (x.idx, k)).collect();
        if m > 0.0 {
            let listings: Vec<_> = rooms.iter().filter(|x| x.empty > 0.0 && x.bw > 0.0 && B.list[x.bk].lim_u != Some(0.0))
                .map(|x| (x.idx, terms[x.bk].face, x.bw * (x.empty / r.wIsland.0))).collect();
            r.tours = advance_tours(&mut mo.R, &r, &a, &gone, m, &listings);
        }
        shuffle(&mut mo.R, &mut seekers);
        let V = flat_value_ctx(&r, &a, &mo.x, &B.list, &terms, by_hh, GEO.as_ref());
        // The advertised weights stay fixed for this round. Only room changes
        // on signing, so rebuild the available tour in original listing order.
        let weights: Vec<_> = rooms.iter().map(list_w).collect();
        let (even, rooms_n) = (weights.iter().all(|w| *w >= 0.0), rooms.len());
        let faces: Vec<_> = rooms.iter().map(|x| terms[x.bk].face).collect();
        let cols = FlatCols::of(&rooms.iter().zip(&weights).map(|(x, w)| (&terms[x.bk], *w)).collect::<Vec<_>>());
        // (each room's `room`, beside the other columns)
        let mut has: Vec<f64> = rooms.iter().map(|x| x.room).collect();
        /// A seeker's round of the rooms as they stand: the running sums of the weights of those it can carry the rent of (its
        /// tour: another adds nothing), and what it makes of each.
        #[derive(Default)]
        struct Round { budget: Option<f64>, hv: Option<HouseholdView>, cum: Vec<f64>, look: Look }
        // (made in the lists of a round that is done, `old`)
        let round_of = |r: &Reg, a: &Cols, x: &X, has: &[f64], c: usize, old: Round| -> Round {
            let within = a.ten.get(c) == TEN_RENT;
            let mv = if within { 0.0 } else { MOVE_LOG };
            let budget = budget_of(r, a, c, x, mv, 1.0);
            let need = if within { a.wt.get(c) } else { 1.0 };
            let hv = if budget.map_or(false, |b| b > 0.0) { Some(household_view(r, a, c, x, &V, mv)) } else { None };
            // households.ts: a renter tours what it can carry (2026-12-15)
            let Round { mut cum, mut look, .. } = old;
            cum.resize(rooms_n, 0.0);
            let mut w_tour = 0.0;
            match &hv {
                Some(hv) => {
                    for ((c, face), w) in cum.iter_mut().zip(&faces).zip(&weights) { w_tour += if *face <= hv.screen { *w } else { 0.0 }; *c = w_tour; }
                    // A household on its last look compares only the flats it draws.
                    // reserve_from always starts at zero. Without a tour carried
                    // from last month, no other entry in that table can be read.
                    // The opening still uses both looks, as before.
                    if w_tour > 0.0 && (m <= 0.0 || prior.contains_key(&(a.id.get(c) as u64, within))) {
                        cols.look(hv, &V, has, need, &mut look);
                    } else {
                        look.worth.clear();
                    }
                }
                None => for (c, w) in cum.iter_mut().zip(&weights) { w_tour += w; *c = w_tour; },
            }
            Round { budget, hv, cum, look }
        };
        let (mut seen, mut u, mut can): (Vec<usize>, Vec<f64>, Vec<bool>) = (Vec::new(), Vec::new(), Vec::new());
        // the rooms with a flat to let as they stand, in their order
        let mut lets: Vec<usize> = (0..rooms.len()).filter(|&k| rooms[k].room > 0.0).collect();
        let mut open: (Vec<usize>, Vec<f64>) = Default::default();
        // The rounds are worked out over the cores, a batch of seekers at a time. One seeker's turn changes nothing
        // another's round reads but the rooms it signs for (a lease splits a household's weight; a mover within the
        // island writes its own row): those let since the batch began (`taken`, with the room they had) are put right at its turn.
        // (a batch is short, so that few of its rounds have to be put right)
        const BATCH: usize = 64;
        let (mut rounds, mut taken): (_, Vec<(usize, f64)>) = (Vec::new().into_iter(), Vec::new());
        let done: std::sync::Mutex<Vec<Round>> = Default::default();
        for (at, &(c, n)) in seekers.iter().enumerate() {
            if at % BATCH == 0 {
                let batch = &seekers[at..(at + BATCH).min(seekers.len())];
                rounds = lanes::each(batch.len(), 1 + 8000 / rooms.len(), |j| {
                    if gone.get(batch[j].0) { return None; }
                    let old = done.lock().unwrap().pop().unwrap_or_default();
                    Some(round_of(&r, &a, &mo.x, &has, batch[j].0, old))
                }).into_iter();
                taken.clear();
            }
            let Some(mut round) = rounds.next().flatten() else { continue };
            let budget = round.budget;
            let Round { hv, cum, look, .. } = &mut round;
            let tours = |k: usize| hv.as_ref().is_none_or(|hv| faces[k] <= hv.screen);
            let within = a.ten.get(c) == TEN_RENT;
            if within && hv.is_none() { continue; }
            let need = if within { a.wt.get(c) } else { 1.0 };
            let w_tour = cum.last().copied().unwrap_or(0.0);
            if !(w_tour > 0.0) { done.lock().unwrap().push(round); continue; }
            let res = hv.as_ref().filter(|_| !look.worth.is_empty()).map(|hv| {
                let (mut fewer, mut top_gone) = (false, false);
                for &(k, had) in &taken { if had >= need && !(rooms[k].room >= need) && look.worth[k] > f64::NEG_INFINITY {
                    fewer = true;
                    if !(look.worth[k] < look.mx) { top_gone = true; }
                    (look.worth[k], look.pull[k]) = (f64::NEG_INFINITY, 0.0);
                } }
                if fewer {
                    // (the best is the first of the largest: it stands while only smaller ones go)
                    let top = if top_gone { best_of(&look.worth) } else { look.mx };
                    // the same best: every other room's pull is what it was (one that is gone: 0), and only the sum is made again
                    if top.to_bits() == look.mx.to_bits() { look.sum = look.pull.iter().fold(0.0, |t, p| t + p); }
                    else { look.mx = top; cols.pulls(hv, look); }
                }
                debug_assert!({ let now = round_of(&r, &a, &mo.x, &has, c, Round::default()); now.cum == *cum && now.look.worth == look.worth && now.look.mx == look.mx && now.look.sum.to_bits() == look.sum.to_bits() });
                debug_assert!((0..rooms.len()).all(|k| look.worth[k].to_bits() == (if tours(k) && rooms[k].room >= need && weights[k] > 0.0 { flat_value(hv, &terms[rooms[k].bk], &V) } else { f64::NEG_INFINITY }).to_bits()));
                reserve_from(hv, look.mx, look.sum, w_tour, NOTICE_M as usize)
            });
            // the listings on its tour with room now, and their running sums: made at the first look that finds none among the six
            let with_room = |rooms: &[RoomX], lets: &[usize], (list, cum): &mut (Vec<usize>, Vec<f64>)| {
                list.clear(); list.extend(lets.iter().copied().filter(|&k| tours(k)));
                debug_assert!(list.iter().copied().eq((0..rooms.len()).filter(|&k| tours(k) && rooms[k].room > 0.0)));
                let mut w = 0.0;
                cum.clear(); cum.extend(list.iter().map(|&k| { w += weights[k]; w }));
            };
            let id = a.id.get(c) as u64;
            let earlier = prior.get(&(id, within)).filter(|_| hv.is_some() && a.ten.get(c) != TEN_DOUBLED && !fresh.contains(&id));
            let mut opened = false;
            let mut h = n;
            while h > 0.0 && !gone.get(c) {
                let h_ts = h;
                h -= 1.0;
                let mut signed = false;
                // Each slot has its own stable taste and shortlist. The opening
                // settlement still draws both looks before play begins.
                let first = earlier.and_then(|v| v.get(h_ts as usize - 1));
                let mut left = if m <= 0.0 && hv.is_some() { NOTICE_M as i64 - 1 } else { i64::from(first.is_some()) };
                while left >= 0 && !signed {
                    seen.clear();
                    if let Some(blocks) = first.filter(|_| left > 0) {
                        // Recheck today's openings and terms. A lost lead cannot
                        // be replaced by a second look at today's new buildings.
                        seen.extend(blocks.iter().filter_map(|b| room_by_block.get(&(b.0 as usize)).copied())
                            .filter(|&k| rooms[k].room >= need && tours(k) && weights[k] > 0.0));
                    } else {
                        draw_shortlist(&mut mo.R, &mut seen, cum, |k| tours(k).then_some(k), &weights, even);
                        if !seen.iter().any(|&x| rooms[x].room > 0.0) {
                            if !opened { opened = true; with_room(&rooms, &lets, &mut open); }
                            let (list, cum) = &open;
                            if !list.is_empty() { draw_shortlist(&mut mo.R, &mut seen, cum, |k| Some(list[k]), &weights, even); }
                        }
                    }
                    if within { seen.retain(|&k| rooms[k].idx as f64 != a.blk.get(c)); }
                    let mut pick: Option<usize> = None;
                    match hv.as_ref() {
                        None => {
                            for &xk in &seen {
                                let x = &rooms[xk];
                                if x.room >= need && budget.map_or(true, |bu| x.let_ <= bu) && pick.map_or(true, |p| x.rel < rooms[p].rel) { pick = Some(xk); }
                            }
                        }
                        Some(hv) => {
                            let head = taste_head(a.id.get(c), h_ts);
                            can.clear(); can.extend(seen.iter().map(|&xk| { let x = &rooms[xk]; x.room >= need && terms[x.bk].face <= hv.screen }));
                            // (what the flat is worth to it is on its round where there was room for it; one it cannot
                            // have and leaves no card at is not asked)
                            u.clear(); u.extend(seen.iter().zip(&can).map(|(&xk, can)| {
                                let x = &rooms[xk];
                                if !can && passed(x) { return f64::NAN; }
                                let known = look.worth.get(xk).copied().unwrap_or(f64::NEG_INFINITY);
                                debug_assert!(known == f64::NEG_INFINITY || known.to_bits() == flat_value(hv, &terms[x.bk], &V).to_bits());
                                (if known > f64::NEG_INFINITY { known } else { flat_value(hv, &terms[x.bk], &V) }) + hv.sig * taste_at(head, x.idx)
                            }));
                            let mut best: i64 = -1;
                            for k in 0..seen.len() { if can[k] && (best < 0 || u[k] > u[best as usize]) { best = k as i64; } }
                            let reserve = if left == 0 { 0.0 } else { res.as_ref().unwrap()[left as usize] };
                            let bar = if within { max(reserve, stay_value[c]) } else { reserve };
                            // Ties keep the incumbent. A rejected tour leaves a card, not a signed bid.
                            let takes = best >= 0 && u[best as usize] >= bar && (!within || u[best as usize] > stay_value[c]);
                            for k in 0..seen.len() {
                                let x = &rooms[seen[k]];
                                if passed(x) { continue; }
                                let mkt_unit = x.let_ / x.rel;
                                if !(mkt_unit > 0.0) { continue; }
                                let mut other = bar;
                                for j in 0..seen.len() { if j != k && can[j] && u[j] > other { other = u[j]; } }
                                let most = min(x.let_ * exp(u[k] - other), hv.screen * x.let_ / terms[x.bk].face);
                                if takes && k as i64 == best && most >= x.let_ { doors[door_of[seen[k]]].h.push(log(most / mkt_unit)); } else { cards.push((door_of[seen[k]], max(1e-9, most) / mkt_unit)); }
                            }
                            if takes { pick = Some(seen[best as usize]); }
                        }
                    }
                    left -= 1;
                    let Some(pk) = pick else { continue };
                    let pb = B.list[rooms[pk].bk].clone();
                    let w_sign = if within { a.wt.get(c) } else { min(r.wIsland.0, rooms[pk].room) };
                    let ok = if within {
                        note_out(&mut mo, s, &mut r, &a, c, "other", Some(Box::new(|_| (Vec::new(), "A household moved to an apartment it preferred".into(), None))));
                        add(&mut r.flow.leaseMoves, w_sign);
                        r.flow.movedOut = JsNum(r.flow.movedOut.0 + w_sign);
                        move_within(&mut r, &mut a, &pb, c, m)
                    } else { let_to(&mut r, &mut a, &pb, m, c, &mut gone, w_sign) };
                    if !ok { break; }
                    { let ti = if within { c } else { n_of(&r) - 1 }; let tv = if hv.is_some() { taste_of(a.id.get(c), h_ts, pb.idx) } else { 0.0 }; a.tasteB.set(ti, tv); }
                    flats::record_deal(s, m, pb.rel.unwrap_or(1.0), pb.unit_sf * w_sign, false);
                    if pb.mine { let b = &mut B.list[rooms[pk].bk]; b.ins = Some(b.ins.unwrap_or(0.0) + w_sign); }
                    // its later looks draw from the rooms as they stood at its first
                    if h > 0.0 && !opened { opened = true; with_room(&rooms, &lets, &mut open); }
                    if !taken.iter().any(|x| x.0 == pk) { taken.push((pk, rooms[pk].room)); }
                    debug_assert!(w_sign >= 0.0);
                    doors[door_of[pk]].n += w_sign;
                    rooms[pk].room -= w_sign;
                    has[pk] = rooms[pk].room;
                    if !(rooms[pk].room > 0.0) { lets.retain(|k| *k != pk); }
                    signed = true;
                }
            }
            done.lock().unwrap().push(round);
        }
        // each door's cards, in the order they were left
        let mut left = vec![0; doors.len()];
        for c in &cards { left[c.0] += 1; }
        for (d, n) in doors.iter_mut().zip(left) { d.x.reserve_exact(n); }
        for (c, x) in cards.iter().zip(gather_by(512, cards.len(), |k, v| v.push(fixed(log(cards[k].1), 4)))) { doors[c.0].x.push(x); }
        mo.doors = Some((order.clone(), order.into_iter().zip(doors).collect()));
    }
    // Signing island leases just freed mainland homes. Recount before exits.
    mo.held = None;
    for (i, bk, renew) in searching {
        if gone.get(i) || a.ten.get(i) != TEN_RENT || a.leaseEnd.get(i) > m { continue; }
        if stay_value[i] >= 0.0 || !main_has_room(&mut mo, &r, &a, i) {
            renew_flat(s, &mut a, i, &B.list[bk], m, renew, by_hh);
        } else {
            let w = a.wt.get(i);
            let up = renew / max(1.0, a.rent.get(i)) - 1.0;
            let sav = commute_saving(&a, i, &mo.x);
            let pay = pay_of(&a, i);
            let priced = !(pay > 0.0) || (12.0 * renew) / pay > SCREEN;
            let reason = if priced { "afford" } else if sav < 0.0 && up < 0.03 { "job" } else { "rent" };
            note_out(&mut mo, s, &mut r, &a, i, reason, Some(Box::new(move |_| match reason {
                "job" => (nv(&[("commute", -sav)]), format!("A household moved closer to work across the water · its commute cost ${} a month", fmt0(-sav)), None),
                "afford" => (nv(&[("rent", renew), ("pay", pay)]), format!("A household could no longer carry the rent · ${} a month on ${} a year", fmt0(renew), fmt0(pay)), None),
                _ => (nv(&[("rentUp", up), ("rent", renew)]), format!("A household left at renewal · rent {} {}% to ${} a month, more than across the water",
                    if up >= 0.0 { "up" } else { "down" }, to_fixed((100.0 * up).abs(), 0), fmt0(renew)), None),
            })));
            add(&mut r.flow.leaseMoves, w);
            to_mainland(&mut mo, &mut r, &mut a, i, &pool, &mut gone, Some(false));
        }
    }
    settle_doors(&mut mo);
    r.unmet = Some(JsNum(unmet));
    for b in &B.list {
        if by_hh && (b.street || b.mine) { continue; }
        let mut l = std::mem::take(&mut in_block[b.idx]);
        let mut extra = l.len() as f64 - b.target;
        while extra > 0.0 {
            let k = draw_ix(&mut mo.R, l.len());
            let i = l[k]; let last = l.len() - 1; l[k] = l[last]; l.pop();
            to_mainland(&mut mo, &mut r, &mut a, i, &pool, &mut gone, Some(false)); extra -= 1.0;
        }
        in_block[b.idx] = l;
        let mut k = 0.0;
        while k < -extra { move_in(&mut mo, &mut r, &mut a, b, m, &pool, &want, &mut gone); k += 1.0; }
    }
    compact(&mut r, &mut a, &gone);
    let region = (0..n_of(&r)).filter(|&i| a.ten.get(i) != TEN_RENT).count() as f64;
    if region > MERGE_AT * MAX_AGENTS { consolidate(&mut mo.R, &mut r, &mut a); }
    if D.is_none() {
        let Hh = or(s.econ.population, 0.0) / T::HH_SIZE;
        let (mut island_w, mut n_reg) = (0.0, 0.0);
        for i in 0..n_of(&r) { if a.ten.get(i) == TEN_RENT { island_w += a.wt.get(i); } else { n_reg += 1.0; } }
        r.wRegion = JsNum(max(0.01, (Hh - island_w) / max(1.0, n_reg)));
        for i in 0..n_of(&r) { if a.ten.get(i) != TEN_RENT { a.wt.set(i, r.wRegion.0); } }
    }
    if let Some(D) = D.as_ref() {
        let n_old = n_of(&r);
        let leaving = match_jobs(&mut mo, s, &mut r, &mut a, D, n_old, &lost);
        for i in n_old..n_of(&r) { first_month(&mut r, &mut a, i, &mo.x); }
        let mut out = Marks::new(n_of(&r));
        for &i in &leaving {
            out.set(i, 1);
            if a.ten.get(i) == TEN_OWN { r.resale = Some(JsNum(or(r.resale, 0.0) + a.wt.get(i))); }
        }
        compact(&mut r, &mut a, &out);
    }
    let coming = if D.is_some() && !mo.settling { arrivals_m(&r, &a, &mo.x, m) * pow(max(0.01, here_rel(&mo.x) * if m < 0.0 { work_odds(&mo.x) } else { 1.0 }), MOVE_ELAST) } else { 0.0 };
    let wave = or(s.econ.bsMigPull, 0.0);
    let bs_island = match s.econ.bsArrivals.as_ref() { Some(b) if wave > 0.0 => b.island.0 * min(1.0, b.monthly.0 / wave), _ => 0.0 };
    if (wave > 0.0 || coming > 0.0) && D.is_some() {
        let mut ppl = 0.0;
        for i in 0..n_of(&r) { ppl += a.wt.get(i) * (a.adults.get(i) + a.kids.get(i)); }
        let mut hh = 0.0;
        for i in 0..n_of(&r) { hh += a.wt.get(i); }
        r.drawAcc = Some(JsNum(or(r.drawAcc, 0.0) + (if m < 0.0 { hh * coming } else { coming }) / max(0.01, r.wRegion.0)));
        let drawn = r.drawAcc.unwrap().0.floor();
        r.drawAcc = Some(JsNum(r.drawAcc.unwrap().0 - drawn));
        if mo.x.fiscal() > 1.0 { let moved = drawn * r.wRegion.0; let x = &mo.x; with_reg(s, &mut r, |s| why_fiscal(s, x, moved, "came")); }
        let agents = round((ppl * wave) / T::HH_SIZE / max(0.01, r.wRegion.0)) + drawn;
        let mut age_p: Vec<f64> = AGE_RENT[..5].iter().map(|x| x / 0.86).collect();
        age_p.push(0.0);
        let mut k = 0.0;
        while k < agents {
            let i = add_agent(&mut r, &mut a);
            // (from the day the game opens: the two years before it are lived the old way, as opening rents are on hold)
            let mover = k >= agents - drawn && m >= 0.0;
            let band = if mover { pick(&mut mo.R, &age_p) } else { 0 };
            let owned = mover && mo.R.u() < mover_owned(band);
            let income = if owned { owner_income(&mut mo.R, band, &mo.x) } else { r.renterInc.0 * median_income(&mo.x) * exp(T::INCOME_SIGMA * mo.R.n()) };
            let its_age: Vec<f64> = (0..age_p.len()).map(|b| if b == band { 1.0 } else { 0.0 }).collect();
            fill_people(&mut mo.R, &mut a, i, if mover { &its_age } else { &age_p }, income, 1.0, 1.0);
            if a.emp1.get(i) == EMP_UNEMP { a.un1.set(i, UI_MONTHS + 1.0); }
            if a.emp2.get(i) == EMP_UNEMP { a.un2.set(i, UI_MONTHS + 1.0); }
            if a.emp3.get(i) == EMP_UNEMP { a.un3.set(i, UI_MONTHS + 1.0); }
            fill_money(&mut mo.R, &mut a, i, income, owned, &mo.x);
            a.wt.set(i, r.wRegion.0);
            if owned {
                let equity = EQUITY_PAY * income;
                if buy_on_arrival(&mut r, &mut a, i, &home_market(&mo.x), income, equity, m) {
                    add(&mut r.flow.arrived, r.wRegion.0); add(&mut r.flow.bought, r.wRegion.0);
                    k += 1.0;
                    continue;
                }
                a.sav.add(i, equity);
            }
            rent_or_double(&mut mo, &mut r, &mut a, i);
            r.fresh.get_or_insert_with(Vec::new).push(JsNum(a.id.get(i)));
            add(&mut r.flow.arrived, r.wRegion.0);
            if !mover && k >= agents - drawn && mo.R.u() < OWN_BY_AGE[age_band(a.age.get(i))] {
                a.sav.add(i, EQUITY_PAY * income);
                if let Some(mu) = opt(r.ownMu) {
                    let Hm = home_market(&mo.x);
                    let rent_mo = if a.ten.get(i) == TEN_MAINLAND { a.rent.get(i) } else { main_rent_for(&r, &a, i) };
                    if let Some(c) = buy_check(&a, i, &Hm, rent_mo) {
                        if mu + OWN_SIGMA * own_taste(&mut mo.R, &mut a, i) >= c && any_for_sale(&r, m) { buy_home(&mut r, &mut a, i, &Hm, m); add(&mut r.flow.bought, r.wRegion.0); }
                    }
                }
            }
            if bs_island > 0.0 && r.locMu.is_some() && mo.R.u() < bs_island {
                let (bill, extra) = location_terms(&r, &a, i, &mo.x);
                let cut = log(max(1.0, let_avg * exp(MOVE_LOG) - extra) / max(1.0, bill)) - r.locMu.unwrap().0;
                let mut x = LOC_SIGMA * mo.R.n();
                let mut t = 0;
                while t < 64 && x < cut { x = LOC_SIGMA * mo.R.n(); t += 1; }
                a.taste.set(i, if x < cut { cut + 0.01 } else { x });
            }
            k += 1.0;
        }
    }
    {
        let mut island = 0.0;
        for i in 0..n_of(&r) {
            if a.ten.get(i) != TEN_RENT && a.ten.get(i) != TEN_MAINLAND { continue; }
            ensure_taste(&mut mo.R, &mut a, i);
            if a.ten.get(i) == TEN_RENT { island += a.wt.get(i); }
        }
        if D.is_some() && r.locMu.is_none() && let_n > 0.0 {
            // (q_of, with the month's list held apart from `mo`)
            let (qby, has_ctx) = (mo.qby.clone(), mo.ctx.is_some());
            let q_here = move |a: &Cols, i: usize| -> f64 { if !has_ctx { return 1.0; } let bi = a.blk.get(i); if bi >= 0.0 { qby.get(bi as usize).copied().unwrap_or(1.0) } else { 1.0 } };
            let rent_of = |a: &Cols, i: usize| a.rent.get(i) / q_here(a, i);
            let premium = opening_premium(&mo, &r, &a, &rent_of);
            r.locMu = Some(JsNum(premium));
            if m < 0.0 {
                for i in 0..n_of(&r) {
                    if a.ten.get(i) != TEN_RENT { continue; }
                    let (bill, extra) = location_terms(&r, &a, i, &mo.x);
                    let taste = opening_renter_taste(a.taste.get(i), premium, rent_of(&a, i), bill, extra);
                    a.taste.set(i, taste);
                }
            }
            r.ownMu = Some(JsNum(solve_own_mu(&mo, &r, &a)));
            settle_own_taste(&mut mo, &r, &mut a);
        }
        let mut seek_w = 0.0;
        if r.locMu.is_some() {
            let mut want_w = 0.0;
            let wants = lanes::each(n_of(&r), 1000, |i| {
                let t = a.ten.get(i);
                if t == TEN_RENT { wants_island(&r, &a, i, &mo.x, a.rent.get(i), MOVE_LOG, q_of(&mo, &a, i)) } else { t == TEN_MAINLAND && wants_island(&r, &a, i, &mo.x, let_avg, -MOVE_LOG, 1.0) }
            });
            for (i, wants) in wants.into_iter().enumerate() { if wants { want_w += a.wt.get(i); if a.ten.get(i) == TEN_MAINLAND { seek_w += a.wt.get(i); } } }
            r.islandWant = Some(JsNum(want_w));
        }
        if by_hh { write_rolls(&mo, s, &r, &a, &B, seek_w); }
        let fl = &r.flow;
        if or(fl.leaseEnds, 0.0) > 0.0 {
            let x = fl.leaseMoves.unwrap().0 / fl.leaseEnds.unwrap().0;
            r.leaseMoveRate = Some(JsNum(match opt(r.leaseMoveRate) { None => x, Some(v) => v + (x - v) / 6.0 }));
        }
        if island > 0.0 {
            let fl = &r.flow;
            let decided = MOVE_REASONS.iter().fold(0.0, |t, k| t + fl.out.as_ref().and_then(|o| mget(o, k)).unwrap_or(0.0));
            let y = (12.0 * decided) / island;
            r.moveOutYr = Some(JsNum(match opt(r.moveOutYr) { None => y, Some(v) => v + (y - v) / 6.0 }));
        }
        if let Some(b) = r.buyers.as_mut() { b.retain(|x| x.m.0 > m - 12.0); }
    }
    write_out_why(&mut mo, s, parcels, &mut r);
    if D.is_some() { roll_spend_year(s, &mut r, &a); }
    r.a = Some(a.into());
    *s.households.as_mut().unwrap() = r;
    mo.R.done(s);
}

// ---------------------------------------------------------------- the savers (investors.ts SAVERS)

/// A month's context read outside the month's tick (no CTX: an island renter's flat reads 1).
fn mo_outside(s: &GameState) -> Mo {
    Mo {
        R: Rand::of(s), x: X::of(s), settling: false, ctx: None, qby: Vec::new(), held: None,
        mine: HashSet::default(), outs: None, doors: None, own_move_yr: own_move_yr(), stirred: Marks::new(0), freed: HashMap::default(),
    }
}
/// households.ts goalOf: what a household keeps back (its buffer of permanent income, and its deposit if it plans to buy).
fn goal_of(mo: &Mo, r: &Reg, a: &Cols, i: usize, H: &HomeMkt) -> f64 {
    buffer_of(a, i) * max(0.0, a.yperm.get(i)) + if plans_to_buy(mo, r, a, i, H) { (DOWN_SAVE + CLOSING) * H.starter } else { 0.0 }
}
/// Every household's savings over its goal, those that hold some, in the register's order.
fn surpluses(mo: &Mo, r: &Reg, a: &Cols, H: &HomeMkt) -> Vec<(usize, f64)> {
    gather(n_of(r), |i, v| {
        // (one that holds no more than its buffer holds no more than its goal: a deposit is never below nought)
        if !(a.sav.get(i) > buffer_of(a, i) * max(0.0, a.yperm.get(i))) { return; }
        let x = a.sav.get(i) - goal_of(mo, r, a, i, H);
        if x > 0.0 { v.push((i, x)); }
    })
}
/// households.ts investableSurplus: the town's savings over every household's goal, and the (weighted) households
/// that hold some. None with no register.
pub fn investable_surplus(s: &mut GameState) -> Option<(f64, f64)> {
    s.households.as_ref()?;
    if s.households.as_ref().unwrap().a.is_none() { panic!("households: a packed register (unpackHouseholds) is not ported"); }
    let a = whole(s.households.as_mut().unwrap().a.take().unwrap());
    let mo = mo_outside(s);
    let H = home_market(&mo.x);
    let r = s.households.as_ref().unwrap();
    let (mut dollars, mut savers) = (0.0, 0.0);
    for (i, over) in surpluses(&mo, r, &a, &H) { dollars += a.wt.get(i) * over; savers += a.wt.get(i); }
    s.households.as_mut().unwrap().a = Some(a.into());
    Some((dollars, savers))
}
/// households.ts commitSavings: savers put up to `alloc` of what they hold over their goal into a fund, the largest
/// surpluses first, until `amount` is raised; the money leaves their savings. Returns (taken, savers).
pub fn commit_savings(s: &mut GameState, amount: f64, alloc: f64) -> (f64, f64) {
    if s.households.is_none() || !(amount > 0.0) { return (0.0, 0.0); }
    if s.households.as_ref().unwrap().a.is_none() { panic!("households: a packed register (unpackHouseholds) is not ported"); }
    let mut a = whole(s.households.as_mut().unwrap().a.take().unwrap());
    let mo = mo_outside(s);
    let H = home_market(&mo.x);
    let r = s.households.as_ref().unwrap();
    let (mut rest, mut taken, mut savers) = (amount, 0.0, 0.0);
    for (i, x) in Largest::of(surpluses(&mo, r, &a, &H)) {
        if rest <= 0.0 { break; }
        let w = a.wt.get(i);
        let each = alloc * x;
        if !(each > 0.0) { continue; }
        let put = min(each, rest / w);
        a.sav.add(i, -put);
        taken += w * put; rest -= w * put;
        savers += w * (put / each);
    }
    s.households.as_mut().unwrap().a = Some(a.into());
    (taken, savers)
}

// ---------------------------------------------------------------- the screens' reads (actions/city.rs)
/// households.ts wq: the weighted quantile, the values in ascending order (JavaScript's sort), NaN past the end.
fn wq(v: &[f64], w: &[f64], q: f64) -> f64 {
    let mut ix: Vec<usize> = (0..v.len()).collect();
    super::firmops::js_sort_by(&mut ix, |x, y| v[*x] - v[*y]);
    let tot = w.iter().fold(0.0, |t, x| t + x);
    let mut acc = 0.0;
    for i in ix { acc += w[i]; if acc >= q * tot { return v[i]; } }
    f64::NAN
}
/// households.ts incomeYear: a slot's pay for the months worked and the unemployment insurance that ran, over a year.
fn income_year(x: f64, wage: f64, un: f64) -> f64 {
    if x == EMP_NONE { return 0.0; }
    if x != EMP_UNEMP { return wage; }
    let out = min(12.0, un);
    wage * (12.0 - out) / 12.0 + UI_REPLACE * wage * min(out, UI_MONTHS) / 12.0
}
fn income_year_of(a: &Cols, i: usize) -> f64 {
    income_year(a.emp1.get(i), a.wage1.get(i), a.un1.get(i)) + income_year(a.emp2.get(i), a.wage2.get(i), a.un2.get(i)) + income_year(a.emp3.get(i), a.wage3.get(i), a.un3.get(i))
}
/// households.ts payInDollars: the town's pay, weighted — the average salary, the median and mean household income
/// over the year, the earners. None with no register.
pub(crate) fn pay_in_dollars(s: &GameState) -> Option<serde_json::Value> {
    let r = s.households.as_ref()?;
    let a = r.a.as_ref().unwrap_or_else(|| panic!("households: a packed register (unpackHouseholds) is not ported"));
    let (mut pay, mut n) = (0.0, 0.0);
    let (mut inc, mut ww) = (Vec::new(), Vec::new());
    for i in 0..n_of(r) {
        let w = a.wt.get(i);
        if is_working(a.emp1.get(i)) { pay += w * a.wage1.get(i); n += w; }
        if is_working(a.emp2.get(i)) { pay += w * a.wage2.get(i); n += w; }
        if is_working(a.emp3.get(i)) { pay += w * a.wage3.get(i); n += w; }
        inc.push(income_year_of(a, i));
        ww.push(w);
    }
    let (mut hw, mut hs) = (0.0, 0.0);
    for j in 0..inc.len() { hw += ww[j]; hs += ww[j] * inc[j]; }
    Some(serde_json::json!({
        "avgSalary": if n > 0.0 { pay / n } else { 0.0 }, "medianHhIncome": if inc.is_empty() { 0.0 } else { wq(&inc, &ww, 0.5) },
        "meanHhIncome": if hw > 0.0 { hs / hw } else { 0.0 }, "earners": n,
    }))
}
/// households.ts mainlandStats: the mainland at a glance — its homes and how full, the going rent and a year ago, what
/// its builders have under way, who lives where, the renters' rent burden. None with no register or no mainland.
pub(crate) fn mainland_stats(s: &GameState) -> Option<serde_json::Value> {
    use serde_json::{json, Map, Value};
    let r = s.households.as_ref()?;
    let mk = r.mk.as_ref()?;
    let a = r.a.as_ref().unwrap_or_else(|| panic!("households: a packed register (unpackHouseholds) is not ported"));
    let (mut island_r, mut main_r, mut own, mut dbl, mut ready) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut burden, mut bw, mut b_i, mut w_i) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let (mut over, mut over_i, mut rent_m, mut inc_m, mut rent_i, mut inc_i) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    for i in 0..n_of(r) {
        let (w, t) = (a.wt.get(i), a.ten.get(i));
        if t == TEN_OWN { own += w; }
        else if t == TEN_DOUBLED { dbl += w; if ready_to_rent(r, a, i) { ready += w; } }
        else if t == TEN_MAINLAND || t == TEN_RENT {
            let inc = income_year_of(a, i);
            let b = if inc > 0.0 { 12.0 * a.rent.get(i) / inc } else { 9.99 };
            if t == TEN_MAINLAND { main_r += w; burden.push(b); bw.push(w); if b > 0.3 { over += w; } rent_m += w * 12.0 * a.rent.get(i); inc_m += w * inc; }
            else { island_r += w; b_i.push(b); w_i.push(w); if b > 0.3 { over_i += w; } rent_i += w * 12.0 * a.rent.get(i); inc_i += w * inc; }
        }
    }
    let homes = mk.homes.0 + mk.homesB.map_or(0.0, |v| v.0);
    let (mut building, mut due12) = (0.0, 0.0);
    for p in &mk.pipe { building += p.n.0; if p.m.0 <= s.month.0 + 12.0 { due12 += p.n.0; } }
    let main_rent = r.mainRent.0;
    let nums = |v: &[JsNum]| Value::Array(v.iter().map(|x| json!(x.0)).collect());
    let mut o = Map::new();
    let mut put = |k: &str, v: Value| { o.insert(k.into(), v); };
    put("homes", json!(homes)); put("homesStd", json!(mk.homes.0)); put("homesOlder", json!(mk.homesB.map_or(0.0, |v| v.0)));
    put("occupied", json!(main_r)); put("idle", json!(mk.idle.map_or(0.0, |v| v.0)));
    put("vacancy", json!(if homes > 0.0 { max(0.0, 1.0 - main_r / homes) } else { 0.0 }));
    put("rent", json!(main_rent)); put("rentOlder", json!(mk.askB.map_or(main_rent, |v| v.0)));
    put("rentTiers", match &mk.aB { Some(v) => nums(v), None => json!([mk.askB.map_or(main_rent, |v| v.0)]) });
    put("homesTiers", match &mk.hB { Some(v) => nums(v), None => json!([mk.homesB.map_or(0.0, |v| v.0)]) });
    put("rentYearAgo", json!(match mk.ask12.as_deref() { Some(v) if !v.is_empty() => v[0].0, _ => main_rent }));
    put("rentOpen", json!(mk.ask0.0));
    put("building", json!(building)); put("due12", json!(due12)); put("forSale", json!(max(0.0, or(r.resale, 0.0))));
    // undefined in TypeScript leaves the key out of the JSON
    for (k, v) in [("homeValue", mk.homeValue), ("homeCost", mk.homeCost), ("pencil", mk.pencil)] { if let Some(x) = v.filter(|_| mk.sold.is_some()) { put(k, json!(x.0)); } }
    put("households", json!(island_r + main_r + own + dbl)); put("islandRenters", json!(island_r)); put("mainlandRenters", json!(main_r));
    put("owners", json!(own)); put("doubledUp", json!(dbl)); put("doubledReady", json!(ready));
    put("medianBurden", json!(if burden.is_empty() { f64::NAN } else { wq(&burden, &bw, 0.5) }));
    put("overBurden", json!(if main_r > 0.0 { over / main_r } else { f64::NAN }));
    put("islandBurden", json!(if b_i.is_empty() { f64::NAN } else { wq(&b_i, &w_i, 0.5) }));
    put("islandOverBurden", json!(if island_r > 0.0 { over_i / island_r } else { f64::NAN }));
    put("avgBurden", json!(if inc_m > 0.0 { rent_m / inc_m } else { f64::NAN }));
    put("islandAvgBurden", json!(if inc_i > 0.0 { rent_i / inc_i } else { f64::NAN }));
    let fl = &r.flow;
    let or0 = |x: Option<JsNum>| x.map_or(0.0, |v| v.0);
    put("flow", json!({ "arrived": or0(fl.arrived), "left": or0(fl.left), "formed": or0(fl.formed), "bought": or0(fl.bought), "evictions": fl.evictions.0, "foreclosures": fl.foreclosures.0 }));
    Some(Value::Object(o))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    thread_local! { pub(super) static NO_ROOM: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
    fn gz(name: &str) -> String {
        let f = std::fs::File::open(std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name)).unwrap();
        let mut s = String::new();
        flate2::read::GzDecoder::new(f).read_to_string(&mut s).unwrap();
        s
    }
    #[test]
    fn mainland_comparison_follows_the_same_quality_each_household_can_rent() {
        let s: GameState = serde_json::from_str(&gz("conserve-550991-m012.state.json.gz")).unwrap();
        let x = X::of(&s);
        let mut r = s.households.unwrap();
        r.mainTierBase = None;
        r.mainRent = JsNum(1500.0);
        r.mainLike = Some(JsNum(1200.0));
        r.mk.as_mut().unwrap().aB = Some(vec![JsNum(1000.0), JsNum(750.0), JsNum(500.0)]);
        let mut a = crate::creation::load::household_arrays(2);
        for (i, pay) in [80_000.0, 32_000.0].into_iter().enumerate() {
            a.emp1.set(i, EMP_OTHER);
            a.wage1.set(i, pay);
            a.taste.set(i, 0.0);
        }
        remember_main_rents(&mut r);
        assert_eq!(main_comparable(&r, &a, 0), 1200.0);
        assert_eq!(main_comparable(&r, &a, 1), 1200.0);
        r.mk.as_mut().unwrap().aB.as_mut().unwrap()[1] = JsNum(600.0);
        remember_main_rents(&mut r);
        assert_eq!(main_comparable(&r, &a, 0), 1200.0);
        assert_eq!(main_comparable(&r, &a, 1), 960.0);
        assert_eq!(main_rent_for(&r, &a, 1), 600.0);
        let rent = 1080.0 * island_bid(&r, &a, 1, &x) / main_comparable(&r, &a, 1);
        assert!(!wants_island(&r, &a, 1, &x, rent, MOVE_LOG, 1.0 / exp(MOVE_LOG)));
        assert!(wants_island(&r, &a, 1, &x, rent, MOVE_LOG, 1.25 / exp(MOVE_LOG)));
        a.wage1.set(1, 0.0);
        assert_eq!(main_comparable(&r, &a, 1), main_like(&r));
    }
    #[test]
    fn location_budget_uses_the_contract_and_each_workers_crossing_once() {
        let s: GameState = serde_json::from_str(&gz("conserve-550991-m012.state.json.gz")).unwrap();
        let x = X::of(&s);
        let mut r = s.households.unwrap();
        r.mainRent = JsNum(1500.0);
        r.mainLike = Some(JsNum(1500.0));
        r.mainTierBase = None;
        r.locMu = Some(JsNum(log(2.0)));
        let mut a = crate::creation::load::household_arrays(1);
        a.ten.set(0, TEN_MAINLAND);
        a.rent.set(0, 1200.0);
        a.wage1.set(0, 80000.0);
        a.emp1.set(0, EMP_OTHER);
        a.emp2.set(0, EMP_NONE);
        a.emp3.set(0, EMP_NONE);
        let neutral = island_bid(&r, &a, 0, &x);
        assert!((neutral - 2400.0).abs() < 1e-8);
        let trip = cross_cost_mo(&x, 80000.0);
        a.emp1.set(0, 1.0);
        assert!((island_bid(&r, &a, 0, &x) - neutral - trip).abs() < 1e-8);
        a.emp1.set(0, EMP_OFF - 1.0);
        assert!((island_bid(&r, &a, 0, &x) - neutral + trip).abs() < 1e-8);
        a.emp2.set(0, 1.0);
        a.wage2.set(0, 80000.0);
        assert!((island_bid(&r, &a, 0, &x) - neutral).abs() < 1e-8);
        // The posted alternative beats an expensive contract.
        a.rent.set(0, 2000.0);
        assert!((island_bid(&r, &a, 0, &x) - 3000.0).abs() < 1e-8);
    }

    #[test]
    fn opening_leases_reveal_a_preference_without_erasing_the_renters_rank() {
        let rent = 1500.0 * exp(MOVE_LOG);
        let infer = |t, extra| opening_renter_taste(t, 0.0, rent, 1500.0, extra);
        // At this bill the upper half would stay. Its median is at the
        // 75th percentile of the unconditional distribution.
        let mid = infer(0.0, 0.0);
        assert!((norm_cdf(mid / LOC_SIGMA) - 0.75).abs() < 1e-6);
        assert!(infer(-LOC_SIGMA, 0.0) < mid && mid < infer(LOC_SIGMA, 0.0));
        assert!(infer(0.0, 200.0) < mid && mid < infer(0.0, -200.0));
        assert_eq!(infer(-LOC_SIGMA, rent), -LOC_SIGMA);
    }

    #[test]
    fn equivalent_shortlists_give_neither_location_a_fit_advantage() {
        let s: GameState = serde_json::from_str(&gz("conserve-550991-m012.state.json.gz")).unwrap();
        let x = X::of(&s);
        let mut r = s.households.unwrap();
        r.mainRent = JsNum(1000.0);
        r.mainLike = Some(r.mainRent);
        r.mainTierBase = None;
        r.locMu = Some(JsNum(0.0));
        let mut a = crate::creation::load::household_arrays(1);
        a.emp1.set(0, EMP_OTHER);
        a.emp2.set(0, EMP_NONE);
        a.emp3.set(0, EMP_NONE);
        a.taste.set(0, 0.0);
        a.adults.set(0, 1.0);
        let v = FlatValueCtx { y_ref: 60000.0, y_bar: 1.0, n_bar: need_of(&a, 0), ln_m: log(1000.0), inv_m: 0.001, ln_p: 0.0, ln_s: log(1000.0), geo: None };
        for pay in [60000.0, 120000.0] {
            a.wage1.set(0, pay);
            let hv = household_view(&r, &a, 0, &x, &v, 0.0);
            let at_market = value_at(&hv, &v, v.ln_p, v.ln_s, 1000.0, 0.0);
            assert!((at_market + hv.sig * (EULER + log(SHORTLIST as f64))).abs() < 1e-12);
        }
    }

    #[test]
    fn an_upgrade_can_be_worth_the_money_without_every_upgrade_being_worth_it() {
        let v = FlatValueCtx { y_ref: 1.0, y_bar: 1.0, n_bar: 1.0, ln_m: log(1000.0), inv_m: 0.001, ln_p: 0.0, ln_s: log(1000.0), geo: None };
        let hv = HouseholdView { ln_pull: v.ln_m, kq: 1.5, kn: 1.0, sig: MF_TASTE, screen: 4000.0, jobs: Vec::new() };
        let worth = |price: f64, size: f64, ask: f64| value_at(&hv, &v, log(price), log(size), price * size, log(ask));
        let typical = worth(1.0, 1000.0, 1.0);
        let upgrade = worth(1.5, 1000.0, 1.0);
        assert!(upgrade > typical);
        assert!(worth(3.0, 1000.0, 1.0) < typical);
        assert!(worth(1.0, 1500.0, 1.0) < typical);
        assert!((upgrade - worth(1.5, 1000.0, 1.2) - log(1.2)).abs() < 1e-12);
    }

    #[test]
    fn shopping_tenants_keep_their_quote_until_they_find_a_better_flat() {
        assert!(!crate::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
        assert!(!crate::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
        let mut s: GameState = serde_json::from_str(&gz("conserve-550991-m012.state.json.gz")).unwrap();
        let r = s.households.as_mut().unwrap();
        let n = n_of(r);
        let a = r.a.as_mut().unwrap();
        let mut due = HashMap::default();
        for i in 0..n {
            if a.ten.get(i) != TEN_RENT || a.leaseEnd.get(i) != s.month.0 + 1.0 { continue; }
            // A favourable offer that survives the save and the final tour.
            a.renew.set(i, -100.0);
            a.tasteB.set(i, 20.0);
            due.insert(a.id.get(i) as u64, a.blk.get(i));
        }
        assert!(!due.is_empty());
        assert_eq!(crate::state_hold(&serde_json::to_string(&s).unwrap()), "");
        assert!(crate::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
        let next: GameState = serde_json::from_str(&crate::state_held()).unwrap();
        let r = next.households.unwrap();
        let a = r.a.as_ref().unwrap();
        let mut kept = 0;
        for i in 0..n_of(&r) {
            if due.get(&(a.id.get(i) as u64)) != Some(&a.blk.get(i)) || a.ten.get(i) != TEN_RENT { continue; }
            assert_eq!(a.rent.get(i), 100.0);
            assert_eq!(a.renew.get(i), 0.0);
            assert_eq!(a.leaseEnd.get(i), next.month.0 + LEASE_M);
            kept += 1;
        }
        assert!(kept > 0);
    }

    #[test]
    fn only_the_next_lease_cohort_tours_and_it_screens_the_rent_then() {
        let s: GameState = serde_json::from_str(&gz("conserve-550991-m012.state.json.gz")).unwrap();
        let mut r = s.households.unwrap();
        let mut a = crate::creation::load::household_arrays(7);
        r.n = JsNum(7.0);
        for i in 0..7 {
            a.id.set(i, (40 + i) as f64);
            a.ten.set(i, TEN_RENT);
            a.renew.set(i, -1.0);
            a.leaseEnd.set(i, 13.0);
            a.emp1.set(i, EMP_OTHER);
            a.wage1.set(i, 60_000.0);
            a.wt.set(i, r.wIsland.0);
        }
        a.leaseEnd.set(1, 14.0);
        a.renew.set(2, 1000.0);
        a.ten.set(3, TEN_DOUBLED);
        a.ten.set(4, TEN_MAINLAND);
        a.wt.set(4, 2.0 * LEASE_M * r.wIsland.0);
        a.wage1.set(5, 0.0);
        let mut gone = Marks::new(7);
        gone.set(6, 1);
        let mut rng = Rand { st: 0 };
        let screen = SCREEN * verified_pay(&a, 0) / 12.0;
        let offers = [(9, screen + 1.0, 100.0), (3, screen, 1.0)];
        let tours = advance_tours(&mut rng, &r, &a, &gone, 12.0, &offers).unwrap();
        assert_eq!(tours, vec![
            FlatTour { id: JsNum(40.0), within: true, blocks: vec![vec![JsNum(3.0)]] },
            FlatTour { id: JsNum(44.0), within: false, blocks: vec![vec![JsNum(3.0)]; 2] },
        ]);
        assert!(advance_tours(&mut rng, &r, &a, &gone, 12.0, &offers[..1]).is_none());
        assert_eq!((1..=12).map(|m| mainland_due(m as f64, 44.0, 17.0)).sum::<f64>(), 17.0);
    }

    #[test]
    fn a_search_survives_saving_between_tours() {
        assert!(!crate::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
        assert!(!crate::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
        assert_eq!(crate::state_hold(&gz("conserve-550991-m012.state.json.gz")), "");
        let play = || {
            assert!(crate::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
            crate::state_held()
        };
        let between = play();
        let s: GameState = serde_json::from_str(&between).unwrap();
        let r = s.households.unwrap();
        let tours = r.tours.unwrap();
        assert!(!tours.is_empty());
        assert!(tours.iter().flat_map(|t| &t.blocks).all(|list| !list.is_empty() && list.len() <= SHORTLIST
            && list.iter().all(|b| (b.0 as usize) < r.blocks.len())));
        let continuous = play();
        assert_eq!(crate::state_hold(&between), "");
        assert!(continuous == play(), "a reload changed the move-in month");
    }

    /// The state with its register's columns as long as its households are many; and how much longer they were.
    fn trimmed(text: &str) -> (String, usize) {
        let mut s: GameState = serde_json::from_str(text).unwrap();
        let r = s.households.as_mut().unwrap();
        let (n, cap) = (n_of(r), r.cap.0 as usize);
        let a = r.a.as_mut().unwrap();
        assert_eq!(a.wt.len(), cap);
        for c in cols!(a) { c.fit(n, n); }
        r.cap = JsNum(n as f64);
        (serde_json::to_string(&s).unwrap(), cap - n)
    }
    /// A town that adds more households in a month than the room set aside: the columns grow under it, and the month is
    /// the one it would have been with room to spare.
    #[test]
    fn a_register_grows_in_the_middle_of_a_month() {
        assert!(!crate::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
        assert!(!crate::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
        let from = trimmed(&gz("conserve-550991-m012.state.json.gz")).0;
        let month = |no_room: bool| {
            NO_ROOM.set(no_room);
            assert_eq!(crate::state_hold(&from), "");
            assert!(!crate::month_run_held(r#"{"prologue":true}"#, 0).starts_with("error"));
            trimmed(&crate::state_held())
        };
        let (want, got) = (month(false), month(true));
        assert!(got.1 > 0, "the register was to grow");
        assert!(got.0 == want.0, "the month went another way");
    }
}
