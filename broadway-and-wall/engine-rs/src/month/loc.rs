//! The credit line's month (credit.ts `tickLoc`): the bank's annual review of the
//! borrowing base deed by deed, the line pinned to its bank while drawn, the month's
//! interest, the shortfall drawn (`coverCashShortfall`), idle cash swept onto the line
//! (`sweepLocIdleCash`, held back one month of scheduled debt service,
//! `monthlyDebtService`), and an over-advance called back, at the default margin
//! after a quarter.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::credit as cr;
use super::lots::TownSnap;
use super::streetmonth::DeskViews;
use super::{fund, pricing};

/// credit.ts LOC_DEFAULT_MARGIN: the default margin on an over-advance the borrower cannot clear
pub const LOC_DEFAULT_MARGIN: f64 = 0.05;

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// credit.ts monthlyDebtService: every mortgage payment, mezz coupon, the facility's and the line's interest
pub fn monthly_debt_service(s: &GameState) -> f64 {
    let mut deeds = 0.0;
    for (_, h) in s.holdings.0.iter() {
        deeds += h.loan.val().map_or(0.0, |l| l.monthlyPmt.0);
        if let Some(m) = h.mezz.as_ref().and_then(|m| m.val()) {
            if m.balance.0 > 0.0 { deeds += m.monthlyPmt.0; }
        }
    }
    let facility = s.facility.as_ref().map_or(0.0, |f| (f.balance.0 * f.ratePct.0) / 100.0 / 12.0);
    let line = if s.loc.balance.0 > 0.0 { s.loc.balance.0 * pricing::loc_rate(s) / 100.0 / 12.0 } else { 0.0 };
    round(deeds + facility + line)
}

/// credit.ts sweepLocIdleCash: what is above next month's debt service pays the line down (and is parked on it)
pub fn sweep_loc_idle_cash(s: &mut GameState, announce: bool) -> f64 {
    if s.loc.balance.0 <= 0.0 { return 0.0; }
    let keep = super::standingorders::cash_kept(s, monthly_debt_service(s));
    if s.cash.0 <= keep { return 0.0; }
    let sweep = min(s.loc.balance.0, (s.cash.0 - keep).floor());
    if sweep <= 0.0 { return 0.0; }
    s.loc.balance = JsNum(s.loc.balance.0 - sweep);
    s.cash = JsNum(s.cash.0 - sweep);
    super::standingorders::swept(s, sweep);
    cr::park_cash(s, sweep);
    cr::loc_memo_clear();
    if announce && sweep >= 25_000.0 {
        let text = format!("Idle cash paid {} down on the line of credit{}", cr::loc_money(sweep),
            if s.loc.balance.0 > 0.0 { format!(". Balance {}.", cr::loc_money(s.loc.balance.0)) } else { ". Balance $0.".to_string() });
        news(s, NewsItemKind::Info, text);
    }
    sweep
}

/// credit.ts tickLoc
pub fn tick_loc(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let month = s.month.0;
    if s.loc.reviewM.is_none_or(|r| month - r.0 >= 12.0) || s.loc.reviewVals.is_none() {
        let migrated = s.loc.reviewNw.is_some() && s.loc.reviewVals.is_none();
        let mut vals: JsMap<JsNum> = JsMap::new();
        let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
        for h in &hs {
            if cr::fund_purse(s, Some(h)) || s.developments.get(&h.bbl).is_some() { continue; }
            let v = round(cr::owned_holding_value(s, dv, p, snap, h));
            vals.set(&h.bbl, JsNum(v));
        }
        s.loc.reviewVals = Some(vals);
        s.loc.reviewM = Some(JsNum(month));
        s.loc.reviewNw = None;
        cr::loc_memo_clear();
        if migrated {
            let z = cr::line_sizing(s, dv, p, snap);
            let lev = round(100.0 * cr::LOC_LTV);
            let text = format!("Your bank now sizes the line of credit on total debt. Mortgages, the facility and the line together are capped at {}% of assets. Limit {}.",
                crate::fmt::number_to_string(lev), cr::loc_money(z.limit));
            news(s, NewsItemKind::Info, text);
        }
    }
    if s.loc.balance.0 > 0.0 && s.loc.lender.as_deref().is_none_or(|l| l.is_empty()) {
        s.loc.lender = pricing::line_lender(s).map(|l| l.name.clone());
    } else if s.loc.balance.0 <= 0.0 && s.loc.lender.as_deref().is_some_and(|l| !l.is_empty()) {
        s.loc.lender = None;
    }
    let rate = pricing::loc_rate(s);
    if s.loc.balance.0 > 0.0 {
        let interest = round((s.loc.balance.0 * rate) / 100.0 / 12.0);
        s.cash = JsNum(s.cash.0 - interest);
        s.loc.interestPaid = JsNum(s.loc.interestPaid.0 + interest);
        fund::log_books(s, "debtSvc", interest);
    }
    cr::cover_cash_shortfall(s, dv, p, snap);
    sweep_loc_idle_cash(s, false);
    let over = s.loc.balance.0 - cr::line_sizing(s, dv, p, snap).limit;
    if over > 0.0 {
        let hold_back = monthly_debt_service(s);
        let pay = min(over, max(0.0, s.cash.0 - hold_back));
        if pay > 0.0 {
            s.loc.balance = JsNum(s.loc.balance.0 - pay);
            s.cash = JsNum(s.cash.0 - pay);
            if let Some(pk) = s.loc.parked { if truthy(pk.0) { s.loc.parked = Some(JsNum(min(pk.0, s.loc.balance.0))); } }
            cr::loc_memo_clear();
        }
        let still_over = s.loc.balance.0 - cr::line_sizing(s, dv, p, snap).limit;
        if still_over > 1000.0 {
            let n = s.locOverMs.map_or(0.0, |v| v.0) + 1.0;
            s.locOverMs = Some(JsNum(n));
            let text = if n >= 3.0 {
                format!("The line of credit has been over its limit for {} months. The bank demands {} and is charging default interest.", crate::fmt::number_to_string(n), cr::loc_money(still_over))
            } else { format!("The line of credit is over its limit. The bank requires a {} paydown.", cr::loc_money(still_over)) };
            news(s, NewsItemKind::Warn, text);
            if n >= 3.0 {
                let penalty = round(still_over * LOC_DEFAULT_MARGIN / 12.0);
                s.cash = JsNum(s.cash.0 - penalty);
                fund::log_books(s, "debtSvc", penalty);
            }
        } else { s.locOverMs = Some(JsNum(0.0)); }
    } else if s.locOverMs.is_some_and(|v| v.0 > 0.0) { s.locOverMs = Some(JsNum(0.0)); }
}
/// How many months the line has been over its limit. A line with nothing drawn is over nothing, from the day it is repaid.
pub fn over_months(s: &GameState) -> f64 { if s.loc.balance.0 > 0.0 { s.locOverMs.map_or(0.0, |v| v.0) } else { 0.0 } }
