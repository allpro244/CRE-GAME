//! A whole book bought on one cheque (portfoliosale.ts, tickPortfolios): rivalDebt.ts `financePackage` (the
//! package's debt spread across the deeds, each piece written by the desk that will take it). Its debt
//! is portfolio.rs `package_finance` (rivals.ts packageFinance, the listings port).
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::rivaldebt;

/// rivalDebt.ts financePackage(s, r, total, items): the firm at `i`; each item is (bbl, value, noi, class, what a lender reads of it).
pub fn finance_package(s: &mut GameState, i: usize, total: f64, items: &[(&str, f64, f64, Option<&str>, super::quote::Reading)]) {
    if !(total > 0.0) || items.is_empty() { return; }
    // the one debt goes on the deeds as each can carry it, and by value where none can
    let paid = items.iter().fold(-total, |a, x| a + super::closing::taken(s, x.1));
    let most = rivaldebt::package_loans(s, &s.rivals[i].id, 1.0, paid, &items.iter().map(|x| (x.1, x.2, x.3, x.4)).collect::<Vec<_>>());
    let by = |k: usize| if most.iter().any(|m| *m > 0.0) { most[k] } else { max(1.0, items[k].1) };
    let all: f64 = (0..items.len()).fold(0.0, |a, k| a + by(k));
    let shares: Vec<f64> = (0..items.len()).map(|k| by(k) / all).collect();
    for (&(bbl, v, noi, klass, read), share) in items.iter().zip(shares) {
        let ask = rivaldebt::Ask { klass, read, uses: Some(round(total * share)), ..Default::default() };
        let part = round(total * share);
        let short = part - rivaldebt::originate_row(s, i, bbl, part, v, noi, ask, false);
        // (what no lender will write of it, the firm finds)
        if short > 0.0 {
            let month = s.month.0;
            let r = &mut s.rivals[i];
            r.cash = JsNum(r.cash.0 - short);
            super::firmops::tag_rival_deed(month, r, "bought", short, Some(bbl));
        }
    }
    if s.rivals[i].cash.0 < 0.0 { let top = super::cityjobs::line_draw_for(s, i, 0.0); if top > 0.0 { rivaldebt::draw_line(s, i, top); } }
}
