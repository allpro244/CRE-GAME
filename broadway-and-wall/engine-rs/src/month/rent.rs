//! WHAT A BUILDING LETS AT, AND HOW FULL IT IS (value.ts useRentPsfYr,
//! useOccupancy, overallScore, locationRentMult, plateRentMult and the
//! condition curves under them), on the typed state.
//!
//! A number the state's JSON carried as null is NaN here and null in the
//! TypeScript, which reads it as 0 in arithmetic and as absent behind `??`;
//! `nz` and `or` say which, at each read.
use crate::fmath;
use crate::jsnum::{max, min, round};
use crate::state::types::{AssetClass, Econ, ParcelRecord};
use crate::state::JsNum;
use super::lots::{plate_of, use_rentable_sf};
use super::tables as T;

const START_YEAR: f64 = 2000.0;
const N_BANDS: usize = 10;

fn or(x: Option<&JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
/// `x ?? d` over an optional number: absent or null gives the default.
fn ord(x: Option<JsNum>, d: f64) -> f64 { or(x.as_ref(), d) }
/// A JSON null read as JavaScript arithmetic reads it: 0.
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
fn tab(t: &[(&str, f64)], k: &str) -> Option<f64> { T::get(t, k) }

/// A class's terms in the score and the location's rent, found once: every rent and every vacancy asks for them.
#[derive(Clone, Copy)]
struct Terms { score_loc: f64, exp: f64, hi: f64, lo: f64 }
fn terms_of(cls: &str) -> Terms {
    static KEPT: std::sync::OnceLock<[Terms; 5]> = std::sync::OnceLock::new();
    const NAMES: [&str; 5] = ["office", "retail", "multifamily", "industrial", "land"];
    let find = |cls: &str| {
        let k = if tab(T::LOC_SPREAD_EXP, cls).is_some() { cls } else { "office" };
        Terms { score_loc: tab(T::SCORE_LOC_WEIGHT, cls).unwrap_or(0.5), exp: tab(T::LOC_SPREAD_EXP, k).unwrap(), hi: if k == "retail" { f64::INFINITY } else { tab(T::LOC_SPREAD_MAX, k).unwrap() }, lo: tab(T::LOC_SPREAD_MIN, k).unwrap() }
    };
    match NAMES.iter().position(|n| crate::state::same(n, cls)) { Some(i) => KEPT.get_or_init(|| NAMES.map(find))[i], None => find(cls) }
}

/// demandIdx.
pub fn demand_idx(d: f64) -> f64 { super::pows::pow(max(0.0, d) / 100.0, 1.0 / T::DEMAND_GAMMA) }
/// retailDemandOf: an anchored centre's retail reads the better of its lot and its anchor's draw.
pub fn retail_demand_of(rec: &ParcelRecord) -> f64 {
    match rec.retailDraw { Some(d) if nz(d.0) > nz(rec.demandScore.0) => d.0, _ => rec.demandScore.0 }
}
/// locScoreOf.
pub fn loc_score_of(rec: &ParcelRecord, cls: &str) -> f64 {
    let dem = if cls == "retail" { retail_demand_of(rec) } else { rec.demandScore.0 };
    max(0.0, min(100.0, if dem.is_nan() { 50.0 } else { dem }))
}

// ── condition (value.ts) ────────────────────────────────────────────────

/// value.ts bonesSpec: the bones' grade, or the one spec (an absent spec is 0.5; a null one reads as 0).
fn spec_of(rec: &ParcelRecord) -> f64 { match &rec.grades { Some(g) => g.bones.0, None => ord(rec.buildSpec, 0.5) } }
/// The year a building passes for: the year it was built, or the later one a full renovation left it at (renovation.rs).
pub fn eff_year(rec: &ParcelRecord) -> f64 { let y = nz(rec.yearBuilt.0); match rec.effYear { Some(e) if e.0 > y => e.0, _ => y } }
pub fn cond_ceiling(rec: &ParcelRecord, month: f64) -> f64 {
    let age = START_YEAR + (month / 12.0).floor() - eff_year(rec);
    let spec = spec_of(rec);
    let lift = (spec - 0.5) * 0.14;
    let wear = 0.0022 * (1.0 - (spec - 0.5) * 0.45);
    clamp(0.97 + lift - age * wear, 0.58, 0.995)
}
/// initialCondIdx.
pub fn initial_cond_idx(rec: &ParcelRecord, month: f64, grade: Option<&str>) -> f64 {
    let age = START_YEAR + (month / 12.0).floor() - eff_year(rec);
    let notch = match grade { Some("good") => 0.10, Some("worn") => -0.08, _ => 0.0 };
    clamp(worn_at(age) + notch, 0.0, cond_ceiling(rec, month))
}
/// The wear of the years, kept for the whole years a building's age comes in.
fn worn_at(age: f64) -> f64 {
    static KEPT: std::sync::OnceLock<Vec<f64>> = std::sync::OnceLock::new();
    let of = |age: f64| 0.42 + (0.95 - 0.42) * fmath::exp(-age * 0.0072 / (0.95 - 0.42));
    if age >= 0.0 && age < 400.0 && age.fract() == 0.0 { KEPT.get_or_init(|| (0..400).map(|y| of(y as f64)).collect())[age as usize] } else { of(age) }
}
fn vintage_condition(rec: &ParcelRecord) -> &'static str {
    let y = eff_year(rec);
    if y >= 2000.0 { "good" } else if y >= 1965.0 { "standard" } else { "worn" }
}
/// unrecordedCondIdx: a building nobody has recorded, aged from its vintage.
pub fn unrecorded_cond_idx(rec: &ParcelRecord, month: f64) -> f64 {
    let m0 = max(0.0, (eff_year(rec) - START_YEAR) * 12.0);
    let g = vintage_condition(rec);
    let q0 = if m0 > 0.0 { initial_cond_idx(rec, m0, Some(g)) } else { cond_points()[match g { "good" => 3, "standard" => 2, _ => 1 }].0 };
    if month <= m0 { return q0; }
    clamp(q0 + initial_cond_idx(rec, month, None) - initial_cond_idx(rec, m0, None), 0.2, cond_ceiling(rec, month))
}
/// The grades from the worst up: (condition centre, rent multiple).
fn cond_points() -> &'static [(f64, f64); 4] {
    static KEPT: std::sync::OnceLock<[(f64, f64); 4]> = std::sync::OnceLock::new();
    KEPT.get_or_init(|| ["obsolete", "worn", "standard", "good"].map(|g| (tab(T::COND_CENTRE, g).unwrap(), tab(T::CONDITION_RENT_MULT, g).unwrap())))
}
/// condMultAt.
pub fn cond_mult_at(idx: f64) -> f64 {
    let pts = cond_points();
    if idx <= pts[0].0 { return pts[0].1; }
    for i in 1..pts.len() {
        if idx <= pts[i].0 { let t = (idx - pts[i - 1].0) / (pts[i].0 - pts[i - 1].0); return pts[i - 1].1 + t * (pts[i].1 - pts[i - 1].1); }
    }
    pts[pts.len() - 1].1
}

