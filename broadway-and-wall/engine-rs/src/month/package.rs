//! A whole book bought on one cheque (portfoliosale.ts, tickPortfolios): rivals.ts `packageFinance` (the debt a
//! desk would write against the package's own in-place income at the buyer's leverage, and the equity) and
//! rivalDebt.ts `financePackage` (that debt spread across the deeds by value, each piece written by the desk that
//! will take it).
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use super::maturities::Town;
use super::{dealview, rivaldebt, room};

/// rivals.ts packageFinance(s, parcels, r, bbls, price): (debt, equity).
pub fn package_finance(s: &GameState, town: &Town, r: &Rival, bbls: &[String], price: f64) -> (f64, f64) {
    let mut noi = 0.0;
    let each = price / max(1.0, bbls.len() as f64);
    for b in bbls {
        let Some(rec) = town.rec(s, b) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { continue; }
        noi += max(0.0, room::in_place_noi(s, &rec, b, each));
    }
    // the desks size the squeeze themselves (acquisitionLoan)
    let debt = min(price, dealview::street_refi_proceeds(s, price, noi, room::deal_ltv_cap(s, r), None, None).principal);
    (debt, price - debt)
}

/// rivalDebt.ts financePackage(s, r, total, items): the firm at `i`; each item is (bbl, value, noi, class, condition).
pub fn finance_package(s: &mut GameState, i: usize, total: f64, items: &[(&str, f64, f64, Option<&str>, Option<&str>)]) {
    let tv: f64 = items.iter().fold(0.0, |a, x| a + max(1.0, x.1));
    if !(total > 0.0) || !(tv > 0.0) { return; }
    for &(bbl, v, noi, klass, condition) in items {
        let ask = rivaldebt::Ask { klass, stab: None, condition, opening: false, record: false };
        rivaldebt::originate_row(s, i, bbl, round(total * max(1.0, v) / tv), v, noi, ask, false);
    }
}
