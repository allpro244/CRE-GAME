//! What a lender tests on a competing firm's loan while it runs: the player's tests (playerloans.rs `coverage_test`,
//! `tick_loan`), by kind of lender, on the building's own last twelve months. A bank looks once a year, a private lender
//! every quarter, a bond loan's test only traps the building's spare rent, an insurer and the agency test nothing.
//!
//! The ways out are the player's too. The firm pays the loan down to where it passes, where its free cash covers that; or
//! the building's spare rent goes to the loan until two clean quarters have passed; after two years of breach the lender
//! opens a default file, and then the firm draws its line for the cure, or hands back a building that is worth less than
//! its loan and does not earn its payments. A loan kept current is never foreclosed on for a failed test.
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::maturities::Town;
use super::{balloon, devmonth, firmbills, firmops, playerloans as pl, quote, rivaldebt, workout};
use super::demand::money;
use super::tables as T;

fn signed(min_dscr: f64, max_ltv: f64) -> CityLoanTest {
    CityLoanTest { minDSCR: JsNum(min_dscr), maxLTV: JsNum(max_ltv), testM: None, trap: None, holidayUntilM: None, dscrFail: None, sweep: None, cleanQs: None, breachMs: None, noi12: None, apprV: None, apprM: None, swept: None }
}
/// The tests a loan of `total` is signed with: those the player's is (balloon.rs `originate`). No lender signs a loan that
/// fails its own test the day it closes, so where it lends past its sheet the limit is what it lent.
pub fn at_close(s: &GameState, product: &str, condition: Option<&str>, total: f64, rate_pct: f64, value: f64, noi_yr: f64) -> Option<CityLoanTest> {
    let p = quote::product_by_id(product)?;
    let (keeps, test_m) = balloon::coverage_kept(s, &p, condition, total, rate_pct, noi_yr);
    let mut t = signed(keeps, if pl::product_row(p.id).1 { max(p.max_ltv, total / max(1.0, value)) } else { 0.0 });
    t.testM = test_m;
    if pl::is_trap(s, &p) { t.trap = Some(true); }
    Some(t)
}
/// The construction lender's own loan running on: the player's terms on one (devmonth.rs `deliver`).
pub fn on_a_construction_loan(month: f64, debt: f64, value: f64) -> CityLoanTest {
    let (min_dscr, max_ltv, until) = devmonth::mini_perm_tests(month);
    let mut t = signed(min_dscr, max(max_ltv, debt / max(1.0, value)));
    t.testM = Some(JsNum(pl::BANK_TEST_M));
    t.holidayUntilM = Some(JsNum(until));
    t
}

/// A month's payment on a loan as it would stand at `balance`.
fn payment_at(x: &CityLoan, balance: f64, month: f64) -> f64 {
    let mut y = x.clone();
    y.balance = JsNum(balance);
    balance * x.ratePct.0 / 100.0 / 12.0 + firmbills::row_principal(&y, month, x.ratePct.0)
}
/// Whether a firm guaranteed the loan, by the product it is, as the player's are (tables.rs `PRODUCT_TERMS`); a construction
/// lender's own loan running on is not, as yours is not (devmonth.rs), and a loan on land always is. Read by its lender's tests here, by a building handed back or sold at foreclosure
/// (maturities.rs, auction.rs) and by the claims on a firm that fails (stress.rs).
pub(super) fn recourse(x: &CityLoan) -> bool { T::PRODUCT_TERMS.iter().find(|r| Some(r.0) == x.product.as_deref()).map_or(x.klass == "land", |r| r.1) }

/// What the firm pays down on one loan: its cash, and the loan smaller by it.
fn pay_loan(s: &mut GameState, i: usize, bbl: &str, amt: f64) {
    let Some(x) = s.cityLoans.as_mut().and_then(|l| l.get_mut(bbl)) else { return };
    let paid = min(amt, x.balance.0);
    rivaldebt::pay_on(x, paid);
    if x.balance.0 <= 0.0 { s.cityLoans.as_mut().unwrap().remove(bbl); }
    s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid);
    firmops::tag_rival_deed(s.month.0, &mut s.rivals[i], "borrowed", -paid, Some(bbl));
}

