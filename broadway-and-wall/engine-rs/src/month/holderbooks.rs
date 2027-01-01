//! A private holder's books and the court's route (RUST_PORT_PLAN.md phase 3,
//! the private owners' mortgages): ownership.ts `deedUpkeep`, `holderCfads`
//! and `holderReserve` (with its `statement` and `holderOverhead`);
//! propmarket.ts `courtRecovery` and `recoveryFloor`; holderFloor.ts
//! `lenderReserve`, `deskCouponPct`, `reoReserve` and `defaultFloor`. Each is
//! the TypeScript function of the same name, line for line, its operations in
//! the same order.

use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use super::tables as T;
use super::{dealview, firmplans, pricing, value};

/// ownership.ts DeedUpkeep: the re-letting capital a building's leases need, $/yr, and its capital plan, $/yr.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct DeedUpkeep { pub leasing: f64, pub capex: f64 }

/// deedUpkeep: what keeping a private owner's building costs (propmarket.ts upkeepOf's reading); dirt carries neither.
pub fn deed_upkeep(s: &GameState, rec: &ParcelRecord, v: f64, dirt: bool, grade: &str) -> DeedUpkeep {
    if dirt { return DeedUpkeep::default(); }
    let (lease_cap, cx) = dealview::upkeep_of(rec, &s.econ, grade, None, s.month.0, true);
    let _ = v;   // the plan is on the plant, not the value (upkeepOf)
    DeedUpkeep { leasing: lease_cap, capex: cx }
}

/// holderOverhead: the entity per building, sub-linear in the count, at the cost index, and 28bps of gross assets.
pub fn holder_overhead(s: &GameState, n: f64, assets: f64) -> f64 {
    T::ENTITY_ADMIN_YR * pow(max(1.0, n), 0.7) * s.econ.costIdx.0 + 0.0028 * assets
}

/// statement (a private holder's: its two care lines come per building), debt lines left off: the net, rounded.
fn statement_net(noi: f64, leasing: f64, capex: f64, ga: f64) -> f64 {
    let net = noi - leasing - capex - ga - 0.0 - 0.0;
    round(net)
}

/// One deed as holderCfads reads it.
#[derive(Clone, Copy, Debug, Default)]
pub struct CfadsDeed { pub v: f64, pub noi: f64, pub dirt: bool, pub up: Option<DeedUpkeep> }

/// holderCfads: what a private holder's buildings pay before the mortgage, a year, its NOI, and its reserve (cashCap).
pub fn holder_cfads(s: &GameState, deeds: &[CfadsDeed], debt_yr: f64, needs: f64) -> (f64, f64, f64) {
    let (mut assets, mut noi, mut leasing, mut capex) = (0.0, 0.0, 0.0, 0.0);
    for d in deeds {
        assets += d.v; noi += d.noi;
        leasing += d.up.map_or(0.0, |u| u.leasing); capex += d.up.map_or(0.0, |u| u.capex);
    }
    let net = statement_net(noi, leasing, capex, holder_overhead(s, deeds.len() as f64, assets));
    (net, noi, max(holder_reserve(debt_yr + (noi - net), noi, needs), LIQUID_M / 12.0 * debt_yr + max(0.0, needs)))
}
/// THE CASH A LENDER WANTS TO SEE. A borrower and those behind it keep at least nine monthly payments on hand once a loan has
/// closed (Fannie Mae's Multifamily Guide, small loans, 910.06: https://mfguide.fanniemae.com/system/files/08-17-23-12-50-17-PM/Small%20Mortgage%20Loan%20Increase%20%28Redline%29.pdf).
/// An owner whose rents covered its bills used to keep nothing, so the first tenant it lost put it in default: half of the
/// private owners' late loans were on buildings that covered their own payments.
pub const LIQUID_M: f64 = 9.0;

/// holderReserve: what its buildings will not pay of the next twelve months' uses, plus the dated needs inside them.
pub fn holder_reserve(uses12: f64, noi12: f64, needs12: f64) -> f64 {
    max(0.0, uses12 - noi12) + max(0.0, needs12)
}

/// propmarket.ts courtRecovery: the court's sale at the mark less its costs, plus the income over the
/// cure period and the calendar, discounted at the loan's coupon.
pub fn court_recovery(s: &GameState, rate_pct: Option<f64>, rec: &ParcelRecord, mark: f64, noi_yr_pre: Option<f64>) -> f64 {
    let sell_cost = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let t = (T::NOTICE_M + T::FORECLOSE_M) / 12.0;
    let rate = max(0.0, rate_pct.unwrap_or(0.0)) / 100.0;
    let noi = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { noi_yr_pre.unwrap_or(0.0) } else { 0.0 };
    (mark * (1.0 - sell_cost - T::FORECLOSURE_COST) + noi * t) / pow(1.0 + rate, t)
}

/// propmarket.ts recoveryFloor: the court's recovery on a loan the building no longer covers, else None.
pub fn recovery_floor(s: &GameState, row: Option<(f64, Option<f64>)>, rec: &ParcelRecord, mark: f64, noi_yr_pre: Option<f64>) -> Option<f64> {
    let (balance, rate_pct) = row?;
    if !(balance > 0.0) || !(mark > 0.0) { return None; }
    let sell_cost = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    if balance <= mark * (1.0 - sell_cost) { return None; }
    Some(max(0.0, min(balance, court_recovery(s, rate_pct, rec, mark, noi_yr_pre))))
}

/// holderFloor.ts lenderReserve: what a lender selling a deed takes, never over its own ask.
pub fn lender_reserve(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, balance: f64, rate_pct: Option<f64>, mark: f64, ask: f64) -> f64 {
    if !(balance > 0.0) || !(mark > 0.0) || !(ask > 0.0) { return 0.0; }
    let c = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let noi = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
        dealview::deal_view(s, lp, rec, bbl, mark, None, None, false, false, true, false).map(|v| v.income_pre())
    } else { None };
    let court = recovery_floor(s, Some((balance, rate_pct)), rec, mark, noi);
    let clear = min(balance / max(0.5, 1.0 - c), court.unwrap_or(f64::INFINITY));
    round(max(0.0, min(ask, clear)) / 1000.0) * 1000.0
}

/// holderFloor.ts deskCouponPct: a desk's coupon today on paper of this class.
pub fn desk_coupon_pct(s: &GameState, lender: &str, land: bool) -> f64 {
    pricing::bank_rate_pct(s.econ.indexRate.0, pricing::live_spread(&pricing::desk_px_of(s, lender), if land { "land" } else { "income" }, None), 0.0, 0.0, 0.0)
}

/// holderFloor.ts reoReserve: lenderReserve on the debt a desk took the deed for, at its own coupon today.
#[allow(clippy::too_many_arguments)]
pub fn reo_reserve(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, lender: &str, owed: f64, mark: f64, ask: f64) -> f64 {
    let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
    lender_reserve(s, lp, rec, bbl, owed, Some(desk_coupon_pct(s, lender, land)), mark, ask)
}

/// holderFloor.ts defaultFloor: an owner in default takes the court's recovery, grossed up for the cost of selling.
pub fn default_floor(s: &GameState, rate_pct: Option<f64>, rec: &ParcelRecord, mark: f64, noi_yr_pre: Option<f64>) -> f64 {
    let c = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    max(0.0, court_recovery(s, rate_pct, rec, mark, noi_yr_pre)) / (1.0 - c)
}
