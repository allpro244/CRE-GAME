//! A whole book bought on one cheque (portfoliosale.ts, tickPortfolios): rivalDebt.ts `financePackage` (the
//! package's debt spread across the deeds, each piece written by the desk that will take it). Its debt
//! is portfolio.rs `package_finance` (rivals.ts packageFinance, the listings port).
use crate::jsnum::{max, round};
use crate::state::types::*;
use super::rivaldebt;

/// rivalDebt.ts financePackage(s, r, total, items): the firm at `i`; each item is (bbl, value, noi, class, condition).
pub fn finance_package(s: &mut GameState, i: usize, total: f64, items: &[(&str, f64, f64, Option<&str>, Option<&str>)]) {
    if !(total > 0.0) || items.is_empty() { return; }
    // the one debt goes on the deeds as each can carry it, and by value where none can
    let most = rivaldebt::package_loans(s, &s.rivals[i].id, 1.0, &items.iter().map(|x| (x.1, x.2, x.3, x.4)).collect::<Vec<_>>());
    let by = |k: usize| if most.iter().any(|m| *m > 0.0) { most[k] } else { max(1.0, items[k].1) };
    let all: f64 = (0..items.len()).fold(0.0, |a, k| a + by(k));
    let shares: Vec<f64> = (0..items.len()).map(|k| by(k) / all).collect();
    for (&(bbl, v, noi, klass, condition), share) in items.iter().zip(shares) {
        let ask = rivaldebt::Ask { klass, stab: None, condition, opening: false, record: false, hold_yr: None };
        rivaldebt::originate_row(s, i, bbl, round(total * share), v, noi, ask, false);
    }
}
