//! THE TENANT MARKET'S RULES (tenantMarket.ts): the landlord's book on each
//! kind of space (`askOf`, `reviewAsk`, `noteLetting`, `reservation`,
//! `noteContest`), what a suite is worth to a firm and what moving costs it
//! (`worthOf`, `moveCostPsfYr`, `hourCost`, `placeCost`), the bargain
//! (`bargain`, `dealEff`, `bidCeiling`, `contestPrice`), a lease's shape
//! (`leaseShape`) and the comp a signing leaves (`recordLease`). The month
//! that calls them (streetRolls.ts tickFirms) ports on top of these.

use crate::fmath::{exp, hypot, log};
use super::pows::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::{JsMap, JsNum};
use crate::state::types::*;
use super::tables as T;

fn ord(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }

const SHORTLIST: f64 = 6.0;
const COMPS_M: f64 = 12.0;
const PKG_MAX: f64 = 0.35;
const FACE_SHARE: f64 = 0.5;
const PKG_TAKE: f64 = 0.03;
const RAISE: f64 = 0.06;
const STRESS_MOVE: f64 = 1.5;
const STRESS_RES: f64 = 0.96;
const PKG_STEP: f64 = 0.01;
const CUT_DEEP: f64 = 0.0155;
const LET_MEMORY: f64 = 20.0;
const NEXT_TERM_M: f64 = 84.0;
const HOURS_YR: f64 = 2000.0;
pub const COMP_WINDOW_M: f64 = 6.0;

pub fn taste(k: &str) -> f64 { match k { "office" => 0.19, "retail" => 0.08, _ => 0.07 } }
pub fn keen_pow(k: &str) -> f64 { if k == "office" { 0.0 } else { 3.0 } }
/// What a move costs a firm a foot, at 2025's building prices. Shops: a store is fitted out from its walls in every place it goes to, $155 a foot on
/// average in the US (Cushman & Wakefield, Retail Fit-Out Cost Guide 2025, 15 cities, $117 to $211:
/// https://www.cushmanwakefield.com/en/united-states/insights/retail-fit-out-cost-guide).
fn move_psf(k: &str) -> f64 { match k { "office" => 90.0, "retail" => 155.0, _ => 15.0 } }
/// MONTHS_ON_MARKET (searchMonths)
pub fn search_months(k: &str) -> f64 { match k { "office" => 12.0, "retail" => 10.0, _ => 6.0 } }

/// industries.ts sfMix
pub fn sf_mix(ind: Option<f64>, k: &str) -> f64 {
    let Some(i) = ind else { return 1.0 };
    if !(i >= 0.0) || i >= T::INDUSTRY_SF_MIX.len() as f64 { return 1.0; }
    let i = i as usize;
    if T::INDUSTRY_FLOOR[i] != k { return 1.0; }
    T::INDUSTRY_SF_MIX[i]
}
/// tenantHeads
pub fn tenant_heads(t: &Tenant) -> f64 {
    let k = t.r#use.map_or("office", |u| u.as_str());
    let spj = T::get(T::SF_PER_JOB, k).filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(230.0);
    ord(t.hcRef, t.sf.0) * ord(t.staff, 1.0) / max(0.2, ord(t.staffSign, 1.0)) / (spj * sf_mix(t.ind.map(|v| v.0), k))
}

