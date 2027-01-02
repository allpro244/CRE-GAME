//! The player's revolver and the live mark of a deed of theirs (credit.ts, value.ts
//! ownedValueParts, leasing.ts rolloverReserve): what the line will advance — its
//! borrowing base walked deed by deed (lineBase), sized by the covenant, the income
//! test and the relationship floor (lineSizing) — the undrawn room with credit.ts's
//! own memo (locAvailable), and the cheques written against cash then the line
//! (fundCashNeed, fundAndBook, drawLineInPlace, coverCashShortfall).
//!
//! THE MEMO. credit.ts keeps the undrawn room for one (state, month, cash, line
//! balance) and does not forget it when a deed's value moves; fundCashNeed and the
//! other draws clear it. The same memo is kept here, thread-wide as the module's
//! is: `loc_memo_clear` is the new-state boundary (a step's state is a new object
//! in the TypeScript run).
use std::cell::RefCell;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::appraise::{self, GroundTerms};
use super::holding::{self, HoldView};
use super::leasedesk as ld;
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::value::{self, LandPx};
use super::{fund, land, mark, pricing};

pub const LOC_LTV: f64 = 0.60;
use super::holdingsmonth::COVENANT_TRAIL_M;

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }
fn dirt(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) }

/// vehicles.ts purseOf(s, h) === "fund"
pub fn fund_purse(s: &GameState, h: Option<&Holding>) -> bool {
    h.is_some_and(|h| h.fundOwned == Some(true) && s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true)))
}

// ---------------------------------------------------------------- parking
/// parkCash
pub fn park_cash(s: &mut GameState, repaid: f64) {
    if !(repaid > 0.0) { return; }
    s.loc.parked = Some(JsNum(min(s.loc.balance.0, s.loc.parked.map_or(0.0, |v| v.0) + repaid)));
}
/// unpark
pub fn unpark(s: &mut GameState, drawn: f64) {
    if !(drawn > 0.0) { return; }
    let Some(p) = s.loc.parked else { return };
    if !truthy(p.0) { return; }
    s.loc.parked = Some(JsNum(max(0.0, min(s.loc.balance.0, p.0 - drawn))));
}

// ---------------------------------------------------------------- the deed's income
/// value.ts ownedHoldingNoiYrFromRec
pub fn owned_holding_noi_yr_from_rec(s: &GameState, rec: &ParcelRecord, h: &Holding) -> f64 {
    if h.groundLeased == Some(true) {
        return s.groundLeases.as_ref().and_then(|g| g.get(&h.bbl)).map_or(0.0, |gl| max(0.0, gl.rentYr.0));
    }
    if dirt(rec) && !h.renovatingUntilM.is_some_and(|r| s.month.0 < r.0) && mark::site_at_work(s, &h.bbl) {
        let m = land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, m.as_ref());
        return value::lot_statement_noi_at(&s.econ, &lp, rec, true);
    }
    // value.ts holdingNOIYr on a lot (no gut under way): lotStatementYr's car park less the carry
    if dirt(rec) && !h.renovatingUntilM.is_some_and(|r| s.month.0 < r.0) {
        let m = land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, m.as_ref());
        return value::lot_statement_noi_at(&s.econ, &lp, rec, false);
    }
    holding::holding_noi_yr(rec, &s.econ, &HoldView::of(h), s.month.0)
}
/// The leases in place over the twelve months after this one, free months and all: what the first test will read of a building just bought.
/// (Today's month times twelve had a tenant with five free months left pay nothing all year: 1.32x on the closing page was 1.04x,
/// under its minimum, once closed.)
fn first_year_noi(s: &GameState, rec: &ParcelRecord, h: &Holding) -> f64 {
    let m = s.month.0;
    if dirt(rec) || !h.tenants.iter().any(|t| t.freeUntilM.is_some_and(|f| f.0 > m)) { return owned_holding_noi_yr_from_rec(s, rec, h); }
    (1..=COVENANT_TRAIL_M).map(|k| holding::holding_noi_yr(rec, &s.econ, &HoldView::of(h), m + k as f64)).sum::<f64>() / COVENANT_TRAIL_M as f64
}
/// debt.ts covenantNoiYr: the deed's trailing twelve months as booked
pub fn covenant_noi_yr(s: &GameState, rec: &ParcelRecord, h: &Holding) -> f64 {
    let hist = h.noi12.as_deref().unwrap_or(&[]);
    if hist.is_empty() { return first_year_noi(s, rec, h); }
    let last = &hist[hist.len().saturating_sub(COVENANT_TRAIL_M)..];
    let sum = last.iter().fold(0.0, |a, b| a + b.0);
    if last.len() >= COVENANT_TRAIL_M { sum } else { (sum * 12.0) / last.len() as f64 }
}