// ── the score and the bands ─────────────────────────────────────────────

/// buildingScore(rec, condIdx given or the street's unrecorded read, at the tier context).
fn building_score(rec: &ParcelRecord, cond_idx: Option<f64>, month: f64, vintage: &crate::state::JsMap<JsNum>) -> f64 {
    building_score_parts(rec, cond_idx, month, vintage).0
}
/// buildingScore's score and its three parts before rounding: (score, structure, condition, competitiveness).
pub fn building_score_parts(rec: &ParcelRecord, cond_idx: Option<f64>, month: f64, vintage: &crate::state::JsMap<JsNum>) -> (f64, f64, f64, f64) {
    let structure = 40.0 * max(0.0, min(1.0, spec_of(rec)));
    let idx = match cond_idx { Some(c) => c, None => unrecorded_cond_idx(rec, month) };
    let condition = 35.0 * max(0.0, min(1.0, (idx - 0.20) / 0.77));
    let year = START_YEAR + (month / 12.0).floor();
    let age = year - if truthy(rec.yearBuilt.0) { eff_year(rec) } else { year };
    let stock_age = year - or(vintage.get(rec.class.as_str()), year - 40.0);
    let competitiveness = competitiveness_at((age - stock_age) / 10.0);
    (round(structure + condition + competitiveness), structure, condition, competitiveness)
}
/// The score's part for a building's years against its class's, remembered as the bands' weights are (`band_kernel`): a
/// class's buildings share their years. A hit is the same bits, so exactly the answer.
fn competitiveness_at(x: f64) -> f64 {
    const N: usize = 1024;
    thread_local! { static KEPT: std::cell::RefCell<Vec<(u64, f64)>> = const { std::cell::RefCell::new(Vec::new()) }; }
    let of = || 25.0 / (1.0 + fmath::exp(x));
    if x.is_nan() { return of(); }
    // inverted, so an empty place is a NaN's
    let a = !x.to_bits();
    KEPT.with(|t| {
        let mut t = t.borrow_mut();
        if t.is_empty() { t.resize(N, (0, 0.0)); }
        let e = &mut t[(a.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 54) as usize];
        if e.0 != a { *e = (a, of()); }
        e.1
    })
}
/// overallScore.
pub fn overall_score(rec: &ParcelRecord, econ: &Econ, use_: Option<&str>, cond_idx: Option<f64>) -> f64 {
    let cls = use_.unwrap_or(rec.class.as_str());
    score_of(rec, cls, building_points(rec, econ, cond_idx))
}
/// The score a building reads as Class A from (value.ts buildingGrade).
pub const CLASS_A: f64 = 72.0;
/// ... and Class B.
pub const CLASS_B: f64 = 50.0;
/// How many points a building is short of Class A, on the score its card grades it by for anyone who looks. 0: it is Class A.
pub fn short_of_a(rec: &ParcelRecord, econ: &Econ, cond_idx: f64) -> f64 { max(0.0, CLASS_A - building_points(rec, econ, Some(cond_idx))) }
/// The score's part for the building itself, the same for each of its uses.
pub(super) fn building_points(rec: &ParcelRecord, econ: &Econ, cond_idx: Option<f64>) -> f64 {
    match &econ.tierCtx {
        Some(ctx) if rec.class != AssetClass::Land && truthy(rec.bldgArea.0) => building_score(rec, cond_idx, nz(ctx.month.0), &ctx.vintage),
        _ => 50.0,
    }
}
/// overallScore of one use, from its building's points.
pub(super) fn score_of(rec: &ParcelRecord, cls: &str, points: f64) -> f64 {
    let w = terms_of(cls).score_loc;
    max(1.0, min(100.0, w * loc_score_of(rec, cls) + (1.0 - w) * points))
}
/// The bands' weights at a score, remembered (as land/value.rs's): a lot's score is asked for by every reader of its
/// rent and its vacancy. A hit is the score's own bits, so exactly the answer the sum gives.
pub(super) fn band_kernel(score: f64) -> [f64; N_BANDS] {
    const N: usize = 4096;
    thread_local! { static KEPT: std::cell::RefCell<Vec<(u64, [f64; N_BANDS])>> = const { std::cell::RefCell::new(Vec::new()) }; }
    if score.is_nan() { return crate::land::value::band_kernel_of(score); }
    // inverted, so an empty place is a NaN's
    let a = !score.to_bits();
    KEPT.with(|t| {
        let mut t = t.borrow_mut();
        if t.is_empty() { t.resize(N, (0, [0.0; N_BANDS])); }
        let e = &mut t[(a.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 52) as usize];
        if e.0 != a { *e = (a, crate::land::value::band_kernel_of(score)); }
        e.1
    })
}
/// A read for each band: a null is nought, a band the list has no place for is NaN.
#[inline]
fn bands_of(v: &[JsNum]) -> [f64; N_BANDS] {
    let mut out = [f64::NAN; N_BANDS];
    for (o, x) in out.iter_mut().zip(v) { *o = nz(x.0); }
    out
}
/// The bands' reads `r` averaged by their weights `k`, over the bands `on` says anything stands in (1 where none).
#[inline]
fn band_mean(k: &[f64; N_BANDS], on: &[JsNum], r: &[JsNum]) -> f64 {
    let (on, r) = (bands_of(on), bands_of(r));
    let (mut a, mut w) = (0.0, 0.0);
    for b in 0..N_BANDS { let x = k[b] * if on[b] > 0.0 { 1.0 } else { 0.0 }; a += x * r[b]; w += x; }
    if w > 0.0 { a / w } else { 1.0 }
}
/// openingVac / the street's and the city's vacancy, in that order.
fn vac_fallback(econ: &Econ, use_: &str) -> f64 {
    match econ.streetVac.as_ref().and_then(|v| v.get(use_)).filter(|v| !v.0.is_nan()) {
        Some(v) => v.0,
        None => or(econ.cityVac.get(use_), tab(T::OPENING_VAC, use_).unwrap_or(f64::NAN)),
    }
}
/// scoreVacOf.
pub fn score_vac_of(econ: &Econ, use_: &str, score: f64) -> f64 {
    let fallback = || vac_fallback(econ, use_);
    let Some(bk) = econ.bands.as_ref().and_then(|b| b.get(use_)) else { return fallback() };
    let (mut st, mut oc) = (0.0, 0.0);
    let k = band_kernel(score);
    let (stock, occ) = (bands_of(&bk.stock), bands_of(&bk.occ));
    for b in 0..N_BANDS { st += k[b] * stock[b]; oc += k[b] * occ[b]; }
    if st > 0.0 { max(0.0, min(0.9, 1.0 - oc / st)) } else { fallback() }
}
pub(crate) fn score_rent_mult(econ: &Econ, use_: &str, score: f64) -> f64 {
    let Some(bk) = econ.bands.as_ref().and_then(|b| b.get(use_)) else { return 1.0 };
    band_mean(&band_kernel(score), &bk.stock, bk.read.as_ref().unwrap_or(&bk.rent))
}
pub(super) fn loc_swing_of(econ: &Econ, use_: &str, loc: f64) -> f64 {
    let Some(lb) = econ.locBands.as_ref().and_then(|b| b.get(use_)) else { return 1.0 };
    band_mean(&band_kernel(loc), &lb.w, lb.read.as_ref().unwrap_or(&lb.rent))
}
/// swingOf.
pub fn swing_of(econ: &Econ, rec: &ParcelRecord, use_: &str, score: f64) -> f64 {
    loc_swing_of(econ, use_, loc_score_of(rec, use_)) * score_rent_mult(econ, use_, score) * climb_of(econ, rec, use_)
}
/// What new leases say of how far rents climb with the place (bands.rs `read_climb`), over the full step `placed_rent` charges for it.
pub(super) fn climb_of(econ: &Econ, rec: &ParcelRecord, use_: &str) -> f64 {
    let Some(c) = econ.rentClimb.as_ref().and_then(|c| c.get(use_)) else { return 1.0 };
    crate::land::value::climb_mult(c.by.0, c.at.0, plate_rent_mult(rec, use_) * location_rent_mult(rec, econ, Some(use_)))
}
/// A place's worth over the use's average place, in logs: its floor's shape and its address, as `placed_rent` has them. Only a use whose
/// climb is read has one.
pub(super) fn place_ln(econ: &Econ, rec: &ParcelRecord, use_: &str) -> Option<f64> {
    if !super::tenantmkt::own_budgets(use_) { return None; }
    Some(fmath::log(max(1e-6, plate_rent_mult(rec, use_) * location_rent_mult(rec, econ, Some(use_)))))
}

