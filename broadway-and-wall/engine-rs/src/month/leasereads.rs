//! WHAT THE STREET'S MONTH READS OF A BUILDING AND A FIRM (leasing.ts,
//! absorption.ts, tenantBooks.ts, market.ts): a building's expense load, the
//! space a holding has empty and ready, how far word of it has spread
//! (`reachOf`), the term a firm chooses and the deposit it puts up, what its
//! trade can pay for space (`rentCapacity`) and what a start would clear
//! (`entrantMargin`), its grade, and the player's posted ask. Reads only,
//! except `rentCapacity`, which opens the anchor's entries on first read as
//! the TypeScript does.

use crate::fmath::{exp, log};
use super::pows::pow;
use crate::jsnum::{max, min, round};
use crate::state::{JsMap, JsNum};
use crate::state::types::*;
use super::{flats, holding, lots, rent, tenant, value};
use super::tables as T;

/// leasing.ts expenseLoadPsf
pub fn expense_load_psf(lp: &value::LandPx, rec: &ParcelRecord, e: &Econ, cond: &str, use_: &str, assessed: Option<f64>) -> f64 {
    let op = value::opex_psf(use_, e) * value::loc_opex_mult(rec, e, use_);
    let a = assessed.unwrap_or_else(|| assessed_at(lp, rec, e, cond));
    op + a * value::tax_rate(e) / max(1.0, lots::rentable_sf(rec))
}
/// What a building nobody has given an assessment for is taxed on: the assessor's roll, or its value to the street.
pub fn assessed_at(lp: &value::LandPx, rec: &ParcelRecord, e: &Econ, cond: &str) -> f64 {
    e.assessRoll.as_ref().and_then(|r| r.get(&rec.bbl)).map(|v| v.0).unwrap_or_else(|| value::freehold_value(lp, rec, e, cond, None))
}
/// mix.ts dominantUse
pub fn dominant_use(rec: &ParcelRecord) -> String { lots::uses(rec).into_iter().next().unwrap_or_else(|| "office".into()) }
/// leasing.ts commercialSf
pub fn commercial_sf(rec: &ParcelRecord) -> f64 { lots::rentable_sf(rec) * lots::commercial_share(rec) }
/// leasing.ts vacantSf
pub fn vacant_sf(rec: &ParcelRecord, h: &Holding) -> f64 { max(0.0, commercial_sf(rec) - h.tenants.iter().fold(0.0, |a, t| a + t.sf.0)) }
/// leasing.ts notReadySf
pub fn not_ready_sf(h: &Holding, month: f64, use_: Option<&str>) -> f64 {
    h.makeReady.as_ref().map_or(0.0, |v| v.iter().fold(0.0, |a, m| a + if m.readyM.0 > month && (use_.is_none() || m.r#use.map(|u| u.as_str()) == use_) { m.sf.0 } else { 0.0 }))
}
/// leasing.ts useVacantSf
pub fn use_vacant_sf(rec: &ParcelRecord, h: &Holding, use_: &str, month: Option<f64>) -> f64 {
    let dom = dominant_use(rec);
    let taken = h.tenants.iter().filter(|t| t.r#use.map_or(dom.as_str(), |u| u.as_str()) == use_).fold(0.0, |a, t| a + t.sf.0);
    let turning = month.map_or(0.0, |m| not_ready_sf(h, m, Some(use_)));
    max(0.0, lots::use_rentable_sf(rec, use_) - taken - turning)
}
/// leasing.ts renewalRefreshShare
pub fn renewal_refresh_share(fit_age_yrs: f64) -> f64 { max(0.0, min(1.0, min(0.5, 0.15 + 0.035 * max(0.0, fit_age_yrs)))) }
/// leasing.ts marketedAgeM
pub fn marketed_age_m(h: &Holding, k: &str, m: f64) -> f64 { h.mktSince.as_ref().and_then(|x| x.get(k)).map_or(0.0, |at| max(0.0, m - at.m.0)) }
const LISTED_REACH: f64 = 0.95;
const DESK_REACH_MO: f64 = 0.51;
/// leasing.ts reachOf
pub fn reach_of(age_m: f64, exclusive: bool) -> f64 {
    if exclusive { return LISTED_REACH; }
    LISTED_REACH * (1.0 - pow(1.0 - DESK_REACH_MO, max(0.0, age_m) + 1.0))
}
/// leasing.ts termBandM: (lo, hi)
pub fn term_band_m(credit: f64) -> (f64, f64) { if credit == 2.0 { (84.0, 144.0) } else if credit == 1.0 { (60.0, 108.0) } else { (36.0, 60.0) } }
/// HOW FAR A WORKPLACE'S STAFF MOVES IN A YEAR, by industry (`INDUSTRY_IDS`): the jobs added and cut in a year at workplaces open both years, over
/// all their jobs, 2000 to 2019 (Census Bureau, Business Dynamics Statistics 2022, four digit industries, job creation and destruction of
/// continuing establishments: https://www2.census.gov/programs-surveys/bds/tables/time-series/2022/bds2022_vcn4.csv). Law 15.6%, computer services
/// 24.0%. Farms, rail and governments are not in it and stand at the figure for all.
const STAFF_SWING: [f64; 68] = [0.181, 0.228, 0.235, 0.193, 0.273, 0.125, 0.275, 0.168, 0.170, 0.125, 0.159, 0.147, 0.163, 0.136, 0.157, 0.141, 0.164, 0.158, 0.133, 0.158, 0.210, 0.102, 0.141, 0.111, 0.136, 0.142, 0.178, 0.146, 0.134, 0.099, 0.185, 0.142, 0.181, 0.182, 0.194, 0.163, 0.184, 0.178, 0.188, 0.175, 0.226, 0.197, 0.231, 0.197, 0.204, 0.173, 0.195, 0.207, 0.156, 0.240, 0.209, 0.218, 0.268, 0.197, 0.125, 0.183, 0.070, 0.131, 0.189, 0.210, 0.171, 0.139, 0.180, 0.178, 0.181, 0.181, 0.181, 0.181];
const STAFF_SWING_ALL: f64 = 0.181;
/// A year's growth of an industry's jobs in this town, against their slow mean, which stands eleven months behind. 0 until there is one.
fn trade_growth(e: &Econ, i: usize) -> f64 {
    let now = e.eco.as_ref().and_then(|x| x.emp.as_ref()).and_then(|v| v.get(i)).map_or(0.0, |v| v.0);
    let slow = e.indSlow.as_ref().and_then(|v| v.get(i)).map_or(0.0, |v| v.0);
    if now > 0.0 && slow > 0.0 { pow(now / slow, 12.0 / 11.0) - 1.0 } else { 0.0 }
}
/// The month's step of that slow mean
pub fn note_trade_jobs(e: &mut Econ) {
    let Some(now) = e.eco.as_ref().and_then(|x| x.emp.clone()) else { return };
    match e.indSlow.as_mut().filter(|v| v.len() == now.len()) {
        Some(v) => for (a, b) in v.iter_mut().zip(&now) { a.0 += (b.0 - a.0) / 12.0; },
        None => e.indSlow = Some(now),
    }
}
/// The covenant's own share of the swing (tenantBooks.ts Z_GRADE), over the mean of the street's floor
fn grade_swing(credit: f64) -> f64 {
    let of = |g: f64| if g == 2.0 { T::get(T::Z_GRADE, "2") } else if g == 1.0 { T::get(T::Z_GRADE, "1") } else { T::get(T::Z_GRADE, "0") }.unwrap_or(1.0);
    let sf = |g: &str| T::get(T::STREET_GRADE_SF, g).unwrap_or(0.0);
    of(credit) / (of(0.0) * sf("0") + of(1.0) * sf("1") + of(2.0) * sf("2"))
}
/// THE TERM A FIRM CHOOSES, one rule for the street's tenants and yours: the length that costs it least a year. A longer lease spreads the move and
/// the fit-out over more years, at what money costs the firm; but its staff drift from the feet it signed for, and every foot too many or too few
/// costs it a foot's rent. The firm's staff after t years stand `swing` x root t from where they began, and half its trade's growth here with
/// them (streetmonth.rs `staff_month`: the other half is new firms). The middle of its covenant's band is what an ordinary trade's firm of
/// that covenant signs for, which says what a move weighs against a foot in the wrong place; its own trade, growth and cost of money do the rest.
/// `ind`: its industry (None: an ordinary one); `rate`: what money costs it a year (None: an ordinary firm of its covenant).
pub fn chosen_term_m(e: &Econ, credit: f64, ind: Option<f64>, rate: Option<f64>) -> f64 {
    let (lo, hi) = term_band_m(credit);
    let usual = (lo + hi) / 24.0;
    let g = grade_swing(credit);
    let i = ind.filter(|i| *i >= 0.0 && *i < STAFF_SWING.len() as f64).map(|i| i as usize);
    let (a0, a) = (STAFF_SWING_ALL * g, i.map_or(STAFF_SWING_ALL, |i| STAFF_SWING[i]) * g);
    let mu = i.map_or(0.0, |i| trade_growth(e, i) / 2.0);
    let r0 = tenant::usual_rate(e, None, credit);
    // what one more year saves on the move, and what it costs in the wrong feet, a year
    let saves = |y: f64, r: f64| { let p = max(1e-3, log(1.0 + max(0.0, r))); let x = exp(-p * y); p * p * x / ((1.0 - x) * (1.0 - x)) };
    let costs = |y: f64, a: f64, mu: f64| (a * a + 1.2 * mu * mu * y) / (3.0 * (a * a * y + 0.6 * mu * mu * y * y).sqrt());
    let k = costs(usual, a0, 0.0) / saves(usual, r0);
    let r = rate.unwrap_or(r0);
    let (mut lo, mut hi) = (1.0, 25.0);
    for _ in 0..24 { let y = (lo + hi) / 2.0; if k * saves(y, r) > costs(y, a, mu) { lo = y; } else { hi = y; } }
    6.0 * (lo + hi)
}
/// chosen_term_m for a firm with a name and books of its own
pub fn firm_term_m(e: &Econ, t: &Tenant) -> f64 {
    let k = t.r#use.map_or("office", |u| u.as_str());
    chosen_term_m(e, t.credit.0, t.ind.map(|v| v.0), Some(tenant::money_rate(e, t, super::tenantmkt::move_bill_psf(e, k) * t.sf.0)))
}
/// leasing.ts depositFor
pub fn deposit_for(rent_psf: f64, sf: f64, credit: f64) -> f64 {
    round((rent_psf * sf) / 12.0 * if credit == 2.0 { 1.0 } else if credit == 1.0 { 1.5 } else { 2.0 })
}
/// tenantBooks.ts rentCapacity (opens the anchor's effective rent and the trade's sales a head on first read)
pub fn rent_capacity(e: &mut Econ, sector: Option<&str>, k: &str) -> f64 {
    let idx = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map(|v| v.0).or_else(|| e.rentIdx.get(k).map(|v| v.0));
    let a = tenant::rev_anchor(e);
    let rent_k = a.rent.get(k).map(|v| v.0);
    let effm = a.eff.get_or_insert_with(JsMap::new);
    let r0 = match effm.get(k) { Some(v) => Some(v.0), None => { if let Some(r) = rent_k { effm.set(k, JsNum(r)); } rent_k } };
    let ok = |x: Option<f64>| x.is_some_and(|v| v > 0.0);
    let Some(sector) = sector else { return 1.0 };
    if !ok(idx) || !ok(r0) { return 1.0; }
    let prod = tenant::trade_prod(e, sector);
    // (a trade with no books yet has nothing to be measured against: its first month of them is the mark)
    let met = e.firmBooks.as_ref().is_some_and(|b| b.get(sector).is_some());
    let a = tenant::rev_anchor(e);
    let pm = a.prod.get_or_insert_with(JsMap::new);
    let p0 = match pm.get(sector) { Some(v) => v.0, None => { if met { pm.set(sector, JsNum(prod)); } prod } };
    let acpi = a.cpi.0;
    let cap = r0.unwrap() * (e.cpi.map_or(1.0, |v| v.0) / max(1e-6, acpi)) * (prod / max(1e-9, p0));
    cap / idx.unwrap()
}
/// rentCapacity read without opening anything: 1 where the anchor has not met the trade yet.
pub fn rent_capacity_now(e: &Econ, sector: &str, k: &str) -> f64 {
    let idx = e.effRentIdx.as_ref().and_then(|m| m.get(k)).or_else(|| e.rentIdx.get(k)).map_or(0.0, |v| v.0);
    let Some(a) = e.revAnchor.as_ref() else { return 1.0 };
    let r0 = a.eff.as_ref().and_then(|m| m.get(k)).or_else(|| a.rent.get(k)).map_or(0.0, |v| v.0);
    if !(idx > 0.0) || !(r0 > 0.0) { return 1.0; }
    let prod = tenant::trade_prod(e, sector);
    let p0 = a.prod.as_ref().and_then(|m| m.get(sector)).map_or(prod, |v| v.0);
    r0 * (e.cpi.map_or(1.0, |v| v.0) / max(1e-6, a.cpi.0)) * (prod / max(1e-9, p0)) / idx
}
/// tenantBooks.ts finGrade
pub fn fin_grade(f: &TenantFin) -> f64 {
    if f.liqM.0 < 1.0 || f.cover.0 < 2.0 { return 0.0; }
    if f.cover.0 >= 6.0 { 2.0 } else { 1.0 }
}
/// tenantMarket.ts creditOfSize
/// Offices are cut by the same two shares, at the sizes their trades come in now (trades.rs `Sizes`): on the opening streets of eight towns 30% of
/// office feet are in companies over 31,600 sf (about 155 staff) and 75% in companies over 5,700 (about 28). Shops too: 10,900 sf and 3,900.
pub fn credit_of_size(k: &str, sf: f64) -> f64 {
    if let Some((weak, strong)) = match k { "office" => Some((5_700.0, 31_600.0)), "retail" => Some((3_900.0, 10_900.0)), _ => None } {
        return if sf >= strong { 2.0 } else if sf >= weak { 1.0 } else { 0.0 };
    }
    let d = T::get(T::SIZE_DIST, k).expect("size distribution");
    let (mu, sigma) = (d[0], d[1]);
    let lx = log(max(1.0, sf));
    if lx >= mu + sigma * (sigma + 0.524) { return 2.0; }
    if lx >= mu + sigma * (sigma - 0.674) { return 1.0; }
    0.0
}
/// absorption.ts currentAskPsfYr
pub fn current_ask_psf_yr(rec: &ParcelRecord, e: &Econ, h: &Holding, use_: &str) -> f64 {
    let hv = holding::HoldView::of(h);
    if use_ != "multifamily" {
        if let Some(l) = h.ask.as_ref().and_then(|a| a.get(use_)) { if l.a.0 > 0.0 { return l.a.0 * holding::ask_premium(&hv, use_); } }
    }
    holding::managed_rent_psf_yr(rec, e, &hv, use_) * flats::stale_discount(h.darkMs.map_or(f64::NAN, |v| v.0))
}
/// absorption.ts currentPackage
pub fn current_package(e: &Econ, h: &Holding, use_: &str) -> f64 {
    if use_ != "multifamily" { if let Some(l) = h.ask.as_ref().and_then(|a| a.get(use_)) { if l.c.0.is_finite() { return l.c.0; } } }
    max(0.0, 1.0 - 1.0 / holding::face_gross_up(e, use_))
}
/// value.ts locBandOf
pub fn loc_band_of(rec: &ParcelRecord, use_: &str) -> f64 { max(0.0, min(9.0, (rent::loc_score_of(rec, use_) / 10.0).floor())) }
/// market.ts makeReadyMonths
pub fn make_ready_months(k: &str) -> f64 { max(1.0, round(T::get(T::MAKE_READY_M, k).unwrap_or(f64::NAN))) }