/// askElasticity
pub fn ask_elasticity(k: &str, post: f64, liking: f64) -> f64 {
    keen_pow(k) + (post / max(1e-9, liking)) * (SHORTLIST / (SHORTLIST + 1.0))
}
/// HOW FAR A FIRM'S LIKING FOR ONE BUILDING OVER ANOTHER CAN CARRY IT, $/sf/yr (the scale its luck is drawn on). An office or
/// shop firm's is a share of what the space is worth to it (`cap`: its rent capacity, worth over market rent). It was a share of
/// the going rent, so every rise in rents raised what firms would pay for the next building, and nothing pulled it back.
pub fn liking(k: &str, mkt: f64, going: f64, cap: f64) -> f64 {
    if k == "office" || own_budgets(k) { taste(k) * mkt * cap } else { taste(k) * going_rent(k, mkt, going) }
}
/// WHAT LIKING THE BUILDING IT CHOSE IS WORTH TO AN OFFICE OR SHOP FIRM, as a share of all its space is worth: the best of a
/// shortlist of draws. Rents at the opening are paid by firms that had already chosen, so the space itself is worth that
/// much less than the rent. Counted on top of a space worth the whole opening rent, it left rents 45% of room to climb.
pub fn chosen_liking(k: &str) -> f64 { if k == "office" || own_budgets(k) { taste(k) * (EULER_GAMMA + chosen_edge(k)) } else { 0.0 } }
/// How far the best of a shortlist of draws stands above one draw: the liking of a firm that had chosen its building
/// before the game began.
pub fn chosen_edge(k: &str) -> f64 { if k == "office" || own_budgets(k) { log(SHORTLIST) } else { 0.0 } }
const EULER_GAMMA: f64 = 0.5772156649015329;
/// Whether a firm of this use has a fixed liking for each building (`luck`)
pub fn own_luck(k: &str) -> bool { k == "office" || own_budgets(k) }
/// A FIRM'S LUCK WITH A BUILDING. An office or shop firm feels the same about a building each month it looks at it: its own draw for
/// that building. Drawn anew at every look, a long search signed on the best of many draws. `draw` for the rest.
pub fn luck(k: &str, fid: Option<f64>, bbl: &str, draw: impl FnOnce() -> f64) -> f64 {
    match fid { Some(f) if own_luck(k) => gumbel(super::demand::hash01(&format!("tk:{f}:{bbl}"))), _ => gumbel(draw()) }
}
/// goingRent
pub fn going_rent(k: &str, mkt: f64, going: f64) -> f64 { if k == "office" { mkt * going } else { mkt } }
/// bestMonthsToLet
pub fn best_months_to_let(eps: f64) -> f64 { NEXT_TERM_M / max(1e-6, eps - 1.0) }
/// postMonthsToLet
pub fn post_months_to_let(k: &str, post: f64, r#ref: f64, liking: f64, months_to_let: f64) -> f64 {
    let r = max(1e-9, r#ref); let p = max(1e-9, post);
    months_to_let * exp(keen_pow(k) * log(p / r) + ((p - r) / max(1e-9, liking)) * (SHORTLIST / (SHORTLIST + 1.0)))
}
/// darkCostStep: `liking` the scale the street's firms choose by, $/sf/yr
pub fn dark_cost_step(k: &str, post: f64, r#ref: f64, liking: f64, months_to_let: f64, dark_m: Option<f64>) -> f64 {
    let eps = ask_elasticity(k, post, liking);
    let own = max(post_months_to_let(k, post, r#ref, liking, months_to_let), dark_m.unwrap_or(0.0));
    log(best_months_to_let(eps) / max(1e-6, own)) / eps
}

fn idx_pair(e: &Econ, k: &str) -> (f64, f64) {
    let face = e.rentIdx.get(k).map_or(0.0, |v| v.0);
    let eff = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map_or(face, |v| v.0);
    (face, eff)
}
/// compsPackage
pub fn comps_package(e: &Econ, k: &str) -> f64 {
    let (face, eff) = idx_pair(e, k);
    if face > 0.0 { max(0.0, min(PKG_MAX, 1.0 - eff / face)) } else { 0.0 }
}
/// compsFace
pub fn comps_face(e: &Econ, mkt: f64, k: &str) -> f64 {
    let (face, eff) = idx_pair(e, k);
    mkt * if eff > 0.0 { face / eff } else { 1.0 }
}
/// askOf: the book on `k`, opened at the comps when there is none
pub fn ask_of<'a>(book: &'a mut JsMap<LandlordAsk>, k: &str, e: &Econ, mkt: f64, m: f64) -> &'a mut LandlordAsk {
    if book.get(k).is_none() { book.set(k, LandlordAsk { a: JsNum(f64::NAN), c: JsNum(comps_package(e, k)), t: JsNum(search_months(k)), m: JsNum(m) }); }
    let l = book.get_mut(k).unwrap();
    if !(l.a.0 > 0.0) || !l.a.0.is_finite() { l.a = JsNum(fixed(max(0.01, comps_face(e, mkt, k)), 2)); l.c = JsNum(comps_package(e, k)); }
    if !l.c.0.is_finite() { l.c = JsNum(comps_package(e, k)); }
    l
}
/// postedEff
pub fn posted_eff(l: &LandlordAsk) -> f64 { l.a.0 * (1.0 - l.c.0) }

/// reviewAsk's options
#[derive(Clone, Copy, Debug)]
pub struct Review { pub m: f64, pub months_to_let: f64, pub dark_m: Option<f64>, pub stressed: bool, pub infl12: f64, pub hold_face: bool, pub going: f64, pub cap: f64 }

/// The landlords who set an asking rent by what a month empty costs them, against what a lower rent gives up
pub fn weighs_dark(k: &str) -> bool { k == "office" }
/// reviewAsk: one month of a landlord's book on one kind of space
///
/// A FULL OFFICE BUILDING ASKS WHAT OTHERS SIGN FOR. With nothing empty there is no empty suite to tell its landlord it asks
/// too much, so the leases signed around it are all it has to go by, and it moves to them at the pace of a year's comps. It
/// never looked: it added inflation, went up 6% whenever a tenant renewed at its price, and met its own tenants at the end
/// of their leases with a number nobody else was paying, 30% over new leases in small towns and in Great City. In life
/// the two are close: renewals a little over new leases in Chicago (Webb & Fisher 1996), 4% to 10% under them in Stockholm
/// (Englund et al. 2004; Gunnelin & Soderberg 2003), as Amedee-Manesme, Des Rosiers & Gregoire (2017) sum them up. What is
/// left over new leases now, 13% to 15%, is mostly the free rent, which a building with nothing to fill does not give. (Shops renew
/// at 6% under new leases and sheds at 17% over. The same change to them took a fifth off shed rents, so they are left.)
pub fn review_ask(l: &mut LandlordAsk, e: &Econ, k: &str, mkt: f64, o: &Review) {
    if !weighs_dark(k) { return review_ask_by_patience(l, e, k, mkt, o); }
    if l.m.0 >= o.m { return; }
    let months = max(1.0, min(12.0, o.m - l.m.0));
    l.m = JsNum(o.m);
    let comps = comps_face(e, mkt, k); let pull = min(1.0, months / COMPS_M);
    if !(l.a.0 > 0.0) || !l.a.0.is_finite() { l.a = JsNum(if comps > 0.0 { comps } else { 1.0 }); }
    let to_comps = if comps > 0.0 { (log(comps) - log(l.a.0)) * pull } else { 0.0 };
    let mut d = (o.infl12 / 12.0) * months;
    let mut step = if mkt > 0.0 { dark_cost_step(k, l.a.0 * (1.0 - l.c.0), going_rent(k, mkt, o.going), liking(k, mkt, o.going, o.cap), o.months_to_let, o.dark_m) * pull } else { 0.0 };
    if step < 0.0 && o.stressed { step *= STRESS_MOVE; }
    if let Some(dark) = o.dark_m {
        if dark > o.months_to_let { d += min(0.0, to_comps); }
        if !o.hold_face { d += FACE_SHARE * step; }
        let keep = (1.0 - l.c.0) * exp((if o.hold_face { 1.0 } else { 1.0 - FACE_SHARE }) * step);
        let mut c = 1.0 - keep;
        if c > PKG_MAX { if !o.hold_face { d += log(keep / (1.0 - PKG_MAX)); } c = PKG_MAX; }
        else if c < 0.0 { if !o.hold_face { d += log(keep); } c = 0.0; }
        l.c = JsNum(c);
    } else {
        d += to_comps;
        l.c = JsNum(l.c.0 * (1.0 - pull));
    }
    l.c = JsNum(max(0.0, min(PKG_MAX, l.c.0)));
    l.a = JsNum(fixed(l.a.0 * exp(max(-0.2, min(0.2, d))), 2));
}

/// reviewAskByPatience: shops and sheds
fn review_ask_by_patience(l: &mut LandlordAsk, e: &Econ, k: &str, mkt: f64, o: &Review) {
    if l.m.0 >= o.m { return; }
    let months = max(1.0, min(12.0, o.m - l.m.0));
    l.m = JsNum(o.m);
    let comps = comps_face(e, mkt, k); let pull = min(1.0, months / COMPS_M);
    if !(l.a.0 > 0.0) || !l.a.0.is_finite() { l.a = JsNum(if comps > 0.0 { comps } else { 1.0 }); }
    if !(l.t.0 > 0.0) { l.t = JsNum(search_months(k)); }
    let to_comps = if comps > 0.0 { (log(comps) - log(l.a.0)) * pull } else { 0.0 };
    let drift = (o.infl12 / 12.0) * months;
    let pkg = comps_package(e, k);
    let mut d = 0.0;
    match o.dark_m {
        Some(dark) if dark <= l.t.0 => {
            d += drift;
            l.c = JsNum(l.c.0 + (pkg - l.c.0) * pull);
        }
        Some(dark) => {
            if l.c.0 < pkg { l.c = JsNum(pkg); }
            d += min(0.0, to_comps);
            let push = min(3.0, (dark - l.t.0) / max(1.0, l.t.0)) * (if o.stressed { STRESS_MOVE } else { 1.0 }) * months;
            if l.c.0 < PKG_MAX {
                let cut = PKG_STEP * push;
                l.c = JsNum(min(PKG_MAX, l.c.0 + (if o.hold_face { 1.0 } else { 1.0 - FACE_SHARE }) * cut));
                if !o.hold_face { d -= FACE_SHARE * cut; }
            } else if !o.hold_face { d -= CUT_DEEP * push / 3.0; }
        }
        None => {
            d += drift;
            l.c = JsNum(l.c.0 + (pkg - l.c.0) * pull);
        }
    }
    l.c = JsNum(max(0.0, min(PKG_MAX, l.c.0)));
    l.a = JsNum(fixed(l.a.0 * exp(max(-0.2, min(0.2, d))), 2));
}

/// noteLetting: the landlord learns from a letting. Only from a new one: a tenant that renews pays not to move, which says
/// nothing of what the next would pay.
pub fn note_letting(l: &mut LandlordAsk, k: &str, tom: f64, share: f64, hold_face: bool) {
    if weighs_dark(k) {
        if tom == 0.0 && share >= 1.0 && !hold_face {
            if l.c.0 > 0.0 { l.c = JsNum(max(0.0, l.c.0 - PKG_TAKE)); }
            else { l.a = JsNum(fixed(l.a.0 * exp(RAISE), 2)); }
        }
        return;
    }
    let yard = max(l.t.0, search_months(k));
    if tom < yard && share > 0.0 {
        let f = (1.0 - tom / yard) * min(1.0, share);
        if l.c.0 > 0.0 { l.c = JsNum(max(0.0, l.c.0 - PKG_TAKE * f)); }
        else if !hold_face { l.a = JsNum(fixed(l.a.0 * exp(RAISE * f), 2)); }
    }
    l.t = JsNum(l.t.0 + (max(0.5, tom) - l.t.0) / LET_MEMORY);
}

/// reservation: what the landlord will go to
#[allow(clippy::too_many_arguments)]
pub fn reservation(l: &LandlordAsk, k: &str, post: f64, term_m: f64, sitting: bool, stressed: bool, months_to_let: f64, e: &Econ) -> f64 {
    let mr = if sitting { T::get(T::MAKE_READY_M, k).unwrap_or(f64::NAN) } else { 0.0 };
    let w = max(0.0, (if weighs_dark(k) { months_to_let } else { l.t.0 }) + mr);
    let n = max(1.0, term_m);
    let cap = e.capRate.get(k).map_or(6.0, |v| v.0) / 100.0;
    let d = pow(1.0 + max(1e-4, cap), -1.0 / 12.0);
    let share = pow(d, w) * (1.0 - pow(d, n)) / (1.0 - pow(d, n + w));
    post * share * if stressed { STRESS_RES } else { 1.0 }
}

/// posOf: a point in metres
pub fn pos_of(rec: &ParcelRecord) -> Option<[f64; 2]> {
    let c = &rec.centroid;
    let k = 111_320.0;
    Some([c.0.0 * k * crate::fmath::cos((c.1.0 * std::f64::consts::PI) / 180.0), c.1.0 * k])
}

/// hourCost: a firm's cost of an hour of its people's time
pub fn hour_cost(t: &Tenant) -> f64 {
    let heads = max(0.5, tenant_heads(t));
    if let Some(p) = t.fin.as_ref().and_then(|f| f.pay) { return p.0 / heads / HOURS_YR; }
    let rev = t.fin.as_ref().map_or(0.0, |f| f.revRef.map_or(f.rev0.0, |v| v.0));
    let w = T::get(T::FIRM_PROFILE, t.sector.as_str()).and_then(|p| T::get(p, "wage")).unwrap_or(0.35);
    if rev > 0.0 { rev * w / heads / HOURS_YR } else { 0.0 }
}
/// placeCost: (cost, dLink, dWork)
pub fn place_cost(pts: Option<&[f64]>, p: Option<[f64; 2]>, hour: f64) -> (f64, f64, f64) {
    let (Some(pts), Some(p)) = (pts, p) else { return (0.0, f64::NAN, f64::NAN) };
    if !(hour > 0.0) { return (0.0, f64::NAN, f64::NAN); }
    let (mut cost, mut dl, mut wl, mut dw, mut ww) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let mut i = 0;
    while i < pts.len() {
        let d = hypot(&[pts[i] - p[0], pts[i + 1] - p[1]]);
        cost += d * pts[i + 2] * hour;
        if pts[i + 3] == 1.0 { dw += d * pts[i + 2]; ww += pts[i + 2]; } else { dl += d * pts[i + 2]; wl += pts[i + 2]; }
        i += 4;
    }
    (cost, if wl > 0.0 { dl / wl } else { f64::NAN }, if ww > 0.0 { dw / ww } else { f64::NAN })
}

/// gumbel
pub fn gumbel(u: f64) -> f64 { -log(-log(min(1.0 - 1e-12, max(1e-12, u)))) }

/// bands.ts tenantQualityTerms: (rent, term, ti, credit)
pub fn tenant_quality_terms(q: f64, score: f64) -> (f64, f64, f64, f64) {
    let x = q / 100.0;
    let gap = score - q;
    (if gap > 0.0 { 1.0 - 0.1 * min(1.0, gap / 30.0) } else { 1.0 + 0.03 * min(1.0, -gap / 30.0) },
     0.75 + 0.45 * x, 0.75 + 0.5 * x,
     if gap < -15.0 { 1.0 } else if gap > 15.0 { -1.0 } else { 0.0 })
}
/// footFactor
pub fn foot_factor(k: &str, foot_rel: Option<f64>) -> f64 {
    match foot_rel { Some(f) if k == "retail" && f > 0.0 => pow(max(0.25, min(4.0, f)), 0.5), _ => 1.0 }
}
/// worthOf
#[allow(clippy::too_many_arguments)]
pub fn worth_of(t: &Tenant, k: &str, mkt: f64, sc: f64, take: f64, dist_cost_yr: f64, foot_rel: Option<f64>, capacity: f64) -> f64 {
    let fit = tenant_quality_terms(ord(t.quality, sc), sc).0;
    mkt * capacity * (1.0 - chosen_liking(k)) * fit * foot_factor(k, foot_rel) - dist_cost_yr / max(1.0, take)
}
/// THE USES WHOSE FIRMS EACH HAVE THEIR OWN RENT BUDGET (`Tenant.rentBud`): shops. A firm on the other uses still judges a place by the
/// market rent of the building it stands in.
pub fn own_budgets(k: &str) -> bool { k == "retail" }
/// WHAT EACH OFFICE TRADE SPENDS A FOOT A YEAR on its buildings, $: what it pays in rent for land and buildings over its pay (Census Bureau, Service
/// Annual Survey 2022, table 5, https://www2.census.gov/programs-surveys/sas/tables/time-series/sas-latest/Table5.xlsx: payroll and fringe,
/// the parts of each trade with every number published), times the pay of the people on a foot (BEA 2023 pay a head over
/// `INDUSTRY_SF_PER_WORKER`). Strong for law, funds, insurance and banks; weak for telecom, film and data, whose rent has more than desks in it.
const OFFICE_SPEND: [(&str, f64); 11] = [("securities", 67.0), ("legal", 65.0), ("publishing", 48.0), ("telecom", 40.0), ("film", 33.5), ("data", 32.6),
    ("professional", 32.4), ("realestate", 31.0), ("banks", 27.0), ("compdesign", 26.0), ("insurance", 24.0)];
/// OFFICE_SPEND by industry number, None for a trade that rents no office
pub fn office_spend(ind: usize) -> Option<f64> {
    static BY: std::sync::OnceLock<Vec<Option<f64>>> = std::sync::OnceLock::new();
    BY.get_or_init(|| T::INDUSTRY_IDS.iter().map(|id| OFFICE_SPEND.iter().find(|x| x.0 == *id).map(|x| x.1)).collect()).get(ind).copied().flatten()
}
/// WHAT A FOOT OF A PLACE IS WORTH TO A FIRM, over a foot at the going rent. `budget`: the rent a foot it would usually pay, on the same
/// scale, its own for life; `place`: what the firms of the use make of the place. A better place sells more, but less and less so for each
/// step up (the log), so the place that leaves a firm the most is the one whose rent is its budget. There it can pay its budget and no more: a
/// firm that earns more than its trade can earn it in the next town at the usual rent, so that is not the landlord's to take. Each firm has
/// its own part of town, and none wants the best corner at any price.
pub fn budget_worth(budget: f64, place: f64) -> f64 { budget * (1.0 + log(max(1e-6, place) / max(1e-6, budget))) }
/// WHERE EACH TRADE STANDS IN WHAT ITS FIRMS SPEND A FOOT ON RENT: for an office trade OFFICE_SPEND; for the rest the industry tables' rent out
/// of sales, sales a worker and feet a worker (BEA and the feet a worker the town's jobs are housed at). As a point on a bell curve of all the feet the use's firms hold (`feet`).
/// One firm of a trade is spread around its trade's point by `FIRM_SPREAD`. Returns each industry's point, and what one unit of a firm's own
/// draw moves it.
pub fn trade_spend(k: &str, feet: &[f64]) -> (Vec<f64>, f64) {
    let l: Vec<f64> = (0..feet.len()).map(|i| if k == "office" { office_spend(i).map_or(f64::NAN, |x| log(x)) } else { log(T::INDUSTRY_RENT[i] * T::INDUSTRY_OUT_PER_WORKER_K[i] * 1000.0 / T::INDUSTRY_SF_PER_WORKER[i]) }).collect();
    let (mut a, mut b, mut c) = (0.0, 0.0, 0.0);
    for (x, w) in l.iter().zip(feet) { if x.is_finite() && *w > 0.0 { a += w; b += w * x; c += w * x * x; } }
    if !(a > 0.0) { return (vec![0.0; feet.len()], 1.0); }
    let (mu, var) = (b / a, max(0.0, c / a - (b / a) * (b / a)));
    let sd = (var + FIRM_SPREAD * FIRM_SPREAD).sqrt();
    (l.iter().map(|x| if x.is_finite() { (x - mu) / sd } else { 0.0 }).collect(), FIRM_SPREAD / sd)
}
/// How far shops of one trade stand apart in sales an hour worked, in logs: the standard deviation between stores in the average US retail
/// trade (Census Bureau and BLS, Dispersion Statistics on Productivity, 1997 to 2017, https://www.census.gov/disp). At the same share of
/// sales on rent and the same feet a worker, what they can spend a foot on rent stands as far apart. Offices use it too, and there it is weak:
/// no such figure was found for them.
const FIRM_SPREAD: f64 = 0.725;
/// What a move and its fit-out cost a foot at today's building prices, whoever pays
pub fn move_bill_psf(e: &Econ, k: &str) -> f64 { move_psf(k) * e.costIdx.0 }
/// A dollar today as a level sum a year over `yrs`, at `r` a year
pub fn level(r: f64, yrs: f64) -> f64 { if r > 1e-6 { r / (1.0 - pow(1.0 + r, -yrs)) } else { 1.0 / yrs } }
/// What money costs a landlord on this kind of space, a year: the yield it holds the building at
pub fn landlord_rate(e: &Econ, k: &str) -> f64 { max(0.0, e.capRate.get(k).map_or(6.0, |v| v.0) / 100.0) }
/// WHAT OF AN OFFICE MOVE IS THE REMOVAL, a foot at 2025's prices: movers, cabling and setting up again, $12 to $18 for an ordinary move across town
/// (HubbleHQ, 2026, https://hubblehq.com/blog/office-moving-costs-nyc-2026; weak, a broker's guide). The rest of `move_psf` fits out the new floor.
const REMOVAL_PSF: f64 = 15.0;
/// HOW LONG A FIT-OUT LASTS, years: an office's 3 to 10 before it is replaced (Treloar 1994, Roussac 2008, Forsythe and Wilkinson 2014, in
/// https://discovery.ucl.ac.uk/10055037/1/RIDS9-0070.pdf). The longest of them, the one that holds a firm where it is the most. A shop's too: stores
/// are remodelled every 7 to 10 years on average (Dagger & Danaher, Monash University 2014,
/// https://www.monash.edu/business/news/2015/store-remodelling-benefits-bottom-line).
const FIT_LIFE_YRS: f64 = 10.0;
/// WHAT OF ITS TRADE A SHOP LOSES BY MOVING: a new store sells 70% to 75% of what a mature one does in its first year (Ross Stores, first quarter
/// 2026 call, https://www.fool.com/earnings/call-transcripts/2026/05/21/ross-stores-rost-q1-2026-earnings-transcript/). Weak: that is a store where
/// nobody knew the chain, and one that moves across town keeps more of its customers; no figure for those was found, so this is the most it loses [S~].
const TRADE_LEFT: f64 = 1.0 - 0.725;
/// moveCostPsfYr: what a move costs a firm over staying where it is, $/sf/yr. AN OFFICE'S FIT-OUT WEARS OUT WHETHER IT STAYS OR GOES. One that
/// goes throws away what was left of the old one and has the new one for its whole life, past its first lease; one that stays pays for a new one
/// when the old is done. So the fit-out costs a mover the years it buys early, and the removal, which it loses, is spread over the lease. (All of it on
/// the first lease alone, and nothing on staying, came to $26 a foot a year on leases of four years: 1 foot in 100 at an office lease's end went to a
/// better building in town, and 16 left it.)
/// A SHOP'S WEARS OUT THE SAME WAY, and a shop also leaves trade behind (`TRADE_LEFT`), spread over the lease. (Its whole new store on a lease of four
/// years came to $20 to $34 a foot a year where the market was $8 to $25, with the old store 18 years old: no shop could afford to move, and a
/// sitting one would pay twice the market.)
pub fn move_cost_psf_yr(e: &Econ, k: &str, term_m: f64, firm: Option<&Tenant>, feet: f64) -> f64 {
    let (foot, lost) = move_cost_yr(e, k, term_m, firm);
    foot + lost / max(1.0, feet)
}
/// The same as what it costs on every foot it goes to, and the trade a shop loses by going, $ a year whatever the feet
pub fn move_cost_yr(e: &Econ, k: &str, term_m: f64, firm: Option<&Tenant>) -> (f64, f64) {
    let yrs = max(1.0, term_m / 12.0);
    let cost = move_psf(k) * e.costIdx.0;
    if k == "industrial" { return (cost / yrs, 0.0); }
    let r = max(0.0, firm.and_then(|f| f.fin.as_ref()).map_or(e.indexRate.0 / 100.0, |f| f.fixed.0));
    // (before the first day a shop's whole bill stands, as it did: streetmonth.rs `leaves_for`)
    if k != "office" && super::streetmonth::opening() { return (cost * level(r, yrs), 0.0); }
    let age = firm.zip(e.m).map_or(0.0, |(f, m)| max(0.0, m.0 - ord(f.fitM, f.startM.0)) / 12.0 % FIT_LIFE_YRS);
    let fit = |cost: f64| cost * level(r, FIT_LIFE_YRS) * (1.0 - pow(1.0 + r, age - FIT_LIFE_YRS));
    if k == "office" { let removal = REMOVAL_PSF * e.costIdx.0; return (removal * level(r, yrs) + fit(cost - removal), 0.0); }
    // what the sales it misses in its first year would have left for rent and profit, once the goods and the people who sell them are paid: a
    // shop's staff goes with its sales here (`tenant::trade_year`)
    let left = firm.map(|f| super::tenant::left_for_rent(e, f)).filter(|x| x.is_finite()).unwrap_or(0.0);
    (fit(cost), TRADE_LEFT * left * level(r, yrs))
}

/// One side of a deal: the landlord's post and reservation, and the firm's surplus at the post
#[derive(Clone, Copy, Debug)]
pub struct DealSide { pub post: f64, pub joint: f64, pub res: f64 }
/// firmWalkAway
pub fn firm_walk_away(best: &DealSide, second: Option<&DealSide>) -> f64 {
    match second { Some(s) => best.post + (best.joint - s.joint) - (s.post - s.res), None => best.post + best.joint }
}
/// bargain
pub fn bargain(best: &DealSide, second: Option<&DealSide>) -> f64 {
    if second.is_none() { return best.post; }
    let r_max = firm_walk_away(best, second);
    max(best.res, min(best.post, (best.res + r_max) / 2.0))
}
/// `bargain` for a firm that stays, which pays no more than `most` whatever else it was shown
pub fn stay_bargain(stay: &DealSide, second: Option<&DealSide>, most: f64) -> f64 {
    // (a landlord whose own least is over that asks far more than the market, and takes what there is)
    let agreed = second.map_or(stay.post, |x| min(stay.post, (stay.res + min(most, firm_walk_away(stay, Some(x)))) / 2.0));
    min(most, max(stay.res, agreed))
}
/// dealEff
pub fn deal_eff(best: &DealSide, second: Option<&DealSide>) -> f64 { max(best.res, min(bargain(best, second), best.post + best.joint)) }
/// bidCeiling
pub fn bid_ceiling(best: &DealSide, alt: Option<&DealSide>, offer: f64) -> f64 { max(offer, best.post + best.joint - max(0.0, alt.map_or(0.0, |a| a.joint))) }
/// contestPrice
pub fn contest_price(offer: f64, ceiling: f64, turned_down: f64) -> f64 { min(ceiling, max(offer, turned_down)) }
/// WHAT A FIRM CAN ALWAYS DO INSTEAD OF RENEWING: go to space like its own at the going rent, in the next town if there is none in this one, and
/// bear the move. (A firm that earns more than its trade does earns it there too: `budget_worth`.) So no sitting tenant pays more than this, on
/// the street or in the player's buildings, however little stands empty here: without it, a shop shown nothing else would pay all its sales leave.
pub fn stay_most(e: &Econ, k: &str, mkt: f64, term_m: f64, firm: &Tenant) -> f64 {
    if super::streetmonth::opening() { f64::INFINITY } else { mkt + move_cost_psf_yr(e, k, term_m, Some(firm), firm.sf.0) }
}
/// noteContest
pub fn note_contest(l: &mut LandlordAsk, cleared: f64, hold_face: bool) {
    if !(cleared > 0.0) || !(l.a.0 > 0.0) || cleared <= l.a.0 * (1.0 - l.c.0) { return; }
    let c = 1.0 - cleared / l.a.0;
    if c >= 0.0 { l.c = JsNum(min(l.c.0, c)); return; }
    l.c = JsNum(0.0);
    if !hold_face { l.a = JsNum(fixed(cleared, 2)); }
}

/// freeCeilM
pub fn free_ceil_m(term_m: f64, k: &str) -> f64 {
    let per = match k { "office" => 1.6, "industrial" | "retail" => 1.0, _ => return f64::INFINITY };
    ((term_m / 12.0) * per + 1e-9).floor()
}
/// paidShare
pub fn paid_share(term_m: f64, free_m: f64) -> f64 { let t = max(1.0, term_m); t / (t + max(0.0, free_m)) }
/// leaseShape: (face, freeM)
pub fn lease_shape(face0: f64, eff: f64, ti_per_yr: f64, term_m: f64, k: &str, free_share: f64) -> (f64, f64) {
    let need = eff + max(0.0, ti_per_yr);
    if !(face0 > 0.0) || need >= face0 || !(term_m > 0.0) { return (face0, 0.0); }
    let ceil_m = (free_ceil_m(term_m, k) * max(0.0, min(1.0, free_share)) + 1e-9).floor();
    let free_m = if need > 0.0 { max(0.0, round(term_m * (face0 / need - 1.0))) } else { f64::INFINITY };
    if free_m <= ceil_m { return (face0, free_m); }
    (need / paid_share(term_m, ceil_m), ceil_m)
}

/// recordLease: a commercial lease signed, as a comp
#[allow(clippy::too_many_arguments)]
pub fn record_lease(e: &mut Econ, k: &str, m: f64, face: f64, eff: f64, mkt: f64, sf: f64, band: f64, band_rent: f64, renewal: bool, loc_band: Option<f64>, place: Option<f64>) {
    if k == "multifamily" || !(mkt > 0.0) || !(sf > 0.0) || !(face > 0.0) || !(eff > 0.0) { return; }
    let idx = e.effRentIdx.as_ref().and_then(|x| x.get(k)).map(|v| v.0).or_else(|| e.rentIdx.get(k).map(|v| v.0)).unwrap_or(0.0);
    if !(idx > 0.0) { return; }
    let comps = e.comps.get_or_insert_with(JsMap::new);
    if comps.get(k).is_none() { comps.set(k, Vec::new()); }
    let list = comps.get_mut(k).unwrap();
    let fx = face / mkt * idx; let ex = eff / mkt * idx;
    list.push(Comp { m: JsNum(m), f: JsNum(fixed(fx, 4)), e: JsNum(fixed(ex, 4)), b: JsNum(band), nb: JsNum(fixed(ex * max(0.05, band_rent), 4)), sf: JsNum(round(sf)),
        r: if renewal { Some(JsNum(1.0)) } else { None }, lb: loc_band.map(JsNum), g: place.map(|g| JsNum(fixed(g, 4))) });
    let mut drop = 0;
    while drop < list.len() && list[drop].m.0 < m - COMP_WINDOW_M { drop += 1; }
    list.drain(..drop);
    if list.len() > 600 { let n = list.len() - 600; list.drain(..n); }
}
