//! Keeping a building pledged to the facility keeps the part of the facility it secures: the comparison with a sale takes the
//! same release off both sides (actions/street.rs hold_vs_sell).
#![cfg(feature = "typed-state")]

use engine_rs::actions::street;
use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use engine_rs::state::{JsNum, Nullable};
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

/// The building, unlevered and empty, pledged to a two-building facility.
fn pledged(s: &mut GameState) {
    let m = s.month.0;
    let h = s.holdings.get_mut(DEED).unwrap();
    h.loan = Nullable::Null;
    h.tenants.clear();
    h.occ = Some(JsNum(0.0));
    s.facility = Some(serde_json::from_value(json!({ "bbls": [DEED, "1000010001"], "balance": 400_000, "drawn": 400_000, "ratePct": 7, "lender": "First Harbor Bank",
        "productId": "harbor", "originM": m - 6.0, "maturityM": m + 54.0, "ioUntilM": m, "amortYears": 25, "monthlyPmt": 2_900, "minDSCR": 1.2, "maxLTV": 0.65, "recourse": false })).unwrap());
}

#[cfg_attr(test, test)]
fn keeping_a_pledged_building_keeps_its_debt() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        pledged(s);
        let mut read = |s: &mut GameState| {
            let v = street::run("holdVsSell", s, &[json!(DEED), json!(1_500_000)]).unwrap().ret.unwrap();
            let f = |k: &str| v[k].as_f64().unwrap();
            (f("keepEquity"), f("sellCash"), f("payoff"))
        };
        let (keep, sell, payoff) = read(s);
        s.facility = None;
        let (keep0, sell0, payoff0) = read(s);
        let release = sell0 - sell;
        assert!(release > 1e5, "the sale owes the facility only ${release:.0}: the test reads nothing");
        assert!((keep0 - keep - release).abs() < 1.0, "a sale pays the facility ${release:.0} and keeping it counts ${:.0} owed", keep0 - keep);
        assert!((payoff - payoff0 - release).abs() < 1.0, "the page says ${:.0} goes to the lender and ${release:.0} does", payoff - payoff0);
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    keeping_a_pledged_building_keeps_its_debt();
}
