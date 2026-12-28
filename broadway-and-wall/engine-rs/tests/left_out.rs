//! AN ARGUMENT THE PAGE LEAVES OUT IS WRITTEN AS NULL, and an action reads the null as left out: no bid named is the owner's
//! own price, and never "Name a real number." A number that is not one is still refused.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Value {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap()
}
/// What the page asks before the button is pressed.
fn check(name: &str, args: Value) -> Value {
    serde_json::from_str(actions::act_held("closingCheck", &json!([name, args.to_string()]).to_string()).unwrap().split('\u{1}').nth(1).unwrap()).unwrap()
}

#[test]
fn a_price_left_out_is_the_owners_own() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let lots = engine_rs::month::lots::with_parcels(|p| p.keys().map(str::to_string).collect::<Vec<_>>());
    // an owner off the market that answers with a price
    let b = lots.iter().find(|b| {
        !look(|s| s.holdings.get(*b).is_some() || s.listings.iter().any(|l| l.bbl == **b))
            && act("approachOwner", json!([b]))["err"].is_null()
            && look(|s| s.approaches.get(b).is_some_and(|a| !a.refused && a.ask.is_some()))
    }).expect("no owner names a price").clone();
    let ask = look(|s| s.approaches.get(&b).unwrap().ask.unwrap().0);
    let before = look(|s| s.clone());
    let says = |args: Value| check("buyOffMarket", args);
    assert_eq!(says(json!([b, "cash", 1, null]))["err"], Value::Null);
    assert_eq!(says(json!([b, "cash", 1, null])), says(json!([b, "cash", 1])));
    for bad in [json!(0), json!(-5), json!("\u{0}NaN")] {
        assert_eq!(says(json!([b, "cash", 1, bad]))["err"], "Name a real number.");
        assert_eq!(act("counterOffMarket", json!([b, bad]))["err"], "Name a real number.");
    }
    // a counter with no price named is the default counter
    let (none, null) = (act("counterOffMarket", json!([b])), { look(|s| *s = before.clone()); act("counterOffMarket", json!([b, null])) });
    assert_eq!((&none["err"], &null["err"]), (&Value::Null, &Value::Null));
    look(|s| *s = before.clone());
    assert_eq!(act("buyOffMarket", json!([b, "cash", 1, null]))["err"], Value::Null);
    assert!(look(|s| s.holdings.get(&b).is_some()), "the deed at {ask}");
}
