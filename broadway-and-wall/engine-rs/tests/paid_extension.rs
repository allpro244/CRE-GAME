//! An extension you paid for runs to its new date (month/playerworkout.rs tick_workouts): the month does not pay the loan
//! off out of your cash in the meantime.
#![cfg(feature = "typed-state")]

use engine_rs::actions::debt;
use engine_rs::month::{lots, playerworkout, streetmonth, with_held};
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
fn a_paid_extension_runs_to_its_date() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        s.cash = JsNum(5e6);
        let balance = matured(s);
        let r = debt::run("requestForbearance", s, &[json!(DEED)]).unwrap();
        assert_eq!(r.msg.as_deref(), Some("Extended."), "{:?}", r.err);
        let left = s.holdings.get(DEED).unwrap().loan.val().unwrap().clone();
        assert!(left.maturityM.0 >= s.month.0 + 6.0 && left.balance.0 > 0.8 * balance);
        let cash = s.cash.0;
        s.month.0 += 1.0;
        lots::with_parcels(|p| playerworkout::tick_workouts(s, &mut streetmonth::DeskViews::new(p), p, &mut lots::TownSnap::new(s, p)));
        let now = s.holdings.get(DEED).unwrap().loan.val();
        assert!(now.is_some(), "the month after the extension was paid for, ${:.0} was taken to pay the whole loan off", cash - s.cash.0);
        assert_eq!((now.unwrap().balance.0, s.cash.0), (left.balance.0, cash));
        // at the new date the file closes and the loan is due like any other
        s.month = left.maturityM;
        lots::with_parcels(|p| playerworkout::tick_workouts(s, &mut streetmonth::DeskViews::new(p), p, &mut lots::TownSnap::new(s, p)));
        assert!(s.workouts.as_ref().unwrap().get(DEED).is_none(), "the file is still open at the new date");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_paid_extension_runs_to_its_date();
}
