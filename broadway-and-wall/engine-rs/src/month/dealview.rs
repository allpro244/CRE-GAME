//! A building on the table (propmarket.ts dealView): the parts of the
//! underwriting that do not depend on who is bidding, for a deed whose income
//! the street reads off the market (no roll of its own in a bidder's hands:
//! not the player's deed, nothing disclosed). With upkeepOf, catchUpCapex
//! (dev.ts), locRiskPremium, the street's loan (debt.ts streetRefiProceeds,
//! stabViewFor) and its coupon at each size (streetRateAt).
use crate::jsnum::{max, min, round};
use crate::state::types::{AssetClass, Econ, GameState, ParcelRecord};
use super::quote::{self, Product};
use super::{lots, pricing, rent, stamps, value};
use super::tables as T;

fn tab(t: &[(&str, f64)], k: &str) -> Option<f64> { t.iter().find(|r| r.0 == k).map(|r| r.1) }
fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// specWearMult
pub fn spec_wear_mult(spec: Option<f64>) -> f64 { let s = spec.unwrap_or(0.5); max(0.75, min(1.3, 1.0 + 0.6 * (0.5 - s))) }

/// upkeepOf: the re-letting capital a year, and the capital plan as a share of value.
pub fn upkeep_of(rec: &ParcelRecord, e: &Econ, c: &str, q: Option<f64>, month: f64, standing: bool) -> (f64, f64) {
    let k = rec.class.as_str();
    let mut lease_cap = 0.0;
    for u in lots::uses(rec) {
        let Some(p) = tab(T::RENEW_P, &u) else { continue };
        let sf = lots::use_rentable_sf(rec, &u);
        if !(sf > 0.0) { continue; }
        let rent_ = if standing { rent::appr_rent_psf_yr(rec, e, c, &u, q) } else { rent::use_rent_psf_yr(rec, e, c, &u, q) };
        let (lo, hi) = T::TI_ASK.iter().find(|r| r.0 == u).or_else(|| T::TI_ASK.iter().find(|r| r.0 == "office")).map(|r| (r.1, r.2)).unwrap();
        let ci = e.costIdx.0;
        let base = tab(T::RENT_BASE, &u).unwrap_or(f64::NAN);
        let ti = if rent_ > 0.0 { (min(lo * ci, (lo / base) * rent_) + min(hi * ci, (hi / base) * rent_)) / 2.0 } else { ((lo + hi) / 2.0) * ci };
        let refresh = max(0.0, min(1.0, min(0.5, 0.15 + 0.035 * max(0.0, 5.0))));
        let per_sf = (1.0 - p) * (ti + T::LC_NEW * rent_) + p * (refresh * ti + T::LC_RENEW * rent_);
        lease_cap += per_sf * sf * rent::use_occupancy(rec, e, &u, true);
    }
    let yb = if truthy(rec.yearBuilt.0) { rec.yearBuilt.0 } else { T::START_YEAR };
    let age = max(0.0, T::START_YEAR + (month / 12.0).floor() - yb);
    let wear = tab(T::COND_DECAY, k).unwrap_or(0.0024) * (1.0 + min(0.5, age / 220.0)) * spec_wear_mult(rec.buildSpec.map(|x| x.0));
    (lease_cap, T::CAP_PLAN_RATE * wear / T::COND_WEAR_REF)
}

/// dev.ts catchUpCapex: the deferred maintenance up to the standard floor, at today's cost index.
pub fn catch_up_capex(rec: &ParcelRecord, cond_idx: f64, cost_idx: f64, month: f64) -> f64 {
    let to = min(T::CATCHUP_TO, rent::cond_ceiling(rec, month));
    let short = to - cond_idx;
    if !(short > 0.0) || !(rec.bldgArea.0 > 0.0) { return 0.0; }
    if T::CATCHUP_PER_PT.is_finite() { rec.bldgArea.0 * T::CATCHUP_PER_PT * short * cost_idx } else { 0.0 }
}

/// locRiskPremium: the address's band's premium and its growth against the class.
pub fn loc_risk_premium(e: &Econ, rec: &ParcelRecord, k: &str) -> (f64, f64) {
    let Some(t) = e.locRisk.as_ref().and_then(|m| m.get(k)) else { return (0.0, 0.0) };
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return (0.0, 0.0); }
    let w = T::get(T::SCORE_LOC_WEIGHT, k).unwrap_or(0.5);
    let b = max(0.0, min(T::N_BANDS - 1.0, ((w * rent::loc_score_of(rec, k) + (1.0 - w) * 50.0) / 10.0).floor()));
    if b.is_nan() { return (0.0, 0.0); }
    (t.prem.get(b as usize).map_or(0.0, |x| x.0), t.g.get(b as usize).map_or(0.0, |x| x.0))
}