// ---------------------------------------------------------------- ground leases
/// value.ts cpiGroundStep
pub fn cpi_ground_step(e: &Econ) -> f64 {
    let x = match e.inflExp { Some(v) => v.0, None => e.nat.as_ref().map_or(0.025, |n| n.inflExp.0) };
    max(0.02, min(0.04, x))
}
/// value.ts groundLeaseTerms
pub fn ground_lease_terms(gl: &GroundLease, e: &Econ, month: f64, improvement_sf: f64) -> GroundTerms {
    let review = gl.review.as_ref().map_or("fixed", |r| r.as_str());
    let yrs_left = max(0.0, (gl.endM.0 - month) / 12.0);
    let every_yrs = gl.stepEveryM.0 / 12.0;
    let to_next = max(0.0, (gl.lastStepM.0 + gl.stepEveryM.0 - month) / 12.0);
    if review == "fmv" {
        let open = gl.openRentYr.unwrap_or(gl.rentYr).0;
        let cap_pct = gl.fmvCapPct.map_or(3.5, |v| v.0);
        let since_start = (month - gl.startM.0) / 12.0;
        return GroundTerms {
            rent_yr: gl.rentYr.0, step_frac: 0.0, step_every: 1.0, yrs_to_step: 1.0, yrs_left,
            reset_every: Some(every_yrs), yrs_to_reset: to_next, improvement_sf, cap: Some((open, cap_pct, since_start)),
        };
    }
    GroundTerms {
        rent_yr: gl.rentYr.0,
        step_frac: if review == "cpi" { cpi_ground_step(e) } else { gl.stepPct.0 / 100.0 },
        step_every: every_yrs, yrs_to_step: min(every_yrs, to_next), yrs_left,
        reset_every: None, yrs_to_reset: 0.0, improvement_sf, cap: None,
    }
}
/// value.ts leasedFeeValue (`bare` is the lot as if vacant)
pub fn leased_fee_value(gl: &GroundLease, lp: &LandPx, bare: &ParcelRecord, e: &Econ, month: f64, improvement_sf: f64) -> f64 {
    round(appraise::ground_lease_pv(&ground_lease_terms(gl, e, month, improvement_sf), lp.value(bare), e))
}

