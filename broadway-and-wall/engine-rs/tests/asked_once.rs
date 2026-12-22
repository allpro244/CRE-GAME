//! The one answer a lender or a borrower gives is used up when it is given (month/playerworkout.rs request_forbearance,
//! month/paper.rs modify_note), not when the money for it is short.
#![cfg(feature = "typed-state")]

use engine_rs::actions::debt;
use engine_rs::month::{playerworkout, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::{JsMap, JsNum};
use serde_json::json;
use std::io::Read;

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

const DEED: &str = "1002870008";

/// A building with a bank loan on it that came due last month, its default file open, and the bank willing to extend.
fn matured(s: &mut GameState) -> f64 {
    let m = s.month.0;
    let ln = s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap();
    ln.maturityM = JsNum(m - 1.0);
    let (balance, lender) = (ln.balance.0, "First Harbor Bank");
    s.lenderRel.set(lender, JsNum(90.0));
    s.workouts.get_or_insert_with(JsMap::new).set(DEED, serde_json::from_value(json!({ "bbl": DEED, "lender": lender, "startM": m - 1.0, "stage": "notice",
        "cause": "balloon", "cure": balance, "decideM": m + 5.0, "asks": 0, "missedMs": 0 })).unwrap());
    let mood = playerworkout::workout_mood(s, lender, Some(DEED));
    assert!(mood.will_extend, "the bank will not extend, so there is nothing to test: {}", mood.why);
    balance
}

#[cfg_attr(test, test)]
fn being_short_of_the_fee_does_not_use_up_the_extension() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        matured(s);
        let line = s.loc.balance.0;
        (s.cash, s.loc.balance) = (JsNum(0.0), JsNum(1e9)); // no cash, and nothing left to draw on the line
        let r = debt::run("requestForbearance", s, &[json!(DEED)]).unwrap();
        assert!(r.err.as_deref().is_some_and(|e| e.contains("enough cash")), "{:?} {:?}", r.err, r.msg);
        (s.cash, s.loc.balance) = (JsNum(5e6), JsNum(line));
        let r = debt::run("requestForbearance", s, &[json!(DEED)]).unwrap();
        assert_eq!(r.msg.as_deref(), Some("Extended."), "with the cash in hand the lender answers: {:?}", r.err);
        let r = debt::run("requestForbearance", s, &[json!(DEED)]).unwrap();
        assert!(r.err.is_some(), "a second extension was given");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_borrower_who_was_short_can_be_asked_again() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        let (m, i) = (s.month.0, s.rivals.iter().position(|r| r.failedM.is_none()).unwrap());
        let (id, name) = (s.rivals[i].id.clone(), s.rivals[i].name.clone());
        s.notes = Some(vec![serde_json::from_value(json!({ "id": "N1", "bbl": "1000010001", "address": "1 Test St", "originator": "First Harbor Bank", "obligorId": id,
            "obligor": name, "face": 1_000_000, "ratePct": 8, "maturityM": m + 3.0, "perf": "nonperforming", "boughtM": m, "basis": 800_000, "collected": 0, "mods": 0 })).unwrap()]);
        s.rivals[i].cash = JsNum(0.0);
        assert_eq!(debt::run("modifyNote", s, &[json!("N1")]).unwrap().msg.as_deref(), Some("They could not pay the 5%, so the loan was not extended. You can ask them again."));
        s.rivals[i].cash = JsNum(1e6);
        let r = debt::run("modifyNote", s, &[json!("N1")]).unwrap();
        assert_eq!(r.msg.as_deref(), Some("Loan extended."), "once they have the money: {:?}", r.err);
        assert!(debt::run("modifyNote", s, &[json!("N1")]).unwrap().err.is_some(), "a second restructuring was given");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    being_short_of_the_fee_does_not_use_up_the_extension();
    a_borrower_who_was_short_can_be_asked_again();
}