/// debt.ts streetRateAt: a sheet's coupon to a street borrower at `ltv` of the basis.
pub fn street_rate_at(s: &GameState, p: &Product, ltv: f64, klass: Option<&str>) -> f64 {
    let bench = if p.floating { pricing::short_index_of(&s.econ) } else { s.econ.indexRate.0 };
    pricing::bank_rate_pct(bench, quote::product_spread(s, p, Some(max(0.05, ltv)), klass), 0.0, 0.0, 0.0)
}

/// What the street's desks lend on a building at a price (streetRefiProceeds).
#[derive(Clone, Debug, Default)]
pub struct StreetLoan { pub principal: f64, pub rate_pct: f64, pub lender: &'static str, pub product: Option<&'static str> }

const INCOME_DESKS: [&str; 3] = ["savings", "harbor", "cordage"];
const LAND_DESKS: [&str; 1] = ["land"];
/// debt.ts streetRefiProceeds: the desks a borrower who is not the player walks, and the most any writes.
pub fn street_refi_proceeds(s: &GameState, value: f64, noi_yr: f64, max_ltv: f64, stab: Option<f64>, only: Option<&[&str]>) -> StreetLoan {
    let desks: &[&str] = if noi_yr > 0.0 { only.unwrap_or(&INCOME_DESKS) } else { &LAND_DESKS };
    let mut out = StreetLoan::default();
    let mut best = 0.0;
    for id in desks {
        let Some(p) = quote::product_by_id(id) else { continue };
        if !quote::window_open(s, &p) { continue; }
        let (principal, rate) = quote::street_quote(s, &p, value, noi_yr, None, stab, None);
        let pr = min(principal, round(max_ltv * value));
        if pr > best { best = pr; out.lender = p.lender; out.rate_pct = rate; out.product = Some(p.id); }
    }
    out.principal = round(max(0.0, best));
    out
}

/// debt.ts stabViewFor: the stabilised value the bridge desk sizes on.
pub fn stab_view_for(rec: &ParcelRecord, e: &Econ, condition: &str, basis: f64, cond_idx: Option<f64>) -> Option<f64> {
    let tax = if rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) { 0.0 } else { basis * value::tax_rate(e) * value::tax_borne_share(rec) };
    let stab_noi = value::noi_yr(rec, e, condition, true, None) - tax;
    let stab_cap = value::cap_rate_for(rec, e, condition, cond_idx);
    if !(stab_cap > 0.0 && stab_noi > 0.0) { return None; }
    Some((stab_noi / stab_cap) * 100.0)
}

/// noiAfterTaxYr for a building
pub fn noi_after_tax_yr(rec: &ParcelRecord, e: &Econ, condition: &str, price: f64) -> f64 {
    value::noi_yr(rec, e, condition, false, None) - price * value::tax_rate(e) * value::tax_borne_share(rec)
}

/// The deal's numbers that do not depend on the bidder (DealView, less its record and roll).
#[derive(Clone, Debug)]
pub struct DealView {
    pub k: &'static str, pub cond: &'static str, pub cond_idx: f64, pub noi_pre: f64, pub stab_pre: f64, pub tau: f64,
    pub lease_cap: f64, pub cx: f64, pub catch_up: f64, pub debt_a: f64, pub debt_cap: f64, pub rd: f64,
    pub rd_curve: Option<Vec<(f64, f64)>>, pub prod: f64, pub land: f64, pub loc_prem: f64, pub loc_g: f64, pub occ: f64, pub clearing: f64,
}

/// value.ts disclosureFor is not null: a listing or an open conversation that sent the roll over.
pub fn disclosed(s: &GameState, bbl: &str) -> bool {
    if let Some(li) = s.listings.iter().find(|l| l.bbl == bbl) { if li.roll.is_some() || li.occ.is_some() { return true; } }
    s.approaches.get(bbl).is_some_and(|a| !a.refused && (a.roll.is_some() || a.occ.is_some()))
}
/// Whether this port reads the deed: a building the street reads off the market (not the player's, nothing disclosed).
pub fn street_read(s: &GameState, bbl: &str) -> bool { s.holdings.get(bbl).is_none() && !disclosed(s, bbl) }

const BANK_DESKS: [&str; 2] = ["savings", "harbor"];
const BRIDGE_DESKS: [&str; 1] = ["cordage"];
fn street_loan(s: &GameState, rec: &ParcelRecord, cond: &str, cond_idx: f64, price: f64, noi: f64, desks: &[&str]) -> StreetLoan {
    let stab = stab_view_for(rec, &s.econ, cond, price, Some(cond_idx));
    street_refi_proceeds(s, price, noi, 0.95, stab, Some(desks))
}

