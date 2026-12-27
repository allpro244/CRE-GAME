//! The player's net worth (value.ts `portfolioMark`/`netWorth`): every deed at its value
//! less its debt, a fund deed and a co-owned one read through the vehicle's waterfall
//! (fund.ts `gpInterestInFund`), a syndicated deed through the deal's (waterfall.ts
//! `sponsorPosition`), a JV partner's share off (vehicles.ts `partnerShare`), work in
//! progress at money sunk (`cipEquity`), notes at the lower of cost and collateral
//! (`collateralAsIs`), deposits, the line and the facility owed, claims and earnest money.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};

use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::value::{self as val, LandPx};
use super::{land, rent};

fn live_fund(s: &GameState) -> Option<&PlayerFund> { s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)) }

// ---------------------------------------------------------------- waterfall.ts
fn pay_lp(w: &mut Syndication, a: f64) { for b in w.lpBal.iter_mut() { *b = JsNum(max(0.0, b.0 - a)); } }
fn lp_cap_share(w: &Syndication) -> f64 { let t = w.lpCap.0 + w.gpCap.0; if t > 0.0 { w.lpCap.0 / t } else { 0.0 } }
/// waterfall.ts distribute: (lp, gp)
pub fn distribute(w: &mut Syndication, amount: f64) -> (f64, f64) {
    if !(amount > 0.0) { return (0.0, 0.0); }
    let (mut rest, mut lp) = (amount, 0.0);
    let due0 = w.lpBal[0].0 + w.gpBal.0;
    if due0 > 0.0 {
        let x = min(rest, due0);
        let a = x * (w.lpBal[0].0 / due0);
        lp += a;
        pay_lp(w, a);
        w.gpBal = JsNum(max(0.0, w.gpBal.0 - (x - a)));
        rest -= x;
    }
    let cap = lp_cap_share(w);
    let mut k = 1;
    while k < w.hurdles.len() && rest > 0.0 {
        let f = (1.0 - w.promotes[k - 1].0) * cap;
        if f > 0.0 && w.lpBal[k].0 > 0.0 {
            let z = min(rest, w.lpBal[k].0 / f);
            lp += z * f;
            pay_lp(w, z * f);
            rest -= z;
        }
        k += 1;
    }
    if rest > 0.0 {
        let f = (1.0 - w.promotes[w.promotes.len() - 1].0) * cap;
        lp += rest * f;
        pay_lp(w, rest * f);
    }
    let lp_r = round(lp);
    (lp_r, amount - lp_r)
}
fn contribute(w: &mut Syndication, lp: f64, gp: f64) {
    for b in w.lpBal.iter_mut() { *b = JsNum(b.0 + lp); }
    w.gpBal = JsNum(w.gpBal.0 + gp);
    w.lpCap = JsNum(w.lpCap.0 + lp);
    w.gpCap = JsNum(w.gpCap.0 + gp);
}
/// waterfall.ts settlePeriod: the cash to the sponsor's account
pub fn settle_period(w: &mut Syndication, month: f64, held: bool) -> f64 {
    let p = w.pending.0;
    w.pending = JsNum(0.0);
    w.settled = JsNum(w.settled.0 + p);
    if p > 0.0 {
        let (lp, gp) = distribute(w, p);
        w.lpDist = JsNum(w.lpDist.0 + lp);
        w.gpDist = JsNum(w.gpDist.0 + gp);
        if lp != 0.0 { w.lpFlows.extend([JsNum(month), JsNum(lp)]); }
        return -lp;
    }
    if p < 0.0 {
        let need = -p;
        let room = if held { max(0.0, w.lpCommit.0 - w.lpCalled.0) } else { 0.0 };
        let lp = min(room, round(need * w.lpShare.0));
        contribute(w, lp, need - lp);
        w.lpCalled = JsNum(w.lpCalled.0 + lp);
        w.gpIn = JsNum(w.gpIn.0 + need - lp);
        if lp != 0.0 { w.lpFlows.extend([JsNum(month), JsNum(-lp)]); }
        return lp;
    }
    0.0
}
/// waterfall.ts sponsorPosition
pub fn sponsor_position(w: &Syndication, equity: f64, month: f64, held: bool) -> f64 {
    let mut t = w.clone();
    let cash = settle_period(&mut t, month, held);
    if !(equity > 0.0) { return cash + equity; }
    cash + distribute(&mut t, equity).1
}

// ---------------------------------------------------------------- vehicles
/// vehicles.ts partnerShare: a JV partner's share (vehicleOf's order: fund, co-owned, syndicated, JV)
pub fn partner_share(s: &GameState, h: &Holding) -> f64 {
    let live = live_fund(s).is_some();
    if h.fundOwned == Some(true) && live { return 0.0; }
    if h.fundShare.is_some_and(|f| f.0 > 0.0 && f.0 < 1.0) && live { return 0.0; }
    if s.syndications.as_ref().is_some_and(|m| m.get(&h.bbl).is_some()) { return 0.0; }
    h.jv.as_ref().map_or(0.0, |j| j.share.0)
}
/// value.ts cipEquity
pub fn cip_equity(s: &GameState, bbl: &str) -> f64 {
    let Some(d) = s.developments.get(bbl) else { return 0.0 };
    max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0 - d.loanBalance.0)
}
/// value.ts collateralAsIs: a worn building's as-is value holding `occ` of its feet, never under its dirt, on the
/// town's land price as it stands.
pub fn collateral_as_is(rec: &ParcelRecord, e: &Econ, occ: f64) -> f64 {
    let m = land::market_of(e);
    collateral_as_is_at(&LandPx::new(e, m.as_ref()), rec, e, occ)
}
/// collateralAsIs on a land price the caller already holds (a Town's): the one body of the rule.
pub fn collateral_as_is_at(lp: &LandPx, rec: &ParcelRecord, e: &Econ, occ: f64) -> f64 {
    let cond = "worn";
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return val::asset_value(lp, rec, e, cond, None); }
    let cap_y = val::cap_rate_for(rec, e, cond, None) / 100.0 + val::tax_rate(e) * val::tax_borne_share(rec);
    let noi_nat = val::noi_yr(rec, e, cond, true, None);
    let o = max(0.0, min(1.0, occ));
    let mut gap = 0.0;
    for u in lots::uses(rec) {
        let sf = lots::use_rentable_sf(rec, &u);
        let nat = rent::use_occupancy(rec, e, &u, true);
        let short = max(0.0, nat - o);
        gap += sf * short * rent::appr_rent_psf_yr(rec, e, cond, &u, None);
    }
    let income = noi_nat / cap_y - val::lease_up_loss_pv(rec, e, rec.class.as_str(), gap, cap_y, None);
    val::with_site(e, max(0.0, income), val::land_floor_over(lp, rec, e, 0.0, 0.0, income))
}

/// value.ts netWorth
pub fn net_worth(s: &mut GameState, _dv: &mut DeskViews, p: &JsMap<ParcelRecord>, _snap: &mut TownSnap) -> f64 { super::monthclose::portfolio_mark(s, p).0 }
