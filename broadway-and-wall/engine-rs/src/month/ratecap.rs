//! WHAT A RATE CAP COSTS. A floating loan's lender has its borrower hold a cap: past the strike, whoever sold it pays the
//! interest. Its price is the chance and the size of that, as an option's is: from the strike, the months it runs, where
//! rates are headed (the short rate's path to the ten-year today) and how far the short rate moves in a year. It was 1.25%
//! of any loan, for any strike and term; the same two-year cap at 4% on $25M cost $97,000 early in 2022 and $569,000 a year on.
//! https://commercialobserver.com/2023/03/rising-interest-rate-cap-costs-pressure-cre-borrowers
//!
//! A cap that runs out before its loan is replaced, at that day's price: "Third-party SOFR caps that expire prior to related
//! mortgage maturity date are required to be replaced". https://mf.freddiemac.com/docs/kdeal_investor_presentation.pdf
use std::cell::RefCell;
use crate::fmath::exp;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::{CityLoanCap, Econ, GameState, Loan, LoanBench, LoanCap};
use crate::state::JsNum;
use super::pricing::short_index_of;
use super::quote::Product;
use super::tables as T;

/// How far the short rate moved in a year over the ten years to November 2026, in points: the root of the mean square of its
/// 120 twelve-month changes. https://fred.stlouisfed.org/series/FEDFUNDS
const NATIONAL_MOVE: f64 = 1.55;
/// The months of moves a price is read from.
const LOOK_M: usize = 120;
/// How far over the short rate a cap starts to pay: a floating loan is tested at a rate a point up (quote.rs underwritten),
/// so the building was shown to carry its loan as far as the strike and no further.
pub const STRIKE_OVER: f64 = 1.0;

/// How far the short rate moves in a year, in points: this game's own last ten years of it, the national record standing in
/// for the months before the game began.
pub(super) fn yearly_move(e: &Econ) -> f64 {
    thread_local! { static LAST: RefCell<(Vec<u64>, f64)> = const { RefCell::new((Vec::new(), NATIONAL_MOVE)) }; }
    let h = &e.history[e.history.len().saturating_sub(LOOK_M + 12)..];
    let read = || h.iter().map(|x| x.policy.map_or(f64::NAN, |v| v.0));
    LAST.with(|last| {
        let mut last = last.borrow_mut();
        if last.0.len() != h.len() || !last.0.iter().zip(read()).all(|(a, b)| *a == b.to_bits()) {
            let x: Vec<f64> = read().collect();
            let (mut sum, mut n) = (0.0, 0.0);
            for i in 12..x.len() { let d = x[i] - x[i - 12]; if d.is_finite() { sum += d * d; n += 1.0; } }
            let all = LOOK_M as f64;
            *last = (x.iter().map(|v| v.to_bits()).collect(), ((sum + (all - n) * NATIONAL_MOVE * NATIONAL_MOVE) / all).sqrt());
        }
        last.1
    })
}

