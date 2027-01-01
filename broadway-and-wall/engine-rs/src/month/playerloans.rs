//! The player's loans, a month of one (debt.ts `tickLoan`, `serviceMezz`): a filed loan's
//! default interest, the floating coupon through its cap, the payment re-cut, the lender's
//! annual appraisal (`reappraise`), the quarter-end coverage test on the trailing twelve
//! months and the LTV test on the appraisal (`dscr`, `ltv`, `covenantNoiYr`), the equity cure
//! from cash (`equityCureNeed`), the cash sweep, the workout desk after two years of breach,
//! arrears and their file (workout.ts `openWorkout`), the mezz's coupon and its balloon.
//!
//! The senior's balloon (`settle_maturity`): renewed by the desk the ladder picks (balloon.rs), a smaller
//! loan and the gap paid, retired from cash, or a workout file.
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::credit as cr;
use super::demand::money;
use super::lots::TownSnap;
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{balloon, fund, pricing, rivaldebt, signing};
use super::econ::month_label;

const COVENANT_TEST_EVERY_M: f64 = 3.0;
const APPRAISAL_ALPHA: f64 = 0.4;
/// workout.ts NOTICE_M: the cure period
const NOTICE_M: f64 = 6.0;
/// DEFAULT INTEREST: what a loan in default costs over its own rate, points. Loan agreements filed with the SEC set the
/// default rate at "four percent (4%) above the Interest Rate" [S, each opened: Barclays on a New York office tower
/// (2017), Bank of America, Barclays and Morgan Stanley on hotels (2018), MetLife on one (2016), JPMorgan on a retail
/// portfolio (2021)]; in the one court case found the trial court cut a higher rate to three points, and it stood on appeal. It
/// was 2 here, 15% on the payment there and 1% of the balance somewhere else, each made up.
/// https://www.sec.gov/Archives/edgar/data/1595527/000159552717000007/arcnycr0331201710-qex101.htm
/// https://www.sec.gov/Archives/edgar/data/1232582/000110465918040855/a18-15496_1ex10d11.htm
/// https://www.sec.gov/Archives/edgar/data/1473078/000147307816000063/chsp-20160630xex101.htm
/// https://www.sec.gov/Archives/edgar/data/1498547/000149854721000035/jpm_cimretailportfolio-loa.htm
/// https://corporate.findlaw.com/litigation-disputes/supreme-court-approves-late-charge-default-interest-rate.html
pub(super) const DEFAULT_RATE_OVER: f64 = 4.0;
/// A month of it on what is owed, for whoever owes it: you, a firm, a private owner. It runs from the third missed payment
/// (tables.rs `DEFAULT_DPD_M`), or from the date the loan fell due and was not repaid, until the default is over.
pub fn default_interest(balance: f64) -> f64 { round(balance * DEFAULT_RATE_OVER / 100.0 / 12.0) }
/// A month's interest once the lender has filed, when no payment is taken: the loan's own rate and the default interest.
pub(super) fn filed_interest(balance: f64, rate_pct: f64) -> f64 { round(balance * rate_pct / 100.0 / 12.0) + default_interest(balance) }
const CORDAGE: &str = "Cordage Debt Partners";

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn fx(x: f64, d: u32) -> String { crate::fmt::to_fixed(x, d) }
fn ns(x: f64) -> String { crate::fmt::number_to_string(x) }
fn or(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }

/// debt.ts productById over PRODUCTS and INTERNAL_PRODUCTS: (lender, ltvMaintenance)
pub(super) fn product_row(id: &str) -> (&'static str, bool) {
    let r = T::LOAN_PRODUCT_ROWS.iter().find(|r| r.0 == id).unwrap_or(&T::LOAN_PRODUCT_ROWS[0]);
    (r.1, r.2)
}
/// debt.ts productById(id).lender
pub fn product_lender(id: &str) -> &'static str { product_row(id).0 }
/// debt.ts loanLender
pub fn loan_lender(l: &Loan) -> String { l.holder.clone().unwrap_or_else(|| product_row(&l.product).0.to_string()) }
/// The loan on a building as the lender it is paid off to reads it: (who, how much of its own comes back).
pub fn owed_on(s: &GameState, h: &Holding) -> Option<(String, f64, f64)> {
    let l = h.loan.val()?;
    let back = super::rivaldebt::kept(l.balance.0, l.share);
    let trouble = l.sweep || l.arrearsMs.is_some_and(|m| m.0 > 0.0) || s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some());
    Some((loan_lender(l), back, if trouble { back } else { 0.0 }))
}
/// debt.ts ltvTested
pub fn ltv_tested(l: &Loan) -> bool { product_row(&l.product).1 }
/// debt.ts covenantTestMonth: Mar, Jun, Sep, Dec
pub fn covenant_test_month(m: f64) -> bool { m % COVENANT_TEST_EVERY_M == COVENANT_TEST_EVERY_M - 1.0 }

/// A bank tests a property loan once a year, on the year's income.
/// https://www.sec.gov/Archives/edgar/data/1037390/000103739019000079/c390-20191220ex1018fc536.htm
/// https://www.sec.gov/Archives/edgar/data/1036188/000114036112028840/ex10_1.htm
pub const BANK_TEST_M: f64 = 12.0;
/// A bond loan's trap sits a quarter turn under the coverage it closed at, between 1.10 and 1.20, and opens again once
/// coverage has stood 0.05 over it for two quarters.
/// https://www.sec.gov/Archives/edgar/data/2063020/000153949725001282/n5034_x2-premktts.htm
const TRAP_UNDER: f64 = 0.25;
const TRAP_AT: (f64, f64) = (1.10, 1.20);
pub const TRAP_OPENS_OVER: f64 = 0.05;
/// The coverage a new loan must keep, and the months between tests (None: every quarter). A bank holds it to its usual
/// minimum (First Harbor a little under it, KEPT_DSCR), or to the level it was made at where that is lower. An insurer or the
/// agency tests nothing once it has closed: a judgement with no source of its own (their loans here have no recourse and no
/// reserves to call on). No loan is asked for more than it had the day it closed (`at_close`, 0 where there is no loan yet):
/// 107 of 288 bridge loans were already under the coverage they had to keep, and paid for it at their first test.
pub fn coverage_test(s: &GameState, product: &super::quote::Product, agreed: f64, at_close: f64) -> (f64, Option<JsNum>) {
    let kind = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == product.lender).map(|l| l.kind);
    // (rounded down: a level of 0.87x failed a loan that closed at 0.867x)
    let kept = |x: f64| if at_close > 0.0 { min(fixed(x, 2), (at_close * 100.0).floor() / 100.0) } else { fixed(x, 2) };
    match kind {
        Some(LenderKind::Life | LenderKind::Agency) => (0.0, None),
        Some(LenderKind::Conduit) => (kept(max(TRAP_AT.0, min(TRAP_AT.1, at_close - TRAP_UNDER))), None),
        Some(LenderKind::Bank) => (kept(min(agreed, T::get(T::KEPT_DSCR, product.id).unwrap_or(agreed))), Some(JsNum(BANK_TEST_M))),
        _ => (kept(agreed), None),
    }
}
/// A bond loan's coverage test only keeps the building's spare cash, which here pays down the loan: failing it is no
/// default, however long it lasts. A loan signed before this rule keeps the test it was signed with.
fn cash_trap(l: &Loan) -> bool { l.trap == Some(true) }
pub fn is_trap(s: &GameState, product: &super::quote::Product) -> bool {
    s.lenders.as_deref().unwrap_or(&[]).iter().any(|l| l.name == product.lender && l.kind == LenderKind::Conduit)
}
/// The coverage at which a sweep in force ends: the test, and a bond loan's a little over it.
pub fn sweep_ends_at(l: &Loan) -> f64 { l.minDSCR.0 + if cash_trap(l) { TRAP_OPENS_OVER } else { 0.0 } }
/// Whether this loan's coverage is tested in month `m`. One that failed is read every quarter until it passes.
pub(super) fn tested_in(l: &Loan, m: f64) -> bool { read_in(l.sweep || l.dscrFail == Some(true), l.testM, m) }
/// Two years in breach: the lender opens a default file.
pub(super) fn breach_opens_file(months: f64) -> bool { months >= 24.0 }
/// tested_in on the terms alone, for a firm's loan too: `failed` where it is failing, `every` the months between tests.
pub(super) fn read_in(failed: bool, every: Option<JsNum>, m: f64) -> bool {
    covenant_test_month(m) && (failed || every.is_none_or(|e| m % e.0 == e.0 - 1.0))
}