// ── the location and the plate ──────────────────────────────────────────

/// locationRentMult.
pub fn location_rent_mult(rec: &ParcelRecord, econ: &Econ, use_: Option<&str>) -> f64 {
    let cls = use_.unwrap_or(rec.class.as_str());
    let by = if cls != "land" { econ.locIdxMeanBy.as_ref().and_then(|m| m.get(cls)).filter(|v| !v.0.is_nan()).map(|v| v.0) } else { None };
    let pivot = by.unwrap_or_else(|| ord(econ.locIdxMean, 0.62));
    let dem = if cls == "retail" { retail_demand_of(rec) } else { rec.demandScore.0 };
    let t = terms_of(cls);
    min(t.hi, max(t.lo, super::pows::pow(demand_idx(nz(dem)) / pivot, t.exp)))
}
fn zoned_per_sf(depth: f64) -> f64 {
    let d = max(1.0, depth);
    let z = 20.0;
    let zoned = min(d, z) + 0.5 * min(max(d - z, 0.0), z) + 0.25 * min(max(d - 2.0 * z, 0.0), z) + 0.125 * max(d - 3.0 * z, 0.0);
    zoned / d
}
/// shopFrontMult.
fn shop_front_mult(rec: &ParcelRecord) -> Option<f64> {
    let front = rec.lotFront.map_or(0.0, |f| nz(f.0));
    if !truthy(front) || front <= 0.0 { return None; }
    let depth = plate_of(rec) / front;
    let ld = rec.lotDepth.map_or(0.0, |d| nz(d.0));
    let capped = if truthy(ld) && ld > 0.0 { min(depth, ld) } else { depth };
    Some(clamp(zoned_per_sf(capped) / zoned_per_sf(T::REF_SHOP_DEPTH_FT), 0.3, 1.6))
}
/// plateRentMult.
pub fn plate_rent_mult(rec: &ParcelRecord, use_: &str) -> f64 {
    let prod = rec.product.as_deref().filter(|p| !p.is_empty() && T::PRODUCT_KEYS.contains(p));
    let pd = prod.and_then(|p| tab(T::SHOP_DEPTH_FT, p)).filter(|d| truthy(*d));
    if use_ == "retail" { if let Some(pd) = pd { return clamp(zoned_per_sf(pd) / zoned_per_sf(T::REF_SHOP_DEPTH_FT), 0.3, 1.6); } }
    if use_ == "industrial" && prod.is_some() { return 1.0; }
    if use_ == "retail" { if let Some(f) = shop_front_mult(rec) { return f; } }
    let beta = tab(T::PLATE_RENT_BETA, use_).unwrap_or(0.0);
    // (the height's rent, as the land kernel reads it)
    let up = super::appr::BUILT_CLASSES.iter().position(|c| *c == use_).map_or(1.0, |u| crate::land::value::floor_rent_mult(u, max(1.0, if truthy(rec.floors.0) { rec.floors.0 } else { 1.0 })));
    if !truthy(beta) { return up; }
    let p = plate_of(rec);
    if p <= 0.0 { return up; }
    up * clamp(1.0 + beta * (fmath::log(p / T::REF_PLATE_SF) / std::f64::consts::LN_2), 0.85, 1.10)
}
/// What a building's condition makes of its rent, by its index where it has one.
pub(super) fn condition_mult(condition: &str, cond_idx: Option<f64>) -> f64 {
    match cond_idx { Some(c) => cond_mult_at(c), None => tab(T::CONDITION_RENT_MULT, condition).unwrap_or(1.0) }
}
/// specRentMult(rec.buildSpec, use): an absent spec is the street's 0.5; a null one reads as 0.
pub fn spec_rent_mult(spec: Option<JsNum>, use_: &str) -> f64 {
    let s = match spec { None => 0.5, Some(v) => nz(v.0) };
    1.0 + tab(T::SPEC_RENT_SLOPE, use_).unwrap_or(f64::NAN) * (s - 0.5)
}