// ---------------------------------------------------------------- the deed's mark
/// value.ts appraisalView: the owner's ask read at the market
pub fn appraisal_view(h: &Holding) -> Holding {
    let mut v = h.clone();
    if h.stance.is_some_and(|x| truthy(x.0)) || h.stanceBy.is_some() { v.stance = Some(JsNum(0.0)); v.stanceBy = None; }
    v
}
/// Only these leases can ask a desk about renewal. In particular a building
/// with no commercial lease coming due needs no mutable desk view to price it.
fn asks_renewal(t: &Tenant, rec: &ParcelRecord, month: f64) -> bool {
    if t.defaulted == Some(true) || t.nonRenewM.is_some() || t.leavingFor.as_deref().is_some_and(|x| !x.is_empty()) { return false; }
    let left = t.endM.0 - month;
    !(left <= 0.0 || left > 12.0) && t.r#use.map_or(rec.class.as_str(), |u| u.as_str()) != "multifamily"
}
/// leasing.ts rolloverReserve: the expected re-letting cost of every commercial lease inside twelve months,
/// weighted by the renewal read
pub fn rollover_reserve(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> f64 {
    if h.groundLeased == Some(true) || h.tenants.is_empty() { return 0.0; }
    let mut reserve = 0.0;
    for (ti, t) in h.tenants.iter().enumerate() {
        if !asks_renewal(t, rec, s.month.0) { continue; }
        let p = { let p = ld::renewal_intent(s, dv, rec, h, ti).p; max(0.0, min(1.0, p)) };
        if p >= 0.999 { continue; }
        reserve += relet_cost(s, rec, h, t, p);
    }
    round(reserve)
}

fn relet_cost(s: &GameState, rec: &ParcelRecord, h: &Holding, t: &Tenant, p: f64) -> f64 {
    let left = t.endM.0 - s.month.0;
    let use_ = t.r#use.map_or(rec.class.as_str(), |u| u.as_str());
    let (lo, hi) = ld::ti_band_psf_yr(&s.econ, rec, h, use_);
    let term_yrs = 5.0;
    let rent = max(t.rentPsf.0, holding::managed_rent_psf_yr(rec, &s.econ, &HoldView::of(h), use_));
    let downtime = rent * t.sf.0 * (super::econ::relet_months(use_) / 12.0);
    let ti = ((lo + hi) / 2.0) * term_yrs * t.sf.0;
    let lc = rent * t.sf.0 * term_yrs * 0.045;
    let ramp = 0.35 + 0.65 * (1.0 - left / 12.0);
    (1.0 - p) * (downtime + ti + lc) * ramp
}

/// value.ts ownedValueParts(...).value: the deed's mark on today's market, before the appraisers' sales factor
pub fn owned_value(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> f64 { owned_value_parts(s, dv, rec, h).value }

/// value.ts OwnedValueParts: the mark, the appraisal's steps (None for a leased fee or a lot under a job), and what
/// the leases leaving and the rollover reserve took off it.
pub struct OwnedParts { pub value: f64, pub parts: Option<appraise::ValueParts>, pub leaving_adj: f64, pub roll_adj: f64 }
/// value.ts ownedValueParts
pub fn owned_value_parts(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> OwnedParts {
    let mark = before_roll(s, rec, h);
    let reserve = if mark.parts.is_some() && built(rec) { rollover_reserve(s, dv, rec, &appraisal_view(h)) } else { 0.0 };
    let roll = if built(rec) { min(reserve, mark.value * 0.25) } else { 0.0 };
    after_roll(mark, h, roll)
}

/// The part of an appraisal that needs only the deed and the market.
fn before_roll(s: &GameState, rec: &ParcelRecord, h: &Holding) -> OwnedParts {
    let only = |value: f64| OwnedParts { value, parts: None, leaving_adj: 0.0, roll_adj: 0.0 };
    let month = s.month.0;
    let (parts, v0, v1) = {
        let st: &GameState = s;
        let m = land::market_of(&st.econ);
        let lp = LandPx::new(&st.econ, m.as_ref());
        if let (true, Some(gl)) = (h.groundLeased == Some(true), st.groundLeases.as_ref().and_then(|g| g.get(&h.bbl))) {
            let imp = match gl.sf { Some(v) => v.0, None => st.built.get(&h.bbl).map_or(0.0, |b| b.bldgArea.0) };
            return only(leased_fee_value(gl, &lp, &appraise::bare_lot(rec), &st.econ, month, imp));
        }
        if let Some(dev) = st.developments.get(&h.bbl) {
            if dirt(rec) && cost_paid(h) > 0.0 { return only(dev.landMark.map_or(cost_paid(h), |v| v.0)); }
        }
        let parts = appraise::holding_value_parts(&lp, rec, &st.econ, &HoldView::of(h), Some(month));
        let v0 = parts.value;
        let mut v = v0;
        let leaving = |t: &Tenant| (t.nonRenewM.is_some() || t.leavingFor.as_deref().is_some_and(|x| !x.is_empty())) && t.endM.0 > month && t.defaulted != Some(true);
        if built(rec) && h.tenants.iter().any(leaving) {
            let stay: Vec<Tenant> = h.tenants.iter().filter(|t| !leaving(t)).cloned().collect();
            let mut hv = HoldView::of(h);
            hv.tenants = &stay;
            let dark = appraise::holding_value(&lp, rec, &st.econ, &hv, Some(month));
            let owed = h.tenants.iter().filter(|t| leaving(t)).fold(0.0, |a, t| a + t.rentPsf.0 * t.sf.0 * (t.endM.0 - month) / 12.0);
            v = min(v, dark + owed);
        }
        (parts, v0, v)
    };
    OwnedParts { value: v1, parts: Some(parts), leaving_adj: v1 - v0, roll_adj: 0.0 }
}

fn after_roll(mut mark: OwnedParts, h: &Holding, roll: f64) -> OwnedParts {
    let Some(parts) = &mark.parts else { return mark };
    let v = mark.value;
    // A re-letting cost cannot unlock a higher redevelopment floor. Preserve the
    // original net land alternative, including demolition and vacant possession.
    let floor = if h.groundRentOut.is_some() { parts.runOff } else { max(parts.floor, parts.runOff) };
    let out = max(v - roll, min(v, floor));
    mark.value = out;
    mark.roll_adj = out - v;
    mark
}

/// A lender takes the lower of the appraisal and the price. If even the
/// largest possible reserve leaves the appraisal above the price, renewal
/// odds cannot change that minimum. This bound is never used as a mark.
pub(super) fn price_clears(s: &GameState, rec: &ParcelRecord, h: &Holding, price: f64) -> bool {
    if !built(rec) || h.groundLeased == Some(true) || !h.tenants.iter().any(|t| asks_renewal(t, rec, s.month.0)) { return false; }
    let adj = mark::market_adj(s, rec);
    if !(adj > 0.0 && adj.is_finite() && price.is_finite()) { return false; }
    let mark = before_roll(s, rec, h);
    let view = appraisal_view(h);
    let mut upper = 0.0;
    for t in &view.tenants {
        if !asks_renewal(t, rec, s.month.0) { continue; }
        // Each reserve term is zero or has a weight in [0,1]. Same order
        // and rounding as rollover_reserve, even on a deed with many leases.
        let cost = relet_cost(s, rec, &view, t, 0.0);
        if !cost.is_finite() { return false; }
        upper += max(0.0, cost);
    }
    let roll = min(round(upper), mark.value * 0.25);
    let least = after_roll(mark, h, roll).value * adj;
    least.is_finite() && least >= price
}

/// Live price for a bidder. The only part that can write scratch terms is the
/// renewal desk. Keep its copy isolated when there really is a lease to ask about.
pub(super) fn bid_value(s: &GameState, rec: &ParcelRecord, h: &Holding) -> f64 {
    let on_copy = || lots::with_parcels(|p| live_holding_value(&mut s.clone(), &mut DeskViews::new(p), rec, h));
    if built(rec) && h.groundLeased != Some(true) && h.tenants.iter().any(|t| asks_renewal(t, rec, s.month.0)) {
        return on_copy();
    }
    let mark = before_roll(s, rec, h);
    let roll = if built(rec) { min(0.0, mark.value * 0.25) } else { 0.0 };
    let v = after_roll(mark, h, roll).value;
    let value = v * if h.groundLeased == Some(true) { 1.0 } else { mark::market_adj(s, rec) };
    debug_assert_eq!(value.to_bits(), on_copy().to_bits());
    value
}
/// value.ts liveHoldingValue
pub fn live_holding_value(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> f64 {
    let v = owned_value(s, dv, rec, h);
    v * if h.groundLeased == Some(true) { 1.0 } else { mark::market_adj(s, rec) }
}
/// What was paid for a deed: its cost for tax, and the gain a 1031 exchange took off that cost. The tax law carries the
/// old building's basis over (26 USC 1031(d)); the price paid, and what a lender or an appraiser reads, does not change.
pub fn cost_paid(h: &Holding) -> f64 { h.costBasis.0 + h.swapGain.map_or(0.0, |v| v.0) }
/// A deed not yet appraised is carried at what it cost. Before a change of ownership cuts or raises the cost basis,
/// this keeps the whole building's mark where it stood: a partner coming in or out does not reprice the building.
/// The next January's appraisal takes over (apprmonth.rs annual_appraisals).
pub fn hold_mark(month: f64, h: &mut Holding) {
    if h.yrApprY.is_some() || !(cost_paid(h) > 0.0) { return; }
    h.yrApprY = Some(JsNum((month / 12.0).floor()));
    h.yrApprV = Some(JsNum(cost_paid(h)));
}
/// The price a deed is being sold at on a signed contract.
pub fn contract_price(h: &Holding) -> Option<f64> {
    h.sale.as_ref()?.offer.as_ref().filter(|o| o.contract == Some(true) && o.price.0 > 0.0).map(|o| o.price.0)
}
/// value.ts ownedHoldingValueFromRec: the year's appraisal, what it cost until its first January, else the live mark
pub fn owned_holding_value_from_rec(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> f64 {
    let y = (s.month.0 / 12.0).floor();
    if h.yrApprY.is_some_and(|v| v.0 == y) { if let Some(v) = h.yrApprV { return v.0; } }
    if h.yrApprY.is_none() && cost_paid(h) > 0.0 { return cost_paid(h); }
    live_holding_value(s, dv, rec, h)
}
/// value.ts ownedHoldingValue
pub fn owned_holding_value(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding) -> f64 {
    let Some(rec) = lots::resolve_rec(p, s, snap, &h.bbl) else { return 0.0 };
    owned_holding_value_from_rec(s, dv, &rec, h)
}
/// What a building counts for in your own net worth, and how far that is under its appraisal. One sold but not yet closed is
/// worth no more than the buyer has signed for: a long-lived asset held for sale is carried at the lower of its book value
/// and what the sale brings (ASC 360-10-35-43). Over the appraisal, the gain waits for the closing. The sale's own costs are
/// booked as they are paid. A lender goes on reading the appraisal: a low price you signed is no reason for it to take less.
pub fn carried_value(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding) -> (f64, f64) {
    let v = owned_holding_value(s, dv, p, snap, h);
    let cut = contract_price(h).map_or(0.0, |c| max(0.0, v - c));
    (v - cut, cut)
}

// ---------------------------------------------------------------- the line
/// credit.ts lineBase
pub struct LineBase { pub gav: f64, pub debt: f64, pub free: f64, pub land: f64, pub equity: f64 }
pub fn line_base(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> LineBase {
    let review_m = s.loc.reviewM.map_or(-1.0, |v| v.0);
    let (mut gav, mut debt, mut free, mut land, mut equity, mut deposits) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &hs {
        if fund_purse(s, Some(h)) { continue; }
        // (your part of a building the fund owns with you: its part is its investors', and no security for your line)
        let mine = 1.0 - fund::co_share_on(s, h);
        for t in &h.tenants { deposits += mine * t.deposit.map_or(0.0, |v| v.0); }
        let v = mine * owned_holding_value(s, dv, p, snap, h);
        let fresh = h.boughtM.0 > review_m || h.deliveredM.map_or(-1.0, |v| v.0) > review_m;
        let r = s.loc.reviewVals.as_ref().and_then(|m| m.get(&h.bbl)).map(|v| mine * v.0);
        gav += match r { Some(r) if !fresh => r, _ => v };
        let loan = h.loan.val();
        let mezz = h.mezz.as_ref().and_then(|m| m.val());
        let owed = mine * (loan.map_or(0.0, |l| l.balance.0) + mezz.map_or(0.0, |l| l.balance.0));
        debt += owed;
        let rec = lots::resolve_rec(p, s, snap, &h.bbl);
        if rec.as_ref().is_some_and(dirt) && h.groundLeased != Some(true) { land += v; continue; }
        let ds = loan.map_or(0.0, |l| l.monthlyPmt.0) * 12.0 + mezz.map_or(0.0, |l| l.monthlyPmt.0) * 12.0;
        free += mine * (match &rec { Some(rec) => covenant_noi_yr(s, rec, h), None => 0.0 } - ds);
        if !s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| *b == h.bbl)) { equity += max(0.0, v - owed); }
    }
    for (_, d) in s.developments.0.iter() {
        if fund_purse(s, s.holdings.get(&d.bbl)) { continue; }
        let mine = 1.0 - s.holdings.get(&d.bbl).map_or(0.0, |h| fund::co_share_on(s, h));
        gav += mine * max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0);
        debt += mine * d.loanBalance.0;
    }
    debt += s.facility.as_ref().map_or(0.0, |f| f.balance.0);
    gav += max(0.0, s.cash.0 - s.loc.balance.0 - deposits);
    LineBase { gav, debt, free, land, equity }
}
/// credit.ts lineSizing (the limit, and which test set it)
pub struct LineSize { pub gav: f64, pub debt: f64, pub cut: f64, pub limit: f64, pub binding: &'static str, pub sizes: Option<(f64, f64, f64, f64)>, pub base: LineBase, pub app_fac: f64, pub rate: f64 }
pub fn line_sizing(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> LineSize {
    let b = line_base(s, dv, p, snap);
    let ci = s.econ.creditIdx.0;
    let st = pricing::sponsor_standing(s);
    let (app_fac, failed) = match pricing::line_lender(s) { Some(l) => (min(1.02, 0.55 + 0.45 * l.appetite.0), l.failedM.is_some()), None => (1.0, false) };
    let cut = max(0.35, min(1.15, ci)) * (1.0 - min(0.6, 1.6 * st.advance_cut)) * app_fac;
    let k = min(1.0, cut);
    let rate = max(1.0, pricing::loc_rate(s)) / 100.0;
    if failed {
        return LineSize { gav: b.gav, debt: b.debt, cut: k, limit: max(0.0, round(s.loc.balance.0)), binding: "receiver", sizes: None, base: b, app_fac, rate };
    }
    let (by_income, by_equity) = (max(0.0, b.free) / (1.25 * rate), b.equity / 3.0);
    let serviceable = (max(by_income, by_equity) + b.land / 3.0) * app_fac;
    let room = k * (LOC_LTV * b.gav - b.debt);
    let floor_share = 0.10 + 0.20 * max(0.0, min(1.0, (k - 0.35) / 0.65));
    let floor = min(floor_share * (b.equity + b.land), max(0.0, room));
    let tested = min(room, serviceable);
    let limit = max(0.0, round(max(tested, floor)));
    // no bank has more out to one borrower than its own limit. What is drawn already stays: the bank lends no more, and
    // calls nothing back (12 CFR 32.6: a loan within the limit the day it was made is no violation when the limit falls)
    // https://www.law.cornell.edu/cfr/text/12/32.6
    let bank = pricing::line_lender(s).map_or(f64::INFINITY, |l| super::rivaldebt::line_room_yours(s, l, &super::lenders::your_other_loans(s)));
    let bank = max(bank.floor(), s.loc.balance.0);
    let (limit, bank_binds) = (min(limit, bank), bank < limit);
    let binding = if bank_binds { "bank" } else if floor > tested { "equity" } else if room <= serviceable { "leverage" } else if by_income >= by_equity { "cash flow" } else { "property equity" };
    LineSize { gav: b.gav, debt: b.debt, cut: k, limit, binding, sizes: Some((round(room), round(serviceable), round(floor), floor_share)), base: b, app_fac, rate }
}

thread_local! {
    /// credit.ts _locAvailCache: (month, cash, line balance, room)
    static LOC_MEMO: RefCell<Option<(f64, f64, f64, f64)>> = const { RefCell::new(None) };
}
/// `_locAvailCache = null`; also the boundary of a new state object
pub fn loc_memo_clear() { LOC_MEMO.with(|m| *m.borrow_mut() = None); }
/// credit.ts locMemoOf: the memo as it stands, (month, cash, line, room)
pub fn loc_memo_get() -> Option<(f64, f64, f64, f64)> { LOC_MEMO.with(|m| *m.borrow()) }
/// credit.ts setLocMemo: the memo a step is handed (a step run alone starts with none: loc_memo_clear)
pub fn loc_memo_set(m: Option<(f64, f64, f64, f64)>) { LOC_MEMO.with(|c| *c.borrow_mut() = m); }
/// credit.ts locAvailable
pub fn loc_available(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let bal = s.loc.balance.0;
    let key = (s.month.0, s.cash.0, bal);
    if let Some(hit) = LOC_MEMO.with(|m| *m.borrow()) {
        if hit.0 == key.0 && hit.1 == key.1 && hit.2 == key.2 { return hit.3; }
    }
    let avail = max(0.0, line_sizing(s, dv, p, snap).limit - bal);
    LOC_MEMO.with(|m| *m.borrow_mut() = Some((key.0, key.1, key.2, avail)));
    avail
}
fn draw_on_line(s: &mut GameState, amt: f64) {
    if s.loc.lender.is_none() { s.loc.lender = pricing::line_lender(s).map(|l| l.name.clone()); }
    s.loc.balance = JsNum(s.loc.balance.0 + amt);
    s.loc.drawnTotal = JsNum(s.loc.drawnTotal.0 + amt);
    s.cash = JsNum(s.cash.0 + amt);
    unpark(s, amt);
    loc_memo_clear();
}
/// credit.ts fundCashNeed: cash first, then the line, and what is still short is unpaid. Returns what cleared.
pub fn fund_cash_need(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, amount: f64, allow_loc: bool) -> f64 {
    let need = max(0.0, amount.ceil());
    if need <= 0.0 { return 0.0; }   // a NaN need runs on and pays NaN, as in TypeScript
    let cash0 = s.cash.0.floor();
    let short = max(0.0, need - cash0);
    let mut drawn = 0.0;
    if short > 0.0 && allow_loc {
        let d = min(short, loc_available(s, dv, p, snap));
        if d > 0.0 { draw_on_line(s, d); drawn = d; }
    }
    let pay = min(need, max(0.0, cash0) + drawn);
    if pay > 0.0 { s.cash = JsNum(s.cash.0 - pay); loc_memo_clear(); }
    pay
}
/// credit.ts spendable: (cash, line, total)
pub fn spendable(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, allow_loc: bool) -> (f64, f64, f64) {
    let cash = max(0.0, s.cash.0.floor());
    let line = if allow_loc { loc_available(s, dv, p, snap) } else { 0.0 };
    (cash, line, cash + line)
}
/// credit.ts fundableNow
pub fn fundable_now(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, allow_loc: bool) -> f64 {
    spendable(s, dv, p, snap, allow_loc).2
}
/// The live fund's share of what a deed costs, and what the fund can put in: its cash and its investors' promises.
/// None on a deed the fund has no part of. Those costs are the owner's: his cash, then his line.
pub fn fund_side(s: &GameState, bbl: &str) -> Option<(f64, f64)> {
    let h = s.holdings.get(bbl)?;
    let share = if fund_purse(s, Some(h)) { 1.0 } else { fund::co_share_on(s, h) };
    if !(share > 0.0) { return None; }
    let f = s.fund.as_ref()?.val()?;
    Some((share, max(0.0, f.cash.0.floor()) + max(0.0, f.uncalled.0.floor())))
}
/// WHAT CAN BE PAID ON A DEED, from the pot that pays for it: `fundable_now` on the owner's own, the fund's money first
/// on the fund's. Past what the fund has, the owner lends it the rest (`vehicle_reimburse`, up to `FUND_BORROW_CAP`).
pub fn fundable_on(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, allow_loc: bool, bbl: &str) -> f64 {
    let own = fundable_now(s, dv, p, snap, allow_loc);
    let Some((share, purse)) = fund_side(s, bbl) else { return own };
    if share < 1.0 && own / (1.0 - share) * share <= purse { (own / (1.0 - share)).floor() }
    else if fund::lends(s) { own + purse } else { (purse / share).floor() }
}
/// `fund_cash_need` for a cost of one deed. The fund's part leaves the owner's account for the moment between here and
/// the deed's own line in the books, which every caller writes next and which brings it back out of the fund.
#[allow(clippy::too_many_arguments)]
pub fn pay_on(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, amount: f64, allow_loc: bool, bbl: &str) -> f64 {
    let Some((share, purse)) = fund_side(s, bbl) else { return fund_cash_need(s, dv, p, snap, amount, allow_loc) };
    let mut need = max(0.0, amount.ceil());
    if !fund::lends(s) { need = min(need, (purse / share).floor()); }
    if !(need > 0.0) { return 0.0; }
    let part = min(purse, round(need * share));
    let own = fund_cash_need(s, dv, p, snap, need - part, allow_loc);
    s.cash = JsNum(s.cash.0 - part);
    loc_memo_clear();
    part + own
}
/// The pot in words, for a refusal: "$1.2M in cash, $300K on the line of credit", or the fund's.
pub fn pot_words(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> String {
    let m = super::demand::money;
    let (cash, line, _) = spendable(s, dv, p, snap, true);
    match fund_side(s, bbl) {
        None => format!("{} cash, {} available credit", m(cash), m(line)),
        Some((share, purse)) if share >= 1.0 => format!("the fund has {}, and you have {}", m(purse), m(cash + line)),
        Some((share, purse)) => format!("the fund pays {}% and has {}, you pay the rest and have {}", crate::fmt::number_to_string(round(share * 100.0)), m(purse), m(cash + line)),
    }
}
/// credit.ts fundAndBook: spend it (cash, then the line) and book it, to the deed when one is named
#[allow(clippy::too_many_arguments)]
pub fn fund_and_book(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, amount: f64, cat: &str, allow_loc: bool, bbl: Option<&str>) -> f64 {
    let paid = match bbl { Some(b) => pay_on(s, dv, p, snap, amount, allow_loc, b), None => fund_cash_need(s, dv, p, snap, amount, allow_loc) };
    if paid > 0.0 {
        match bbl.filter(|b| !b.is_empty()) { Some(b) => fund::log_books_deed(s, cat, paid, b, false), None => fund::log_books(s, cat, paid) }
    }
    paid
}
/// credit.ts drawLineInPlace
pub fn draw_line_in_place(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, amount: f64) -> f64 {
    let d = min(max(0.0, amount.ceil()), loc_available(s, dv, p, snap));
    if !(d > 0.0) { return 0.0; }
    draw_on_line(s, d);
    d
}
/// credit.ts locMoney
pub fn loc_money(n: f64) -> String {
    let a = n.abs();
    if a >= 1e6 { return super::demand::money(n); }
    if a >= 1_000.0 { return format!("${}K", crate::fmt::number_to_string(round(n / 1e3))); }
    format!("${}", crate::fmt::to_locale_string(round(n)))
}
/// credit.ts coverCashShortfall: the line fills a hole in the account
pub fn cover_cash_shortfall(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    if s.cash.0 >= 0.0 { return 0.0; }
    let need = (-s.cash.0).ceil();
    let d = min(need, loc_available(s, dv, p, snap));
    if d <= 0.0 { return 0.0; }
    draw_on_line(s, d);
    if need >= 25_000.0 {
        let text = format!("Cash shortfall of {}. {} drawn on the line of credit at {}%.", loc_money(need), loc_money(d), crate::fmt::to_fixed(pricing::loc_rate(s), 2));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
    }
    d
}

/// WHAT A MOVE COST THAT CASH DID NOT COVER, ON THE LINE: for a move just made, on an account that held `was` before it.
/// Err, in words, where the line does not reach either: the caller puts the state back.
pub fn settle_short(s: &mut GameState, p: &JsMap<ParcelRecord>, was: f64) -> Result<(), String> {
    if !(s.cash.0 < 0.0) || s.cash.0 >= was { return Ok(()); }
    loc_memo_clear();
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    cover_cash_shortfall(s, &mut dv, p, &mut snap);
    loc_memo_clear();
    if s.cash.0 < 0.0 { return Err(format!("This would leave you {} short, after all your cash and available credit.", super::demand::money(-s.cash.0))); }
    Ok(())
}

/// sponsor.ts sponsorStanding(...).label
pub fn standing_label(mark: f64) -> &'static str {
    if mark < 0.25 { "clean" } else if mark < 0.8 { "minor marks" } else if mark < 1.6 { "watch-listed" } else if mark < 3.0 { "impaired" } else { "severely impaired" }
}
/// credit.ts drawLoc: the player's draw on the line, refused past what is available (the clone it works on is a
/// new state to the memo, so the memo is cleared either way)
pub fn draw_loc(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, amount: f64) -> Result<(), String> {
    loc_memo_clear();
    let avail = loc_available(s, dv, p, snap);
    let amt = round(amount);
    let out = if !amt.is_finite() || amt <= 0.0 { Err("Enter an amount above $0.".to_string()) }
    else if amt > avail {
        let st = pricing::sponsor_standing(s);
        let cov = line_sizing(s, dv, p, snap);
        let lev_pct = crate::fmt::number_to_string(round(100.0 * LOC_LTV));
        let body = if cov.binding == "leverage" {
            format!("The bank caps total debt at {}% of assets. You owe {} outside the line against {} of assets{}. Available credit {}.",
                lev_pct, loc_money(cov.debt), loc_money(cov.gav),
                if cov.cut < 0.995 { format!(", and the bank is lending {}% of the room under that cap", crate::fmt::number_to_string(round(100.0 * cov.cut))) } else { String::new() },
                loc_money(avail))
        } else if let (true, Some(l)) = (cov.binding == "bank", pricing::line_lender(s)) {
            format!("Available credit is {}. That is all {} has left to lend you, your other loans counted.", loc_money(avail), l.name)
        } else { format!("Available credit is {}. The line is sized on income after debt service and equity in real estate.", loc_money(avail)) };
        Err(body + &if st.mark > 0.3 { format!(" Reduced for your credit record: {}.", standing_label(st.mark)) } else { String::new() })
    } else {
        draw_on_line(s, amt);
        let text = format!("Drew {} on the line of credit at {}%. Balance {}.", loc_money(amt), crate::fmt::to_fixed(pricing::loc_rate(s), 2), loc_money(s.loc.balance.0));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
        Ok(())
    };
    loc_memo_clear();
    out
}
