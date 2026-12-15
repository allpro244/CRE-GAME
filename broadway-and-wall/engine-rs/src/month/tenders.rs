//! THE TENDER A JOB'S SIZE IS EXPECTED TO DRAW (contractors.ts `strikeExpectedTenders`, `expectedTenders`,
//! `expectedLowest`; RUST_PORT_PLAN.md phase 3 item 5): struck once a month as the month closes, on the books the
//! desk quotes against until the next month; every residual's hard cost reads it (`econ.tenderExp`).
use crate::jsnum::{max, min};
use crate::state::types::*;
use crate::state::JsNum;
use super::contractors as gc;
use super::tables as tb;

/// contractors.ts EXP_LOADS: the job sizes the expected tender is struck at, in typical jobs.
const EXP_LOADS: [f64; 13] = [0.05, 0.1, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 5.0, 8.0, 12.0, 20.0];

/// expectedLowest: E[min_i X_i], X_i ~ N(a_i, BID_SD^2), by the trapezoid over 140 steps.
fn expected_lowest(means: &[f64]) -> f64 {
    if means.is_empty() { return f64::NAN; }
    let m0 = means.iter().fold(f64::INFINITY, |a, b| min(a, *b));
    let (lo, hi) = (m0 - 7.0 * tb::BID_SD, m0 + 7.0 * tb::BID_SD);
    let n = 140;
    let dx = (hi - lo) / n as f64;
    let mut area = 0.0;
    for k in 0..=n {
        let x = lo + k as f64 * dx;
        let mut surv = 1.0;
        for a in means { surv *= 1.0 - super::mind::norm_cdf((x - a) / tb::BID_SD); }
        area += (if k == 0 || k == n { 0.5 } else { 1.0 }) * surv;
    }
    lo + area * dx
}

/// contractors.ts strikeExpectedTenders: nothing before the contractors have a book.
pub fn strike_expected_tenders(s: &mut GameState) {
    let Some(b) = s.econ.gcs.as_ref() else { return };
    let (cap, unit) = (gc::workforce(s), gc::crew_month_value(s));
    let live: Vec<&Contractor> = b.firms.iter().filter(|f| f.failedM.is_none()).collect();
    let booked = gc::backlogs(s);
    let funded = b.funded == Some(true);
    let markup: Vec<JsNum> = EXP_LOADS.iter().map(|&load| {
        let mut means: Vec<f64> = live.iter()
            .filter(|f| !funded || (gc::booked_of(&booked, f.id.0).unwrap_or(0.0) + load) * unit * tb::JOB_MONTHS <= tb::BOND_MULT * max(0.0, f.cash.0))
            .map(|f| tb::OHP + tb::BID_SLOPE * ((gc::booked_of(&booked, f.id.0).unwrap_or(0.0) + load) / max(1e-6, f.share.0 * cap) - 1.0)).collect();
        means.push(tb::OHP + tb::TRAVEL + tb::SITE_TEAM_TRAVEL / max(1e-6, load));
        JsNum(expected_lowest(&means))
    }).collect();
    s.econ.tenderExp = Some(EconTenderExp { loads: EXP_LOADS.iter().map(|x| JsNum(*x)).collect(), markup });
}

/// acquire.ts reconcileContracts: a negotiation or contract on a listing that came off the market before closing is
/// void, its earnest money returned (talks off the market, and deeds already the player's, stand).
pub fn reconcile_contracts(s: &mut GameState) {
    let Some(talks) = s.talks.as_ref() else { return };
    let gone: Vec<String> = talks.0.iter().filter(|(_, t)| t.offMarket != Some(true) && s.holdings.get(&t.bbl).is_none() && !s.listings.iter().any(|l| l.bbl == t.bbl))
        .map(|(_, t)| t.bbl.clone()).collect();
    for bbl in gone {
        let addr = super::lots::with_parcels(|p| p.get(&bbl).map(|r| r.address.clone())).unwrap_or_else(|| bbl.clone());
        super::demand::void_contract(s, &bbl, &format!("{addr} withdrawn before closing; contract void"));
    }
    if s.talks.as_ref().is_some_and(|t| t.is_empty()) { s.talks = None; }
}