// ── the rent ────────────────────────────────────────────────────────────

/// marketLegRentOf: one use's market rent here, before the condition and the spec.
pub fn market_leg_rent(rec: &ParcelRecord, econ: &Econ, u: &str, cond_idx: Option<f64>) -> f64 {
    placed_rent(rec, econ, u) * swing_of(econ, rec, u, overall_score(rec, econ, Some(u), cond_idx))
}
/// The city's rent index for a use, as leases sign.
pub(super) fn rent_idx(econ: &Econ, u: &str) -> f64 {
    match econ.effRentIdx.as_ref().and_then(|m| m.get(u)).filter(|v| !v.0.is_nan()) { Some(v) => v.0, None => or(econ.rentIdx.get(u), 0.0) }
}
/// market_leg_rent before its scores' swing: the index, the floor and the place, whatever the building's condition.
pub(super) fn placed_rent(rec: &ParcelRecord, econ: &Econ, u: &str) -> f64 {
    rent_idx(econ, u) * plate_rent_mult(rec, u) * location_rent_mult(rec, econ, Some(u))
}
/// useRentPsfYr: what deals sign at for one use here, at a condition (or a condition index).
pub fn use_rent_psf_yr(rec: &ParcelRecord, econ: &Econ, condition: &str, use_: &str, cond_idx: Option<f64>) -> f64 {
    let cm = condition_mult(condition, cond_idx);
    market_leg_rent(rec, econ, use_, cond_idx) * cm * spec_rent_mult(rec.buildSpec, use_)
}

