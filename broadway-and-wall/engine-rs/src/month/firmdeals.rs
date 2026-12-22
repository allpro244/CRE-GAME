//! WHAT A FIRM READS WHEN IT ANSWERS A SELLER (firmDeals.ts, rivals.ts marketAppetite, acquire.ts
//! concessionRead; RUST_PORT_PLAN.md phase 3 item 6). The pieces the player's sale (actions.ts tickSales,
//! quietOffer, firmAnswer) and the tape's talks share:
//! - how long a firm chases one deal (chaseHorizon, chaseEnds);
//! - the tape's monthly hazard by class (classHazards, classHazard);
//! - a firm's limit on a deed today and what it can fund at it (limitToday, walkToday, firmW);
//! - the surplus of the pursuit it let go (forgoneOf);
//! - the street's dry powder over its normal (marketAppetite);
//! - a buyer's read of a seller's concessions (concessionRead, credibility.ts credibilityKSums).
use crate::jsnum::{max, min};
use crate::state::types::*;
use crate::state::JsMap;
use super::lots::{self, TownSnap};
use super::room::Recs;
use super::tables as T;
use super::value::LandPx;

/// firmDeals.ts chaseHorizon: the months its team's year has left at its own pace, at least one, never past CHASE_M.
pub fn chase_horizon(s: &GameState, r: &Rival) -> f64 {
    match super::room::year_left(s, r) {
        Some((left, n)) => max(1.0, min(T::CHASE_M, (12.0 * left / n).ceil())),
        None => T::CHASE_M,
    }
}
/// firmDeals.ts chaseEnds: the month a firm stops chasing a deal it first priced in `t0`.
pub fn chase_ends(s: &GameState, r: &Rival, t0: f64) -> f64 {
    let m = super::mind::mind_of(s, r);
    let year = t0 + chase_horizon(s, r);
    if m.horizon.get("kind").and_then(|k| k.as_str()) == Some("closed_end") {
        let inv = m.horizon.get("investEndM").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
        return max(t0, min(year, inv));
    }
    year
}

/// firmDeals.ts classHazards: the tape's listings' classes, read once (a lot with no record reads as land).
pub fn tape_classes(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Vec<&'static str> {
    s.listings.iter().map(|l| lots::resolve_rec(p, s, snap, &l.bbl).map_or("land", |r| r.class.as_str())).collect()
}
/// firmDeals.ts classHazard: the monthly hazard a deed of `cls` sells on today's tape (negotiation.ts tapeHazard).
pub fn class_hazard(s: &GameState, classes: &[&str], cls: &str) -> f64 {
    super::holderfloor::tape_hazard(s.comps.as_deref().unwrap_or(&[]), classes, cls, s.month.0)
}

/// firmDeals.ts firmW: the lower of its number and what it can fund, on the tick rounded down.
pub fn firm_w(max_: f64, afford: Option<f64>) -> f64 {
    super::negotiation::tick_down(max(0.0, min(max_, afford.unwrap_or(max_))))
}

/// The deal view plans.ts planValues reads a building on when it is handed none: the deal at the market's
/// appraisal of it (value.ts marketAppraisal, no grade). None for dirt. Built before the reads, as it needs the
/// state mutably (the player's own deed is its year's appraisal, ownedHoldingValueFromRec).
pub fn default_view(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, outside: bool) -> Option<super::dealview::DealView> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    // (only the player's own deed is appraised by a write, so only it needs the market made again after)
    let own = if s.holdings.get(&rec.bbl).is_some() { Some(super::planning::market_appraisal(s, p, rec, &rec.bbl, None)) } else { None };
    let m = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, m.as_ref());
    match own { None => street_view(s, &lp, rec, outside), Some(mark) => super::dealview::deal_view(s, &lp, rec, &rec.bbl, mark, None, None, false, false, false, outside) }
}
/// default_view of a deed that is not the player's, on a land price already made of the state's econ.
pub(super) fn street_view(s: &GameState, lp: &LandPx, rec: &ParcelRecord, outside: bool) -> Option<super::dealview::DealView> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    let mark = super::planning::street_appraisal(s, lp, rec, &rec.bbl, None);
    super::dealview::deal_view(s, lp, rec, &rec.bbl, mark, None, None, false, false, false, outside)
}

/// firmDeals.ts limitToday: (its limit on the deed, the scheme's equity it keeps past the closing). `view` is
/// `default_view` of the deed (plans.ts planValues builds it when handed none).
#[allow(clippy::too_many_arguments)]
pub fn limit_today(s: &GameState, lp: &LandPx, recs: Recs, r: &Rival, rec: &ParcelRecord, view: Option<&super::dealview::DealView>, lot: Option<&super::firmplans::Lot>) -> (f64, f64) {
    if !(rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0)) && view.is_none() { return (0.0, super::room::build_equity_of(s, r, 0.0)); }
    let lim = super::firmplans::firm_limit(s, lp, recs, r, rec, view, &super::firmplans::PlanOpts { owner: false, held_m: None, end_m: None, exit_px: None, income: false }, lot);
    let max_ = lim.as_ref().map_or(0.0, |l| l.max);
    let build = lim.as_ref().and_then(|l| l.plan.inputs.build).unwrap_or(0.0);
    (max_, super::room::build_equity_of(s, r, build))
}

