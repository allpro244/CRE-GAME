//! A loan loss leaves a desk's capital once, after tax, at the share charge_lender_loss takes, and a recovery puts the
//! same amount back (month/lenders.rs, month/rivaldebt.rs, month/deadfirm.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{deadfirm, firmend::StreetMemo, lenders, portfolios, rivaldebt, tables as T, with_held};
use engine_rs::state::{JsMap, JsNum, types::{GameState, Lender, LenderKind, ReoSurplus}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

fn desk<'a>(s: &'a GameState, name: &str) -> &'a Lender { s.lenders.as_ref().unwrap().iter().find(|l| l.name == name).unwrap() }
/// The desk's capital before what it paid its owners and what its parent put in, so only its results move it.
fn kept(s: &GameState, name: &str) -> f64 {
    let l = desk(s, name);
    l.capital.0 + l.divYr.map_or(0.0, |v| v.0) - l.parentYr.map_or(0.0, |v| v.0)
}
fn month(s: &mut GameState) {
    lenders::tick_lenders(s);
    s.month = JsNum(s.month.0 + 1.0);
}
/// A dead firm's estate holding exactly what it owes the desk pays it.
fn recover(s: &mut GameState, name: &str, amt: f64) {
    let i = s.rivals.iter().position(|r| r.failedM.is_some() && r.bbls.is_empty()).expect("a failed firm in the fixture");
    let r = &mut s.rivals[i];
    let mut owed = JsMap::new();
    owed.set(name, JsNum(amt));
    (r.estate, r.cash, r.lineBal) = (Some(owed), JsNum(amt), Some(JsNum(0.0)));
    deadfirm::settle_estate(s, i, &mut StreetMemo::new());
    assert_eq!(s.rivals[i].cash.0, 0.0, "the estate kept money it owed {name}");
}
/// The desk sells a building it took back for more than its book and the loss it took on it.
fn resell(s: &mut GameState, name: &str, amt: f64) {
    portfolios::settle_reo_sale(s, "its building", Some(name), Some(1.0), Some(amt), None, amt * 2.0);
}
/// Another desk's sale of the building clears its own claim and leaves this one, the junior, what it wrote off.
fn surplus(s: &mut GameState, name: &str, amt: f64) {
    let x: ReoSurplus = serde_json::from_value(serde_json::json!({ "claim": 0.0, "owner": "firm:nobody", "juniors": [{ "to": format!("bank:{name}"), "amt": amt }] })).unwrap();
    portfolios::settle_reo_surplus(s, "its building", Some(&x), amt * 2.0);
}

#[cfg_attr(test, test)]
fn a_loss_leaves_capital_once_and_a_recovery_returns_it() {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        s.month = JsNum(s.month.0 + 1.0); // off January, which starts the year's statement again
        let live = |k: &LenderKind| *k != LenderKind::Conduit; // its bond market refills a conduit whatever it lost
        let names: Vec<(String, LenderKind)> = s.lenders.as_ref().unwrap().iter().filter(|l| l.failedM.is_none() && l.book.0 > 0.0 && live(&l.kind)).map(|l| (l.name.clone(), l.kind)).collect();
        let banks = names.iter().filter(|n| n.1 == LenderKind::Bank).count();
        assert!(banks >= 2 && names.len() - banks >= 2, "{banks} banks of {} desks: too few to test anything", names.len());
        let was = s.clone();
        for (name, kind) in names {
            let loss = (desk(&was, &name).capital.0 * 0.05).round();
            let share = if kind == LenderKind::Bank { T::BANK_CRE_SHARE } else { 1.0 };
            let tax = T::get(T::LENDER_TAX_RATE, kind.as_str()).unwrap();
            let (mut clean, mut hit) = (was.clone(), was.clone());
            rivaldebt::charge_lender_loss(&mut hit, &name, loss, None);
            month(&mut clean);
            month(&mut hit);
            // a hundredth of the loss allows for the interest on the money the desk borrows in its place
            let gone = (kept(&clean, &name) - kept(&hit, &name)) / loss;
            assert!((gone - share * (1.0 - tax)).abs() < 0.01, "{name} wrote off {loss} and a month later is {gone:.3} of it poorer, not {:.3}", share * (1.0 - tax));
            // its statement is the one that moved the capital, and the whole loss is on its record
            let (a, b) = (desk(&clean, &name), desk(&hit, &name));
            let net = |l: &Lender| { let y = l.incYr.as_ref().unwrap(); y.interest.0 - y.funding.0 - y.losses.0 - y.others.map_or(0.0, |v| v.0) - y.opex.0 - y.tax.0 };
            assert!((net(b) - b.netIncomeYr.0).abs() <= 3.0, "{name}'s statement lines come to {} and its net income to {}", net(b), b.netIncomeYr.0);
            assert_eq!(b.chargeOffsYr.0 - a.chargeOffsYr.0, loss, "{name}'s charge-offs");
            // paid back by the estate the same month or the month after, the desk is where it would have been
            recover(&mut hit, &name, loss);
            month(&mut clean);
            month(&mut hit);
            let left = (kept(&hit, &name) - kept(&clean, &name)) / loss;
            assert!(left.abs() < 0.01, "{name} got its {loss} back a month later and is {left:.3} of it up on never having lost it");
            let ways: [(&str, fn(&mut GameState, &str, f64)); 3] = [("from the estate", recover), ("on its own sale of the building", resell), ("out of another desk's surplus", surplus)];
            for (how, back) in ways {
                let (mut clean, mut hit) = (was.clone(), was.clone());
                rivaldebt::charge_lender_loss(&mut hit, &name, loss, None);
                back(&mut hit, &name, loss);
                month(&mut clean);
                month(&mut hit);
                let left = (kept(&hit, &name) - kept(&clean, &name)) / loss;
                assert!(left.abs() < 0.01, "{name} got its {loss} back {how} the same month and is {left:.3} of it up on never having lost it");
            }
        }
        Ok(())
    })
    .unwrap();
}

/// A debt fund's accounts and its price are one sum: its lines cost it this month what it charges for them, and a loan
/// written at its price, the points at closing counted, brings in what its partners ask. Judged by any other sum it would
/// hold back in every kind of year (it did: half its appetite, in booms too).
#[cfg_attr(test, test)]
fn a_debt_fund_is_judged_by_the_sum_it_prices_with() {
    use engine_rs::month::pricing;
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        const FUND: &str = "Cordage Debt Partners";
        assert!(desk(s, FUND).failedM.is_none(), "the fund is shut in the fixture");
        for _ in 0..3 {
            month(s);
            let (l, short) = (desk(s, FUND), pricing::short_index_of(&s.econ));
            let px = pricing::desk_pricing(s, l);
            let lines = l.fundCost.unwrap().0 + l.panicBps.map_or(0.0, |v| v.0) - short;
            assert!((lines - px.fund.0).abs() < 0.01, "its lines cost {lines:.3} over the short rate in its accounts and {:.3} in its price", px.fund.0);
            let (ask, points) = pricing::fund_partners(px.fund.0, "cordage");
            let brings = px.cap.get("income").unwrap().0 + points;
            assert!(brings >= ask - 0.01, "a loan at its price brings its partners {brings:.3} and they ask {ask:.3}");
        }
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_loss_leaves_capital_once_and_a_recovery_returns_it();
    a_debt_fund_is_judged_by_the_sum_it_prices_with();
}