// ── the occupancy ───────────────────────────────────────────────────────

/// streetLetShare: the share of a use the street's own roll has let.
pub fn street_let_share(rec: &ParcelRecord, econ: &Econ, use_: &str) -> Option<f64> {
    if use_ == "multifamily" {
        let f = econ.flatRolls.as_ref()?.get(&rec.bbl)?;
        let cap = use_rentable_sf(rec, use_);
        return if cap > 0.0 { Some(max(0.0, min(1.0, nz(f.occ.0) / cap))) } else { None };
    }
    let roll = econ.streetRolls.as_ref()?.get(&rec.bbl)?;
    let cap = use_rentable_sf(rec, use_);
    if !(cap > 0.0) { return None; }
    let mut l = 0.0;
    for t in &roll.t { if t.r#use.map_or("office", |u| u.as_str()) == use_ { l += nz(t.sf.0); } }
    Some(max(0.0, min(1.0, l / cap)))
}
fn lease_up_curve(age: f64, apt: bool) -> f64 {
    if !(age >= 0.0) { return 1.0; }
    let span = if apt { 1.6 } else { 3.2 };
    if age >= span { return 1.0; }
    clamp(0.2 + 0.8 * super::pows::pow(age / span, 0.75), 0.2, 1.0)
}
fn lease_up_factor(rec: &ParcelRecord, econ: &Econ, apt: bool) -> f64 {
    let Some(m) = econ.m else { return 1.0 };
    if !truthy(rec.yearBuilt.0) { return 1.0; }
    let age = START_YEAR + nz(m.0) / 12.0 - rec.yearBuilt.0;
    if age < 0.0 || age > 4.0 { return 1.0; }
    lease_up_curve(age, apt)
}
/// useOccupancy: the street's own roll where it has one, else the market's read on the building.
pub fn use_occupancy(rec: &ParcelRecord, econ: &Econ, use_: &str, stabilised: bool) -> f64 {
    if !stabilised { if let Some(r) = street_let_share(rec, econ, use_) { return r; } }
    let apt = use_ == "multifamily";
    let by = econ.locIdxMeanBy.as_ref().and_then(|m| m.get(use_)).filter(|v| !v.0.is_nan()).map(|v| v.0);
    let loc_pivot = by.unwrap_or_else(|| ord(econ.locIdxMean, 0.62));
    let loc = 0.22 * (demand_idx(nz(if use_ == "retail" { retail_demand_of(rec) } else { rec.demandScore.0 })) - loc_pivot);
    let tier_live = econ.bands.as_ref().is_some_and(|b| b.get(use_).is_some());
    let sc = if tier_live { overall_score(rec, econ, Some(use_), None) } else { 50.0 };
    let vac_now = if tier_live { score_vac_of(econ, use_, sc) } else { vac_fallback(econ, use_) };
    let mut vac_here = vac_now;
    if !tier_live {
        let age = max(0.0, 2000.0 - if truthy(rec.yearBuilt.0) { rec.yearBuilt.0 } else { 1960.0 });
        let vintage = min(1.7, max(0.5, 0.5 + age / 80.0));
        vac_here *= vintage / ord(econ.vintageMean, 1.0);
    }
    let base = clamp(1.0 - vac_here + if tier_live { 0.0 } else { loc }, 0.28, 0.99);
    if stabilised { base } else { base * lease_up_factor(rec, econ, apt) }
}

/// The log of `climb_of`.
pub(super) fn climb_ln(econ: &Econ, rec: &ParcelRecord, use_: &str) -> f64 {
    if econ.rentClimb.as_ref().and_then(|c| c.get(use_)).is_none() { return 0.0; }
    fmath::log(climb_of(econ, rec, use_))
}
/// A building's own premium against today's quote. The read was taken against the quote of its day, so where the climb in that quote has moved
/// since, the premium moves the other way, by as much of it as the read's own leases carry (the rest is the model's word, `pb` its spread):
/// without it a good corner's shortfall was taken off once by the climb and again by its own old leases.
pub(super) fn subject_y(was: &crate::state::types::SubjectRead, pb: f64, now: f64) -> f64 {
    was.y.0 + (1.0 - was.P.0 / pb) * (was.c.map_or(0.0, |c| c.0) - now)
}

/// subjectRentMult (subjectRent.ts): the building's own rent against the model's for this use,
/// exp of its read premium carried to month `m` (None: as last moved); 1 with no read on this building.
pub fn subject_rent_mult(e: &Econ, rec: &ParcelRecord, k: &str, m: Option<f64>) -> f64 {
    let Some(was) = e.subjRent.as_ref().and_then(|b| b.get(&rec.bbl)).and_then(|b| b.get(k)) else { return 1.0 };
    if !(was.yb.0 == rec.yearBuilt.0 && was.a.0 == round(rec.bldgArea.0)) { return 1.0; }
    let Some(&(_, pb, _r, rho)) = T::SUBJECT_TERMS.iter().find(|t| t.0 == k) else { return 1.0 };
    let dm = m.unwrap_or(was.m.0) - was.m.0;
    let a = super::pows::pow(rho, max(0.0, dm) / 12.0);
    fmath::exp(subject_y(was, pb, climb_ln(e, rec, k)) * a)
}

/// apprRentPsfYr: a standing building's market rent at its own read
pub fn appr_rent_psf_yr(rec: &ParcelRecord, econ: &Econ, condition: &str, use_: &str, cond_idx: Option<f64>) -> f64 {
    use_rent_psf_yr(rec, econ, condition, use_, cond_idx) * subject_rent_mult(econ, rec, use_, econ.m.map(|v| v.0))
}
