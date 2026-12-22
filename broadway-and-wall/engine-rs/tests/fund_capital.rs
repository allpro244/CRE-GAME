//! The debt fund lends its investors' money beside money it borrowed, and they want their return on it. Its price says so
//! (month/pricing.rs capital_charge), its balance sheet asks for the same charge, and it pays interest only on what it
//! borrowed (month/lenders.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{lenders, pricing, tables as T, with_held};
use engine_rs::state::types::{CityLoanStatus, GameState, Lender, StreetLoanStatus};
use engine_rs::state::JsNum;
use std::io::Read;

const FUND: &str = "Cordage Debt Partners";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold(state: &[u8]) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
fn desk<'a>(s: &'a GameState, name: &str) -> &'a Lender { s.lenders.as_ref().unwrap().iter().find(|l| l.name == name).unwrap() }
fn share() -> f64 { T::get(T::LENDER_CAPITAL_RATIO, FUND).unwrap() }
fn wanted() -> f64 { T::get(T::HURDLE, "fund").unwrap() }

#[cfg_attr(test, test)]
fn the_price_charges_for_the_funds_own_share() {
    hold(include_bytes!("../regress/conserve-550991-m239.state.json.gz"));
    with_held(|s| {
        let px = pricing::desk_pricing(s, desk(s, FUND));
        let money = pricing::short_index_of(&s.econ) + px.fund.0;
        assert!(money < wanted(), "the fund borrows at {money}, over what its investors want: nothing to test");
        for c in pricing::CLASSES {
            let (got, want) = (px.cap.get(c).unwrap().0, share() * (wanted() - money));
            assert!((got - want).abs() < 0.002, "{c}: the fund charges {got:.3} points for its own money, and its investors' share costs {want:.3}");
        }
        // a bank's still goes by its regulator's weight for the loan
        let bank = pricing::desk_pricing(s, desk(s, "First Harbor Bank"));
        let at = |c: &str| bank.cap.get(c).unwrap().0;
        assert!(at("income") > 0.0 && (at("land") / at("income") - 1.5).abs() < 0.01);
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn the_balance_sheet_asks_for_what_the_price_charges() {
    hold(include_bytes!("../regress/conserve-550991-m239.state.json.gz"));
    with_held(|s| {
        let px = pricing::desk_pricing(s, desk(s, FUND));
        // money at today's cost, and loans that pay for it, for the fund's running and its losses, and half its investors' return
        let money = pricing::short_index_of(&s.econ) + px.fund.0;
        let runs = T::get(T::LENDER_OPEX_PCT, "fund").unwrap() + T::get(T::PRIOR_EL, "income").unwrap();
        let due = share() * (wanted() - money);
        let coupon = JsNum(money + runs + due / 2.0);
        for (_, x) in s.streetLoans.as_mut().unwrap().0.iter_mut().filter(|(_, x)| x.lender == FUND) {
            x.ratePct = coupon; x.spread = None; x.status = StreetLoanStatus::Current;
        }
        for (_, x) in s.cityLoans.as_mut().unwrap().0.iter_mut().filter(|(_, x)| x.lender == FUND) {
            x.ratePct = coupon; x.spread = None; x.status = CityLoanStatus::Current;
        }
        let l = s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == FUND).unwrap();
        l.fundCost = Some(JsNum(money));
        assert!(l.failedM.is_none() && l.balEw.as_ref().unwrap().get("income").unwrap().0 < 1.0 && l.capital.0 > share() * l.book.0);
        let (capital, paid) = (l.capital.0, l.incYr.as_ref().unwrap().funding.0);
        lenders::tick_lenders(s);
        let l = desk(s, FUND);
        // interest on what it borrowed: the book less its investors' money
        let all_in = l.fundCost.unwrap().0 + l.panicBps.map_or(0.0, |v| v.0);
        let (got, want) = (l.incYr.as_ref().unwrap().funding.0 - paid, (l.book.0 - capital) * all_in / 1200.0);
        assert!((got - want).abs() <= 1.0, "the fund paid {got:.0} of interest in the month and owed {want:.0} on what it had borrowed");
        // it holds back because its investors are not paid in full...
        let margin = l.bookYield.unwrap().0 - all_in;
        assert!(margin > runs && margin < runs + due, "a margin of {margin:.2} does not test the charge");
        assert!(l.appetite.0 < 1.0, "the fund lends freely on a margin that leaves its investors {:.2} points of the {due:.2} they want", margin - runs);
        // ...by the charge its price carries
        let asked = margin / l.appetite.0 - runs;
        let charged = l.px.as_ref().unwrap().cap.get("junior").unwrap().0;
        assert!((asked - charged).abs() < 0.01, "its balance sheet asks {asked:.3} points for its investors and its price charges {charged:.3}");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    the_price_charges_for_the_funds_own_share();
    the_balance_sheet_asks_for_what_the_price_charges();
}