/// types.ts logPrincipal
pub fn log_principal(s: &mut GameState, delta: f64, bbl: &str) {
    if delta != 0.0 && delta.is_finite() { fund::log_books_deed(s, "borrowed", delta, bbl, false); }
}
fn has_file(s: &GameState, bbl: &str) -> bool { s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some()) }
/// THE FIRST LENDER DOES NOT WAIT FOR THE SECOND ONE'S DEFAULT. A building has one file, and the mezzanine lender's kept the
/// mortgage's own out: four payments were missed on it with no notice. A mezzanine lender stands still while the
/// mortgage is in default, as the agreement between the two has it, so the mortgage's file takes the place of its notice.
/// Once it has filed to foreclose, its auction settles both loans (auction.rs sell_yours), and the mortgage waits for that.
fn first_may_open(s: &GameState, bbl: &str) -> bool {
    s.workouts.as_ref().and_then(|w| w.get(bbl)).is_none_or(|w| w.junior == Some(true) && w.stage != WorkoutStage::Foreclosure)
}

/// workout.ts openWorkout
pub fn open_workout(s: &mut GameState, bbl: &str, cause: WorkoutCause, cure: f64, junior: bool) {
    if has_file(s, bbl) && (junior || !first_may_open(s, bbl)) { return; }
    let Some(h) = s.holdings.get(bbl) else { return };
    let loan = h.loan.val();
    let mezz = h.mezz.as_ref().and_then(|m| m.val());
    if loan.is_none() && !mezz.is_some_and(|m| m.balance.0 > 0.0) { return; }
    let lender = match loan {
        Some(l) if !(junior && mezz.is_some()) => loan_lender(l),
        _ => mezz.unwrap().holder.clone().unwrap_or_else(|| CORDAGE.to_string()),
    };
    let w = Workout {
        bbl: bbl.to_string(), lender: lender.clone(), startM: s.month, stage: WorkoutStage::Notice, cause,
        junior: if junior && mezz.is_some() { Some(true) } else { None },
        cure: JsNum(round(cure)), decideM: JsNum(s.month.0 + NOTICE_M), asks: JsNum(0.0),
        servicing: None, servicedMs: None, missedMs: JsNum(0.0), saleM: None, wasSaleM: None, accrued: None,
    };
    // (the interest its default ran up is owed on the mezzanine loan still, once its file has made way for the mortgage's)
    let ran_up = s.workouts.as_ref().and_then(|w| w.get(bbl)).and_then(|w| w.accrued).map_or(0.0, |v| v.0);
    if ran_up > 0.0 { if let Some(Nullable::Val(m)) = s.holdings.get_mut(bbl).and_then(|h| h.mezz.as_mut()) { miss_payment(m, ran_up); } }
    s.workouts.get_or_insert_with(JsMap::new).set(bbl, w);
    sync_file_due(s, bbl);
}
/// A payment that was not made. What was due stays owed: it goes on the balance, as a private owner's and the
/// facility's unpaid interest does, and on what the borrower is behind, which is what the default file asks for.
pub(super) fn miss_payment(l: &mut Loan, due: f64) {
    l.balance = JsNum(l.balance.0 + due);
    l.pastDue = Some(JsNum(or(l.pastDue, 0.0) + due));
}
/// Money paid on the missed payments comes off both.
pub(crate) fn pay_past_due(l: &mut Loan, paid: f64) {
    let cut = min(paid, or(l.pastDue, 0.0));
    if !(cut > 0.0) { return; }
    l.balance = JsNum(max(0.0, l.balance.0 - cut));
    let left = or(l.pastDue, 0.0) - cut;
    l.pastDue = if left > 0.0 { Some(JsNum(left)) } else { None };
}
/// The missed payments of a loan with no default file yet, paid as soon as the money for them is there on top of `also`
/// (the rest of the month's payment). Until then the borrower stays as many months behind as he was: a payment that
/// arrives pays the oldest one owed. True once he owes none.
#[allow(clippy::too_many_arguments)]
fn catch_up(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, addr: &str, junior: bool, also: f64) -> bool {
    let l = if junior { mezz_mut(s, bbl).clone() } else { loan_of(s, bbl) };
    let behind = or(l.pastDue, 0.0);
    if !(behind > 0.0) { return true; }
    // (its own file asks for them; the other loan's does not)
    if let Some(w) = s.workouts.as_ref().and_then(|w| w.get(bbl)) {
        if (w.junior == Some(true)) == junior { return true; }
        // (with the other loan in default, money goes in only where that default would be paid too: playerworkout.rs auto_cure_if_funded)
        if s.noAutoCure == Some(true) { return false; }
        let (h, rec) = (holding(s, bbl), super::lots::resolve_rec(p, s, snap, bbl));
        if rec.is_some_and(|rec| over_worth(s, dv, &rec, &h).is_some()) { return false; }
    }
    if cr::fundable_on(s, dv, p, snap, true, bbl) < behind + also { return false; }
    let paid = cr::pay_on(s, dv, p, snap, behind, true, bbl);
    fund::log_books_deed(s, "debtSvc", paid, bbl, false);
    pay_past_due(if junior { mezz_mut(s, bbl) } else { loan_mut(s, bbl) }, paid);
    let to = if junior { l.holder.clone().unwrap_or_else(|| CORDAGE.to_string()) } else { loan_lender(&l) };
    news(s, NewsItemKind::Info, format!("Missed payments made up · {addr}: {} to {to}. The {}loan is current.", money(paid), if junior { "mezzanine " } else { "" }));
    true
}
/// What the open default file asks on top of the balance, written on the loan it is about, so that every way of paying
/// the loan off (by hand, a new loan, a sale) costs what curing the default does.
pub fn sync_file_due(s: &mut GameState, bbl: &str) {
    let file = s.workouts.as_ref().and_then(|w| w.get(bbl)).map(|w| (w.junior == Some(true), w.cause, w.accrued));
    let Some(h) = s.holdings.get_mut(bbl) else { return };
    let put = |l: Option<&mut Loan>, junior: bool| {
        let Some(l) = l else { return };
        let due = match file {
            Some((j, cause, accrued)) if j == junior => if cause == WorkoutCause::Balloon { balloon_cure(l.balance.0, accrued) - round(l.balance.0) } else { or(accrued, 0.0) },
            _ => 0.0,
        };
        l.fileDue = if due > 0.0 { Some(JsNum(due)) } else { None };
    };
    put(h.loan.val_mut(), false);
    put(h.mezz.as_mut().and_then(|m| m.val_mut()), true);
}
/// workout.ts balloonCure: a loan past its date is cleared by what is owed on it, and the default interest it ran up.
pub fn balloon_cure(balance: f64, accrued: Option<JsNum>) -> f64 { round(balance + or(accrued, 0.0)) }

