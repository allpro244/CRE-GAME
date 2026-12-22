//! A block's change since the opening counts once in the score a site is read at: in the odds a build-to-suit tenant looks
//! at a listed lot (month/devplan.rs tick_build_to_suit) and in the demand the panels show (actions/queries.rs demandNow).
#![cfg(feature = "typed-state")]

use engine_rs::actions::queries;
use engine_rs::month::{devplan, lots, with_held};
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

const LOT: &str = "1002380001";
const BLOCK: &str = "238";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

/// One month's look at the lot's build-to-suit offer, and the demand the panels show, with the lot's own score and its
/// block's drift as given.
fn look(score: f64, drift: f64) -> (f64, f64, f64) {
    let mut table: serde_json::Value = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    table[LOT]["demandScore"] = serde_json::json!(score);
    assert!(engine_rs::parcels_load(&table.to_string()).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        s.blockD.set(BLOCK, JsNum(drift));
        s.blockA.get_or_insert_with(JsMap::new).set(BLOCK, JsNum(0.0));
        let m = s.month.0;
        s.holdings.set(LOT, serde_json::from_value(serde_json::json!({ "bbl": LOT, "boughtM": m - 1.0, "costBasis": 1_000_000, "assessed": 1_000_000,
            "loan": null, "condition": "standard", "tenants": [], "cfHistory": [],
            "btsOffer": { "use": "office", "floors": 4, "coverage": 0.6, "sinceM": m, "lookAcc": 0 } })).unwrap());
        let live = lots::live_demand(s, score, BLOCK);
        let shown = queries::run("demandNow", s, &[serde_json::json!(LOT)]);
        let shown = shown.expect("a query").ret.expect("an answer").as_f64().unwrap();
        devplan::tick_build_to_suit(s);
        let odds = s.holdings.get(LOT).unwrap().btsOffer.as_ref().expect("the offer went before anyone looked").lookAcc.unwrap().0;
        Ok((odds, shown, live))
    })
    .unwrap()
}

#[cfg_attr(test, test)]
fn a_blocks_change_counts_once() {
    let (moved, shown, live) = look(41.0, 12.0);
    assert!((live - 41.0).abs() > 3.0, "the block's drift moved the score only from 41 to {live}: the test reads nothing");
    assert!((shown - live).abs() < 1e-9, "the map reads {live:.2} at this address and the panels went to {shown:.2}");
    // the same live score on a block that has not moved draws the same look
    let (still, _, _) = look(live, 0.0);
    assert!(still > 0.0 && (moved - still).abs() < 1e-9, "the same live demand of {live:.2} went to odds of {moved:.5} on a moved block and {still:.5} on a still one");
}

#[cfg(not(test))]
fn main() {
    a_blocks_change_counts_once();
}
