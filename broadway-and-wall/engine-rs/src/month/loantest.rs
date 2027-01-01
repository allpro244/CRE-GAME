//! THE NEXT LOAN TEST, READ AHEAD: what the lender will test in a coming month and what it would take, worked out on that
//! month's own figures by the month's own functions (playerloans.rs `tick_loan`). Read only.
//!
//! Coverage is tested on the last twelve months booked, so today's figure says too little when good months are about to
//! drop out of it: a paydown warned at $120K was $220K a month later. Here each month to the test is booked in turn, on the
//! leases as signed and today's rents and rates: free rent that ends and a tenant that has said it is leaving are in it,
//! a lease nobody has decided on is held.
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::credit as cr;
use super::playerloans as pl;
use super::streetmonth::DeskViews;

pub struct TestAhead {
    /// the month the lender first tests this loan from here on, whether it passes or not (None: not in the months read)
    pub first_m: Option<f64>,
    pub fails: Option<Fail>,
}
/// The first test it fails: `need` is what is paid to pass it, 0 where none is (the building loses money, or is worth less than its loans).
/// `also`: the other limit it is over, where `need` pays for both (whether coverage, what it reads, its limit). A card that
/// named the LTV alone, 92.5% of 92.0%, asked for $46K where that gap is $1K: the rest was a coverage test still failed.
pub struct Fail { pub dscr: bool, pub test_m: f64, pub need: f64, pub at: f64, pub limit: f64, pub also: Option<(bool, f64, f64)> }

/// The tests of the `within` months after this one, on the loan and the building as they stand.
/// `rate_up`: points on the benchmark of a loan that floats, for what a higher rate would make of the same test.
pub fn ahead(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h0: &Holding, within: f64, rate_up: f64) -> TestAhead {
    let mut out = TestAhead { first_m: None, fails: None };
    let Some(l0) = h0.loan.val() else { return out };
    let (min_dscr, max_ltv, ltv_on) = (l0.minDSCR.0, l0.maxLTV.0, pl::ltv_tested(l0));
    if !(min_dscr > 0.0) && !ltv_on { return out; }
    let now = s.month;
    let mark = if ltv_on { cr::owned_holding_value_from_rec(s, dv, rec, h0) } else { 0.0 };
    let mut h = h0.clone();
    if ltv_on {
        h.apprV = Some(JsNum(pl::lender_value(s, dv, rec, h0)));
        h.apprM = Some(h0.apprM.filter(|m| m.0 >= l0.originM.0).unwrap_or(l0.originM));
    }
    // (a coverage test failed and not cured stands until the next one)
    let mut standing = l0.dscrFail == Some(true);
    let mut m = now.0 + 1.0;
    while m <= now.0 + within {
        // (the reads below take the month from the state: it is put back before this returns)
        s.month = JsNum(m);
        h.tenants.retain(|t| t.nonRenewM.is_none() || t.endM.0 > m);
        for t in h.tenants.iter_mut() { if t.renewal.as_ref().is_some_and(|r| r.fromM.0 <= m) { *t = super::holding::renewed(t, m); } }
        let noi = JsNum(round(cr::owned_holding_noi_yr_from_rec(s, rec, &h) / 12.0));
        let trail = h.noi12.get_or_insert_with(Vec::new);
        trail.push(noi);
        if trail.len() > super::holdingsmonth::COVENANT_TRAIL_M { trail.remove(0); }
        if ltv_on && m - h.apprM.map_or(0.0, |a| a.0) >= 12.0 {
            // (a building's value is struck for the calendar year: from January on the lender reads the new one)
            let new_year = (m / 12.0).floor() > (now.0 / 12.0).floor();
            let mark = if new_year { round(cr::live_holding_value(s, dv, rec, &h)) } else { mark };
            h.apprV = Some(JsNum(round(pl::stepped(h.apprV.map(|a| a.0), mark))));
            h.apprM = Some(JsNum(m));
        }
        {
            let l = h.loan.val_mut().unwrap();
            if super::balloon::floats(l) {
                if l.cap.as_ref().is_some_and(|c| m >= c.expiresM.0) { l.cap = None; }
                l.ratePct = JsNum(pl::floating_rate(s, l, rate_up));
            }
            let paid = pl::scheduled_principal(l, m);
            l.balance = JsNum(max(0.0, l.balance.0 - paid));
        }
        let l = h.loan.val().unwrap().clone();
        let holiday = m < l.holidayUntilM.map_or(l.originM.0 + 12.0, |v| v.0);
        let d_test = !holiday && min_dscr > 0.0 && pl::tested_in(&l, m);
        let l_test = !holiday && ltv_on;
        if (d_test || l_test) && out.first_m.is_none() { out.first_m = Some(m); }
        // (a building that loses money pays nothing down, whichever limit it is over: read in every tested month, as the month does)
        let d = if min_dscr > 0.0 && (d_test || l_test) { pl::dscr(s, rec, &h) } else { None };
        let v = if l_test { pl::ltv(s, dv, rec, &h) } else { None };
        let (d_fail, l_fail) = (d_test && d.is_some_and(|d| d < min_dscr), v.is_some_and(|v| v > max_ltv));
        if d_test { standing = d_fail; }
        if d_fail || l_fail {
            let need = if d.is_some_and(|d| d < min_dscr && d <= 0.0) || pl::over_worth(s, dv, rec, &h).is_some() { 0.0 } else { pl::equity_cure_need(s, dv, rec, &h, standing) };
            let also = if d_fail { v.filter(|_| l_fail).map(|v| (false, v, max_ltv)) } else { d.filter(|d| standing && *d < min_dscr).map(|d| (true, d, min_dscr)) };
            out.fails = Some(Fail { also, dscr: d_fail, test_m: m, need, at: if d_fail { d.unwrap() } else { v.unwrap() }, limit: if d_fail { min_dscr } else { max_ltv } });
            break;
        }
        m += 1.0;
    }
    s.month = now;
    out
}