/// One firm's loans through the month's tests, after its payments and before the ones come due.
pub(super) fn month(s: &mut GameState, town: &Town, i: usize, mo: &super::firmend::Month, land_v: f64) {
    let m = s.month.0;
    let id = s.rivals[i].id.clone();
    let rows: Vec<String> = firmbills::held_rows(s, &s.rivals[i]).iter().filter(|x| x.test.is_some() && x.heldBy.is_none()).map(|x| x.bbl.clone()).collect();
    if rows.is_empty() { return; }
    // what the firm keeps back for its bills, noted as its month began (rivalsmonth.rs)
    let kept = s.monthReserve.as_ref().filter(|x| x.m.0 == m).and_then(|x| x.by.get(&id)).map_or(0.0, |v| v.0);
    // (its lender comes before its investors: the income it would send home is there to put a loan right)
    let reserve = max(0.0, kept - firmbills::Owing::of(s, &s.rivals[i], &firmbills::rows_of(s, &id)).home);
    let mut back: Vec<(String, String)> = Vec::new();
    let (by, by_row) = (firmbills::Along::default(), firmbills::Along::default());
    for bbl in rows {
        let (Some(&(_, v, _, cash_yr)), Some(x)) = (by.find(&mo.by, |b| &b.0, &bbl), workout::row_on(s, &id, &bbl).cloned()) else { continue };
        let pmt = by_row.find(&mo.by_row, |b| &b.0, &bbl).map_or(0.0, |b| b.1);
        let mut t = x.test.clone().unwrap();
        let (min_dscr, max_ltv, trap) = (t.minDSCR.0, t.maxLTV.0, t.trap == Some(true));
        if min_dscr > 0.0 {
            let n = t.noi12.get_or_insert_with(Vec::new);
            n.push(JsNum(round(cash_yr / 12.0)));
            if n.len() > super::holdingsmonth::COVENANT_TRAIL_M { n.remove(0); }
        }
        if max_ltv > 0.0 {
            // the lender's appraisal: the closing's, then once a year (playerloans.rs reappraise)
            let last = t.apprM.unwrap_or(x.originM).0;
            if t.apprV.is_none() { (t.apprV, t.apprM) = (Some(x.origValue), Some(x.originM)); }
            if m - last >= 12.0 { (t.apprV, t.apprM) = (Some(JsNum(round(pl::stepped(t.apprV.map(|a| a.0), v)))), Some(JsNum(m))); }
        }
        let income = t.noi12.as_ref().map_or(0.0, |n| n.iter().fold(0.0, |a, b| a + b.0) * 12.0 / n.len() as f64);
        let dscr = if min_dscr > 0.0 && pmt > 0.0 { Some(income / (pmt * 12.0)) } else { None };
        let appr = t.apprV.map_or(0.0, |a| a.0);
        let ltv = if max_ltv > 0.0 && appr > 0.0 { Some(x.balance.0 / appr) } else { None };
        let holiday = m < t.holidayUntilM.map_or(x.originM.0 + 12.0, |h| h.0);
        let swept_on = t.sweep == Some(true);
        let tested = min_dscr > 0.0 && pl::read_in(swept_on || t.dscrFail == Some(true), t.testM, m);
        if holiday || !(min_dscr > 0.0) { t.dscrFail = None; } else if tested { t.dscrFail = Some(dscr.is_some_and(|d| d < min_dscr)); }
        let d_fail = t.dscrFail == Some(true);
        let l_fail = !holiday && ltv.is_some_and(|l| l > max_ltv);
        let mut breached = d_fail || l_fail;

        // The cure: the paydown that passes. Free cash pays it, and the line too once there is a default file. Nobody pays
        // down a building worth less than its loan, and a bond loan's trap is no default to cure.
        let filed = t.breachMs.is_some_and(|b| pl::breach_opens_file(b.0));
        if breached && !trap && ((tested && d_fail) || l_fail || filed) && v > x.balance.0 && dscr.is_none_or(|d| d > 0.0) {
            let need = pl::cure_need(x.balance.0, &|b| payment_at(&x, b, m), if d_fail { Some((income, min_dscr)) } else { None }, if l_fail { Some((appr, max_ltv)) } else { None });
            let have = max(0.0, (s.rivals[i].cash.0 - reserve).floor());
            if filed && need > have {
                let draw = need - have;
                if workout::line_room(s, &s.rivals[i], mo.aum, mo.noi, land_v) >= draw { rivaldebt::draw_line(s, i, draw); }
            }
            if need > 0.0 && s.rivals[i].cash.0 - reserve >= need {
                pay_loan(s, i, &bbl, need);
                (t.sweep, t.dscrFail, t.breachMs, t.cleanQs, t.swept) = (None, None, None, None, None);
                breached = false;
                let text = format!("Paid {} down on a loan from {} to pass its test", money(need), x.lender);
                firmops::log_firm(s, &id, FirmMove::Event, text, Some(&bbl), Some(need));
            }
        }
        if breached {
            if !swept_on {
                let what = match dscr { Some(d) if d_fail => format!("income {}x the payments, {}x asked", fixed(d, 2), fixed(min_dscr, 2)), _ => format!("the loan {}% of the value, {}% allowed", round(100.0 * ltv.unwrap_or(0.0)), round(100.0 * max_ltv)) };
                firmops::log_firm(s, &id, FirmMove::Event, format!("Failed a loan test from {}: {what}. Spare rent now pays down the loan", x.lender), Some(&bbl), None);
            }
            let was = t.breachMs.map_or(0.0, |b| b.0);
            (t.sweep, t.cleanQs, t.breachMs) = (Some(true), None, Some(JsNum(was + 1.0)));
            // Owners give a building up where both hold: it is worth less than its loan, and it does not earn its payments
            // (Goldberg and Capone, "A Dynamic Double-Trigger Model of Multifamily Mortgage Default", Real Estate
            // Economics 30(1), 2002). A loan the firm stands behind it goes on paying.
            if pl::breach_opens_file(was + 1.0) && !trap && !recourse(&x) && v < x.balance.0 && dscr.is_some_and(|d| d < 1.0) {
                back.push((bbl.clone(), format!("The loan failed its tests for two years: {} owed on a building worth {}, which does not earn its payments.", money(x.balance.0), money(v))));
            }
        } else if t.sweep == Some(true) && pl::covenant_test_month(m) {
            // (a bond loan's trap opens a little over its test: playerloans.rs TRAP_OPENS_OVER)
            let clean = if trap && dscr.is_some_and(|d| d < min_dscr + pl::TRAP_OPENS_OVER) { 0.0 } else { t.cleanQs.map_or(0.0, |c| c.0) + 1.0 };
            t.cleanQs = Some(JsNum(clean));
            if clean >= 2.0 { (t.sweep, t.breachMs, t.cleanQs, t.swept) = (None, None, None, None); }
        }
        let spare = if t.sweep == Some(true) { min(max(0.0, round(cash_yr / 12.0 - pmt)), workout::row_on(s, &id, &bbl).map_or(0.0, |x| x.balance.0)) } else { 0.0 };
        t.swept = if spare > 0.0 { Some(JsNum(spare)) } else { None };
        if let Some(row) = s.cityLoans.as_mut().and_then(|l| l.get_mut(&bbl)) { row.test = Some(t); }
        if spare > 0.0 { pay_loan(s, i, &bbl, spare); }
    }
    rivaldebt::sync_debt(s, i);
    for (bbl, why) in back { super::maturities::deed_in_lieu(s, town, i, &why, Some(&bbl)); }
}
