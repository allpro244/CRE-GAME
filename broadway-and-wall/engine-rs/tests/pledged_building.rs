//! A building pledged to the facility is the lender's security: it does not come down until it is released
//! (actions/dev.rs demolish), as one with a mortgage does not.
#![cfg(feature = "typed-state")]

use engine_rs::actions::dev;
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
fn a_pledged_building_stays_up() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        pledged(s);
        s.cash = JsNum(5e6);
        let r = dev::run("demolish", s, &[json!(DEED)]).unwrap();
        assert!(r.err.as_deref().is_some_and(|e| e.contains("facility")), "err {:?}, msg {:?}", r.err, r.msg);
        s.facility = None;
        let r = dev::run("demolish", s, &[json!(DEED)]).unwrap();
        assert!(r.err.is_none(), "released, it still will not come down: {:?}", r.err);
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_pledged_building_stays_up();
}
