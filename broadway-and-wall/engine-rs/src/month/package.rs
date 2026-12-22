//! A whole book bought on one cheque (portfoliosale.ts, tickPortfolios): rivalDebt.ts `financePackage` (the
//! package's debt spread across the deeds by value, each piece written by the desk that will take it). Its debt
//! is portfolio.rs `package_finance` (rivals.ts packageFinance, the listings port).
use crate::jsnum::{max, round};
use crate::state::types::*;
use super::rivaldebt;

/// rivalDebt.ts financePackage(s, r, total, items): the firm at `i`; each item is (bbl, value, noi, class, condition).
pub fn finance_package(s: &mut GameState, i: usize, total: f64, items: &[(&str, f64, f64, Option<&str>, Option<&str>)]) {
    let tv: f64 = items.iter().fold(0.0, |a, x| a + max(1.0, x.1));
    if !(total > 0.0) || !(tv > 0.0) { return; }
    for &(bbl, v, noi, klass, condition) in items {
        let ask = rivaldebt::Ask { klass, stab: None, condition, opening: false, record: false, hold_yr: None };
        rivaldebt::originate_row(s, i, bbl, round(total * max(1.0, v) / tv), v, noi, ask, false);
    }
}