/// firmDeals.ts walkToday: W today, its limit and what it can fund at it, keeping its scheme's equity.
/// `outside`: read as a firm on the street (value.ts asOutsider).
#[allow(clippy::too_many_arguments)]
pub fn walk_today(s: &GameState, lp: &LandPx, recs: Recs, r: &Rival, rec: &ParcelRecord, bbl: &str, lim: (f64, f64), reference: f64, outside: bool) -> f64 {
    walk_on_cheque(s, lp, recs, r, rec, lim, cheque_view(s, lp, rec, bbl, reference, outside))
}
/// chequeView: what a desk advances on the deed at `reference` (a share of the price, and its cap), whoever buys it.
pub(super) fn cheque_view(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, reference: f64, outside: bool) -> Option<(f64, f64)> {
    // the building's deal view, or for dirt the land desk's advance
    if !(reference > 0.0) { None }
        else if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
            super::dealview::deal_view(s, lp, rec, bbl, reference, None, None, false, false, false, outside).map(|v| (v.debt_a, v.debt_cap))
        } else {
            let land = super::dealview::street_refi_proceeds(s, reference, 0.0, 0.95, None, None);
            Some((land.principal / reference, f64::INFINITY))
        }
}
/// walk_today on the deed's cheque view, already read.
pub(super) fn walk_on_cheque(s: &GameState, lp: &LandPx, recs: Recs, r: &Rival, rec: &ParcelRecord, lim: (f64, f64), cheque: Option<(f64, f64)>) -> f64 {
    let afford = match cheque {
        None => 0.0,
        // propmarket.ts affordable, on the cheque's view
        Some((debt_a, debt_cap)) => {
            let avail = super::room::equity_room(s, lp, recs, r, Some(&rec.bbl)) - lim.1;
            // a purse that pays its whole number needs no loan to reach it, so no desk is asked what one costs
            if avail >= lim.0 * (1.0 + T::BUY_CLOSING) { return firm_w(lim.0, None); }
            super::closing::purse_price(s, r, rec, min(debt_a, super::room::deal_ltv_cap(s, r)), debt_cap, avail)
        }
    };
    firm_w(lim.0, Some(afford))
}

/// firmDeals.ts forgoneOf: the surplus of the pursuit it let go at this month's or last month's review.
pub fn forgone_of(s: &GameState, r: &Rival) -> Option<f64> {
    let f = r.forgone.as_ref()?;
    if s.month.0 - f.m.0 <= 1.0 && f.v.0 > 0.0 { Some(f.v.0) } else { None }
}

/// rivals.ts marketAppetite: the street's latest dry-powder ratio over the median of its record.
pub fn market_appetite(s: &GameState) -> f64 {
    let Some(h) = s.dryHist.as_ref().filter(|h| !h.is_empty()) else { return 1.0 };
    let mut a: Vec<f64> = h.iter().map(|x| x.0).collect();
    // [...h].sort((x, y) => x - y): a NaN comparison reads as a tie, as V8 does
    super::firmops::js_sort_by(&mut a, |x, y| x - y);
    let n = a.len();
    let med = (a[(n - 1) >> 1] + a[n >> 1]) / 2.0;
    if med > 0.0 { h[h.len() - 1].0 / med } else { 1.0 }
}

/// credibility.ts credibilityKSums: Bühlmann-Straub's k and the grand mean over groups of (n, sum, sum of squares).
pub fn credibility_k_sums(groups: &[(f64, f64, f64)]) -> (f64, f64) {
    let gs: Vec<&(f64, f64, f64)> = groups.iter().filter(|g| g.0 > 0.0).collect();
    let (mut v_num, mut v_den, mut w_tot, mut wx, mut w2) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for g in &gs {
        v_num += max(0.0, g.2 - (g.1 * g.1) / g.0);
        v_den += g.0 - 1.0;
        w_tot += g.0; wx += g.1; w2 += g.0 * g.0;
    }
    let mean = if w_tot > 0.0 { wx / w_tot } else { f64::NAN };
    let v = if v_den > 0.0 { v_num / v_den } else { f64::NAN };
    if gs.len() < 2 || !(w_tot > 0.0) { return (f64::INFINITY, mean); }
    let mut b = 0.0;
    for g in &gs { b += g.0 * crate::fmath::pow(g.1 / g.0 - mean, 2.0); }
    let den = w_tot - w2 / w_tot;
    let a = if den > 0.0 { max(0.0, (b - (gs.len() as f64 - 1.0) * (if v.is_finite() { v } else { 0.0 })) / den) } else { f64::NAN };
    (if v.is_finite() && a > 0.0 { v / a } else { f64::INFINITY }, mean)
}

/// acquire.ts concessionRead: (the seller's mean concession as a buyer reads it, if the street has any on record;
/// its credibility Z).
pub fn concession_read(s: &GameState, seller: &str) -> (Option<f64>, f64) {
    concession_with_prior(s, seller, concession_prior(s))
}

pub(super) fn concession_prior(s: &GameState) -> Option<(f64, f64)> {
    let mut gs: Vec<(f64, f64, f64)> = Vec::new();
    if let Some(m) = s.buyerRecord.as_ref() {
        for (_, r) in m.0.iter() {
            let n = r.cN.map_or(0.0, |v| v.0);
            if n > 0.0 { gs.push((n, r.cSum.map_or(0.0, |v| v.0), r.cSq.map_or(0.0, |v| v.0))); }
        }
    }
    let (k, mean) = credibility_k_sums(&gs);
    if gs.is_empty() || !mean.is_finite() { None } else { Some((k, mean)) }
}

pub(super) fn concession_with_prior(s: &GameState, seller: &str, prior: Option<(f64, f64)>) -> (Option<f64>, f64) {
    let Some((k, mean)) = prior else { return (None, 0.0) };
    let own = s.buyerRecord.as_ref().and_then(|m| m.get(seller));
    let n = own.and_then(|o| o.cN).map_or(0.0, |v| v.0);
    let z = if n > 0.0 && k.is_finite() { n / (n + k) } else { 0.0 };
    let c = if z > 0.0 { z * (own.unwrap().cSum.map_or(0.0, |v| v.0) / n) + (1.0 - z) * mean } else { mean };
    (Some(c), z)
}
