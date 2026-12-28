//! A FULL RENOVATION: the empty building taken back to its bones, and its roof, facade, systems and interiors put in new.
//! What it costs, how long it takes and what it leaves, in one place for whoever does it.
//!
//! It is priced as the parts it replaces: each part's share of what the building costs to build (T::GRADE_SHARE, 63% in
//! all), at a modern grade. That comes to 73% of building it again in ordinary quality. Real jobs: 73% in Connecticut
//! ($109 a foot against $150, https://www.chfa.org/assets/1/6/2016_ConstnGuidelines-ConstnCost.pdf); 55% for banks to 81%
//! for flats over 2,000 British contracts (https://www.emeraldinsight.com/insight/content/doi/10.1108/ss.2000.11018dae.002).
//!
//! Its months are the same share of the months to build it: 8 for a small office, 16 at 20 floors. Contractors say 4 to 8
//! for a middling office and 8 to 14 or more for a big one
//! (https://www.blockrenovation.com/guides/interior-renovations-process-timelines-commercial).
//!
//! It takes as much off the building's age as it replaces of the building. An assessor's effective age is the ages of its
//! shares, averaged (https://propertytax.dor.wa.gov/sites/default/files/2023-07/EffectiveAgewithAddition.pdf). The bones
//! keep the year they were put up and the grade they were built to: floor heights and columns are not for sale.
use crate::jsnum::{fixed, max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{appraise, dealview, holding::{self, HoldView}, lots, parts, rent, value};
use super::tables as T;

/// The grade the new parts are put in at: "Premium", a modern building's (BUILD_TIERS). A better part keeps its own.
const MODERN: f64 = 0.75;
fn share(k: &str) -> f64 { T::get(T::GRADE_SHARE, k).unwrap() }
/// The part of a building it replaces: all but the bones.
fn replaced() -> f64 { 1.0 - share("bones") }
fn grade_after(rec: &ParcelRecord, i: usize) -> f64 { max(MODERN, parts::part_spec(rec, i)) }
fn standing(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }

/// What the work costs today.
pub fn cost(rec: &ParcelRecord, e: &Econ) -> f64 {
    if !standing(rec) { return 0.0; }
    let new: f64 = (0..4).map(|i| share(parts::PART_IDS[i]) * dealview::spec_cost_mult(grade_after(rec, i))).sum();
    round(value::replacement_cost(rec, e) * new)
}
/// The months it stands empty.
pub fn months(rec: &ParcelRecord) -> f64 {
    let u = super::appr::BUILT_CLASSES.iter().position(|c| *c == rec.class.as_str()).unwrap_or(0);
    round(replaced() * crate::land::value::build_months(u, max(1.0, rec.floors.0)))
}
/// The year the building passes for once done in `month`.
fn passes_for(rec: &ParcelRecord, month: f64) -> f64 {
    let now = T::START_YEAR + (month / 12.0).floor();
    let built = if rec.yearBuilt.0 > 0.0 { rec.yearBuilt.0 } else { now };
    fixed(share("bones") * built + replaced() * now, 1)
}
/// The building once the work is done in `month`, and its condition.
pub fn after(rec: &ParcelRecord, month: f64) -> (ParcelRecord, f64) {
    let mut r = rec.clone();
    let bones = rec.grades.as_ref().map_or_else(|| rec.buildSpec.map_or(0.5, |v| v.0), |g| g.bones.0);
    let g = |i| JsNum(fixed(grade_after(rec, i), 4));
    let grades = BuildGrades { bones: JsNum(bones), roof: g(0), facade: g(1), mech: g(2), lobby: g(3) };
    r.buildSpec = Some(JsNum(lots::spec_of_grades(&grades)));
    r.grades = Some(grades);
    r.effYear = Some(JsNum(passes_for(rec, month)));
    let q = parts::parts_mean(&std::array::from_fn(|i| parts::part_new(&r, month, i)));
    (r, q)
}
/// The town's record of the work done on `bbl` in `month`.
pub fn write(s: &mut GameState, bbl: &str, r: &ParcelRecord) {
    s.gradesOf.get_or_insert_with(JsMap::new).set(bbl, r.grades.clone().unwrap());
    s.renewedOf.get_or_insert_with(JsMap::new).set(bbl, r.effYear.unwrap());
}

/// What a job on a building comes to, said before it starts: the bill, the rent once every lease has come round to it, and
/// what is left when the bill is paid. `now` is its appraisal left as it stands. The building's own appraisal is higher where
/// works would pay: it counts them done and their bill paid (appraise::holding_value_parts), so a job adds to that no more
/// than it costs.
#[derive(Clone, Copy, Debug)]
pub struct Sum { pub cost: f64, pub months: f64, pub rent_now: f64, pub rent: f64, pub now: f64, pub left: f64 }

/// The market's rent on all its space, a year, at the share such a building stays let.
fn rent_yr(rec: &ParcelRecord, e: &Econ, q: f64) -> f64 {
    lots::uses_ref(rec).into_iter().map(|u| lots::use_rentable_sf(rec, u) * rent::use_occupancy(rec, e, u, true) * rent::appr_rent_psf_yr(rec, e, holding::cond_grade(q), u, Some(q))).sum()
}
/// The sum of a job that leaves the building as (`rec1`, `h1`): its appraisal then, `months` on, less the bill and its
/// appraisal left as it stands (`dark`: what it costs to run empty, where the job empties it). The building left alone
/// earns its yield while it waits, so the finished one is worth that much less for coming later.
#[allow(clippy::too_many_arguments)]
fn sum_of(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, h: &HoldView, rec1: &ParcelRecord, h1: &HoldView, months: f64, bill: f64, dark: Option<f64>) -> Sum {
    let (e, month) = (&s.econ, s.month.0);
    let q = |h: &HoldView| h.cond_idx.unwrap_or_else(|| rent::initial_cond_idx(rec, month, Some(h.condition)));
    // (as the building's own appraisal is struck: credit.rs live_holding_value)
    let read = |rec: &ParcelRecord, h: &HoldView| { let v = appraise::value_left(lp, rec, e, h, Some(month)); (v.value * super::mark::market_adj(s, rec), v.cap) };
    let ((now, _), (done, cap)) = (read(rec, h), read(rec1, h1));
    let wait = super::pows::pow(1.0 + cap, months / 12.0);
    let left = match dark { Some(d) => done / wait - now - d, None => (done - now) / wait } - bill;
    Sum { cost: bill, months, rent_now: round(rent_yr(rec, e, q(h))), rent: round(rent_yr(rec1, e, q(h1))), now: round(now), left: round(left) }
}
/// A full renovation of a building somebody holds, its tenants bought out in the bill.
pub fn full(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, h: &HoldView) -> Sum {
    let (e, month, m) = (&s.econ, s.month.0, months(rec));
    let bill = cost(rec, e) + round(holding::vacant_possession_cost(rec, e, h, month));
    let (rec1, q) = after(rec, month);
    let mut h1 = h.clone();
    h1.tenants = &[];
    if h.occ.is_some() || rec.class == AssetClass::Multifamily { h1.occ = Some(0.0); }
    (h1.condition, h1.cond_idx, h1.parts, h1.program, h1.vac) = (holding::cond_grade(q), Some(q), None, None, None);
    // (standing dark it still costs its taxes and its insurance)
    let dark = holding::holding_noi_yr(rec, e, &HoldView { renovating_until: Some(month + m), ..h.clone() }, month);
    sum_of(s, lp, rec, h, &rec1, &h1, m, bill, Some(-dark * m / 12.0))
}
/// One part replaced, its tenants staying: the building left as `rec1` with its parts at `then`.
#[allow(clippy::too_many_arguments)]
pub fn job(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, h: &HoldView, rec1: &ParcelRecord, then: parts::Parts, systems: bool, months: f64, bill: f64) -> Sum {
    let q = parts::parts_mean(&then);
    let h1 = HoldView { condition: holding::cond_grade(q), cond_idx: Some(q), parts: Some(then), systems_done: systems || h.systems_done, ..h.clone() };
    sum_of(s, lp, rec, h, rec1, &h1, months, bill, None)
}

/// What replacing a part like for like leaves over its bill, on a building held (`job`).
pub fn part_left(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, h: &Holding, part: usize, bill: f64) -> f64 {
    let (month, ps) = (s.month.0, parts::parts_now(rec, h, s.month.0));
    let mut then = ps;
    then[part] = max(ps[part], parts::part_new(rec, month, part));
    let months = super::tables::PROGRAMS.iter().find(|x| x.0 == PROGRAM_OF[part]).map_or(0.0, |x| x.2);
    job(s, lp, rec, &HoldView { parts: Some(ps), ..HoldView::of(h) }, rec, then, part == 2, months, bill).left
}
const PROGRAM_OF: [&str; 4] = ["roof", "facade", "systems", "lobby"];
/// The building's appraisal today against part replacement: what the finished job adds to it, before its bill, and the
/// parts the appraisal already counts as replaced because they pay, with their bill and what they add over it.
pub struct Marked { pub adds: f64, pub done: u8, pub cost: f64, pub gain: f64 }
pub fn marked(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, h: &HoldView, rec1: &ParcelRecord, then: parts::Parts, systems: bool) -> Marked {
    let (e, month, q) = (&s.econ, s.month.0, parts::parts_mean(&then));
    let h1 = HoldView { condition: holding::cond_grade(q), cond_idx: Some(q), parts: Some(then), systems_done: systems || h.systems_done, ..h.clone() };
    let now = appraise::holding_value_parts(lp, rec, e, h, Some(month));
    let adds = appraise::holding_value(lp, rec1, e, &h1, Some(month)) - now.value;
    let (done, cost, gain) = counted(s, lp, rec, h, &now);
    Marked { adds: round(adds * super::mark::market_adj(s, rec)), done, cost, gain }
}
/// The parts the appraisal `now` counts as replaced, their bill, and what they add over it (as `sum_of` reckons it: the
/// town's sales move what a building is worth, not what a job costs). None where that is a loss.
pub fn counted(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, h: &HoldView, now: &appraise::ValueParts) -> (u8, f64, f64) {
    if now.done == 0 { return (0, 0.0, 0.0); }
    let cost = now.works + now.catchUp;
    let gain = (now.value + cost - appraise::value_left(lp, rec, &s.econ, h, Some(s.month.0)).value) * super::mark::market_adj(s, rec) - cost;
    if gain > 0.0 { (now.done, round(cost), round(gain)) } else { (0, 0.0, 0.0) }
}
