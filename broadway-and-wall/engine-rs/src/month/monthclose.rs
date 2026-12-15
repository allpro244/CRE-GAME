//! THE MONTH'S CLOSE (sim.ts `tickMonthSteps`, the inline body after `tickTalks`), piece by piece.
//!
//! - the 1031 clock (sim.ts `closeExchanges`, actions.ts `exchangeTaxAtRisk`);
//! - the firm's own month (sim.ts `chargeFirmMonth`: overhead, the mid-year notice, overdraft and deposit interest);
//! - stale off-market asks lapsing (sim.ts `expireApproaches`).

use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::fund::log_books;
use super::{appraise, credit, firmbills, lots, streetmonth};
use super::maturities::Town;

fn or0(x: Option<JsNum>) -> f64 { x.map_or(0.0, |v| v.0) }

/// actions.ts exchangeTaxAtRisk: the deferred tax the replacement has not yet covered.
pub fn exchange_tax_at_risk(ex: &Exchange1031) -> f64 {
    let g = ex.rolledGain.0;
    if g > 0.0 { round(ex.deferredTax.0 * max(0.0, g - or0(ex.rolled)) / g) } else { 0.0 }
}

/// sim.ts closeExchanges: at the close of the window, the boot's share of the deferred tax is due.
pub fn close_exchanges(s: &mut GameState) {
    let due: Vec<Exchange1031> = s.exchanges.iter().filter(|e| s.month.0 > e.deadlineM.0).cloned().collect();
    for ex in &due {
        let recognised = max(0.0, ex.rolledGain.0 - or0(ex.rolled));
        let tax = exchange_tax_at_risk(ex);
        if tax > 0.0 {
            s.cash = JsNum(s.cash.0 - tax);
            s.taxesPaid = JsNum(s.taxesPaid.0 + tax);
            log_books(s, "taxes", tax);
        }
        let sale = match &ex.what { Some(w) if !w.is_empty() => format!(" ({w})"), _ => String::new() };
        let replaced = or0(ex.replaced);
        let text = if replaced > 0.0 {
            format!("1031 window closed{sale} · {} replaced of {} · {} of gain recognised as boot · {} tax due.",
                money(replaced), money(ex.minPrice.0), money(recognised), money(tax))
        } else {
            format!("1031 window expired{sale} · nothing bought · {} deferred capital-gains tax now due.", money(tax))
        };
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
    }
    if !s.exchanges.is_empty() { let m = s.month.0; s.exchanges.retain(|e| m <= e.deadlineM.0); }
}

/// value.ts portfolioMark(...).gav: every deed at its owned value, and every job in the ground at its budget.
pub fn portfolio_gav(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let mut gav = 0.0;
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &hs { gav += credit::owned_holding_value(s, &mut dv, p, &mut snap, h); }
    for d in s.developments.0.iter().map(|(_, d)| d) { gav += d.costTotal.0; }
    gav
}

/// sim.ts firmOverheadMonthly: last month's GAV at the one overhead formula, plus the development managers.
pub fn firm_overhead_monthly(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    let gav = match s.prevGav { Some(g) => g.0, None => portfolio_gav(s, p) };
    let n = s.developments.len() as f64;
    let pms = if n > 0.0 { (n / 3.0).ceil() } else { 0.0 };
    round((60_000.0 * s.econ.costIdx.0 + 0.0028 * gav) / 12.0) + firmbills::dev_team_cost_monthly(s, pms)
}

/// sim.ts chargeFirmMonth
pub fn charge_firm_month(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let ga = if s.spectator == Some(true) { 0.0 } else { firm_overhead_monthly(s, p) };
    s.cash = JsNum(s.cash.0 - ga);
    if ga != 0.0 && !ga.is_nan() { log_books(s, "ga", ga); }
    if s.month.0 % 12.0 == 6.0 {
        let m = s.month.0;
        let cut = s.holdings.0.iter().map(|(_, h)| h).filter(|h| h.planCutM.is_some_and(|c| m - c.0 <= 12.0)).count();
        if cut > 0 {
            let text = format!("Capital plan unfunded on {cut} building{} this year. Deferred maintenance: those buildings age faster.", if cut > 1 { "s" } else { "" });
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
        }
    }
    if s.cash.0 < 0.0 && !s.setup.as_ref().is_some_and(|g| g.sandbox) {
        let idx = s.econ.shortIndex.map_or(s.econ.indexRate.0, |v| v.0);
        let od = round(-s.cash.0 * (idx + 6.0) / 100.0 / 12.0);
        if od > 0.0 { s.cash = JsNum(s.cash.0 - od); log_books(s, "debtSvc", od); }
    }
    if s.cash.0 > 0.0 {
        let interest = round(firmbills::cash_interest_monthly(s, s.cash.0));
        if interest > 0.0 {
            s.cash = JsNum(s.cash.0 + interest);
            log_books(s, "interest", interest);
            s.depositInterestYr = Some(JsNum(or0(s.depositInterestYr) + interest));
        }
    }
}

/// sim.ts expireApproaches: an ask lapses on time (the record's life, the number's window) or on price.
pub fn expire_approaches(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let town = Town::new(s, p);
    let m = s.month.0;
    let keys: Vec<String> = s.approaches.keys().map(|k| k.to_string()).collect();
    for bbl in keys {
        let a = s.approaches.get(&bbl).unwrap().clone();
        if m > a.q.0 + 12.0 { s.approaches.remove(&bbl); continue; }
        // acquire.ts approachLive: the number is good through (askM ?? q) + CLOSE_WINDOW_M - 1
        if !a.refused && !(m <= a.askM.unwrap_or(a.q).0 + 3.0 - 1.0) { s.approaches.remove(&bbl); continue; }
        let ask = a.ask.map_or(0.0, |v| v.0);
        if a.refused || ask == 0.0 || ask.is_nan() { continue; }
        let Some(rec) = town.rec(s, &bbl) else { continue };
        let v = town.read(s, |lp, _, _| appraise::conveyed_value(s, lp, &rec, false, None));
        if v > 0.0 && ask < v * 0.85 {
            s.approaches.remove(&bbl);
            let text = format!("{}: owner withdrew their asking price (market moved).", rec.address);
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
        }
    }
}