/// The share of a loan a cap on it costs: the sum of its months' options (Bachelier's formula, a rate's moves in points),
/// each on the short rate the ten-year implies for that month, at today's value.
fn share_at(short: f64, ten: f64, moves: f64, strike: f64, months: f64) -> f64 {
    let slope = (ten - short) / 10.0;
    let mut sum = 0.0;
    for k in 0..max(0.0, round(months)) as i32 {
        let t = k as f64 / 12.0;
        // a yield that climbs in a straight line to the ten-year's says the short rate climbs twice as fast
        let over = short + 2.0 * slope * t - strike;
        let sd = moves * t.sqrt();
        let worth = if sd > 0.0 {
            let d = over / sd;
            over * super::quote::norm_cdfs([d])[0] + sd * exp(-d * d / 2.0) / (2.0 * std::f64::consts::PI).sqrt()
        } else { max(0.0, over) };
        let due = t + 1.0 / 12.0;
        sum += max(0.0, worth) * exp(-(short + slope * due) / 100.0 * due);
    }
    sum / 1200.0
}
/// ... at this strike, for so many months, today.
pub fn share(e: &Econ, strike: f64, months: f64) -> f64 {
    type Key = [u64; 5];
    thread_local! { static KEPT: RefCell<Vec<(Key, f64)>> = const { RefCell::new(Vec::new()) }; }
    let (short, ten, moves) = (short_index_of(e), e.indexRate.0, yearly_move(e));
    let key = [short, ten, moves, strike, months].map(f64::to_bits);
    KEPT.with(|c| {
        let mut c = c.borrow_mut();
        if let Some(x) = c.iter().rev().find(|x| x.0 == key) { return x.1; }
        let v = share_at(short, ten, moves, strike, months);
        if c.len() >= 32 { c.remove(0); }
        c.push((key, v));
        v
    })
}
/// Where a cap bought today starts to pay, whoever buys it and whenever.
pub fn strike(e: &Econ) -> f64 { fixed(short_index_of(e) + STRIKE_OVER, 2) }
/// How long a cap runs on a loan with so many months left.
pub fn runs(left_m: f64) -> f64 { min(left_m, T::CAP_TERM_M) }
/// What a cap bought today costs on a loan of `notional` with `left_m` months to run.
pub fn cost(e: &Econ, notional: f64, left_m: f64) -> f64 { round(notional * share(e, strike(e), runs(left_m))) }
/// ... as a share of a new loan of a lender's: nothing on a fixed rate.
pub fn hedge(e: &Econ, p: &Product) -> f64 { if p.floating { share(e, strike(e), runs(p.term_m)) } else { 0.0 } }
/// ... and in dollars.
pub fn on_new(e: &Econ, p: &Product, loan: f64) -> f64 { round(loan * hedge(e, p)) }
/// The cap itself, bought today on a loan that ends at `ends_m`: what it costs is `cost`.
pub fn bought(s: &GameState, ends_m: f64) -> LoanCap { running(s, s.month.0, ends_m) }
/// The cap on a loan the game opens with, made at `from_m`: the first or a later one, bought as the last ran out.
pub fn running(s: &GameState, from_m: f64, ends_m: f64) -> LoanCap {
    let bought = max(0.0, ((s.month.0 - from_m) / T::CAP_TERM_M).floor());
    LoanCap { strike: JsNum(strike(&s.econ)), expiresM: JsNum(min(ends_m, from_m + (bought + 1.0) * T::CAP_TERM_M)) }
}
impl From<LoanCap> for CityLoanCap { fn from(c: LoanCap) -> Self { CityLoanCap { strike: c.strike, expiresM: c.expiresM } } }
/// The short rate a loan pays, no higher than its cap's strike.
pub fn index_paid(index: f64, cap: Option<&CityLoanCap>) -> f64 { cap.map_or(index, |c| min(index, c.strike.0)) }
/// Your floating loan's next cap (`l`, as playerloans.rs has it or facility.rs note_of): what it costs, and the cap. None where the
/// loan has no month left or is behind on its payments.
pub fn next_of(s: &GameState, l: &Loan) -> Option<(f64, LoanCap)> {
    let left = l.maturityM.0 - s.month.0;
    if !(left > 0.0) || !(l.balance.0 > 0.0) || l.arrearsMs.is_some_and(|m| m.0 > 0.0) { return None; }
    let mut cap = bought(s, l.maturityM.0);
    // (a loan of an old save follows the ten-year)
    if l.bench != Some(LoanBench::Short) { cap.strike = JsNum(fixed(s.econ.indexRate.0 + STRIKE_OVER, 2)); }
    Some((cost(&s.econ, l.balance.0, left), cap))
}
/// A firm's loans whose caps have run out get their next ones, out of its cash and then its line. What it cannot pay for
/// floats uncapped, and is asked again next month. `rows`: its loans' places on the city's book.
pub(super) fn renew_firm(s: &mut GameState, i: usize, rows: &[usize]) {
    let month = s.month.0;
    let Some(book) = s.cityLoans.as_ref() else { return };
    let bare: Vec<String> = rows.iter().map(|&k| &book.0[k].1)
        .filter(|x| x.spread.is_some() && x.cap.is_none() && x.maturityM.0 > month && x.balance.0 > 0.0 && x.arrearsMs.is_none_or(|m| m.0 == 0.0))
        .filter(|x| super::quote::product_by_id(x.product.as_deref().unwrap_or("harbor")).is_some_and(|p| p.floating)).map(|x| x.bbl.clone()).collect();
    for bbl in bare {
        let (owed, ends) = { let x = s.cityLoans.as_ref().unwrap().get(&bbl).unwrap(); (x.balance.0, x.maturityM.0) };
        let cost = cost(&s.econ, owed, ends - month);
        let short = cost - max(0.0, s.rivals[i].cash.0);
        if short > 0.0 {
            let r = &s.rivals[i];
            let v = |x: Option<JsNum>| x.map_or(0.0, |v| v.0);
            if super::workout::line_room(s, r, v(r.aum), v(r.markNoi), v(r.markLand)) < short { continue; }
            super::rivaldebt::draw_line(s, i, short.ceil());
        }
        s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - cost);
        super::firmops::tag_rival_deed(month, &mut s.rivals[i], "debtSvc", cost, Some(&bbl));
        let cap = bought(s, ends).into();
        s.cityLoans.as_mut().unwrap().get_mut(&bbl).unwrap().cap = Some(cap);
    }
}