fn holding(s: &GameState, bbl: &str) -> Holding { s.holdings.get(bbl).unwrap().clone() }
fn loan_mut<'a>(s: &'a mut GameState, bbl: &str) -> &'a mut Loan { s.holdings.get_mut(bbl).unwrap().loan.val_mut().unwrap() }
fn loan_of(s: &GameState, bbl: &str) -> Loan { s.holdings.get(bbl).unwrap().loan.val().unwrap().clone() }
fn mezz_mut<'a>(s: &'a mut GameState, bbl: &str) -> &'a mut Loan { s.holdings.get_mut(bbl).unwrap().mezz.as_mut().unwrap().val_mut().unwrap() }

/// debt.ts dscr
pub fn dscr(s: &GameState, rec: &ParcelRecord, h: &Holding) -> Option<f64> {
    let l = h.loan.val()?;
    let ds = l.monthlyPmt.0 * 12.0;
    if ds <= 0.0 { return None; }
    Some(cr::covenant_noi_yr(s, rec, h) / ds)
}
/// debt.ts lenderValue: the lender's appraisal, else the deed's value
pub fn lender_value(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> f64 {
    // between a closing and the month's first look at the loan, the lender's figure is the one it lent on (reappraise)
    if let Some(l) = h.loan.val() {
        if h.apprM.is_none_or(|m| m.0 < l.originM.0) { if let Some(v) = l.origValue { return round(v.0); } }
    }
    match h.apprV { Some(v) => v.0, None => cr::owned_holding_value_from_rec(s, dv, rec, h) }
}
/// debt.ts ltv
pub fn ltv(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> Option<f64> {
    let bal = h.loan.val()?.balance.0;
    let v = lender_value(s, dv, rec, h);
    if v > 0.0 { Some(bal / v) } else { None }
}
/// The yearly appraisal's step from the last one (`last`) towards today's value (`mark`); the first is today's value.
pub(super) fn stepped(last: Option<f64>, mark: f64) -> f64 { match last { None => mark, Some(a) => APPRAISAL_ALPHA * mark + (1.0 - APPRAISAL_ALPHA) * a } }
/// What the lender's next yearly appraisal would come to at today's value (read only: the loan to value warning).
pub fn next_lender_value(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> f64 {
    let last = lender_value(s, dv, rec, h);
    round(stepped(Some(last), cr::owned_holding_value_from_rec(s, dv, rec, h)))
}
/// debt.ts reappraise: at every closing, then once a year, smoothed
pub(super) fn reappraise(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, bbl: &str) {
    let h = holding(s, bbl);
    if let Some(l) = h.loan.val() {
        if h.apprM.is_none_or(|m| m.0 < l.originM.0) {
            let v = match l.origValue { Some(v) => v.0, None => cr::owned_holding_value_from_rec(s, dv, rec, &h) };
            let hm = s.holdings.get_mut(bbl).unwrap();
            hm.apprV = Some(JsNum(round(v)));
            hm.apprM = Some(l.originM);
            return;
        }
    }
    if h.apprM.is_some_and(|m| s.month.0 - m.0 < 12.0) { return; }
    let mark = cr::owned_holding_value_from_rec(s, dv, rec, &h);
    let v = stepped(h.apprV.map(|a| a.0), mark);
    let m = s.month;
    let hm = s.holdings.get_mut(bbl).unwrap();
    hm.apprV = Some(JsNum(round(v)));
    hm.apprM = Some(m);
}
/// What is paid off a loan so that it passes the tests it failed, in whole dollars. `pmt_of` is the payment on a balance
/// as the lender works it out, which is in whole dollars too: a cure sized on the ratio alone lands a dollar of
/// payment short, and fails the test it was paid to pass. `noi`: (the year's income, the coverage asked), where
/// coverage failed. `value`: (the appraisal, the most the loan may be of it), where loan to value did.
pub fn cure_need(bal: f64, pmt_of: &dyn Fn(f64) -> f64, noi: Option<(f64, f64)>, value: Option<(f64, f64)>) -> f64 {
    let passes = |b: f64| {
        let ds = pmt_of(b) * 12.0;
        noi.is_none_or(|(n, m)| ds <= 0.0 || n / ds >= m) && value.is_none_or(|(v, m)| b / v <= m)
    };
    let mut target = bal;
    if let Some((n, m)) = noi {
        // the largest whole payment the income covers, and the balance it carries
        let per_dollar = pmt_of(1e12) / 1e12;
        if per_dollar > 0.0 { target = min(target, (n / (12.0 * m)).floor() / per_dollar); }
    }
    if let Some((v, m)) = value { target = min(target, m * v); }
    let mut need = max(0.0, (bal - max(0.0, target)).ceil());
    // the last dollar of rounding, on the loan as it would then stand
    while need < bal && !passes(bal - need) { need += 1.0; }
    need
}
/// debt.ts equityCureNeed (`coverage: false` cures only the LTV leg)
pub fn equity_cure_need(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding, coverage: bool) -> f64 {
    let Some(loan) = h.loan.val() else { return 0.0 };
    let (min_dscr, max_ltv, month) = (loan.minDSCR.0, loan.maxLTV.0, s.month.0);
    let d = if min_dscr > 0.0 && coverage { dscr(s, rec, h) } else { None };
    let l = if ltv_tested(loan) { ltv(s, dv, rec, h) } else { None };
    let noi = d.filter(|d| *d < min_dscr && *d > 0.0).map(|_| (cr::covenant_noi_yr(s, rec, h), min_dscr));
    let value = lender_value(s, dv, rec, h);
    let value = l.filter(|l| *l > max_ltv && value > 0.0).map(|_| (value, max_ltv));
    if noi.is_none() && value.is_none() { return 0.0; }
    cure_need(loan.balance.0, &|b| signing::tested_payment_on(loan, b, month), noi, value)
}

/// What a covenant default asks for: the paydown that passes the tests the loan fails today, and no more. A building that
/// earns nothing passes its coverage test on no loan at all, so there it is the balance. What was missed is in it.
pub fn covenant_cure(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> f64 {
    let Some(l) = h.loan.val() else { return 0.0 };
    let (bal, behind) = (round(l.balance.0), or(l.pastDue, 0.0));
    if earns_nothing(s, rec, h) { return bal; }
    max(equity_cure_need(s, dv, rec, h, true), behind)
}
/// The loan is tested on coverage, and the building's year of income is nothing or less.
pub fn earns_nothing(s: &GameState, rec: &ParcelRecord, h: &Holding) -> bool {
    h.loan.val().is_some_and(|l| l.minDSCR.0 > 0.0) && dscr(s, rec, h).is_some_and(|d| d <= 0.0)
}

/// A floating coupon at today's benchmark and `up` points more, through its cap.
pub(super) fn floating_rate(s: &GameState, l: &Loan, up: f64) -> f64 {
    let idx = up + if l.bench == Some(LoanBench::Short) { pricing::short_index_of(&s.econ) } else { s.econ.indexRate.0 };
    let eff = match &l.cap { Some(c) => min(idx, c.strike.0), None => idx };
    fixed(eff + l.spread.0, 2)
}

// The balance is carried from the preceding month. In particular the last
// IO instalment is due on ioUntilM, even when it is the balloon month.
pub(super) fn scheduled_principal(loan: &mut Loan, due: f64) -> f64 {
    signing::recast_payment(loan, due - 1.0);
    if due <= loan.ioUntilM.0 { return 0.0; }
    let interest = (loan.balance.0 * loan.ratePct.0) / 100.0 / 12.0;
    max(0.0, min(loan.balance.0, loan.monthlyPmt.0 - interest))
}

/// THE NEXT CAP on a floating loan whose cap has run out, at that day's price (ratecap.rs), from cash and then the line. With
/// neither the loan floats uncapped, and it is asked again next month.
fn next_cap(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, addr: &str, ran_out: bool) {
    loan_mut(s, bbl).cap = None;
    let Some((cost, cap)) = super::ratecap::next_of(s, &loan_of(s, bbl)) else { return };
    if cr::fundable_on(s, dv, p, snap, true, bbl) < cost {
        if ran_out { news(s, NewsItemKind::Warn, format!("Rate cap expired · {addr}. The next one costs {}, more than your cash and available credit. The loan floats uncapped.", money(cost))); }
        return;
    }
    if cost > 0.0 {
        cr::fund_and_book(s, dv, p, snap, cost, "debtSvc", true, Some(bbl));
        news(s, NewsItemKind::Info, format!("Rate cap renewed · {addr} · {}% strike until {} · {}.", fx(cap.strike.0, 2), super::econ::month_label(cap.expiresM.0), money(cost)));
    }
    loan_mut(s, bbl).cap = Some(cap);
}

/// debt.ts tickLoan: the cash the loan takes this month; `swept` gains the part that was a sweep's prepayment
#[allow(clippy::too_many_arguments)]
pub fn tick_loan(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: Option<&ParcelRecord>, bbl: &str, asset_cf: f64, swept: &mut f64) -> f64 {
    let Some(rec) = rec else { return 0.0 };
    let addr = rec.address.clone();
    {
        let h = s.holdings.get(bbl).unwrap();
        if h.loan.val().is_none() {
            let mz = h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0);
            return if mz { service_mezz(s, dv, p, snap, rec, bbl, asset_cf, swept) } else { 0.0 };
        }
    }
    let q = s.month.0;
    reappraise(s, dv, rec, bbl);

    if let Some(w) = s.workouts.as_ref().and_then(|w| w.get(bbl)) {
        if w.stage == WorkoutStage::Foreclosure && w.junior != Some(true) {
            let l = loan_of(s, bbl);
            let w = s.workouts.as_mut().unwrap().get_mut(bbl).unwrap();
            w.accrued = Some(JsNum(or(w.accrued, 0.0) + filed_interest(l.balance.0, l.ratePct.0)));
            sync_file_due(s, bbl);
            return 0.0;
        }
    }
    {
        let l = loan_of(s, bbl);
        if balloon::floats(&l) {
            let ran_out = l.cap.as_ref().is_some_and(|c| q >= c.expiresM.0);
            if ran_out || l.cap.is_none() { next_cap(s, dv, p, snap, bbl, &addr, ran_out); }
            loan_mut(s, bbl).ratePct = JsNum(floating_rate(s, &loan_of(s, bbl), 0.0));
        }
    }
    let principal_pay = scheduled_principal(loan_mut(s, bbl), q);
    let l = loan_of(s, bbl);
    let lender = loan_lender(&l);
    loan_mut(s, bbl).balance = JsNum(max(0.0, l.balance.0 - principal_pay));
    let mut cash_out = l.monthlyPmt.0;

    let holiday = q < l.holidayUntilM.map_or(l.originM.0 + 12.0, |v| v.0);
    let min_dscr = l.minDSCR.0;
    let max_ltv = l.maxLTV.0;
    let h = holding(s, bbl);
    let d = if min_dscr > 0.0 { dscr(s, rec, &h) } else { None };
    let lv = if ltv_tested(&l) { ltv(s, dv, rec, &h) } else { None };
    let d_test = min_dscr > 0.0 && tested_in(&l, q);
    {
        let lm = loan_mut(s, bbl);
        if holiday || !(min_dscr > 0.0) { lm.dscrFail = None; }
        else if d_test { lm.dscrFail = Some(d.is_some_and(|d| d < min_dscr)); }
    }
    let d_fail = loan_of(s, bbl).dscrFail == Some(true);
    let l_fail = !holiday && lv.is_some_and(|v| v > max_ltv);
    let mut breached = d_fail || l_fail;

    let uncurable = d.is_some_and(|d| d < min_dscr && d <= 0.0);
    // The firm cures by itself only where the player has not asked to be asked, and only where its cash and then its line of
    // credit pass the test (a sponsor draws its revolver for a cure as for any other bill, and what is drawn early is swept
    // back at month end, so a line kept for it paid nothing): money that leaves the loan in breach buys nothing, and the sweep starts either way.
    let mut cash_short = None;
    let failed = ((d_test && d_fail) || l_fail) && !uncurable && s.noAutoCure != Some(true);
    let over = if failed { over_worth(s, dv, rec, &h) } else { None };
    if failed && over.is_none() {
        let need = equity_cure_need(s, dv, rec, &h, d_fail);
        let have = cr::fundable_on(s, dv, p, snap, true, bbl);
        if need > 0.0 && have < need { cash_short = Some((need, have)); }
        else if need > 0.0 {
            let line0 = s.loc.balance.0;
            let pay = cr::pay_on(s, dv, p, snap, need, true, bbl);
            let drawn = max(0.0, s.loc.balance.0 - line0);
            {
                let lm = loan_mut(s, bbl);
                lm.balance = JsNum(max(0.0, lm.balance.0 - pay));
            }
            log_principal(s, -pay, bbl);
            super::talklog::note_loan(s, bbl, "paid", Some(pay));
            let (mut legs, mut tests): (Vec<String>, Vec<String>) = (vec![], vec![]);
            if let (true, Some(d)) = (d_fail, d) { legs.push(format!("T-12 DSCR {}x", fx(d, 2))); tests.push(format!("{}x", fx(min_dscr, 2))); }
            if let (true, Some(v)) = (l_fail, lv) { legs.push(format!("LTV {}%", ns(round(100.0 * v)))); tests.push(format!("{}%", ns(round(100.0 * max_ltv)))); }
            let (bal, pmt) = {
                let lm = loan_mut(s, bbl);
                lm.curedPaid = Some(JsNum(or(lm.curedPaid, 0.0) + pay));
                signing::recast_payment(lm, q);
                lm.sweep = false;
                lm.breachMs = Some(JsNum(0.0));
                lm.cleanQs = JsNum(0.0);
                lm.dscrFail = Some(false);
                (lm.balance.0, lm.monthlyPmt.0)
            };
            news(s, NewsItemKind::Warn, format!("Covenant cure · {addr}: {} paid down on the {lender} loan{}. {} failed the {} test{}. Balance {}, debt service ${}/mo. Automatic cures can be turned off on the Debt page.",
                money(pay), if drawn > 0.0 && pay - drawn < 1_000.0 { " from your credit line".into() } else if drawn > 0.0 { format!(", {} cash and {} credit line", money(max(0.0, pay - drawn)), money(drawn)) } else { " from your cash".into() }, legs.join(" and "), tests.join(" and "), if tests.len() > 1 { "s" } else { "" }, money(bal), crate::fmt::to_locale_string(pmt)));
            breached = false;
        }
    }

    if breached {
        let sweep0 = loan_of(s, bbl).sweep;
        if !sweep0 {
            let what = match (d_fail, d) {
                (true, Some(d)) => format!("T-12 DSCR {}x", fx(d, 2)),
                _ => format!("LTV {}%", fx(100.0 * lv.unwrap_or(0.0), 0)),
            };
            let unpaid = if let Some(o) = over { format!("{} ", over_worth_words(o)) } else { cash_short.map_or(String::new(), |(need, have)| format!("The cure is {} and you have {} of cash and credit, so nothing was paid. ", money(need), money(have))) };
            news(s, NewsItemKind::Warn, format!("Covenant breach at {addr} ({what}). {unpaid}Cash sweep on."));
            super::talklog::note_loan(s, bbl, "swept", None);
        }
        let breach_ms = {
            let lm = loan_mut(s, bbl);
            lm.sweep = true;
            lm.cleanQs = JsNum(0.0);
            lm.breachMs = Some(JsNum(or(lm.breachMs, 0.0) + 1.0));
            lm.breachMs.unwrap().0
        };
        if breach_opens_file(breach_ms) && !cash_trap(&l) && !has_file(s, bbl) {
            let h3 = holding(s, bbl);
            let cure = covenant_cure(s, dv, rec, &h3);
            open_workout(s, bbl, WorkoutCause::Covenant, cure, false);
            news(s, NewsItemKind::Warn, format!("Workout · {addr}: in covenant breach for 2 years. Pay down the {lender} loan by {}, ask for an extension or give a deed in lieu. No foreclosure while payments are current.", money(cure)));
        }
    } else if loan_of(s, bbl).sweep && covenant_test_month(q) {
        let under = d.is_some_and(|d| d < sweep_ends_at(&l)) && cash_trap(&l);
        let clean = {
            let lm = loan_mut(s, bbl);
            lm.cleanQs = JsNum(if under { 0.0 } else { lm.cleanQs.0 + 1.0 });
            lm.cleanQs.0
        };
        if clean >= 2.0 {
            let lm = loan_mut(s, bbl);
            lm.sweep = false;
            lm.breachMs = Some(JsNum(0.0));
            news(s, NewsItemKind::Info, format!("{addr} has met its covenants for 2 straight quarters. Cash sweep lifted."));
        }
    }
    {
        let lm = loan_mut(s, bbl);
        if lm.sweep {
            let surplus = min(max(0.0, asset_cf - lm.monthlyPmt.0), lm.balance.0);
            if surplus > 0.0 {
                lm.balance = JsNum(max(0.0, lm.balance.0 - surplus));
                cash_out += surplus;
                *swept += surplus;
            }
        }
    }
    let pmt = loan_of(s, bbl).monthlyPmt.0;
    let gap = max(0.0, (pmt - asset_cf).ceil());
    let room = signing::lease_up_room(s.holdings.get(bbl));
    let short = gap > 0.0 && gap > room && s.cash.0 < 0.0 && cr::fundable_on(s, dv, p, snap, true, bbl) < gap - room;
    // a payment that is missed is not taken: it is owed (it used to leave the account anyway, and be asked for again)
    let before = loan_of(s, bbl).balance.0;
    let current = if short { miss_payment(loan_mut(s, bbl), l.monthlyPmt.0); cash_out = 0.0; false }
        else { catch_up(s, dv, p, snap, bbl, &addr, false, max(0.0, gap - room)) };
    // the next payment is on the balance as it now stands
    if loan_of(s, bbl).balance.0 != before { signing::recast_payment(loan_mut(s, bbl), q); }
    let arrears = {
        let lm = loan_mut(s, bbl);
        lm.arrearsMs = Some(JsNum(if short { or(lm.arrearsMs, 0.0) + 1.0 } else if current { 0.0 } else { or(lm.arrearsMs, 0.0) }));
        lm.arrearsMs.unwrap().0
    };
    if short { super::talklog::note_loan(s, bbl, "missed", None); }
    if short && arrears < 3.0 {
        news(s, NewsItemKind::Warn, format!("Missed payment · {addr}: ${}K short on debt service, no cash to cover it. Month {}. At 3 months {lender} opens a default file, then notice and auction.",
            ns(round(gap / 1000.0)), ns(arrears)));
    }
    if arrears >= T::DEFAULT_DPD_M {
        let mut fl = loan_of(s, bbl).dflt;
        let r = rivaldebt::note_loan_default(s, s.creditRec.clone(), &mut fl);
        s.creditRec = r;
        loan_mut(s, bbl).dflt = fl;
    }
    if arrears >= 3.0 && first_may_open(s, bbl) {
        let owed = or(loan_of(s, bbl).pastDue, 0.0);
        open_workout(s, bbl, WorkoutCause::Arrears, owed, false);
        news(s, NewsItemKind::Warn, format!("3 months of missed payments at {addr}. {lender} opened a default file. Pay the ${}K in arrears or it will foreclose.",
            ns(round(owed / 1000.0))));
    }
    {
        let lm = loan_mut(s, bbl);
        if lm.balance.0 > 0.0 && lm.balance.0 < 1.0 { lm.balance = JsNum(0.0); }
    }
    if loan_of(s, bbl).balance.0 == 0.0 {
        s.holdings.get_mut(bbl).unwrap().loan = Nullable::Null;
        cash_out += service_mezz(s, dv, p, snap, rec, bbl, asset_cf - cash_out, swept);
        return cash_out;
    }
    if q >= loan_of(s, bbl).maturityM.0 && first_may_open(s, bbl) {
        let old = loan_of(s, bbl);
        if let Some(left) = settle_maturity(s, dv, p, snap, rec, bbl, 0.0) {
            open_workout(s, bbl, WorkoutCause::Balloon, balloon_cure(old.balance.0, None), false);
            let (holder, by) = (loan_lender(&old), month_label(q + NOTICE_M));
            news(s, NewsItemKind::Warn, match left {
                Left::OverLimit { offer, limit, .. } => format!("Loan due · {addr}: the best quote is {offer}. Over your limit of {}, not renewed. {holder} has put the loan in workout. By {by}: refinance, repay, ask for an extension, sell or give a deed in lieu.", fx(limit / 100.0, 2)),
                Left::OverWorth { owed, worth } => format!("Loan due · {addr}: {} {holder} has put the loan in workout. By {by}: repay, ask for an extension, sell or give a deed in lieu.", over_worth_words((owed, worth))),
                Left::Short { lend, fee, short, have } => format!("Loan due · {addr}: {} You have {} in cash and available credit. {holder} has put the loan in workout. By {by}: pay {}, ask for an extension, sell or give a deed in lieu.",
                    if lend > 0.0 { format!("refinancing proceeds {} against {} owed plus a {} fee, {} short.", money(lend), money(old.balance.0), money(fee), money(short)) }
                    else { format!("{} owed and no lender is quoting.", money(old.balance.0)) },
                    money(have), if lend > 0.0 { "the gap" } else { "it off" }),
            });
        }
    }
    cash_out += service_mezz(s, dv, p, snap, rec, bbl, asset_cf - cash_out, swept);
    cash_out
}

/// Why a loan that has come due was left to the player.
pub enum Left {
    /// a lender would renew it, at a rate over the limit the player set (basis points)
    OverLimit { offer: String, jump: f64, limit: f64 },
    /// more is owed on the building than it is worth: whether to put cash in is the player's to say
    OverWorth { owed: f64, worth: f64 },
    /// the best new loan and the player's cash do not repay it
    Short { lend: f64, fee: f64, short: f64, have: f64 },
}
/// (what is owed on a building, its worth today) where the first is more: both loans, and what an open default file asks.
/// A payment that keeps such a building costs more than it leaves the player holding, so the firm never makes it by itself;
/// it is left to him, with the lender's notice. His own payment always goes through. On a loan he guaranteed the shortfall
/// may still be his to pay, which the notice says beside the figures.
pub fn over_worth(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding) -> Option<(f64, f64)> {
    let owed = h.loan.val().map_or(0.0, |l| l.balance.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) + super::facility::file_due_on(h);
    let worth = cr::owned_holding_value_from_rec(s, dv, rec, h);
    (owed > worth).then_some((owed, worth))
}
/// The same in words.
pub fn over_worth_words((owed, worth): (f64, f64)) -> String { format!("{} is owed on a building worth about {}, so nothing is paid unless you pay it.", money(owed), money(worth)) }
/// A loan that has come due, settled as a borrower settles one: a new loan for all of it where a lender will write
/// one; else the most a lender will write, and the difference in cash and on the line; else, where no new loan is
/// worth its own fee, the balance itself from cash and the line, with no fee, because nothing new was written.
/// `None` once it is settled. It is left to the player where the money is not there, or where the new rate is over
/// the limit he set for renewing on its own, or where the building is worth less than is owed on it. `extra`: what an open default file adds to the balance (balloon_cure).
/// A mezzanine loan stays where it is, due on its own date.
#[allow(clippy::too_many_arguments)]
pub fn settle_maturity(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, bbl: &str, extra: f64) -> Option<Left> {
    let q = s.month.0;
    let old = loan_of(s, bbl);
    let bal = old.balance.0;
    let h = holding(s, bbl);
    let lad = balloon::balloon_ladder(s, dv, p, snap, &h, rec, bal);
    let addr = &rec.address;
    if let Some((jump, limit)) = balloon::over_roll_limit(s, &old, &lad) {
        return Some(Left::OverLimit { offer: balloon::offer_words(&old, &lad, jump), jump, limit });
    }
    let have = cr::fundable_on(s, dv, p, snap, true, bbl);
    let costs = lad.fee + extra;
    let extra_words = if extra > 0.0 { format!(", plus {} of default charges", money(extra)) } else { String::new() };
    let covers = lad.principal >= bal;
    if !covers {
        if let Some((owed, worth)) = over_worth(s, dv, rec, &h) { return Some(Left::OverWorth { owed, worth }); }
    }
    // (what the new loan is written at, what the player pays today)
    let out = max(0.0, lad.write - bal);
    let plan = if covers && (have + out >= costs || lad.principal >= bal + costs) { Some((lad.write, costs)) }
        else if !covers && lad.principal > costs && have >= bal + costs - lad.principal { Some((lad.principal, bal + costs - lad.principal)) }
        else { None };
    if let Some((write, due)) = plan {
        let (cond, klass) = (h.condition.as_str(), lad.coll.quote_class.clone());
        let (c, owed) = (&lad.coll, owed_on(s, &h));
        if let Some(mut fresh) = balloon::originate(s, &lad.product, c.value, c.noi, 1.0, lad.read, Some(&klass), c.stab, Some(lad.guarantor), Some(lad.purse), None, owed.as_ref().map(|o| (o.0.as_str(), o.1, o.2))) {
            if out > 0.0 {
                s.cash = JsNum(s.cash.0 + out);
                log_principal(s, out, bbl);
                let part = round(out * super::sale::partner_share(s, &h));
                if part > 0.0 { s.cash = JsNum(s.cash.0 - part); fund::log_books_deed(s, "lpDistributed", part, bbl, false); }
                cr::loc_memo_clear();
            }
            let paid = cr::pay_on(s, dv, p, snap, due, true, bbl);
            let costs_paid = min(costs, paid);
            if costs_paid > 0.0 { fund::log_books_deed(s, "debtSvc", costs_paid, bbl, false); }
            log_principal(s, -(paid - costs_paid), bbl);
            // a fee the player cannot pay goes on the new loan, which has room for it
            fresh.balance = JsNum(write + (costs - costs_paid));
            fresh.principal = fresh.balance;
            super::lenderfile::note_borrowed(s, lad.product.lender, fresh.balance.0);
            super::rivaldebt::lead_yours(s, bbl, &mut fresh);
            // (its coverage test is read on the loan written, which can be less than the most this lender would write)
            let (keeps, test_m) = balloon::coverage_kept(s, &lad.product, Some(cond), fresh.balance.0, fresh.ratePct.0, c.noi);
            fresh.minDSCR = JsNum(keeps);
            fresh.testM = test_m;
            signing::recast_payment(&mut fresh, q);
            if covers { fresh.renewedM = Some(JsNum(q)); }
            let (rate, pmt) = (fresh.ratePct.0, fresh.monthlyPmt.0);
            s.holdings.get_mut(bbl).unwrap().loan = Nullable::Val(fresh);
            news(s, if covers { NewsItemKind::Deal } else { NewsItemKind::Warn }, if covers {
                format!("Loan renewed · {addr} · {} · {} at {}%, {} yr, ${}/mo, {} fee{extra_words}. {}.",
                    lad.product.lender, money(write), fx(rate, 2), ns(round(lad.product.term_m / 12.0)), crate::fmt::to_locale_string(pmt), money(lad.fee),
                    if out > 0.0 { format!("It writes no smaller loan, so {} over the {} owed is cash to you", money(out), money(bal)) } else { "No cash out".to_string() })
            } else {
                format!("Loan due at {addr}: {} refinanced {} of the {} owed at {}%. You paid the remaining {} and a {} fee{extra_words}.",
                    lad.product.lender, money(write), money(bal), fx(rate, 2), money(bal - write), money(lad.fee))
            });
            return None;
        }
    }
    if have >= bal + extra {
        let paid = cr::pay_on(s, dv, p, snap, bal + extra, true, bbl);
        let costs_paid = min(extra, paid);
        if costs_paid > 0.0 { fund::log_books_deed(s, "debtSvc", costs_paid, bbl, false); }
        log_principal(s, -(paid - costs_paid), bbl);
        let hm = s.holdings.get_mut(bbl).unwrap();
        hm.loan = Nullable::Null;
        let mezz = hm.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0);
        news(s, NewsItemKind::Deal, format!("Loan due at {addr}: no workable refinancing. {} repaid from cash and the line of credit{extra_words}. {}",
            money(bal), if mezz { "The mezzanine loan remains." } else { "The building is free and clear." }));
        return None;
    }
    Some(Left::Short { lend: lad.principal, fee: lad.fee, short: min(bal, bal + lad.fee - min(lad.principal, bal)) + extra, have })
}

/// debt.ts serviceMezz: the junior's coupon, its arrears and file, and its balloon
pub fn service_mezz(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, bbl: &str, spare: f64, swept: &mut f64) -> f64 {
    let addr = rec.address.clone();
    let m = match s.holdings.get(bbl).unwrap().mezz.as_ref() { Some(Nullable::Val(m)) => m.clone(), _ => return 0.0 };
    if m.balance.0 <= 0.0 {
        s.holdings.get_mut(bbl).unwrap().mezz = Some(Nullable::Null);
        return 0.0;
    }
    if let Some(w) = s.workouts.as_mut().and_then(|w| w.get_mut(bbl)) {
        if w.junior == Some(true) && w.stage == WorkoutStage::Foreclosure {
            w.accrued = Some(JsNum(or(w.accrued, 0.0) + filed_interest(m.balance.0, m.ratePct.0)));
            sync_file_due(s, bbl);
            return 0.0;
        }
    }
    let ir = s.econ.indexRate.0;
    let pmt = {
        let mm = mezz_mut(s, bbl);
        if mm.floating == Some(true) { mm.ratePct = JsNum(fixed(ir + mm.spread.0, 2)); }
        mm.monthlyPmt = JsNum((mm.balance.0 * mm.ratePct.0 / 100.0 / 12.0).ceil());
        mm.monthlyPmt.0
    };
    let holder = m.holder.clone().unwrap_or_else(|| CORDAGE.to_string());
    let mut coupon = 0.0;
    if cr::fundable_on(s, dv, p, snap, true, bbl) >= pmt {
        coupon = pmt;
        if catch_up(s, dv, p, snap, bbl, &addr, true, pmt) { mezz_mut(s, bbl).arrearsMs = Some(JsNum(0.0)); }
    } else {
        let arrears = {
            let mm = mezz_mut(s, bbl);
            miss_payment(mm, pmt);
            mm.arrearsMs = Some(JsNum(or(mm.arrearsMs, 0.0) + 1.0));
            mm.arrearsMs.unwrap().0
        };
        super::talklog::note_loan(s, bbl, "missed", None);
        if arrears >= T::DEFAULT_DPD_M {
            let mut fl = mezz_mut(s, bbl).dflt;
            let r = rivaldebt::note_loan_default(s, s.creditRec.clone(), &mut fl);
            s.creditRec = r;
            mezz_mut(s, bbl).dflt = fl;
        }
        if arrears >= 3.0 && !has_file(s, bbl) {
            let owed = or(mezz_mut(s, bbl).pastDue, 0.0);
            open_workout(s, bbl, WorkoutCause::Arrears, owed, true);
            news(s, NewsItemKind::Warn, format!("The mezzanine loan at {addr} has missed 3 payments. {holder} opened a default file. First mortgage not affected."));
        }
    }
    test_mezz(s, rec, bbl, &addr, &holder);
    if coupon > 0.0 && mezz_mut(s, bbl).sweep {
        // (what the first mortgage leaves: its own sweep comes first)
        let mm = mezz_mut(s, bbl);
        let surplus = min(max(0.0, spare - pmt), mm.balance.0);
        if surplus > 0.0 {
            mm.balance = JsNum(mm.balance.0 - surplus);
            coupon += surplus;
            *swept += surplus;
        }
    }
    if s.month.0 >= m.maturityM.0 && !has_file(s, bbl) {
        let bal = mezz_mut(s, bbl).balance.0;
        let h = holding(s, bbl);
        let over = over_worth(s, dv, rec, &h);
        if over.is_none() && cr::fundable_on(s, dv, p, snap, true, bbl) >= bal {
            let paid = cr::pay_on(s, dv, p, snap, bal, true, bbl);
            log_principal(s, -paid, bbl);
            s.holdings.get_mut(bbl).unwrap().mezz = Some(Nullable::Null);
            news(s, NewsItemKind::Deal, format!("Mezzanine loan at {addr} repaid: {} to {holder}.", money(bal)));
        } else {
            open_workout(s, bbl, WorkoutCause::Balloon, balloon_cure(bal, None), true);
            news(s, NewsItemKind::Warn, if let Some(o) = over {
                format!("The mezzanine loan at {addr} matured. {} {holder} has put it in workout. First mortgage not affected.", over_worth_words(o))
            } else { format!("The mezzanine loan at {addr} matured and you cannot repay the {}. {holder} has put it in workout. First mortgage not affected.", money(bal)) });
        }
    }
    coupon
}

/// Income over the year's payments on both loans, as Cordage counts them (actions/debt.rs `MEZZ_MIN_DSCR`).
pub fn both_loans_dscr(s: &GameState, rec: &ParcelRecord, h: &Holding) -> Option<f64> {
    let on = |l: Option<&Loan>| l.map_or(0.0, |l| crate::actions::debt::service_30(l.balance.0, l.ratePct.0));
    let due = on(h.loan.val()) + on(h.mezz.as_ref().and_then(|m| m.val()));
    (due > 0.0).then(|| cr::covenant_noi_yr(s, rec, h) / due)
}
/// THE SECOND LOAN'S OWN TEST, every quarter once it is a year old: failing it, the income left after both payments goes to
/// pay it down until it has passed two in a row, as a bond loan's does (`cash_trap`). It is no default. A loan signed before
/// it was tested is not.
fn test_mezz(s: &mut GameState, rec: &ParcelRecord, bbl: &str, addr: &str, holder: &str) {
    let q = s.month.0;
    let m = mezz_mut(s, bbl).clone();
    if !cash_trap(&m) || !(m.minDSCR.0 > 0.0) || q < m.originM.0 + 12.0 || !tested_in(&m, q) { return; }
    let h = holding(s, bbl);
    let Some(d) = both_loans_dscr(s, rec, &h) else { return };
    let failed = d < if m.sweep { sweep_ends_at(&m) } else { m.minDSCR.0 };
    let clean = if failed { 0.0 } else { m.cleanQs.0 + 1.0 };
    {
        let mm = mezz_mut(s, bbl);
        (mm.dscrFail, mm.cleanQs) = (Some(failed), JsNum(clean));
        if failed { mm.sweep = true; } else if clean >= 2.0 { mm.sweep = false; }
    }
    if failed && !m.sweep {
        news(s, NewsItemKind::Warn, format!("Covenant breach at {addr}: T-12 DSCR on both loans {}x, {} needed. {holder} cash sweep on.", fx(d, 2), fx(m.minDSCR.0, 2)));
    } else if m.sweep && !failed && clean >= 2.0 {
        news(s, NewsItemKind::Info, format!("{addr} has met its mezzanine covenant for 2 straight quarters. Cash sweep lifted."));
    }
}

#[cfg(test)]
mod payment_tests {
    use super::*;

    #[test]
    fn io_count_and_amortisation_through_balloon() {
        let original: Loan = serde_json::from_value(serde_json::json!({
            "product": "harbor", "principal": 142943, "balance": 142943, "ratePct": 8,
            "spread": 0, "originM": 17, "ioUntilM": 29, "amortYears": 25, "maturityM": 77,
            "monthlyPmt": 953, "minDSCR": 0, "maxLTV": 1, "sweep": false, "cleanQs": 0
        })).unwrap();
        let mut loan = original.clone();
        for n in 1..=60 {
            let principal = scheduled_principal(&mut loan, 17.0 + n as f64);
            if n <= 12 {
                assert_eq!(principal, 0.0);
                assert_eq!(loan.monthlyPmt.0, 953.0);
            } else {
                assert!(principal > 0.0);
                assert_eq!(loan.monthlyPmt.0, 1103.0);
            }
            loan.balance.0 -= principal;
        }
        assert!((loan.balance.0 - 134487.883078).abs() < 0.00001);
        let mut no_io = original.clone();
        no_io.ioUntilM = no_io.originM;
        assert!((scheduled_principal(&mut no_io, 18.0) - 150.046667).abs() < 0.00001);
        let mut all_io = original;
        all_io.ioUntilM = all_io.maturityM;
        assert_eq!(scheduled_principal(&mut all_io, 77.0), 0.0);
    }

    /// A cure paid in full passes the test it was sized on, whatever the rounding of the payment, and pays no more than
    /// a dollar of monthly payment over what it takes.
    #[test]
    fn a_cure_paid_in_full_passes() {
        let mut checked = 0;
        for bal in [181_250.0, 412_337.0, 1_499_870.0, 7_300_001.0, 48_215_633.0] {
            for rate in [3.05, 5.5, 6.87, 9.99, 13.4] {
                for (io_until, month) in [(200.0, 30.0), (0.0, 30.0), (12.0, 57.0)] {
                    for (min_dscr, d) in [(1.2, 1.199), (1.25, 0.97), (1.15, 0.41), (1.35, 1.3499)] {
                        let mut loan: Loan = serde_json::from_value(serde_json::json!({
                            "product": "harbor", "principal": bal, "balance": bal, "ratePct": rate, "spread": 0, "originM": 0, "ioUntilM": io_until,
                            "amortYears": 25, "maturityM": 400, "monthlyPmt": 0, "minDSCR": min_dscr, "maxLTV": 0.7, "sweep": false, "cleanQs": 0
                        })).unwrap();
                        signing::recast_payment(&mut loan, month);
                        let noi = d * loan.monthlyPmt.0 * 12.0;
                        let cure = |v: Option<(f64, f64)>, n: Option<(f64, f64)>| cure_need(bal, &|b| signing::payment_on(&loan, b, month), n, v);
                        let need = cure(None, Some((noi, min_dscr)));
                        let mut after = loan.clone();
                        after.balance = JsNum(bal - need);
                        signing::recast_payment(&mut after, month);
                        assert!(need > 0.0 && noi / (after.monthlyPmt.0 * 12.0) >= min_dscr, "{bal} at {rate}%: {need} paid, coverage {} of {min_dscr}", noi / (after.monthlyPmt.0 * 12.0));
                        // one more dollar of payment and it fails: nothing much was overpaid
                        assert!(noi / ((after.monthlyPmt.0 + 2.0) * 12.0) < min_dscr, "{bal} at {rate}%: overpaid");
                        // both legs broken: the larger cure passes both
                        let value = bal / 0.83;
                        let both = cure(Some((value, 0.7)), Some((noi, min_dscr)));
                        assert!(both >= need && (bal - both) / value <= 0.7);
                        checked += 1;
                    }
                }
            }
        }
        assert_eq!(checked, 300);
    }
}