/// dealView for a street-read building (`street_read`): None for land, a price of nothing, or a deed this port does not read.
#[allow(clippy::too_many_arguments)]
pub fn deal_view(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, p_ref: f64, cond: Option<&'static str>, cond_idx: Option<f64>,
    steps: bool, stabilised: bool, no_loan: bool) -> Option<DealView> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || !(p_ref > 0.0) { return None; }
    if !street_read(s, bbl) { return None; }
    let e = &s.econ;
    let li = s.listings.iter().find(|l| l.bbl == bbl);
    let q_street = stamps::street_cond_idx_at(s, rec);
    let c: &'static str = match li.and_then(|l| l.cond) { Some(lc) => lc.as_str(), None => cond.unwrap_or_else(|| cond_grade(q_street)) };
    let q_seen = match li.and_then(|l| l.condIdx).map(|v| v.0).or(cond_idx) {
        Some(v) => v,
        None => if cond_grade(q_street) == c { q_street } else { rent::initial_cond_idx(rec, s.month.0, Some(c)) },
    };
    let q = if steps { min(q_seen, T::COND_BANDS.iter().find(|(_, lo)| q_seen >= *lo).map_or(q_seen, |b| b.1)) } else { q_seen };
    let k = rec.class.as_str();
    let tau = value::tax_rate(e) * value::tax_borne_share(rec);
    let (in_noi, in_occ) = if steps { (noi_after_tax_yr(rec, e, cond_grade(q), p_ref), None) } else {
        let ic = cond_grade(rent::unrecorded_cond_idx(rec, rec.siteAt.as_ref().map_or(0.0, |a| a.m.0)));
        (noi_after_tax_yr(rec, e, ic, p_ref), Some(value::occupancy(rec, e)))
    };
    let stab_pre = value::noi_yr(rec, e, c, true, Some(q));
    let noi_at = if stabilised { stab_pre - tau * p_ref } else { in_noi };
    let noi_pre = noi_at + tau * p_ref;
    let month = e.m.map_or(s.month.0, |v| v.0);
    let (lease_cap, cx) = upkeep_of(rec, e, c, Some(q), month, true);
    let catch_up = if stabilised { 0.0 } else { catch_up_capex(rec, q, e.costIdx.0, month) };
    let mut desks: &[&str] = if steps { &BRIDGE_DESKS } else { &BANK_DESKS };
    let mut q1 = if no_loan { StreetLoan::default() } else { street_loan(s, rec, c, q, p_ref, noi_at, desks) };
    if !no_loan && !(q1.principal > 0.0) { desks = &BRIDGE_DESKS; q1 = street_loan(s, rec, c, q, p_ref, noi_at, desks); }
    let (mut debt_a, mut debt_cap) = (0.0, 0.0);
    if q1.principal > 0.0 {
        debt_a = q1.principal / p_ref;
        let q2 = street_loan(s, rec, c, q, p_ref * 1.5, noi_at - tau * p_ref * 0.5, desks);
        debt_cap = if q2.principal >= q1.principal * 1.45 { f64::INFINITY } else { max(q1.principal, q2.principal) };
    }
    let desk_p = q1.product.and_then(quote::product_by_id);
    let rd_curve = match &desk_p {
        Some(p) if debt_a > 0.0 => {
            let mut v = Vec::new();
            for l in [0.2, 0.35, 0.5, 0.65] { if l < debt_a - 0.01 { v.push((l, min(q1.rate_pct, street_rate_at(s, p, l, None)))); } }
            v.push((debt_a, q1.rate_pct));
            Some(v)
        }
        _ => None,
    };
    let prod = rec.product.as_deref().and_then(|p| tab(T::PRODUCT_CAP_SPREAD, p)).unwrap_or(0.0);
    let (loc_prem, loc_g) = loc_risk_premium(e, rec, k);
    let mut clearing = 0.0;
    for u in lots::uses(rec) {
        let sf_u = lots::use_rentable_sf(rec, &u);
        if !(sf_u > 0.0) { continue; }
        let occ_u = match in_occ { Some(o) => o, None => rent::use_occupancy(rec, e, &u, true) };
        clearing += sf_u * occ_u * rent::appr_rent_psf_yr(rec, e, c, &u, Some(q)) * (tab(T::LEASE_TERM_M, &u).unwrap_or(f64::NAN) / 2.0 / 12.0) * T::BUYOUT_PREMIUM;
    }
    Some(DealView {
        k, cond: c, cond_idx: q, noi_pre, stab_pre, tau, lease_cap, cx, catch_up, debt_a, debt_cap, rd: q1.rate_pct, rd_curve, prod,
        land: lp.value(rec), loc_prem, loc_g, occ: in_occ.unwrap_or_else(|| value::occupancy(rec, e)), clearing,
    })
}
