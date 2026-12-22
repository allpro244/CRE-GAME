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
    e.assessRoll.as_ref().and_then(|r| r.get(&rec.bbl)).map(|v| v.0).unwrap_or_else(|| value::asset_value(lp, rec, e, cond, None))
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
/// leasing.ts chosenTermM
pub fn chosen_term_m(e: &Econ, credit: f64, sector: &str) -> f64 {
    let bk = e.firmBooks.as_ref().and_then(|b| b.get(sector));
    let prev = e.tradeEmpPrev.as_ref().and_then(|p| p.get(sector)).map(|v| v.0);
    let g = match (bk, prev) { (Some(b), Some(p)) if p != 0.0 && !p.is_nan() => pow(b.emp.0 / max(1e-6, p), 12.0) - 1.0, _ => 0.0 };
    let (lo, hi) = term_band_m(credit);
    (lo + hi) / 2.0 * max(0.6, min(1.4, exp(-4.0 * g)))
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
    let a = tenant::rev_anchor(e);
    let pm = a.prod.get_or_insert_with(JsMap::new);
    let p0 = match pm.get(sector) { Some(v) => v.0, None => { pm.set(sector, JsNum(prod)); prod } };
    let acpi = a.cpi.0;
    let cap = r0.unwrap() * (e.cpi.map_or(1.0, |v| v.0) / max(1e-6, acpi)) * (prod / max(1e-9, p0));
    cap / idx.unwrap()
}
pub static P2: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);
pub fn p2() -> u8 { P2.load(std::sync::atomic::Ordering::Relaxed) }
/// what a firm's books leave a year for rent
pub fn rent_from_books(e: &Econ, t: &Tenant, f: &TenantFin) -> f64 {
    let rev = f.revRef.map_or(f.rev0.0, |v| v.0);
    let short = e.nat.as_ref().map_or(4.0, |n| n.policy.0) / 100.0;
    let rate = f.float.0 * (short + f.spread.0) + (1.0 - f.float.0) * f.fixed.0;
    let keep = match p2() {
        1 => f.debt.0 * rate,
        2 => { let one = tenant::lender_debt_cap(f.lev.0 * 1.5, rate / 1.5, 1.0, 1.0); f.debt.0 / max(1e-6, one) }
        _ => { let (mg, _) = tenant::book_profile(t.sector.as_str(), t.r#use.map(|u| u.as_str()), t.ind.map(|v| v.0));
            rev * mg * T::get(T::GRADE, &crate::fmt::number_to_string(t.credit.0)).and_then(|g| T::get(g, "margin")).unwrap_or(1.0) }
    };
    rev * (1.0 - f.otherShare.0) - keep
}
/// what a firm can pay a foot over the market rent of where it is (home), or of the town's typical space
pub fn spare_psf(e: &mut Econ, t: &Tenant, k: &str, feet: f64, home: Option<f64>) -> f64 {
    let idx = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map(|v| v.0).or_else(|| e.rentIdx.get(k).map(|v| v.0)).unwrap_or(0.0);
    let left = match t.fin.as_ref() {
        Some(f) => rent_from_books(e, t, f),
        None => { let mut x = t.clone(); x.rentPsf = JsNum(e.rentIdx.get(k).map_or(idx, |v| v.0)); x.sf = JsNum(feet); tenant::tenant_fin(e, &mut x); rent_from_books(e, &x, x.fin.as_ref().unwrap()) }
    };
    left / max(1.0, feet) - home.unwrap_or(idx)
}
/// tenantBooks.ts entrantMargin
pub fn entrant_margin(e: &mut Econ, sector: &str, k: &str, space: f64) -> f64 {
    let p = |f: &str| T::get(T::FIRM_PROFILE, sector).and_then(|x| T::get(x, f)).unwrap_or(f64::NAN);
    let (margin, rent_sh) = (p("margin"), p("rent"));
    let ri = e.rentIdx.get(k).map(|v| v.0);
    let (a_rent, a_cpi) = { let a = tenant::rev_anchor(e); (a.rent.get(k).map(|v| v.0), a.cpi.0) };
    let prod = e.firmBooks.as_ref().and_then(|b| b.get(sector)).map_or(1.0, |b| b.sales.0 / max(1e-6, b.emp.0));
    let rent_now = ri.unwrap_or(1.0) / max(1e-6, a_rent.or(ri).unwrap_or(1.0));
    let sales_now = (e.cpi.map_or(1.0, |v| v.0) / max(1e-6, a_cpi)) * prod;
    margin + rent_sh - rent_sh * space * rent_now / max(1e-6, sales_now)
}
/// tenantBooks.ts finGrade
pub fn fin_grade(f: &TenantFin) -> f64 {
    if f.liqM.0 < 1.0 || f.cover.0 < 2.0 { return 0.0; }
    if f.cover.0 >= 6.0 { 2.0 } else { 1.0 }
}
/// tenantMarket.ts creditOfSize
pub fn credit_of_size(k: &str, sf: f64) -> f64 {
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
