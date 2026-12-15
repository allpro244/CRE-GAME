//! THE MONTH'S CLOSE (sim.ts `tickMonthSteps`, the inline body after `tickTalks`), piece by piece.
//!
//! First piece: the 1031 clock (sim.ts `closeExchanges`, actions.ts `exchangeTaxAtRisk`).

use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::demand::money;
use super::fund::log_books;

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
